/* Browse relationships recorded in the workbench's evidence indexes. */
(() => {
  'use strict';
  const base = '#credibility-audit/evidence-crosswalk';
  const levels = ['study','panel','record','mechanism'];
  const kindNames = {response:'浓度与响应记录', external:'外源干预证据卡'};
  const locatorNames = {panel:'具体面板',figure:'整幅图',compound:'多个图号或面板',missing:'未记录可定位图号',uncertain:'图号待核对'};
  const endpointNames = {death:'死亡读出',survival:'存活读出',proxy:'替代读出',marker:'标志物读出',context:'背景观察'};
  const pageSize = 12;
  let db, controls, host, limit = pageSize;
  let workIndex, panelIndex, mechanismIndex;
  let localNavigation = false;
  let renderedHash;
  const returnStateKey='wbEvidenceCrosswalkReturn';

  function el(tag,text,className) {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (className) n.className = className;
    return n;
  }

  function href(kind,id) {
    return levels.includes(kind) && typeof id === 'string' && id ? base+'/'+kind+'/'+encodeURIComponent(id) : base;
  }

  function open(kind,id) {
    const next = href(kind,id);
    localNavigation = true;
    if (location.hash !== next) location.hash = next;
    else sync(true);
  }

  function route() {
    const hash = location.hash;
    if (hash !== base && !hash.startsWith(base+'/')) return {kind:'',id:''};
    if (hash === base) return {kind:'',id:''};
    const path = hash.slice(base.length+1).split('/');
    if (path.length === 2 && levels.includes(path[0]) && path[1]) {
      try { return {kind:path[0],id:decodeURIComponent(path[1])}; } catch { /* Invalid percent escape. */ }
    }
    return {kind:'invalid',id:''};
  }

  function link(label,url) {
    if (!url || typeof url!=='string') return null;
    const anchor = el('a',label);
    if (url.startsWith('#') && !url.startsWith('##')) anchor.href = url;
    else {
      let address;
      try { address = new URL(url); } catch { return null; }
      if (!['https:','http:'].includes(address.protocol)) return null;
      anchor.href = address.href;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    }
    return anchor;
  }

  function navigation(label,kind,id,back=false) {
    const a = link(label,href(kind,id));
    if (kind) a.setAttribute('data-ecw-'+kind,id);
    if (back) a.setAttribute('data-ecw-back','');
    return a;
  }

  function meta(parent,parts) {
    const values = parts.filter(v=>v!==null && v!==undefined && v!==false && String(v).trim());
    if (values.length) parent.append(el('p',values.join(' · '),'ecw-meta'));
  }

  function list() {
    const ul=el('ul',null,'ecw-list');
    ul.setAttribute('role','list');
    return ul;
  }

  function item(parent,heading,secondary) {
    const li=el('li');
    li.append(heading);
    meta(li,secondary);
    parent.append(li);
    return li;
  }

  function recordLink(row) {
    return navigation(row.title || row.id,'record',row.id);
  }

  function records(parent,rows) {
    if (!rows.length) return;
    const ul=list();
    for (const r of rows) {
      item(ul,recordLink(r),[kindNames[r.kind],r.panel,r.model,r.gaps?.length ? r.gaps.length+' 项待补' : '']);
    }
    parent.append(ul);
  }

  function labelFor(parent,text,node) {
    const label=el('label');
    label.htmlFor=node.id;
    label.append(el('span',text),node);
    parent.append(label);
  }

  function select(id,options) {
    const field=el('select');
    field.id=id;
    for(const [value,label] of options) field.add(new Option(label,value));
    return field;
  }

  function makeControls() {
    const wrapper=el('div',null,'ecw-controls');
    const query=el('input');
    query.id='ecw-query'; query.type='search'; query.maxLength=240;
    query.placeholder='题名、图号、文献或记录编号';
    const kind=select('ecw-kind',[['','全部记录'],...Object.entries(kindNames)]);
    const available=new Map();
    for (const r of db.records) for(const g of r.gaps || []) available.set(g.code,g.label);
    const gap=select('ecw-gap',[['','全部记录'],['any','有待补字段'],...[...available].sort((a,b)=>a[1].localeCompare(b[1],'zh-CN'))]);
    labelFor(wrapper,'查找证据',query);labelFor(wrapper,'来源表',kind);labelFor(wrapper,'字段缺口',gap);
    const reset=el('button','清除筛选','ecw-btn');
    reset.id='ecw-reset';reset.type='button';
    wrapper.append(reset);
    const summary=el('p',null,'ecw-count');
    summary.id='ecw-count';summary.setAttribute('role','status');
    const detail=el('section',null,'ecw-detail');
    detail.id='ecw-detail';detail.setAttribute('aria-label','检索结果与证据详情');
    function change(){
      limit=pageSize;
      if (route().kind) history.replaceState(history.state,'',base);
      renderedHash=location.hash;
      draw();
    }
    query.addEventListener('input',change);
    kind.addEventListener('change',change);gap.addEventListener('change',change);
    reset.addEventListener('click',()=>{query.value='';kind.value='';gap.value='';change();query.focus();});
    host.replaceChildren(el('p','从研究找到原文图板，再查看引用它的记录。此处按文献标识归组浓度与响应记录和外源干预证据卡。机制仅显示原表已注明的关联。其他专题与编辑草稿另行收录。文献分组数、图板数和引用次数分别统计。独立实验次数需查样本和批次。','ecw-intro'),wrapper,summary,detail);
    return {query,kind,gap,reset,summary,detail};
  }

  function heading(parent,title) {
    const h=el('h4',title);h.tabIndex=-1;parent.append(h);return h;
  }

  function sourceInfo(parent,entity) {
    const ids=[entity.doi && 'DOI '+entity.doi,entity.pmid && 'PMID '+entity.pmid,entity.pmcid && 'PMCID '+entity.pmcid];
    meta(parent,ids);
    const a=link('查看原始来源 ↗',entity.url);
    if (a) parent.append(a);
  }

  function workField(row) { return row.workId && workIndex.get(row.workId); }

  function fallbackTitle(work) {
    return !work.title || [work.id,work.doi && 'DOI '+work.doi,work.pmid && 'PMID '+work.pmid,work.pmcid].includes(work.title);
  }

  function studyResults(parent,rows) {
    heading(parent,'文献分组与待归组记录');
    if (!rows.length) {
      parent.append(el('p','当前条件下没有匹配记录。可修改关键词或清除筛选。','ecw-empty'));
      return;
    }
    const grouped=new Map();
    for(const row of rows){
      const work=workField(row);
      const id=work ? 'work/'+work.id : 'record/'+row.id;
      if (!grouped.has(id)) grouped.set(id,{work,rows:[]});
      grouped.get(id).rows.push(row);
    }
    const entries=[...grouped.values()];
    const ul=list();parent.append(ul);
    function extend(start,end) {
      for(const {work,rows:found} of entries.slice(start,end)) {
        if (work) {
          const identifierOnly=fallbackTitle(work);
          const example=found.find(r=>r.title)?.title;
          const li=item(ul,navigation(work.title || work.id,'study',work.id),[found.length+' 条匹配记录',
            !identifierOnly && (work.doi || (work.pmid && 'PMID '+work.pmid))]);
          if(identifierOnly && example) li.append(el('p','相关记录 · '+example,'ecw-meta'));
        }
        else item(ul,recordLink(found[0]),['原记录',kindNames[found[0].kind],'研究归属待核']);
      }
    }
    extend(0,limit);
    if (entries.length<=limit) return;
    const more=el('button',null,'ecw-btn');more.type='button';
    function update() { more.textContent='再显示 '+Math.min(pageSize,entries.length-limit)+' 项'; }
    update();parent.append(more);
    more.addEventListener('click',()=>{
      const prior=limit;limit=Math.min(limit+pageSize,entries.length);extend(prior,limit);
      if (limit===entries.length) more.remove();else update();
      ul.children[prior]?.querySelector('a')?.focus();
    });
  }

  function study(parent,work) {
    parent.append(navigation('← 文献分组列表','','',true));
    heading(parent,work.title || work.id);
    sourceInfo(parent,work);
    if(fallbackTitle(work) && work.records.some(r=>r.title)) meta(parent,['相关记录',work.records.find(r=>r.title).title]);
    const ul=list();
    for(const p of work.panels) {
      item(ul,navigation(p.label || p.id,'panel',p.id),[p.records.length+' 条关联记录', p.records.length>1?'多条记录共引':'']);
    }
    if(work.panels.length) parent.append(el('h5','图板与原始定位'),ul);
    const unresolved=work.records.filter(r=>!r.panelId);
    if(unresolved.length){parent.append(el('h5','尚未对应到单一图板的记录'));records(parent,unresolved);}
  }

  function panel(parent,p,work) {
    parent.append(navigation('← 返回该研究','study',work.id,true));
    heading(parent,p.label || p.id);
    meta(parent,[work.title,p.records.length+' 条关联记录']);
    sourceInfo(parent,work);
    parent.append(el('p','同一图板可包含不同样本、条件和读出；此处的条数按登记记录计。','ecw-note'));
    records(parent,p.records);
  }

  function field(dl,key,value) {
    const group=el('div');group.append(el('dt',key),el('dd',value || '本记录未单列'));dl.append(group);
  }

  function relatedSection(parent,title,rows) {
    if (!rows || !rows.length) return;
    const details=el('details',null,'ecw-related');
    details.append(el('summary',title+'（'+rows.length+'）'));records(details,rows);parent.append(details);
  }

  function record(parent,row) {
    const work=workField(row), indexed=row.panelId && panelIndex.get(row.panelId);
    if(indexed) parent.append(navigation('← 返回该图板','panel',row.panelId,true));
    else if(work) parent.append(navigation('← 返回该研究','study',work.id,true));
    else parent.append(navigation('← 文献分组列表','','',true));
    heading(parent,row.title || row.id);
    meta(parent,[kindNames[row.kind],row.id]);
    const links=el('div',null,'ecw-links');
    const local=link('打开工作台原记录',row.href);
    if (local) links.append(local);
    if (work) links.append(navigation('查看该研究','study',work.id));
    const reference=link('查看原始来源 ↗',row.url);
    if(reference)links.append(reference);
    parent.append(links);
    const dl=el('dl',null,'ecw-fields');
    const data=[['原文图号',row.panel],['定位精度',locatorNames[row.locator]],['登记的外源条件',row.condition],
      ['实验模型',row.model],['读出或终点',row.readout],['记录的时间',row.time],['基因型或变体',row.genotype],
      ['同批比较登记',row.comparisonStatus || '本索引未登记同批比较关系'],['图版获取状态',row.status],
      ['图版素材',row.asset ? '工作台素材编号 '+row.asset : '本条未登记独立素材编号，原文图号见上方'],
      ['原记录可信度',row.grade],['文献编号',[row.doi && 'DOI '+row.doi,row.pmid && 'PMID '+row.pmid,row.pmcid && 'PMCID '+row.pmcid].filter(Boolean).join(' · ')]];
    if(row.endpoint) data.splice(5,0,['原表读出类别',endpointNames[row.endpoint] || row.endpoint]);
    else if(row.readout) data.splice(5,0,['原表读出类别','见原表读出描述，本记录未单列分类']);
    if(row.inputLabel) data.splice(3,0,['外加输入名称',row.inputLabel]);
    if(row.inputDetail) data.splice(4,0,['输入说明',row.inputDetail]);
    if(row.sourceDescription) data.push([row.kind==='response'?'来源表的模型与条件描述':'来源表的观察说明',row.sourceDescription]);
    if(row.evidence) data.push(['原卡证据说明',row.evidence]);
    for (const [k,v] of data) field(dl,k,v);
    parent.append(dl);
    const gaps=row.gaps || [];
    parent.append(el('h5','字段缺口'),el('p',gaps.length ? gaps.map(g=>g.label).join('、') : '按本视图检查的字段，均有已登记信息。','ecw-note'));
    if(row.note) parent.append(el('h5','原记录中的核查说明'),el('p',row.note,'ecw-note'));
    const nearby=db.related(row.id);
    const same=nearby?.samePanel || [];
    parent.append(el('h5','关联记录与实验独立性'),el('p',same.length ?
      '另有 '+same.length+' 条记录引用同一面板。是否采用独立的样本或实验批次，仍需核对原文。' :
      '当前索引没有找到其他共引同一具体面板的记录。独立性需核对样本、批次及重复设计。','ecw-note'));
    relatedSection(parent,'共引同一面板',same);
    relatedSection(parent,'同一研究的其他图板',nearby?.otherPanel);
    relatedSection(parent,'同一研究、面板关系待核',nearby?.sameWorkUnresolved);
    const mechanisms=nearby?.explicitMechanisms || row.mechanisms || [];
    if(mechanisms.length) {
      const block=el('details',null,'ecw-related');block.append(el('summary','原记录已关联的机制（'+mechanisms.length+'）'));
      const ul=list();for(const m of mechanisms){const a=link(m.title || m.id,m.href);item(ul,a || el('span',m.title || m.id),[m.id]);}
      block.append(ul);parent.append(block);
    }
    if(row.figures?.length) {
      const block=el('details',null,'ecw-related');block.append(el('summary','来源图索引（'+row.figures.length+'）'));
      const ul=list();for(const f of row.figures){const label=f.title || f.figure || f.asset;const a=link(label,f.url);item(ul,a || el('span',label),[f.figure]);}
      block.append(ul);parent.append(block);
    }
  }

  function mechanism(parent,m) {
    parent.append(navigation('← 文献分组列表','','',true));
    heading(parent,m.title || m.id);
    const rows=db.forMechanism(m.id);
    meta(parent,[m.id,rows.length+' 条原表明确关联的记录']);
    const a=link('打开机制原条目',m.href);if(a)parent.append(a);
    if(rows.length) records(parent,rows);
    else parent.append(el('p','本机制已在机制目录登记，两张来源表中尚无明确关联记录。','ecw-empty'));
  }

  function draw() {
    const u=controls, parent=u.detail, view=route();
    // Keep the list filters on return, but never let a previous filter hide a deep link.
    u.reset.disabled=!(u.query.value || u.kind.value || u.gap.value);
    const rows=view.kind ? null : db.query({text:u.query.value.trim(),kind:u.kind.value,gap:u.gap.value});
    const summary=rows
      ? '当前匹配 '+rows.length+' / '+db.records.length+' 条记录，关联 '+new Set(rows.map(r=>r.workId).filter(Boolean)).size+' 个文献分组。'
      : u.reset.disabled ? '筛选条件仅用于文献分组列表。' : '已保留列表筛选，当前详情显示全部关联记录。';
    if(u.summary.textContent!==summary) u.summary.textContent=summary;
    parent.replaceChildren();
    if (!view.kind) studyResults(parent,rows);
    else if(view.kind==='study' && workIndex.has(view.id)) study(parent,workIndex.get(view.id));
    else if(view.kind==='panel' && panelIndex.has(view.id)){const at=panelIndex.get(view.id);panel(parent,at.panel,at.work);}
    else if(view.kind==='record' && db.getRecord(view.id)) record(parent,db.getRecord(view.id));
    else if(view.kind==='mechanism' && mechanismIndex.has(view.id)) mechanism(parent,mechanismIndex.get(view.id));
    else {
      parent.append(navigation('← 返回文献分组列表','','',true));
      heading(parent,'没有找到这个证据条目');
      parent.append(el('p','该地址中的编号无法在本版索引定位。可返回列表按题名、图号或记录编号检索。','ecw-empty'));
    }
  }

  function rememberOrigin(anchor) {
    const prior=history.state;
    if (prior!==null && (typeof prior!=='object' || Array.isArray(prior))) return;
    try {
      history.replaceState({...prior,[returnStateKey]:{route:location.hash,href:anchor.hash}},'');
    } catch { /* File viewers can restrict session history. The heading remains a usable destination. */ }
  }

  function restoreOrigin() {
    const point=history.state?.[returnStateKey];
    if (!point || point.route!==location.hash) return null;
    const anchor=[...controls.detail.querySelectorAll('a[href^="#"]')].find(a=>a.hash===point.href);
    if (!anchor) return null;
    for(let node=anchor.parentElement;node && node!==controls.detail;node=node.parentElement) {
      if (node.tagName==='DETAILS') node.open=true;
    }
    return anchor;
  }

  function mount() {
    const next=document.getElementById('evidence-crosswalk-content');
    if(!next) return false;
    if(next===host && controls) return true;
    host=next;
    if(!window.WBEvidenceCrosswalk?.get) {
      host.replaceChildren(el('p','证据索引尚未载入。','ecw-empty'));return false;
    }
    try {
      db=window.WBEvidenceCrosswalk.get();
      workIndex=new Map(db.works.map(w=>[w.id,w]));
      mechanismIndex=new Map(db.mechanisms.map(m=>[m.id,m]));
      panelIndex=new Map(db.works.flatMap(w=>w.panels.map(p=>[p.id,{panel:p,work:w}])));
      controls=makeControls();
    } catch {
      controls=null;host.replaceChildren(el('p','本版证据索引未能读取。原有核查表仍可在下方使用。','ecw-empty'));return false;
    }
    host.addEventListener('click',e=>{
      if(e.defaultPrevented || e.button!==0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const anchor=e.target.closest('a[href^="#"]');
      if (!anchor || anchor.target==='_blank') return;
      if(anchor.hash!==location.hash) rememberOrigin(anchor);
      if(anchor.hash.startsWith(base)) localNavigation=true;
    });
    draw();return true;
  }

  function sync(force=false) {
    if(location.hash.split('/')[0]!=='#credibility-audit'){renderedHash=undefined;localNavigation=false;return;}
    if(!mount())return;
    if(force || renderedHash!==location.hash) {
      draw();
      if(location.hash===base || location.hash.startsWith(base+'/')) {
        const restored=!localNavigation && restoreOrigin();
        const heading=controls.detail.querySelector('h4');
        const landing=restored || (route().kind || localNavigation ? heading : document.getElementById('evidence-crosswalk'));
        if (restored || localNavigation || (renderedHash && route().kind)) landing?.focus({preventScroll:true});
        if(landing)window.WBViewMotion?.queue(landing,location.hash);
      }
    }
    renderedHash=location.hash;localNavigation=false;
  }

  window.WBEvidenceCrosswalkUI=Object.freeze({mount,href,open});
  window.addEventListener('hashchange',()=>sync());
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',()=>sync(),{once:true});
  else sync();
})();

