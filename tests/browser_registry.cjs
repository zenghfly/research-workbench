// Exercise real routes with the original login and the production registry.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function main() {
  const server = process.env.WORKBENCH_QA_URL;
  const entry = server || pathToFileURL(path.resolve(process.argv[2] || 'build/index.html')).href;
  const browser = await chromium.launch({headless:true, channel:process.env.WORKBENCH_QA_BROWSER || 'chrome'});
  try {
    const context = await browser.newContext({viewport:{width:1366,height:850}});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error=>errors.push(String(error)));
    await page.goto(entry, {timeout:120000,waitUntil:'domcontentloaded'});
    await page.locator('#workbench-password').fill(process.env.WORKBENCH_QA_PASSWORD);
    await page.locator('#login-submit').click();
    await page.locator('#home').waitFor({state:'visible'});
    const ids = await page.locator('#result-manifest').evaluate(el=>JSON.parse(el.textContent).pages.map(p=>p.id));
    const navigation = await page.locator('.edition-nav a[href^="#"]').evaluateAll(items=>items.map(a=>a.hash.slice(1)));
    assert.deepEqual([...new Set(navigation)].sort(),[...ids].sort());
    for (const id of ids) {
      await page.evaluate(id=>{location.hash='#'+id;},id);
      const panel = page.locator('main > section[data-panel][id="'+id+'"]');
      await panel.waitFor({state:'visible',timeout:7000});
      assert(await panel.evaluate(el=>el.innerText.trim().length>0),id);
      assert.equal(await page.locator('main > section[data-panel]:visible').count(),1,id);
    }
    await page.locator('#edition-search-open').click();
    const input=page.locator('#edition-query');
    await input.fill('靶点三维结构');
    const result=page.locator('#edition-results a[href="#protein-viewer"]');
    await result.first().waitFor({state:'visible'});
    await input.evaluate(el=>{
      el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,isComposing:true}));
    });
    assert(await page.locator('#edition-search-dialog').isVisible());
    await page.keyboard.press('Escape');
    assert(await page.locator('#edition-search-open').evaluate(el=>el===document.activeElement));
    assert.deepEqual(errors,[]);
    console.log('PASS',browser.version(),ids.length+' routes, search index, IME and focus return');
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});

