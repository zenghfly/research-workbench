
(() => {
  const parse = id => JSON.parse(document.getElementById(id).textContent);
  const pathways = parse('wb-native-pathway-data');
  const cards = parse('ep-source-data');
  const routeIds = new Set([...pathways.atlas, ...pathways.oncology]);
  const total = cards.reduce((sum, route) => sum + route.cards.length, 0);
  const main = cards.reduce((sum, route) => sum + (routeIds.has(route.route) ? route.cards.length : 0), 0);
  const adc = cards.find(route => route.route === 'adcy7')?.cards.length || 0;
  // Only labels and counts live past the home view, never a second copy of the graphs.
  window.WBHomeIndex = Object.freeze({
    atlas:Object.freeze(pathways.atlas), oncology:Object.freeze(pathways.oncology),
    maps:Object.freeze(pathways.maps.map(({id,title,nodes})=>Object.freeze({id,title,count:nodes.length})))
  });
  document.querySelector('[data-home-count="pathways"]').textContent = `核心通路 ${pathways.atlas.length} 组 · TP53 与 MYC ${pathways.oncology.length} 组`;
  const coverage = [`\u901a\u8def ${main} \u5f20`, `ADCY7 ${adc} \u5f20`];
  if (total > main + adc) coverage.push(`\u5176\u4ed6\u4e13\u9898 ${total - main - adc} \u5f20`);
  document.querySelector('[data-home-count="evidence"]').textContent = `${total} \u5f20\u8bc1\u636e\u5361 \u00b7 ${coverage.join('\uff0c')}`;
})();
