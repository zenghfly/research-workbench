/* Contextual links use relationships already stored in the workbench data. */
(() => {
  'use strict';

  const readJson = id => JSON.parse(document.getElementById(id).textContent);
  const records = readJson('mechanism-data');
  const byId = new Map(records.map(record => [record.id, record]));
  const moduleText = readJson('module-data').sequence;
  const sequenceMatch = moduleText.match(/<script[^>]+id="data"[^>]*>([\s\S]*?)<\/script>/);
  const sequences = sequenceMatch ? JSON.parse(sequenceMatch[1]) : null;
  if (!sequences) return;

  const routeEntries = sequences.pathways.flatMap(pathway =>
    pathway.routes.map(route => ({pathway, route})));
  const routeById = new Map(routeEntries.map(entry => [entry.route.id, entry]));
  const auditRecords = new Set(sequences.auditRecords);

  function sequenceHref(key, preferredRoute) {
    const route = routeById.get(preferredRoute)?.route;
    if (route?.records.includes(key)) return '#sequence/' + preferredRoute + '/primary/' + key;
    if (route?.alternativeRecords.includes(key)) return '#sequence/' + preferredRoute + '/alternative/' + key;
    if (auditRecords.has(key)) return '#sequence/audit/lookup/' + key;
    for (const {route} of routeEntries) {
      if (route.records.includes(key)) return '#sequence/' + route.id + '/primary/' + key;
      if (route.alternativeRecords.includes(key)) return '#sequence/' + route.id + '/alternative/' + key;
    }
    return null;
  }

  const moduleParts = new Map();
  const candidateUsers = new Map();
  for (const record of records) {
    for (const alternative of record.alternatives || []) {
      const target = alternative.precedent;
      if (!moduleParts.has(target)) moduleParts.set(target, new Set());
      for (const component of alternative.components || []) moduleParts.get(target).add(component[2]);
      if (!candidateUsers.has(target)) candidateUsers.set(target, []);
      candidateUsers.get(target).push({
        record,
        status: alternative.status,
        paired: Boolean(alternative.pairedRoute)
      });
    }
  }

  const doseModules = {"sys-T01": "icasp", "sys-T02": "iripk3", "sys-T03": "unfetched_models", "sys-T04": "gcv", "sys-T05": "5fc", "sys-T06": "ntr", "sys-T07": "icasp", "sys-T08": "skper1", "sys-T09": "skper1", "sys-T10": "dnv", "sys-T11": "unfetched_models", "sys-T12": "gcv", "sys-T13": "dck", "sys-T14": "dck_koduri", "sys-E01": "dck", "sys-E02": "pudtk", "sys-E03": "ifas", "sys-E04": "icasp", "sys-E05": "prsim", "sys-E06": "dnv", "sys-E07": "ntr", "sys-E08": "ntr", "sys-E09": "pnp", "sys-E10": "opto", "sys-E11": "opto", "sys-E12": "opto", "sys-E13": "gcv", "sys-E14": "gcv", "sys-E15": "raspase", "sys-E16": "abcb", "sys-E17": "synpoptosis", "sys-E18": "mirna_bax", "sys-E19": "ab_depletion", "sys-E20": "synnotch_car", "sys-W03": "icasp", "sys-W05": "chomp", "sys-W06": "unfetched_models", "sys-W09": "unfetched_models", "sys-W11": "unfetched_models", "sys-L01": "ntr", "sys-L02": "5fc", "sys-L03": "icasp", "sys-L04": "mtmpk", "sys-L05": "stapl", "sys-L06": "ab_depletion", "sys-L07": "cas12a2", "ref-abcb": "abcb", "vec-246914": "dck", "vec-176289": "dck", "vec-176291": "dck", "vec-176297": "dck", "vec-260713": "dck", "vec-260714": "dck", "vec-22053": "gcv", "vec-35104": "5fc", "vec-20672": "gcv", "vec-226225": "synpoptosis", "vec-226226": "synpoptosis", "vec-226227": "synpoptosis", "vec-226228": "synpoptosis", "vec-226230": "synpoptosis", "vec-226231": "synpoptosis", "vec-226232": "synpoptosis", "vec-226233": "synpoptosis", "vec-226234": "synpoptosis", "vec-226235": "synpoptosis"};
  const doseData = readJson('dose-response-data');
  const kindLabels = {route: '路线', system: '系统', vector: '载体', reference: '参考'};

  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };

  function anchor(text, href) {
    const element = make('a', 'research-link', text);
    element.href = href;
    if (/^https?:/.test(href)) {
      element.target = '_blank';
      element.rel = 'noopener';
    }
    return element;
  }

  function group(title, links, limit = 5) {
    if (!links.length) return null;
    const section = make('section', 'research-link-group');
    section.append(make('h4', '', title));
    const items = [...new Map(links.map(item => [item.href, item])).values()];
    const list = make('ul', 'research-link-list');
    for (const item of items.slice(0, limit)) {
      const row = make('li');
      row.append(anchor(item.label, item.href));
      if (item.note) row.append(make('small', 'research-link-note', item.note));
      list.append(row);
    }
    section.append(list);
    if (items.length > limit) {
      const more = make('details', 'research-more');
      more.append(make('summary', '', '展开另外 ' + (items.length - limit) + ' 项'));
      const rest = make('ul', 'research-link-list');
      for (const item of items.slice(limit)) {
        const row = make('li');
        row.append(anchor(item.label, item.href));
        if (item.note) row.append(make('small', 'research-link-note', item.note));
        rest.append(row);
      }
      more.append(rest);
      section.append(more);
    }
    return section;
  }

  const couplingCards = [...document.querySelectorAll('.coupling-card')];
  couplingCards.forEach((card, index) => {
    card.id = 'coupling-C' + String(index + 1).padStart(2, '0');
  });

  function couplingLinks(recordId) {
    return couplingCards.filter(card =>
      [...card.querySelectorAll('a')].some(link => link.hash === '#mechanisms/' + recordId)
    ).map(card => ({
      href: '#coupling/' + card.id.slice('coupling-'.length),
      label: card.querySelector('h3').textContent.trim(),
      note: '扩展机制对照'
    }));
  }

  function relatedInformation(record) {
    const panel = make('details', 'md-panel research-connections');
    panel.setAttribute('aria-label', '当前条目的关联信息');
    panel.append(make('summary', '', '关联信息 · 路线、序列、读数与来源'));
    const columns = make('div', 'research-connections-grid');

    const direct = (record.related || []).filter(item => byId.has(item.id)).map(item => ({
      href: '#mechanisms/' + item.id,
      label: item.label,
      note: kindLabels[byId.get(item.id).kind]
    }));
    for (const incoming of records) {
      if ((incoming.related || []).some(item => item.id === record.id)) {
        direct.push({
          href: '#mechanisms/' + incoming.id,
          label: incoming.title,
          note: '引用本条目的' + kindLabels[incoming.kind]
        });
      }
    }
    const pathway = routeById.get(record.routeId)?.pathway;
    if (pathway) {
      for (const route of pathway.routes) {
        if (route.id !== record.routeId) direct.push({
          href: '#mechanisms/route-' + route.id,
          label: route.name,
          note: '同通路 · ' + route.evidence
        });
      }
    }
    const first = group('路线、系统与载体', direct);
    if (first) columns.append(first);

    const keys = new Set(record.parts.map(part => part.sequenceId).filter(Boolean));
    for (const key of moduleParts.get(record.id) || []) keys.add(key);
    const route = routeById.get(record.routeId)?.route;
    for (const key of route?.records || []) keys.add(key);
    const sequenceLinks = [...keys].filter(key => sequences.records[key]).map(key => ({
      href: sequenceHref(key, record.routeId),
      label: sequences.records[key].name,
      note: sequences.labels[sequences.records[key].status] || sequences.records[key].status
    })).filter(item => item.href);
    const second = group('元件与序列', sequenceLinks);
    if (second) columns.append(second);

    const evidence = [];
    if (record.auditId) evidence.push({
      href: '#audit/audit-' + record.auditId,
      label: '关联核查记录',
      note: record.evidence
    });
    const doseKey = doseModules[record.id] || record.effectorDrug;
    if (doseData[doseKey]) {
      evidence.push({
        href: '#mechanisms/' + record.id + '/dose',
        label: '本条目的浓度与响应',
        note: doseData[doseKey].length + ' 组图表或原文记录'
      });
      evidence.push({
        href: '#quantitative',
        label: '全部定量证据',
        note: '按外加输入和终点比较'
      });
    }
    evidence.push(...couplingLinks(record.id));
    for (const source of record.sources || []) evidence.push({
      href: source.url,
      label: source.label,
      note: '原始来源'
    });
    const third = group('响应、核查与文献', evidence);
    if (third) columns.append(third);

    const users = candidateUsers.get(record.id) || [];
    const candidates = users.filter(item => !item.paired).map(item => ({
      href: '#mechanisms/' + item.record.id,
      label: item.record.title,
      note: item.status
    }));
    const candidateGroup = group('候选接法中引用此模块', candidates, 3);
    if (candidateGroup) {
      candidateGroup.classList.add('research-candidate-links');
      columns.append(candidateGroup);
    }
    panel.append(columns);
    return columns.children.length ? panel : null;
  }

  const originalRender = window.renderMechanisms;
  window.renderMechanisms = function renderWithConnections(recordId) {
    const result = originalRender.apply(this, arguments);
    const root = document.getElementById('mechanism-root');
    const record = byId.get(recordId);
    if (record && !root.querySelector('.research-connections')) {
      const panel = relatedInformation(record);
      if (panel) root.querySelector('.md-heading')?.after(panel);
    }
    return result;
  };

  function revealCoupling() {
    const match = location.hash.match(/^#coupling\/(C\d{2})$/);
    if (!match) return;
    const target = document.getElementById('coupling-' + match[1]);
    if (!target) return;
    for (const id of ['coupling-family', 'coupling-evidence']) {
      const select = document.getElementById(id);
      if (select) {
        select.value = '';
        select.dispatchEvent(new Event('change'));
      }
    }
    const hash=location.hash;
    window.WBViewMotion.queue(target,hash);
    requestAnimationFrame(() => {
      if (location.hash!==hash) return;
      target.tabIndex = -1;
      target.focus({preventScroll: true});
    });
  }

  window.addEventListener('hashchange', revealCoupling);
  document.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (link?.hash === location.hash && /^#coupling\//.test(link.hash)) revealCoupling();
  });

  const initialRecord = location.hash.match(/^#mechanisms\/([^/]+)/)?.[1];
  if (initialRecord) window.renderMechanisms(initialRecord);
  revealCoupling();
})();

(() => {
  'use strict';
  const records = JSON.parse(document.getElementById('mechanism-data').textContent);
  const dose = JSON.parse(document.getElementById('dose-response-data').textContent);
  const moduleIds = {"gcv": "route-erk_fire", "5fc": "route-erk_fire_ycd", "dnv": "sys-E06", "abcb": "ref-abcb", "prsim": "sys-E05", "stapl": "sys-L05", "dck": "sys-T13", "dck_koduri": "sys-T14", "icasp": "sys-E04", "ifas": "sys-E03", "iripk3": "sys-T02", "ntr": "sys-T06", "pudtk": "sys-E02", "pnp": "sys-E09", "mtmpk": "sys-L04", "skper1": "sys-T08", "synpoptosis": "sys-E17", "chomp": "sys-W05", "raspase": "sys-E15", "mirna_bax": "sys-E18", "ab_depletion": "sys-E19", "opto": "sys-E10", "synnotch_car": "sys-E20", "cas12a2": "sys-L07", "unfetched_models": "sys-T03"};
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const grid = document.getElementById('quantitative-results');
  const query = document.getElementById('quantitative-query');
  const filter = document.getElementById('quantitative-kind');
  const entries = [];
  for (const [key, items] of Object.entries(dose)) {
    const record = records.find(item => item.id === moduleIds[key]);
    if (!record) continue;
    items.forEach((entry, index) => {
      const caseId = entry.targetId || entry.appliesTo?.[0] || record.id;
      const type = entry.imageAsset ? '文献图版' : entry.fitSummary ? '拟合参数' : entry.x ? '逐点曲线' : '原文记录';
      const source = entry.review ? entry.figureStatus : entry.supplied ? '粘贴资料 · 待核对' : entry.approx ? '原图近似读数'
        : entry.fitSummary ? '论文拟合参数' : entry.x ? '作者公开数据表' : '原文摘录';
      const card = element('article', 'card quantitative-card');
      card.append(element('p','kicker',source),element('h3','',entry.title));
      card.append(element('p','small muted',entry.model), window.workbenchEvidenceReview.measurement(entry));
      if (entry.endpoint) card.append(element('p','small','终点 · ' + entry.endpoint));
      if (entry.auditFinding) card.append(element('p','small','本轮核查 · ' + entry.auditFinding));
      if(entry.review) card.append(element('p','small','细胞 · '+entry.cellType),element('p','small muted',entry.panel+' · protocol：'+entry.protocol.status));
      const actions = element('div','research-link-list');
      const detail = element('a','research-link','查看对应读数');
      detail.href = '#mechanisms/' + caseId + '/dose-' + (entry.recordIndex ?? index);
      actions.append(detail);
      const mechanism = element('a','research-link','构建与机制');
      mechanism.href = '#mechanisms/' + caseId;
      if (entry.figureSection) {
        detail.textContent='查看本图判读';
        detail.href='#quantitative/'+entry.figureSection;
        detail.addEventListener('click',()=>syncFigureSection(entry.figureSection));
      } else actions.append(mechanism);
      const original = element('a','research-link','原文 ↗');
      original.href = entry.url;
      original.target = '_blank';
      original.rel = 'noopener';
      actions.append(original);
      card.append(actions);
      grid.append(card);
      entries.push({card,type,text:window.WBCatalogMatch.normalize([entry.title,entry.model,entry.endpoint,entry.cellType,entry.panel,entry.auditFinding,record.title,key,entry.url].join(' '))});
    });
  }
  function updateQuantitative() {
    const request = window.WBCatalogMatch.compile(query.value);
    for (const entry of entries) {
      entry.card.hidden = (filter.value && entry.type !== filter.value) ||
        !request.matches(entry.text);
    }
    document.getElementById('quantitative-count').textContent =
      entries.filter(entry=>!entry.card.hidden).length + ' / ' + entries.length + ' 条记录';
  }
  query.addEventListener('input',updateQuantitative);
  filter.addEventListener('change',updateQuantitative);
  updateQuantitative();

  function syncFigureSection(id) {
    if (!['cde-fig3-current','cde-fig4-current'].includes(id)) return;
    const section=document.getElementById(id);
    for(let p=section;p;p=p.parentElement) if(p.tagName==='DETAILS') p.open=true;
    window.WBViewMotion.queue(section);
  }
  function syncDetail() {
    const [parent,figureSection]=location.hash.slice(1).split('/');
    if (parent==='quantitative' && figureSection) syncFigureSection(figureSection);
    const [section, id, detail] = location.hash.slice(1).split('/');
    if (section !== 'mechanisms' || !detail?.startsWith('dose')) return;
    const hash=location.hash;
    requestAnimationFrame(() => {
      if (location.hash!==hash) return;
      const panel = document.getElementById('route-dose-response');
      if (!panel) return;
      const match = /^dose-(\d+)$/.exec(detail);
      const card = match ? panel.querySelector('[data-dose-index="'+Number(match[1])+'"]') : null;
      window.WBViewMotion.locate(card || panel,hash);
      (card || panel).setAttribute('tabindex','-1');
      (card || panel).focus({preventScroll:true});
    });
  }
  addEventListener('hashchange',syncDetail);
  syncDetail();

  const reading = document.getElementById('research-reading');
  const frames = [...document.querySelectorAll('iframe[data-module]')];
  let large = false;
  try { large = localStorage.getItem('research-reading') === 'large'; } catch {}
  function applyReading() {
    document.documentElement.dataset.reading = large ? 'large' : 'standard';
    reading.setAttribute('aria-pressed',String(large));
    reading.textContent = large ? '字号 · 大' : '字号 · 标准';
    for (const frame of frames) {
      if (frame.contentDocument?.documentElement) {
        frame.contentDocument.documentElement.dataset.reading = large ? 'large' : 'standard';
        // The embedding shell measures frames from their visible main element.
        const main = frame.contentDocument.querySelector('main');
        if (main && !frame.closest('[hidden]')) {
          requestAnimationFrame(() => {
            frame.style.height = Math.ceil(main.getBoundingClientRect().bottom + 4) + 'px';
          });
        }
      }
    }
  }
  reading.addEventListener('click',() => {
    large = !large;
    try { localStorage.setItem('research-reading',large ? 'large' : 'standard'); } catch {}
    applyReading();
  });
  for (const frame of frames) frame.addEventListener('load',applyReading);
  applyReading();
})();

