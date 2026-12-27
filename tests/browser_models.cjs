// WORKBENCH_QA_LIVE=1 additionally requires a successful live AFDB lookup.
// WORKBENCH_QA_MODEL_DOWNLOAD=1 verifies archive bytes when browser downloads are allowed.
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

async function main() {
  const file = path.resolve(process.argv[2] || path.join(__dirname, '../html/index.html'));
  const live = process.env.WORKBENCH_QA_LIVE === '1';
  const password = process.env.WORKBENCH_QA_PASSWORD;
  assert(password, 'Set WORKBENCH_QA_PASSWORD.');
  const browser = await chromium.launch(process.env.WORKBENCH_QA_BROWSER ?
    {channel:process.env.WORKBENCH_QA_BROWSER} : {});
  try {
    const context = await browser.newContext({viewport:{width:390, height:844}});
    let siteRequests = 0;
    let successfulFeed = false;
    if (!live) {
      await context.route('https://**/*', async route => {
        const url = new URL(route.request().url());
        if (successfulFeed && url.hostname === 'www.ebi.ac.uk') {
          const paper={id:'12',source:'MED',doi:'10.1234/cellscopex',firstPublicationDate:new Date().toISOString().slice(0,10),
            title:'CellScopeX: a model for single-cell annotation',abstractText:'We introduce CellScopeX, a model for cell-type annotation.'};
          return route.fulfill({json:{resultList:{result:[paper,paper]}}});
        }
        if (url.hostname === 'alphafold.ebi.ac.uk' && url.pathname === '/api/kinase-annotations/P60709') {
          siteRequests++;
          return route.fulfill({json:{results:[{substrate_accession:'P60709',unp_residue_number:14,
            unp_residue_name:'S',site_prediction_confidence:1.55,confidence_classification:'low',
            kinases:[{kinase_accession:'P11309',kinase_name:'PIM1',score:0.25}]}]}});
        }
        return route.abort();
      });
    }
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(file).href,{waitUntil:'domcontentloaded',timeout:90000});
    await page.locator('#workbench-password').fill(password);
    await page.locator('#login-submit').click();
    const homeLink = page.locator('#home a[href="#skill-center/models/observatory"]').first();
    await homeLink.click({timeout:20000});
    const panel = page.locator('#wb-model-observatory');
    await panel.waitFor({state:'visible'});
    const known = await page.evaluate(() => window.WBModelInventory.names());
    assert(known.includes('AlphaFold Kinome') && known.includes('AFK') && known.includes('AlphaFold 3'));
    await page.locator('#aasa-model-filter').fill('AFK');
    assert.equal(await page.locator('#aasa-model-list h4').allTextContents().then(x=>x.join()),'AlphaFold Kinome');
    const setRoute = async route => {
      await page.evaluate(hash=>{ location.hash=hash; },route);
      await page.waitForFunction(hash=>location.hash===hash,route);
    };
    const catalog = page.locator('#aasa-model-list');
    const filter = page.locator('#aasa-model-filter');
    await filter.fill('Scientist Two');
    assert.deepEqual(await catalog.locator('h4').allTextContents(),['ScientistTwo']);
    await filter.fill('AF3');
    assert.deepEqual(await catalog.locator('h4').allTextContents(),['AlphaFold 3']);
    await page.locator('#aasa-model-kind').selectOption('archive');
    await filter.fill('');
    assert.deepEqual(await catalog.locator('h4').allTextContents(),['AlphaFold 3','CellGemma']);
    const selectArchive = page.locator('#dv-archive-tool');
    await catalog.locator('a[href$="/cellgemma"]').click();
    await selectArchive.waitFor();
    await page.waitForFunction(()=>document.querySelector('#dv-archive-tool').value==='CellGemma');
    await page.locator('#dv-archive-version').fill('pending-record');
    await setRoute('#skill-center/models/catalog/AlphaFold%203');
    await page.waitForFunction(()=>document.querySelector('#aasa-model-filter').value==='AlphaFold 3');
    assert.equal(await page.locator('#aasa-model-kind').inputValue(),'all');
    await catalog.locator('a[href$="/alphafold3"]').click();
    await page.locator('#aasa-archive-message').waitFor();
    assert.equal(await selectArchive.inputValue(),'CellGemma');
    assert.equal(await page.locator('#dv-archive-version').inputValue(),'pending-record');
    if (!live) {
      await page.locator('#dv-archive-unit').fill('arbitrary-unit');
      const sample=Buffer.from('{"kind":"software-only-test","sample":"test-01"}');
      await page.locator('#dv-archive-file').setInputFiles({name:'sample.json',mimeType:'application/json',buffer:sample});
      const [download] = await Promise.all([page.waitForEvent('download'),page.locator('#dv-archive-save').click()]);
      assert.equal(download.suggestedFilename(),'模型结果归档.zip');
      if (process.env.WORKBENCH_QA_MODEL_DOWNLOAD==='1') {
        const bytes=await require('node:fs/promises').readFile(await download.path());
        assert.equal(bytes.readUInt32LE(0),0x04034b50);
        assert(bytes.includes(Buffer.from('模型结果登记.json')));
        assert(bytes.includes(Buffer.from('CellGemma')) && bytes.includes(sample));
        console.log('PASS local archive metadata and byte-preserving file export.');
      }
      assert.match(await page.locator('#dv-archive-list').innerText(),/CellGemma.+pending-record.+sample.json/);
    }
    await setRoute('#skill-center/models/catalog/CellGemma');
    await page.waitForFunction(()=>document.querySelector('#aasa-model-filter').value==='CellGemma');
    await page.locator('#sc-view-models .aasa-results-summary button').click();
    assert.equal(await catalog.locator('h4').count(),await page.evaluate(()=>window.WBModelSearch.catalog().models.length));
    await page.locator('.aasa-jumps [href="#skill-center/models/observatory"]').click();
    await panel.waitFor({state:'visible'});
    const resources = panel.locator('.mdx-query');
    await resources.locator('[name=accession]').fill('P60709');
    await resources.locator('[name=residue]').fill('S14');
    await resources.locator('button[type=submit]').click();
    assert((await panel.locator('.mdx-status').innerText()).includes('仅本地'));
    assert.equal(siteRequests,0);
    await panel.locator('.wb-search-privacy summary').click();
    await panel.locator('[data-wb-privacy-toggle]').click();
    await panel.locator('.wbmo-heading button').click();
    await resources.locator('button[type=submit]').click();
    const rows = panel.locator('.mdx-results tbody tr');
    await rows.first().waitFor({timeout:35000});
    assert((await panel.locator('.mdx-results').innerText()).includes('P60709'));
    console.log(live ? 'LIVE site' : 'Fixture site', await rows.count(), 'visible candidates');
    if (!live) assert.equal(siteRequests,1);
    await page.waitForFunction(()=>(document.querySelector('#wb-model-observatory .wbmo-report li') && !document.querySelector('#wb-model-observatory .wbmo-heading button').disabled),{},{timeout:65000});
    console.log(live ? 'LIVE discovery' : 'Offline source statuses',
      await panel.locator('.wbmo-status').textContent(),await panel.locator('.wbmo-report li').allTextContents());
    if (live) {
      const current = await panel.locator('.wbmo-report li').allTextContents();
      assert(current.some(item=>item.includes('成功')),'No live model-discovery source responded.');
      console.log('Models',await panel.locator('.wbmo-card h5').allTextContents());
    } else {
      assert(await panel.locator('.wbmo-status').innerText().then(x=>x.includes('未能')));
      successfulFeed = true;
      await panel.locator('.wbmo-heading button').click();
      const model = panel.locator('.wbmo-card h5').filter({hasText:'CellScopeX'});
      await model.waitFor({timeout:65000});
      const filters = panel.locator('.wbmo-filters');
      await filters.locator('input[type=search]').fill('CellScopeX');
      await filters.locator('select').selectOption('Hugging Face Hub');
      assert.equal(await model.count(),0);
      await filters.locator('select').selectOption('Europe PMC');
      await model.waitFor();
      assert.match(await panel.locator('.wbmo-status').textContent(),/部分/);
      assert.match(await panel.locator('.wbmo-report li').first().textContent(),/重复/);
    }
    await page.evaluate(() => window.WBKinomeResource.prefill('P60709'));
    assert.equal(await resources.locator('[name=residue]').inputValue(),'');
    assert.equal(await rows.count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.deepEqual(errors,[]);
    console.log('PASS model directory, draft protection, archive navigation, kinase lookup and mobile layout.');
  } finally {await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
