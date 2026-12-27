
(() => {
  const toolbar = document.getElementById('compact-toolbar');
  if (!toolbar) return;

  let frame = 0;
  function updateMaterial() {
    frame = 0;
    toolbar.toggleAttribute('data-lg-scrolled', window.scrollY > 24);
  }

  window.addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(updateMaterial);
  }, {passive:true});
  updateMaterial();
})();
