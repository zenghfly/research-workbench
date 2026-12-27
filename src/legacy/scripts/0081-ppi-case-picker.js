
(() => {
  const section = document.getElementById('ppi-design-logic');
  const selector = document.getElementById('ppi-design-case');
  const permalink = document.getElementById('ppi-case-permalink');
  const cases = Array.from(section.querySelectorAll('.ppi-case'));
  const route = '#protein-interactions/';
  function show(id) {
    const active = cases.find(item => item.id === id);
    if (!active) return false;
    for (const item of cases) item.hidden = item !== active;
    selector.value = id;
    permalink.href = route + id;
    return true;
  }
  function followLocation() {
    const hash = location.hash;
    if (hash === route + section.id) show(cases[0].id);
    else if (hash.startsWith(route)) show(hash.slice(route.length));
  }
  selector.addEventListener('change', () => {
    if (!show(selector.value)) return;
    const hash = route + selector.value;
    if (location.hash === hash) return;
    try {
      history.pushState(history.state, '', hash);
    } catch {
      location.hash = hash;
    }
  });
  show(cases[0].id);
  followLocation();
  window.addEventListener('hashchange', followLocation);
  window.addEventListener('popstate', followLocation);
})();

