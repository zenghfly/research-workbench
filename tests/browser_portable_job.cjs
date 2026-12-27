const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const check=async function(original,url,password){
 const context=await original.context().browser().newContext({viewport:{width:1366,height:900},acceptDownloads:true});
 try{
   const page=await context.newPage();page.setDefaultTimeout(8000);const errors=[];
   page.on('pageerror',e=>errors.push(e.message));await context.route(/^https?:\/\//,r=>r.abort());
   await page.goto(url,{waitUntil:'domcontentloaded',timeout:100000});
   await page.locator('#workbench-password').fill(password);
   await page.locator('#login-submit').click();await page.locator('#home').waitFor({state:'visible'});
   await page.evaluate(()=>{location.hash='source-studio';});
   await page.locator('#re-new').click();await page.locator('#re-name').fill('独立质检文献');
   await page.locator('#re-new-note').click();await page.locator('#re-label').fill('选区 A');
   await page.locator('#re-excerpt').fill('初始记录');
   await page.getByRole('button',{name:'草稿迁移',exact:true}).filter({visible:true}).first().click();
   const panel=page.locator('#wb-portable-draft');await panel.waitFor({state:'visible'});
   let d=page.waitForEvent('download');await panel.getByRole('button',{name:'导出草稿文件'}).click();
   const exported=await d,name=exported.suggestedFilename(),path=await exported.path();
   await panel.getByRole('button',{name:'确认文件已保存'}).click();
   await page.waitForFunction(()=>document.querySelector('.wb-draft-badge').hidden);
   await page.evaluate(()=>{location.hash='source-studio';});await page.locator('#re-excerpt').fill('本地改动');
   await page.getByRole('button',{name:'草稿迁移',exact:true}).filter({visible:true}).first().click();
   await panel.locator('input[type=file]').setInputFiles(path);
   const field=panel.locator('fieldset');await field.waitFor();
   const conflict=await field.innerText();await field.locator('select').selectOption('file');await panel.getByRole('button',{name:'确认合并'}).click();
   await page.waitForFunction(()=>document.querySelector('#wb-portable-draft [role=status]').textContent.includes('已按所选'));
   await page.evaluate(()=>{location.hash='source-studio';});
   const restored=await page.locator('#re-excerpt').inputValue();if(restored!=='初始记录')throw Error('annotation not restored');
   await page.evaluate(()=>{location.hash='data-validation/xirang-code';});
   const hpc=page.locator('#wb-xirang-stage1');await hpc.waitFor({state:'visible'});
   const py=hpc.getByLabel('Python 完整版本');await py.fill('3.11.9');
   d=page.waitForEvent('download');await hpc.getByRole('button',{name:'下载模拟作业包'}).click();const tar=await d;
   const packName=tar.suggestedFilename();if(!packName.startsWith('wb_job_'))throw Error('missing job download');
   await hpc.getByLabel('执行方式').selectOption('cuda');await hpc.getByLabel('PyTorch 版本').waitFor({state:'visible'});
   return {browser:original.context().browser().version(),name,conflict:conflict.slice(0,100),restored,packName,errors};
 }finally{await context.close();}
};
(async()=>{
 const fs=require('node:fs/promises');
 const base=process.env.WORKBENCH_QA_TEMP||require('node:os').tmpdir();
 const downloadsPath=await fs.mkdtemp(path.join(base,'wb-downloads-'));
 const browser=await chromium.launch({channel:process.env.WORKBENCH_QA_BROWSER||'chrome',headless:true,downloadsPath});
 try {
   const context=await browser.newContext();
   const page=await context.newPage();
   const filename=process.argv[2]||path.join(__dirname,'../build/index.html');
   const result=await check(page,pathToFileURL(path.resolve(filename)).href,process.env.WORKBENCH_QA_PASSWORD);
   if(result.errors.length)throw Error(result.errors.join(' / '));
   console.log('PASS',JSON.stringify(result));
 } finally {await browser.close();await fs.rm(downloadsPath,{recursive:true,force:true});}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
