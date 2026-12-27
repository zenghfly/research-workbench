
(() => {
  'use strict';
  const panel = document.getElementById('protein-interactions');
  const bar = panel.querySelector('.ppi-chapterbar');
  const toc = document.getElementById('ppi-entries');
  const groups = {
    design: [['ppi-design-engine', '设计引擎'], ['ppi-brief', '研究任务单']],
    evidence: [['ppi-mechanisms', '机制示意'], ['ppi-figures', '论文原图'], ['ppi-design-logic', '设计案例']],
    models: [['ppi-models', '模型选用'], ['ppi-tencent', '双靶点肽'], ['ppi-location', '细胞区室']]
  };
  const modelTable = panel.querySelector('#ppi-models .ppi-table');
  if (modelTable) {
    const headings = Array.from(modelTable.tHead.rows[0].cells);
    for (const heading of headings) heading.scope = 'col';
    for (const row of modelTable.tBodies[0].rows) {
      row.cells[0].scope = 'row';
      for (let i = 1; i < row.cells.length; i++) {
        row.cells[i].dataset.column = headings[i].textContent.trim();
      }
    }
  }
  const entries = new Map();
  for (const [group, chapters] of Object.entries(groups)) {
    for (const [id, shortTitle] of chapters) {
      const card = document.getElementById(id);
      const title = card.querySelector('h3').textContent.trim();
      const link = document.createElement('a');
      link.href = '#' + panel.id + '/' + id;
      link.dataset.shortTitle = shortTitle;
      link.setAttribute('aria-label', shortTitle + '，' + title);
      const fullTitle = document.createElement('span');
      fullTitle.className = 'ppi-nav-full';
      fullTitle.textContent = title;
      link.append(fullTitle);
      toc.append(link);
      entries.set(id, {card, group, link});
    }
  }
  let active = '';
  function setCurrent(link, current) {
    if (current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  function sync() {
    const [page, targetId] = location.hash.slice(1).split('/');
    if (page !== panel.id && active) return;
    const target = page === panel.id && targetId ? document.getElementById(targetId) : null;
    const id = target?.closest('#protein-interactions > article.card')?.id || 'ppi-design-engine';
    if (id === active || !entries.has(id)) return;
    const {group} = entries.get(id);
    for (const [key, entry] of entries) {
      entry.card.hidden = key !== id;
      entry.link.hidden = entry.group !== group;
      setCurrent(entry.link, key === id);
    }
    for (const link of bar.querySelectorAll('[data-ppi-group]')) {
      setCurrent(link, link.dataset.ppiGroup === group);
    }
    active = id;
    window.dispatchEvent(new Event('ppi:chapterchange'));
  }
  window.addEventListener('hashchange', sync);
  window.addEventListener('popstate', sync);
  bar.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link || link.hash !== location.hash || event.button !== 0 || event.metaKey ||
        event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    entries.get(active)?.card.scrollIntoView({block:'start', behavior:'instant'});
  });
  const measure = () => {
    if (bar.offsetHeight > 0) panel.style.setProperty('--ppi-bar-height', bar.offsetHeight + 'px');
  };
  if (window.ResizeObserver) new ResizeObserver(measure).observe(bar);
  sync();
  measure();
})();

