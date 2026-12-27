(() => {
  const reader = document.getElementById('ppi-figures');
  const list = reader.querySelector('.paper-tabs');
  const tabs = Array.from(list.querySelectorAll('[role=tab]'));
  const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
  function select(index) {
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    });
  }
  list.addEventListener('click', event => {
    const index = tabs.indexOf(event.target.closest('button'));
    if (index >= 0) select(index);
  });
  list.addEventListener('keydown', event => {
    const i = tabs.indexOf(event.target);
    if (i < 0) return;
    const next = {ArrowLeft:(i + tabs.length - 1) % tabs.length,
      ArrowRight:(i + 1) % tabs.length, Home:0, End:tabs.length - 1}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select(next);
    tabs[next].focus();
  });
  select(0);
  list.hidden = false;
})();
