// Launch with the same Playwright dependency and browser channel as browser_models.cjs.
const path = require('node:path');

async function checkRecovery(page, root, releaseURL, password) {
  const check = (value, message) => { if (!value) throw Error(message); };
  const now = new Date().toISOString().slice(0,10);
  const day = now.split('-').map(Number);
  const counts = {epmc:0,crossref:0,hub:0};
  const epmcQueries = [];
  const errors = [];
  const pageError = error => errors.push(error.message);
  page.on('pageerror',pageError);
  let state = 'fail';
  let release = () => {};
  let started = () => {};
  let blocked = Promise.resolve();
  const hold = () => {
    state = 'hold';
    blocked = new Promise(resolve => { release = resolve; });
    return new Promise(resolve => { started = resolve; });
  };
  const adopted = (name,doi) => ({title:name+': a model for single-cell annotation',doi,
    abstract:'We introduce '+name+', a model for cell-type annotation.'});
  const cross = adopted('RiverScopeX','10.1234/river-scope-x');
  const recovered = adopted('RiverScopeY','10.1234/river-scope-y');
  const late = adopted('LateScopeQ','10.1234/test-late-scope-q');
  const scripts = ['legacy/scripts/0003-wb-optical-first-frame.js','legacy/scripts/0165-aasa-model-controller.js',
    'extensions/model-inventory.js','extensions/model-discovery.js','extensions/model-observatory.js'];
  const doc = '<!doctype html><html lang="zh"><meta charset="utf-8"><main id="skill-center"><div id="sc-view-models"></div></main>'+
    '<button id="sc-open-prompt" hidden></button><button id="sc-tab-models" hidden></button>'+
    '<script id="aasa-model-data" type="application/json">{"models":[],"prompts":[]}</script>'+
    scripts.map((_,i)=>'<script src="/asset/'+i+'"></script>').join('')+'</html>';
  const origin = 'http://model-recovery-'+Date.now()+'.test';
  await page.route(origin+'/**',async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/') return route.fulfill({contentType:'text/html; charset=utf-8',body:doc});
    const match=url.pathname.match(/^\/asset\/(\d+)$/);
    if(match && scripts[+match[1]]) return route.fulfill({contentType:'application/javascript',path:root+'/src/'+scripts[+match[1]]});
    return route.fulfill({status:404,body:''});
  });
  await page.route('https://**/*',async route=>{
    const url=new URL(route.request().url());
    if (url.hostname==='www.ebi.ac.uk' && url.pathname.endsWith('/rest/search')) {
      counts.epmc++;
      epmcQueries.push(url.searchParams.get('query'));
      const mode=state;
      if(mode === 'fail') return route.fulfill({status:503,json:{message:'fixture unavailable'}});
      if(mode === 'hold') { started(); await blocked; }
      const paper=mode==='hold'?late:recovered;
      try {
        return await route.fulfill({json:{resultList:{result:[{source:'MED',id:mode==='hold'?'22':'11',doi:paper.doi,
          firstPublicationDate:now,title:paper.title,abstractText:paper.abstract}]}}});
      } catch (err) {
        if(mode!=='hold') throw err;
      }
      return;
    }
    if(url.hostname==='api.crossref.org' && url.pathname==='/works') {
      counts.crossref++;
      return route.fulfill({json:{message:{items:[{DOI:cross.doi,title:[cross.title],abstract:cross.abstract,
        published:{'date-parts':[day]},type:'journal-article'}]}}});
    }
    if(url.hostname==='huggingface.co' && url.pathname==='/api/models') {
      counts.hub++;return route.fulfill({json:[]});
    }
    return route.abort();
  });
  try {
    if (releaseURL) {
      await page.goto(releaseURL,{waitUntil:'domcontentloaded',timeout:120000});
      const login=page.locator('#workbench-password');
      if (await login.isVisible()) {
        check(password,'Set WORKBENCH_QA_PASSWORD for the full workbench test.');
        await login.fill(password);
        await page.locator('#login-submit').click();
      }
      await page.locator('#home a[href="#skill-center/models/observatory"]').first().click({timeout:40000});
    } else await page.goto(origin+'/#skill-center/models/observatory',{waitUntil:'load'});
    const panel=page.locator('#wb-model-observatory');
    const summary=panel.locator('.wbmo-report > summary');
    const report=panel.locator('.wbmo-report');
    const row=name=>report.locator('li').filter({hasText:name}).first();
    const refresh=panel.getByRole('button',{name:'立即刷新',exact:true});
    const toggle=panel.locator('[data-wb-privacy-toggle]');
    const retry=panel.locator('[data-wbmo-retry="Europe PMC"]');
    const filters=panel.locator('.wbmo-filters');
    const keyword=filters.locator('input[type=search]');
    const source=filters.locator('select');
    const hasTask=filters.locator('input[type=checkbox]');
    const card=name=>panel.locator('.wbmo-card').filter({has:page.getByRole('heading',{name,exact:true})});
    await panel.locator('.wb-search-privacy > summary').click();
    await toggle.click();
    await refresh.click();
    await card('RiverScopeX').waitFor();
    await summary.click();
    await retry.waitFor();
    check((await retry.innerText()).includes('Europe PMC'),'Failed source retry must be labelled.');
    check(/失败/.test(await row('Europe PMC').innerText()),'Missing failed source report.');
    check(/成功/.test(await row('Crossref').innerText()),'Previously successful source is missing.');
    check(counts.epmc>0 && counts.crossref>0 && counts.hub>0,'Initial scan did not check all sources: '+JSON.stringify(counts));
    const manual=row('Europe PMC').locator('a[href^="https://europepmc.org/search?"]');
    check(await manual.isVisible(),'No browser fallback was offered for the failed source.');
    check(new URL(await manual.getAttribute('href')).searchParams.get('query')===epmcQueries[0],'Fallback lost the query date range.');
    const successfulCounts={...counts};
    await keyword.fill('RiverScopeX');
    await source.selectOption('Crossref');
    await hasTask.check();
    await card('RiverScopeX').waitFor();
    await row('Crossref').locator('details > summary').first().click();
    await card('RiverScopeX').locator('details > summary').click();
    state='ok';
    await retry.click();
    await retry.waitFor({state:'hidden'});
    await page.waitForFunction(()=>[...document.querySelectorAll('.wbmo-report li')].some(el=>/Europe PMC.*读取成功/.test(el.textContent)));
    check(counts.epmc===successfulCounts.epmc+1 && counts.crossref===successfulCounts.crossref && counts.hub===successfulCounts.hub,'Targeted retry counts '+JSON.stringify({before:successfulCounts,after:counts}));
    check(epmcQueries.at(-1)===epmcQueries.at(-2),'Retry changed the query window.');
    check(await keyword.inputValue()==='RiverScopeX' && await source.inputValue()==='Crossref' && await hasTask.isChecked(),'Recovery lost a user filter.');
    check(await report.evaluate(el=>el.open) && await row('Crossref').locator('details').first().evaluate(el=>el.open),'Recovery collapsed source details.');
    check(await card('RiverScopeX').locator('details').evaluate(el=>el.open),'Recovery collapsed the open evidence card.');
    await source.selectOption('');await keyword.fill('');
    await card('RiverScopeX').waitFor();await card('RiverScopeY').waitFor();
    check(await panel.locator('.wbmo-card').count()===2,'Unexpected duplicate or missing records after merging.');

    state='fail';
    await refresh.click();await retry.waitFor();
    const stopped=hold();
    await retry.click();await stopped;
    await panel.getByRole('button',{name:'停止模型发现'}).click();
    release();
    await retry.waitFor();
    check((await panel.locator('.wbmo-status').innerText()).includes('已停止'),'Manual cancellation missing');
    check((await row('Europe PMC').innerText()).includes('中止'),'Can retry interrupted source');
    check((await row('Crossref').innerText()).includes('读取成功'),'Previously acquired source was lost');
    check(await card('LateScopeQ').count()===0,'Late candidate after manual stop');
    const pending=hold();
    await retry.click();await pending;
    await keyword.fill('LateScopeQ');
    await toggle.click();
    check((await panel.locator('.wbmo-status').innerText()).includes('仅本地'),'Privacy cancellation has no visible feedback.');
    release();
    await page.waitForFunction(()=>document.querySelector('.wbmo-heading button')?.textContent==='立即刷新');
    check((await keyword.inputValue())==='LateScopeQ' && await card('LateScopeQ').count()===0,'Cancelled candidates entered the changed query.');
    await keyword.fill('');await card('RiverScopeX').waitFor();await card('RiverScopeY').waitFor();
    check(await page.evaluate(()=>!(localStorage.getItem('wb-model-observatory/v1')||'').includes('LateScopeQ')),'Cancelled results were persisted.');

    await toggle.click();
    state='fail';
    await refresh.click();await retry.waitFor();
    const leaving=hold();
    await retry.click();await leaving;
    await page.evaluate(()=>{location.hash='home';});
    await page.waitForFunction(()=>location.hash==='#home');
    release();
    await page.evaluate(()=>{location.hash='skill-center/models/observatory';});
    await card('RiverScopeX').waitFor();
    check(await card('LateScopeQ').count()===0,'Late results became visible after route re-entry.');
    if (!releaseURL) {
      await page.evaluate(()=>{
        window.WBSearchPrivacy.setPublic(false);
        const key='wb-model-observatory/v1';
        const cache=JSON.parse(localStorage.getItem(key));
        cache.items.push(null,{name:'Broken',sources:[null]},false);
        cache.items[0].uses={};
        cache.items[0].id=7;
        cache.items[0].sources.push(null);
        delete cache.items[0].seenAt;
        cache.sources.push(null);
        cache.sources[0].checks=[null,{url:'https://example.test',attempts:[null]}];
        localStorage.setItem(key,JSON.stringify(cache));
      });
      await page.reload({waitUntil:'load'});
      await card('RiverScopeX').waitFor();
      await card('RiverScopeY').waitFor();
      check(await panel.locator('.wbmo-card').count()===2,'Malformed cache contaminated valid records');
      await keyword.fill('ZeroMatch');
      await filters.getByRole('button',{name:'清除筛选'}).click();
      check(await panel.locator('.wbmo-card').count()===2,'Clear filters lost valid records');
    }
    check(errors.length===0,'Browser errors: '+errors.join(' / '));
    return {scenarios:['partial results','failed-source-only retry','retained filters and details','manual stop and interrupted-source retry','late responses after privacy and route cancellation'],counts};
  } finally {
    release();
    await page.unrouteAll({behavior:'wait'});
    page.off('pageerror',pageError);
  }
}

module.exports={checkRecovery};
if(require.main===module) {
  (async()=>{
    const {chromium}=require('playwright');
    const channel=process.env.WORKBENCH_QA_BROWSER;
    const browser=await chromium.launch(channel?{channel}:{});
    try {
      const url=process.argv[2] ? require('node:url').pathToFileURL(path.resolve(process.argv[2])).href : '';
      const result=await checkRecovery(await browser.newPage(),path.resolve(__dirname,'..').replace(/\\/g,'/'),url,process.env.WORKBENCH_QA_PASSWORD);
      console.log('PASS model discovery source recovery',JSON.stringify(result));
    } finally {await browser.close();}
  })().catch(err=>{console.error(err);process.exitCode=1;});
}

