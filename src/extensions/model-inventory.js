// Models mentioned in the older specialist views which predate the central catalogue.
// Only exact names and their equivalent spellings belong here; versions stay distinct.
(() => {
  'use strict';
  const specialistNames = [
    'Boltz-2', 'BindCraft', 'HyInv', 'tFold-Ag', 'PPLM', 'RFdiffusion4-Proteina'
  ];
  let cachedNames;
  function names() {
    if (cachedNames) return [...cachedNames];
    const collected = new Set(specialistNames);
    const catalog = window.WBModelSearch.catalog();
    for (const item of catalog.models) {
      for (const label of [...item.name.split(/\s+\/\s+/), ...(item.aliases || [])]) {
        if (label.trim()) collected.add(label.trim());
      }
    }
    cachedNames = [...collected];
    return [...cachedNames];
  }
  window.WBModelInventory = Object.freeze({names,matchModels: window.WBModelSearch.matchModels});
  document.getElementById('pv-model-kinome')?.addEventListener('click', () => {
    const identityLink = document.getElementById('pv-uniprot');
    const target = identityLink?.getAttribute('href') || '';
    const match = /^https:\/\/(?:www\.)?uniprot\.org\/uniprot(?:kb)?\/([a-z0-9]+)(?:[/?#]|$)/i.exec(target);
    if (match) window.WBKinomeResource?.prefill(match[1].toUpperCase());
  });
})();
