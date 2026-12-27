// Independent scroll, focus transfer, IME safety and reading controls.
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
async function run(){
  const browser=await chromium.launch({headless:true,channel:process.env.WORKBENCH_QA_BROWSER||'chrome'});
  try{
    const page=await browser.newPage({viewport:process.env.WORKBENCH_QA_SHOTS?{width:1440,height:930}:{width:1310,height:738}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://**/*',r=>r.abort());
    await page.goto(process.env.WORKBENCH_QA_URL||pathToFileURL(path.resolve(process.argv[2]||'build/index.html')).href,{timeout:100000,waitUntil:'domcontentloaded'});
    page.setDefaultTimeout(7500);
    await page.locator('#workbench-password').fill(process.env.WORKBENCH_QA_PASSWORD);
    await page.locator('#login-submit').click();
    await page.locator('#home').waitFor({state:'visible'});
    const nav=page.locator('#workbench-sidebar .edition-nav');
    const field=page.locator('#workbench-sidebar .ux-nav-search');
    const bar=page.locator('#compact-toolbar');
    const toggle=bar.locator('.ux-menu');
    const option=bar.locator('.layout-options > summary');
    const present=async s=>assert(await page.locator(s).isVisible(),s);
    const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const shot=async name=>{
      const directory=process.env.WORKBENCH_QA_SHOTS;
      if(!directory)return;
      await page.mouse.move(3,3);
      await page.waitForTimeout(380);
      await page.screenshot({path:path.join(directory,name+'.png'),animations:'disabled'});
    };
    const sizes=()=>page.evaluate(()=>['#workbench-sidebar .edition-nav a','#research-map .home-flow-steps > li ul a'].map(q=>{
      const el=document.querySelector(q);
      return [el.getBoundingClientRect().height,getComputedStyle(el).fontSize];
    }));
    const regular=await sizes();
    await shot('desktop');
    await option.click();
    await shot('options');
    const bounds=await page.evaluate(()=>{
      const pop=document.querySelector('.layout-options-list'),bar=document.querySelector('#compact-toolbar');
      return [pop.getBoundingClientRect().top-bar.getBoundingClientRect().bottom,getComputedStyle(pop).backdropFilter];
    });
    assert(bounds[0]>2,JSON.stringify(bounds));
    assert.match(bounds[1],/blur/);
    assert.doesNotMatch(bounds[1],/url/);
    await page.keyboard.press('ArrowDown');
    const focusState=()=>page.evaluate(()=>[document.activeElement.id,document.activeElement.className,document.hasFocus(),document.querySelector('.layout-options').open]);
    assert(await page.locator('#research-reading:focus').count(),JSON.stringify(await focusState()));
    await page.keyboard.press('Escape');
    assert(await option.evaluate(el=>el===document.activeElement && !el.parentNode.open),JSON.stringify(await focusState()));
    // Immediately reopen during the exit fade, without waiting for an animation frame.
    await page.keyboard.press('ArrowDown');
    assert(await page.locator('#research-reading:focus').count(),JSON.stringify(await focusState()));
    await page.keyboard.press('Escape');
    assert(await option.evaluate(el=>el===document.activeElement && !el.parentNode.open),JSON.stringify(await focusState()));
    await nav.evaluate(n=>n.querySelectorAll('details').forEach(t=>t.open=true));
    await frame();
    const queryRect=await field.boundingBox();
    const y=await page.evaluate(()=>scrollY);
    await nav.hover();await page.mouse.wheel(0,410);
    await page.waitForFunction(()=>document.querySelector('.edition-nav').scrollTop>40);
    assert.equal(await page.evaluate(()=>scrollY),y);
    assert.deepEqual(await field.boundingBox(),queryRect);
    assert((await nav.boundingBox()).y>=queryRect.y+queryRect.height);
    await field.fill('通路');
    await field.press('ArrowDown');
    assert(await nav.locator('a:focus').count());
    await page.keyboard.press('ArrowUp');
    assert(await field.evaluate(e=>e===document.activeElement));
    await field.press('Escape');
    assert.equal(await field.inputValue(),'');
    await toggle.click();await frame();
    for(const feature of ['density','focus']){
      await option.click();await page.locator('[data-wb-display="'+feature+'"]').click();
    }
    assert(await page.locator('body.ux-compact.ux-focus').count());
    await toggle.click();await frame();
    await present('body.ux-compact:not(.ux-focus) #workbench-sidebar');
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    await frame();
    const compact=await sizes();
    compact.forEach(([height,font],i)=>{
      assert.equal(font,regular[i][1]);
      assert(height < regular[i][0],'compact spacing should reduce row height '+JSON.stringify([regular,compact]));
    });
    await option.click();await page.locator('[data-wb-display=density]').click();
    await frame();
    assert.deepEqual(await sizes(),regular);
    await page.evaluate(()=>location.hash='#erk');
    const host=page.locator('#erk iframe[data-module]');
    await host.waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('#erk iframe')?.contentDocument?.querySelector('a[href]'));
    await host.evaluate(el=>{const anchor=el.contentDocument.querySelector('a[href]');anchor.scrollIntoView({behavior:'instant'});anchor.focus({preventScroll:true})});
    await page.keyboard.press('Control+k');
    await page.locator('#edition-query').waitFor({state:'visible'});
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>{
      const f=document.querySelector('#erk iframe');
      return f===document.activeElement && f.contentDocument.activeElement===f.contentDocument.querySelector('a[href]');
    });
    await page.evaluate(()=>location.hash='#home');
    await page.locator('#home').waitFor({state:'visible'});
    await nav.evaluate(n=>n.querySelectorAll('details').forEach((d,i)=>d.open=i===0));
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await page.mouse.move(4,5);
    for (const [width,height] of [[320,600],[390,844],[720,358],[768,760]]){
      await page.setViewportSize({width,height});await frame();
      if(width===390)await shot('mobile');
      await option.click();await page.waitForTimeout(280);
      const r=await page.locator('.layout-options-list').boundingBox();
      assert(r.x>=0 && r.y>=0 && r.x+r.width<=width && r.y+r.height<=height,JSON.stringify([width,r]));
      await page.keyboard.press('Escape');
      if(width>760)continue;
      await toggle.click();await field.waitFor({state:'visible'});
      await field.fill('通路');
      await field.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',isComposing:true,bubbles:true,cancelable:true})));
      assert(await page.locator('body.ux-menu-open main[inert]').count());
      assert.equal(await field.inputValue(),'通路');
      await field.press('Escape');
      assert.equal(await field.inputValue(),'');
      assert(await page.locator('body.ux-menu-open main[inert]').count());
      await field.press('Escape');
      assert.equal(await page.locator('main[inert]').count(),0);
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      assert(await toggle.evaluate(e=>document.activeElement===e));
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',browser.version(),'scroll isolation, page options, density + focus, iframe shortcut and focus return, IME, 4 compact viewports');
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
