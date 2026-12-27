(() => {
  'use strict';
  const toolbar = document.getElementById('compact-toolbar');
  const nav = document.querySelector('#workbench-sidebar .edition-nav');
  const home = document.querySelector('#home > .result-page-head');
  if (!toolbar || !nav || !home || document.getElementById('ws-bookmarks')) return;
  const make = (tag, cls, label) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (label != null) el.textContent = label;
    if (tag === 'button') el.type = 'button';
    return el;
  };
  const svg = (tag, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    return el;
  };
  const icon = d => {
    const art = svg('svg', {viewBox:'0 0 24 24',width:18,height:18,fill:'none',stroke:'currentColor',
      'stroke-width':'1.65','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'});
    art.append(svg('path',{d}));
    return art;
  };
  const link = (text, href, cls) => {
    const a = make('a', cls, text);
    a.href = href;
    return a;
  };
  const symbols = {
    research:'M19 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 6 5 5M9 10h6m-3-3v6',
    'protein-interactions':'M3 12c0-9 11-9 11 0s-11 9-11 0Zm7 0c0-9 11-9 11 0s-11 9-11 0Z',
    'target-evidence':'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9m-4 0v4h4',
    'signal-network':'M5 8a3 3 0 1 0 0-6 3 3 0 1 0 0 6Zm14 6a3 3 0 1 0 0-6 3 3 0 1 0 0 6ZM6 22a3 3 0 1 0 0-6 3 3 0 1 0 0 6Zm-1-6V8m3-2 8 4m-7 8 7-5',
    'data-validation':'M3 6a9 3 0 1 0 18 0 9 3 0 1 0-18 0Zm0 0v12c0 2 4 3 9 3M21 6v6M3 12c0 2 4 3 9 3m3 3 2 2 5-5',
    'tp53-myc':'M6 2c0 10 12 10 12 20M18 2C18 12 6 12 6 22M7 5h10M7 19h10M9 9h6M9 15h6',
    multifactor:'M3 4h6v5H3zM3 15h6v5H3zM16 9h5v6h-5zM9 6h3v12H9m3-6h4',
    mechanisms:'M12 3v18M3 12h18M5 5l14 14M5 19 19 5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0Z',
    systems:'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-5 2v4',
    coupling:'M10 14a5 5 0 0 1 0-7l3-3a5 5 0 1 1 7 7l-2 2m-4-3a5 5 0 0 1 0 7l-3 3a5 5 0 0 1-7-7l2-2',
    erk:'M3 17h4l3-12 4 14 3-10 2 5h3',abcb:'M4 4v16M20 4v16M7 12h10m-4-4 4 4-4 4',
    'protein-viewer':'M12 2 3 7v10l9 5 9-5V7l-9-5Zm0 20V12l9-5M3 7l9 5',
    sequence:'M4 5v14M8 5v9M12 5v14M16 5v9M20 5v14',
    addgene:'M19 7a8 8 0 1 0 1 8m-4-6 4-1 1-4m-10 8h5',
    'response-audit':'M4 3h16v18H4zM4 9h16M10 9v12m3-6 1 1 3-3',
    quantitative:'M3 3v18h18M7 16l4-6 4 2 6-8',
    figures:'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M15 8h.5',
    'source-studio':'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
    'new-evidence':'M12 6C8 3 5 3 2 4v15c4-1 7-1 10 2 3-3 6-3 10-2V4c-4-1-7-1-10 2v15',
    'credibility-audit':'M12 2c2 2 6 3 9 3v6c0 5-4 9-9 11-5-2-9-6-9-11V5c3 0 7-1 9-3Zm-4 10 3 3 5-6',
    'vector-editor':'M4 16 16 4l4 4L8 20H4zM13 7l4 4M4 16l4 4',
    'figure-composer':'M3 4h18v16H3zM11 4v16m0-9h10',
    'skill-center':'M12 2 2 7l10 5 10-5Zm-10 10 10 5 10-5M2 17l10 5 10-5',
    'evidence-resources':'M4 5h4v15H4zM11 5h3v15h-3zM16 6l3-1 3 14-3 1z',
    biopharm:'M9 3h6M10 3v7L4 20h16l-6-10V3M7 15h10',
    workbook:'M6 3h14v18H6zM3 7h5M3 12h5M3 17h5M11 8h5',
    coverage:'M21 12a9 9 0 1 1-9-9v9zM16 2v6h6a8 8 0 0 0-6-6Z'
  };
  const pages = new Map();
  for (const a of nav.querySelectorAll('a[href^="#"]')) {
    const id = a.hash.slice(1);
    pages.set(id,a.textContent.trim());
    if (symbols[id] && !a.querySelector('svg')) a.prepend(icon(symbols[id]));
  }

  // Modal content is constructed only on demand. Native dialogs preserve tab order and focus.
  const sheet = make('dialog','ws-sheet');
  sheet.id = 'ws-sheet';
  sheet.dataset.liquidGlass='frost';
  sheet.setAttribute('aria-labelledby','ws-sheet-title');
  const heading = make('h2');
  heading.id = 'ws-sheet-title';
  const close = make('button','ws-close');
  close.setAttribute('aria-label','关闭');
  close.append(icon('M5 5l14 14M5 19 19 5'));
  const bar = make('header');
  bar.append(heading,close);
  const content = make('div','ws-content');
  sheet.append(bar,content);
  document.body.append(sheet);
  close.onclick = () => sheet.close();
  sheet.addEventListener('click', event => {
    const destination=event.target.closest('a[href]');
    if (destination) {
      sheet.close();
      if (location.hash===destination.hash) {
        const [,section]=destination.hash.split('/');
        const anchor=document.getElementById(section || destination.hash.slice(1));
        if(anchor) window.WBViewMotion?.queue(anchor,destination.hash);
      }
    }
    else if (event.target===sheet) {
      const box=sheet.getBoundingClientRect();
      if(event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom) sheet.close();
    }
  });
  window.addEventListener('hashchange',()=>{ if(sheet.open) sheet.close(); });
  function present(title, children) {
    heading.textContent = title;
    content.replaceChildren(...children);
    if (!sheet.open) sheet.showModal();
    content.scrollTop = 0;
  }

  // Only explicit, internal route bookmarks live in this tab. No queries or form state.
  const storeKey = 'workbench.tab-marks.v1';
  const pin = make('button');
  pin.id = 'ws-bookmarks';
  pin.setAttribute('aria-label','本页签收藏');
  pin.setAttribute('aria-haspopup','dialog');
  pin.setAttribute('aria-controls', sheet.id);
  pin.title = '本页签收藏';
  pin.append(icon('M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Z'));
  toolbar.insertBefore(pin,toolbar.querySelector('.layout-options'));
  const marks = new Map();
  const valid = value => typeof value==='string' && /^#[a-z][\w-]*(?:\/[A-Za-z0-9._:~%()+-]+)*$/.test(value)
    && value.length<=512 && pages.has(value.slice(1).split('/')[0]) && !/%(3f|26|3d|0a|0d)/i.test(value);
  let transient = false;
  try {
    for (const [route,name] of JSON.parse(sessionStorage.getItem(storeKey)||'[]').slice(0,30))
      if(valid(route) && typeof name==='string') marks.set(route,name.slice(0,120));
  } catch { transient = true; }
  function currentPlace() {
    const hash=location.hash||'#home';
    const [page,section]=hash.slice(1).split('/');
    const fallback='#'+page;
    if (!valid(hash) || (page==='skill-center' && section==='search')) return fallback;
    if (section==='models' && hash.includes('/catalog/')) return '#skill-center/models/catalog';
    if(!['atlas-node-maps','erk-node-maps','oncology-node-maps'].includes(section)) return hash;
    const root=document.getElementById(section);
    const graph=root?.querySelector('[data-nm-path]')?.value;
    const node=root?.querySelector('[data-nm-node]')?.value;
    const locationKey=[fallback,section,graph,node].filter(Boolean).join('/');
    return graph && valid(locationKey) ? locationKey : hash;
  }
  function refresh() {
    const saved = marks.has(currentPlace());
    pin.classList.toggle('ws-saved',saved);
    pin.title = '本页签收藏 · ' + marks.size + (saved ? ' · 当前位置已收藏' : '');
  }
  const maps = new Map();
  function describe(route) {
    const [page,section,id,node] = route.slice(1).split('/');
    let label = pages.get(page);
    if (!section) return label;
    const anchor = document.getElementById(section);
    if(maps.has(id) && node) {
      const name = anchor?.querySelector('[data-nm-node]')?.selectedOptions[0]?.textContent;
      if(name) return maps.get(id).title+' · '+name.slice(0,60);
    }
    const sub = anchor?.matches('h2,h3,h4') ? anchor : anchor?.querySelector('h3,h4');
    const title = maps.get(id)?.title || sub?.textContent.trim() || section;
    return label + ' · ' + title.slice(0,75);
  }
  function showMarks() {
    const hash = location.hash || '#home';
    const current = currentPlace();
    const saved = marks.has(current);
    const toggle = make('button','ws-toggle',saved ? '取消收藏当前位置' :
      (current===hash ? '收藏当前位置' : current.split('/').length===4 && current.includes('-node-maps/') ? '收藏当前节点' : '收藏当前栏目'));
    toggle.disabled = !valid(current) || (!saved && marks.size>=30);
    const note = make('p','ws-note',transient ? '当前无法写入浏览器，刷新后收藏将清空。' :
      '最多收藏 30 个工作台链接，仅保留在本页签。不会保存表单或搜索内容。');
    const rows = [toggle,note];
    function change(route,adding,index=0) {
      if(adding) marks.set(route,describe(route));
      else marks.delete(route);
      try {
        sessionStorage.setItem(storeKey,JSON.stringify([...marks]));
        transient = false;
      } catch { transient = true; }
      refresh();
      showMarks();
      (content.querySelectorAll('.ws-remove')[index-1] || content.querySelector('.ws-toggle')).focus({preventScroll:true});
    }
    toggle.onclick = () => change(current,!saved);
    [...marks].reverse().forEach(([route,name],i) => {
      const row = make('div','ws-row');
      const a = link(name,route);
      if (route===current) a.setAttribute('aria-current','location');
      if(route.includes('/')) a.append(make('small',null,route));
      const remove = make('button','ws-remove','移除');
      remove.setAttribute('aria-label','移除 '+name);
      remove.onclick=()=>change(route,false,i);
      row.append(a,remove);
      rows.push(row);
    });
    present('本页签收藏 · '+marks.size,rows);
  }
  pin.onclick = () => { refresh(); showMarks(); };
  document.addEventListener('change',event=>{
    if(event.target.matches?.('[data-nm-path],[data-nm-node]')) refresh();
  });
  document.addEventListener('click',event=>{
    if(event.target.closest?.('.nm-widget')) refresh();
  });
  window.addEventListener('hashchange',refresh);
  refresh();

  const source = window.WBHomeIndex;
  if (!source) return;
  for(const map of source.maps) maps.set(map.id,map);
  const series = [
    {label:'核心通路',ids:source.atlas,href:'#atlas/atlas-node-maps/',color:'var(--ws-teal)'},
    {label:'TP53 与 MYC',ids:source.oncology,href:'#tp53-myc/oncology-node-maps/',color:'var(--ws-gold)'}
  ];
  const items = series.flatMap(group=>group.ids.filter(id=>maps.has(id)).map(id=>({
    ...group, title:maps.get(id).title, count:maps.get(id).count, href:group.href+id
  }))).filter(row=>row.count);
  const total = items.reduce((sum,item)=>sum+item.count,0);
  if (!total) return;
  const index = make('div','ws-index');
  const disk = svg('svg',{viewBox:'-100 -100 200 200',class:'ws-ring',role:'group','aria-label':'按图内节点数分段，点击色带直达机制图'});
  const count = svg('text',{class:'ws-count',y:4,'text-anchor':'middle'});
  const unit = svg('text',{class:'ws-unit',y:24,'text-anchor':'middle'});
  const detail = make('div','ws-legend');
  const select = make('button','ws-browse');
  select.id='ws-map-list';
  select.setAttribute('aria-haspopup','dialog');
  select.setAttribute('aria-controls',sheet.id);
  select.append(make('span',null,items.length+' 张机制图'),icon('m9 5 7 7-7 7'));
  detail.append(select);
  const listLinks = series.map(group=>{
    const a = link(group.label,group.href.slice(0,-1),'ws-series');
    a.style.setProperty('--ws-tone',group.color);
    a.append(make('b',null,items.filter(item=>item.label===group.label).length));
    detail.append(a);
    return a;
  });
  const hint = make('span','ws-hint');
  detail.append(hint);
  function focus(item) {
    count.textContent = item ? item.count : total;
    unit.textContent = item ? '本图节点' : '节点记录';
    hint.textContent = item ? item.title : '按图内节点数分布';
    listLinks.forEach((a,i)=>a.classList.toggle('ws-on',series[i].label===item?.label));
  }
  focus();
  // One inner tick per recorded node. Repeated nodes in different maps count separately.
  const polar = (r,t)=>[Math.sin(t)*r,-Math.cos(t)*r].map(x=>x.toFixed(2)).join(' ');
  const arc = (r,a,b)=>'M'+polar(r,a)+'A'+r+' '+r+' 0 '+(b-a>Math.PI?1:0)+' 1 '+polar(r,b);
  const gap = Math.min(.042,Math.PI/items.length);
  const unitAngle = (2*Math.PI-gap*items.length)/total;
  let at = 0;
  for (const item of items) {
    const end = at + item.count*unitAngle;
    const a = svg('a',{href:item.href,'aria-label':item.title+' · '+item.count+' 个节点',tabindex:-1});
    a.style.setProperty('--ws-tone',item.color);
    const tick = [];
    for(let i=0;i<item.count;i++) {
      const t = at + (i+.5)*unitAngle;
      tick.push('M'+polar(i%5?64:60,t)+'L'+polar(70,t));
    }
    a.append(svg('path',{d:arc(81,at,end),class:'ws-arc'}),svg('path',{d:tick.join(''),class:'ws-ticks'}),
      svg('path',{d:arc(78,at,end),stroke:'transparent','stroke-width':34}));
    a.addEventListener('pointerenter',()=>focus(item));
    a.addEventListener('pointerleave',()=>focus());
    disk.append(a);
    at = end+gap;
  }
  disk.append(count,unit);
  index.append(disk,detail);
  home.append(index);
  select.onclick = ()=>{
    const sections = series.map(group=>{
      const div = make('section','ws-map-group');
      div.append(make('h3',null,group.label));
      for(const item of items.filter(i=>i.label===group.label)){
        const a=link(item.title,item.href,'ws-map');
        a.append(make('b',null,item.count+' 节点'));
        div.append(a);
      }
      return div;
    });
    present('逐节点机制图',sections);
  };
})();
