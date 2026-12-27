// Usage: node tests/browser_navigation_motion.cjs [path-to-html] [--baseline]
const path=require('node:path');
const {pathToFileURL}=require('node:url');

function installProbe() {
  if (window.__wbNavigationProbe) return;
  let trace;
  const getActive=()=>document.querySelector('main > section[data-panel]:not([hidden])');
  const recorder={
    start(expected) {
      if(trace?.raf) cancelAnimationFrame(trace.raf);
      trace={expected,t:performance.now(),frames:[],scrolls:[],animations:[],hashes:[]};
      function capture(ts){
        const el=getActive();
        const box=el?.getBoundingClientRect();
        const style=el?getComputedStyle(el):null;
        const inView=Boolean(box && box.height>0 && box.bottom>70 && box.top<innerHeight && style.visibility!=='hidden' && style.display!=='none');
        const hit=document.elementFromPoint(Math.min(innerWidth-4,Math.max(10,(box?.x||0)+(box?.width||innerWidth)*.45)),innerHeight*.55);
        trace.frames.push({ms:Math.max(0,Math.round(performance.now()-trace.t)),panel:el?.id||'',opacity:style?Number(style.opacity):0,inView,hit:hit?.closest('[data-panel]')?.id||'',y:Math.round(scrollY)});
        if(trace.frames.length<200 && performance.now()-trace.t<1600) trace.raf=requestAnimationFrame(capture);
      }
      trace.raf=requestAnimationFrame(capture);
    },
    end() {
      if(!trace)return null;
      cancelAnimationFrame(trace.raf);
      const {frames,scrolls,animations,hashes,t,raf,expected}=trace;
      trace=null;
      const first=frames.find(f=>f.panel===expected && f.inView && f.opacity>=.5);
      const changes=frames.filter((f,i)=>i===0 || f.y!==frames[i-1].y || f.panel!==frames[i-1].panel);
      return {expected,frames:frames.length,firstReadableMs:first?.ms??null,blankFrames:frames.filter(f=>!f.inView || f.opacity<.03).length,
        maxFrameGapMs:Math.max(0,...frames.slice(1).map((f,i)=>f.ms-frames[i].ms)),
        changes:changes.slice(0,12),scrolls:scrolls.slice(0,15),animations:animations.slice(0,15),hashes};
    }
  };
  const logScroll=(name,id,args)=>{if(trace)trace.scrolls.push({name,id,at:Math.round(performance.now()-trace.t),from:Math.round(scrollY),
    to:typeof args[0]==='object'?args[0]?.top??args[0]?.block??'default':args[1],mode:args[0]?.behavior});};
  const scrollToOriginal=window.scrollTo;
  window.scrollTo=function(...args){logScroll('scrollTo','',args);return scrollToOriginal.apply(this,args);};
  const intoViewOriginal=Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView=function(...args){logScroll('scrollIntoView',this.id||this.className||this.tagName,args);return intoViewOriginal.apply(this,args);};
  const animateOriginal=Element.prototype.animate;
  Element.prototype.animate=function(keyframes,timing,...more){
    if(trace && this.hasAttribute('data-panel'))trace.animations.push({id:this.id,keyframes,duration:timing?.duration??timing});
    return animateOriginal.call(this,keyframes,timing,...more);
  };
  window.addEventListener('hashchange',()=>{if(trace)trace.hashes.push(location.hash);});
  window.__wbNavigationProbe=recorder;
}

async function runSteps(page) {
  const results=[];
  async function click(label,selector,expected,details) {
    const link=page.locator(selector).first();
    await link.scrollIntoViewIfNeeded();
    const previous = await page.evaluate(()=>Math.round(scrollY));
    await page.evaluate(expected=>{document.addEventListener('click',()=>window.__wbNavigationProbe.start(expected),{capture:true,once:true});},expected);
    await link.click();
    await page.waitForTimeout(520);
    const sample=await page.evaluate(()=>window.__wbNavigationProbe.end());
    const observed = await page.evaluate(id=>{const el=id&&document.getElementById(id);return {hash:location.hash,y:Math.round(scrollY),anchorTop:el?Math.round(el.getBoundingClientRect().top):null};},details||'');
    results.push({label,previous,...sample,...observed});return observed;
  }
  async function direct(label,expected,action,details){
    await page.evaluate(({expected,action})=>{
      window.__wbNavigationProbe.start(expected);
      if(action==='back')history.back();
      else if(action==='rapid'){
        for(const hash of ['#library','#home','#atlas/atlas-node-maps']){
          const scope=hash.includes('/')?'#home':'.edition-nav';
          document.querySelector(scope+' a[href="'+hash+'"]').click();
        }
      }
      else location.hash=action;
    },{expected,action});
    await page.waitForTimeout(540);
    const sample=await page.evaluate(()=>window.__wbNavigationProbe.end());
    const observed=await page.evaluate(id=>{const el=id&&document.getElementById(id);return {hash:location.hash,y:Math.round(scrollY),anchorTop:el?Math.round(el.getBoundingClientRect().top):null};},details||'');
    results.push({label,...sample,...observed});
  }
  if (await page.evaluate(()=>location.hash!=='#home')) await direct('initial home','home','home');
  await click('home → core','.edition-nav a[href="#atlas"]','atlas');
  await direct('same panel subroute','atlas','atlas/atlas-node-maps','atlas-node-maps');
  await click('core → home','.edition-nav a[href="#home"]','home');
  await click('home → cross-panel anchor','#home a[href="#atlas/exogenous-dose-evidence"]','atlas','exogenous-dose-evidence');
  await direct('back from cross-panel anchor','home','back');
  await page.evaluate(()=>window.scrollTo({top:680,behavior:'instant'}));
  await click('home scrolled → core','.edition-nav a[href="#atlas"]','atlas');
  await direct('back restores reading position','home','back');
  await direct('rapid three destination changes','atlas','rapid','atlas-node-maps');
  return results;
}

async function checkWorkspaceControls(page) {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(()=>{location.hash='home';});
  await page.locator('#home').waitFor({state:'visible'});
  // Change the actual preference checkbox on the first animation frame of the new panel.
  await page.evaluate(()=>{
    const original=Element.prototype.animate;
    const mark=window.__wbPrefMotion={started:false,changed:false,finished:false};
    Element.prototype.animate=function(...args){
      const animation=original.apply(this,args);
      if(this.id==='atlas' && this.matches('[data-panel]')){
        Element.prototype.animate=original;
        mark.started=true;
        animation.addEventListener('cancel',()=>{mark.cancelled=true;});
        animation.addEventListener('finish',()=>{mark.finished=true;});
        requestAnimationFrame(()=>{
          mark.stateAtChange=animation.playState;
          const box=document.getElementById('wb-glass-motion');
          box.closest('details').open=true;
          box.click();
          mark.changed=box.checked;
        });
      }
      return animation;
    };
  });
  await page.locator('.edition-nav a[href="#atlas"]').first().click();
  await page.waitForFunction(()=>window.__wbPrefMotion?.cancelled || window.__wbPrefMotion?.finished);
  const toggle=await page.evaluate(()=>({...window.__wbPrefMotion,system:matchMedia('(prefers-reduced-motion: reduce)').matches,
    app:document.documentElement.hasAttribute('data-wb-less-motion')}));
  // Count actual writes to both the legacy and compact outline, including the detached selector.
  await page.evaluate(()=>{
    const counts=window.__wbOutlineWrites={legacy:0,model:0,list:0};
    const original=Element.prototype.replaceChildren;
    window.__wbStopOutlineCount=()=>{Element.prototype.replaceChildren=original;};
    Element.prototype.replaceChildren=function(...args){
      if(this.id==='edition-outline') counts.legacy++;
      if(this.id==='wb-page-outline-list') counts.list++;
      if(this.tagName==='SELECT' && args[0]?.textContent==='本页内容') counts.model++;
      return original.apply(this,args);
    };
    document.addEventListener('click',()=>window.__wbNavigationProbe.start('home'),{capture:true,once:true});
  });
  await page.locator('.edition-nav a[href="#home"]').first().click();
  await page.locator('#home').waitFor({state:'visible'});
  await page.waitForTimeout(240);
  const next=await page.evaluate(()=>window.__wbNavigationProbe.end());
  await page.locator('.edition-nav a[href="#atlas"]').first().click();
  await page.locator('#atlas').waitFor({state:'visible'});
  await page.waitForTimeout(220);
  const closed=await page.evaluate(()=>({...window.__wbOutlineWrites}));
  const outline=page.locator('#wb-page-outline');
  await outline.locator('summary').click();
  const heading='外源干预与细胞生死证据';
  await outline.getByRole('button',{name:heading,exact:true}).click();
  const jump=await page.evaluate(()=>{const el=document.activeElement;return {title:el.textContent.trim(),top:Math.round(el.getBoundingClientRect().top),
    heading:el.matches('h2,h3'),closed:!document.getElementById('wb-page-outline').open,writes:{...window.__wbOutlineWrites}};});
  await page.evaluate(()=>window.__wbStopOutlineCount());
  const options=page.locator('#compact-toolbar .layout-options');
  if(!await options.evaluate(el=>el.open)) await options.locator('summary').click();
  await page.locator('#wb-glass-motion').uncheck();
  if(await options.evaluate(el=>el.open)) await options.locator('summary').click();
  return {toggle,animationsAfterSetting:next.animations.length,outlineClosedDuringRoutes:closed,jump};
}

async function auditNavigation(page,url,password,baseline=false) {
  const errors=[];
  const pageError=error=>errors.push(error.message);
  page.on('pageerror',pageError);
  try {
    await page.setViewportSize({width:1400,height:900});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000});
    await page.locator('#workbench-password').fill(password);
    await page.locator('#login-submit').click();
    await page.locator('#home').waitFor({state:'visible'});
    await page.evaluate(installProbe);
    const normal=await runSteps(page);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.evaluate(()=>{location.hash='home';});
    const core=page.locator('.edition-nav a[href="#atlas"]').first();
    await page.locator('#home').waitFor({state:'visible'});
    await page.evaluate(()=>document.addEventListener('click',()=>window.__wbNavigationProbe.start('atlas'),{capture:true,once:true}));
    await core.click();
    await page.waitForTimeout(420);
    const reduced=await page.evaluate(()=>window.__wbNavigationProbe.end());
    const controls=await checkWorkspaceControls(page);
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>{location.hash='home';});
    await page.locator('#home').waitFor({state:'visible'});
    const narrowLink=page.locator('#home a[href="#atlas/exogenous-dose-evidence"]:visible').first();
    await narrowLink.scrollIntoViewIfNeeded();
    await page.evaluate(()=>document.addEventListener('click',()=>window.__wbNavigationProbe.start('atlas'),{capture:true,once:true}));
    await narrowLink.click();
    await page.waitForTimeout(520);
    const narrow=await page.evaluate(()=>({trace:window.__wbNavigationProbe.end(),y:Math.round(scrollY),
      anchorTop:Math.round(document.getElementById('exogenous-dose-evidence').getBoundingClientRect().top),
      overflow:document.documentElement.scrollWidth>innerWidth+1}));
    const by=label=>normal.find(s=>s.label===label);
    const problems=[];
    function requireCondition(value,message){if(!value)problems.push(message);}
    for(const sample of [...normal,reduced,narrow.trace]){
      requireCondition(sample?.frames>0 && sample.firstReadableMs!==null,'No readable destination '+sample?.label);
      requireCondition(sample?.blankFrames===0,'Empty or transparent frame '+sample?.label);
    }
    const deep=by('home → cross-panel anchor');
    requireCondition(Math.abs(deep.anchorTop)<260 && deep.y>300,'Deep link did not end near the evidence heading.');
    const same=by('same panel subroute');
    requireCondition(Math.abs(same.anchorTop)<260 && !same.animations.some(a=>a.id==='atlas'),'Same-panel route replayed whole-section animation or missed its anchor.');
    const previous=by('home scrolled → core').previous;
    requireCondition(previous>=600 && Math.abs(by('back restores reading position').y-previous)<=3,'History did not restore the recorded reading position.');
    requireCondition(reduced.animations.length===0,'Reduced motion still moves or fades the entire destination.');
    requireCondition(!errors.length,'Page errors '+errors.join(' / '));
    const rapid=by('rapid three destination changes');
    requireCondition(rapid.hash==='#atlas/atlas-node-maps' && Math.abs(rapid.anchorTop)<260,'Rapid clicks ended at the wrong route.');
    requireCondition(!narrow.overflow && Math.abs(narrow.anchorTop)<250,'Mobile anchor or viewport overflow.');
    const issues=[];
    if(controls.toggle.system || !controls.toggle.app || !controls.toggle.cancelled || controls.toggle.stateAtChange!=='running' || controls.animationsAfterSetting!==0) issues.push('App choice did not cancel active and subsequent panel motion independently of the OS.');
    if(!controls.jump.closed || !controls.jump.heading || controls.jump.title!=='外源干预与细胞生死证据' || Math.abs(controls.jump.top)>=300) issues.push('Open page outline did not immediately focus and align its heading with reduced motion.');
    if(Object.values(controls.outlineClosedDuringRoutes).some(Boolean)) issues.push('Closed outline rebuilt during navigation.');
    if(narrow.trace.changes.some(f=>f.panel==='atlas' && Math.abs(f.y-narrow.y)>280)) issues.push('Narrow screen painted an intermediate reading position before the anchor.');
    if(deep.changes.some(frame=>frame.panel==='atlas' && Math.abs(frame.y-deep.y)>280)) issues.push('Deep navigation painted an intermediate reading position before the final anchor.');
    if(rapid.scrolls.filter(s=>s.id==='atlas-node-maps').length>1) issues.push('Rapid navigation repeatedly scrolled the final anchor.');
    if(!baseline) problems.push(...issues);
    if(problems.length)throw Error(JSON.stringify({problems,controls,narrow,normal,reduced}));
    return {normal,reduced,narrow,controls,issues};
  } finally {page.off('pageerror',pageError);}
}

module.exports={auditNavigation};
if(require.main===module){
  (async()=>{
    const {chromium}=require('playwright');
    const url=process.env.WORKBENCH_QA_URL || pathToFileURL(path.resolve(process.argv.slice(2).find(a=>!a.startsWith('--')) || 'build/index.html')).href;
    if(!process.env.WORKBENCH_QA_PASSWORD)throw Error('Set WORKBENCH_QA_PASSWORD.');
    const browser=await chromium.launch({channel:process.env.WORKBENCH_QA_BROWSER||'chrome',headless:true});
    try{
      const page=await browser.newPage();
      const result=await auditNavigation(page,url,process.env.WORKBENCH_QA_PASSWORD,process.argv.includes('--baseline'));
      console.log(JSON.stringify({browser:browser.version(),...result},null,2));
    }finally{await browser.close();}
  })().catch(err=>{console.error(err);process.exitCode=1;});
}

