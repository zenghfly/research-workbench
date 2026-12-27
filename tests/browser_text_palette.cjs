const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');

async function run(){
  const browser=await chromium.launch({headless:true,channel:process.env.WORKBENCH_QA_BROWSER||'chrome'});
  const file=process.argv[2]||'build/index.html';
  const issues={};
  let total=0;
  try{
    const page=await browser.newPage({viewport:{width:1440,height:918},reducedMotion:'reduce'});
    await page.route('https://**/*',r=>r.abort());
    await page.goto(pathToFileURL(path.resolve(file)).href,{timeout:120000,waitUntil:'domcontentloaded'});
    const scan=async route=>{
      const {items,n}=await page.evaluate(()=>{
        let n=0;const items={};
        function check(color,el,pseudo=''){
          const channels=color.match(/[.\d]+/g);
          if(!color.startsWith('rgb')||!channels) return;
          const [r,g,b,a=1]=channels.map(Number);
          const green=g-r>=2 && g>=b-2 && g<220 && a>0;
          if(!green)return;
          const name='#'+[r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('');
          const label=[el.parentElement.id||el.parentElement.className?.baseVal||String(el.parentElement.className).slice(0,32),el.localName,el.id||el.getAttribute('class')||'',pseudo].filter(Boolean).join(' ');
          const row=items[name]||={n:0,examples:[]};row.n++;
          if(row.examples.length<4&&!row.examples.includes(label))row.examples.push(label);
        }
        for(const el of document.body.querySelectorAll('a,button,select,input,textarea,summary,svg text,svg tspan,*:not(svg *)')){
          if(!el.parentElement || !el.getClientRects().length || (!el.matches('input,select,textarea')&&![...el.childNodes].some(ch=>ch.nodeType===3 && ch.textContent.trim())))continue;
          const s=getComputedStyle(el);
          if(s.visibility!=='visible')continue;
          n++;
          check(el instanceof SVGElement ? s.fill : s.webkitTextFillColor||s.color,el);
          if(el.getAttribute('placeholder')) check(getComputedStyle(el,'::placeholder').color,el,'placeholder');
          if(el.matches('a,summary,h2,h3,h4,button,li'))for(const pseudo of ['::before','::after']){
            const deco=getComputedStyle(el,pseudo);
            if(!['none','normal','""'].includes(deco.content))check(deco.color,el,pseudo);
          }
        }
        return {items,n};
      });
      total+=n;
      for(const [key,r] of Object.entries(items)){
        const dst=issues[key]||={n:0,examples:[]};dst.n+=r.n;
        if(dst.examples.length<5)dst.examples.push(...r.examples.map(s=>route+' '+s));
      }
    };
    await page.locator('#workbench-password').waitFor({state:'visible'});
    await scan('login');
    await page.locator('#workbench-password').fill(process.env.WORKBENCH_QA_PASSWORD);
    await page.locator('#login-submit').click();
    await page.locator('#home').waitFor({state:'visible'});
    const ids=await page.locator('#result-manifest').evaluate(el=>JSON.parse(el.textContent).pages.map(p=>p.id));
    const paths=ids.concat(['skill-center/models','skill-center/models/review/bystander','skill-center/models/review/structure/codex','skill-center/models/review/ai/record','data-validation/compute-readiness']);
    for(const id of paths){
      await page.evaluate(id=>{location.hash='#'+id},id);
      await page.locator('main > section[data-panel][id="'+id.split('/')[0]+'"]').waitFor({state:'visible',timeout:7000});
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      await scan(id);
      if(id==='home'){
        await page.locator('#workbench-sidebar .edition-nav a[aria-current=page]').first().hover();
        await page.waitForTimeout(260);
        await scan('nav-hover');
        const black=await page.evaluate(()=>getComputedStyle(document.querySelector('#workbench-sidebar .edition-nav a[aria-current=page]')).color);
        assert.equal(black,'rgb(0, 0, 0)');
        await page.mouse.move(600,12);
      }
      if(process.env.WORKBENCH_QA_SHOTS && ['home','skill-center/models/review/bystander','data-validation/compute-readiness'].includes(id))await page.screenshot({path:path.join(process.env.WORKBENCH_QA_SHOTS,id.split('/').pop()+'-ink.jpg'),quality:83});
    }
    await page.locator('#edition-search-open').click();
    await page.locator('#edition-query').fill('A800');await page.locator('#edition-results a').first().waitFor();
    await scan('search');
    console.log('checked',total,'visible text instances across',paths.length,'routes plus login and search');
    if(process.env.WORKBENCH_QA_PALETTE) require('node:fs').writeFileSync(process.env.WORKBENCH_QA_PALETTE,JSON.stringify(issues,null,2));
    for(const [key,v] of Object.entries(issues))console.log(key,v.n,v.examples[0]);
    assert.equal(Object.keys(issues).length,0,'green screen text');
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
