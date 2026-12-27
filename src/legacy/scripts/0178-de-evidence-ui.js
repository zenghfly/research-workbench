
(() => {
  const section = document.querySelector('#exogenous-death-evidence');
  const publication = section.querySelector('[data-de-publication]');
  const endpoint = section.querySelector('[data-de-endpoint]');
  const count = section.querySelector('[data-de-count]');
  const rows = [...section.querySelectorAll('[data-de-case]')];
  function filter() {
    let visible = 0;
    for (const row of rows) {
      const matchesPublication = !publication.value || row.dataset.deStatus === publication.value;
      const matchesEndpoint = !endpoint.value || row.dataset.deLayer === endpoint.value;
      row.hidden = !(matchesPublication && matchesEndpoint);
      if (!row.hidden) visible++;
    }
    count.textContent = visible ? '显示 ' + visible + ' / ' + rows.length + ' 条' : '没有匹配的研究';
  }
  publication.addEventListener('change', filter);
  endpoint.addEventListener('change', filter);
  section.querySelector('.de-controls').hidden = false;
  filter();

  const routes = new Map([
    ['#atlas/nlrp3-research-update', 'nlrp3-research-update'],
    ['#tp53-myc/onco-research-update', 'onco-research-update'],
    ['#credibility-audit/exogenous-death-evidence','exogenous-death-evidence'],
  ]);
  function reveal() {
    const id = routes.get(location.hash);
    if (!id) return;
    window.WBViewMotion.queue(document.getElementById(id));
  }
  window.addEventListener('hashchange', reveal);
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (link && link.hash === location.hash) reveal();
  });
  reveal();
})();

