(()=>{const root=document.getElementById('retrieval-followup');if(!root)return;
const search=root.querySelector('#gr-search'),grade=root.querySelector('#gr-grade'),local=root.querySelector('#gr-local');
const catalog=window.WBCatalogMatch;
const rows=[...root.querySelectorAll('.gr-row')].map(el=>{
  const meta=el.querySelector('.gr-meta').textContent;
  const pmid=meta.match(/PMID\s*[:：]?\s*([1-9]\d*)/i);
  const doi=meta.match(/10\.\d{4,9}\/[^\s·]+/i);
  const links=[...el.querySelectorAll('a[href]')].map(a=>a.getAttribute('href'));
  return {el,key:catalog.normalize(el.textContent),ids:catalog.references(pmid?'PMID:'+pmid[1]:'',doi?.[0],...links)};
});
function filter(){
  const input=search.value.normalize('NFKC').trim();
  const query=catalog.compile(input),ref=catalog.reference(input),rowOnly=/^[0-9]{1,3}$/.test(input);
  let count=0;
  for(const {el,key,ids} of rows){
    const match=ref?ids.has(ref.kind+':'+ref.id):rowOnly?el.dataset.row===input:query.matches(key);
    const show=(!grade.value||grade.value===el.dataset.result)&&(!local.value||local.value===el.dataset.local)&&match;
    el.hidden=!show;if(show)count++;
  }
root.querySelector('#gr-count').textContent=count?'显示 '+count+' / '+rows.length+' 条':'没有匹配项，请调整检索词或筛选条件。';}
search.addEventListener('input',filter);grade.addEventListener('change',filter);local.addEventListener('change',filter);
root.querySelector('.gr-controls').hidden=false;filter();
function locate(){if(location.hash!=='#credibility-audit/retrieval-followup')return;root.querySelector('details').open=true;window.WBViewMotion.queue(root);}window.addEventListener('hashchange',locate);document.querySelector('#credibility-audit a[href="#credibility-audit/retrieval-followup"]').addEventListener('click',locate);locate();
})();
(()=>{
const root=document.getElementById("recent-original-studies");
function locate(){
 const [page,part,topic]=location.hash.slice(1).split("/");
 if(page!=="credibility-audit"||part!==root.id)return;
 const section=topic?[...root.querySelectorAll("[data-rs-topic]")].find(el=>el.dataset.rsTopic.toLowerCase()===topic.toLowerCase()):null;
 if(section)section.open=true;
 window.WBViewMotion.queue(section||root);
}
window.addEventListener("hashchange",locate);
for(const link of document.querySelectorAll('a[href^="#credibility-audit/recent-original-studies"]'))link.addEventListener("click",locate);
locate();})();
