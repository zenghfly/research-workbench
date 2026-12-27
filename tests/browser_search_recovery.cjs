'use strict';
// Exercise the real controllers in a clean browser. Database adapters are fixtures.
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');

async function run(){
  assert(process.env.WORKBENCH_QA_PASSWORD,'Set WORKBENCH_QA_PASSWORD before running this test.');
  const file=path.resolve(process.argv[2] || 'build/index.html');
  const browser=await chromium.launch({headless:true,channel:process.env.WORKBENCH_QA_BROWSER || 'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:860}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route(/^https?:\/\//,route=>route.abort());
    await page.goto(pathToFileURL(file).href,{waitUntil:'domcontentloaded',timeout:120000});
    await page.locator('#workbench-password').fill(process.env.WORKBENCH_QA_PASSWORD);
    await page.locator('#login-submit').click();
    await page.locator('#home').waitFor({state:'visible'});
    await page.evaluate(()=>{location.hash='skill-center/search';});
    await page.locator('#sc-query').waitFor();
    await page.evaluate(()=>{
      window.calls=[];
      window.WBSearchPrivacy.setPublic(true);
      const search=async(q,{source})=>{
        calls.push(source);
        const attempt=calls.filter(id=>id===source).length;
        if(source==='openalex' && attempt===1) await new Promise(resolve=>window.finishSource=resolve);
        if(source!=='europepmc' && attempt===1) throw Error('provider failed');
        return {records:[{title:'Microscopy report',pmid:'12345',url:'https://pubmed.ncbi.nlm.nih.gov/12345/'}]};
      };
      window.WBExtraSources=window.WBSkillSources={search};
    });
    const submit=page.locator('#sc-submit'), reports=page.locator('#sc-reports');
    const checks=page.locator('#sc-results details[data-publication-checks]');
    const cite=page.locator('#sc-results details').filter({hasText:'查看引用文本'});
    const settle=()=>page.waitForFunction(()=>!document.querySelector('#sc-submit').disabled);
    const requests=()=>page.evaluate(()=>window.calls);
    await page.locator('#sc-query').fill('PMID:12345');
    await submit.click();
    await checks.locator('summary').click();
    await cite.locator('summary').click();
    await checks.evaluate(el=>window.savedCheck=el);
    await page.evaluate(()=>window.finishSource());
    await settle();
    assert.equal(await reports.locator('[data-sc-retry-source]').count(),2);
    await reports.locator('[data-sc-retry-source="pubmed"]').click();
    await settle();
    assert.deepEqual(await requests(),['europepmc','pubmed','openalex','pubmed']);
    assert(await checks.evaluate(el=>el===window.savedCheck && el.open),'publication checks retained on merge');
    assert(await cite.evaluate(el=>el.open),'citation remains open on merge');
    await page.locator('#sc-retry').click();
    await settle();
    assert.equal(await page.locator('#sc-retry').isVisible(),false);
    assert.equal(await page.locator('#sc-results article').count(),1);
    assert.equal((await requests()).length,5);
    await submit.click();
    await settle();
    assert.equal((await requests()).length,5);
    if (!(await reports.isVisible())) await page.locator('#sc-report-title').click();
    assert.match(await reports.innerText(),/复用来源缓存/);
    await page.locator('#sc-refresh-sources').click();
    await settle();
    assert.equal((await requests()).length,8);
    assert.equal(await page.locator('#sc-refresh-sources').isVisible(),false);
    await page.evaluate(()=>window.WBSearchPrivacy.setPublic(false));
    await submit.click();
    assert.equal((await requests()).length,8,'local-only mode does not contact sources');
    assert.equal(await page.locator('#sc-results article').count(),1);
    assert.deepEqual(errors,[]);
    console.log('PASS incremental rendering, scoped retry, cache refresh, local-only handoff',browser.version());
  }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
