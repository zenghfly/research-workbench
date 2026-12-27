// Exercise the published HTML through the actual login and evidence links.
// WORKBENCH_QA_BROWSER=chrome|msedge; optional WORKBENCH_QA_URL for a deployed test instance.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const base = '#credibility-audit/evidence-crosswalk';
const recordRoute = id => base + '/record/' + encodeURIComponent(id);
const first = 'response:prsim:0', second = 'response:prsim:1';

async function checkViewport(browser, entry, width) {
  const context = await browser.newContext({viewport:{width,height:width<600 ? 610 : 850},serviceWorkers:'block'});
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(entry,{waitUntil:'domcontentloaded',timeout:120000});
    await page.locator('#workbench-password').fill(process.env.WORKBENCH_QA_PASSWORD);
    await page.locator('#login-submit').click();
    await page.locator('#home').waitFor({state:'visible'});
    const root = page.locator('#evidence-crosswalk');
    const detail = root.locator('#ecw-detail');
    const status = root.locator('#ecw-count');
    const input = root.locator('#ecw-query');
    async function expectRoute(hash) {
      await page.waitForFunction(value=>location.hash===value, hash);
    }
    async function inspectRecord(id) {
      await expectRoute(recordRoute(id));
      await detail.waitFor({state:'visible'});
      await page.waitForFunction(id=>[...document.querySelectorAll('#ecw-detail .ecw-meta')].some(p=>p.textContent.split(' · ').includes(id)),id);
      return (await detail.innerText()).replace(/\s+/g,' ');
    }
    async function openRelation(label,id) {
      const group=detail.locator('details').filter({has:page.locator('summary',{hasText:label})}).first();
      await group.locator('summary').click();
      await group.locator('[data-ecw-record="'+id+'"]').click();
    }
    async function visibleLanding(selector,focused) {
      await page.waitForFunction(({selector,focused})=>{
        const node=document.querySelector(selector);
        if (!node || (focused && node!==document.activeElement)) return false;
        const box=node.getBoundingClientRect();
        const bar=document.getElementById('compact-toolbar').getBoundingClientRect();
        return box.height>0 && box.top>=bar.bottom-1 && box.bottom<=innerHeight+1;
      },{selector,focused},{timeout:3500});
    }

    // Landing and returning use visible controls; direct entry is tested separately.
    const sourceRoute='#atlas/exogenous-dose-evidence/mapk/0';
    await page.evaluate(hash=>{location.hash=hash;},sourceRoute);
    await page.locator('[data-ep-links] a[href="'+recordRoute('external:mapk:0')+'"]').click();
    assert.match(await inspectRecord('external:mapk:0'),/Fig\.?\s*1\s*A/i);
    await visibleLanding('#ecw-detail h4',false);
    await detail.getByRole('link',{name:'打开工作台原记录'}).click();
    await expectRoute(sourceRoute);
    await page.goBack();
    await inspectRecord('external:mapk:0');
    // Go up through the real panel, study and study-list breadcrumbs.
    for(let i=0;i<3;i++) await detail.locator('[data-ecw-back]').first().click();
    await expectRoute(base);
    await input.waitFor({state:'visible'});
    const all=await status.innerText();
    assert.match(all,/\d+/);

    await input.fill('no-such-evidence-zz81257');
    await page.waitForFunction(()=>!document.querySelector('#evidence-crosswalk [data-ecw-study]'));
    assert.match(await root.innerText(),/无匹配|未匹配|未找到|没有符合|没有匹配|暂无匹配/);
    // A global / historical link must still open even if the list has zero matches.
    await page.evaluate(hash=>{location.hash=hash;},recordRoute('external:mapk:0'));
    await inspectRecord('external:mapk:0');
    await detail.locator('[data-ecw-back]').first().click();
    await detail.locator('[data-ecw-record="external:mapk:0"]').waitFor({state:'visible'});
    await detail.locator('[data-ecw-back]').first().click();
    await detail.locator('[data-ecw-panel]').first().waitFor({state:'visible'});
    await detail.locator('[data-ecw-back]').first().click();
    await expectRoute(base);
    await detail.locator('.ecw-empty').waitFor({state:'visible'});
    assert.equal(await input.inputValue(),'no-such-evidence-zz81257');
    await root.locator('#ecw-reset').click();
    await root.locator('[data-ecw-study]').first().waitFor({state:'visible'});
    assert.equal(await input.inputValue(),'');
    await root.locator('#ecw-gap').selectOption('missing-asset');
    await page.waitForFunction(initial=>document.querySelector('#ecw-count').textContent.trim()!==initial,all.trim());
    assert((await root.locator('[data-ecw-study]').count())>0);
    await root.locator('#ecw-reset').click();

    await page.locator('#edition-search-open').click();
    await page.locator('#edition-query').fill('证据关联与资料缺口');
    await page.locator('#edition-results a[href="'+base+'"]').first().click();
    await expectRoute(base);
    await page.waitForFunction(()=>!document.querySelector('#edition-search-dialog').open);
    await input.fill('10.1038/s41467-023-43484-9');
    const study=root.locator('[data-ecw-study]').first();
    await study.waitFor({state:'visible'});
    const studyHash=await study.getAttribute('href');
    await study.click();
    await expectRoute(studyHash);
    const panel=root.locator('[data-ecw-panel]').filter({hasText:/Fig\.?\s*3\s*e/i}).first();
    await panel.waitFor({state:'visible'});
    const panelHash=await panel.getAttribute('href');
    await panel.click();
    await expectRoute(panelHash);
    const firstLink=root.locator('[data-ecw-record="'+first+'"]').first();
    await firstLink.click();
    let result=await inspectRecord(first);
    await visibleLanding('#ecw-detail h4',true);
    assert.match(result,/Fig\.?\s*3\s*e/i);
    assert.match(result,/4\s*h/i);
    assert.match(result,/独立.*(?:批次|原文)/);
    const auditRoute='#response-audit/audit-response-table/'+encodeURIComponent(first);
    await detail.getByRole('link',{name:'打开工作台原记录'}).click();
    await expectRoute(auditRoute);
    const sourceLink=page.locator('#audit-response-table a[href="'+recordRoute(first)+'"]').first();
    await sourceLink.waitFor({state:'visible'});
    const auditRow=sourceLink.locator('xpath=ancestor::tr');
    assert.match(await auditRow.innerText(),/4\s*h/i);
    const sourceNote=await page.evaluate(()=>{
      const raw=JSON.parse(document.getElementById('credibility-audit-data').textContent).cases
        .find(r=>r.key==='prsim' && r.index===0);
      const row=JSON.parse(document.getElementById('response-audit-data').textContent).rows
        .find(c=>c[1]===raw.key && c[0].includes(raw.title) && c[5]===raw.figure && c[6]===raw.sourceUrl);
      return {grade:raw.grade,note:raw.note,fields:row};
    });
    assert(sourceNote.fields && sourceNote.note && sourceNote.grade);
    const gradeCell=auditRow.locator('td').last();
    assert((await gradeCell.innerText()).includes(sourceNote.grade));
    assert((await gradeCell.innerText()).includes(sourceNote.note));
    assert.equal(await page.locator('#audit-response-table tbody tr:visible').count(),1);
    const downloadPromise=page.waitForEvent('download');
    await page.locator('#audit-response-export').click();
    const download=await downloadPromise;
    const csv=await fs.readFile(await download.path(),'utf8');
    const expected=[...sourceNote.fields,sourceNote.grade+' · '+sourceNote.note]
      .map(s=>'"'+String(s).replace(/"/g,'""')+'"').join(',');
    assert.equal(csv.slice(csv.indexOf('\r\n')+2),expected,'exported row and its registered grade/note');
    await download.delete();
    await sourceLink.click();
    await inspectRecord(first);
    await openRelation('共引同一面板',second);
    result=await inspectRecord(second);
    assert.match(result,/48\s*h/i);
    await page.goBack();
    await inspectRecord(first);
    await visibleLanding('#ecw-detail details[open] a[data-ecw-record="'+second+'"]',true);
    await detail.locator('[data-ecw-back]').first().click();
    await expectRoute(panelHash);
    await root.locator('[data-ecw-back]').first().click();
    await expectRoute(studyHash);

    await page.evaluate(hash=>{location.hash=hash;},recordRoute('external:mapk:0'));
    result=await inspectRecord('external:mapk:0');
    assert.match(result,/Fig\.?\s*1\s*A/i);
    // Distinct panels from the same article retain their different readouts.
    await openRelation('同一研究的其他图板','external:mapk:1');
    result=await inspectRecord('external:mapk:1');
    assert.match(result,/Fig\.?\s*1\s*B/i);
    assert.match(result,/凋亡|死亡/);

    const geometry=await page.evaluate(()=>{
      const r=document.querySelector('#evidence-crosswalk').getBoundingClientRect();
      return {width:innerWidth,doc:document.documentElement.scrollWidth,left:r.left,right:r.right};
    });
    assert(geometry.doc<=geometry.width+1 && geometry.right<=geometry.width+2 && geometry.left>=-1,JSON.stringify(geometry));
    await page.evaluate(hash=>{location.hash=hash;},recordRoute('unknown-fixture-zz81257'));
    await expectRoute(recordRoute('unknown-fixture-zz81257'));
    await page.waitForFunction(()=>/未收录|不存在|未找到|无法定位|没有找到|无法识别/.test(document.querySelector('#ecw-detail').textContent));
    assert.deepEqual(errors,[]);
    console.log('PASS',browser.version(),width+'px','evidence source/panel links, distinct conditions, gap filter, history, no match, unknown ID');
  } finally {await context.close();}
}

async function main(){
  assert(process.env.WORKBENCH_QA_PASSWORD,'Set WORKBENCH_QA_PASSWORD to test the normal login flow.');
  const entry=process.env.WORKBENCH_QA_URL || pathToFileURL(path.resolve(process.argv[2] || path.join(__dirname,'../build/index.html'))).href;
  const browser=await chromium.launch({headless:true,channel:process.env.WORKBENCH_QA_BROWSER || 'chrome'});
  try {
    for(const width of [1366,360]) await checkViewport(browser,entry,width);
  } finally {await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
