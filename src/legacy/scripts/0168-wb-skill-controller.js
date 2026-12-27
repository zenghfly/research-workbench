
(() => {
  'use strict';
  const root = document.getElementById('skill-center');
  const byId = suffix => document.getElementById('sc-' + suffix);
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const tabViews = new Map(tabs.map(tab=>[tab.id.slice(7),{
    tab, panel:document.getElementById(tab.getAttribute('aria-controls'))
  }]));
  let activeView = tabs.find(tab=>tab.getAttribute('aria-selected')==='true')?.id.slice(7);
  let queueNeedsRender=true;
  const searchInput = byId('query');
  byId('search').before(window.WBSearchPrivacy.controls());
  window.addEventListener('wb-search-privacy-change',()=>{
    if(!window.WBSearchPrivacy.isPublic){cancel();clearMismatchedSearch();showStatus('已切换到本地检索。');}
  });
  const provider = byId('provider');
  const defaultScope = provider.querySelector('option[selected]').value;
  provider.value = defaultScope;
  const signalEvidence = byId('dusp6-evidence');
  const dusp6Query = value => {
    const text = String(value).normalize('NFKC').trim().toLowerCase();
    const direct = /(^|[^a-z0-9])(?:dusp[-\s]*6|mkp[-‐‑–—\s]*3|pyst1|dual specificity phosphatase 6)(?![a-z0-9]|[-‐‑–—]as\d)/.test(text);
    if (!direct) return false;
    const scope = window.WBProjectSearch.requested(value,defaultScope);
    return scope.mode === 'project' && scope.anchors.every(pattern => pattern.test('DUSP6 ERK p-ERK MAPK apoptosis cell death viability survival'));
  };
  const sourcePanel = byId('local-evidence');
  function syncSignalEvidence(value) {
    signalEvidence.hidden = !dusp6Query(value);
    byId('demo').textContent=value.trim() ? '查当前问题的离线证据' : '查看 DUSP6 离线示例';
    const result = window.WBLocalEvidence.search(value,provider.value);
    window.WBLocalEvidence.render(sourcePanel,result,value,!signalEvidence.hidden);
    return result;
  }
  function hidePreviousEvidence() {
    signalEvidence.hidden = true;
    sourcePanel.hidden = true;
    sourcePanel.open = false;
    sourcePanel.replaceChildren();
    byId('demo').textContent=searchInput.value.trim() ? '查当前问题的离线证据' : '查看 DUSP6 离线示例';
  }
  searchInput.addEventListener('input',hidePreviousEvidence);
  provider.addEventListener('change',hidePreviousEvidence);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',() => {
    if(searchInput.value.trim() && byId('tab-search').getAttribute('aria-selected')==='true') syncSignalEvidence(searchInput.value);
  },{once:true});
  const storageKey = 'wb-skill-review-01';
  const schema = 'workbench-research-review/v1';
  const limit = 150;
  const states = ['待核查', '已定位原文', '已核查 · 人工判断', '暂未取得'];
  const kindNames = {paper:'论文', dataset:'公开数据', software:'公开项目', gene:'人类基因', pathway:'通路'};
  const offlineRecords = [
    {title:'Hyperactivation of ERK by multiple mechanisms is toxic to RTK–RAS mutation-driven lung adenocarcinoma cells',
     authors:'Unni 等', journal:'eLife', year:'2018', doi:'10.7554/eLife.33718', pmid:'30475204',
     url:'https://elifesciences.org/articles/33718/figures#fig3', sources:['工作台已核实 · 论文'],
     description:'DUSP6、pERK 与活力读出的模型内比较。Fig. 3D–E 与相关补图。'},
    {title:'Dual specificity phosphatase 6 (DUSP6) is an ETS-regulated negative feedback mediator of oncogenic ERK signaling in lung cancer cells',
     authors:'Zhang 等', journal:'Carcinogenesis', year:'2010', doi:'10.1093/carcin/bgq020', pmid:'20097731',
     url:'https://pmc.ncbi.nlm.nih.gov/articles/PMC2847094/#fig5', sources:['工作台已核实 · 论文'],
     description:'DUSP6、pERK 与凋亡读出的比较。Fig. 4C、5A–D。'}
  ];
  const element = (tag, value, className) => {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    if (className) node.className = className;
    return node;
  };
  const button = (value, action) => {
    const node = element('button', value);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  };
  const clean = (value, max = 320) => (
    typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, max) : ''
  );
  function urlOf(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch {
      return '';
    }
  }
  function link(url, title) {
    const safe = urlOf(url);
    if (!safe) return element('span', title);
    const node = element('a', title);
    node.href = safe;
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
    return node;
  }
  const publication=window.WBPublicationMetadata;
  const statusLabels=record=>record.publicationFlags.map(tag=>publication.labels[tag]);
  function normalize(r) {
    if (!r || typeof r !== 'object') return null;
    const title = clean(r.title, 600);
    const candidateDoi = clean(r.doi).replace(/^https?:\/\/doi\.org\//i, '').toLowerCase();
    const doi = /^10\.\d{4,9}\/\S+$/.test(candidateDoi) ? candidateDoi : '';
    const pmid = /^\d+$/.test(String(r.pmid ?? '')) ? String(r.pmid) : '';
    const url = urlOf(r.url) || (doi ? 'https://doi.org/' + encodeURI(doi) : '');
    if (!title || !url) return null;
    const sources = Array.isArray(r.sources) ? r.sources.map(s => clean(s, 100)).filter(Boolean).slice(0, 5) : [];
    const authorText = Array.isArray(r.authors) ? r.authors.map(a => clean(a, 100)).filter(Boolean).join(', ') : r.authors;
    return {
      key: doi || pmid || url,
      title, doi, pmid, url, sources, pmcid:/^PMC\d+$/.test(r.pmcid || '') ? r.pmcid : '',
      ...publication.classify(r),relatedDOIs:publication.relatedDOIs(r.relatedDOIs,doi),
      archived:r.archived===true, fork:r.fork===true,
      authors: clean(authorText, 500), journal: clean(r.journal, 180), year: clean(r.year, 8),
      kind: Object.hasOwn(kindNames, r.kind) ? r.kind : 'paper',
      description: clean(r.description || r.abstract, 420), license: clean(r.license, 90),
      inputMention: r.inputMention === true,
      evidenceExcerpt: clean(r.evidenceExcerpt,1600),
      identifier: clean(r.identifier, 120)
    };
  }
  function normalizeNote(value) {
    const record = normalize(value?.record);
    if (!record) return null;
    return {
      comparisons: cleanComparisons(value.comparisons),
      record, state: states.includes(value.state) ? value.state : states[0],
      locator: clean(value.locator, 180), claim: clean(value.claim, 700),
      assessment: clean(value.assessment, 1000), recordedAt: clean(value.recordedAt, 40)
    };
  }
  function uniqueNotes(values) {
    const notes = [];
    for (const value of values) {
      const note = normalizeNote(value);
      if (!note) continue;
      const previous = notes.find(other=>publication.same(other.record,note.record));
      if (previous) {
        const record=previous.record;
        Object.assign(record,publication.classify({...record,publicationFlags:[...record.publicationFlags,...note.record.publicationFlags]}));
      } else notes.push(note);
      if (notes.length >= limit) break;
    }
    return notes;
  }
const sampleRows = [
    {model:'PC9、H1975、A549', input:'降低 DUSP6，与对照组比较', a:'早期 pERK 升高', outcome:'后续相对活力下降。另见 Fig. 3 补图 1C 的 PARP 裂解。', author:'Unni 2018', figure:'Fig. 3D–E', url:'https://elifesciences.org/articles/33718/figures#fig3', anchor:'sc-dusp6-loss'},
    {model:'HCC95 肺鳞癌细胞', input:'同一研究的对照细胞系，降低 DUSP6', a:'原文在该组检测了 pERK', outcome:'未观察到前三种细胞的活力下降。', author:'Unni 2018', figure:'Fig. 3D–E', url:'https://elifesciences.org/articles/33718/figures#fig3'},
    {model:'H358 等肺癌细胞', input:'BCI，与溶剂对照比较', a:'敏感细胞中 pERK 升高', outcome:'相对活力下降。H358 的时间序列还观察到 PARP 裂解。BCI 也作用于 DUSP1，靶点归因有限。', author:'Unni 2018', figure:'Fig. 4A、4C；补图 1D', url:'https://elifesciences.org/articles/33718/figures#fig4', anchor:'sc-dusp6-drug'},
    {model:'H1975 亚克隆', input:'提高 DUSP6 表达。Fig. 4C 加 EGF 刺激，Fig. 5C–D 另行测凋亡。', a:'EGF 刺激后 pERK 较低', outcome:'与对照亚克隆相比，Annexin V／PI 及 PARP 裂解支持凋亡增加。', author:'Zhang 2010', figure:'Fig. 4C、5C–D', url:'https://pmc.ncbi.nlm.nih.gov/articles/PMC2847094/', anchor:'sc-dusp6-contrast'},
    {model:'HCC827 肺腺癌细胞', input:'厄洛替尼，比较不同 DUSP6 表达背景', a:'这一图板未报告配对的 pERK 读数', outcome:'该组联用条件下，流式测得的凋亡增加。', author:'Zhang 2010', figure:'Fig. 5E', url:'https://academic.oup.com/carcin/article-pdf/31/4/577/17288375/bgq020.pdf#page=7'}
  ];
  const comparisonFields = [
    ['model','细胞与比较组'],['input','外加条件或扰动'],['a','通路 A 实测结果'],
    ['b','通路 B 实测结果'],['variant','同一小肽变体的依据'],['outcome','细胞终点与方向'],['figure','图号或页码']
  ];

  let queue = [];
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(stored)) queue = uniqueNotes(stored);
  } catch {}
  let activeRequest = null;
  let feedbackTimer;
  let lastResults = [];
  let resultContext = null;
  let visibleKind = 'all';
  const filters = [...root.querySelectorAll('[data-sc-kind]')];

  function showFeedback(message) {
    const node = byId('feedback');
    node.hidden = false;
    node.textContent = message;
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => {
      node.textContent = '';
      node.hidden = true;
    }, 3000);
  }
  function saveQueue() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(queue));
      return true;
    } catch {
      showFeedback('此浏览器无法保存清单。请在关闭页面前导出。');
      return false;
    }
  }
  function activate(view, focus = false) {
    const next=tabViews.get(view);
    if (!next) return;
    const changed=activeView!==view;
    if (changed) {
      const previous=tabViews.get(activeView);
      if (previous) {
        previous.tab.setAttribute('aria-selected','false');
        previous.tab.tabIndex=-1;
        previous.panel.hidden=true;
      }
      next.tab.setAttribute('aria-selected','true');
      next.tab.tabIndex=0;
      next.panel.hidden=false;
      activeView=view;
    }
    if (view === 'queue' && queueNeedsRender) renderQueue();
    if (view === 'models') window.workbenchShowModelResources();
    if (changed) window.WBViewMotion?.enter(next.panel);
    if (focus) next.tab.focus({preventScroll:true});
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(tab.id.slice(7)));
    tab.addEventListener('keydown', event => {
      const next = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      activate(tabs[next].id.slice(7), true);
    });
  });
  const locate = () => {
    const [panel, view = 'search', topic] = location.hash.slice(1).split('/');
    if (panel !== root.id || !['search', 'queue', 'catalog', 'models'].includes(view)) return;
    activate(view);
    if (view === 'search' && provider.value !== defaultScope) {
      provider.value = defaultScope;
      clearMismatchedSearch();
    }
    if (view === 'search' && topic === 'dusp6') {
      if (searchInput.value !== 'DUSP6') {
        cancel();
        searchInput.value = 'DUSP6';
        lastResults = [];
        resultContext = null;
        renderResults();
        showStatus('已打开工作台核查记录。点击搜索可补查联网来源。');
      }
      syncSignalEvidence('DUSP6');
    }
  };
  window.addEventListener('hashchange', locate);

  function addDOILinks(host,record) {
    if (!record.relatedDOIs?.length) return;
    const links=element('p',undefined,'sc-meta');
    for (const {type,doi} of record.relatedDOIs) {
      if(links.childElementCount)links.append(' · ');
      links.append(link(publication.getDOIUrl(doi),publication.relationNames[type]+' '+doi));
    }
    host.append(links);
  }
  function recordCard(record, className) {
    const card = element('article', undefined, className || 'sc-record');
    card.dataset.kind = record.kind;
    const title = element('h3');
    title.append(link(record.url, record.title));
    const byline = [record.authors, record.journal, record.year].filter(Boolean).join(' · ');
    const ids = [record.doi && 'DOI ' + record.doi, record.pmid && 'PMID ' + record.pmid,record.pmcid,record.identifier].filter(Boolean).join(' · ');
    card.append(title);
    if (byline) card.append(element('p', byline, 'sc-meta'));
    if (ids) card.append(element('p', ids, 'sc-meta'));
    const notices = [...statusLabels(record),record.archived && '仓库已归档',record.fork && '派生仓库'].filter(Boolean);
    if (notices.length) {
      const notice=element('p',notices.join(' · '),'sc-meta');
      if(publication.held(record))notice.replaceChildren(element('strong','需复核 · '+notice.textContent));
      card.append(notice);
    }
    addDOILinks(card,record);
    if (record.evidenceExcerpt) {
      const mark = element('p',record.inputMention ? '有外加处理线索 · 见匹配原句' : '外加条件待核','sc-meta');
      mark.dataset.scPriority = record.inputMention ? 'mentioned' : 'unknown';
      card.append(mark);
      const details = element('details',undefined,'sc-match-passage');
      details.append(element('summary','查看匹配到的题名或摘要原句'),element('p',record.evidenceExcerpt));
      card.append(details);
    } else if (record.description) card.append(element('p', record.description, 'sc-record-summary'));
    if (record.license) card.append(element('p', '登记许可 ' + record.license, 'sc-meta'));
    const provenance = [kindNames[record.kind], record.sources.length && '来源 ' + record.sources.join(' · ')].filter(Boolean);
    card.append(element('p', provenance.join(' · '), 'sc-meta'));
    window.WBPublicationChecks.attach(card,record);
    return card;
  }
  function citation(record) {
    return [
      record.authors, record.year && '(' + record.year + ')',
      record.title, record.journal, ...statusLabels(record), record.doi ? 'https://doi.org/' + record.doi : record.url
    ].filter(Boolean).join(' · ');
  }
  function citationDetails(record) {
    const detail = element('details');
    const label = element('label', '引用文本');
    const text = element('textarea');
    text.readOnly = true;
    text.rows = 2;
    text.value = citation(record);
    label.append(text);
    detail.append(element('summary', '查看引用文本'), label, button('复制引用', async () => {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text.value);
          showFeedback('已复制引用文本。');
          return;
        } catch {}
      }
      text.focus();
      text.select();
      showFeedback('已选中引用文本，按 Ctrl+C 或 Command+C 复制。');
    }));
    return detail;
  }
  const inputOnly = byId('input-only');
  const refreshSources = button('联网刷新全部来源', () => runSearch(false,'',true));
  refreshSources.id = 'sc-refresh-sources';
  refreshSources.hidden = true;
  byId('retry').after(refreshSources);
  const renderedCards = new WeakMap();
  function sameRecord(a,b) {
    return publication.same(a,b);
  }
  // A late provider may add metadata. Keep the opened panels, but never transfer
  // an active publication check to a different set of bibliographic identifiers.
  function restoreDetails(prior,card,record) {
    const old = prior.card;
    const checks = old.querySelector('[data-publication-checks]');
    if (checks && ['doi','pmid','pmcid'].every(id=>prior.record[id]===record[id])) {
      card.querySelector('[data-publication-checks]')?.replaceWith(checks);
    }
    for (const panel of old.querySelectorAll(':scope > details[open]')) {
      const match = [...card.querySelectorAll(':scope > details')].find(next =>
        next.querySelector('summary')?.textContent === panel.querySelector('summary')?.textContent);
      if (match) match.open = true;
    }
  }
  function visibleSearchRecords() {
    return lastResults.filter(record=>(visibleKind === 'all' || record.kind === visibleKind) &&
      (resultContext?.mode !== 'project' || !inputOnly.checked || record.inputMention));
  }
  inputOnly.addEventListener('change',renderResults);
  // Retain links to flagged items without counting them as candidate evidence.
  const reviewBox=element('details',undefined,'sc-source-report');
  reviewBox.id='sc-publication-alerts';
  reviewBox.hidden=true;
  byId('results').before(reviewBox);
  function renderPublicationAlerts() {
    const items=resultContext?.held || [];
    reviewBox.hidden=!items.length;
    if(!items.length) { reviewBox.open=false; reviewBox.replaceChildren(); return; }
    if(reviewBox.dataset.query!==resultContext.query) reviewBox.open=false;
    reviewBox.dataset.query=resultContext.query;
    const list=element('ul');
    for(const record of items){
      const item=element('li',undefined,'sc-meta');
      const ids=[record.doi && 'DOI '+record.doi,record.pmid && 'PMID '+record.pmid,record.pmcid,...record.sources].filter(Boolean);
      item.append(element('strong',statusLabels(record).join(' · ')),' ',link(record.url,record.title),
        element('p',ids.join(' · '),'sc-meta'));
      addDOILinks(item,record);
      list.append(item);
    }
    reviewBox.replaceChildren(element('summary','出版动态与编号冲突 · '+items.length+' 条未计入候选'),
      element('p','这些记录与检索主题有交集。请按文献编号核查原文与出版方通知，未标注风险也不能证明已通过同行评议。','sc-meta'),list);
  }
  function renderResults() {
    renderPublicationAlerts();
    const kinds = new Set(lastResults.map(record => record.kind));
    if (visibleKind !== 'all' && !kinds.has(visibleKind)) visibleKind = 'all';
    byId('result-tools').hidden = !resultContext;
    for (const item of filters) {
      const kind = item.dataset.scKind;
      item.hidden = kinds.size < 2 || (kind !== 'all' && !kinds.has(kind));
      item.setAttribute('aria-pressed', String(kind === visibleKind));
    }
    const shown = visibleSearchRecords();
    const project = resultContext?.mode === 'project' && lastResults.length > 0;
    byId('input-filter').hidden = !project;
    byId('input-count').hidden = !project;
    byId('input-count').textContent = project ? '显示 ' + shown.length + ' / ' + lastResults.length + ' 条课题候选' : '';
    byId('result-export').disabled = !resultContext;
    byId('coverage-csv').hidden = !resultContext?.coverage;
    const list = byId('results');
    const focused = list.contains(document.activeElement) ? document.activeElement : null;
    const oldCards = new Set(Array.from(list.children,card=>renderedCards.get(card)).filter(Boolean));
    const cards = shown.map(record => {
      const prior = [...oldCards].find(item=>sameRecord(item.record,record));
      oldCards.delete(prior);
      const cached = resultContext?.reports?.filter(report=>report.cachedAt && record.sources.includes(report.providerName)) || [];
      const signature = JSON.stringify([record,cached.map(r=>[r.providerName,r.cachedAt])]);
      const has = queue.some(note => sameRecord(note.record,record));
      if (prior?.signature === signature) {
        prior.action.textContent = has ? '在清单中查看' : '加入核查清单';
        return prior.card;
      }
      const card = recordCard(record);
      if (cached.length) card.append(element('p', '含缓存资料 · ' + cached.map(report=>report.providerName + ' ' + retrievalTime(report.cachedAt)).join('，'), 'sc-meta'));
      const actions = element('div', undefined, 'sc-actions');
      actions.append(button(has ? '在清单中查看' : '加入核查清单', () => {
        if (queue.some(note => sameRecord(note.record,record))) {
          activate('queue', true);
          return;
        }
        if (queue.length >= limit) {
          showFeedback('清单已达 ' + limit + ' 项，请先导出并移出已处理的记录。');
          return;
        }
        queue.push(normalizeNote({record, recordedAt: new Date().toISOString()}));
        queueNeedsRender=true;
        const saved = saveQueue();
        const action = actions.querySelector('button');
        action.textContent = '在清单中查看';
        if (saved) showFeedback('已加入核查清单。');
      }));
      card.append(actions, citationDetails(record));
      if (prior) restoreDetails(prior,card,record);
      renderedCards.set(card,{record,card,signature,action:actions.firstElementChild});
      return card;
    });
    const keep = new Set(cards);
    for (const child of [...list.children]) if (!keep.has(child)) child.remove();
    cards.forEach((card,index)=>{
      if (card !== list.children[index]) list.insertBefore(card,list.children[index] || null);
    });
    if (focused?.isConnected && document.activeElement !== focused) focused.focus({preventScroll:true});
  }
  for (const filter of filters) filter.addEventListener('click', () => {
    visibleKind = filter.dataset.scKind;
    renderResults();
  });
  byId('result-export').addEventListener('click', () => {
    const records = visibleSearchRecords();
    if (!resultContext) return;
    downloadJSON(resultContext.scope === 'offline' ? '站内检索结果.json' : '联网搜索结果.json', {
      schema:'workbench-public-search/v1', exportedAt:new Date().toISOString(),
      ...resultContext, filter:visibleKind, externalInputOnly:resultContext?.mode === 'project' && inputOnly.checked, records
    });
  });
  byId('coverage-csv').addEventListener('click',exportCoverageCSV);
  function setBusy(busy) {
    byId('cancel').hidden = !busy;
    byId('submit').disabled = busy;
    byId('results').setAttribute('aria-busy', String(busy));
  }
  const retrievalTime = value => new Date(value).toLocaleString('zh-CN',{hour12:false});
  function officialReportLink(report) {
    const safe = urlOf(report.officialUrl);
    const hosts = {'PubMed':['pubmed.ncbi.nlm.nih.gov'], 'Europe PMC':['europepmc.org'],'DataCite':['commons.datacite.org','api.datacite.org'],
      'GitHub':['github.com','api.github.com'],'Crossref':['search.crossref.org','api.crossref.org'],'OpenAlex':['openalex.org','api.openalex.org'],
      'NCBI Gene':['www.ncbi.nlm.nih.gov','api.ncbi.nlm.nih.gov'],'Reactome':['reactome.org']};
    return safe && hosts[report.providerName]?.includes(new URL(safe).host) ? safe : '';
  }
  function coverageFor(reports) {
    const sources = reports.map(report => {
      const name = clean(report.providerName || report.name || report.source, 70);
      const status = report.status;
      const received = status === 'ok';
      return {
        ...report, providerName:name, count:received ? report.count : null,
        officialUrl:officialReportLink(report) || null,
        dataOrigin:report.cachedAt ? 'cache' : received ? (report.retainedFromPreviousAttempt ? 'retained' : 'live') : null
      };
    });
    const names = predicate => sources.filter(predicate).map(report => report.providerName);
    const retrieved = names(report => report.status === 'ok');
    const pending = names(report => report.status === 'pending');
    const cancelled = names(report => report.status === 'cancelled');
    const incomplete = names(report => report.status !== 'ok' && report.status !== 'pending');
    const status = pending.length ? 'pending' : cancelled.length ? 'cancelled' : !retrieved.length ? 'unavailable'
      : incomplete.length ? 'partial' : 'complete';
    return {status, retrieved, incomplete, pending, sources};
  }
  function coverageSummary(coverage) {
    const {retrieved, incomplete, pending} = coverage;
    return [
      retrieved.length && '已取得 ' + retrieved.join('、') + '。',
      incomplete.length && '检索未完成的来源有 ' + incomplete.join('、') + '。',
      pending.length && '等待 ' + pending.join('、') + ' 返回。'
    ].filter(Boolean).join('');
  }
  function matchSummary(count, mode, coverage) {
    const {retrieved} = coverage;
    const kind = mode === 'project' ? '条课题候选' : '条匹配记录';
    const hasCache = coverage.sources.some(report => report.cachedAt);
    if (count) {
      const qualifier = !retrieved.length && hasCache ? '历史缓存中有 ' : '显示 ';
      return qualifier + count + ' ' + kind + '。' + (mode === 'project' ? '请按原文核查细胞背景、读出和条件。' : '');
    }
    return retrieved.length ? '在已取得的来源中，' + (mode === 'project' ? '符合当前课题筛选条件的候选为 0 条。' : '符合当前查询的记录为 0 条。') : '';
  }
  function showStatus(message, reports = []) {
    byId('retry').hidden = true;
    refreshSources.hidden = true;
    const cached = reports.filter(report => report.cachedAt);
    const fallback = byId('cache-note');
    fallback.hidden = !cached.length;
    fallback.textContent = cached.map(report => report.providerName + ' 的上次成功查询缓存于 ' +
      retrievalTime(report.cachedAt) + '（' + report.cachedRawCount + ' 条原始记录）。').join(' ');
    byId('status').textContent = message;
    const accessible = reports.filter(report => report.status === 'ok').length;
    const detail = byId('source-report');
    detail.hidden = !reports.length;
    if (reports.length) detail.open = accessible !== reports.length;
    byId('report-title').textContent = '来源与连接状态 · 已取得 ' + accessible + ' / ' + reports.length + ' 个来源';
    byId('reports').replaceChildren(...reports.map(report => {
      const name = report.providerName;
      const text = [name];
      if (report.status === 'ok') {
        text.push(report.dataOrigin === 'retained' ? '沿用本轮重试前已取得的结果' : report.dataOrigin==='cache'?'复用来源缓存':'联网已取得');
        if (Number.isInteger(report.count)) text.push('返回 ' + report.count + ' 条原始记录');
        if (Number.isInteger(report.representedCount)) text.push('筛选后的结果中有 ' + report.representedCount + ' 条注明此来源');
        if (report.retrievedAt) text.push('取得于 ' + retrievalTime(report.retrievedAt));
      } else if (report.status === 'pending') {
        text.push('等待来源返回');
      } else {
        text.push(report.status === 'cancelled' ? '检索未完成（已取消）' : '检索未完成');
        if (report.attemptedAt) text.push('尝试于 ' + retrievalTime(report.attemptedAt));
        if (report.cachedAt) text.push('使用历史缓存（' + retrievalTime(report.cachedAt) + '）');
      }
      if (report.message) text.push(clean(report.message, 200));
      const item = element('li',text.join(' · '));
      if (report.officialUrl) item.append(' · ',link(report.officialUrl,report.officialUrl===report.requestUrl?'查看 '+name+' 官方接口 ↗':'在 ' + name + ' 官网查看 ↗'));
      return item;
    }));
  }
  function showCoverage() {
    const {reports, coverage, mode} = resultContext;
    const text = coverageSummary(coverage) + matchSummary(lastResults.length,mode,coverage);
    showStatus(text,reports);
    if (coverage.pending.length || !window.WBSearchPrivacy.isPublic) return;
    byId('retry').hidden = !coverage.incomplete.length;
    byId('retry').textContent = coverage.incomplete.length === 1
      ? '重试 ' + coverage.incomplete[0] : '重试未完成来源';
    refreshSources.hidden = !reports.some(report=>report.cachedAt);
    if (coverage.incomplete.length > 1) {
      const items = byId('reports').children;
      reports.forEach((report,index)=>{
        if (report.status === 'ok' || !report.sourceId) return;
        const retry = button('仅重试 ' + report.providerName,()=>runSearch(true,report.sourceId));
        retry.dataset.scRetrySource = report.sourceId;
        items[index].append(' ',retry);
      });
    }
  }
  function updateCoverage(query, scope, mode, excluded, rawReports, held=[]) {
    const coverage = coverageFor(rawReports);
    resultContext = {
      query,scope,mode,excluded,held,reports:coverage.sources,coverage,
      complete:coverage.status === 'complete',settled:!coverage.pending.length
    };
    renderResults();
    showCoverage();
  }
  function closePending(status, message) {
    if (!resultContext?.coverage?.pending.length) return false;
    const {query,scope,mode,excluded,reports} = resultContext;
    updateCoverage(query,scope,mode,excluded,reports.map(report =>
      report.status === 'pending' ? {...report,status,message} : report),resultContext.held);
    return true;
  }
  function exportCoverageCSV() {
    const coverage = resultContext?.coverage;
    if (!coverage) return;
    const rows = [['查询','检索范围','检索模式','整体覆盖状态','来源','联网状态','数据来源','联网返回条数（筛选前）',
      '筛选后含此来源的结果数（跨库可重叠）','尝试时间','取得时间','历史缓存时间','历史缓存条数（筛选前）','来源说明','官网查询','错误类型','HTTP 状态','建议等待秒数','自动重试次数']];
    for (const report of coverage.sources) {
      rows.push([resultContext.query,resultContext.scope,resultContext.mode,coverage.status,report.providerName,
        report.status,report.dataOrigin,report.count,report.representedCount,report.attemptedAt,report.retrievedAt,report.cachedAt,
        report.cachedRawCount,report.message,report.officialUrl,report.errorType,report.httpStatus,report.retryAfterSeconds,report.retries]);
    }
    const quote = value => {
      let text = String(value ?? '');
      if (/^\s*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g,'""') + '"';
    };
    const csv = rows.map(row => row.map(quote).join(',')).join('\r\n');
    downloadBlob('检索来源报告.csv',new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
  }
  function cancel() {
    if (activeRequest) activeRequest.abort();
    activeRequest = null;
    setBusy(false);
  }
  byId('cancel').addEventListener('click', () => {
    cancel();
    if (!closePending('cancelled','用户已取消本次请求。')) {
      if (resultContext?.coverage) showCoverage();
      else showStatus('已取消。');
    }
    searchInput.focus();
  });
  byId('demo').addEventListener('click', () => {
    cancel();
    if (!searchInput.value.trim()) {searchInput.value='DUSP6';provider.value=defaultScope;}
    const query = searchInput.value.trim();
    const local = syncSignalEvidence(query);
    const curated = Boolean(query && !signalEvidence.hidden);
    const ref=window.WBProjectSearch.reference(query);
    const special=curated ? offlineRecords : offlineRecords.filter(record=>
      ref?.kind==='pmid' ? String(record.pmid)===ref.key : ref?.kind==='doi' && String(record.doi).toLowerCase()===ref.key);
    const cache=window.WBOnlineSearch.cached(query,provider.value);
    const records = [...special,...window.WBLocalEvidence.records(local),...cache.records];
    const combined=publication.merge([...records,...(cache.held || [])].map(normalize).filter(Boolean)).map(normalize).filter(Boolean);
    const held=ref ? [] : combined.filter(publication.held);
    lastResults = combined.filter(record=>!held.includes(record));
    resultContext = query ? {query,scope:'offline',mode:'offline',reports:[],held,complete:true,settled:true} : null;
    visibleKind = 'all';
    renderResults();
    sourcePanel.open=Boolean(local);
    const coverage=cache.sources.map(source=>source.name+'（'+retrievalTime(source.at)+'）').join('、');
    showStatus((lastResults.length ? '本地可读 '+lastResults.length+' 条记录。'
      : local?.nodes.length ? '当前匹配到节点背景出处，细胞生死证据待核。' : '本地索引暂无符合条件的记录。')+
      (coverage?' 本次复用的公开来源缓存：'+coverage+'。':''));
  });
  byId('retry').addEventListener('click', () => runSearch(true));
  async function runSearch(retryFailed = false, retrySource = '', refresh = false) {
    const query = searchInput.value.trim();
    syncSignalEvidence(query);
    if (!query) {
      showStatus('请输入靶点、信号状态、DOI 或 PMID。');
      return;
    }
    if(!window.WBSearchPrivacy.isPublic){byId('demo').click();return;}
    cancel();
    const request = new AbortController();
    activeRequest = request;
    const scope = provider.value;
    if (!retryFailed && !refresh) {
      visibleKind = 'all';
      inputOnly.checked = false;
      lastResults = [];
      resultContext = null;
      renderResults();
    }
    setBusy(true);
    showStatus(retryFailed ? '正在重试未完成的来源…' : refresh ? '正在联网刷新…' : '正在检索当前条件…');
    function receive(response) {
      if (activeRequest !== request) return;
      const {reports,mode,excluded} = response;
      lastResults = response.records.map(normalize).filter(Boolean);
      updateCoverage(query,scope,mode,excluded,reports,(response.held || []).map(normalize).filter(Boolean));
    }
    try {
      const response = await window.WBOnlineSearch.search(query,{
        signal:request.signal, scope, retryFailed, retrySource, refresh, onUpdate:batch=>{if (batch.pending) receive(batch);}
      });
      receive(response);
    } catch (error) {
      if (activeRequest === request) {
        const message = clean(error?.message,240) || '暂未取得联网资料。';
        if (!closePending('error',message)) showStatus(message);
      }
    } finally {
      if (activeRequest === request) {
        activeRequest = null;
        setBusy(false);
      }
    }
  }
  function clearMismatchedSearch() {
    inputOnly.checked = false;
    if (!activeRequest && !resultContext) return;
    cancel();
    lastResults = [];
    resultContext = null;
    renderResults();
    showStatus('点击搜索查询当前条件。');
  }
  searchInput.addEventListener('input',clearMismatchedSearch);
  provider.addEventListener('change',clearMismatchedSearch);
  byId('search').addEventListener('submit', event => {
    event.preventDefault();
    runSearch();
  });

  function noteField(note, name, text, max, multiline = false) {
    const label = element('label', text);
    const field = element(multiline ? 'textarea' : 'input');
    field.maxLength = max;
    field.value = note[name];
    if (multiline) field.rows = 2;
    field.addEventListener('change', () => {
      note[name] = clean(field.value, max);
      saveQueue();
    });
    label.append(field);
    return label;
  }
  function cleanComparisons(items) {
    if (!Array.isArray(items)) return [];
    return items.slice(0,20).filter(item=>item && typeof item==='object').map(item=>
      Object.fromEntries(comparisonFields.map(([key])=>[key,clean(item[key],500)])));
  }
  function comparisonTable(rows, joint) {
    const wrap = element('div',undefined,'sc-comparison-scroll');
    wrap.tabIndex = 0;
    wrap.setAttribute('role','region');
    const title = joint ? '同一组实验中的通路与结局' : 'DUSP6 原文图板对照';
    wrap.setAttribute('aria-label',title);
    const table = element('table');
    table.append(element('caption',title));
    const head = table.createTHead().insertRow();
    const headings = ['细胞与比较组','外加条件或扰动',joint?'通路 A':'pERK 实测',...(joint?['通路 B','同一小肽变体']:[]),'细胞终点与方向','来源与图板'];
    for(const text of headings) {const th=element('th',text); th.scope='col';head.append(th);}
    const body = table.createTBody();
    for(const item of rows) {
      const tr=body.insertRow();
      if (!joint && item.anchor) tr.id=item.anchor;
      const th=element('th',item.model || '待核查'); th.scope='row';tr.append(th);
      const fields=[item.input,item.a,...(joint?[item.b,item.variant]:[]),item.outcome];
      for(const value of fields) tr.insertCell().textContent=value || (item.author && !item.manual?'该组未报告':'待核查');
      const source=tr.insertCell();
      source.append(element('span',item.author || '核查记录'),link(item.url,item.figure || '原文'));
    }
    wrap.append(table);
    return wrap;
  }
  function renderComparisons() {
    const host=document.getElementById('sc-joint-comparisons');
    if(!host) return;
    const manual = queue.flatMap(note=>(note.comparisons||[]).filter(item=>Object.values(item).some(Boolean)).map(item=>
      ({...item,author:note.record.title,url:note.record.url,manual:true})));
    host.replaceChildren(comparisonTable([...manual,...sampleRows],true));
  }
  function editComparisons(note) {
    const view=element('details',undefined,'sc-comparison-edit');
    view.append(element('summary','按实验比较组记录读出'));
    const fields=element('div');
    const add=button('添加一组比较',()=>{
      if(note.comparisons.length>=20) return;
      note.comparisons.push({});
      saveQueue();draw();
      fields.lastElementChild?.querySelector('input')?.focus();
    });
    function draw() {
      fields.replaceChildren();
      note.comparisons.forEach((row,index)=>{
        const group=element('fieldset');
        group.append(element('legend','比较组 '+(index+1)));
        for(const [key,name] of comparisonFields) {
          const label=element('label',name);
          const input=element('input');
          input.maxLength=500;input.value=row[key]||'';
          input.addEventListener('change',()=>{row[key]=clean(input.value,500);saveQueue();renderComparisons();});
          label.append(input);group.append(label);
          if (key==='model') {
            const lookup=link('https://www.cellosaurus.org/','查细胞系名称与编号 ↗');
            const refresh=()=>{lookup.href='https://www.cellosaurus.org/search?'+new URLSearchParams({query:input.value.trim()}); lookup.hidden=!input.value.trim();};
            refresh();input.addEventListener('input',refresh);label.after(lookup);
          }
        }
        group.append(button('移除此组',()=>{note.comparisons.splice(index,1);saveQueue();draw();renderComparisons();}));
        fields.append(group);
      });
      add.disabled=note.comparisons.length>=20;
    }
    draw();view.append(fields,add);
    return view;
  }
  document.getElementById('sc-dusp6-comparisons').append(comparisonTable(sampleRows,false));
  const jointProof=document.getElementById('sc-joint-proof');
  jointProof.addEventListener('toggle',()=>{if(jointProof.open)renderComparisons();});
  function renderQueue() {
    queueNeedsRender=false;
    if (document.getElementById("sc-joint-proof").open) renderComparisons();
    byId('queue-status').textContent = queue.length ? '共 ' + queue.length + ' 条记录。' : '清单为空。可从搜索结果加入。';
    byId('export').disabled = !queue.length;
    byId('queue').replaceChildren(...queue.map(note => {
      const card = recordCard(note.record);
      const form = element('div', undefined, 'sc-queue-note');
      const columns = element('div', undefined, 'sc-queue-columns');
      const label = element('label', '核查状态');
      const select = element('select');
      for (const value of states) select.add(new Option(value, value));
      select.value = note.state;
      select.addEventListener('change', () => {
        note.state = select.value;
        saveQueue();
      });
      const badge = element('p', undefined, 'sc-meta');
      const showCompleteness = () => {
        const missing = [
          !note.locator && '原文位置',
          !note.claim && '待核对的主张',
          !note.assessment && '证据说明'
        ].filter(Boolean);
        badge.textContent = missing.length ? '待补 ' + missing.join('、') : '核查字段已填写';
      };
      showCompleteness();
      form.addEventListener('change', showCompleteness);
      label.append(select);
      columns.append(label, noteField(note, 'locator', '原文位置（如 Fig. 2、页 7）', 180));
      form.append(columns,
        noteField(note, 'claim', '工作台主张或要核对的问题', 700, true),
        noteField(note, 'assessment', '原文支持的范围或缺项', 1000, true), badge);
      const actions = element('div', undefined, 'sc-actions');
      actions.append(button('移出清单', () => {
        queue = queue.filter(entry => entry !== note);
        saveQueue();
        renderQueue();
        renderResults();
        byId('tab-queue').focus();
      }));
      card.append(form, editComparisons(note), actions, citationDetails(note.record));
      return card;
    }));
  }
  function downloadJSON(filename, value) {
    const content = JSON.stringify(value, null, 2);
    downloadBlob(filename,new Blob([content], {type:'application/json;charset=utf-8'}));
  }
  function downloadBlob(filename, blob) {
    const url = URL.createObjectURL(blob);
    const entry = element('a');
    entry.href = url;
    entry.download = filename;
    entry.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  byId('export').addEventListener('click', () => {
    if (queue.length) downloadJSON('科研文献核查清单.json', {
      schema, exportedAt:new Date().toISOString(), records:queue
    });
  });
  const fileInput = byId('import-file');
  byId('import').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    try {
      if (file.size > 40000000) throw new Error('文件超过 40 MB。');
      const data = JSON.parse(await file.text());
      if (data?.schema !== schema || !Array.isArray(data.records)) throw new Error('请选择工作台导出的核查清单。');
      const before = queue.length;
      queue = uniqueNotes([...queue, ...data.records.slice(0, limit)]);
      const saved = saveQueue();
      renderQueue();
      renderResults();
      const excess = queue.length === limit ? '当前清单最多 ' + limit + ' 项。' : '';
      if (saved) showFeedback('已合并 ' + (queue.length - before) + ' 条新记录。' + excess);
    } catch (error) {
      showFeedback(clean(error.message, 200) || '无法读取清单。');
    }
  });
  const registry = JSON.parse(document.getElementById('wb-skill-catalog').textContent);
  function renderCatalog() {
    const normalizeTerms = value=>String(value).normalize('NFKC').toLowerCase();
    const words=normalizeTerms(byId('filter').value).match(/[\p{L}\p{N}]+/gu) || [];
    const entries = registry.filter(entry => {
      const text=normalizeTerms([entry.title,entry.description,entry.mode,entry.action,...entry.skills].join(' '));
      return words.every(word=>text.includes(word));
    });
    byId('filter-status').textContent = entries.length ? '显示 ' + entries.length + ' 类任务。' : '没有匹配的任务。';
    byId('catalog').replaceChildren(...entries.map(entry => {
      const card = element('article', undefined, 'sc-kit');
      const actions = element('div', undefined, 'sc-actions');
      if (entry.view) {
        actions.append(button(entry.action, () => {
          activate(entry.view);
          (entry.view === 'search' ? searchInput : byId('tab-' + entry.view)).focus();
        }));
      } else if (entry.hash) {
        const shortcut = element('a', entry.action + ' ↗');
        shortcut.href = entry.hash;
        actions.append(shortcut);
      }
      card.append(element('h4', entry.title),
        element('p', entry.description),
        element('p', entry.mode + ' · ' + entry.skills.join(' / '), 'sc-meta'), actions);
      return card;
    }));
  }
  byId('filter').addEventListener('input', renderCatalog);
  renderCatalog();
  locate();

  function prefillProjectSearch(keyword) {
    window.workbenchResetLookupOrigin?.();
    activate('search');
    provider.value = defaultScope;
    searchInput.value = keyword.slice(0,searchInput.maxLength);
    clearMismatchedSearch();
    syncSignalEvidence(searchInput.value);
  }
  window.workbenchPrefillTopicLiterature = keyword => {
    prefillProjectSearch(keyword);
    showStatus('已带入当前靶点。点击“搜索”查看课题证据。');
  };

  const searchDialog = document.getElementById('edition-search-dialog');
  byId('local').addEventListener('click', () => {
    document.getElementById('edition-search-open').click();
    const globalInput = document.getElementById('edition-query');
    globalInput.value = searchInput.value.trim();
    globalInput.dispatchEvent(new Event('input', {bubbles:true}));
    globalInput.focus();
  });
  document.getElementById('sc-from-global').addEventListener('click', event => {
    const keyword = document.getElementById('edition-query').value.trim();
    const {contextHref,contextQuery} = event.currentTarget.dataset;
    searchDialog.close();
    if (contextHref && contextHref !== '#skill-center/search' && keyword === contextQuery) {
      location.hash = contextHref;
      return;
    }
    prefillProjectSearch(keyword);
    const focusInput = () => requestAnimationFrame(() => {
      if (!root.hidden) searchInput.focus({preventScroll:true});
    });
    if (location.hash === '#skill-center') {
      focusInput();
    } else {
      window.addEventListener('hashchange', focusInput, {once:true});
      location.hash = '#skill-center';
    }
    if (keyword) runSearch();
  });
})();
