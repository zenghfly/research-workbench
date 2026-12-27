
(() => {
  const root = document.documentElement;
  const cards = document.querySelectorAll('#research-map .home-flow-steps > li');
  const surfaces = document.querySelectorAll('#compact-toolbar, #workbench-sidebar, #edition-search-dialog, #research-map .home-flow-steps > li');
  const transparency = matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active), (prefers-contrast: more)');
  const pointing = matchMedia('(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)');
  let frame = 0;
  let current;
  let x, y;

  function clear() {
    cancelAnimationFrame(frame);
    frame = 0;
    current?.removeAttribute('data-sg-lit');
    current = null;
  }
  function paintRim() {
    frame = 0;
    if (!current || !current.isConnected) return;
    const bounds = current.getBoundingClientRect();
    current.style.setProperty('--sg-x', (x - bounds.left) + 'px');
    current.style.setProperty('--sg-y', (y - bounds.top) + 'px');
    current.setAttribute('data-sg-lit', '');
  }
  for (const card of cards) card.setAttribute('data-liquid-glass','frost');
  for (const intro of document.querySelectorAll('main > section[data-panel]:not(#home) > .result-page-head')) {
    intro.setAttribute('data-liquid-glass','frost');
  }
  for (const card of surfaces) {
    card.addEventListener('pointermove', event => {
      if (event.pointerType !== 'mouse' || !pointing.matches || transparency.matches ||
          root.hasAttribute('data-wb-less-motion') || root.hasAttribute('data-wb-less-transparency')) {
        if (current) clear();
        return;
      }
      if (current !== card) {clear(); current = card;}
      x = event.clientX;
      y = event.clientY;
      if (!frame) frame = requestAnimationFrame(paintRim);
    }, {passive:true});
    card.addEventListener('pointerleave', clear);
    if (card.localName==='dialog') card.addEventListener('close', clear);
    card.addEventListener('pointercancel', clear);
  }
  pointing.addEventListener('change', clear);
  transparency.addEventListener('change', clear);
  new MutationObserver(clear).observe(root,{attributes:true,attributeFilter:['data-wb-less-motion','data-wb-less-transparency']});
  window.addEventListener('blur', clear);
  window.addEventListener('scroll', clear, {passive:true});
})();

