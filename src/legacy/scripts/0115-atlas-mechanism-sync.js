(() => {
  const frame = document.querySelector('iframe[data-module="atlas"]');
  const target = document.getElementById('atlas-mechanism-root');
  let previous = '';
  window.syncAtlasMechanism = selection => {
    if (!selection || !selection.id) return;
    const key = JSON.stringify(selection);
    if (key === previous) return;
    previous = key;
    document.getElementById('atlas-mechanism-selection').textContent = selection.label + (selection.alternative ? ' · 替代执行端：' + selection.alternative : ' · 原路线');
    window.renderMechanismInto(target, selection.id);
    target.dataset.recordId = selection.id;
  };
  const sync = () => {
    const selection = frame.contentWindow?.atlasMechanismSelection;
    if (selection) window.syncAtlasMechanism(selection);
  };
  frame.addEventListener('load', sync);
  if (frame.hasAttribute('srcdoc')) sync();
})();