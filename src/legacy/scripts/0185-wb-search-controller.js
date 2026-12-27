
(() => {
  'use strict';

  const dialog = document.getElementById('edition-search-dialog');
  const trigger = document.getElementById('edition-search-open');
  const input = document.getElementById('edition-query');
  const results = document.getElementById('edition-results');
  const status = document.getElementById('wb-search-status');
  const empty = document.getElementById('wb-search-empty');
  const more = document.getElementById('wb-search-more');
  const reset = document.getElementById('wb-search-reset');
  const scroll = dialog.querySelector('.wb-search-scroll');
  const scopes = Array.from(dialog.querySelectorAll('[data-wb-scope]'));
  const readJSON = id => JSON.parse(document.getElementById(id)?.textContent || 'null');
  const text = values => values.filter(value => value != null).join(' ').replace(/\s+/g, ' ').trim();
  const catalog = window.WBCatalogMatch;
  const normalize = catalog.normalize;
  const pageSize = 24;
  const entries = [];
  const unique = new Set();
  const recent = [];
  const seenRecordEntries = new Map();
  const registeredNodes=new Map();
  let sequencesIndexed=false;
  let aliasesIndexed=false;
  function addNodeSearchTerms() {
    if(aliasesIndexed || !window.WBResearchTopics?.list)return;
    for(const node of window.WBResearchTopics.list()){
      const entry=registeredNodes.get(node.pathId+'/'+node.nodeId);
      if(entry)entry.detail+=' '+normalize([node.query,...node.alternatives].join(' ').replace(/\bOR\b/g,' '));
    }
    aliasesIndexed=true;
  }
  const maps = new Map();
  const evidenceRoutes = new Map();
  const entryGroups = {'核查来源':'sources','核查专题':'chapters','AI 用法':'chapters','算力环境':'chapters','章节':'chapters','生物制药':'chapters','证据资源':'chapters','研究方向':'chapters','绘图工具':'chapters',
    '信号通路':'pathways','机制节点':'pathways','通路路线':'pathways','定量证据':'sources','近期文献':'sources','离线资料':'sources'};
  const mapAreas = {atlas:'atlas-node-maps','tp53-myc':'oncology-node-maps'};
  let indexed = false;
  let baseIndexed = false;
  let scope = 'all';
  let frame = 0;
  let limit = pageSize;
  let active = -1;
  let shown = [];
  let links = [];
  let outsidePointer = false;
  let topicContext = null;

  function add(type, title, path, summary, words, references = [], includePath = true) {
    if (!title || !path) return;
    const key = type + ' ' + path + ' ' + title;
    if (unique.has(key)) return;
    unique.add(key);
    const label = normalize(title);
    const detail = normalize(text([summary, words, type, includePath ? path : '']));
    const entry={type,title,path,summary,key,label,detail,references:catalog.references(...references),group:entryGroups[type] || 'records'};
    entries.push(entry);
    return entry;
  }

  function baseIndex() {
    if (baseIndexed) return;
    baseIndexed = true;
    add('证据资源','DUSP6 信号状态与生死证据','#skill-center/search/dusp6','看 pERK、细胞活力与凋亡在不同模型中的原始证据','DUSP6 MKP3 MKP-3 ERK pERK 生死耦合');
    add('证据资源','AI 模型与使用提示词','#skill-center/models','查官方入口、公开案例、结构资料与提示词','AASA RFdiffusion RFD4 Proteina AlphaFold2 AlphaFold3 模型 低内存');
    for (const item of document.querySelectorAll('#ppi-design-logic .ppi-case')) {
      add('证据资源', item.dataset.caseTitle, '#protein-interactions/' + item.id,
          item.querySelector('h4').textContent, [item.dataset.caseTerms, item.textContent].join(' '));
    }
    for (const row of document.querySelectorAll('#ppi-entries a')) {
      const card = document.getElementById(row.hash.split('/')[1]);
      add('证据资源', row.textContent.trim(), row.hash, card.dataset.ppiSummary || 'AI 互作蛋白设计',
          [card.dataset.ppiKeywords || '', card.textContent].join(' '));
    }
    for (const page of readJSON('result-manifest').pages) {
      add('章节', page.nav_title, '#' + page.id, page.description, text([page.title, page.keywords]));
    }
    const registry = readJSON('wb-native-pathway-data');
    for (const pathway of registry?.maps || []) {
      const group = registry.atlas.includes(pathway.id) ? 'atlas' : 'tp53-myc';
      maps.set(pathway.id, {group, pathway});
      const path = '#' + group + '/' + mapAreas[group] + '/' + pathway.id;
      add('信号通路', pathway.title, path, '查看整体机制图', text([pathway.id, pathway.source]), [pathway.source]);
      for (const node of pathway.nodes) {
        const entry=add('机制节点', node.label, path + '/' + node.id, text([pathway.title, '·', node.compartment]),
            text([node.id, node.atlasLabel, ...(node.aliases || []), node.source]), [node.source]);
        if(entry)registeredNodes.set(pathway.id+'/'+node.id,entry);
      }
    }
    add('证据资源','证据关联与资料缺口','#credibility-audit/evidence-crosswalk','核对同篇文献、具体图板和缺少的比较资料','证据关联 来源核查 同图引用 缺图 PMID DOI 缺口 原文图板 原始记录');
    add('证据资源','外源干预与细胞生死证据','#atlas/exogenous-dose-evidence','实验目的 · 剂量、突变与原文图','外源条件 生存 死亡 曲线');
    add('定量证据','p53mut 突变分组与外源干预','#atlas/exogenous-dose-evidence/tpmyc-p53-response/2','Y220C、Y220S、Y220N、Y220H','突变型 p53 TP53mut rezatapopt');
    add('定量证据','ADCY7（AC7）· 外加条件与细胞生死','#target-evidence/adcy7-evidence',
        '药名与条件 · AML 相反结论 · 原文证据','ADCY7 AC7 cAMP PGE2 S1P FH D439E NLRP3 低氧 光照 腺苷酸环化酶');
    for (const record of readJSON('ep-source-data') || []) {
      const info = maps.get(record.route)?.pathway;
      const node = info?.nodes.find(item => item.id === record.node);
      record.cards.forEach((card,index) => {
        const route = '#atlas/exogenous-dose-evidence/'+record.route+'/'+(card.id || (card.recordIndex ?? index));
        add('定量证据',card.inputLabel || card.conditionShort || card.condition,route,text([node?.label || record.title,card.fig]),
          text([record.route,info?.title,card.inputDetail,card.title,card.genotype,card.model,card.pmid,card.doi,card.finding,card.effect,card.fig,card.pmid && 'PMID '+card.pmid]), [card.doi, card.pmid && 'PMID:'+card.pmid, card.url]);
      });
    }
    for (const row of document.querySelectorAll('[data-de-study], [data-de-case]')) {
      const card = row.closest('article[id]');
      const panel = card?.closest('main > section[data-panel]');
      const title = row.querySelector('h4')?.textContent.trim();
      const id = row.dataset.dePmid || row.dataset.deId;
      if (!panel || !title || !id) continue;
      const path = '#' + panel.id + '/' + card.id + '/' + id;
      const citation = row.querySelector('.de-paper');
      const metadata = citation ? Array.from(citation.childNodes, child => child.textContent).join(' ') : '';
      const source = row.querySelector('[data-de-source]')?.getAttribute('href');
      const figure = row.querySelector('[data-de-figure]')?.textContent;
      const grade = row.querySelector('.de-grade')?.textContent;
      evidenceRoutes.set(path, {row, card});
      add('近期文献', title, path, text([grade || row.dataset.dePmid && 'PMID ' + row.dataset.dePmid, figure]),
          text([metadata, row.dataset.dePmid, source, card.querySelector('h3')?.textContent]), [source,row.dataset.dePmid && 'PMID:'+row.dataset.dePmid]);
    }
  }

  let reviewIndexed=false;
  function indexReview() {
    if(reviewIndexed || !window.WBReviewLibrary) return;
    for (const e of window.WBReviewLibrary.entries) add(e.type,e.title,e.path,e.summary,e.words,e.refs,false);
    reviewIndexed=true;
  }

  function prepare() {
    indexReview();
    if (indexed) return;
    baseIndex();
    indexed = true;
    const observatory = '#skill-center/models/observatory';
    for (const model of readJSON('aasa-model-data')?.models || []) {
      const aliases = [...(model.aliases || []), ...model.name.split(/\s+\/\s+/).map(name=>name.replace(/\s+/g,''))];
      const terms = text([model.name,...aliases]);
      if ((model.links || []).some(([,url])=>url===observatory)) {
        add('证据资源',model.name+' · 激酶注释与新模型',observatory,'查询磷酸化位点预测，或查看公开模型发现的结果与来源状态。',text([terms,'激酶组 激酶注释 磷酸化位点查询 公开模型发现 新模型']));
      } else {
        const entry = add('证据资源',model.name,'#skill-center/models/catalog/' + encodeURIComponent(model.name),
          '模型目录 · 查看用途、资料来源与使用说明',terms);
        if (entry) entry.aliases = aliases.map(normalize).filter(alias=>alias && alias !== entry.label);
      }
    }
    const notes = readJSON('new-evidence-data');
    const papers = new Map((notes?.papers || []).map(paper => [paper.id, paper]));
    for (const note of notes?.curated || []) {
      if (!/^IMP-N\d+$/.test(note.id)) continue;
      const paper = papers.get(note.paperId);
      add('近期文献', note.title, '#new-evidence/note/' + note.id, text([note.category, note.fig]),
          text([note.summary, note.model, paper?.title, paper?.authors, paper?.pmcId, paper?.pmcid,
            paper?.pmid, paper?.doi, note.doi, note.pmid]), [paper?.pmid && 'PMID:'+paper.pmid,note.pmid && 'PMID:'+note.pmid,paper?.doi,note.doi,paper?.pmcId,paper?.pmcid]);
    }
    add('绘图工具','载体示意图编辑器','#vector-editor','绘制并编辑载体示意图。','载体 元件 环形 线形 SVG PNG 画布');
    for (const topic of document.querySelectorAll('#biopharm [data-bio-topic]')) {
      add('生物制药',topic.querySelector('h3').textContent,'#biopharm/'+topic.dataset.bioTopic,topic.querySelector('p').textContent,topic.dataset.terms);
    }
    for (const topic of document.querySelectorAll('#evidence-resources [data-er-topic]')) {
      add('证据资源',topic.querySelector('h3').textContent,'#evidence-resources/'+topic.dataset.erTopic,topic.querySelector('p').textContent,topic.dataset.terms);
    }
    add('研究方向','交互式科学探索','#home/science-explore','从研究问题进入模型与原文证据','沉浸式科学探索 多通路联合筛选 pERK ERK p53mut MYC ADCY7');
    add('研究方向','种子肽变体筛选原理','#home/scientific-goals','正常细胞背景、多通路联合筛选及功能复核','种子肽 小肽 变体 pERK 科学目标');
    add('逻辑关系','多通路联合筛选','#multifactor/joint-pressure','查看 pERK 与其他通路条件共同达标时的给药后模型预期','多因素 多通路 联合筛选 筛选压力 逻辑 AND 真值表');
    add('研究方向','研究方向与优先顺序','#home/direction','核对同一正常细胞背景下的存活初筛与小肽变体功能。','路线图 未来发展 科学目标 前沿 生物制药 分子生物学 药理学 单细胞 空间生物学 免疫');
    const kindLabels = {route:'通路路线', system:'死亡系统', vector:'参考载体', reference:'机制参照'};
    for (const record of readJSON('mechanism-data') || []) {
      const partLabels = (record.parts || []).map(part => text([part.label, part.role]));
      add(kindLabels[record.kind] || '机制', record.title, '#mechanisms/' + record.id,
        text([record.evidence, record.group]), text([record.id, record.description, ...partLabels]));
    }

    for (const card of document.querySelectorAll('.coupling-card')) {
      const title = card.querySelector('h3')?.textContent.trim();
      if (!title) continue;
      const id = title.match(/C\d{2}/)?.[0];
      if (!id) continue;
      add('扩展耦联', title, '#coupling/' + id,
        text([card.dataset.family, card.dataset.evidence]), card.textContent);
    }

    const doseTargets = {"gcv": "route-erk_fire", "5fc": "route-erk_fire_ycd", "dnv": "sys-E06", "abcb": "ref-abcb", "prsim": "sys-E05", "stapl": "sys-L05", "dck": "sys-T13", "dck_koduri": "sys-T14", "icasp": "sys-E04", "ifas": "sys-E03", "iripk3": "sys-T02", "ntr": "sys-T06", "pudtk": "sys-E02", "pnp": "sys-E09", "mtmpk": "sys-L04", "skper1": "sys-T08", "synpoptosis": "sys-E17", "chomp": "sys-W05", "raspase": "sys-E15", "mirna_bax": "sys-E18", "ab_depletion": "sys-E19", "opto": "sys-E10", "synnotch_car": "sys-E20", "cas12a2": "sys-L07", "unfetched_models": "sys-T03"};
    for (const [key, curves] of Object.entries(readJSON('dose-response-data') || {})) {
      const defaultTarget = doseTargets[key];
      if (!defaultTarget) continue;
      for (const [position, curve] of curves.entries()) {
        const target = curve.targetId || curve.appliesTo?.[0] || defaultTarget;
        add('定量证据', curve.title, curve.figureSection ? '#quantitative/'+curve.figureSection : '#mechanisms/' + target + '/dose-' + (curve.recordIndex ?? position),
          text([curve.endpoint, curve.panel]), text([key, curve.model, ...(curve.observations || [])]), [curve.url,curve.doi,curve.pmid && 'PMID:'+curve.pmid]);
      }
    }

    for (const file of readJSON('offline-library-data') || []) {
      add('离线资料', file.name, '#library/file-' + file.key, file.suffix || '', file.group);
    }
  }

  function addSequenceEntries() {
    if (sequencesIndexed) return;
    sequencesIndexed = true;
    // Parse the embedded sequence document as data. DOMParser never executes scripts.
    const modules = readJSON('module-data') || {};
    if (modules.sequence) {
      const sequenceDocument = new DOMParser().parseFromString(modules.sequence, 'text/html');
      const payload = sequenceDocument.getElementById('data');
      const index = payload ? JSON.parse(payload.textContent) : null;
      if (index) {
        const auditRecords = new Set(index.auditRecords || []);
        const routes = (index.pathways || []).flatMap(pathway => pathway.routes || []);
        for (const record of Object.values(index.records || {})) {
          let path;
          if (auditRecords.has(record.id)) {
            path = '#sequence/audit/lookup/' + record.id;
          } else {
            const primaryRoute = routes.find(route => (route.records || []).includes(record.id));
            const alternativeRoute = routes.find(route => (route.alternativeRecords || []).includes(record.id));
            const route = primaryRoute || alternativeRoute;
            if (!route) continue;
            path = '#sequence/' + route.id + '/' + (primaryRoute ? 'primary/' : 'alternative/') + record.id;
          }
          const state = index.labels?.[record.status] || record.status || '';
          add('序列元件', record.name, path, state, text([record.id, record.note]));
        }
      }
    }
  }

  function searchRecordId(raw) {
    if (scope !== 'all' && scope !== 'sources') return [];
    const id = raw.normalize('NFKC').trim().toLowerCase();
    if (!/^(?:response|external):[\w-]+:\d+$/.test(id)) return [];
    const record = window.WBEvidenceCrosswalk?.get().getRecord(id);
    if (!record || !window.WBEvidenceCrosswalkUI) return [];
    const key = 'record:' + record.id;
    const entry = {key, type:'核查记录', title:record.title || id,
      path:window.WBEvidenceCrosswalkUI.href('record',record.id), summary:text([record.id,record.panel])};
    seenRecordEntries.set(key,entry);
    return [{entry, score:100, reason:'记录编号精确匹配'}];
  }

  function studyMatches(reference) {
    if (!reference || (scope !== 'all' && scope !== 'sources') || !window.WBEvidenceCrosswalkUI) return [];
    const works = window.WBEvidenceCrosswalk?.get().works || [];
    return works.filter(work => work[reference.kind] === reference.id).map(work => {
      const key = 'study:' + work.id;
      const entry = {key,type:'文献关联',title:work.title || work.id,
        path:window.WBEvidenceCrosswalkUI.href('study',work.id),
        summary:work.records.length + ' 条记录 · ' + work.panels.length + ' 个已定位图板'};
      seenRecordEntries.set(key,entry);
      return {entry,score:110,reason:reference.kind.toUpperCase() + ' 精确匹配'};
    });
  }

  function search(query, reference, numericPMID) {
    if (!reference && (scope === 'records' || (scope === 'all' && query.words.length))) addSequenceEntries();
    if (query.words.length && !reference && (scope === 'pathways' || scope === 'all')) addNodeSearchTerms();
    // A bare integer can also be a catalogue number. Keep normal matches as well.
    const hits = studyMatches(reference || (numericPMID ? {kind:'pmid',id:numericPMID} : null));
    for (const entry of entries) {
      if (scope !== 'all' && scope !== entry.group) continue;
      let score = 0, reason = '';
      if (reference) {
        if (!entry.references.has(reference.kind + ':' + reference.id)) continue;
        reason = reference.kind.toUpperCase() + ' 精确匹配';
        score = entry.group === 'sources' ? 100 : 65;
      } else if (query.words.length) {
        const alias = entry.aliases?.includes(query.phrase);
        const full = entry.label === query.phrase || alias;
        const titleOnly = query.matches(entry.label);
        if (!titleOnly && !query.terms.every(match => match(entry.label) || match(entry.detail))) continue;
        score = full ? 100 : titleOnly ? 65 : 20;
        score += query.terms.filter(match => match(entry.label)).length * 2;
        reason = alias ? '模型别名匹配' : full ? '标题完全匹配' : titleOnly ? '标题匹配' : '索引字段匹配';
        if (topicContext?.paths.has(entry.path)) score += 3;
      } else if (scope === 'all' && entry.type !== '章节') continue;
      hits.push({entry,score,reason});
    }
    return hits.sort((a,b) => b.score - a.score);
  }

  function titleContent(target, title, raw) {
    const terms = raw.trim().toLowerCase().split(/\s+/).filter(term => term.length > 1).slice(0,8);
    if (!terms.length) {
      target.textContent = title;
      return;
    }
    const lower = title.toLowerCase();
    let start = 0;
    while (start < title.length) {
      let next = lower.length;
      let size = 0;
      for (const term of terms) {
        const at = lower.indexOf(term, start);
        if (at >= 0 && (at < next || (at === next && term.length > size))) {
          next = at;
          size = term.length;
        }
      }
      target.append(document.createTextNode(title.slice(start, next)));
      if (size) {
        const hit = document.createElement('mark');
        hit.textContent = title.slice(next, next + size);
        target.append(hit);
      }
      start = next + size;
    }
  }

  function remember(entry) {
    const prior = recent.indexOf(entry.key);
    if (prior >= 0) recent.splice(prior, 1);
    recent.unshift(entry.key);
    recent.splice(5);
  }

  function destinationFocus(path) {
    if (dialog.open || location.hash !== path || path.startsWith('#skill-center/models/review/')) return;
    const parts = path.slice(1).split('/');
    const panel = document.getElementById(parts[0]);
    const target = (Object.hasOwn(mapAreas, parts[0]) && parts[1] === mapAreas[parts[0]])
      ? document.getElementById(parts[1])?.querySelector('h2,h3')
      : panel?.querySelector('h1,h2');
    if (!target?.getClientRects().length) return;
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
    target.focus({preventScroll:true});
  }

  function resultItem(entry, index, raw, recentKeys, reason) {
    const row = document.createElement('li');
    row.role = 'presentation';
    const link = document.createElement('a');
    link.id = 'wb-search-result-' + index;
    link.href = entry.path;
    link.tabIndex = -1;
    link.role = 'option';
    link.setAttribute('aria-selected', 'false');
    link.className = 'research-search-hit';
    const title = document.createElement('strong');
    titleContent(title, entry.title, raw);
    const type = document.createElement('span');
    type.className = 'research-search-type';
    type.textContent = [recentKeys.has(entry.key) ? '最近打开' : '', entry.type, reason].filter(Boolean).join(' · ');
    link.append(title, type);
    if (entry.summary) {
      const meta = document.createElement('span');
      meta.className = 'research-search-meta';
      meta.textContent = entry.summary;
      link.append(meta);
    }
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      remember(entry);
      dialog.close();
      input.value = '';
      scope = 'all';
      for (const button of scopes) button.setAttribute('aria-pressed', String(button.dataset.wbScope === scope));
      if (location.hash === entry.path) applySearchRoute();
      requestAnimationFrame(() => destinationFocus(entry.path));
    });
    row.append(link);
    links.push(link);
    return row;
  }

  function select(index, ensureVisible) {
    links[active]?.setAttribute('aria-selected', 'false');
    active = index;
    const link = links[active];
    if (!link) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    link.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', link.id);
    if (ensureVisible) link.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'});
  }

  function render() {
    frame = 0;
    baseIndex();
    const raw = input.value;
    const value = raw.normalize('NFKC').trim();
    const numericPMID = /^[1-9]\d{5,8}$/.test(value) ? value : '';
    let reference = catalog.reference(value);
    if (!reference && /[\u3400-\u9fff]/.test(value)) {
      const parsed = window.WBProjectSearch?.reference(value);
      if (parsed && ['pmid','pmcid','doi'].includes(parsed.kind)) reference = {kind:parsed.kind,id:parsed.key};
    }
    const query = catalog.compile(raw);
    const normalized = query.phrase;
    const recordQuery = /^(?:response|external)\s*:/i.test(raw.normalize('NFKC').trim());
    if (!recordQuery && (normalized || scope !== 'all')) prepare();
    const recentKeys = !raw.trim() && scope === 'all' ? new Set(recent) : new Set();
    const last = Array.from(recentKeys, key => seenRecordEntries.get(key) || entries.find(entry => entry.key === key)).filter(Boolean);
    const candidates = recordQuery ? searchRecordId(raw) : raw.trim() && !normalized ? [] : search(query, reference, numericPMID);
    const matched = candidates.filter(({entry}) => !recentKeys.has(entry.key));
    shown = last.map(entry => ({entry,reason:''})).concat(matched);
    select(-1);
    links = [];
    results.replaceChildren();
    scroll.scrollTop = 0;
    drawBatch(raw, recentKeys);
    empty.hidden = shown.length > 0;
    if (empty.hidden === false) empty.textContent = reference
      ? '当前范围没有登记完整匹配的 ' + reference.kind.toUpperCase() + '。可切换到「全部」，或在科研检索中核对原始数据库。'
      : '当前范围没有匹配结果。试试通路简称、完整编号，或切换到「全部」。';
    input.setAttribute('aria-expanded', String(shown.length > 0));
  }

  // Pagination only materializes the next rows from the current ranked snapshot.
  function drawBatch(raw, recentKeys) {
    const start = links.length;
    const fragment = document.createDocumentFragment();
    shown.slice(start, limit).forEach(({entry,reason},index) => fragment.append(resultItem(entry, start+index, raw, recentKeys, reason)));
    results.append(fragment);
    more.hidden = shown.length <= limit;
    reset.hidden = !raw;
    status.textContent = !raw.trim() && scope === 'all'
      ? recentKeys.size ? '最近打开与栏目' : '常用栏目'
      : `${shown.length} 条结果${shown.length > limit ? ' · 显示前 ' + limit + ' 条' : ''}`;
    if (topicContext && raw.trim()) status.textContent = topicContext.title + ' · ' + status.textContent;
    if (start) {
      input.focus({preventScroll:true});
      select(start, true);
    }
  }

  function schedule() {
    limit = pageSize;
    if (!frame) frame = requestAnimationFrame(() => render());
  }

  function open() {
    if (!dialog.open) {
      document.dispatchEvent(new Event('wb-search-will-open'));
      limit = pageSize;
      dialog.showModal();
      render();
      requestAnimationFrame(() => {
        if (dialog.open && (document.activeElement === document.body || document.activeElement === dialog)) {
          input.focus({preventScroll:true});
        }
      });
    }
    input.focus({preventScroll:true});
    input.select();
  }

  window.workbenchOpenContextSearch = ({title,query,paths,online,group}) => {
    topicContext = {title, paths:new Set(paths)};
    scope = group;
    for (const button of scopes) button.setAttribute('aria-pressed', String(button.dataset.wbScope === scope));
    input.value = query;
    const handoff = document.getElementById('sc-from-global');
    handoff.dataset.contextHref = online;
    handoff.dataset.contextQuery = query;
    if (dialog.open) {
      if (frame) cancelAnimationFrame(frame);
      limit = pageSize;
      render();
    }
    open();
  };

  function applySearchRoute() {
    const evidence = evidenceRoutes.get(location.hash);
    if (evidence) {
      const hash = location.hash;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (location.hash !== hash) return;
        const {row, card} = evidence;
        if (row.hidden) {
          for (const filter of card.querySelectorAll('[data-de-publication], [data-de-endpoint]')) {
            filter.value = '';
            filter.dispatchEvent(new Event('change', {bubbles:true}));
          }
        }
        const details = row.querySelector('details');
        if (details) details.open = true;
        const heading = row.querySelector('h4');
        if (heading) {
          heading.tabIndex = -1;
          heading.focus({preventScroll:true});
        }
        row.scrollIntoView({block:'center', behavior:'instant'});
      }));
      return;
    }
    const parts = location.hash.slice(1).split('/');
    const map = maps.get(parts[2]);
    if (!map || parts[0] !== map.group || parts[1] !== mapAreas[parts[0]]) return;
    if (parts[3] && !map.pathway.nodes.some(node => node.id === parts[3])) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (location.hash !== '#' + parts.join('/')) return;
      const host = document.getElementById(parts[1]);
      const route = host?.querySelector('[data-nm-path]');
      const node = host?.querySelector('[data-nm-node]');
      if (!route || !node) return;
      if (route.value !== parts[2]) {
        route.value = parts[2];
        route.dispatchEvent(new Event('change', {bubbles:true}));
      }
      if (parts[3] && node.value !== parts[3]) {
        node.value = parts[3];
        node.dispatchEvent(new Event('change', {bubbles:true}));
      }
      if (!parts[3]) host.querySelector('[data-cm-mode="whole"]')?.click();
      host.scrollIntoView({block:'start', behavior:'instant'});
    }));
  }

  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', dialog.id);
  trigger.setAttribute('aria-keyshortcuts', 'Control+K Meta+K');
  trigger.addEventListener('click', open);
  document.getElementById('wb-search-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('pointerdown', event => { outsidePointer = event.target === dialog; });
  dialog.addEventListener('click', event => {
    if (outsidePointer && event.target === dialog) dialog.close();
    outsidePointer = false;
  });
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    event.stopPropagation();
    dialog.close();
  });
  function resetClosedSearch() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    select(-1);
    input.setAttribute('aria-expanded','false');
    if (topicContext) {
      topicContext = null;
      scope = 'all';
      const handoff = document.getElementById('sc-from-global');
      delete handoff.dataset.contextHref;
      delete handoff.dataset.contextQuery;
      for (const button of scopes) button.setAttribute('aria-pressed', String(button.dataset.wbScope === scope));
    }
  }
  // Native close events are queued. A second open can arrive before the old event.
  dialog.addEventListener('beforetoggle', event => {
    if (event.newState === 'closed') resetClosedSearch();
  });
  dialog.addEventListener('close', () => {
    if (!dialog.open) resetClosedSearch();
  });
  input.addEventListener('input', event => { if (!event.isComposing) schedule(); });
  input.addEventListener('compositionend', schedule);
  input.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229 || !['ArrowDown','ArrowUp','Enter'].includes(event.key)) return;
    if (frame) {
      cancelAnimationFrame(frame);
      render();
    }
    if (!links.length) return;
    event.preventDefault();
    if (event.key === 'Enter') {
      (links[active] || links[0]).click();
      return;
    }
    if (event.key === 'ArrowDown' && active === links.length - 1 && links.length < shown.length) {
      more.click();
      return;
    }
    const index = active < 0 ? (event.key === 'ArrowDown' ? 0 : links.length-1)
      : (active + (event.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
    select(index, true);
  });
  reset.addEventListener('click', () => {
    input.value = '';
    input.focus({preventScroll:true});
    schedule();
  });
  more.addEventListener('click', () => {
    if (frame) {
      cancelAnimationFrame(frame);
      render();
    }
    if (shown.length <= limit) return;
    limit += pageSize;
    drawBatch(input.value, !input.value.trim() && scope === 'all' ? new Set(recent) : new Set());
  });
  for (const button of scopes) button.addEventListener('click', () => {
    if (scope === button.dataset.wbScope) return;
    scope = button.dataset.wbScope;
    for (const item of scopes) item.setAttribute('aria-pressed', String(item === button));
    schedule();
  });
  // Browser shortcuts don't bubble out of same-origin embedded workspaces.
  // Remember only the focus node, never any value or selection text.
  const frameDocuments=new WeakSet();
  let restoreFrame=null;
  function openByKey(event) {
    if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey ||
        event.shiftKey || event.isComposing || event.keyCode===229 || event.key?.toLowerCase()!=='k') return;
    if (document.querySelector('dialog[open]:not(#edition-search-dialog)') ||
        document.documentElement.matches('[data-ui-loading],[data-ui-locked]')) return;
    const doc=event.currentTarget;
    if (doc!==document) {
      const host=doc.defaultView?.frameElement;
      if (document.activeElement!==host || !host?.matches('iframe[data-module][srcdoc]') ||
          doc.querySelector('dialog[open]') || !host.getClientRects().length) return;
      restoreFrame={host, target:doc.activeElement, hash:location.hash};
    }
    event.preventDefault();
    open();
  }
  function bindFrame(host) {
    if(!host.matches('iframe[data-module][srcdoc]')) return;
    const doc=host.contentDocument;
    if (!doc || frameDocuments.has(doc)) return;
    frameDocuments.add(doc);
    doc.addEventListener('keydown',openByKey);
  }
  document.addEventListener('keydown',openByKey);
  for (const host of document.querySelectorAll('iframe[data-module]')) {
    host.addEventListener('load',()=>bindFrame(host));
    bindFrame(host);
  }
  dialog.addEventListener('click',event=>{
    if (event.target.closest('a[href],#sc-from-global')) restoreFrame=null;
  },true);
  dialog.addEventListener('close',()=>{
    if(dialog.open || !restoreFrame) return;
    const {host,target,hash}=restoreFrame;
    restoreFrame=null;
    if (location.hash!==hash || !host.isConnected || !host.getClientRects().length ||
        !target?.isConnected || host.contentDocument!==target.ownerDocument ||
        ![document.body,host,dialog].includes(document.activeElement)) return;
    target.focus({preventScroll:true});
  });
  addEventListener('hashchange', () => {
    if (location.hash.split('/').length < 3) return;
    baseIndex();
    applySearchRoute();
  });
  if (location.hash.split('/').length >= 3) {
    baseIndex();
    applySearchRoute();
  }
})();

