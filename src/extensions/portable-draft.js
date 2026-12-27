(function portableDraft(){
  'use strict';
  const schema='workbench.local-draft/v1';
  const evidenceKey='workbench.research.evidence.v1';
  const composerKey='workbench.figure-composer.v1';
  const markerKey='workbench.draft.export-index.v1';
  const limit=100*1024*1024;
  const kinds=['sources','annotations','evidence_bindings','composer_snapshots'];
  const labels={sources:'文献',annotations:'标注',evidence_bindings:'关联',composer_snapshots:'组图'};
  const idFields={sources:'id',annotations:'panel_id',evidence_bindings:'link_id',composer_snapshots:'id'};
  const keyOf=(kind,row)=>kind==='annotations'?JSON.stringify([row.record_id,row.panel_id]):row[idFields[kind]];
  const requireThat=(ok,msg)=>{if(!ok)throw new Error(msg);};
  const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
  const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(v);
  const canonical=value=>JSON.stringify(value,(_,val)=>object(val)?Object.fromEntries(Object.keys(val).sort().map(k=>[k,val[k]])):val);
  const digest=async bytes=>{
    requireThat(globalThis.crypto?.subtle,'当前环境不能计算 SHA-256。请用本地文件或 HTTPS 打开工作台。');
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  };
  const fingerprint=value=>digest(new TextEncoder().encode(canonical(value)));
  function snapshot(evidence, composer) {
    const result={sources:[],annotations:[],evidence_bindings:[],composer_snapshots:[]};
    for(const {annotations,...source} of evidence.records){
      result.sources.push(source);
      for(const {id:panel_id,...fields} of annotations) result.annotations.push({record_id:source.id,panel_id,...fields});
    }
    for(const [link_id,value] of Object.entries(evidence.bindings)) result.evidence_bindings.push({link_id,...value});
    if(composer) result.composer_snapshots.push({id:'current',canvas:composer});
    return structuredClone(result);
  }
  function unpack(draft){
    const byId=new Map(draft.sources.map(source=>[source.id,{...source,annotations:[]}]));
    for(const {record_id,panel_id,...note} of draft.annotations){
      requireThat(byId.has(record_id),'标注引用的文献缺失。');
      byId.get(record_id).annotations.push({id:panel_id,...note});
    }
    const bindings=Object.create(null);
    for(const {link_id,...binding} of draft.evidence_bindings) bindings[link_id]=binding;
    return {records:[...byId.values()],bindings};
  }
  function checkStructure(data,clean){
    for(const kind of kinds){
      requireThat(Array.isArray(data[kind]),'缺少有效的'+labels[kind]+'列表。');
      const found=new Set();
      for(const row of data[kind]){
        const field=idFields[kind],key=keyOf(kind,row);
        requireThat(object(row)&&(kind==='evidence_bindings'
          ? typeof row[field]==='string'&&row[field].length>0&&row[field].length<=300
          : id(row[field]))&&!found.has(key),'重复或无效的'+labels[kind]+'编号。');
        found.add(key);
      }
    }
    const unpacked=unpack(data);
    requireThat(canonical(clean(unpacked))===canonical(unpacked),'文献、标注或关联不能无损还原，请检查字段与引用。');
    const canvases=data.composer_snapshots;
    requireThat(canvases.length<=1,'只能导入一个当前组图画布。');
    if(canvases.length){
      const {id:key,canvas:c}=canvases[0];
      const range=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;
      requireThat(key==='current'&&object(c)&&c.version===1&&typeof c.name==='string'&&typeof c.legend==='string'&&
        ['sans','serif'].includes(c.font)&&range(c.width,360,2400)&&range(c.height,220,2400)&&range(c.size,11,30)&&Array.isArray(c.panels),'组图画布格式无效。');
      const known=new Set();
      for(const p of c.panels){
        requireThat(object(p)&&id(p.id)&&!known.has(p.id)&&typeof p.svg==='string'&&Array.isArray(p.keys)&&p.keys.every(k=>typeof k==='string')&&
          ['source','kind','letter','baseCaption','caption'].every(k=>typeof p[k]==='string')&&
          range(p.x,0,c.width)&&range(p.y,0,c.height)&&range(p.w,1,c.width)&&range(p.h,1,c.height),'组图面板内容或位置无效。');
        known.add(p.id);
      }
    }
  }
  function differences(local,incoming){
    const result=[];
    for(const kind of kinds){
      const current=new Map(local[kind].map(row=>[keyOf(kind,row),row]));
      for(const item of incoming[kind]){
        const key=keyOf(kind,item),previous=current.get(key);
        if(previous&&canonical(previous)===canonical(item)) continue;
        result.push({kind,key,previous,item,conflict:!!previous});
      }
    }
    return result;
  }
  function merge(local,changes){
    const result={};
    for(const kind of kinds){
      const rows=new Map(local[kind].map(row=>[keyOf(kind,row),row]));
      for(const change of changes.filter(c=>c.kind===kind&&(!c.conflict||c.useFile))) rows.set(change.key,change.item);
      result[kind]=Array.from(rows.values());
    }
    return result;
  }
  async function validateFile(data,clean){
    requireThat(object(data)&&data.$schema===schema,'文件的草稿协议或版本不受支持。');
    const {draft_sha256,...payload}=data;
    requireThat(typeof draft_sha256==='string'&&draft_sha256===await fingerprint(payload),'草稿 SHA-256 校验失败，文件可能被更改或截断。');
    requireThat(typeof data.exported_at==='string'&&Number.isFinite(Date.parse(data.exported_at))&&typeof data.source_workbench_version==='string'&&object(data.images),'缺少版本、日期或图版目录。');
    checkStructure(data,clean);
    const referenced=new Set(data.sources.map(s=>s.image).filter(Boolean));
    requireThat(Object.keys(data.images).length===referenced.size&&[...referenced].every(k=>Object.hasOwn(data.images,k)),'图版文件与文献引用不一致。');
    return data;
  }
  // If the second localStorage write fails, restore the first store before live editors reload.
  function writeStores(store,writes){
    const applied=[];
    const undo=()=>{for(const [key,old] of applied.reverse()){if(old===null)store.removeItem(key);else store.setItem(key,old);}};
    try{
      for(const [key,value] of writes){
        const before=store.getItem(key);
        if(value===before)continue;
        store.setItem(key,value);applied.push([key,before]);
      }
    }catch(e){
      undo();
      throw e;
    }
    return undo;
  }
  async function indexSnapshot(data){
    const index=Object.create(null);
    for(const kind of kinds) for(const row of data[kind]) index[JSON.stringify([kind,keyOf(kind,row)])]=await fingerprint(row);
    return index;
  }
  function deltaCount(a,b){return [...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>a[k]!==b[k]).length;}
  if(typeof module!=='undefined'&&module.exports&&typeof document==='undefined'){
    module.exports={snapshot,unpack,checkStructure,differences,merge,validateFile,writeStores,indexSnapshot,deltaCount,fingerprint};return;
  }
  function mount(){
    const host=document.getElementById('platform-maintenance'), api=window.WBResearch;
    if(!host||!api||document.getElementById('wb-portable-draft'))return;
    function element(tag,text){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;}
    function button(text,handler){const el=element('button',text);el.type='button';el.addEventListener('click',handler);return el;}
    const panel=element('section');panel.id='wb-portable-draft';panel.className='wpp-block';panel.tabIndex=-1;
    const summary=element('p'),status=element('p');status.setAttribute('role','status');
    const tools=element('div');tools.className='wb-draft-actions';
    const author=element('input');author.maxLength=120;author.autocomplete='off';const authorLabel=element('label','记录人（可选）');authorLabel.append(author);
    const file=element('input');file.type='file';file.accept='.json,application/json';file.hidden=true;
    const preview=element('div');preview.className='wb-draft-preview';
    let foreign=false,working=false,plan=null,checkpoint=null,timer=0,revision=0,dirty=false;
    let last={};try{const value=JSON.parse(localStorage.getItem(markerKey)||'{}');if(object(value))last=value;}catch{}
    const current=()=>snapshot(api.state,api.composerDraft?.read());
    const note=message=>{status.textContent=message;};
    const open=()=>{
      location.hash='data-validation/platform-maintenance';
      window.setTimeout(()=>{panel.focus({preventScroll:true});panel.scrollIntoView({block:'center'});},180);
    };
    const badge=button('本地草稿未导出',open);badge.className='wb-draft-badge';badge.hidden=true;
    const toolbar=document.getElementById('compact-toolbar')||document.querySelector('.edition-top .top-actions');
    (toolbar||host).append(badge);
    const navigate=()=>button('草稿迁移',open);
    document.querySelector('#source-studio .re-toolbar')?.append(navigate());
    document.getElementById('fc-svg')?.parentElement?.append(navigate());
    function beforeLeave(e){e.preventDefault();e.returnValue='';}
    function setDirty(v,label){
      if(v!==dirty){dirty=v;if(v)window.addEventListener('beforeunload',beforeLeave);else window.removeEventListener('beforeunload',beforeLeave);}
      badge.hidden=!v;badge.textContent=label||'本地草稿未导出';badge.title=badge.textContent+' · 打开草稿迁移';
    }
    async function refresh(){
      const epoch=++revision;
      const value=current();
      summary.textContent=kinds.map(k=>`${labels[k]} ${value[k].length}`).join('　');
      try{
        const n=deltaCount(await indexSnapshot(value),last);
        if(epoch===revision)setDirty(n>0,`本地草稿未导出（${n} 项）`);
      }catch(e){if(epoch===revision&&kinds.some(k=>value[k].length)){setDirty(true);note(e.message);}}
    }
    function edited(){revision++;setDirty(true);clearTimeout(timer);timer=setTimeout(refresh,350);}
    const run=async fn=>{
      if(working)return;working=true;
      try{await fn();}catch(e){note(e.message||'操作失败。');}finally{working=false;}
    };
    const exportButton=button('导出草稿文件',()=>run(async()=>{
      const value=current(),images=Object.create(null);let bytesRead=0;
      for(const source of value.sources){
        if(!source.image||Object.hasOwn(images,source.image))continue;
        const image=await api.draftImages.read(source.image);
        requireThat(image,'缺少文献关联的本地图版。请先在原图编辑器补齐。');
        bytesRead+=Math.ceil(image.size/3)*4;requireThat(bytesRead<limit,'草稿包超过 100 MiB，请分别备份大图版。');
        images[source.image]=await api.draftImages.encode(image);
      }
      const manifest=JSON.parse(document.getElementById('platform-release-manifest')?.textContent||'{}');
      const payload={$schema:schema,exported_at:new Date().toISOString(),source_workbench_version:manifest.version||'preview',author:author.value.trim(),...value,images};
      checkStructure(value,api.clean);
      const data={...payload,draft_sha256:await fingerprint(payload)};
      const blob=new Blob([JSON.stringify(data)],{type:'application/json'});
      requireThat(blob.size<=limit,'草稿包超过 100 MiB。');
      const uri=URL.createObjectURL(blob),a=element('a');a.href=uri;a.download='科研工作台_'+payload.exported_at.replace(/[:.]/g,'-')+'.wb-draft.json';
      document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(uri),60000);
      checkpoint=await indexSnapshot(value);confirmSaved.hidden=false;note('下载已发起。请在下载目录核对文件，再确认已保存。');
    }));
    const confirmSaved=button('确认文件已保存',()=>run(async()=>{
      if(!checkpoint)return;
      last=checkpoint;checkpoint=null;confirmSaved.hidden=true;
      let durable=true;try{localStorage.setItem(markerKey,JSON.stringify(last));}catch{durable=false;}
      await refresh();note(durable?'已记录这次备份包含的草稿。':'本次已导出。浏览器未能持久保存备份标记。');
    }));confirmSaved.hidden=true;
    const choose=button('打开草稿并预览',()=>file.click());
    const guard=()=>requireThat(!foreign,'其他标签页已修改草稿。请先导出当前编辑，再刷新页面并重新预览。');
    const stamp=()=>canonical(current());
    function assertFresh(p){guard();requireThat(plan===p&&p.stamp===stamp(),'预览后本地草稿有变化。请重新选择文件。');}
    async function stageImages(p,result){
      const blobs=[];
      for(const key of new Set(result.sources.map(s=>s.image).filter(k=>k&&Object.hasOwn(p.data.images,k)))){
        const src=p.data.images[key],match=typeof src==='string'&&/^data:(image\/(?:png|jpeg|webp));base64,([a-zA-Z0-9+/]+={0,2})$/.exec(src);
        requireThat(match,'图版类型或编码无效。');
        const blob=new Blob([Uint8Array.from(atob(match[2]),ch=>ch.charCodeAt(0))],{type:match[1]});
        const existing=await api.draftImages.read(key);
        if(existing){requireThat(existing.size===blob.size&&await digest(await existing.arrayBuffer())===await digest(await blob.arrayBuffer()),'同一图版编号对应不同原图，已停止导入。');}
        else{const bitmap=await createImageBitmap(blob);bitmap.close();blobs.push([key,blob]);}
      }
      return blobs;
    }
    function describe(c,item){
      if(c.kind==='annotations')return [item.figure,item.label,item.excerpt,item.box?JSON.stringify(item.box):''].filter(Boolean).join(' · ');
      if(c.kind==='sources')return [item.title,item.figure,item.doi,item.url,item.imageName,item.availability].filter(Boolean).join(' · ');
      if(c.kind==='evidence_bindings')return [item.record,item.annotation,item.status].filter(Boolean).join(' · ');
      return [item.canvas.name,`${item.canvas.panels.length} 个面板`,item.canvas.legend,...item.canvas.panels.map(p=>p.letter+' '+p.caption)].filter(Boolean).join(' · ');
    }
    function paint(p){
      preview.replaceChildren();
      const conflicts=p.changes.filter(c=>c.conflict);
      preview.append(element('h5','导入预览'),element('p',`${p.data.source_workbench_version} · ${p.data.exported_at} · ${p.data.author||'未署名'}。新增 ${p.changes.length-conflicts.length} 项，同编号有差异 ${conflicts.length} 项。`));
      for(const c of conflicts){
        const field=element('fieldset');field.append(element('legend',`${labels[c.kind]} · ${c.key}`));
        for(const [label,value] of [['当前',c.previous],['文件',c.item]])field.append(element('p',label+'　'+describe(c,value)));
        const info=element('details');info.append(element('summary','查看完整字段差异'));
        info.addEventListener('toggle',()=>{
          if(!info.open||info.childElementCount>1)return;
          for(const k of new Set([...Object.keys(c.previous),...Object.keys(c.item)])){
            if(canonical(c.previous[k])===canonical(c.item[k]))continue;
            info.append(element('pre',`${k}\n当前 ${JSON.stringify(c.previous[k])}\n文件 ${JSON.stringify(c.item[k])}`));
          }
        });field.append(info);
        const label=element('label','保留哪份记录 '),pick=element('select');pick.add(new Option('保留当前','local'));pick.add(new Option('采用文件','file'));
        pick.onchange=()=>{c.useFile=pick.value==='file';};label.append(pick);field.append(label);preview.append(field);
      }
      const accept=button('确认合并',()=>run(async()=>{
        assertFresh(p);
        const result=merge(current(),p.changes);
        checkStructure(result,api.clean);
        // The same annotation coordinates must never silently move onto a different image.
        for(const r of result.sources){
          const localSource=p.local.sources.find(s=>s.id===r.id),incomingSource=p.data.sources.find(s=>s.id===r.id);
          if(!localSource||!incomingSource)continue;
          if(localSource.image===incomingSource.image&&localSource.asset===incomingSource.asset)continue;
          const sameLocal=r.image===localSource.image&&r.asset===localSource.asset;
          const other=sameLocal?p.data:p.local, matching=sameLocal?p.local:p.data;
          const selected=result.annotations.filter(a=>a.record_id===r.id&&a.box);
          requireThat(!selected.some(a=>other.annotations.some(b=>keyOf('annotations',b)===keyOf('annotations',a))&&!matching.annotations.some(b=>canonical(b)===canonical(a))),'同编号文献的原图不同，所选标注无法确认位置。请在原图编辑器核对后重新导入。');
        }
        const images=await stageImages(p,result);
        const evidence=unpack(result),writes=[];
        if(canonical(evidence)!==canonical(api.state))writes.push([evidenceKey,JSON.stringify(evidence)]);
        const canvas=result.composer_snapshots[0]?.canvas;
        if(canvas&&canonical(canvas)!==canonical(api.composerDraft?.read()))writes.push([composerKey,JSON.stringify(canvas)]);
        const commit=()=>{assertFresh(p);return writeStores(localStorage,writes);};
        if(images.length)await api.draftImages.commit(images,commit);else commit();
        if(writes.some(([key])=>key===evidenceKey)){
          const records=api.state.records;records.length=0;for(const r of evidence.records)records.push(r);
          api.state.bindings=evidence.bindings;
          window.dispatchEvent(new Event('wb-draft-restored'));
          window.dispatchEvent(new Event('wb-evidence-changed'));
          for(const el of document.querySelectorAll('[data-wb-ref]'))api.pickBinding(el,el.dataset.wbRef);
        }
        if(writes.some(([key])=>key===composerKey))api.composerDraft.restored();
        preview.replaceChildren();plan=null;await refresh();note('已按所选项目合并。请导出合并后的草稿留存。');
      }));
      accept.disabled=!p.changes.length;preview.append(accept,button('关闭预览',()=>{if(!working){plan=null;preview.replaceChildren();note('预览已关闭。');}}));
    }
    file.onchange=()=>run(async()=>{
      const f=file.files[0];file.value='';plan=null;preview.replaceChildren();if(!f)return;
      guard();requireThat(f.size<=limit,'单个草稿文件上限为 100 MiB。');
      const data=await validateFile(JSON.parse(await f.text()),api.clean);
      const local=current(),changes=differences(local,data);plan={data,local,changes,stamp:canonical(local)};
      paint(plan);note('完整性校验通过。请核对预览后确认。');
    });
    tools.append(exportButton,confirmSaved,choose,file);
    panel.append(element('h4','本地草稿迁移'),element('p','备份本浏览器中的文献记录、原图及标注、证据关联和当前组图画布。文件只在本机读写。'),summary,authorLabel,tools,preview,status);
    host.append(panel);window.addEventListener('wb-draft-edited',edited);
    window.addEventListener('storage',e=>{if(e.key===null||e.key===evidenceKey||e.key===composerKey){foreign=true;note('其他标签页修改了本地草稿。导入前请先备份当前页并刷新。');}});
    refresh();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
