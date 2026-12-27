const test = require('node:test');
const assert = require('node:assert/strict');
const {evaluate,query,sample,platforms}=require('../src/extensions/compute-readiness.js');

test('parses one observation per GPU and compares the free memory per device',()=>{
  const rows=evaluate(sample,'48');
  assert.deepEqual(rows.map(row=>[row.index,row.status]),[[0,'当前空闲达到门槛'],[1,'总显存不足']]);
  const two=evaluate('0, NVIDIA A800-SXM4-80GB, 81000, 30000\n1,NVIDIA A800-SXM4-80GB,81000,30000','48');
  assert.deepEqual(two.map(row=>row.status),['当前空闲不足','当前空闲不足']);
  assert.equal(evaluate(' 0 , NVIDIA A800 80GB PCIe , 81000 MiB , 49152 MiB \r\n','48')[0].status,'当前空闲达到门槛');
  assert.equal(evaluate('0,Tesla K40m,12288,512','0.5001')[0].status,'当前空闲不足');
});

test('distinguishes missing telemetry, unsupported devices and unprovided requirements',()=>{
  assert.ok(evaluate(sample).every(row=>row.status==='未设门槛'));
  for(const value of ['N/A','[N/A]','[Not Supported]']) {
    const row=evaluate('0,NVIDIA A800,81000,'+value,16)[0];
    assert.equal(row.status,'数据不足');
    assert.equal(row.free,null);
  }
  assert.equal(evaluate('0, NVIDIA A100, 40500, 0','1')[0].status,'当前空闲不足');
  assert.equal(evaluate('0,NVIDIA A800,N/A,40960','1')[0].status,'数据不足');
});

test('rejects duplicate indexes, mixed units, malformed numbers and full logs',()=>{
  const invalid=['','\n','NVIDIA-SMI 570.0','0, NVIDIA A800, 80 GiB, 78 GiB','0, NVIDIA A800, 0, 0',
    '0, NVIDIA A800, 3000, 3001','0, NVIDIA A800, 2048, -1','0, NVIDIA A800, 4096 MiB, 3.5 GiB',
    '0,NVIDIA <image>,8000,7500','0, NVIDIA A800, 2024, 2000, 1','0, NVIDIA A800, 2024, 2000\n00, NVIDIA A800, 2024, 2000',
    '0, NVIDIA A800, 2024, 2000\n'+' '.repeat(8192)];
  for (const raw of invalid) assert.throws(()=>evaluate(raw,'1'));
  for(const invalidNeed of ['0','-2','12GiB','NaN','3e1','Infinity','1.00222']) assert.throws(()=>evaluate(sample,invalidNeed));
});

test('platform descriptions keep distinct schedulers and only read-only examples',()=>{
  assert.equal(Object.keys(platforms).length,5);
  assert.ok(platforms.hzau.note.includes('待上线'));
  assert.deepEqual(platforms.donau.checks.map(x=>x[1]),['dqueue','djob']);
  assert.deepEqual(platforms.lsf.checks.map(x=>x[1]),['bjobs','bjobs -p']);
  assert.deepEqual(platforms.slurm.checks.map(x=>x[1]),['sinfo -s','squeue --me']);
  assert.equal(query,'nvidia-smi --query-gpu=index,name,memory.total,memory.free --format=csv,noheader,nounits');
  for (const p of Object.values(platforms)) {
    for(const [,href] of p.sources) assert.equal(new URL(href).protocol,'https:');
  }
});
