// Run from a development environment with Playwright installed.
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

async function main() {
  const password = process.env.WORKBENCH_QA_PASSWORD;
  assert(password, 'Set WORKBENCH_QA_PASSWORD for the local workbench.');
  const file = path.resolve(process.argv[2] || path.join(__dirname, '../html/index.html'));
  const browser = await chromium.launch({
    headless:true,
    ...(process.env.WORKBENCH_QA_BROWSER ? {channel:process.env.WORKBENCH_QA_BROWSER} : {})
  });
  try {
    for (const width of [1366, 360]) {
      const page = await browser.newPage({viewport:{width,height:850}});
      const errors = [];
      page.on('pageerror', error=>errors.push(error.message));
      await page.goto(pathToFileURL(file).href, {waitUntil:'domcontentloaded',timeout:90000});
      const manifest = await page.locator('#platform-release-manifest').textContent();
      assert(JSON.parse(manifest).version);
      await page.locator('#workbench-password').fill(password);
      await page.locator('#login-submit').click();
      await page.locator('#home').waitFor({state:'visible'});
      await page.locator('#home a[href="#data-validation/platform-maintenance"]').first().click();
      await page.locator('#platform-maintenance').waitFor({state:'visible'});
      assert(await page.locator('#platform-maintenance').innerText().then(s=>s.includes(JSON.parse(manifest).version)));
      if (process.env.WORKBENCH_QA_EXPECT_GUIDE === '1') {
        const guide = page.locator('#platform-update-commands');
        await guide.locator('summary').click();
        assert.match(await guide.innerText(), /platform_release\.py history/);
        await guide.locator('summary').click();
      }
      await page.evaluate(()=>{location.hash='#atlas';});
      const widget = page.locator('#atlas-node-maps');
      await widget.locator('[data-nm-path]').selectOption('mapk');
      await widget.locator('[data-nm-node]').selectOption('raf');
      await widget.getByRole('button', {name:'设为 A',exact:true}).click();
      const a = page.locator('#sn-review-select-a'), b = page.locator('#sn-review-select-b');
      assert.equal(await a.inputValue(),'mapk/raf');
      await b.selectOption('mapk/erk');
      assert(await page.locator('.vr-matrix').isVisible());
      await page.locator('#sn-pair-view a[href="#data-validation/dv-pair-view"]').click();
      await page.locator('#dv-pair-view [data-dv-demo="four"]').click();
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('.vr-four-grid small'))
        .filter(el=>el.textContent.includes('模拟')).length===4);

      // Check a valid CSV through the same import and validation path, including
      // the moment the last required number is typed but still has input focus.
      const csv = await page.locator('#wb-data-validation-examples').evaluate(el=>JSON.parse(el.textContent).four);
      await page.locator('#dv-file').setInputFiles({name:'qa-four.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
      await page.waitForFunction(()=>document.getElementById('dv-status').textContent.includes('qa-four.csv'));
      await page.locator('#dv-effect').fill('0.4');
      await page.locator('#dv-ceiling').fill('1.4');
      await page.waitForFunction(()=>document.activeElement.id==='dv-ceiling' && !document.getElementById('dv-analyze').disabled);
      await page.locator('#dv-ceiling').fill('');
      await page.waitForFunction(()=>document.getElementById('dv-analyze').disabled);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      await page.locator('#dv-pair-view a[href="#signal-network/sn-pair-view"]').click();
      assert.equal(await b.inputValue(),'mapk/erk');
      assert.deepEqual(errors,[]);
      console.log('PASS',browser.version(),width+'px',JSON.parse(manifest).version);
      await page.close();
    }
  } finally {await browser.close();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
