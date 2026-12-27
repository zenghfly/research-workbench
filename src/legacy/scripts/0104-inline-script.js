(() => {
  'use strict';
  const navLinks = [...document.querySelectorAll('.edition-nav a')];
  const outline = document.getElementById('edition-outline');
  const crumb = document.getElementById('edition-current');
  const frames = [...document.querySelectorAll('iframe[data-module]')];
  const entries = navLinks.map(link => ({link, label:link.textContent.trim(), path:link.hash,
    index:(link.textContent+' '+link.dataset.index).toLowerCase()}));

  function refresh() {
    const active = entries.find(entry => entry.link.getAttribute('aria-current') === 'page') || entries[0];
    if (crumb.textContent!==active.label) crumb.textContent=active.label;
    if (!outline?.isConnected || document.documentElement.classList.contains('compact-ui')) return;
    const panel = document.getElementById(active.path.slice(1));
    const frame = panel.querySelector('iframe');
    if (!outline) return;
    const content = frame ? frame.contentDocument?.querySelector('main') : panel;
    const selectors = frame ? 'h1, h2' : 'h1, h2, .highlights h3, #library .card h3, #abcb .card h3, #mechanisms .md-panel h3, .workbook-inset h3';
    const headings = [...(content?.querySelectorAll(selectors) || [])]
      .filter(heading => heading.getClientRects().length && heading.textContent.trim()).slice(0, 7);
    outline.replaceChildren(...headings.map(heading => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = heading.textContent.trim().replace(/\s+/g,' ');
      button.addEventListener('click', () => {
        const top = heading.getBoundingClientRect().top + scrollY + (frame?.getBoundingClientRect().top || 0);
        window.scrollTo(0,Math.max(0,top-86));
      });
      item.append(button);
      return item;
    }));
  }

  for (const frame of frames) {
    frame.addEventListener('load', () => {
      if (!frame.hasAttribute('srcdoc')) return;
      refresh();
    });
  }
  addEventListener('hashchange', () => requestAnimationFrame(refresh));
  refresh();
})();
