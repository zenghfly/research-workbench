(() => {
  'use strict';
  const statuses=[
    ['published','作者公开','#426885'],['reference','参考记录','#91abbd'],
    ['motif','基序记录','#947d61'],['source','来源入口','#cbbda9'],['tbd','待定','#ddd7d0']
  ];
  const contextKey='workbench.vector.review-context.v1';
  let serial=0,context=null,returnRequest=null;
  const viewedTabs=new Map(),pickedFigures=new Map();
  const el=(tag,text,cls)=>{
    const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;
  };
  const button=(s,fn)=>{const n=el('button',s);n.type='button';n.addEventListener('click',fn);return n;};
  const allowedId=v=>typeof v==='string'&&/^[\w:-]{1,120}$/.test(v);
  const validContext=value=>value&&allowedId(value.id)&&typeof value.title==='string'&&
    /^(atlas|mechanisms|research)$/.test(value.page)&&['figure','scope','versions'].includes(value.tab);
  try{const saved=JSON.parse(sessionStorage.getItem(contextKey));if(validContext(saved))context=saved;}catch{}
  function remember(value){
    context=value;
    try{if(value)sessionStorage.setItem(contextKey,JSON.stringify(value));else sessionStorage.removeItem(contextKey);}catch{}
    showContext();
  }
  function showContext(){
    const host=document.querySelector('#vd-editor-context');if(!host)return;
    host.hidden=!context;host.replaceChildren();if(!context)return;
    const c=context;
    host.append(el('span','对照条目'),el('strong',c.title));
    const back=button('返回结构记录',()=>{
      returnRequest=c;
      location.hash=c.page==='atlas'?'atlas':c.page==='research'?'research/'+encodeURIComponent(c.id)+'/overview':'mechanisms/'+encodeURIComponent(c.id);
      scheduleReturn();
    });
    back.dataset.vdReturn='';
    host.append(back,button('结束对照',()=>{returnRequest=null;remember(null);}));
  }
  function scheduleReturn(){
    if(!returnRequest)return;
    const lookup=returnRequest;
    // The atlas detail is mounted by its iframe after selecting a route. A user
    // may have selected another route while the source view was open.
    let attempts=0;
    const locate=()=>{
      if(returnRequest!==lookup)return;
      const page=location.hash.slice(1).split('/')[0];
      if(page!==lookup.page)return;
      if(page==='atlas'&&lookup.selection&&attempts===0){
        const now=captureAtlas(),s=lookup.selection;
        if(now&&(now.path!==s.path||now.route!==s.route||now.alt!==s.alt||(s.alt&&now.effector!==s.effector)))restoreAtlas(s);
      }
      const section=document.getElementById(lookup.page);
      const host=[...(section?.querySelectorAll('[data-vd-workspace]')||[])].find(n=>n.dataset.vdRecord===lookup.id);
      if(!host){
        if(lookup.page==='atlas'&&lookup.selection&&attempts%5===0)restoreAtlas(lookup.selection);
        if(++attempts<24){setTimeout(locate,75);return;}
        if(lookup.page==='atlas'){returnRequest={...lookup,page:'mechanisms'};location.hash='mechanisms/'+encodeURIComponent(lookup.id);scheduleReturn();}
        return;
      }
      returnRequest=null;
      const t=host.querySelector('[data-vd-tab="'+lookup.tab+'"]');
      t.click();host.scrollIntoView({block:'start'});t.focus({preventScroll:true});
    };
    requestAnimationFrame(locate);
  }
  function atlasDoc(){return document.querySelector('#atlas iframe[data-module="atlas"]')?.contentDocument;}
  function captureAtlas(){
    const d=atlasDoc();if(!d?.getElementById('path-select'))return undefined;
    return {path:d.getElementById('path-select').value,route:d.getElementById('route-select')?.value,
      alt:d.getElementById('alternative-mode')?.getAttribute('aria-pressed')==='true',effector:d.getElementById('effector-select')?.value};
  }
  function restoreAtlas(s){
    const d=atlasDoc();if(!d?.getElementById('path-select'))return;
    const set=(name,value)=>{const e=d.getElementById(name);if(e&&[...e.options].some(o=>o.value===value)){
      e.value=value;e.dispatchEvent(new d.defaultView.Event('change',{bubbles:true}));}};
    set('path-select',s.path);set('route-select',s.route);d.getElementById(s.alt?'alternative-mode':'original-mode')?.click();
    if(s.alt)set('effector-select',s.effector);
  }
  function openProof(c){
    returnRequest=null;remember(c);
    location.hash='vector-editor/proof';
    requestAnimationFrame(()=>window.dispatchEvent(new Event('wb-open-proof')));
  }
  function scopeSummary(host,record){
    const list=record.designSheet.coverage||[];
    const counts=new Map();
    for(const item of list)counts.set(item.status,(counts.get(item.status)||0)+1);
    const unknown=list.length-statuses.reduce((n,[k])=>n+(counts.get(k)||0),0);
    const rows=statuses.map(([key,label,color])=>({key,label,color,count:counts.get(key)||0}));
    if(unknown)rows.push({key:'unclassified',label:'未分类',color:'#bab3aa',count:unknown});
    const title=el('h4','收录范围'),desc=el('p','下列数字统计台账条目数。整条载体的碱基覆盖率、连续性和版本一致性仍需各自的原始记录。');
    const grid=el('div',null,'vd-stats');
    const stat=(title,value)=>{const box=el('div');box.append(el('span',title),el('strong',String(value)));return box;};
    const full=record.designSheet.full?.length||0;
    grid.append(stat('台账条目',list.length),stat('附有文本的独立记录',full),stat('本路线整质粒同版本核验','未登记'));
    host.append(title,grid,desc);
    if(list.length){
      const rail=el('div',null,'vd-rail');rail.setAttribute('aria-hidden','true');
      for(const r of rows.filter(r=>r.count)){
        const segment=el('i');segment.style.flexGrow=String(r.count);segment.style.background=r.color;rail.append(segment);
      }
      host.append(rail);
    }
    const legend=el('ul',null,'vd-legend');
    for(const r of rows){
      const item=el('li');item.dataset.vdStatus=r.key;
      const key=el('i');key.style.background=r.color;key.setAttribute('aria-hidden','true');
      item.append(key,el('span',r.label),el('strong',String(r.count)));legend.append(item);
    }
    host.append(legend);
  }
  function mount(panel,record){
    const sheet=record.designSheet;if(!sheet||panel.dataset.vdWorkspace!==undefined)return panel;
    const old=[...panel.children].slice(1);
    panel.dataset.vdWorkspace='';panel.dataset.vdRecord=record.id;
    const frame=el('div',null,'vd-frame');
    const nav=el('div',null,'vd-nav');nav.setAttribute('role','tablist');nav.setAttribute('aria-label','载体结构资料视图');
    const head=el('div',null,'vd-toolbar'),actions=el('div',null,'vd-actions');
    const next=button('对照此条目制作图版 ↗',()=>{
      const p=panel.closest('section[data-panel]')?.id,page=['atlas','research'].includes(p)?p:'mechanisms';
      openProof({id:record.id,title:record.title,page,tab:panel.dataset.vdActive,selection:page==='atlas'?captureAtlas():undefined});
    });
    next.dataset.vdOpenProof='';actions.append(next);head.append(nav,actions);frame.append(head);
    const spec=[['figure','结构读图'],['scope','收录范围'],['versions','版本对照']];
    const tabs=new Map(),bodies=new Map(),key='vd-view-'+(++serial);
    for(const [id,name] of spec){
      const t=button(name,()=>activate(id));t.dataset.vdTab=id;t.id=key+'-tab-'+id;t.setAttribute('role','tab');
      const view=el('div',null,'vd-view');view.id=key+'-'+id;view.dataset.vdView=id;view.setAttribute('role','tabpanel');
      view.setAttribute('aria-labelledby',t.id);view.tabIndex=0;t.setAttribute('aria-controls',view.id);
      nav.append(t);frame.append(view);tabs.set(id,t);bodies.set(id,view);
    }
    nav.addEventListener('keydown',e=>{
      if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return;
      const names=[...tabs.keys()],index=names.indexOf(e.target.dataset.vdTab);if(index<0)return;
      e.preventDefault();
      const i=e.key==='Home'?0:e.key==='End'?names.length-1:(index+(e.key==='ArrowRight'?1:-1)+names.length)%names.length;
      activate(names[i]);tabs.get(names[i]).focus();
    });
    const figure=bodies.get('figure'),scope=bodies.get('scope');
    const cue=el('p',null,'vd-caption');
    cue.append(el('strong','图示依据　'),document.createTextNode(sheet.knownLayout?'台账登记了可追溯的相对排列。元件链向和交界处仍需单独的文献依据。':'台账按功能归类展示。元件在特定版本中的实际位置和方向尚待核实。'));
    figure.append(cue);
    scopeSummary(scope,record);
    const supplementary=el('div',null,'vd-supplement');supplementary.append(el('h4','已有记录与附录'));
    for(const element of old){
      if(element.matches('details,.md-related'))supplementary.append(element);
      else figure.append(element);
    }
    scope.append(supplementary);
    // Bibliographic annotations belong to a specific representation of the record.
    const locators=()=>[...figure.querySelectorAll('.main-vector-feature,.md-dna-track .md-dna-part')];
    const evidenceField=el('div',null,'vd-mark'),markLabel=el('strong','整图的文献依据'),bindHost=el('div');
    const targetLabel=el('label','选择图中位置'),targetList=el('select');targetList.setAttribute('aria-label','选择图中位置');targetLabel.append(targetList);
    const clear=button('查看整图依据',()=>setMark(null));clear.hidden=true;
    const row=el('div',null,'vd-mark-heading');row.append(markLabel,clear);evidenceField.append(targetLabel,row,bindHost);figure.append(evidenceField);
    const mode=()=>figure.querySelector('.main-vector-feature')?'main':'compact';
    const coordKey=()=>record.id+'/'+mode();
    function setMark(node){
      const pieces=locators(),index=pieces.indexOf(node),name=node?.getAttribute('aria-label')||node?.textContent?.trim()||'';
      const context=coordKey();
      if(targetList.options.length!==pieces.length+1||targetList.dataset.mode!==mode()){
        targetList.replaceChildren(new Option('整图',''),...pieces.map((p,i)=>new Option((i+1)+' · '+(p.getAttribute('aria-label')||p.textContent.trim()),String(i))));targetList.dataset.mode=mode();
      }
      targetList.value=index<0?'':String(index);
      if(index>=0)pickedFigures.set(context,index);else pickedFigures.delete(context);
      for(const n of pieces){const active=n===node;n.classList.toggle('vd-current-marker',active);n.setAttribute('aria-pressed',String(active));}
      clear.hidden=index<0;markLabel.textContent=index>=0?'图中位置 '+(index+1)+' · '+name:'整图的文献依据';
      let hash=2166136261;for(const ch of name)hash=Math.imul(hash^ch.codePointAt(0),16777619)>>>0;
      const key='docfig:'+record.id+':'+(index<0?'sheet':mode()+':'+index+':'+hash.toString(36));
      if(window.WBResearch&&bindHost.dataset.wbRef!==key)window.WBResearch.pickBinding(bindHost,key);
    }
    function recoverMark(){const parts=locators();const n=parts[pickedFigures.get(coordKey())];setMark(n||null);}
    targetList.onchange=()=>{const n=locators()[targetList.value];if(n)n.dispatchEvent(new MouseEvent('click',{bubbles:true}));else setMark(null);};
    for(const n of locators())if(n.matches('li')){n.tabIndex=0;n.setAttribute('role','button');}
    function inspect(e){
      const t=e.target.closest('.main-vector-feature,.md-dna-part');
      if(!t||!figure.contains(t))return;
      if(e.type==='keydown'&&![' ','Enter'].includes(e.key))return;
      if(e.type==='keydown')e.preventDefault();
      setMark(t);
    }
    figure.addEventListener('click',inspect);figure.addEventListener('keydown',inspect);
    if(window.WBResearch)recoverMark();
    else document.addEventListener('DOMContentLoaded',recoverMark,{once:true});
    panel.addEventListener('wb-record-figure-ready',recoverMark);
    panel.append(frame);
    function activate(id){
      viewedTabs.set(record.id,id);
      panel.dataset.vdActive=id;
      for(const [key,tab] of tabs){
        const active=key===id;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;bodies.get(key).hidden=!active;
      }
      if(id==='versions'){
        const host=bodies.get(id);
        if(!host.dataset.vdMounted){
          window.WBVersionNotes.mount(host,record.id,record.title);
          host.dataset.vdMounted='yes';
        }
      }
    }
    activate(viewedTabs.get(record.id)||'figure');return panel;
  }
  window.WBStructureReview={mount,showContext};
  window.addEventListener('hashchange',()=>{showContext();if(returnRequest)scheduleReturn();});
  document.addEventListener('DOMContentLoaded',showContext,{once:true});
})();