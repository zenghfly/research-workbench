
(() => {
  const family = document.getElementById('coupling-family');
  const evidence = document.getElementById('coupling-evidence');
  const cards = [...document.querySelectorAll('.coupling-card')];
  const filter = () => {
    for (const card of cards) {
      card.hidden = (family.value !== '' && card.dataset.family !== family.value) ||
        (evidence.value !== '' && card.dataset.evidence !== evidence.value);
    }
    const shown = cards.filter(card => !card.hidden).length;
    document.getElementById('coupling-count').textContent = shown + ' / ' + cards.length + ' 项';
  };
  family.addEventListener('change', filter);
  evidence.addEventListener('change', filter);
  filter();
})();
