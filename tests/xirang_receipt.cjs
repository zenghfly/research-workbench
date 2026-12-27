(function(){
  'use strict';
  const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
  const {spawnSync}=require('node:child_process'),{test}=require('node:test');
  globalThis.crypto ||= require('node:crypto').webcrypto;
  const stage=require('../src/extensions/xirang-receipt.js');
  const python=process.env.PYTHON||(process.platform==='win32'?'python':'python3');
  const run=(args,cwd)=>spawnSync(python,args,{cwd,encoding:'utf8',env:{...process.env,PYTHONIOENCODING:'utf-8'}});
  const actual=run(['-c','import platform;print(platform.python_version())']).stdout.trim();
  test('browser tar.gz → actual Python CPU run → receipt and output check, rejects tampering and mismatched jobs',async t=>{
    const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'wb-xirang-'));
    t.after(()=>fs.rm(tmp,{recursive:true,force:true}));
    const pack=await stage.build({mode:'cpu',python:actual});
    const archive=await stage.tarGz(pack.files,'job');
    await fs.writeFile(path.join(tmp,'job.tar.gz'),new Uint8Array(await archive.arrayBuffer()));
    const unpack=run(['-c',"import tarfile, pathlib; t=tarfile.open('job.tar.gz'); assert all(x.isfile() and x.name.startswith('job/') and len(pathlib.PurePosixPath(x.name).parts)==2 for x in t); t.extractall()"],tmp);
    assert.equal(unpack.status,0,unpack.stderr);
    const folder=path.join(tmp,'job');
    const normal=run(['verify_and_pack.py'],folder);assert.equal(normal.status,0,normal.stderr);
    async function readRun(line){
      const resultDir=line.split(/\r?\n/)[0].match(/^(.*\.tar\.gz) /)[1];
      return stage.readResults(new Blob([await fs.readFile(resultDir)]));
    }
    const files=await readRun(normal.stdout);const receipt=await stage.verify(pack.raw,files);assert.equal(receipt.exit_code,0);assert.equal(receipt.gpu_model,null);
    await assert.rejects(()=>stage.verify(pack.raw,{...files,'output.csv':new TextEncoder().encode('wrong')}),/输出/);
    const other=await stage.build({mode:'cpu',python:actual});await assert.rejects(()=>stage.verify(other.raw,files),/编号|指纹/);
    const inputPath=path.join(folder,'input_data.csv');await fs.appendFile(inputPath,'edit\n');
    const broken=run(['verify_and_pack.py'],folder);assert.equal(broken.status,1);const fail=await readRun(broken.stdout);await assert.rejects(()=>stage.verify(pack.raw,fail),/输入/);
    assert.equal(fail['output.csv'],undefined);
    const wrongGpu=await stage.build({mode:'cuda',python:'3.0.0',torch:'2.5.1',cuda:'12.4'});
    for(const [name,content] of Object.entries(wrongGpu.files))await fs.writeFile(path.join(folder,name),content);
    const rejected=run(['verify_and_pack.py'],folder);assert.equal(rejected.status,1);
    const failedReceipt=await stage.verify(wrongGpu.raw,await readRun(rejected.stdout));assert.equal(failedReceipt.gpu_model,null);assert.equal(failedReceipt.exit_code,1);
  });
  test('rejects path-like names and oversized result data',async()=>{
    await assert.rejects(async()=>stage.readResults(await stage.tarGz({'../result_receipt.json':'{}'})),/非预期/);
    await assert.rejects(async()=>stage.readResults(await stage.tarGz({'output.csv':'a'.repeat(550000)})),/上限/);
  });
})();
