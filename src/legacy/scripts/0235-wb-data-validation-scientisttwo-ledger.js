
(() => {
  const root = document.getElementById('scientisttwo-workbench');
  const storage = window.WorkbenchDataFiles;
  if (!root || !storage) return;

  const field = key=>root.querySelector(`#st-${key}`);
  const schema = 'workbench.research-iteration/v1';
  const statuses = new Map([['planned','已计划'],['revise','需补证'],['pass','人工复核通过'],['hold','暂缓']]);
  const fields = [
    ['task','任务编号',120,true], ['question','研究问题',1400,true], ['change','本轮变化',1400,true],
    ['lock','数据与版本',1600,true], ['metric','基线、指标与判据',1600,true], ['evidence','证据与主要局限',2000,false], ['reviewer','复核人',120,false],
  ];
  const frozen = ['mode','question','change','lock','metric'];
  const controls = [...fields.map(([key])=>key),'round','decision','mode'];
  const records = new Map();
  const limit = 200;
  let importRevision = 0;

  function node(tag,text) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
  }

  function status(message,error=false) {
    field('status').textContent=message;
    field('status').dataset.kind=error?'error':'status';
  }

  function validate(raw) {
    if (!raw || typeof raw.id!=='string' || !/^st-[a-f0-9]{32}$/u.test(raw.id)
        || typeof raw.recorded_at!=='string' || !Number.isFinite(Date.parse(raw.recorded_at))
        || !Number.isSafeInteger(raw.round) || raw.round<1 || raw.round>9999 || !statuses.has(raw.decision)
        || !['project','demo'].includes(raw.mode)) throw new Error('记录编号、轮次、模式、时间或状态无效。');
    const decision = {id:raw.id,recorded_at:new Date(raw.recorded_at).toISOString(),round:raw.round,mode:raw.mode,decision:raw.decision};
    for (const [key,label,max,required] of fields) {
      const text = raw[key];
      if (typeof text!=='string' || text.length>max || (required && !text.trim())) throw new Error(`请填写有效的${label}。`);
      decision[key] = text.trim();
    }
    if (decision.decision==='pass' && (!decision.evidence || !decision.reviewer)) {
      throw new Error('记录人工复核通过前，请填写证据或运行编号以及复核人。');
    }
    return decision;
  }

  function history() {
    return [...records.values()].sort((a,b)=>a.recorded_at.localeCompare(b.recorded_at)||a.id.localeCompare(b.id));
  }

  function merge(input) {
    if (!Array.isArray(input) || input.length>limit) throw new Error('台账格式无效或记录数超过 200 条。');
    const merged = new Map(records);
    const locked = new Map([...records.values()].map(entry=>[JSON.stringify([entry.task,entry.round]),entry]));
    for (const raw of input) {
      const entry = validate(raw);
      const before = merged.get(entry.id);
      if (before && JSON.stringify(before)!==JSON.stringify(entry)) throw new Error('导入记录编号相同但内容冲突。');
      const scope = JSON.stringify([entry.task,entry.round]);
      const plan = locked.get(scope);
      if (plan && frozen.some(key=>entry[key]!==plan[key])) {
        throw new Error(`${entry.task} 第 ${entry.round} 轮的计划已登记。改变问题、数据、判据或本轮变化时，请另起一轮。`);
      }
      locked.set(scope,entry);
      merged.set(entry.id,entry);
    }
    if (merged.size>limit) throw new Error('合并后超过单份台账的 200 条记录。');
    const added = merged.size-records.size;
    for (const [id,entry] of merged) records.set(id,entry);
    return added;
  }

  function fillForm(values) {
    for (const key of controls) if (values[key]!==undefined) field(key).value=values[key];
  }

  function continueRound(entry, next) {
    const related = [...records.values()].filter(record=>record.task===entry.task);
    const round = next ? Math.max(...related.map(record=>record.round))+1 : entry.round;
    if (round>9999) { status('已达到台账支持的最大轮次。'); return; }
    fillForm(next?{...entry,round,change:'',evidence:'',reviewer:'',decision:'planned'}:entry);
    status(next ? '已准备下一轮。请填写新的变化，并检查是否需要新的独立留出数据。' : '已带入本轮配置。补充证据、状态或复核人后保存。');
    field(next?'change':'evidence').focus();
  }

  function render() {
    const entries = history().reverse();
    const cards = entries.map(record=>{
      const details = node('details');
      details.className='dv-disclosure st-entry';
      const decision=record.mode==='demo'&&record.decision==='pass'?'演练复核通过':statuses.get(record.decision);
      const mode=record.mode==='demo'?' · 模拟演练':'';
      details.append(node('summary',`${record.task} · 第 ${record.round} 轮 · ${decision}${mode}`));
      const time=node('p',new Date(record.recorded_at).toLocaleString('zh-CN'));
      time.className='dv-muted';
      details.append(time);
      const meta=node('dl');
      for (const [key,label] of fields) if (key!=='task' && record[key]) meta.append(node('dt',label),node('dd',record[key]));
      details.append(meta);
      if (record.evidence && entries.some(other=>other.task===record.task && other.round!==record.round && other.evidence===record.evidence)) {
        const note=node('p','其他轮次已登记相同证据，请核对是否复用了留出结果。');
        note.className='dv-muted';
        details.append(note);
      }
      const actions=node('div');
      actions.className='dv-actions';
      for (const [label,next] of [['续记本轮',false],['准备下一轮',true]]) {
        const button=node('button',label);
        button.type='button';
        button.addEventListener('click',()=>continueRound(record,next));
        actions.append(button);
      }
      details.append(actions);
      return details;
    });
    field('ledger').replaceChildren(...(cards.length?cards:[node('p','暂无研究迭代记录。')]));
    field('export').disabled=!cards.length;
  }

  field('demo').addEventListener('click',()=>{
    fillForm({task:'DEMO-CAL-01',round:1,mode:'demo',
      question:'工作台岭回归对模拟仪器读数的误差比中位数基线低多少？',
      change:'保持输入与批次划分一致，将历史中位数基线替换为冻结的岭回归预测。',
      lock:'服务器代码及模型复用示例，demo-calibration-1。独立留出 30 条、5 个模拟批次。',
      metric:'同一留出批次等权比较 MAE。先跑通输出核对，再按预设阈值复核正式项目。',
      evidence:'模拟案例由工作台生成，待记录实际导出的 run-manifest.json。',reviewer:'',decision:'planned'});
    status('已载入模拟仪器案例。');
    field('question').focus();
  });

  field('form').addEventListener('submit',event=>{
    event.preventDefault();
    try {
      const bytes=globalThis.crypto.getRandomValues(new Uint8Array(16));
      const id='st-'+Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');
      const values=Object.fromEntries(controls.map(key=>[key,field(key).value]));
      const entry={...values,id,recorded_at:new Date().toISOString(),round:Number(values.round)};
      merge([entry]);
      render();
      status(`已记录 ${values.task.trim()} 第 ${entry.round} 轮，累计 ${records.size} 条版本记录。`);
    } catch(error) { status(error.message,true); }
  });

  field('import').addEventListener('change',async event=>{
    const input=event.currentTarget,file=input.files[0],revision=++importRevision;
    if (!file) return;
    try {
      if (file.size>8*1024*1024) throw new Error('请选择 8 MiB 以内的台账。');
      const raw=await file.text();
      if (revision!==importRevision) return;
      let incoming;
      try { incoming=JSON.parse(raw); } catch { throw new Error('台账不是可读取的 JSON 文件。'); }
      if (incoming?.schema!==schema) throw new Error('请选择此板块导出的研究迭代台账。');
      const added=merge(incoming.records);
      render();
      status(`已导入 ${added} 条新增记录，累计 ${records.size} 条。`);
    } catch(error) {
      if (revision===importRevision) status(error.message,true);
    } finally {
      if (revision===importRevision) input.value='';
    }
  });

  field('export').addEventListener('click',()=>{
    const payload={schema,exported_at:new Date().toISOString(),records:history()};
    storage.download(new Blob([JSON.stringify(payload,null,2)+'\n'],{type:'application/json;charset=utf-8'}),'ScientistTwo_研究迭代记录.json');
  });
})();

