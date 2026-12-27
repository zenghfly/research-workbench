(() => {
  'use strict';
  const format = 'wb-source-comparison';
  const fields = [
    ['version','来源版本标识',240],
    ['url','原文链接',1800],
    ['location','页码、图号或面板',240],
    ['coverage','原文覆盖范围',32],
    ['note','核查说明',2200]
  ];
  const coverage = ['未核','仅局部','原文明确整图范围'];
  const blank = () => ({version:'',url:'',location:'',coverage:coverage[0],note:''});
  const views = new WeakMap(), choices = new Map(), session = new Map();
  const id = () => globalThis.crypto?.randomUUID?.() || ('v'+Date.now().toString(36)+Math.random().toString(36).slice(2));
  const ns = key => 'wb.version-notes.1.' + encodeURIComponent(key) + '.';
  const el = (tag,txt='',cls='') => {
    const node=document.createElement(tag);node.textContent=txt;
    if(cls)node.className=cls;return node;
  };
  function button(label,fn){
    const b=el('button',label);b.type='button';b.addEventListener('click',fn);return b;
  }
  function label(text,input){
    const field=el('label',text);field.append(input);return field;
  }
  function safeWeb(value){
    try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)?u.href:'';}
    catch{return '';}
  }
  const timestamp = s => new Date(s).toLocaleString('zh-CN',{hour12:false});
  function clean(raw){
    if(!raw||typeof raw!=='object'||typeof raw.id!=='string'||!/^[a-zA-Z0-9_-]{1,96}$/.test(raw.id))throw Error('记录编号无法识别。');
    if(typeof raw.date!=='string'||!Number.isFinite(Date.parse(raw.date)))throw Error('记录日期无法识别。');
    const result={id:raw.id,date:new Date(raw.date).toISOString()};
    for(const [key,,max] of fields){
      if(typeof raw[key]!=='string'||raw[key].length>max)throw Error('记录字段缺失或长度超出范围。');
      result[key]=raw[key].trim();
    }
    if(!coverage.includes(result.coverage))throw Error('原文覆盖范围无法识别。');
    if(result.url&&!safeWeb(result.url))throw Error('原文链接须以 https:// 或 http:// 开头。');
    return result;
  }
  function read(key){
    const store=ns(key)+'batch.', byId=new Map();
    let warning='';
    try{
      for(let i=0;i<localStorage.length;i++){
        const name=localStorage.key(i);
        if(!name?.startsWith(store))continue;
        try{
          const batch=JSON.parse(localStorage.getItem(name));
          for(const v of batch){const entry=clean(v);byId.set(entry.id,entry);}
        }catch{warning='有一批本地记录无法读取。';}
      }
    }catch{warning='当前浏览器无法读取本地存储。';}
    for(const v of session.get(key)?.values()||[])byId.set(v.id,v);
    const items=[...byId.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
    return {items,warning};
  }
  function put(key,batch){
    if(!batch.length)return true;
    try{localStorage.setItem(ns(key)+'batch.'+id(),JSON.stringify(batch));return true;}
    catch{
      if(!session.has(key))session.set(key,new Map());
      for(const v of batch)session.get(key).set(v.id,v);
      return false;
    }
  }
  function archive(key,title,items){
    const raw={format,schemaVersion:1,recordId:key,title,exportedAt:new Date().toISOString(),records:items};
    const blob=new Blob([JSON.stringify(raw,null,2)],{type:'application/json;charset=utf-8'});
    const href=URL.createObjectURL(blob),a=el('a');
    a.href=href;a.download=(title||key).replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').slice(0,90)+'_来源版本核查.json';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),5000);
  }
  function comparison(key,a,b){
    const empty=v=>!v||(key==='coverage'&&v===coverage[0]);
    if(empty(a)&&empty(b))return ['gap','双方均待补'];
    if(empty(a)||empty(b))return ['gap',empty(a)?'A 待补':'B 待补'];
    return a===b?['same','记录值一致']:['change','记录值不同'];
  }
  function writeValue(cell,key,value){
    if(!value){cell.append(el('span','未填写','vn-missing'));return;}
    if(key==='url'&&safeWeb(value)){
      const link=el('a',value);link.href=safeWeb(value);link.target='_blank';link.rel='noopener noreferrer';cell.append(link);
    }else cell.textContent=value;
  }
  function mount(host,recordId,title){
    if(!host||!recordId)return;
    const key=String(recordId);title=String(title||key);
    if(views.get(host)?.key===key&&host.querySelector('.vn-studio')){views.get(host).refresh();return;}
    const root=el('section','','vn-studio');root.dataset.vnRecord=key;
    root.setAttribute('aria-label','来源版本对照');
    host.replaceChildren(root);
    const storedChoice=choices.get(key)||{};let {a='',b=''}=storedChoice;
    let items=[],draft=blank(),storageWarning='';
    try {
      const saved=JSON.parse(sessionStorage.getItem(ns(key)+'draft')||'null');
      if(saved)for(const [field,,max] of fields)if(typeof saved[field]==='string')draft[field]=saved[field].slice(0,max);
    }catch{}
    const heading=el('div','','vn-heading'),name=el('div');
    name.append(el('h3','来源版本对照'),el('p','按原文或存档版本保存核查记录，可逐字段比较同一条目的两次记录。'));
    const count=el('span','','vn-count');heading.append(name,count);root.append(heading);
    const formWrap=el('details','','vn-form-wrap'),summary=el('summary','新增版本核查记录');
    const form=el('form','','vn-form'),inputs={};
    const feedback=el('p','','vn-feedback');feedback.setAttribute('role','status');
    const say=(msg,problem=false)=>{feedback.textContent=msg;feedback.dataset.problem=String(problem);};
    const saveDraft=()=>{
      draft=Object.fromEntries(fields.map(([f])=>[f,inputs[f].value]));
      try{sessionStorage.setItem(ns(key)+'draft',JSON.stringify(draft));}catch{}
    };
    for(const [field,caption,max] of fields){
      const node=field==='coverage'?el('select'):field==='note'?el('textarea'):el('input');
      node.dataset.vnField=field;
      if(field==='coverage')for(const value of coverage)node.add(new Option(value,value));
      else{node.maxLength=max;if(field==='url')node.type='url';}
      if(field==='version')node.placeholder='如修订号、发布日期或存档版本';
      if(field==='location')node.placeholder='如 p. 6，Fig. 2b';
      if(field==='note'){node.rows=2;node.placeholder='原文明确支持了什么，哪些内容仍待查';}
      node.value=draft[field];if(field==='coverage'&&!node.value)node.value=coverage[0];
      node.addEventListener(field==='coverage'?'change':'input',saveDraft);
      inputs[field]=node;form.append(label(caption,node));
    }
    const save=el('button','保存此版本记录','vn-primary');save.type='submit';form.append(save);
    formWrap.append(summary,form);root.append(formWrap);
    const tools=el('div','','vn-actions');
    const ex=button('导出记录 JSON',()=>{archive(key,title,items);say('已导出当前条目的核查记录。');});
    const file=el('input');file.type='file';file.accept='.json,application/json';file.hidden=true;
    const im=button('合并记录备份',()=>file.click());tools.append(ex,im,file);root.append(tools,feedback);
    const message=el('p','','vn-empty');
    const controls=el('div','','vn-choices');
    const selA=el('select'),selB=el('select');selA.dataset.vnPicker='A';selB.dataset.vnPicker='B';
    const fieldA=label('记录 A',selA),fieldB=label('记录 B',selB);
    controls.append(fieldA,fieldB);root.append(message,controls);
    const wrap=el('div','','vn-compare'),table=el('table');wrap.append(table);root.append(wrap);
    function paintTable(){
      a=selA.value;b=items.length>1?selB.value:'';
      choices.set(key,{a,b});
      const first=items.find(v=>v.id===a),second=b&&items.find(v=>v.id===b);
      table.replaceChildren();if(!first)return;
      const header=el('thead'),tr=el('tr');
      for(const value of second?['字段','记录 A','记录 B','对照结果']:['字段','当前记录']){
        const cell=el('th',value);cell.scope='col';tr.append(cell);
      }
      header.append(tr);const body=el('tbody');table.append(header,body);
      for(const [field,caption] of fields){
        const row=el('tr'),attr=el('th',caption);attr.scope='row';row.dataset.vnRow=field;
        const v1=el('td');v1.dataset.side=second?'A':'值';writeValue(v1,field,first[field]);
        row.append(attr,v1);
        if(second){
          const v2=el('td');v2.dataset.side='B';writeValue(v2,field,second[field]);
          const [style,word]=comparison(field,first[field],second[field]);
          const verdict=el('td');verdict.dataset.side='对照';verdict.append(el('span',word,'vn-result vn-'+style));
          row.append(v2,verdict);
        }
        body.append(row);
      }
    }
    function repaint(){
      const {items:loaded,warning}=read(key);items=loaded;storageWarning=warning;
      count.textContent=items.length+' 条记录';ex.disabled=!items.length;
      message.hidden=items.length>1;controls.hidden=wrap.hidden=!items.length;
      message.textContent=items.length?'已保存首条记录。添加另一个来源版本后即可对照。':'尚无版本记录。可先登记当前手头的原文版本和图号。';
      if(!items.length){formWrap.open=true;return;}
      if(!items.some(v=>v.id===a))a=items[Math.max(0,items.length-2)].id;
      if(!items.some(v=>v.id===b)||b===a)b=items.findLast(v=>v.id!==a)?.id||'';
      const makeOptions=()=>items.map((v,i)=>new Option((i+1)+' · '+(v.version||'版本标识待补')+' · '+timestamp(v.date),v.id));
      selA.replaceChildren(...makeOptions());selB.replaceChildren(...makeOptions());selA.value=a;selB.value=b;
      fieldB.hidden=items.length<2;paintTable();
    }
    function change(side){
      if(items.length>1&&selA.value===selB.value){
        const other=side==='a'?selB:selA,prior=side==='a'?a:b;
        other.value=prior&&prior!==(side==='a'?selA:selB).value?prior:items.find(v=>v.id!==selA.value)?.id||'';
      }
      paintTable();
    }
    selA.onchange=()=>change('a');selB.onchange=()=>change('b');
    function applied(batch){
      const ok=put(key,batch);
      if(batch.length){a=items.at(-1)?.id||batch[0].id;b=batch.at(-1).id;}
      repaint();formWrap.open=false;
      return ok;
    }
    form.onsubmit=e=>{
      e.preventDefault();const values=Object.fromEntries(fields.map(([f])=>[f,inputs[f].value.trim()]));
      if(!values.version&&!values.url&&!values.note&&!values.location&&values.coverage===coverage[0]){
        say('请填写版本、出处或核查说明后保存。',true);inputs.version.focus();return;
      }
      try{
        const entry=clean({...values,id:id(),date:new Date().toISOString()});
        const saved=applied([entry]);for(const [k] of fields)inputs[k].value=blank()[k];saveDraft();
        say(saved?'已保存版本记录。':'此记录仅保留在当前页面，可用「导出记录 JSON」备份。',!saved);
      }catch(error){say(error.message,true);}
    };
    file.onchange=async()=>{
      const f=file.files[0];file.value='';if(!f)return;
      try{
        const data=JSON.parse(await f.text());
        if(data.format!==format||data.schemaVersion!==1||!Array.isArray(data.records))throw Error('请选择来源版本对照导出的 JSON。');
        if(data.recordId!==key)throw Error('该备份属于另一个条目，请切换到对应条目后合并。');
        const known=new Map(read(key).items.map(v=>[v.id,v])),batch=[];
        for(const raw of data.records){
          const item=clean(raw),old=known.get(item.id);
          if(old){if(JSON.stringify(old)!==JSON.stringify(item))throw Error('备份含同编号但内容不同的记录，请核对原备份。');}
          else{known.set(item.id,item);batch.push(item);}
        }
        if(!batch.length){say('本条目已包含备份中的全部记录。');return;}
        const saved=applied(batch);
        say(saved?'已合并 '+batch.length+' 条记录。':'已在当前页面合并，可用「导出记录 JSON」备份。',!saved);
      }catch(error){say(error instanceof SyntaxError?'备份文件无法解析。':error.message,true);}
    };
    views.set(host,{key,refresh:repaint});repaint();if(storageWarning)say(storageWarning,true);
  }
  window.addEventListener('storage',evt=>{
    if(evt.key&&!evt.key.startsWith('wb.version-notes.1.'))return;
    for(const root of document.querySelectorAll('.vn-studio')){
      if(!evt.key||evt.key.startsWith(ns(root.dataset.vnRecord)))views.get(root.parentElement)?.refresh();
    }
  });
  window.WBVersionNotes={mount};
})();