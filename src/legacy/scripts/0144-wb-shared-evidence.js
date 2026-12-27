(() => {
  'use strict';
  const uid = () => globalThis.crypto?.randomUUID?.() || ('r'+Date.now().toString(36)+Math.random().toString(36).slice(2));
  const keyName = 'workbench.research.evidence.v1';
  const statuses = ['原文明示','据图推断','待核实'];
  const validId = v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(v);
  const plain = (s,limit) => typeof s === 'string' ? s.slice(0,limit) : '';
  const safeUrl = s => {
    try { const u=new URL(s); return ['https:','http:'].includes(u.protocol)?u.href:''; } catch { return ''; }
  };
  const blank = () => ({records:[],bindings:Object.create(null)});
  const box = r => Array.isArray(r) && r.length===4 && r.every(x=>Number.isFinite(x)&&x>=0&&x<=1) &&
    r[2]>0 && r[3]>0 && r[0]+r[2]<=1.00001 && r[1]+r[3]<=1.00001 ? r : null;
  function clean(input) {
    if (!input || !Array.isArray(input.records) || !input.bindings || typeof input.bindings!=='object') throw Error('证据库格式无法识别。');
    const out=blank(), known=new Map();
    for (const r of input.records) {
      if (!r || !validId(r.id) || known.has(r.id) || !Array.isArray(r.annotations)) throw Error('文献记录编号无效或重复。');
      const notes=new Set();
      const annotations=r.annotations.map(a=>{
        if (!a || !validId(a.id) || notes.has(a.id)) throw Error('标注编号无效或重复。');
        notes.add(a.id);
        return {id:a.id,label:plain(a.label,140),figure:plain(a.figure,100),excerpt:plain(a.excerpt,2200),box:box(a.box)};
      });
      const record={id:r.id,title:plain(r.title,240),figure:plain(r.figure,100),doi:plain(r.doi,240),url:plain(r.url,1600),
        availability:plain(r.availability,40)||'待核实',asset:validId(r.asset)?r.asset:'',image:validId(r.image)?r.image:'',
        imageName:plain(r.imageName,240),annotations};
      known.set(r.id,notes);
      out.records.push(record);
    }
    for (const [k,v] of Object.entries(input.bindings)) {
      if (!k || k.length>300 || !v || !known.has(v.record) || (v.annotation && !known.get(v.record).has(v.annotation)) || !statuses.includes(v.status)) continue;
      out.bindings[k]={record:v.record,annotation:v.annotation||'',status:v.status};
    }
    return out;
  }
  let state=blank(),loadIssue='';
  try {const s=localStorage.getItem(keyName);if(s)state=clean(JSON.parse(s));}
  catch {loadIssue='浏览器证据库读取失败。可从备份恢复。';}
  const panels=new Map();
  const getBinding=k=>{
    const ref=state.bindings[k]; if(!ref) return null;
    const record=state.records.find(r=>r.id===ref.record);
    return record?{record,annotation:record.annotations.find(a=>a.id===ref.annotation)||null,status:ref.status}:null;
  };
  const formatBinding=k=>{
    const b=getBinding(k); if(!b)return '';
    const r=b.record,a=b.annotation;
    return [r.title||'未命名文献',r.figure,a?.figure,a?.label,b.status,
      r.doi?'DOI '+r.doi:'',safeUrl(r.url)].filter(Boolean).join(' · ');
  };
  const dom=(tag,txt)=>{const n=document.createElement(tag);if(txt)n.textContent=txt;return n;};
  const btn=(label,fn)=>{const b=dom('button',label);b.type='button';b.addEventListener('click',fn);return b;};
  let dialog=null;
  function renderBinding(el,k){
    el.replaceChildren(); el.classList.add('re-bind'); const b=getBinding(k);
    if(b) el.append(dom('p',[b.record.title||'未命名文献',b.record.figure,b.annotation?.figure,b.annotation?.label,b.status].filter(Boolean).join(' · ')));
    const actions=dom('div');actions.className='re-binding-actions';
    actions.append(btn(b?'更改依据':'关联文献依据',()=>openPicker(k)));
    if(b)actions.append(btn('查看原图与标注',()=>openRecord(b.record.id,b.annotation?.id,k,false)));
    el.append(actions);
  }
  function pickBinding(el,k){if(!el)return;el.dataset.wbRef=k;renderBinding(el,k);}
  function changed(){
    for(const el of document.querySelectorAll('[data-wb-ref]'))renderBinding(el,el.dataset.wbRef);
    window.dispatchEvent(new Event('wb-evidence-changed'));
  }
  function persist(announce=true){
    let error='';
    try{localStorage.setItem(keyName,JSON.stringify(state));}
    catch{error='浏览器未能保存证据库。请导出备份，以免关闭后丢失。';}
    window.dispatchEvent(new Event('wb-draft-edited'));
    if(announce)changed();
    if(error) window.dispatchEvent(new CustomEvent('wb-evidence-error',{detail:error}));
    return !error;
  }
  const collection=keys=>{
    const ids=new Set();const bindings=Object.create(null);
    for(const k of keys){const v=state.bindings[k];if(v){ids.add(v.record);bindings[k]=v;}}
    return {bindings,records:state.records.filter(r=>ids.has(r.id))};
  };
  function merge(input){
    const incoming=clean(input);
    const ids=new Set(state.records.map(r=>r.id));
    for(const r of incoming.records)if(!ids.has(r.id))state.records.push(r);
    for(const [k,r] of Object.entries(incoming.bindings)){
      const dest=state.records.find(rec=>rec.id===r.record);
      if(!state.bindings[k]&&dest&&(!r.annotation||dest.annotations.some(a=>a.id===r.annotation)))state.bindings[k]=r;
    }
    return persist();
  }
  let goBack=null;
  function openRecord(record,annotation,key,resume){
    if(dialog?.open)dialog.close();
    if(!location.hash.startsWith('#source-studio'))goBack={hash:location.hash||'#home',key,resume};
    location.hash='source-studio';
    window.dispatchEvent(new CustomEvent('wb-open-record',{detail:{record,annotation,canReturn:!!goBack}}));
  }
  function back(){
    if(!goBack)return;
    const to=goBack;goBack=null;location.hash=to.hash;
    if(to.resume)setTimeout(()=>openPicker(to.key),50);
    else setTimeout(()=>{const el=[...document.querySelectorAll('[data-wb-ref]')].find(n=>n.dataset.wbRef===to.key);el?.querySelector('button')?.focus();},50);
  }
  function openPicker(k){
    if(!dialog){dialog=dom('dialog');dialog.className='re-dialog';dialog.setAttribute('aria-label','选择文献依据');document.body.append(dialog);}
    const b=getBinding(k); dialog.replaceChildren(dom('h3','关联文献依据'));
    const close=()=>dialog.close();
    if(!state.records.length){
      dialog.append(dom('p','先建立一条文献记录，再将它关联到当前对象。'),btn('前往原图与证据',()=>openRecord(null,null,k,true)),btn('关闭',close));
    }else{
      const field=(name,select)=>{const l=dom('label',name);l.append(select);dialog.append(l);};
      const records=dom('select');records.id='re-pick-record';
      for(const r of state.records)records.add(new Option((r.title||'未命名文献')+(r.figure?' · '+r.figure:''),r.id));
      records.value=b?.record.id||window.WBResearch.currentRecord||state.records[0].id;
      if(records.selectedIndex<0)records.selectedIndex=0;
      const notes=dom('select');notes.id='re-pick-note';
      const update=()=>{
        const r=state.records.find(r=>r.id===records.value);
        notes.replaceChildren(new Option('整张图版',''),...r.annotations.map((a,i)=>new Option([a.label||('标注 '+(i+1)),a.figure].filter(Boolean).join(' · '),a.id)));
      };
      update(); if(b?.annotation)notes.value=b.annotation.id;
      records.onchange=update;
      const grade=dom('select');grade.id='re-pick-status';for(const s of statuses)grade.add(new Option(s,s));grade.value=b?.status||'待核实';
      field('文献与图号',records);field('证据位置',notes);field('此处主张的依据',grade);
      const actions=dom('div');actions.className='re-tools';
      const apply=btn('保存关联',()=>{state.bindings[k]={record:records.value,annotation:notes.value,status:grade.value};persist();close();});
      apply.className='re-apply';actions.append(apply,btn('查看或新增记录',()=>openRecord(records.value,notes.value,k,true)),btn('取消',close));
      if(b)actions.append(btn('解除关联',()=>{delete state.bindings[k];persist();close();}));
      dialog.append(actions);
    }
    if(!dialog.open)dialog.showModal();
  }
  window.WBResearch={uid,panels,pickBinding,getBinding,formatBinding,registerPanel(p){panels.set(p.id,p);window.dispatchEvent(new Event('wb-panels-changed'));},
    collection,merge,state,clean,safeUrl,persist,back,loadIssue,currentRecord:''};
})();
