
(() => {
  const shortcut = document.getElementById('gp-home-search');
  const trigger = document.getElementById('edition-search-open');
  if (shortcut && trigger) shortcut.addEventListener('click', () => trigger.click());
})();
