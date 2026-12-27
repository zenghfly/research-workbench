
(() => {
  const root = document.getElementById('compute-reproducibility');
  const files = window.WorkbenchDataFiles;
  if (!root || !files) return;

  const get = id => root.querySelector(`#hpc-${id}`);
  const miB = 1024 * 1024;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', {fatal:true});
  const schema = 'workbench.compute-bundle/v1';
  const probeSchema = 'workbench.compute-probe/v1';
  const analysisSchema = 'workbench.numeric-model-run/v1';
  const sha256Format = /^[0-9a-f]{64}$/u;
  const platforms = new Map([
    ['local','本机'], ['server','自有或团队服务器'], ['hzau-hpc','华中农业大学超算平台'], ['hzau-ai','华中农业大学智算平台']
  ]);
  const fields = [
    ['task','任务编号',120,true], ['job','作业或运行编号',160,true], ['queue','项目、队列与配额',300,false],
    ['model','模型版本与来源',240,false],
    ['code','代码版本与环境',1400,true], ['data','数据范围与划分',1400,true],
    ['settings','命令、种子和参数',1800,true], ['unit','目标定义与单位',600,true], ['artifacts','受限或外部材料索引',1800,false]
  ];
  let probe = null;
  let modelAnalysis = null;
  let automaticModel = '';
  let probeRevision = 0;
  let analysisRevision = 0;
  let reviewRevision = 0;

  function el(tag, text) {
    const item = document.createElement(tag);
    if (text) item.textContent = text;
    return item;
  }

  function parseJson(raw, label) {
    try { return JSON.parse(raw); }
    catch { throw new Error(`${label}的 JSON 格式无效。`); }
  }

  function normalizeRun(raw) {
    if (!raw || !platforms.has(raw.platform)) throw new Error('请选择运行平台。');
    const result = {platform:raw.platform};
    for (const [key,label,limit,required] of fields) {
      const value = raw[key] ?? (required ? null : '');
      if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) throw new Error(`请填写有效的${label}。`);
      result[key] = value.trim();
    }
    return result;
  }

  function safeName(name) {
    return Array.from(name.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/gu,'_')).slice(0,170).join('').replace(/[. ]+$/u,'') || 'attachment';
  }

  async function fingerprint(bytes) {
    const hash = await files.fingerprint(bytes);
    if (!hash) throw new Error('当前浏览器环境无法计算 SHA-256，请使用 Chrome 或 Edge 打开本地页面。');
    return hash;
  }

  function savedEntry(index, name) {
    return `files/${String(index+1).padStart(2,'0')}_${safeName(name)}`;
  }

  function reviewSizes(entries) {
    if (!entries.length || entries.length > 12) throw new Error('每个归档需要 1 到 12 项附件。');
    if (entries.some(({size}) => !Number.isSafeInteger(size) || size < 0 || size > 25 * miB)) {
      throw new Error('单个附件超过 25 MiB 或大小异常。');
    }
    if (entries.reduce((sum,{size}) => sum+size,0) > 100 * miB) throw new Error('附件合计超过 100 MiB。');
  }

  function fileRecord(path, name, bytes, sha256) {
    return {path,name,size:bytes.byteLength,sha256};
  }

  async function attachOriginal(list, original) {
    if (!original) return;
    const matches=list.filter(file=>file.name===original.name && file.size===original.size);
    for (const file of matches) if (await fingerprint(await file.load())===original.sha256) return;
    list.push({name:original.name,size:original.size,load:()=>original.bytes});
  }

  get('form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = get('build'), status = get('status');
    const assets = [...get('files').files];
    button.disabled = true;
    status.textContent = '正在计算附件指纹。';
    try {
      const job = normalizeRun({platform:get('platform').value, ...Object.fromEntries(fields.map(([key]) => [key,get(key).value]))});
      const selectedProbe = probe;
      const selectedAnalysis = modelAnalysis;
      const list = [];
      for (const file of assets) list.push({name:file.name,size:file.size,load:()=>file.arrayBuffer()});
      await attachOriginal(list,selectedProbe);
      await attachOriginal(list,selectedAnalysis);
      reviewSizes(list);
      const manifest = {schema,created_at:new Date().toISOString(),run:job,files:[]};
      const contents = [];
      for (let index=0; index<list.length; index++) {
        const item = list[index];
        const bytes = new Uint8Array(await item.load());
        const path = savedEntry(index,item.name);
        const sha256 = await fingerprint(bytes);
        const expected = selectedAnalysis?.report.outputs[item.name];
        if (typeof expected==='string' && expected!==sha256) throw new Error(`文件 ${item.name} 与所登记运行的 SHA-256 不符。请核对原始输出。`);
        manifest.files.push(fileRecord(path,item.name,bytes,sha256));
        contents.push([path,bytes]);
      }
      if (selectedAnalysis) {
        const {report,sha256} = selectedAnalysis;
        manifest.numeric_model_run = {model_version:report.version,source_kind:report.source,mode:report.mode,
          target_unit:report.unit,report_sha256:sha256,model_sha256:report.modelHash,data_sha256:report.dataHash,
          verified_outputs:Object.keys(report.outputs).filter(name=>manifest.files.some(file=>file.name===name))};
      }
      const manifestBytes = encoder.encode(JSON.stringify(manifest,null,2)+'\n');
      files.download(files.zip([['manifest.json',manifestBytes],...contents]),'工作台_作业复现包.zip');
      const checked = manifest.numeric_model_run?.verified_outputs.length;
      const suffix = checked===undefined?'':` 已按运行清单核对 ${checked} 项同名输出。`;
      status.textContent = `已生成 ${job.task} 的复现包，包含 ${contents.length} 项附件和运行清单。${suffix}`;
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  });

  function zipError() {
    return new Error('ZIP 结构不完整或格式不匹配，请选择本页原样导出的复现包。');
  }

  function storedEntries(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const result = new Map();
    const u16 = at => view.getUint16(at,true);
    const u32 = at => view.getUint32(at,true);
    const end = bytes.length-22;
    if (end < 0 || u32(end)!==0x06054b50 || u16(end+4) || u16(end+6) || u16(end+20)) throw zipError();
    const count = u16(end+10), directoryLength = u32(end+12), directory = u32(end+16);
    if (count < 2 || count > 13 || u16(end+8)!==count || directory+directoryLength!==end) throw zipError();

    let nextLocal = 0, cursor = directory;
    for (let index=0; index<count; index++) {
      if (cursor+46>end || u32(cursor)!==0x02014b50 || u16(cursor+8)!==0x800 || u16(cursor+10)) throw zipError();
      const size = u32(cursor+24), nameLength = u16(cursor+28), local = u32(cursor+42);
      if (u32(cursor+20)!==size || !nameLength || nameLength>720 || u16(cursor+30) || u16(cursor+32)
          || u16(cursor+34) || cursor+46+nameLength>end || local!==nextLocal || local+30+nameLength+size>directory) throw zipError();
      if (u32(local)!==0x04034b50 || u16(local+6)!==0x800 || u16(local+8) || u32(local+14)!==u32(cursor+16)
          || u32(local+18)!==size || u32(local+22)!==size || u16(local+26)!==nameLength || u16(local+28)) throw zipError();
      const name = decoder.decode(bytes.subarray(cursor+46,cursor+46+nameLength));
      if (result.has(name) || name!==decoder.decode(bytes.subarray(local+30,local+30+nameLength))) throw zipError();
      if (index===0 && (name!=='manifest.json' || size>64*1024)) throw zipError();
      const start = local+30+nameLength;
      result.set(name,bytes.subarray(start,start+size));
      nextLocal = start+size;
      cursor += 46+nameLength;
    }
    if (nextLocal!==directory || cursor!==end) throw zipError();
    return result;
  }

  async function verifyArchive(buffer) {
    const entries = storedEntries(new Uint8Array(buffer));
    const manifest = parseJson(decoder.decode(entries.get('manifest.json')),'归档清单');
    if (manifest?.schema!==schema || !Array.isArray(manifest.files) || manifest.files.length!==entries.size-1) {
      throw new Error('归档清单版本或附件数量不匹配。');
    }
    if (manifest.files.some(file => !file || typeof file!=='object')) throw new Error('归档附件记录异常。');
    reviewSizes(manifest.files);
    const run = normalizeRun(manifest.run);
    for (let index=0; index<manifest.files.length; index++) {
      const entry = manifest.files[index];
      if (typeof entry.name!=='string' || entry.name.length>255 || entry.path!==savedEntry(index,entry.name)
          || typeof entry.sha256!=='string' || !/^[a-f0-9]{64}$/u.test(entry.sha256)) {
        throw new Error('归档附件的名称或指纹无效。');
      }
      const bytes = entries.get(entry.path);
      if (!bytes || bytes.byteLength!==entry.size || (await fingerprint(bytes))!==entry.sha256) {
        throw new Error(`附件指纹不匹配：${entry.name}`);
      }
    }
    return {run,count:manifest.files.length};
  }

  get('verify-archive').addEventListener('change', async event => {
    const input = event.currentTarget, file = input.files[0], revision = ++reviewRevision;
    const feedback = get('verify-result'), summary = get('verify-summary');
    feedback.textContent = '';
    summary.replaceChildren();
    if (!file) return;
    feedback.textContent = '正在核对归档附件。';
    try {
      if (file.size>101*miB) throw new Error('复现包超过可核对大小。');
      const {run,count} = await verifyArchive(await file.arrayBuffer());
      if (revision!==reviewRevision) return;
      feedback.textContent = `附件全部一致 · ${run.task} · ${platforms.get(run.platform)} · ${run.job} · ${count} 项附件。`;
      const notes = el('dl');
      for (const [key,label] of fields) if (run[key]) notes.append(el('dt',label),el('dd',run[key]));
      summary.append(notes);
    } catch (error) {
      if (revision===reviewRevision) feedback.textContent = `核对失败。${error.message}`;
    } finally {
      if (revision===reviewRevision) input.value = '';
    }
  });

  get('probe-download').addEventListener('click',() => {
    const code = JSON.parse(document.getElementById('wb-data-validation-compute-probe').textContent);
    files.download(new Blob([code],{type:'text/x-python;charset=utf-8'}),'gpu-probe.py');
  });

  function updateCost() {
    const rate = Number(get('rate').value), cards = get('card-count').valueAsNumber, hours = get('hours').valueAsNumber;
    const output = get('cost');
    const cardHours = cards*hours;
    if (![3.5,2.7].includes(rate) || !Number.isSafeInteger(cards) || cards<1 || hours<0 || !Number.isFinite(rate*cardHours)) {
      output.textContent = '请输入分配卡数和预计计费时长。';
      return;
    }
    const money = new Intl.NumberFormat('zh-CN',{style:'currency',currency:'CNY'}).format(rate*cardHours);
    output.textContent = `${cardHours.toLocaleString('zh-CN',{maximumFractionDigits:3})} 卡时，估算 ${money}。`;
  }

  for (const key of ['rate','card-count','hours']) get(key).addEventListener('input',updateCost);
  updateCost();

  function reviewProbe(value) {
    const input = value?.input, outcome = value?.outcome;
    if (value?.schema!==probeSchema || !['cpu','cuda:0'].includes(input?.device) || !['fp32','fp16','bf16'].includes(input?.dtype)
        || !['pass','failed'].includes(outcome?.status) || typeof outcome.detail!=='string') {
      throw new Error('请选择环境检查脚本生成的报告 JSON。');
    }
    if (outcome.status==='pass' && (value.metrics?.actual_device!==input.device || value.metrics?.output_finite!==true
      || !Number.isFinite(value.metrics?.mean_ms_per_step) || value.metrics.mean_ms_per_step<=0)) {
      throw new Error('报告中设备或测量结果缺失。');
    }
  }

  function renderProbe(report) {
    const {input,outcome,hardware,environment,metrics} = report;
    const format = (number,unit) => Number.isFinite(number) ? `${number.toLocaleString('zh-CN',{maximumFractionDigits:4})} ${unit}` : '';
    const outputs = [
      ['执行设备',hardware?.name || hardware?.logical_device || input.device],
      ['请求精度',input.dtype], ['PyTorch',environment?.pytorch], ['PyTorch CUDA 运行时',environment?.pytorch_cuda_runtime],
      ['设备总显存',format(hardware?.total_device_mib,'MiB')],
      ['本次每步耗时',format(metrics?.mean_ms_per_step,'ms')],
      ['PyTorch 峰值已分配',format(metrics?.torch_peak_allocated_mib,'MiB')],
      ['PyTorch 峰值保留',format(metrics?.torch_peak_reserved_mib,'MiB')]
    ];
    const list = el('dl');
    for (const [label,result] of outputs) if (typeof result==='string' && result) list.append(el('dt',label),el('dd',result));
    const status = outcome.status==='pass' ? '通过' : '失败';
    const summary = el('p',`导入报告 · ${status} · ${outcome.detail.slice(0,500)}`);
    get('probe-result').replaceChildren(summary,list);
  }

  get('probe-import').addEventListener('change', async event => {
    const input = event.currentTarget, file = input.files[0], revision = ++probeRevision;
    const result = get('probe-result');
    probe = null;
    result.replaceChildren();
    if (!file) return;
    try {
      if (file.size>64*1024) throw new Error('请选择 64 KiB 以内的环境检查报告。');
      const bytes = await file.arrayBuffer();
      const data = parseJson(decoder.decode(bytes),'环境报告');
      reviewProbe(data);
      const sha256 = await fingerprint(bytes);
      if (revision!==probeRevision) return;
      probe = {bytes,name:file.name,size:file.size,sha256};
      renderProbe(data);
      result.append(el('p','生成复现包时将附上本报告原件。'));
    } catch (error) {
      if (revision===probeRevision) result.textContent = `导入失败。${error.message}`;
    }
  });

  function modelRun(value) {
    const version=value?.model_version, unit=value?.target_unit;
    const source=value?.source_kind, mode=value?.mode, count=value?.row_counts?.predicted;
    const modelHash=value?.input_hashes?.model_sha256, dataHash=value?.input_hashes?.data_sha256;
    const reported=value?.output_hashes;
    const expected=mode==='paired'?['predictions.csv','paired.csv']:['predictions.csv'];
    const isHash=value=>typeof value==='string' && sha256Format.test(value);
    if (value?.schema!==analysisSchema || typeof version!=='string'||!version.trim()||version.length>160
        ||typeof unit!=='string'||!unit.trim()||unit.length>100||!['demo','local'].includes(source)
        ||!['prediction','paired'].includes(mode)||!Number.isSafeInteger(count)||count<1||count>4000
        ||!isHash(modelHash)||!isHash(dataHash)||!reported||Object.keys(reported).length!==expected.length
        ||!expected.every(name=>isHash(reported[name]))) throw new Error('请使用数值模型运行器原样导出的清单。');
    const outputs=Object.assign(Object.create(null),Object.fromEntries(expected.map(name=>[name,reported[name]])));
    return {version,unit,source,mode,count,modelHash,dataHash,outputs};
  }

  get('analysis-import').addEventListener('change', async event=>{
    const input=event.currentTarget, file=input.files[0], revision=++analysisRevision;
    const status=get('analysis-status'), model=get('model');
    modelAnalysis=null;
    if (automaticModel && model.value===automaticModel) model.value='';
    automaticModel='';
    status.textContent='';
    if (!file) return;
    try {
      if (file.size>2*miB) throw new Error('运行清单须在 2 MiB 以内。');
      const buffer=await file.arrayBuffer();
      const report=modelRun(parseJson(decoder.decode(buffer),'模型运行清单'));
      const sha256=await fingerprint(buffer);
      if (revision!==analysisRevision) return;
      modelAnalysis={bytes:buffer,sha256,report,name:file.name,size:file.size};
      const source=report.source==='demo'?'模拟数据':'用户数据';
      if (!model.value.trim()) {
        automaticModel=`${report.version} · ${source}`;
        model.value=automaticModel;
      }
      const evaluation=report.mode==='paired'?'含配对 CSV':'预测记录';
      status.textContent=`${report.version} · ${source} · ${report.count} 行 · ${report.unit} · ${evaluation}。请选择要归档的原始输出。`;
    } catch(error) {
      if (revision===analysisRevision) status.textContent=`导入失败。${error.message}`;
    }
  });
})();

