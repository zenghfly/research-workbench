// Read-only workstation inventory. No network, credentials, persistent state or shell execution.
(function computeReadiness() {
  'use strict';
  const route = '#data-validation/compute-readiness';
  const query = 'nvidia-smi --query-gpu=index,name,memory.total,memory.free --format=csv,noheader,nounits';
  const sample = '0, NVIDIA A800 80GB PCIe, 81000, 66000\n1, NVIDIA A100 40GB PCIe, 40500, 32000';
  const base = 'https://hpc.hzau.edu.cn/';
  const platforms = {
    hzau: {
      label:'华农智算 · 息壤',
      guide:'由课题组负责人申请，组管理员开通成员权限。在项目控制台核对卡型、张数、计费、自动停止时间、镜像和持久挂载。通用手册中的路径不一定适用于校内租户。',
      note:'校方列出 80G A800 和 40G A100。40G A800 已列入中心简介，硬件页仍标为“待上线”。请以当前账号能选择的规格为准。',
      sources:[['账号申请',base+'syzn/zhsq.htm'],['硬件表',base+'zyhj/yjzy.htm'],['中心简介',base+'zxgk/zxjj.htm'],['校内计费',base+'syzn/sfbz.htm'],['息壤通用手册 · 挂载目录', 'https://www.ctyun.cn/ctyun-portal/file/19562637b9424e6b9f0aa0c05e68f167#page=38']]
    },
    donau: {
      label:'华农超算一 · 多瑙',
      guide:'按学校通知完成考核和账号申请。登录指定集群后查可见队列与本人作业，先分清 x86、ARM、NPU 等资源。需要 NVIDIA 卡时，向管理员确认授权的资源池。',
      checks:[['队列','dqueue'],['本人未完成作业','djob']],
      sources:[['校方多瑙指南',base+'info/1036/1042.htm'],['账号申请',base+'syzn/zhsq.htm'],['硬件表',base+'zyhj/yjzy.htm']]
    },
    lsf: {
      label:'华农超算二 · LSF',
      guide:'根据学校账号邮件登录指定集群。核对队列、实际分配的节点和作业状态。即使节点标有 GPU，也要另核对卡型、显存和软件架构。',
      checks:[['本人作业','bjobs'],['本人等待中的作业','bjobs -p']],
      sources:[['校方 LSF 指南',base+'info/1036/1043.htm'],['硬件表',base+'zyhj/yjzy.htm']]
    },
    slurm: {
      label:'其他中心 · Slurm',
      guide:'仅在对方确认使用 Slurm 时查询分区和本人的作业。核对是否已分配、卡型、限时和存储政策。分区可见不代表当前项目有使用权。华农两套普通超算分别使用多瑙和 LSF。',
      checks:[['分区概要','sinfo -s'],['本人作业','squeue --me']],
      sources:[['Slurm 分区', 'https://slurm.schedmd.com/sinfo.html'],['Slurm 作业','https://slurm.schedmd.com/squeue.html']]
    },
    server: {
      label:'团队服务器 · 已授权环境',
      guide:'确认允许使用的设备、预约时段、镜像来源、输出目录和留存期。在实际使用的容器或终端内核对版本。若团队使用调度器，按本地手册核对分配记录。',
      sources:[['NVIDIA 设备可见性','https://docs.nvidia.com/cuda/cuda-programming-guide/05-appendices/environment-variables.html']]
    }
  };

  function readMemory(raw, line) {
    if (/^(?:N\/A|\[N\/A\]|\[Not Supported\])$/i.test(raw)) return null;
    if (!/^\d{1,9}(?:\s*MiB)?$/i.test(raw)) throw Error('第 '+line+' 行显存数据有误。请使用命令输出的整数 MiB。');
    return parseInt(raw,10);
  }
  function evaluate(raw, requirement='') {
    if(typeof raw!=='string' || raw.length>8192) throw Error('只接受本页命令输出的文本，最多 8192 个字符。');
    const need = String(requirement).trim();
    if (need && (!/^\d{1,6}(?:\.\d{1,4})?$/.test(need) || Number(need)<=0))
      throw Error('请使用正数 GiB，最多四位小数。不清楚门槛时可留空。');
    const required = need ? Number(need)*1024 : null;
    const rows=[];
    const seen=new Set();
    for (const [offset,line] of raw.split(/\r?\n/).entries()) {
      if(!line.trim()) continue;
      const values=line.split(',').map(x=>x.trim());
      const [id,model]=values, n=offset+1;
      if(values.length!==4 || !/^\d{1,5}$/.test(id) || !/^(NVIDIA|Tesla|Quadro|GeForce|GRID)\b[ \w.+()/:-]{1,90}$/i.test(model))
        throw Error('第 '+n+' 行不符合四列格式。仅粘贴设备序号、NVIDIA 型号、总显存、空闲显存，不含表头。');
      const index=Number(id);
      if(seen.has(index)) throw Error('第 '+n+' 行设备序号重复。请只粘贴同一环境的一次查询。');
      seen.add(index);
      const total=readMemory(values[2],n), free=readMemory(values[3],n);
      if (total===0 || (total!==null && free!==null && free>total)) throw Error('第 '+n+' 行总显存与空闲显存不一致。');
      const status=required===null ? '未设门槛' :
        total!==null && total<required ? '总显存不足' :
        free!==null && free<required ? '当前空闲不足' :
        total===null || free===null ? '数据不足' : '当前空闲达到门槛';
      rows.push({index,model,total,free,status});
    }
    if(!rows.length) throw Error('请先粘贴输出，或查看模拟示例。');
    return rows;
  }
  if(typeof module==='object' && module.exports && typeof document==='undefined') {
    module.exports={evaluate,query,sample,platforms}; return;
  }

  const guides=document.querySelector('#compute-reproducibility .hpc-guides');
  if(!guides || document.getElementById('compute-readiness')) return;
  const el=(tag,text,cls)=>{
    const node=document.createElement(tag);
    if(text) node.textContent=text;
    if(cls) node.className=cls;
    return node;
  };
  function sourceLinks(pairs) {
    const p=el('p',null,'dv-muted');
    for(const [label,href] of pairs) {
      const a=el('a',label);
      a.href=href;
      if(!href.startsWith('#')) {a.target='_blank'; a.rel='noopener noreferrer';}
      if(p.childNodes.length) p.append(' · ');
      p.append(a);
    }
    return p;
  }
  function commands(pairs) {
    const block=el('div',null,'hpc-cli');
    for(const [name,cmd] of pairs) {
      const item=el('div');
      item.append(el('strong',name),el('code',cmd));
      block.append(item);
    }
    return block;
  }
  function field(node,id,text) {
    const wrap=el('div',null,'dv-field');
    const label=el('label',text);
    label.htmlFor=node.id='cr-'+id;
    wrap.append(label,node);
    return wrap;
  }

  const box=el('details',null,'dv-disclosure');
  box.id='compute-readiness';
  box.style.scrollMarginTop='6rem';
  const title=el('summary','算力环境核对 · 平台、驱动与单卡显存');
  box.append(title,el('p','2026 年 12 月 12 日核对公开资料。工作台仅在本页解析你粘贴的读数，不连接服务器、不提交任务、不保存输入。','dv-muted'));
  const select=el('select');
  for (const [id,row] of Object.entries(platforms)) select.add(new Option(row.label,id));
  const reference=el('input');
  reference.type='text';
  reference.placeholder='可选，按软件说明或已有测量填写';
  reference.inputMode='decimal';
  reference.autocomplete='off';
  const grid=el('div',null,'dv-input-grid');
  grid.append(field(select,'platform','已确认的运行平台'),field(reference,'threshold','单卡空闲显存门槛（GiB）'));
  const guide=el('div');
  guide.setAttribute('aria-live','polite');
  box.append(grid,guide,el('h4','核对已分配的计算环境'),
    el('p','仅在获分配的 NVIDIA 环境中查看设备。登录节点、CPU、NPU 环境可跳过显卡检查。下列命令不会由工作台执行。','dv-muted'),
    commands([['机器架构','uname -m'],['驱动和兼容版本（在本机查看）','nvidia-smi'],['设备与显存（只粘贴此项的输出）',query],['工具包编译器（如已安装）','nvcc --version']]),
    el('p','驱动面板的 CUDA 或 CUDA UMD 版本反映驱动支持范围。nvcc 显示当前编译器版本，框架所用的 CUDA 构建版本还需独立核对。工具缺失时请对照镜像清单。','dv-muted'),
    sourceLinks([['NVIDIA 监控工具','https://docs.nvidia.com/deploy/nvidia-smi/'],['CUDA 兼容性','https://docs.nvidia.com/deploy/cuda-compatibility/latest/minor-version-compatibility.html'],['设备可见性','https://docs.nvidia.com/cuda/cuda-programming-guide/05-appendices/environment-variables.html']]));
  const input=el('textarea');
  input.autocomplete='off'; input.spellcheck=false; input.rows=3; input.maxLength=8192;
  input.placeholder='每卡一行，逗号分隔。不要粘贴完整日志、进程、账号或密钥。';
  const status=el('p',null,'dv-status');
  status.setAttribute('role','status');
  status.setAttribute('aria-live','polite');
  const output=el('div');
  const actions=el('div',null,'dv-actions');
  function button(text,click,cls) {
    const b=el('button',text,cls);
    b.type='button';
    b.addEventListener('click',click);
    actions.append(b);
  }
  function clearResult(){
    output.replaceChildren();
    status.textContent='';
  }
  function switchPlatform(){
    const row=platforms[select.value];
    guide.replaceChildren(el('p',row.guide));
    if(row.note) guide.append(el('p',row.note,'dv-muted'));
    if(row.checks) guide.append(commands(row.checks));
    guide.append(sourceLinks(row.sources));
    if(input.value.trim()) {
      clearResult();
      status.textContent='平台已切换。请核对读数是否来自当前环境，确认后再检查。';
    } else clearResult();
  }
  function show(example) {
    clearResult();
    try {
      const threshold=example?'48':reference.value.trim();
      const rows=evaluate(example?sample:input.value,threshold);
      const table=el('table');
      const header=table.createTHead().insertRow();
      for(const text of ['设备','总显存 (MiB)','空闲 (MiB)','逐卡核对']) {
        const th=el('th',text); th.scope='col'; header.append(th);
      }
      const body=table.createTBody();
      for(const item of rows){
        const row=body.insertRow();
        const name=el('th','#'+item.index+' · '+item.model); name.scope='row'; row.append(name);
        for(const value of [item.total,item.free,item.status]) row.insertCell().textContent=value??'未提供';
      }
      const scroller=el('div',null,'dv-scroll-region');
      scroller.tabIndex=0; scroller.setAttribute('role','region'); scroller.setAttribute('aria-label','单卡显存核对结果');
      scroller.append(table);
      output.append(scroller,el('p','仅比较这一时刻每张卡的空闲量，不叠加多卡显存。1 GiB = 1024 MiB。设备可见不代表获准使用，达到门槛也不能保证任务成功或预测可靠。','dv-muted'));
      status.textContent=(example?'模拟示例 · 与输入框无关':platforms[select.value].label+' · 用户提供的读数')+' · '+rows.length+' 条记录'+(threshold?' · 门槛 '+threshold+' GiB':' · 无已知门槛，仅展示读数');
    } catch(e) {
      status.textContent=e.message;
    }
  }
  button('核对读数',()=>show(false),'dv-primary');
  button('查看模拟示例',()=>show(true));
  button('清空读数',()=>{input.value=''; reference.value=''; clearResult(); input.focus();});
  input.addEventListener('input',clearResult);
  reference.addEventListener('input',clearResult);
  select.addEventListener('change',switchPlatform);
  switchPlatform();
  box.append(field(input,'devices','粘贴四列显卡读数'),actions,status,output,
    sourceLinks([['华农息壤操作说明','#data-validation/xirang-guide'],['版本维护','#data-validation/dependency-maintenance'],['登记作业与环境','#data-validation/hpc-form']]));
  guides.prepend(box);
  const launch=el('button','算力环境核对');
  launch.type='button';
  launch.setAttribute('aria-controls',box.id);
  document.querySelector('#data-validation .dv-section-nav [data-dv-scroll="compute-reproducibility"]')?.after(launch);
  function reveal() {
    if(location.hash!==route) return;
    box.open=true;
    requestAnimationFrame(()=>{
      if(location.hash!==route || !box.open || !box.getClientRects().length) return;
      title.focus({preventScroll:true});
      if(window.WBViewMotion?.locate) window.WBViewMotion.locate(box,route);
      else box.scrollIntoView({block:'start',behavior:'instant'});
    });
  }
  launch.addEventListener('click',()=>{if(location.hash===route) reveal(); else location.hash=route;});
  window.addEventListener('hashchange',reveal);
  reveal();
})();
