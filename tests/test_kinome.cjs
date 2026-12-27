async function exercise(page, source) {
  function equal(actual, expected, detail) {
    if (actual !== expected) throw new Error(detail + ' expected ' + expected + ', got ' + actual);
  }
  await page.setContent('<main id="host"></main>');
  await page.addScriptTag({path:require('node:path').join(__dirname,'../src/legacy/scripts/0003-wb-optical-first-frame.js')});
  await page.evaluate(()=>window.WBSearchPrivacy.setPublic(true));
  await page.addScriptTag({content: source});
  await page.evaluate(() => window.WBKinomeResource.mount(document.querySelector('#host')));
  const accession = page.locator('input[name=accession]');
  const residue = page.locator('input[name=residue]');
  const submit = page.locator('.mdx-query button');
  const status = page.locator('.mdx-status');
  const rows = page.locator('.mdx-results tbody tr');
  const raw = page.getByRole('link', {name:'查看 AFDB 原始 JSON'});
  const endpoint = 'https://alphafold.ebi.ac.uk/api/kinase-annotations/P60709?residue=14';
  const query = '**/api/kinase-annotations/**';
  let calls = 0;
  let mode = 'ok';
  const sample = {
    substrate_accession: 'P60709', unp_residue_number: 14, unp_residue_name: 'S',
    site_prediction_confidence: 1.55, confidence_classification: 'low',
    kinases: [{kinase_accession:'P11309',kinase_name:'PIM1',score:0.25},
      {kinase_accession:'P11309',kinase_name:'PIM1',score:0.25}]
  };
  await page.route(query, async route => {
    calls++;
    if (mode === 'offline') return route.abort();
    const results = mode === 'empty' ? [] : [sample];
    if (mode === 'delayed') await new Promise(resolve => setTimeout(resolve, 250));
    await route.fulfill({json:{results}}).catch(error => {
      if (mode !== 'delayed') throw error;
    });
  });
  equal(await accession.inputValue(), 'P60709', 'default accession');
  equal(await raw.getAttribute('href'), endpoint, 'official source link');
  await submit.dispatchEvent('click');
  await rows.first().waitFor();
  equal(await rows.first().locator('td').nth(1).textContent(), 'PIM1', 'candidate name');
  equal(await rows.first().locator('td').last().textContent(), '0.25', 'pair score');
  equal(await rows.count(),1,'duplicate kinase does not consume a rank');
  equal((await page.locator('.mdx-results p').textContent()).includes('合并 1 条'),true,'duplicate explanation');
  equal((await page.locator('.mdx-results p').textContent()).includes('1.55（低）'), true, 'site trust');
  await page.evaluate(()=>window.WBSearchPrivacy.setPublic(false));
  const beforeCache=calls;
  await submit.dispatchEvent('click');
  await status.filter({hasText:'复用本标签页缓存'}).waitFor();
  equal(calls,beforeCache,'local cached site does not fetch');
  await page.evaluate(()=>window.WBSearchPrivacy.setPublic(true));
  await residue.fill('T14');
  await submit.dispatchEvent('click');
  await status.filter({hasText:'记录的残基是 S'}).waitFor();
  equal(await rows.count(), 0, 'letter mismatch clears results');
  equal(calls,beforeCache,'cached numeric site validates residue without dispatch');
  await residue.fill('S14');
  await submit.dispatchEvent('click');
  await status.filter({hasText:'复用本标签页缓存'}).waitFor();
  equal(calls,beforeCache,'typed and untyped residue share the exact-site cache');
  await residue.fill('15');
  mode = 'empty';
  await submit.dispatchEvent('click');
  await status.filter({hasText:'未收录'}).waitFor();
  mode = 'offline';
  await submit.dispatchEvent('click');
  await status.filter({hasText:'无法连接'}).waitFor();
  equal(await page.getByRole('link', {name:'查看 AFDB 蛋白页面'}).getAttribute('href'), 'https://alphafold.ebi.ac.uk/entry/P60709', 'offline fallback');
  await accession.fill('P60/709');
  const beforeInvalid = calls;
  await submit.dispatchEvent('click');
  equal(calls, beforeInvalid, 'invalid inputs do not fetch');
  equal(await raw.count(), 0, 'invalid accession has no raw link');
  await accession.fill('P60709');
  mode = 'delayed';
  const pending = page.waitForRequest(endpoint.replace('residue=14','residue=15'));
  await submit.dispatchEvent('click');
  await pending;
  equal(await submit.isDisabled(),true,'in-flight site lookup locks duplicate submissions');
  await page.evaluate(()=>window.WBSearchPrivacy.setPublic(false));
  await status.filter({hasText:'公开查询已停止'}).waitFor();
  equal(await submit.isDisabled(),false,'privacy switch releases submit');
  await page.evaluate(()=>window.WBSearchPrivacy.setPublic(true));
  const retry = page.waitForRequest(endpoint.replace('residue=14','residue=15'));
  await submit.dispatchEvent('click');
  await retry;
  await page.evaluate(() => window.WBKinomeResource.prefill('p00533'));
  equal(await accession.inputValue(), 'P00533', 'prefill normalizes accession');
  equal(await residue.inputValue(), '', 'prefill clears residue');
  await new Promise(resolve => setTimeout(resolve, 400));
  equal(await rows.count(), 0, 'late response after prefill is discarded');
  equal(calls, beforeInvalid + 2, 'prefill does not fetch');
  equal(await submit.isDisabled(),false,'prefill cancels in-flight lookup');
  await page.evaluate(() => {
    document.getElementById('host').replaceChildren();
    window.WBKinomeResource.prefill('Q14118');
    window.WBKinomeResource.mount(document.getElementById('host'));
  });
  equal(await accession.inputValue(), 'Q14118', 'pending prefill survives remount');
  equal(await residue.inputValue(), '', 'pending prefill clears default residue');
  return 'passed default source, live-response shape, separate scores, residue mismatch, empty, invalid, offline, cancellation, and prefill';
}
module.exports = exercise;
if (require.main === module) {
  (async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const { chromium } = require('playwright');
    const browser = await chromium.launch({headless:true, channel:process.env.WORKBENCH_QA_BROWSER || undefined});
    try {
      const page = await browser.newPage();
      const source = fs.readFileSync(path.join(__dirname,'../src/extensions/kinome-resource.js'), 'utf8');
      console.log(await exercise(page, source));
    } finally {
      await browser.close();
    }
  })().catch(error => { console.error(error); process.exitCode = 1; });
}

