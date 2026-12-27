(() => {
  'use strict';
  const main = document.querySelector('.edition-shell > main');
  const toolbar = main.querySelector('.ux-toolbar');
  const sidebar = document.querySelector('.edition-side');
  const home = document.getElementById('home');

  function make(tag, label, className) {
    const element = document.createElement(tag);
    if (label) element.textContent = label;
    if (className) element.className = className;
    return element;
  }

  function disclosure(label, className = 'layout-disclosure') {
    const element = make('details', '', className);
    element.append(make('summary', label));
    return element;
  }

  const options = disclosure('页面选项', 'layout-options');
  const actions = make('div', '', 'layout-options-list');
  actions.append(document.getElementById('research-reading'), ...toolbar.querySelectorAll(':scope > button'));
  options.append(actions);
  const toc = toolbar.querySelector('select');
  if (!toc.options.length) toc.append(new Option('跳转本页内容', ''));
  const breadcrumb = main.querySelector('.edition-crumb');
  toolbar.prepend(breadcrumb);
  toolbar.append(options);
  const navigation = sidebar.querySelector('.edition-nav');
  navigation.setAttribute('aria-label', '工作台目录');
  sidebar.id ||= 'workbench-sidebar';
  document.querySelector('.ux-menu').setAttribute('aria-controls', sidebar.id);
  actions.addEventListener('click', event => {
    if (!event.target.closest('button')) return;
    options.open = false;
    options.querySelector('summary').focus({preventScroll: true});
  });
  document.addEventListener('click', event => {
    if (options.open && !options.contains(event.target)) options.open = false;
  });
  options.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
    if (event.key === 'Escape') {
      options.open = false;
      options.querySelector('summary').focus({preventScroll: true});
    }
  });

  for (const section of main.querySelectorAll(':scope > section[data-panel]')) {
    const intro = section.querySelector(':scope > .result-page-head + details.card');
    if (intro?.querySelector(':scope > summary')?.textContent.trim() === '本板块原始说明与范围') {
      section.querySelector(':scope > .result-end').before(intro);
    }
  }

  const archives = document.getElementById('home-reference');
  const olderTopics = home.querySelector('.u-home');
  if (olderTopics && archives) archives.append(olderTopics);
  const goals = document.getElementById('scientific-goals');
  home.querySelector('#research-questions-evidence')?.after(goals);

  const multi = document.getElementById('multifactor');
  multi.querySelector('#wbl-editor').after(document.getElementById('mfx-logic-overview'));

  const quantitative = document.getElementById('quantitative');
  const resultList = document.getElementById('quantitative-results');
  const quantitativeNotes = disclosure('图表判读说明与原文勘误');
  quantitativeNotes.id = 'quantitative-reading-notes';
  quantitativeNotes.append(...[
    'review-quant-guide', 'figure-location-corrections-20261112',
    'prsim-source-audit-20261112', 'ic9-opto-source-review-20261112',
    'literature-review-summary'
  ].map(id => document.getElementById(id)));
  const quantFilters = document.getElementById('quantitative-query').closest('.research-toolbar');
  quantitative.querySelector('.result-page-head').after(quantFilters, quantitativeNotes, resultList);

  const audit = document.getElementById('response-audit');
  const auditTable = document.getElementById('audit-response-table');
  const statusNotes = audit.querySelector(':scope > .card.subtle');
  const auditFilters = document.getElementById('audit-response-query').closest('.research-toolbar');
  auditFilters.classList.add('layout-audit-filters');
  audit.querySelector(':scope > .metrics').after(auditFilters, auditTable.closest('.card'));
  auditTable.closest('.card').after(statusNotes);

  for (const table of [auditTable, ...document.querySelectorAll('.credibility-table')]) {
    const wrapper = table.closest('.ux-table-wrap');
    if (!wrapper) continue;
    wrapper.classList.add('layout-table-scroll');
    wrapper.setAttribute('aria-label', '可滚动的数据表');
    wrapper.before(make('p', '表内可滚动，列标题固定。', 'layout-table-label'));
  }

  const targets = new Map([
    ['atlas', ['atlas-mechanism-title', '当前路线的载体与机制']],
    ['multifactor', ['review-logic-evidence', '逻辑与实测证据']],
    ['vector-editor', ['vc-strand-audit', '逐元件核对与出处']],
    ['quantitative', ['quantitative-reading-notes', '图表判读与勘误']],
    ['credibility-audit', ['whole-science-check', '全站核查与清单']],
    ['new-evidence', ['recent-literature', '近期文献']]
  ]);
  for (const [section, [target, label]] of targets) {
    const related = document.querySelector('#' + section + ' .result-page-head .result-related');
    if (!related || !document.getElementById(target)) continue;
    const shortcut = make('a', label + ' ↓');
    shortcut.href = '#' + section + '/' + target;
    shortcut.addEventListener('click', () => {
      if (shortcut.hash === location.hash) route();
    });
    related.append(shortcut);
  }

  function scrollToTarget(target) {
    const hash = location.hash;
    const frame = target.closest('section[data-panel]').querySelector('iframe[data-module-loading]');
    const scroll = () => requestAnimationFrame(() => {
      window.WBViewMotion.locate(target,hash);
    });
    if (frame) frame.addEventListener('load', scroll, {once: true});
    else scroll();
  }

  function route() {
    options.open = false;
    const [section, key] = location.hash.slice(1).split('/');
    const target = key && document.getElementById(key);
    if (target?.closest('section[data-panel]')?.id === section) {
      for (let ancestor = target.parentElement; ancestor; ancestor = ancestor.parentElement) {
        if (ancestor.tagName === 'DETAILS') ancestor.open = true;
      }
      if (targets.get(section)?.[0] === key || target.closest('#home-reference,#science-explore,#scientific-goals,#joint-pressure,#protein-viewer,#protein-interactions,.tc-evidence-card,#tm-variants')) {
        if (target.tagName === 'DETAILS') target.open = true;
        scrollToTarget(target);
      }
    }
    if (document.documentElement.classList.contains('compact-ui')) return;
    const selected = navigation.querySelector('[aria-current="page"]');
    if (!selected || !sidebar.clientHeight) return;
    const above = sidebar.getBoundingClientRect().top + 62;
    const below = sidebar.getBoundingClientRect().bottom;
    const row = selected.getBoundingClientRect();
    if (row.top < above) sidebar.scrollTop -= above - row.top;
    if (row.bottom > below) sidebar.scrollTop += row.bottom - below + 10;
  }

  window.addEventListener('hashchange', route);
  route();
  const initialHash = location.hash;
  if ((['#multifactor/joint-pressure','#home/science-explore'].includes(initialHash) || initialHash.startsWith('#protein-interactions/')) && document.readyState !== 'complete') {
    window.addEventListener('load', () => {
      if (location.hash === initialHash) route();
    }, {once:true});
  }
  window.__workbenchLayoutReady = true;
})();
