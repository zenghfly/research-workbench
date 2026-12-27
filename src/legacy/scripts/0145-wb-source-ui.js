(() => {
  'use strict';
  const api=window.WBResearch, records=api.state.records;
  const $=key=>document.getElementById('re-'+key);
  const catalog=JSON.parse(document.getElementById('wb-source-index').textContent);
  let record=null,note=null,dbPromise=null,imageUrl='',imageVersion=0,visibleImage='',drawing=false,drag=null;
  const status=(msg='',error=false)=>{ $('status').textContent=msg;$('status').dataset.error=String(error);};
  const backButton=document.createElement('button');
  backButton.type='button';backButton.textContent='返回引用位置';backButton.hidden=true;
  document.querySelector('#source-studio .re-toolbar').prepend(backButton);
  backButton.onclick=()=>{backButton.hidden=true;api.back();};
  function database(){
    if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
      const req=indexedDB.open('wb-source-images-v1',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('images');
      req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();dbPromise=null;};resolve(db);};
      req.onerror=()=>{dbPromise=null;reject(Error('浏览器未能打开图版存储。'));};
    });
    return dbPromise;
  }
  async function imageRead(key){
    const db=await database();
    return new Promise((resolve,reject)=>{const req=db.transaction('images').objectStore('images').get(key);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  }
  async function imageWrite(entries, commit){
    if(!entries.length)return;
    const db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('images','readwrite'),s=tx.objectStore('images');
      let remaining=entries.length, undo, failure;
      for(const [key,blob] of entries){
        const request=commit?s.add(blob,key):s.put(blob,key);
        if(commit)request.onsuccess=()=>{
          if(--remaining)return;
          try{undo=commit();}catch(e){failure=e;tx.abort();}
        };
      }
      tx.oncomplete=resolve;
      tx.onabort=()=>{try{undo?.();}catch(e){failure=e;}reject(failure||tx.error||Error('无法保存原图。'));};
    });
  }
  const reader=blob=>new Promise((resolve,reject)=>{const f=new FileReader();f.onload=()=>resolve(f.result);f.onerror=()=>reject(f.error);f.readAsDataURL(blob);});
  function info(){
    const r=record;if(!r)return;
    const url=api.safeUrl(r.url)||(/^10\.\d{4,9}\/\S+$/i.test(r.doi)?'https://doi.org/'+r.doi:'');
    const link=$('original');link.hidden=!url;link.href=url||'#';
    $('image-info').textContent=r.imageName|| (r.asset?'工作台已收录的图版。':'支持 PNG、JPEG 和 WebP。');
  }
  function drawMode(on){drawing=on;drag=null;$('draw').setAttribute('aria-pressed',String(on));$('overlay').dataset.drawing=String(on);}
  function marks(preview=null){
    const overlay=$('overlay');overlay.replaceChildren();$('clearbox').disabled=!note?.box;
    function rect(b,selected,name){
      const p=document.createElementNS('http://www.w3.org/2000/svg','rect');
      for(const [i,k] of ['x','y','width','height'].entries())p.setAttribute(k,b[i]*1000);
      p.setAttribute('stroke',selected?'#004c8c':'#675d58');p.setAttribute('stroke-width',selected?'3':'1.5');
      p.setAttribute('fill',selected?'#c5e7ff':'#ffedbe');p.setAttribute('fill-opacity',selected?'.22':'.12');
      p.setAttribute('vector-effect','non-scaling-stroke');
      if(name){p.dataset.note=name;if(!drawing)p.style.cursor='pointer';}
      overlay.append(p);
    }
    for(const a of record?.annotations||[])if(a.box&&(!preview||a!==note))rect(a.box,a===note,a.id);
    if(preview)rect(preview,true,'');
  }
  async function displayImage(){
    const token=++imageVersion; const r=record;
    if(imageUrl){URL.revokeObjectURL(imageUrl);imageUrl='';}
    $('image').removeAttribute('src');$('viewport').hidden=true;$('image-empty').hidden=false;$('draw').disabled=true;
    $('image-empty').textContent='可以先记录原文链接和图号，取得图版后再加上原图。';
    if(!r || (!r.image&&!r.asset))return;
    try{
      let src;
      if(r.image){const blob=await imageRead(r.image);if(token!==imageVersion)return;if(!blob)throw Error('此浏览器缺少原图。可合并含原图的证据库备份。');src=imageUrl=URL.createObjectURL(blob);}
      else{src=window.WBEmbeddedAsset.get('review-figure-assets',r.asset)?.data;if(!src)throw Error('离线图版未收录，可以从本地补入。');}
      $('image').src=src;await $('image').decode();if(token!==imageVersion)return;
      $('viewport').hidden=false;$('image-empty').hidden=true;$('draw').disabled=false;marks();
    }catch(e){if(token===imageVersion)$('image-empty').textContent=e.message||'图版无法读取。';}
  }
  const fields={name:'title',figure:'figure',doi:'doi',url:'url',availability:'availability'};
  const noteFields={label:'label',subfigure:'figure',excerpt:'excerpt'};
  function selects(){
    $('record').replaceChildren(...records.map(r=>new Option([r.title||'未命名文献',r.figure].filter(Boolean).join(' · '),r.id)));
    if(record)$('record').value=record.id;else $('record').add(new Option('尚无记录',''));
    $('notes').replaceChildren(...(record?.annotations||[]).map((a,i)=>new Option(a.label||('标注 '+(i+1)),a.id)));
    if(note)$('notes').value=note.id;else $('notes').add(new Option('暂无标注',''));
  }
  function render(){
    selects();$('empty').hidden=!!record;$('desk').hidden=!record;api.currentRecord=record?.id||'';
    if(!record)return;
    for(const [id,k] of Object.entries(fields))$(id).value=record[k]||'';
    $('note-fields').hidden=!note;for(const [id,k] of Object.entries(noteFields))$(id).value=note?.[k]||'';
    info();marks();
    const key=[record.id,record.image,record.asset].join('/');
    if(visibleImage!==key){visibleImage=key;drawMode(false);displayImage();}
  }
  function select(id,aid){record=records.find(r=>r.id===id)||records[0]||null;note=record?.annotations.find(a=>a.id===aid)||record?.annotations[0]||null;drawMode(false);render();}
  function save(message){const ok=api.persist();if(ok)status(message||'记录已保存在当前浏览器。');return ok;}
  function addNote(){
    const a={id:api.uid(),label:'',figure:'',excerpt:'',box:null};record.annotations.push(a);note=a;return a;
  }
  function create(fields={}){
    record={id:api.uid(),title:'',doi:'',url:'',figure:'',availability:'待核实',asset:'',image:'',imageName:'',annotations:[],...fields};
    records.push(record);note=null;drawMode(false);render();save();$('name').focus();
  }
  for(const [id,k] of Object.entries(fields))$(id).onchange=()=>{
    if(!record)return;record[k]=$(id).value.trim();info();selects();
    if(save()&&k==='url'&&record.url&&!api.safeUrl(record.url))status('链接已记录。可打开的原文链接需以 https:// 或 http:// 开头。',true);
  };
  for(const [id,k] of Object.entries(noteFields))$(id).onchange=()=>{if(note){note[k]=$(id).value.trim();selects();save();}};
  for(const [id,k] of Object.entries(fields))if($(id).tagName!=='SELECT')$(id).oninput=()=>{
    if(record){record[k]=$(id).value;api.persist(false);}
  };
  for(const [id,k] of Object.entries(noteFields))$(id).oninput=()=>{
    if(note){note[k]=$(id).value;api.persist(false);}
  };
  $('record').onchange=()=>select($('record').value);$('notes').onchange=()=>select(record.id,$('notes').value);
  $('new').onclick=()=>create();$('new-note').onclick=()=>{addNote();drawMode(false);render();save();$('label').focus();};
  for(const [i,c] of catalog.entries())$('catalog').add(new Option([c.title,c.figure].filter(Boolean).join(' · '),String(i)));
  $('add-catalog').onclick=()=>{
    const c=catalog[Number($('catalog').value)];if(!c)return;
    const existing=records.find(r=>r.asset===c.asset&&r.figure===c.figure&&r.url===c.url);
    if(existing)select(existing.id);else create({...c,availability:'已获取图版'});
    $('catalog').closest('details').open=false;
  };
  $('file').onchange=async event=>{
    const file=event.target.files[0],r=record;event.target.value='';if(!file||!r)return;
    try{
      if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('请选择 PNG、JPEG 或 WebP 图版。');
      if((r.image||r.asset)&&r.annotations.some(a=>a.box)&&!confirm('替换原图将清除旧选框，并保留文字标注。继续替换吗？'))return;
      const test=new Image(),u=URL.createObjectURL(file);
      try{test.src=u;await test.decode();}finally{URL.revokeObjectURL(u);}
      const id=api.uid();await imageWrite([[id,file]]);r.image=id;r.imageName=file.name;r.asset='';r.availability='已获取图版';
      for(const a of r.annotations)a.box=null;render();save('原图已存入当前浏览器。');
    }catch(e){status(e.message||'图版导入失败。',true);}
  };
  $('draw').onclick=()=>{drawMode(!drawing);if(drawing)status('在原图上按住并拖动，松开后保存选框。');};
  $('clearbox').onclick=()=>{if(note){note.box=null;marks();save('已移除所选区域。');}};
  const overlay=$('overlay');
  const position=e=>{const b=overlay.getBoundingClientRect();return [Math.min(1,Math.max(0,(e.clientX-b.left)/b.width)),Math.min(1,Math.max(0,(e.clientY-b.top)/b.height))];};
  const rect=(a,b)=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1])];
  overlay.onpointerdown=e=>{
    if(e.button!==0||drag)return;
    if(!drawing){const id=e.target.dataset.note;if(id)select(record.id,id);return;}
    drag={id:e.pointerId,start:position(e)};overlay.setPointerCapture(e.pointerId);e.preventDefault();
  };
  overlay.onpointermove=e=>{if(drag?.id===e.pointerId)marks(rect(drag.start,position(e)));};
  overlay.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return;
    const box=rect(drag.start,position(e));drawMode(false);
    if(box[2]*overlay.clientWidth<3||box[3]*overlay.clientHeight<3){marks();status('请拖出有宽度和高度的选框。');return;}
    if(!note)addNote();note.box=box;render();save('选框已保存，可填写局部位置和核查笔记。');
  };
  overlay.onpointercancel=()=>{drawMode(false);marks();};
  $('export').onclick=async()=>{
    try{
      const data=JSON.parse(JSON.stringify(api.state));const images={};
      for(const r of data.records)if(r.image&&!images[r.image]){
        const b=await imageRead(r.image);if(!b)throw Error('缺少已关联的本地图版，请重新导入图版后再备份。');images[r.image]=await reader(b);
      }
      const blob=new Blob([JSON.stringify({format:'wb-evidence-library',version:1,...data,images})],{type:'application/json'});
      const link=document.createElement('a'),url=URL.createObjectURL(blob);link.href=url;link.download='文献图版与证据库.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
      status('已导出文献、标注、引用关系和本地图版。');
    }catch(e){status(e.message,true);}
  };
  $('import').onchange=async e=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    try{
      const data=JSON.parse(await f.text());if(data.format!=='wb-evidence-library'||data.version!==1)throw Error('请选择本编辑器导出的证据库。');
      const incoming=api.clean(data),images=new Map();
      for(const r of incoming.records){
        if(!r.image||images.has(r.image)||await imageRead(r.image))continue;
        const s=data.images?.[r.image];if(typeof s!=='string'||!/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(s))throw Error('备份中有缺失或无效的图版。');
        const comma=s.indexOf(','),raw=atob(s.slice(comma+1));const buf=Uint8Array.from(raw,ch=>ch.charCodeAt(0));
        const blob=new Blob([buf],{type:s.slice(5,comma-7)});const bitmap=await createImageBitmap(blob);bitmap.close();images.set(r.image,blob);
      }
      await imageWrite([...images]);const n=records.length;const ok=api.merge(incoming);visibleImage='';select(record?.id||incoming.records[0]?.id);
      if(ok)status('已合并 '+(records.length-n)+' 条新记录。已有同编号记录保留当前版本。');
    }catch(err){status(err.message||'备份读取失败。',true);}
  };
  window.addEventListener('wb-open-record',e=>{select(e.detail.record||record?.id,e.detail.annotation);backButton.hidden=!e.detail.canReturn;});
  window.addEventListener('wb-evidence-error',e=>status(e.detail,true));
  api.draftImages = {read:imageRead, commit:imageWrite, encode:reader};
  window.addEventListener('wb-draft-restored',()=>{visibleImage='';select(record?.id,note?.id);});
  window.addEventListener('wb-evidence-changed',()=>{if(!record&&records.length)select(records[0].id);else selects();});
  select(records[0]?.id);if(api.loadIssue)status(api.loadIssue,true);
})();
