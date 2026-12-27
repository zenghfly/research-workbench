(() => {
  function locateRoadmap() {
    if (location.hash === '#home/direction') window.WBViewMotion.queue(document.getElementById('sd-direction'));
  }
  addEventListener('hashchange', locateRoadmap);
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', locateRoadmap, {once:true});
  else locateRoadmap();
})();