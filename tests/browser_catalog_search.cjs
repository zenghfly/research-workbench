const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');

async function measure(browser,file,updated) {
  const page=await browser.newPage({viewport:{width:1366,height:850}});
  try {
    await page.goto(pathToFileURL(path.resolve(file)).href,{waitUntil:'domcontentloaded',timeout:120000});
    await page.locator('#workbench-password').fill(process.env.WORKBENCH_QA_PASSWORD);
    await page.locator('#login-submit').click();
    await page.locator('#home').waitFor({state:'visible'});
    await page.locator('#edition-search-open').click();
    const input=page.locator('#edition-query');
    const results=page.locator('#edition-results a');
    async function count(query) {
      await input.fill(query);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      return results.count();
    }
    const complete=await count('PMID:40118060');
    const partial=await count('PMID 4011806');
    const dots=await count('!!!');
    if(updated) {
      assert.equal(await count('AlphaFold Kinome'),1,'Kinome is indexed by its public name');
      assert.equal(await results.first().getAttribute('href'),'#skill-center/models/observatory');
      assert.equal(await count('AFK'),1,'registered model alias');
      assert.equal(await results.first().getAttribute('href'),'#skill-center/models/observatory');
      for (const term of ['AF3','AlphaFold 3','AlphaFold3']) {
        assert(await count(term)>0,term);
        assert.equal(await results.first().getAttribute('href'),'#skill-center/models/catalog/AlphaFold%203');
      }
      assert(await count('RFdiffusion3')>0,'a catalogue name present only in model metadata');
      assert.match(await results.first().getAttribute('href'),/^#skill-center\/models\/catalog\//,'catalogue deep link');
      const refs=await page.evaluate(()=>['doi','pmid','pmcid'].map(kind=>{
        const work=window.WBEvidenceCrosswalk.get().works.find(row=>row[kind]);
        return work && {query:kind.toUpperCase()+':'+work[kind],href:window.WBEvidenceCrosswalkUI.href('study',work.id)};
      }).filter(Boolean));
      assert(refs.length>=2,'multiple identifier namespaces are available');
      for(const {query,href} of refs) {
        assert(await count(query)>0,query);
        assert.equal(await results.first().getAttribute('href'),href);
      }
      const pmid=refs.find(item=>item.query.startsWith('PMID:'));
      if (pmid) {
        for (const term of [pmid.query.slice(5),'帮我查询'+pmid.query+'的图板']) {
          assert(await count(term)>0,term);
          assert.equal(await results.first().getAttribute('href'),pmid.href);
        }
      }
      for(const id of ['response:gcv:0','external:mapk:0']) {
        assert.equal(await count(id.toUpperCase()),1,'known evidence record ID');
        assert.equal(await results.first().getAttribute('href'),'#credibility-audit/evidence-crosswalk/record/'+encodeURIComponent(id));
      }
      assert.equal(await count('response:gcv:999999'),0,'an unknown stable ID is not a topic match');
      assert.equal(await count('response:gcv:'),0,'a partial stable ID is not an exact record');
    }
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{location.hash='#library';});
    await page.locator('#ol-query').fill('2010 Culler');
    const fileMatches=await page.locator('#ol-list a').count();
    if(updated) {
      assert(complete>0,'full ID');
      assert.equal(partial,0,'partial PMID');
      assert.equal(dots,0,'punctuation only');
      assert(fileMatches>0,'unordered file terms');
      const check=await page.evaluate(()=>{
        const result=window.WBLocalEvidence.search('PMID:40118060','all');
        const panel=document.createElement('details');
        window.WBLocalEvidence.render(panel,result,'PMID:40118060',false);
        const select=panel.querySelector('select');
        if(!select || select.options.length<2) return false;
        select.selectedIndex=1;select.dispatchEvent(new Event('change'));
        return !!panel.querySelector('p[aria-live]')?.textContent.includes('图板记录');
      });
      assert(check,'local evidence facet');
    }
    console.log(JSON.stringify({file,fullPmidVisible:complete,partialPmidVisible:partial,punctuationVisible:dots,reorderedFileMatches:fileMatches}));
  } finally {await page.close();}
}
(async()=>{
  const browser=await chromium.launch({headless:true,channel:process.env.WORKBENCH_QA_BROWSER||'chrome'});
  try {
    if(process.argv[3]) await measure(browser,process.argv[3],false);
    await measure(browser,process.argv[2]||'build/index.html',true);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

