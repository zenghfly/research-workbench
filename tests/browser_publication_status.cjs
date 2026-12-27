// Standalone Chromium fixture for the real search form, status messages and review queue.
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'../src/legacy');
async function run(){
  const browser=await chromium.launch({headless:true,channel:process.env.WORKBENCH_QA_BROWSER||'chrome'});
  try {
    const page=await browser.newPage();
    const errors=[];
    page.setDefaultTimeout(4000);
    page.on('pageerror',e=>errors.push(e.stack||e.message));
    const template=fs.readFileSync(path.join(root,'index.template.html'),'utf8');
    const from=template.indexOf('<section id="skill-center"');
    const to=template.indexOf('</section>',template.indexOf('id="sc-feedback"',from));
    assert(from!==-1 && to>from);
    const body=template.slice(from,to+10).replace('data-panel hidden','data-panel');
    const fixture='https://example.invalid/';
    await page.route('**/*',r=>r.request().url()===fixture ? r.fulfill({contentType:'text/html; charset=utf-8',body:
      '<!doctype html>'+body+'<script id="wb-skill-catalog" type="application/json">[]</script><button id="sc-from-global"></button><details id="sc-joint-proof"><div id="sc-joint-comparisons"></div></details>'}) : r.abort());
    await page.goto(fixture);
    await page.evaluate(()=>{
      window.WBLocalEvidence={search:()=>null,render:()=>{},records:()=>[]};
      window.WBSearchPrivacy={isPublic:true,requirePublic(){},controls:()=>document.createElement('span'),fetch:async url=>{
        const base={title:['Microscopy in cultured cells'],abstract:'Increased reporter activity was associated with cell viability.'};
        const notice={...base,DOI:'10.1234/notice','update-to':[{DOI:'10.1234/original',type:'retraction'}]};
        const preprint={...base,DOI:'10.1234/pre',type:'posted-content',relation:{'is-preprint-of':[{id:'10.1234/final','id-type':'doi'}]}};
        return Response.json({message:new URL(url).pathname==='/works'?{items:[notice,preprint]}:notice});
      }};
    });
    for(const name of ['0159-wb-skill-sources','0161-wb-project-search-filter','0162-wb-extra-sources','0163-wb-online-search','0166-wb-publication-checks','0168-wb-skill-controller']){
      await page.addScriptTag({path:path.join(root,'scripts',name+'.js')});
    }
    assert.deepEqual(errors,[]);
    const form=page.locator('#sc-query');
    const runSearch=async query=>{
      await form.fill(query);
      await page.locator('#sc-submit').click();
      await page.waitForFunction(()=>!document.getElementById('sc-submit').disabled);
      assert.deepEqual(errors,[]);
    };
    await page.locator('#sc-provider').selectOption('crossref');
    await runSearch('microscopy');
    const held=page.locator('#sc-publication-alerts');
    const results=page.locator('#sc-results');
    assert.equal(await results.locator('article').count(),1);
    assert.match(await results.innerText(),/预印本/);
    assert(await results.locator('a[href="https://doi.org/10.1234/final"]').isVisible());
    assert.match(await results.locator('textarea').inputValue(),/预印本/);
    await held.locator('summary').click();
    assert.match(await held.innerText(),/撤稿或撤回通知/);
    assert(await held.locator('a[href="https://doi.org/10.1234/original"]').isVisible());
    await results.getByText('加入核查清单').click();
    await page.locator('#sc-tab-queue').click();
    assert.match(await page.locator('#sc-queue').innerText(),/预印本/);
    await page.locator('#sc-tab-search').click();
    await runSearch('10.1234/notice');
    assert(!(await held.isVisible()));
    assert.match(await results.innerText(),/撤稿或撤回通知/);
    assert.match(await results.locator('textarea').inputValue(),/撤稿或撤回通知/);
    assert.deepEqual(errors,[]);
    console.log('PASS publication alerts, related DOIs, exact lookup, citation and review queue',browser.version());
  } finally { await browser.close(); }
}
run().catch(err=>{console.error(err);process.exitCode=1;});
