// Run with WORKBENCH_QA_PASSWORD set in the caller's environment.
// node tests/browser_materials.cjs [build/index.html]
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

async function audit(page) {
  const toolbar = page.locator('#compact-toolbar');
  const sidebar = page.locator('#workbench-sidebar');
  const dialog = page.locator('#edition-search-dialog');
  const card = page.locator('#research-map .home-flow-steps > li').first();
  const lensIds = () => page.locator('filter[id^="wb-rmu-lens-"]').evaluateAll(items => items.map(el => el.id));
  const backdrop = loc => loc.evaluate(el => getComputedStyle(el).backdropFilter);
  async function lens(loc) {
    await loc.and(page.locator('[data-wb-glass-lens-state=on]')).waitFor({state:'visible'});
    const id = await loc.evaluate(el => {
      const value = el.style.getPropertyValue('--rmu-lens');
      const name = value.match(/#(wb-rmu-lens-\d+)/)?.[1];
      if (name && document.getElementById(name)?.querySelector('feDisplacementMap')) return name;
    });
    assert(id, 'Active lens must resolve to an SVG displacement map');
    await page.waitForFunction(({sel,id}) => [null,'::before'].some(part =>
      getComputedStyle(document.getElementById(sel),part).backdropFilter.includes('#'+id)),
      {sel:await loc.getAttribute('id'),id});
    return id;
  }
  async function inside(loc, name) {
    const rect = await loc.evaluate(el => {
      const {top,left,right,bottom,width,height} = el.getBoundingClientRect();
      return {top,left,right,bottom,width,height,w:innerWidth,h:innerHeight};
    });
    assert(rect.width>0 && rect.height>0 && rect.left>0 && rect.right<rect.w &&
      rect.top>=0 && rect.bottom<=rect.h+1, name+' outside safe area '+JSON.stringify(rect));
  }
  async function checkSearch() {
    const prior = await lensIds();
    const trigger = page.locator('#edition-search-open');
    await trigger.click();
    await page.locator('#edition-query').fill('A800');
    await page.locator('#edition-results a').first().waitFor({state:'visible'});
    const id = await lens(dialog);
    assert(!prior.includes(id),'Search must not inherit the toolbar lens');
    assert.deepEqual((await lensIds()).sort(),[...prior,id].sort());
    await inside(dialog,'search');
    assert.equal(await backdrop(page.locator('#edition-results')),'none','Search results must have no second glass layer');
    await page.keyboard.press('Escape');
    // A native close transition can keep the dialog rendered until overlay removal.
    await dialog.waitFor({state:'hidden'});
    await page.waitForFunction(id => !document.getElementById(id) &&
      !document.querySelector('#edition-search-dialog').style.getPropertyValue('--rmu-lens'),id);
    assert.deepEqual(await lensIds(),prior,'Closed search left an orphan SVG filter');
  }
  async function checkScroll() {
    const state = async (y,scrolled) => {
      await page.evaluate(top => window.scrollTo({top,behavior:'instant'}),y);
      await page.waitForFunction(flag => document.querySelector('#compact-toolbar').hasAttribute('data-lg-scrolled')===flag,scrolled);
      await toolbar.evaluate(async el => {
        await new Promise(resolve => requestAnimationFrame(resolve));
        await Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{})));
      });
      await inside(toolbar,'toolbar');
      return toolbar.evaluate(el => {
        const style=getComputedStyle(el);
        return [style.backdropFilter,style.backgroundImage,style.boxShadow];
      });
    };
    const top=await state(0,false);
    assert.notDeepEqual(await state(320,true),top,'Scrolled bar must adapt over moving content');
    assert.deepEqual(await state(0,false),top,'Returning to top must restore initial material');
  }
  const options = toolbar.locator('.layout-options');
  async function preference(key,enabled,motion,transparency) {
    if (!await options.evaluate(el=>el.open)) await options.locator(':scope > summary').click();
    await page.locator('#wb-glass-'+key).setChecked(enabled);
    assert.deepEqual(await page.evaluate(()=>['motion','transparency'].map(k=>[
      document.getElementById('wb-glass-'+k).checked,
      document.documentElement.hasAttribute('data-wb-less-'+k)
    ])),[[motion,motion],[transparency,transparency]],'Preferences must be independent');
    if (transparency) {
      await page.waitForFunction(()=>['#compact-toolbar','#workbench-sidebar','#research-map .home-flow-steps > li']
        .every(q=>getComputedStyle(document.querySelector(q)).backdropFilter==='none'));
      assert.deepEqual(await lensIds(),[],'Reduced transparency kept a live lens');
    } else {
      await lens(toolbar);
      assert.match(await backdrop(card),/blur\(/);
    }
  }

  await page.locator('#home').waitFor({state:'visible'});
  await lens(toolbar);
  assert.equal((await lensIds()).length,1,'Unexpected refracting surfaces on home');
  for (const panel of [sidebar,card]) {
    assert.match(await backdrop(panel),/blur\(/);
    assert.doesNotMatch(await backdrop(panel),/url\(/);
  }
  for (const text of [page.locator('#home .result-page-head h2'),card.locator('h4').first(),page.locator('#home .ws-ring')]) {
    assert.deepEqual(await text.evaluate(el=>[getComputedStyle(el).filter,getComputedStyle(el).backdropFilter]),['none','none']);
  }
  await inside(sidebar,'sidebar');
  await checkScroll();
  await checkSearch();
  await preference('motion',true,true,false);
  await preference('transparency',true,true,true);
  await preference('motion',false,false,true);
  await preference('transparency',false,false,false);
  if (await options.evaluate(el=>el.open)) await options.locator(':scope > summary').click();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>document.querySelector('#wb-glass-motion').disabled);
  await lens(toolbar);
  assert.match(await backdrop(card),/blur\(/);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForFunction(()=>!document.querySelector('#wb-glass-motion').disabled);

  await page.setViewportSize({width:360,height:750});
  await lens(toolbar);
  await checkScroll();
  await checkSearch();
  await toolbar.locator('.ux-menu').click();
  await page.waitForFunction(()=>document.querySelector('main').inert);
  await sidebar.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
  await inside(sidebar,'mobile drawer');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('main').inert);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow');
}

async function main(){
  const password=process.env.WORKBENCH_QA_PASSWORD;
  assert(password,'Set WORKBENCH_QA_PASSWORD before running');
  const url=pathToFileURL(path.resolve(process.argv[2] || path.join(__dirname,'../build/index.html'))).href;
  const browser=await chromium.launch({headless:true,channel:process.env.WORKBENCH_QA_BROWSER||'chrome'});
  try {
    const page=await browser.newPage({viewport:{width:1366,height:850},reducedMotion:'no-preference',forcedColors:'none'});
    const faults=[];
    page.setDefaultTimeout(9000);
    page.on('pageerror',e=>faults.push(e.message));
    await page.route('https://**/*',route=>route.abort());
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000});
    await page.locator('#workbench-password').fill(password);
    await page.locator('#login-submit').click();
    await audit(page);
    assert.deepEqual(faults,[]);
    console.log('PASS',browser.version(),'glass layers, lens release, independent display settings, scroll and viewport bounds');
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
