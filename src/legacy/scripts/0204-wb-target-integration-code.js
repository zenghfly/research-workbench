
(() => {
  const oncology = document.getElementById('oncology-node-maps');
  const nav = document.getElementById('tc-oncology-nav');
  const path = oncology.querySelector('[data-nm-path]');
  const evidence = document.getElementById('exogenous-dose-evidence');
  const route = evidence.querySelector('[data-ep-path]');
  const backlink = document.getElementById('tc-quant-topic');
  const currentQuant = document.getElementById('tc-current-quant');
  const search = document.getElementById('pv-target');
  const topics = {
    p53: {id:'tc-p53', map:'tpmyc-p53-response', label:'p53mut 分组与用药响应', evidence:'tpmyc-p53-response/2'},
    myc: {id:'tc-myc', map:'tpmyc-max', label:'MYC 的 Omomyc、OMO-103 与 MYCi975 证据', evidence:'tpmyc-max/myc-omomyc-viability'}
  };
  const queryValues = {'tc-p53':'TP53 Y220C','tc-myc':'MYC','tc-adcy7':'ADCY7'};
  const related = {
    'tpmyc-p53-response': ['#tp53-myc/tc-p53','返回 p53mut 机制与结构 ↗'],
    'tpmyc-max': ['#tp53-myc/tc-myc','返回 MYC 机制与结构 ↗'],
    'adcy7': ['#target-evidence/adcy7-evidence','返回 ADCY7 专题 ↗']
  };
  let current = 'p53';

  function fromMap(value) {
    if (['tpmyc-wnt','tpmyc-ras','tpmyc-max'].includes(value)) return 'myc';
    if (value === 'tpmyc-p53-response') return 'p53';
    return null;
  }

  function show(topic, selectMap = false) {
    const changed = current !== topic;
    current = topic;
    for (const [name, entry] of Object.entries(topics)) {
      const selected = name === current;
      const card = document.getElementById(entry.id);
      card.hidden = !selected;
      if (changed && selected) window.workbenchMotion.enter(card);
      const button = nav.querySelector(`[data-tc-topic="${name}"]`);
      if (selected) button.setAttribute('aria-current','true');
      else button.removeAttribute('aria-current');
    }
    currentQuant.href = '#atlas/exogenous-dose-evidence/' + topics[current].evidence;
    currentQuant.textContent = topics[current].label + ' ↗';
    if (selectMap && fromMap(path.value) !== current) {
      path.value = topics[current].map;
      path.dispatchEvent(new Event('change',{bubbles:true}));
    }
  }

  function updateQuantitativeLink() {
    const item = related[route.value];
    backlink.hidden = !item;
    if (item) [backlink.href,backlink.textContent] = item;
  }

  function readHash() {
    const [page, anchor, key] = location.hash.slice(1).split('/');
    if (page === 'tp53-myc') {
      if (anchor === 'tc-myc' || anchor?.startsWith('tc-myc-')) show('myc',true);
      else if (!anchor || anchor === 'tc-p53' || anchor.startsWith('tc-p53-')) show('p53',true);
      else if (anchor === 'oncology-node-maps') show(fromMap(key || path.value) || current);
    }
    if (page === 'protein-viewer' && anchor === 'pv-target-finder' && Object.hasOwn(queryValues,key)) {
      search.value = queryValues[key];
    }
    updateQuantitativeLink();
  }

  path.addEventListener('change', () => show(fromMap(path.value) || current));
  route.addEventListener('change', updateQuantitativeLink);
  window.addEventListener('hashchange', readHash);
  document.addEventListener('click', event => {
    const tab = event.target.closest('#tc-oncology-nav [data-tc-topic]');
    if (tab && tab.hash === location.hash) {
      event.preventDefault();
      readHash();
      document.getElementById(topics[current].id).scrollIntoView({block:'start'});
    }
    const link = event.target.closest('a[href^="#protein-viewer/pv-target-finder/"]');
    if (link && link.hash === location.hash) readHash();
  });
  readHash();
  window.addEventListener('pageshow', () => {
    const hash = location.hash;
    const [page, anchor] = hash.slice(1).split('/');
    if (!['tc-p53-response','tc-myc-response','tc-adcy7-response'].includes(anchor)) return;
    const target = document.getElementById(anchor);
    if (target?.closest('section[data-panel]')?.id !== page) return;
    readHash();
    requestAnimationFrame(() => {
      if (location.hash === hash) target.scrollIntoView({block:'start',behavior:'instant'});
    });
  });
})();

