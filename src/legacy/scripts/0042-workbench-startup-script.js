
(() => {
 'use strict';
 const root=document.documentElement;

 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 const entering=new Map();
 let lastLanding, scheduled;
 let timings;
 function motionTimings() {
  if (!timings) {
   const style=getComputedStyle(root);
   timings={page:parseFloat(style.getPropertyValue('--wb-motion-page')) || 210,
    content:parseFloat(style.getPropertyValue('--wb-motion-content')) || 160,
    ease:style.getPropertyValue('--wb-motion-ease').trim() || 'ease-out'};
  }
  return timings;
 }
 function reduce() {return reducedMotion.matches || root.hasAttribute('data-wb-less-motion');}

 function animate(element, frames, duration) {
  entering.get(element)?.cancel();
  const animation=element.animate(frames,{duration,easing:motionTimings().ease});
  entering.set(element,animation);
  const clear=()=>{if (entering.get(element)===animation) entering.delete(element);};
  animation.addEventListener('finish',clear,{once:true});
  animation.addEventListener('cancel',clear,{once:true});
 }

 function enter(element) {
  if (!element?.isConnected || !element.animate || reduce() || root.hasAttribute('data-ui-loading') ||
      element.closest('[hidden]')) return;
  const page=element.matches('main > section[data-panel]');
  // A newly opened page already covers its tabs. Keep the toolbar and scroll containers stationary.
  if (!page && entering.has(element.closest('section[data-panel]'))) return;
  animate(element,[{opacity:page ? 0.77 : 0.84},{opacity:1}],page ? motionTimings().page : motionTimings().content);
  if (!page) return;
  const heading=element.querySelector(':scope > .result-page-head');
  if (heading) animate(heading,[{translate:'0 4px'},{translate:'0 0'}],motionTimings().page);
 }

 function clearEntry(element) {
  for (const [target,animation] of entering) {
   if (!element || target===element || element.contains(target)) animation.cancel();
  }
 }

 // Several modules may resolve the same fragment. Re-align only after an actual layout change or scroll.
 function locate(target,hash=location.hash) {
  if (!target?.isConnected || hash!==location.hash || target.closest('[hidden]') || !target.getClientRects().length) return;
  const before=target.getBoundingClientRect().top;
  if (lastLanding?.target===target && lastLanding.hash===hash &&
      Math.abs(lastLanding.y-scrollY)<1 && Math.abs(lastLanding.top-before)<1) return;
  target.scrollIntoView({block:'start',behavior:'instant'});
  lastLanding={target,hash,y:scrollY,top:target.getBoundingClientRect().top};
 }

 function queue(target,hash=location.hash) {
  if (!target || hash!==location.hash) return;
  if (scheduled?.target===target && scheduled.hash===hash) return;
  if (scheduled) cancelAnimationFrame(scheduled.frame);
  scheduled={target,hash,frame:requestAnimationFrame(()=>{
   scheduled=null;
   locate(target,hash);
  })};
 }
 function hasLanding(hash) {
  return scheduled?.hash===hash || (lastLanding?.hash===hash && !lastLanding.target.closest('[hidden]'));
 }
 function leave(panel) {
  clearEntry(panel);
  if (lastLanding && panel.contains(lastLanding.target)) lastLanding=null;
  if (scheduled && scheduled.hash!==location.hash) {
   cancelAnimationFrame(scheduled.frame);
   scheduled=null;
  }
 }
 const motion=Object.freeze({enter,locate,queue,hasLanding,leave});
 window.workbenchMotion=window.WBViewMotion=motion;
 const updatePreference=()=>{if (reduce()) clearEntry();};
 reducedMotion.addEventListener('change',updatePreference);
 new MutationObserver(updatePreference).observe(root,{attributes:true,attributeFilter:['data-wb-less-motion']});

 const css=id=>document.getElementById(id).textContent;
 const sharedFace=/font-family\s*:\s*(["']?)(?:Raleway|Lora|Atkinson Hyperlegible Mono)\1\s*(?:;|\})/i;
 const withoutSharedFaces=cssText=>cssText.replace(/@font-face\s*\{[^}]*\}/gi, rule=>sharedFace.test(rule)?'':rule);
 const frameCSS=withoutSharedFaces(JSON.parse(document.getElementById('edition-data').textContent).frameCSS);
 const baseFrameCSS='html{color-scheme:light}main{max-width:none!important;padding:clamp(12px,2vw,24px)!important}body,main{min-width:0}button,input,select{max-width:100%}.map-jumps{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.6rem}.map-jumps a,.mechanism-jump{display:inline-block;padding:.36rem .66rem;background:#fff;color:#000;border:1px solid #dce0da;border-radius:9px;font-size:.87rem;font-weight:650;text-decoration:none}.map-jumps a:hover,.mechanism-jump:hover{background:#eff3ef;text-decoration:underline}.mechanism-jump{margin:.48rem .5rem .15rem 0}#sequence-index+.mechanism-jump{margin-left:.55rem}';
 const moduleStyle='<style id="workbench-module-prepaint">'+[
   css('workbench-fonts'),css('workbench-typography'),css('workbench-shared-ui'),
   baseFrameCSS,frameCSS,css('workbench-glass-frame'),css('workbench-display-foundation'),css('workbench-motion-style'),css('workbench-liquid-material')
 ].join('\n')+'</style>';
 window.workbenchPrepareModule=source=>{
  const documentWithSharedFaces=source.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,withoutSharedFaces);
  return /<\/head\s*>/i.test(documentWithSharedFaces)
    ?documentWithSharedFaces.replace(/<\/head\s*>/i,()=>moduleStyle+'</head>')
    :moduleStyle+documentWithSharedFaces;
 };
 const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
 const fontsSettled=doc=>Promise.race([doc.fonts?doc.fonts.ready:Promise.resolve(),new Promise(resolve=>setTimeout(resolve,1500))]);
 document.addEventListener('load',event=>{
  const frame=event.target;
  if(!frame.matches?.('iframe[data-module][data-module-loading]'))return;
  const doc=frame.contentDocument;
  if(!doc)return;
  fontsSettled(doc).then(nextFrame).then(nextFrame).then(()=>{
   if(frame.contentDocument!==doc)return;
   frame.removeAttribute('data-module-loading');
   dispatchEvent(new Event('resize'));
  });
 },true);
})();
