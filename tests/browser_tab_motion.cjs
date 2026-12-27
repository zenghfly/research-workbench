'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

async function main() {
  const browser = await chromium.launch({channel:process.env.WORKBENCH_QA_BROWSER || 'chrome'});
  try {
    const context = await browser.newContext({viewport:{width:940,height:750}});
    await context.route('https://**/*',r=>r.abort());
    await context.addInitScript(()=>{
      if (window.top!==window) return;
      localStorage.setItem('wb-skill-review-01',JSON.stringify([{record:{title:'UI fixture',url:'https://example.org/fixture'},
        state:'待核查',locator:'p. 1',claim:'Fixture',assessment:'',comparisons:[]}]));
    });
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(process.argv[2])).href,{waitUntil:'domcontentloaded',timeout:90000});
    await page.locator('#workbench-password').fill(process.env.WORKBENCH_QA_PASSWORD);
    await page.locator('#login-submit').click();
    await page.locator('#home a[href="#skill-center/models/observatory"]').first().click();
    await page.waitForFunction(()=>document.activeElement?.id==='wbmo-title');
    const tabs=page.locator('#skill-center');
    async function checkIndicators() {
      for(const name of ['search','queue','catalog','models']) {
        await tabs.locator('#sc-tab-'+name).click();
        await page.waitForFunction(()=>{
          const strip=document.querySelector('#skill-center .sc-tabs');
          const selected=strip.querySelector('[aria-selected="true"]');
          const style=getComputedStyle(strip,'::before');
          const box=strip.getBoundingClientRect();
          const highlightLeft=box.left+strip.clientLeft+parseFloat(style.left)+new DOMMatrixReadOnly(style.transform).m41;
          const label=selected.getBoundingClientRect();
          const top=strip.firstElementChild.getBoundingClientRect().top;
          return style.content!=='none' && style.visibility!=='hidden' &&
            Math.abs(label.top-top)<2 && Math.abs(highlightLeft-label.left)<2 && Math.abs(parseFloat(style.width)-label.width)<2;
        },{},{timeout:3500});
      }
    }
    await checkIndicators();
    await page.setViewportSize({width:390,height:844});
    await checkIndicators();
    await page.setViewportSize({width:940,height:750});
    await tabs.locator('#sc-tab-queue').click();
    const card=tabs.locator('#sc-queue .sc-record').first();
    await card.waitFor();
    await card.locator('details').first().evaluate(el=>{el.open=true;});
    const first=await card.elementHandle();
    await tabs.locator('#sc-tab-catalog').click();
    await tabs.locator('#sc-tab-catalog').press('ArrowLeft');
    assert.equal(await first.evaluate(el=>el===document.querySelector('#sc-queue .sc-record')),true);
    assert.equal(await card.locator('details').first().evaluate(el=>el.open),true);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'sc-tab-queue');
    const mutations=await tabs.evaluate(async root=>{
      const entries=[];
      const observer=new MutationObserver(records=>entries.push(...records));
      observer.observe(root,{subtree:true,attributes:true,attributeFilter:['aria-selected','hidden']});
      root.querySelector('#sc-tab-queue').click();
      await Promise.resolve();
      observer.disconnect();
      return entries.length;
    });
    assert.equal(mutations,0);
    await tabs.locator('#sc-tab-models').click();
    await page.locator('#aasa-model-filter').fill('AFK');
    await tabs.locator('#sc-tab-search').click();
    await tabs.locator('#sc-tab-models').click();
    assert.deepEqual(await page.locator('#aasa-model-list h4').allTextContents(),['AlphaFold Kinome']);
    await page.evaluate(()=>{location.hash='#erk/erk-node-maps';});
    const map=page.locator('#erk-node-maps');
    await map.waitFor();
    const hash=await map.locator('[data-nm-view] svg').elementHandle();
    const notes=await map.locator('[data-nm-notes] h4').elementHandle();
    await map.locator('[data-nm-node]').dispatchEvent('change');
    assert.equal(await notes.evaluate(el=>el.isConnected),true);
    await map.locator('[data-nm-next]').click();
    assert.equal(await hash.evaluate(el=>el.isConnected),true);
    assert.equal(await notes.evaluate(el=>el.isConnected),false);
    assert.deepEqual(errors,[]);
    console.log('PASS keyboard tabs, no-op activation, retained queue DOM and disclosures, model filter, explicit model anchor and ERK node switching.');
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
