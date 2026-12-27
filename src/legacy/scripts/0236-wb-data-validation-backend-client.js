
(() => {
  const panel = document.getElementById('backend-workbench');
  const localFiles = window.WorkbenchDataFiles;
  if (!panel || !localFiles) return;

  const get = name => panel.querySelector(`#be-${name}`);
  const apiRoot = '/api/v1';
  const localMode = location.protocol==='http:' && location.hostname==='127.0.0.1';
  const serverMode = location.protocol==='https:';
  const eligibleOrigin = localMode || serverMode;
  const activeStates = new Set(['queued','running']);
  const stateLabels = new Map([
    ['queued','排队'],['running','运行中'],['succeeded','已完成'],['failed','失败'],
    ['cancelled','已取消'],['interrupted','已中断']
  ]);
  const artifactLabels = new Map([
    ['ridge-model','数值模型'],['ridge-input','数值样本'],['predictions-csv','预测 CSV'],['paired-csv','配对 CSV'],
    ['numeric-run','数值运行清单'],['compute-probe','环境报告'],['compute-bundle','作业复现包'],
    ['dependency-review','版本台账'],['research-iteration','研究迭代'],['handoff-manifest','交接清单'],
    ['handoff-receipt','交接回执'],['external-model-bundle','外部结果归档'],
    ['observations-csv','观测数据'],['ranking-csv','排序数据'],['production-csv','产率数据'],
    ['evidence-csv','证据表'],['generalization-csv','泛化数据'],['validation-report','数据验证报告']
  ]);
  let token = '';
  let backend = null;
  let session = 0;
  let refreshRevision = 0;
  let refreshTimer = null;

  function element(tag,text,className) {
    const node = document.createElement(tag);
    if (text!==undefined) node.textContent=text;
    if (className) node.className=className;
    return node;
  }

  function show(name,message,error=false) {
    const field=get(name);
    field.textContent=message;
    field.dataset.kind=error?'error':'status';
  }

  async function call(path, init={}, secret=token) {
    if (!eligibleOrigin || (localMode && !secret)) throw new Error('请从服务提供的站点地址打开并连接工作台。');
    const headers=new Headers(init.headers);
    if (localMode) headers.set('Authorization', `Bearer ${secret}`);
    let response;
    try {
      response=await fetch(`${apiRoot}${path}`,{...init,headers,cache:'no-store',redirect:'error',credentials:serverMode?'same-origin':'omit'});
    } catch { throw new Error('服务连接失败，请检查当前工作台地址和服务状态。'); }
    if (!response.ok) {
      if (response.status===401 && backend && secret===token) {
        disconnect(serverMode?'站点登录需要重新确认。':'本机令牌已失效。');
      }
      let message;
      try { message=(await response.json()).error; } catch {}
      throw new Error(typeof message==='string' && message ? message : `请求失败（HTTP ${response.status}）。`);
    }
    return response;
  }

  async function json(path,init,secret) { return (await call(path,init,secret)).json(); }

  async function archive(content,name,secret=token) {
    const response=await json('/artifacts',{method:'POST',body:content,headers:{
      'Content-Type':'application/octet-stream','X-Artifact-Name':encodeURIComponent(name)
    }},secret);
    if (!response.artifact?.id) throw new Error('服务未返回登记文件编号。');
    return response.artifact;
  }

  function connectStatus(connected) {
    get('capabilities').hidden=!connected;
    get('service-controls').hidden=!connected;
    get('connect').disabled=!eligibleOrigin||connected;
    get('local-auth').hidden=!localMode;
    get('server-auth').hidden=!serverMode;
    get('server-actor').textContent=serverMode&&connected&&backend?.actor?`已连接账号 ${backend.actor}`:'';
    get('token').disabled=!localMode||connected;
    get('disconnect').disabled=!connected;
    for(const launch of document.querySelectorAll('[data-be-requires-connection]')) launch.hidden=!connected;
  }

  function disconnect(message='已断开当前页面的服务连接。已登记作业和文件继续保留。') {
    session++;
    token='';
    backend=null;
    clearTimeout(refreshTimer);
    get('token').value='';
    get('file').value='';
    get('unit').value='';
    get('input-kind').value='local';
    get('model').replaceChildren(new Option('选择模型 JSON',''));
    get('input').replaceChildren(new Option('选择输入 CSV',''));
    get('artifacts').replaceChildren();
    get('jobs').replaceChildren();
    show('upload-feedback','');
    connectStatus(false);
    show('status',message);
  }

  async function saveAttachment(id, name) {
    const response=await call(`/artifacts/${encodeURIComponent(id)}/download`);
    const contents=await response.arrayBuffer();
    if (await localFiles.fingerprint(contents)!==id) throw new Error('下载文件的 SHA-256 与记录不一致。');
    localFiles.download(new Blob([contents],{type:'application/octet-stream'}),name);
  }

  function action(label, callback) {
    const button=element('button',label);
    button.type='button';
    button.addEventListener('click',async()=>{
      button.disabled=true;
      try { await callback(); }
      catch(error) { show('status',error.message,true); }
      finally { button.disabled=false; }
    });
    return button;
  }

  function readableSize(bytes) {
    if (!Number.isFinite(bytes)) return '未知大小';
    if (bytes<1024) return `${bytes} B`;
    return bytes<1048576 ? `${(bytes/1024).toFixed(1)} KiB` : `${(bytes/1048576).toFixed(1)} MiB`;
  }

  function fillOptions(id,list,empty) {
    const select=get(id), selected=select.value;
    select.replaceChildren(new Option(empty,''),...list.map(row=>new Option(`${row.name} · ${row.id.slice(0,8)}`,row.id)));
    if (list.some(row=>row.id===selected)) select.value=selected;
  }

  function renderArtifacts(list) {
    const rowNodes=list.map(row=>{
      const item=element('details',undefined,'dv-disclosure be-record');
      item.append(element('summary',row.name),element('p',`${artifactLabels.get(row.kind)??row.kind} · ${readableSize(row.size)}`),
        element('p',`SHA-256 ${row.id}`,'dv-muted'),action('核对并下载',()=>saveAttachment(row.id,row.name)));
      return item;
    });
    get('artifacts').replaceChildren(...(rowNodes.length?rowNodes:[element('p','暂无文件。','dv-muted')]));
    fillOptions('model',list.filter(row=>row.kind==='ridge-model'),'选择模型 JSON');
    fillOptions('input',list.filter(row=>row.kind==='ridge-input'),'选择输入 CSV');
  }

  function renderJobs(jobs) {
    const rows=jobs.map(job=>{
      const label=stateLabels.get(job.status)??job.status;
      const row=element('details',undefined,'dv-disclosure be-record');
      const mode=job.input_kind==='demo'?' · 模拟数据':'';
      row.append(element('summary',`${label} · ${job.id.slice(0,10)}${mode}`));
      row.append(element('p',`作业 ${job.id}`,'dv-muted'));
      if (job.retry_of) row.append(element('p',`重试自 ${job.retry_of}`,'dv-muted'));
      if (job.created_at) row.append(element('p',`提交 ${new Date(job.created_at).toLocaleString('zh-CN')}`,'dv-muted'));
      if (job.error) row.append(element('p',job.error));
      const links=element('div',undefined,'dv-actions');
      for (const [key,id] of Object.entries(job.result_artifact_ids??{})) {
        const outputName=({predictions:'predictions.csv',paired:'paired.csv',manifest:'run-manifest.json'})[key];
        if (typeof id==='string'&&outputName) links.append(action(outputName,()=>saveAttachment(id,outputName)));
      }
      if (job.status==='queued') links.append(action('取消排队',async()=>{
        await json(`/jobs/${encodeURIComponent(job.id)}/cancel`,{method:'POST'});
        await refresh();
      }));
      if (['failed','cancelled','interrupted'].includes(job.status)) links.append(action('重试此项',async()=>{
        const result=await json(`/jobs/${encodeURIComponent(job.id)}/retry`,{method:'POST'});
        show('status',`重试作业已登记，编号 ${result.job.id.slice(0,12)}。`);
        await refresh();
      }));
      if (links.childElementCount) row.append(links);
      return row;
    });
    get('jobs').replaceChildren(...(rows.length?rows:[element('p','暂无作业。','dv-muted')]));
  }

  function capabilities(data) {
    return [
      `API v${data.api_version}`,
      `单文件 ${readableSize(data.max_artifact_bytes)}`,
      `已登记 ${data.artifact_count??0} 项`,
      data.worker_available?'数值执行可用':'数值执行暂不可用'
    ];
  }

  async function refresh(quiet=false) {
    if (!backend) return;
    clearTimeout(refreshTimer);
    const revision=++refreshRevision, currentSession=session;
    try {
      const [files,jobs,state]=await Promise.all([json('/artifacts?limit=100'),json('/jobs?limit=100'),json('/status')]);
      if (session!==currentSession || refreshRevision!==revision) return;
      backend=state;
      get('capabilities').replaceChildren(...capabilities(state).map(label=>element('span',label,'be-badge')));
      renderArtifacts(files.artifacts);
      renderJobs(jobs.jobs);
      get('submit').disabled=!state.worker_available;
      get('demo').disabled=!state.worker_available;
      if (jobs.jobs.some(job=>activeStates.has(job.status))) refreshTimer=setTimeout(()=>refresh(true),2500);
    } catch(error) {
      if (session===currentSession && refreshRevision===revision) show('status',error.message,true);
      if (!quiet && backend) throw error;
    }
  }

  async function submitJob(payload) {
    const response=await json('/jobs',{method:'POST',body:JSON.stringify(payload),headers:{'Content-Type':'application/json'}});
    show('status',`作业已登记，编号 ${response.job.id.slice(0,12)}。`);
    await refresh();
  }

  get('connect-form').addEventListener('submit',async event=>{
    event.preventDefault();
    const value=get('token').value.trim();
    if (!eligibleOrigin || (localMode && !value)) return;
    const current=++session;
    get('connect').disabled=true;
    show('status','正在验证工作台服务。');
    try {
      const details=await json('/status',{},value);
      if (details.service!=='research-workbench'||details.api_version!==1 || (serverMode&&details.deployment!=='server')) {
        throw new Error('此地址的工作台服务或部署模式无法识别。');
      }
      if (current!==session) return;
      token=value;
      backend=details;
      get('token').value='';
      connectStatus(true);
      show('status',serverMode?'已连接服务器。':'已连接本机服务。');
      await refresh();
    } catch(error) {
      if (current===session) {
        connectStatus(!!backend);
        show('status',error.message,true);
      }
    }
  });

  get('disconnect').addEventListener('click',()=>disconnect());
  get('refresh').addEventListener('click',()=>refresh(true));

  get('upload-form').addEventListener('submit',async event=>{
    event.preventDefault();
    const selected=[...get('file').files], current=session, secret=token;
    const saved=[], errors=[];
    get('upload').disabled=true;
    try {
      for (const file of selected) {
        if (current!==session) break;
        show('upload-feedback',`正在登记 ${file.name}。`);
        try {
          if (file.size>backend?.max_artifact_bytes) throw new Error('超过单文件上限。');
          saved.push(await archive(file,file.name,secret));
        } catch(error) { errors.push(`${file.name}：${error.message}`); }
      }
      if (current!==session) return;
      get('file').value='';
      show('upload-feedback',`已登记 ${saved.length} 项。${errors.length?` ${errors.join(' ')}`:''}`,!!errors.length);
      await refresh(true);
    } finally { get('upload').disabled=false; }
  });

  get('job-form').addEventListener('submit',async event=>{
    event.preventDefault();
    get('submit').disabled=true;
    try {
      await submitJob({model_id:get('model').value,input_id:get('input').value,unit:get('unit').value.trim(),input_kind:get('input-kind').value});
    } catch(error) { show('status',error.message,true); }
    finally { get('submit').disabled=!backend?.worker_available; }
  });

  get('demo').addEventListener('click',async()=>{
    get('demo').disabled=true;
    const current=session, secret=token;
    try {
      const {model, holdout}=window.WorkbenchNumericDemo.create();
      show('status','正在登记模拟模型与独立留出样例。');
      const modelRow=await archive(new Blob([JSON.stringify(model,null,2)+'\n']),'demo-calibration-model.json',secret);
      if (current!==session) return;
      const input=await archive(new Blob([holdout]),'demo-holdout.csv',secret);
      if (current!==session) return;
      await submitJob({model_id:modelRow.id,input_id:input.id,unit:model.provenance.target_unit,input_kind:'demo'});
    } catch(error) { if (current===session) show('status',error.message,true); }
    finally { get('demo').disabled=!backend?.worker_available; }
  });

  window.WorkbenchLocalService=Object.freeze({
    async saveJson(value, name) {
      const item=await archive(new Blob([JSON.stringify(value,null,2)+'\n']),name);
      await refresh(true);
      return item.id;
    }
  });

  connectStatus(false);
  if (serverMode) show('status','尚未连接服务器。点击连接，核对当前站点的账号与服务状态。');
  else if (localMode) show('status','尚未连接本机服务。输入此服务的令牌后连接。');
  else show('status','当前为离线模式。使用服务器服务时，请从管理员提供的 HTTPS 工作台地址打开。');
})();

