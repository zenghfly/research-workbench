
(() => {
  const output = document.querySelector('[data-wb-current-coverage]');
  const pathways = document.getElementById('wb-native-pathway-data');
  const evidence = document.getElementById('ep-source-data');
  if (!output || !pathways || !evidence) return;
  try {
    const {atlas, oncology} = JSON.parse(pathways.textContent);
    const groups = JSON.parse(evidence.textContent);
    if (!Array.isArray(atlas) || !Array.isArray(oncology) || !Array.isArray(groups)) return;
    const cards = groups.reduce((total, group) => total + (Array.isArray(group.cards) ? group.cards.length : 0), 0);
    const adcy7 = groups.find(group => group.route === 'adcy7');
    output.textContent = `${atlas.length + oncology.length} 组逐节点机制图（核心通路 ${atlas.length} 组，TP53 与 MYC ${oncology.length} 组）。外源干预证据共 ${cards} 张卡片` +
      (Array.isArray(adcy7?.cards) ? `，其中 ADCY7 专题 ${adcy7.cards.length} 张。` : '。');
  } catch {
    // Keep the scope text and its source links available when a local registry cannot load.
  }
})();
