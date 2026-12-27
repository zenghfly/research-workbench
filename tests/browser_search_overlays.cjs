'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');

async function run() {
  const password=process.env.WORKBENCH_QA_PASSWORD;
  assert(password,'Set WORKBENCH_QA_PASSWORD to run the login flow.');
  const url=pathToFileURL(path.resolve(process.argv[2] || path.join(__dirname,'../build/index.html'))).href;
  const browser=await chromium.launch({headless:true,channel:process.env.WORKBENCH_QA_BROWSER || 'chrome'});
  try {
    const context=await browser.newContext({viewport:{width:1280,height:840}});
    const page=await context.newPage();
    const faults=[];
    page.on('pageerror',error=>faults.push(error.message));
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000});
    await page.locator('#workbench-password').fill(password);
    await page.locator('#login-submit').click();
    const dialog=page.locator('#edition-search-dialog'), home=page.locator('#gp-home-search'), menu=page.locator('#compact-toolbar .ux-menu');
    await home.click();
    assert.equal(await page.evaluate(()=>document.activeElement.id),'edition-query');
    const surface=await dialog.evaluate(el=>({font:getComputedStyle(el.querySelector('input')).fontSize,
      width:el.offsetWidth,transition:getComputedStyle(el).transitionProperty,
      enhanced:CSS.supports('overlay:auto') && CSS.supports('transition-behavior:allow-discrete') && !document.documentElement.hasAttribute('data-wb-less-motion')}));
    if(surface.enhanced) assert.match(surface.transition,/overlay/);
    await dialog.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
    assert.equal(await dialog.evaluate(el=>el.offsetWidth),surface.width);
    assert.equal(await dialog.locator('input').evaluate(el=>getComputedStyle(el).fontSize),surface.font);
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement.id==='gp-home-search' && !document.querySelector('#edition-search-dialog').open);
    const outline=page.locator('#wb-page-outline > summary');
    await outline.click();
    await page.keyboard.press('Control+k');
    await dialog.waitFor({state:'visible'});
    assert.equal(await page.locator('#wb-page-outline').evaluate(n=>n.open),false);
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement.matches('#wb-page-outline > summary'));
    await page.setViewportSize({width:360,height:750});
    await menu.click();
    await page.waitForFunction(()=>document.activeElement.matches('.wb-drawer-dismiss') && document.querySelector('main').inert);
    const lastGroup=page.locator('#workbench-sidebar details.compact-group').last();
    const lastSummary=lastGroup.locator(':scope > summary');
    assert.equal(await lastGroup.evaluate(node=>node.open),false);
    await page.keyboard.press('Shift+Tab');
    assert(await lastSummary.evaluate(node=>node===document.activeElement),'reverse Tab skips links in folded groups');
    await page.keyboard.press('Tab');
    assert(await page.locator('.wb-drawer-dismiss').evaluate(node=>node===document.activeElement),'forward Tab wraps to drawer close');
    await lastSummary.click();
    const lastLink=lastGroup.locator('a[href]:visible').last();
    await lastLink.focus();
    await page.keyboard.press('Tab');
    assert(await page.locator('.wb-drawer-dismiss').evaluate(node=>node===document.activeElement));
    await page.keyboard.press('Shift+Tab');
    assert(await lastLink.evaluate(node=>node===document.activeElement),'expanded group rejoins the keyboard loop');
    await page.keyboard.press('Control+k');
    await page.waitForFunction(()=>document.querySelector('#edition-search-dialog').open && !document.body.classList.contains('ux-menu-open'));
    assert.equal(await page.locator('main').evaluate(n=>n.inert),false);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'edition-query');
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.activeElement.matches('#compact-toolbar .ux-menu'));
    await menu.click();
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.body.classList.contains('ux-menu-open'));
    const shade=await page.locator('.ux-shade').evaluate(n=>({pointer:getComputedStyle(n).pointerEvents,opacity:getComputedStyle(n).transitionProperty}));
    assert.equal(shade.pointer,'none');
    await page.evaluate(()=>{
      const trigger=document.querySelector('#edition-search-open'), modal=document.querySelector('#edition-search-dialog');
      trigger.click(); modal.close(); trigger.click();
    });
    await page.waitForFunction(()=>document.querySelector('#edition-search-dialog').open && document.querySelector('#edition-query').getAttribute('aria-expanded')==='true');
    await page.keyboard.press('Escape');
    for (const preference of ['reduce','no-preference']) {
      await page.emulateMedia({reducedMotion:preference});
      await page.evaluate(explicit=>document.documentElement.toggleAttribute('data-wb-less-motion',explicit),preference==='no-preference');
      await menu.click();
      const running=await page.locator('.ux-shade').evaluate(el=>el.getAnimations().filter(a=>a.effect.getComputedTiming().activeDuration>20).length);
      assert.equal(running,0,'Backdrop honors reduced-motion controls');
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(faults,[]);
    console.log('PASS desktop/360px search, drawer, outline, reopen, focus and reduced motion',browser.version());
    await context.close();
  } finally {await browser.close();}
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});
