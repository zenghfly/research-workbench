
(() => {
  function locateTopic() {
    const [page, key] = location.hash.slice(1).split('/');
    if (page !== 'biopharm' || !key) return;
    const target = document.getElementById('bp-' + key);
    if (target?.dataset.bioTopic === key) window.WBViewMotion.queue(target);
  }
  addEventListener('hashchange', locateTopic);
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', locateTopic, {once:true});
  else locateTopic();
})();
