
(() => {
  'use strict';
  const root = document.getElementById('exogenous-dose-evidence');
  const registry = JSON.parse(document.getElementById('wb-native-pathway-data').textContent);
  const data = JSON.parse(document.getElementById('ep-source-data').textContent);
  const alleles = JSON.parse(document.getElementById('ep-p53mut-data').textContent);
  const p53Route = 'tpmyc-p53-response';
  const maps = new Map(registry.maps.map(map => [map.id, map]));
  const entries = new Map(data.map(row => [row.route, row]));
  const adcy7Route = 'adcy7';
  const adcy7Overview = document.getElementById('adcy7-evidence');
  maps.set(adcy7Route,{id:adcy7Route,title:'ADCY7（AC7）与细胞生死证据',nodes:[
    {id:'ac7',label:'ADCY7（AC7）',compartment:'腺苷酸环化酶 7 · 区分膜信号、核内作用与通路背景'}
  ]});
  const query = name => root.querySelector('[data-ep-'+name+']');
  const pathMenu = query('path'), caseMenu = query('case'), canvas = query('view'), editor = query('edit-form');
  const missingCase = document.createElement('p');
  missingCase.setAttribute('role','status');
  missingCase.textContent='此链接指定的证据卡已无法定位。下方显示当前选择，请按通路和研究重新选择。';
  missingCase.hidden=true;
  pathMenu.closest('label').parentElement.before(missingCase);
  const titles = {death:'死亡／膜完整性读出',survival:'存活或活细胞测量',marker:'凋亡相关标志',proxy:'活力、增殖或其他代理指标',context:'机制或关联证据'};
  const curves = {dose:'有剂量–响应图',series:'有多浓度比较图',time:'有时间过程图',point:'有固定条件读出',none:'未找到相匹配曲线',unverified:'曲线未核实'};
  const colors = {
    input:['#f9efe4','#bf8e69','#724632'], anchor:['#deeff2','#527f88','#264a51'],
    paper:['#f6f1fb','#ab97be','#514362'], death:['#faeef1','#b87382','#773d4c'],
    plain:['#f6f8f6','#9bad9f','#375149']
  };
  const edits = new Map();
  let selected, chosen, node, map;
  const ns = 'http://www.w3.org/2000/svg';

  function html(tag, text) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    return el;
  }
  function svg(tag, attrs, text) {
    const el = document.createElementNS(ns,tag);
    for (const [name,value] of Object.entries(attrs || {})) el.setAttribute(name,value);
    if (text) el.textContent = text;
    return el;
  }
  function openLink(text, href) {
    try {
      const url = new URL(href);
      if (url.protocol !== 'https:' || url.username || url.password) return null;
      const link = html('a',text);
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      return link;
    } catch { return null; }
  }
  function svgText(text,x,y,opts={}) {
    return svg('text',{x,y,'font-size':opts.size || 15,fill:opts.fill || '#273f42',
      'font-weight':opts.weight || 500,'text-anchor':opts.center?'middle':'start'},text);
  }
  function displayNode(route, entry) {
    return route===p53Route?'p53mut（突变型 p53）':entry.label;
  }
  function groupOnly(item) { return ['遗传比较','自然背景'].includes(item.inputKind); }
  function labelLines(text,capacity) {
    const chars = Array.from(String(text || '').trim());
    const lines = [];
    while (chars.length && lines.length<3) {
      let width=0, cursor=0, gap=0;
      while (cursor<chars.length) {
        width += /\p{Script=Han}|[（）／，、]/u.test(chars[cursor]) ? 1 : .61;
        if (width>capacity && cursor) break;
        if (/\s|[、/（）]/.test(chars[cursor])) gap=cursor+1;
        cursor++;
      }
      if (cursor<chars.length && gap>cursor*.65) cursor=gap;
      const line = chars.splice(0,cursor).join('').trim();
      if (line) lines.push(line);
    }
    if (chars.length) lines[lines.length-1]=lines.at(-1).slice(0,-1)+'…';
    return lines;
  }
  function box(id,x,y,w,h,kicker,label,kind) {
    const [fill,stroke,ink] = colors[kind];
    const g = svg('g',{id});
    g.append(svg('title',{},kicker+' · '+label),svg('rect',{x,y,width:w,height:h,rx:kind==='input'?25:16,
      fill,stroke,'stroke-width':kind==='anchor'?2.2:1.65}));
    g.append(svgText(kicker,x+w/2,y+23,{center:true,size:12,fill:ink,weight:680}));
    const lines = labelLines(label,(w-28)/15);
    const first = y+45+(3-lines.length)*3;
    for (const [i,line] of lines.entries()) {
      g.append(svgText(line,x+w/2,first+i*18,{center:true,size:15,fill:ink,weight:680}));
    }
    return g;
  }
  function edge(id,d,mode) {
    const stroke = mode==='condition'?'#a96b44':mode==='related'?'#778b86':'#557883';
    return svg('path',{id,d,fill:'none',stroke,'stroke-width':2.5,'stroke-linejoin':'round',
      'marker-end':'url(#ep-arrow-'+mode+')',...(mode==='related'?{'stroke-dasharray':'6 5'}:{})});
  }
  function markers() {
    const defs = svg('defs');
    for (const [type,ink] of [['condition','#a96b44'],['related','#778b86'],['readout','#557883']]) {
      const mark = svg('marker',{id:'ep-arrow-'+type,viewBox:'0 0 9 10',refX:8,refY:5,
        markerWidth:8,markerHeight:9,orient:'auto',markerUnits:'userSpaceOnUse'});
      mark.append(svg('path',{d:'M0 0 L9 5 L0 10 Z',fill:ink}));
      defs.append(mark);
    }
    return defs;
  }
  function shorten(text,max) {
    const chars=Array.from(text);
    return chars.length>max?chars.slice(0,max-1).join('')+'…':text;
  }
  function makeDiagram(labels) {
    const graph=svg('svg',{viewBox:'0 0 1150 438',width:1150,height:438,role:'img',
      'aria-labelledby':'ep-svg-title ep-svg-description','font-family':'system-ui, Microsoft YaHei, sans-serif'});
    graph.append(svg('title',{id:'ep-svg-title'},map.title+' · '+displayNode(map.id,node)),
      svg('desc',{id:'ep-svg-description'},[chosen.inputLabel,chosen.inputDetail,chosen.model,chosen.genotype,chosen.effect,chosen.axis,chosen.time,chosen.finding,chosen.fig].filter(Boolean).join('。')),
      markers(),svg('rect',{id:'cell-frame',x:24,y:121,width:1102,height:293,rx:29,
        fill:'#edf6f4',stroke:'#91b3ac','stroke-width':2}),
      svg('rect',{id:'publication-frame',x:580,y:164,width:517,height:142,rx:23,
        fill:'#f2edf8',stroke:'#b9a7c8','stroke-width':1.5,'stroke-dasharray':'7 5'}));
    const group=groupOnly(chosen);
    graph.append(svgText(group?'对照 · 原文研究分组':'外加 · 原文药物或刺激',48,67,{weight:670,fill:group?'#435d52':'#674d3c'}),
      svgText('细胞背景 · 通路证据',51,147,{weight:680}),
      svgText('原文测量与终点判读',858,186,{weight:670,fill:'#574568'}));
    graph.append(edge('treatment-to-assay','M719 112 V205',group?'related':'condition'),
      edge('node-to-context','M280 247 H321','related'),
      edge('context-to-assay','M551 247 H608','related'),
      edge('assay-to-category','M828 247 H858','readout'));
    graph.append(box('external-condition',574,19,290,93,chosen.inputKind,labels.input,group?'plain':'input'),
      box('pathway-node',54,205,226,84,'研究节点',labels.node,'anchor'),
      box('mechanism-context',321,205,230,84,'通路与药理作用',chosen.mechanismShort || chosen.signal || selected.mechanismShort || chosen.effect,'plain'),
      box('article-assay',608,205,220,84,'论文的实测读出',labels.readout,'paper'),
      box('endpoint-interpretation',858,205,218,84,'原文结果',labels.result,chosen.endpoint==='death'?'death':'paper'));
    graph.append(svg('path',{d:'M53 324 H1097',stroke:'#b9cec7','stroke-width':1}),
      svgText('原文检验',55,348,{size:13,weight:680}),
      svgText((curves[chosen.curve] || curves.unverified)+' · '+shorten(chosen.fig || '图号未核实',48),129,348,{size:13}),
      svgText('细胞模型',55,370,{size:13,weight:680}),
      svgText(shorten(chosen.model,72),129,370,{size:13}),
      svgText('突变参照',55,392,{size:13,weight:680}),
      svgText(shorten(chosen.genotype,72),129,392,{size:13}),
      svg('text',{x:1088,y:348,'text-anchor':'end','font-size':12,fill:'#000'},'虚线 · 研究定位或关联'));
    return graph;
  }
  function labels(key) {
    const nodeText=selected.route!==p53Route?chosen.nodeShort || node.label:
      String(chosen.pmid)==='41748563'?'p53mut · Y220 四种变体':'p53mut · Y220C';
    const base = {input:chosen.inputLabel,node:nodeText,
      readout:chosen.readoutShort || chosen.readout,result:chosen.findingShort || chosen.finding.split('。')[0]};
    return {...base,...(edits.get(key) || {}),input:base.input};
  }
  function redraw() {
    const left = canvas.scrollLeft;
    canvas.replaceChildren(makeDiagram(labels(selected.route+'/'+caseMenu.value)));
    canvas.scrollLeft = left;
  }
  function linkList(item) {
    const links = [[item.fig?'原文 · '+item.fig:'原文',item.url]];
    if (item.pmid) links.push(['PubMed · '+item.pmid,'https://pubmed.ncbi.nlm.nih.gov/'+item.pmid+'/']);
    if (item.doi && item.url!=='https://doi.org/'+item.doi) links.push(['DOI','https://doi.org/'+item.doi]);
    return links.map(([title,href])=>openLink(title,href)).filter(Boolean);
  }
  function printEvidence() {
    const citation = [chosen.title,chosen.year,chosen.pmid?'PMID '+chosen.pmid:''].filter(Boolean).join(' · ');
    query('citation').textContent=citation;
    const fields=[[groupOnly(chosen)?'研究分组':'原文外加条件',chosen.inputDetail],['细胞模型',chosen.model],['突变与参照',chosen.genotype],
      ['检测终点',chosen.readout],['读出时间',chosen.time],['图表的轴与分组',chosen.axis],
      ['图或曲线', (curves[chosen.curve] || curves.unverified)+' · '+(chosen.fig || '图号未核实')],
      ['原文支持',chosen.evidence],['证据缺口',Array.isArray(chosen.gaps)?chosen.gaps.join('。'):chosen.gaps]];
    query('fields').replaceChildren(...fields.filter(([,value])=>value).flatMap(([name,value])=>[html('dt',name),html('dd',value)]));
    const crosswalk = html('a', '查看这张证据卡的关联与缺口');
    crosswalk.href = '#credibility-audit/evidence-crosswalk/record/' + encodeURIComponent('external:' + selected.route + ':' + (chosen.recordIndex ?? caseMenu.value));
    query('links').replaceChildren(...linkList(chosen), crosswalk);
  }
  function paperId(card) {
    const pmid=String(card?.pmid || '').trim();
    if (/^\d{1,10}$/.test(pmid)) return 'PMID:' + pmid;
    const doi=String(card?.doi || '').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'');
    return /^10\.\d{4,9}\/[^\s]+$/i.test(doi) ? 'DOI:' + doi : '';
  }
  const paperButton=query('verify');
  paperButton.addEventListener('click',()=>{
    const id=paperId(chosen);
    if (!id) return;
    location.hash='#skill-center/search';
    window.workbenchPrefillTopicLiterature(id);
    document.getElementById('sc-search').requestSubmit();
    document.getElementById('sc-query').focus({preventScroll:true});
  });
  function updateCase() {
    missingCase.hidden=true;
    const previous=chosen;
    chosen=selected.cards[Number(caseMenu.value)];
    const citation=paperId(chosen);
    paperButton.hidden=!citation;
    paperButton.title=citation;
    if (!chosen) return;
    caseMenu.title=caseMenu.selectedOptions[0]?.text || '';
    query('node').textContent=displayNode(map.id,node);
    query('scope').textContent=map.title+' · '+node.compartment;
    const badge=query('grade');
    badge.textContent=chosen.grade?chosen.grade+' · '+titles[chosen.endpoint]:titles[chosen.endpoint];
    badge.dataset.kind=['death','survival'].includes(chosen.endpoint)?'observed':'limited';
    query('input-fact').dataset.type=groupOnly(chosen)?'group':'exogenous';
    query('input-kind').textContent=groupOnly(chosen)?'原文分组':'原文外加条件';
    query('input-name').textContent=chosen.inputLabel;
    query('input-detail').textContent=chosen.inputDetail;
    query('comparator').textContent=chosen.model+'。'+chosen.genotype;
    query('effect').textContent=chosen.effect;
    query('finding').textContent=chosen.finding;
    query('p53mut').hidden=selected.route!==p53Route;
    const initial=labels(selected.route+'/'+caseMenu.value);
    for (const [field,text] of Object.entries(initial)) {
      const control=editor.elements.namedItem(field);
      if (control) control.value=text;
    }
    printEvidence();
    canvas.scrollLeft=0;
    redraw();
    if (previous && previous!==chosen) window.workbenchMotion.enter(canvas.firstElementChild);
  }
  function updatePath(setCase) {
    selected=entries.get(pathMenu.value);
    map=maps.get(selected.route);
    node=map.nodes.find(item=>item.id===selected.node);
    const group=registry.atlas.includes(map.id)?'atlas':'tp53-myc';
    const widget=group==='atlas'?'atlas-node-maps':'oncology-node-maps';
    const link=query('mechanism');
    link.href=map.id===adcy7Route?'#target-evidence/adcy7-evidence':'#'+[group,widget,map.id,node.id].join('/');
    link.textContent=map.id===adcy7Route?'查 ADCY7 靶点概览 ↗':'查通路节点 ↗';
    const options=selected.cards.map((card,i)=>{
      const caption=map.id===adcy7Route?card.title+' · '+card.inputLabel:card.conditionShort || card.inputLabel;
      const location=card.fig.split(/[（；]/u)[0];
      return new Option(selected.cards.length===1?caption:[caption,location,card.year].filter(Boolean).join(' · '),String(i));
    });
    if (map.id===adcy7Route) {
      const sections=new Map();
      for (const [i,card] of selected.cards.entries()) {
        if (!sections.has(card.group)) {
          const section=html('optgroup');
          section.label=card.group;
          sections.set(card.group,section);
        }
        sections.get(card.group).append(options[i]);
      }
      caseMenu.replaceChildren(...sections.values());
    } else caseMenu.replaceChildren(...options);
    // A menu value is a display slot. Bookmarked numbers belong to the source card.
    const locate=key=>/^\d+$/.test(key)
      ? selected.cards.findIndex((card,i)=>(card.recordIndex ?? i)===Number(key))
      : selected.cards.findIndex(card=>card.id===key);
    const requested=setCase ? locate(setCase) : -1;
    const preferred=map.id===adcy7Route ? locate('cd4-pge2') : map.id===p53Route ? locate('2') : 0;
    caseMenu.value=String(requested>=0 ? requested : Math.max(preferred,0));
    updateCase();
    missingCase.hidden=!setCase || requested>=0;
  }
  function hrefFor(route,index) { return '#atlas/exogenous-dose-evidence/'+route+'/'+index; }
  function renderTable() {
    const rows=[];
    for (const entry of data) {
      const record=maps.get(entry.route);
      const label=record.title+' · '+displayNode(record.id,record.nodes.find(item=>item.id===entry.node));
      for (const [i,card] of entry.cards.entries()) {
        const row=html('tr');
        const heading=html('th');
        heading.scope='row';
        const local=html('a',label);
        local.href=hrefFor(entry.route,card.id || (card.recordIndex ?? i));
        heading.append(local);
        const paper=html('td');
        const link=openLink(card.fig || '原文',card.url);
        if (link) paper.append(link);
        else paper.textContent='未核实原文链接';
        row.append(heading,html('td',card.inputLabel),
          html('td',(curves[card.curve] || curves.unverified)+' · '+titles[card.endpoint]),html('td',card.finding),paper);
        rows.push(row);
      }
    }
    query('table').replaceChildren(...rows);
  }
  function reveal() {
    const hash=location.hash;
    const [page,anchor,route,index]=hash.slice(1).split('/');
    if (page==='target-evidence' && anchor==='adcy7-evidence') {
      window.WBViewMotion.queue(adcy7Overview,hash);
      return;
    }
    if (page!=='atlas' || anchor!==root.id) return;
    if (entries.has(route)) {
      pathMenu.value=route;
      updatePath(index);
    } else missingCase.hidden=!route;
    window.WBViewMotion.queue(root,hash);
  }
  for (const [title,ids] of [['12 个核心通路',registry.atlas],['TP53 与 MYC',registry.oncology],['新增靶点证据',[adcy7Route]]]) {
    const group=html('optgroup');
    group.label=title;
    for (const id of ids) if (entries.has(id)) group.append(new Option(id===p53Route?'p53mut · 突变型 p53 与外源响应':maps.get(id).title,id));
    pathMenu.append(group);
  }
  pathMenu.addEventListener('change',()=>updatePath());
  caseMenu.addEventListener('change',updateCase);
  editor.addEventListener('submit',event=>event.preventDefault());
  editor.addEventListener('input',()=>{
    const values=Object.fromEntries([...new FormData(editor)].map(([key,value])=>[key,value.trim()]).filter(([,value])=>value));
    edits.set(selected.route+'/'+caseMenu.value,values);
    redraw();
  });
  editor.addEventListener('reset',event=>{
    event.preventDefault();
    edits.delete(selected.route+'/'+caseMenu.value);
    updateCase();
  });
  query('export').addEventListener('click',()=>{
    const graphic=canvas.querySelector('svg');
    const content=new XMLSerializer().serializeToString(graphic);
    const link=html('a');
    const url=URL.createObjectURL(new Blob([content],{type:'image/svg+xml;charset=utf-8'}));
    link.href=url;
    link.download=selected.route+'-'+(chosen.id || 'evidence-'+((chosen.recordIndex ?? Number(caseMenu.value))+1))+'.svg';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
  });
  addEventListener('hashchange',reveal);
  root.addEventListener('click',event=>{
    const link=event.target.closest('a[href^="#atlas/exogenous-dose-evidence/"]');
    if (link?.hash===location.hash) reveal();
  });
  for (const [allele,...observations] of alleles) {
    const row=html('tr'), heading=html('th',allele);
    heading.scope='row';
    row.append(heading,...observations.map(value=>html('td',value)));
    query('alleles').append(row);
  }
  renderTable();
  updatePath();
  reveal();
})();
