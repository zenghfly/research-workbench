(() => {
  'use strict';
  const api=window.WBReviewLibrary;
  const view=document.getElementById('sc-view-models');
  const query=document.getElementById('sc-query');
  if(!api || !view || !query || document.getElementById('apr-panel')) return;
  const {topics,refs,tools,base,url}=api;
  const area=document.createElement('section');
  area.id='apr-panel';
  area.className='sc-surface';
  area.setAttribute('aria-labelledby','apr-heading');
  area.hidden=true;
  area.tabIndex=-1;
  view.prepend(area);
  const memo=new Map();
  const create=(name,text,cls)=>{
    const el=document.createElement(name);
    if(text!=null) el.textContent=text;
    if(cls) el.className=cls;
    if(name==='button') el.type='button';
    return el;
  };
  function link(text,href,cls){
    const el=create('a',text,cls);
    el.href=href;
    if(href.startsWith('https://')){el.target='_blank';el.rel='noopener noreferrer';}
    return el;
  }
  const label=(el,text)=>{el.setAttribute('aria-label',text); return el;};
  const bar=(cls='apr-actions')=>create('div',null,cls);
  const btn=(caption,fn,cls)=>{
    const el=create('button',caption,cls);
    el.addEventListener('click',fn);
    return el;
  };
  const pref=(id,term)=>{const el=link(term,url(id));el.dataset.reviewEntry=id;return el;};
  const more=document.querySelector('#research-map .home-flow-related');
  more?.prepend(pref('goal','AI 与证据核查 ↗'));
  document.querySelector('#protein-interactions .ppi-resource-links')?.prepend(pref('goal','蛋白设计与证据核查 ↗'));
  document.querySelector('#sc-view-models .sc-surface:not(#apr-panel) .sc-actions')?.prepend(pref('ai','四种 AI 用法 ↗'));
  const shortcuts=[
    ['#atlas-node-maps','active','激活状态怎么判读'],
    ['#oncology-node-maps','variant','突变与复合物的证据'],
    ['#response-audit','bystander','旁观者效应与读数'],
    ['#quantitative','bystander','群体读数的解释'],
    ['#protein-viewer','structure','结构置信度解读'],
    ['#target-evidence','specificity','靶点选择性核查'],
    ['#data-validation','validation','模型泛化与偏差']
  ];
  for(const [id,key,title] of shortcuts){
    const host=document.querySelector(id);
    const row=host?.querySelector('.wb-section-entries') || host?.querySelector('.wb-context-related');
    if(row)row.append(pref(key,title));
  }
  const related=bar('apr-suggestions');
  related.id='apr-suggestions';related.hidden=true;
  query.closest('form')?.after(related);
  let lastValue='';
  function syncLocal(){
    const value=query.value.trim();
    if(lastValue===value) return;
    lastValue=value;
    related.replaceChildren();
    related.hidden=true;
    if(!value || !window.WBCatalogMatch) return;
    const lib=window.WBCatalogMatch;
    const id=lib.reference(value) || (/^\d{6,9}$/.test(value)?{kind:'pmid',id:value}:null);
    const q=lib.compile(value);
    if(!id&&!q.words.length) return;
    const hits=api.entries.filter(e=>id ? lib.references(...e.refs).has(id.kind+':'+id.id) :
      q.matches(lib.normalize([e.title,e.words,e.summary].join(' '))));
    hits.sort((a,b)=>Number(q.matches(lib.normalize(b.title)))-Number(q.matches(lib.normalize(a.title))));
    if(!hits.length) return;
    related.append(create('span','相关核查资料 · 本地'));
    for(const row of hits.slice(0,3)) related.append(link(row.title,row.path));
    related.hidden=false;
  }
  query.addEventListener('input',syncLocal);
  query.closest('form')?.addEventListener('submit',syncLocal);
  document.getElementById('sc-tab-search')?.addEventListener('click',()=>requestAnimationFrame(syncLocal));
  function badge(text){return create('span',text,'apr-badge');}
  const getState=t=>{
    if(!memo.has(t.id)) memo.set(t.id,{subject:'',rows:t.ask.map(()=>({status:'待核实',note:''}))});
    return memo.get(t.id);
  };
  function buildHeader(t,mode,tool,state) {
    const top=bar('apr-top');
    const name=create('h3','蛋白设计与证据核查');
    name.id='apr-heading';
    const select=label(create('select'),'核查主题');
    select.id='apr-topic';
    topics.forEach((row,i)=>select.add(new Option(String(i+1).padStart(2,'0')+'　'+row.short,row.id)));
    select.value=t.id;
    select.onchange=()=>{location.hash=url(select.value,mode==='tools'?tool.id:mode==='record'?'record':null);};
    top.append(name,select);
    const tabs=create('nav',null,'apr-tabs');tabs.setAttribute('aria-label','核查视图');
    const parts=[['read','证据解读',null],['tools','AI 使用方法',tool.id],['record','核查记录','record']];
    for(const [key,text,part] of parts){
      const a=link(text,url(t.id,part));if(key===mode) a.setAttribute('aria-current','page');tabs.append(a);
    }
    const intro=bar('apr-lead');
    const headline=create('h4',t.question);
    intro.append(headline,create('p',t.summary));
    area.append(top,tabs,intro);
    if(mode!=='read'){
      const field=create('label','要核查的公开主张（选填）','apr-subject');
      const input=create('input');
      input.placeholder='结构分数能否证明结合？';
      input.autocomplete='off';input.maxLength=280;input.value=state.subject;
      input.id='apr-subject';field.htmlFor=input.id;
      input.oninput=()=>{state.subject=input.value;const output=area.querySelector('#apr-output');if(output)output.value=api.prompt(t,tool,input.value);};
      field.append(input);area.append(field);
    }
  }
  function buildRead(t){
    const spread=bar('apr-facts');
    t.facts.forEach(([title,text],i)=>{
      const section=create('div');
      section.append(create('span','0'+(i+1),'apr-no'),create('strong',title),create('p',text));
      spread.append(section);
    });
    area.append(spread);
    const actions=bar();
    for(const [title,href] of t.links) actions.append(link(title,href));
    const newer=link('PubMed 按日期查新 ↗',api.updates(t.id));
    newer.title='仅使用本主题的固定检索式，不携带表单内容。检索结果需另行核查。';
    actions.append(newer,link('使用 AI 核查',url(t.id,'gpt'),'apr-primary'));
    area.append(actions);
  }
  function buildTools(t,tool,state){
    const list=create('nav',null,'apr-tools');
    list.setAttribute('aria-label','AI 应用');
    tools.forEach(r=>{
      const a=link('',url(t.id,r.id));
      a.append(create('strong',r.name),create('span',r.role));
      if(tool.id===r.id) a.setAttribute('aria-current','page');
      list.append(a);
    });
    const how=bar('apr-how');
    how.append(create('strong',tool.name+' · '+tool.role),create('p',tool.how),link('官方用法 ↗',refs[tool.id].url));
    const out=label(create('textarea'),'可复制的审阅提示词');
    out.readOnly=true;out.rows=9;out.spellcheck=false;out.id='apr-output';
    out.value=api.prompt(t,tool,state.subject);
    const feedback=create('span',null,'apr-hint');feedback.setAttribute('role','status');
    const actions=bar();
    actions.append(btn('复制提示词',async()=>{
      try {await navigator.clipboard.writeText(out.value);feedback.textContent='已复制。请在目标应用中确认资料范围。';}
      catch {out.focus();out.select();feedback.textContent='已选中内容，可按 Ctrl / Cmd + C。';}
    },'apr-primary'),link('记录核查结果',url(t.id,'record')),feedback);
    area.append(list,how,out,actions,create('p','提示词仅在当前页面生成。复制前检查主张中是否含有未公开信息。不会自动调用外部 AI 或传送表单。','apr-hint'));
  }
  function buildRecord(t,state){
    const summary=create('p',null,'apr-hint');summary.setAttribute('role','status');
    const actions=bar();
    const record=bar('apr-record');
    const update=()=>{
      const complete=state.rows.filter(r=>r.status!=='待核实' && r.note.trim()).length;
      const warnings=state.rows.filter(r=>r.status==='存在反例' || r.status==='不可比较').length;
      summary.textContent='填写判读和依据 '+complete+' / '+t.ask.length+' 项　·　反例或不可比较 '+warnings+' 项。计数仅表示填写情况。';
    };
    t.ask.forEach((question,i)=>{
      const box=bar('apr-row');
      const select=label(create('select'),'第 '+(i+1)+' 项判读');
      ['待核实','有直接证据','仅间接证据','存在反例','不可比较'].forEach(s=>select.add(new Option(s,s)));
      const row=state.rows[i];select.value=row.status;
      const input=label(create('textarea'),'第 '+(i+1)+' 项来源及备注');
      input.rows=2;input.value=row.note;input.maxLength=1000;
      input.placeholder='请登记 DOI 或 PMID、图号或页码、受测对象和限制。未见全文请标明。';
      select.onchange=()=>{row.status=select.value;update();};
      input.oninput=()=>{row.note=input.value;update();};
      box.append(create('strong',(i+1)+'　'+question),select,input);
      record.append(box);
    });
    update();
    const save=btn('导出本主题 Markdown',()=>{
      const object=URL.createObjectURL(new Blob([api.report(t,state)],{type:'text/markdown;charset=utf-8'}));
      const a=link('下载',object);a.download='证据核查_'+t.short+'.md';area.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(object),20000);
    },'apr-primary');
    actions.append(save,link('返回证据解读',url(t.id)));
    area.append(summary,record,actions,create('p','记录仅在当前页面暂存。切换主题时保留，刷新或关闭前请导出。','apr-hint'));
  }
  function buildSources(t,active,mode){
    const box=create('section',null,'apr-sources');
    const header=bar('apr-top');
    const keys=t.refs.slice();
    header.append(create('h4','资料与原文 · '+keys.length),create('span','收录核对 2026-12-12','apr-hint'));
    box.append(header);
    if(active && !keys.includes(active)) box.append(create('p','当前主题没有这个来源编号，请从下方重新选择。','apr-hint'));
    for (const key of keys){
      const r=refs[key];
      const d=create('details');d.id='apr-ref-'+key;
      const summary=create('summary');
      const h=bar('apr-ref-title');
      h.append(create('strong',r.title),create('span',[r.by,r.pmid&&'PMID '+r.pmid].filter(Boolean).join(' · ')));
      const type=badge(r.type);
      if(r.type==='预印本'||r.type==='机构发布') type.classList.add('apr-warn');
      summary.append(h,type);
      d.append(summary);
      function fill(){
        if(!d.open || d.childElementCount>1) return;
        const row=bar();
        const name=r.doi?'DOI '+r.doi: r.pmid?'PubMed 原文记录':'查看来源';
        row.append(link(name+' ↗',r.url));
        if(r.pmid && r.doi)row.append(link('PubMed ↗','https://pubmed.ncbi.nlm.nih.gov/'+r.pmid+'/'));
        if(r.pmid||r.doi){
          const term=r.pmid?'PMID:'+r.pmid:r.doi;
          row.append(btn('带入科研检索',()=>{
            window.workbenchPrefillTopicLiterature(term);
            location.hash='#skill-center/search';
            requestAnimationFrame(()=>{query.focus({preventScroll:true});window.WBViewMotion?.queue(query);syncLocal();});
          }));
        }
        row.append(link('定位此来源',url(t.id,'ref-'+key)));
        d.append(create('p',r.note),row);
        if (r.doi||r.pmid) window.WBPublicationChecks?.attach(d,{...r,kind:'paper'});
      }
      d.addEventListener('toggle',fill);
      if(active===key || (mode==='read' && !active && key===keys[0])){d.open=true;fill();}
      box.append(d);
    }
    area.append(box);
  }
  let scheduled;
  function locate(){
    syncLocal();
    cancelAnimationFrame(scheduled);
    const hash=location.hash;
    if(!hash.startsWith(base)){
      area.hidden=true;
      return;
    }
    const [id,part]=hash.slice(base.length).split('/');
    const topic=topics.find(t=>t.id===id);
    const tool=tools.find(t=>t.id===part);
    const active=part?.startsWith('ref-')?part.slice(4):null;
    const mode=tool?'tools':part==='record'?'record':'read';
    if(view.hidden)document.getElementById('sc-tab-models')?.click();
    area.hidden=false;
    area.replaceChildren();
    if(topic){
      const s=getState(topic);
      buildHeader(topic,mode,tool||tools[0],s);
      if(mode==='read')buildRead(topic);
      if(mode==='tools')buildTools(topic,tool,s);
      if(mode==='record')buildRecord(topic,s);
      buildSources(topic,active,mode);
    }else{
      const h=create('h3','找不到这个核查主题');h.id='apr-heading';
      area.append(h,link('查看所有主题',url('goal')));
    }
    scheduled=requestAnimationFrame(()=>{
      if(location.hash!==hash || view.hidden) return;
      const target=(active && document.getElementById('apr-ref-'+active)) || area;
      (target.querySelector(':scope > summary') || target).focus({preventScroll:true});
      window.WBViewMotion?.locate(target,hash);
    });
  }
  document.addEventListener('click',event=>{
    const href=event.target.closest?.('a')?.getAttribute('href');
    if(!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && href===location.hash && href?.startsWith(base))locate();
  });
  window.addEventListener('hashchange',locate);
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',locate,{once:true});
  else locate();
})();
