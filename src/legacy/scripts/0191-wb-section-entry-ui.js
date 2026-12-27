
(() => {
  'use strict';
  const model = JSON.parse(document.getElementById('wb-section-entry-data').textContent);
  for (const [page, preferred] of Object.entries(model)) {
    const panel = document.getElementById(page);
    const header = panel?.querySelector(':scope > .result-page-head');
    if (!header) continue;
    const disclosure = header.querySelector('.compact-related');
    const related = header.querySelector('.result-related');
    const access = document.createElement('nav');
    access.className = 'wb-section-entries';
    access.setAttribute('aria-label', '本板块常用入口');
    for (const [href,label] of preferred) {
      const previous = [...(related?.querySelectorAll('a') || [])].find(link=>link.getAttribute('href')===href);
      const link = previous || document.createElement('a');
      const [destination,anchor] = href.slice(1).split('/');
      const section = document.getElementById(destination);
      const target = anchor && document.getElementById(anchor);
      if (!section || (anchor && target?.closest('section[data-panel]') !== section)) continue;
      link.href = href;
      link.textContent = label;
      link.classList.toggle('wb-on-page', destination===page && Boolean(target));
      access.append(link);
      if (target && destination===page) {
        link.addEventListener('click', event => {
          if (event.button!==0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
          for (let parent=target.parentElement;parent&&parent!==panel;parent=parent.parentElement) {
            if (parent.tagName==='DETAILS') parent.open=true;
          }
          requestAnimationFrame(()=>window.WBViewMotion.locate(target,href));
        });
      }
    }
    if (access.childElementCount) header.append(access);
    if (disclosure && related?.querySelector('a')) {
      disclosure.querySelector('summary').textContent='更多相关资料';
      header.append(disclosure);
    } else if (disclosure) disclosure.hidden=true;
  }
  const more = document.querySelector('.layout-options > summary');
  if (more) {
    const narrow = matchMedia('(max-width: 410px)');
    const reflect = () => { more.textContent=narrow.matches?'选项':'页面选项'; };
    more.setAttribute('aria-label','页面选项');
    narrow.addEventListener('change',reflect);
    reflect();
  }
})();
