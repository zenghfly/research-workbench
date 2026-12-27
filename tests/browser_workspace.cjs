// Route, overlays and keyboard regression for the single file and HTTP edition.
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

async function main() {
  const browser = await chromium.launch({headless:true,channel:process.env.WORKBENCH_QA_BROWSER || 'chrome'});
  const errors = [];
  try {
    const url = process.env.WORKBENCH_QA_URL || pathToFileURL(path.resolve(process.argv[2] || 'build/index.html')).href;
    const page = await browser.newPage({viewport:{width:360,height:810},reducedMotion:'reduce'});
    page.setDefaultTimeout(8000);
    page.on('pageerror',e=>errors.push(String(e)));
    await page.goto(url,{timeout:100000,waitUntil:'domcontentloaded'});
    await page.locator('#workbench-password').fill(process.env.WORKBENCH_QA_PASSWORD);
    await page.locator('#login-submit').click();
    await page.locator('#home').waitFor({state:'visible'});
    const info = await page.evaluate(()=>{
      const data=JSON.parse(document.querySelector('#wb-native-pathway-data').textContent);
      const total=data.maps.reduce((n,m)=>n+m.nodes.length,0);
      return {total,count:data.maps.length,actual:document.querySelector('.ws-count').textContent,
        paths:[...document.querySelectorAll('.ws-ring a')].map(a=>a.getAttribute('href'))};
    });
    assert.equal(Number(info.actual),info.total);
    assert.equal(info.paths.length,info.count);
    await page.locator('#ws-map-list').click();
    assert.deepEqual(await page.locator('.ws-map').evaluateAll(l=>l.map(a=>a.hash)),info.paths);
    await page.locator('.ws-map').nth(1).click();
    const core=page.locator('#atlas-node-maps');
    await core.waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('iframe[data-module=atlas]')?.contentDocument?.getElementById('path-select')?.value==='pi3k_akt_mtor');
    assert.equal(await core.locator('[data-nm-path]').inputValue(),'pi3k_akt_mtor');
    assert.match(await core.locator('.wb-context-caption').innerText(),/PI3K/);
    await core.locator('[data-nm-node]').selectOption({index:1});
    const node=await core.locator('[data-nm-node]').inputValue();
    await page.locator('#ws-bookmarks').click();
    await page.locator('.ws-toggle').click();
    const saved=await page.locator('#ws-sheet .ws-row a').getAttribute('href');
    assert.equal(saved,'#atlas/atlas-node-maps/pi3k_akt_mtor/'+node);
    await page.keyboard.press('Escape');
    await page.locator('#wb-page-outline summary').click();
    const filter=page.locator('#wb-outline-filter');
    await filter.fill('查无此标题_9999');
    assert.equal(await page.locator('.wb-outline-row').count(),0);
    await filter.press('Escape');
    assert.equal(await filter.inputValue(),'');
    await filter.fill('外源 生死');
    assert.equal(await page.locator('.wb-outline-row').count(),1);
    await filter.press('ArrowDown');
    assert.match(await page.evaluate(()=>document.activeElement.textContent),/外源干预/);
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#wb-page-outline').getAttribute('open'),null);
    const jump=hash=>page.evaluate(value=>{location.hash=value},hash);
    for(const route of info.paths) {
      const [,widget,graph]=route.split('/');
      await jump(route);
      await page.waitForFunction(([host,slug])=>{
        const el=document.getElementById(host);
        if(!el?.getClientRects().length || el.querySelector('[data-nm-path]').value!==slug)return false;
        return host!=='atlas-node-maps' || document.querySelector('iframe[data-module=atlas]').contentDocument?.getElementById('path-select')?.value===slug;
      },[widget,graph]);
    }
    await page.setViewportSize({width:1366,height:850});
    await page.locator('#ws-bookmarks').click();
    await page.locator('#ws-sheet .ws-row a').click();
    await page.waitForFunction(id=>document.querySelector('#atlas-node-maps [data-nm-node]').value===id,node);
    await page.locator('#ws-bookmarks').click();
    await page.locator('.ws-remove').click();
    assert.equal(await page.locator('.ws-row').count(),0);
    await page.keyboard.press('Escape');
    await jump('#home');
    await page.locator('#home').waitFor({state:'visible'});
    await page.locator('#edition-search-open').click();
    await page.locator('#edition-query').fill('ERK');
    await page.waitForFunction(()=>document.getElementById('wb-search-status').textContent.includes('24'));
    await page.locator('#edition-query').evaluate(el=>{
      for(let i=0;i<25;i++) el.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
    });
    assert.equal(await page.locator('#edition-query').getAttribute('aria-activedescendant'),'wb-search-result-24');
    assert.equal(await page.locator('#edition-results a').count(),48);
    await page.keyboard.press('Escape');
    await page.locator('#research-map a[href="#skill-center/models/catalog"]').click();
    await page.locator('#aasa-model-filter').waitFor({state:'visible'});
    await jump('#home');
    await page.locator('#research-map a[href="#data-validation/dv-archive-title"]').click();
    await page.locator('#dv-archive-tool').waitFor({state:'visible'});
    for(const width of [320,360,390,768,1024,1280,1440]){
      await page.setViewportSize({width,height:850});
      await jump('#home');
      await page.locator('#home').waitFor({state:'visible'});
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      assert(overflow<=1,'home page overflow at '+width+': '+overflow);
      assert(await page.locator('#ws-bookmarks').isVisible());
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',browser.version(),info.count,'maps,',info.total,'node records, first-load sync, bookmark, outline, paging, model handoff and 7 widths');
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
