(() => {
 const buttons=[...document.querySelectorAll('[data-arc-stage]')];
 const notes={
 sensing:'感应接口把细胞信号状态转换为可调控的表达、稳定性或活性。',
 execution:'外部许可与执行模块共同决定响应，具体条件见各机制条目。',
 evidence:'回到原始模型、观测终点、序列版本与公开数据，判断路线的适用范围。'
 };
 const select=key=>{
  for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.arcStage===key));
  for(const region of document.querySelectorAll('.arc-art-region'))region.dataset.active=String(region.dataset.region===key);
  document.getElementById('arc-stage-note').textContent=notes[key];
 };
 for(const b of buttons)b.addEventListener('click',()=>select(b.dataset.arcStage));
 if (buttons.length) select('sensing');
 const menu=document.getElementById('arc-menu');
 menu.addEventListener('click',()=>{
  const open=document.body.classList.toggle('arc-menu-open');
  menu.setAttribute('aria-expanded',String(open));
  menu.textContent=open?'收起':'目录';
 });
 document.querySelector('.edition-nav').addEventListener('click',e=>{
  if(e.target.closest('a')){document.body.classList.remove('arc-menu-open');menu.setAttribute('aria-expanded','false');menu.textContent='目录';}
 });
 const update=()=>{
  if(menu.closest('.edition-top')?.hidden)return;
  const max=document.documentElement.scrollHeight-innerHeight;
  document.documentElement.style.setProperty('--arc-progress',(max>0?Math.min(100,scrollY/max*100):0)+'%');
 };
 addEventListener('scroll',update,{passive:true});addEventListener('hashchange',update);update();
})();
