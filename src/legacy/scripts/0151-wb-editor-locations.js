
(() => {
  const locations={multifactor:'wbl-editor',quantitative:'wb-curves'};
  for(const [page,id] of Object.entries(locations)){
    const panel=document.getElementById(page),editor=document.getElementById(id);
    panel.querySelector(page === 'multifactor' ? '#joint-pressure' : '.result-page-head').after(editor);
  }
  function locate(){
    const [p,id]=location.hash.slice(1).split('/');
    if(!id||locations[p]!==id)return;
    const e=document.getElementById(id);if(e.tagName==='DETAILS')e.open=true;
    window.WBViewMotion.queue(e);
  }
  addEventListener('hashchange',locate);locate();
})();