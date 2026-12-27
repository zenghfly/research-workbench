// Synthetic browser checks. All external requests are blocked in this test.
const assert = require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {chromium}=require('playwright');
const file=process.argv[2] || 'build/index.html';
const base='#skill-center/models/review/';
async function main(){
  const browser=await chromium.launch({headless:true,channel:process.env.WORKBENCH_QA_BROWSER||'chrome'});
  const failures=[],requests=[];
  try{
    const page=await browser.newPage({viewport:{width:1400,height:942},reducedMotion:'reduce'});
    const take=async name=>{
      if(process.env.WORKBENCH_QA_SHOTS) await page.screenshot({path:path.join(process.env.WORKBENCH_QA_SHOTS,name+'.jpg'),quality:78});
    };
    page.setDefaultTimeout(7000);
    page.on('pageerror',e=>failures.push(e.message));
    await page.route('https://**/*',route=>{requests.push(new URL(route.request().url()).hostname);return route.abort();});
    await page.goto(process.env.WORKBENCH_QA_URL||pathToFileURL(path.resolve(file)).href,{waitUntil:'domcontentloaded',timeout:90000});
    await page.locator('#workbench-password').fill(process.env.WORKBENCH_QA_PASSWORD);
    await page.locator('#login-submit').click();
    await page.locator('#home').waitFor({state:'visible'});
    const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    async function jump(hash){
      await page.evaluate(v=>location.hash=v,hash);await settle();
    }
    const scope=page.locator('#apr-panel');
    await page.locator('#home [data-review-entry=goal]').click();
    await scope.waitFor({state:'visible'});
    await page.locator('#apr-topic').selectOption('bystander');
    await page.waitForFunction(()=>document.querySelector('#apr-ref-bystander[open]'));
    await settle();await take('review');
    assert(await page.locator('#apr-ref-bystander [data-publication-checks]').count());
    await scope.locator('.apr-tabs a').nth(1).click();
    const out=page.locator('#apr-output');
    await out.waitFor({state:'visible'});
    await page.locator('#apr-subject').fill('示例研究 <text>');
    await take('ai');
    for(const id of ['claude','gemini','codex','gpt']){
      await scope.locator('a[href$="/'+id+'"]').first().click();
      await settle();
      assert.match(await out.inputValue(),/示例研究 <text>/);
      assert.match(await out.inputValue(),/10.1073\/pnas.93.5.1831/);
    }
    await scope.locator('.apr-tabs a').last().click();
    await scope.locator('.apr-row select').first().selectOption('存在反例');
    await scope.locator('.apr-row textarea').first().fill('PMID 9135011 · 示例');
    await jump(base+'active');await jump(base+'bystander/record');
    assert.equal(await scope.locator('.apr-row textarea').first().inputValue(),'PMID 9135011 · 示例');
    if(process.env.WORKBENCH_QA_DOWNLOAD==='1'){
      const download=page.waitForEvent('download');
      await scope.getByText('导出本主题 Markdown',{exact:true}).click();
      const file=await download;
      const md=await require('node:fs/promises').readFile(await file.path(),'utf8');
      assert.match(md,/存在反例/);assert.match(md,/PMID 9135011 · 示例/);
      assert.match(md,/示例研究 &lt;text&gt;/);
      assert.match(md,/10.1073\/pnas.93.5.1831/);
      console.log('PASS Markdown export');
    }
    await page.locator('#edition-search-open').click();
    const input=page.locator('#edition-query');
    const results=page.locator('#edition-results a');
    for(const [val,expected] of [['RFD4','#skill-center/models/catalog/RFD4-Proteina'],['Claude',base+'ai/claude'],['A800','#data-validation/compute-readiness'],['旁观者效应',base+'bystander'],['PMID:9135011',base+'bystander/ref-protect'],['10.1042/BCJ20260137',base+'active/ref-active']]){
      await input.fill(val);await settle();
      assert(await results.evaluateAll(ls=>ls.map(l=>l.hash)).then(paths=>paths.includes(expected)),val+' '+await results.first().getAttribute('href'));
    }
    await page.locator('#edition-results a[href$="/active/ref-active"]').first().click();
    const active=page.locator('#apr-ref-active');
    await active.locator('button').first().waitFor({state:'visible'});
    await active.getByText('带入科研检索',{exact:true}).click();
    assert.equal(await page.locator('#sc-query').inputValue(),'PMID:42257422');
    await page.locator('#sc-query').fill('旁观者效应');await settle();
    assert(await page.locator('#apr-suggestions a[href$="/bystander"]').isVisible());
    await jump('#data-validation/compute-readiness');
    await page.locator('#cr-platform').waitFor({state:'visible'});
    await page.locator('#compute-readiness').getByRole('button',{name:'查看模拟示例'}).click();
    await take('compute');
    assert.equal(await page.locator('#cr-devices').inputValue(),'');
    assert.match(await page.locator('#compute-readiness tbody').innerText(),/A800/);
    const ids=await page.evaluate(()=>WBReviewLibrary.topics.map(t=>t.id));
    assert.equal(ids.length,10);
    for(const width of [360,1024,1366]){
      await page.setViewportSize({width,height:820});
      for(const id of ids) {
        await jump(base+id);
        assert.equal(await page.locator('#apr-topic').inputValue(),id);
        assert(await scope.locator('.apr-sources > details').count()>=3);
        const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
        assert(overflow<2,id+' overflow '+overflow+' at '+width);
      }
      if(width===360){
        await jump(base+'active');await take('mobile');
        await jump(base+'models/codex');await take('tools-mobile');
        await jump('#data-validation/compute-readiness');await take('device-mobile');
      }
    }
    assert.deepEqual(failures,[]);
    assert.deepEqual(requests,[]);
    console.log('PASS',browser.version(),'10 topics, 4 assistants, local-only, ID handoff, risk notes, GPU sample and responsive layout.');
  }catch(e){console.error(e);process.exitCode=1;}finally{await browser.close();}
}
main().catch(err=>{console.error(err);process.exitCode=1;});