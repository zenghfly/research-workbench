(function xirangStageOne(runner){
  'use strict';
  const encoder=new TextEncoder();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  const input='sample_id,batch_id,value,unit,data_origin\ns1,A,0,a.u.,synthetic\ns2,A,1.5,a.u.,synthetic\ns3,B,-2,a.u.,synthetic\ns4,B,4,a.u.,synthetic\n';
  const output='sample_id,batch_id,calibrated,unit,data_origin\ns1,A,1,a.u.,synthetic\ns2,A,4,a.u.,synthetic\ns3,B,-3,a.u.,synthetic\ns4,B,9,a.u.,synthetic\n';
  const filenames=['input_data.csv','env_lock.yml','run_a800.sbatch','verify_and_pack.py'];
  const jobPrefix='wb.xirang.stage1.';
  const requireThat=(v,msg)=>{if(!v)throw Error(msg);};
  const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
  const validUuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s);
  const version=s=>typeof s==='string'&&/^\d+\.\d+\.\d+$/.test(s);
  const hash=async data=>{
    requireThat(globalThis.crypto?.subtle,'请从本地文件或 HTTPS 站点打开，以校验 SHA-256。');
    const bytes=typeof data==='string'?encoder.encode(data):data;
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  };
  function validateOptions(options){
    requireThat(['cpu','cuda'].includes(options.mode)&&version(options.python)&&options.python.startsWith('3.'),'请填写当前镜像的 Python 完整版本，例如 3.11.9。');
    if(options.mode==='cuda')requireThat(/^\d+\.\d+\.\d+(?:[.+-][a-zA-Z0-9.]+)?$/.test(options.torch||'')&&/^\d+\.\d+(?:\.\d+)?$/.test(options.cuda||''),'请填写当前镜像报告的 PyTorch 与 CUDA 构建版本。');
  }
  async function build(options){
    validateOptions(options);
    const cuda=options.mode==='cuda';
    const shell='#!/usr/bin/env bash\n#SBATCH --job-name=wb-calibration\n#SBATCH --output=wb-%j.log\nset -euo pipefail\n# Submit only on a confirmed Slurm site, from the extracted job directory.\ncd -- "${SLURM_SUBMIT_DIR:-$PWD}"\nexec python3 verify_and_pack.py\n';
    const lock=`# Runtime identity; use the approved site image with these installed versions.\npython: "${options.python}"\nmode: "${options.mode}"\n${cuda?`torch: "${options.torch}"\ncuda_build: "${options.cuda}"\n`:''}`;
    const files={'input_data.csv':input,'env_lock.yml':lock,'run_a800.sbatch':shell,'verify_and_pack.py':runner};
    const manifest={schema:'workbench.xirang-job/v1',job_uuid:crypto.randomUUID(),created_at:new Date().toISOString(),
      created_by:options.author||'未署名',workload:'synthetic-linear-1',data_origin:'synthetic',mode:options.mode,
      python:options.python,torch:cuda?options.torch:null,cuda:cuda?options.cuda:null,
      parameters:{slope:2,intercept:1,unit:'a.u.'},files:{}};
    for(const name of filenames)manifest.files[name]=await hash(files[name]);
    const raw=JSON.stringify(manifest,null,2)+'\n';
    return {manifest,raw,files:{'job_manifest.json':raw,...files}};
  }
  function tar(files,folder=''){
    const blocks=[];
    for(const [key,content] of Object.entries(files)){
      const name=folder?folder+'/'+key:key, data=typeof content==='string'?encoder.encode(content):content;
      const h=new Uint8Array(512);const write=(offset,str)=>h.set(encoder.encode(str),offset);
      const oct=(n,length)=>n.toString(8).padStart(length-1,'0')+'\0';
      requireThat(encoder.encode(name).length<=100,'归档文件名称过长。');
      write(0,name);write(100,oct(420,8));write(108,oct(0,8));write(116,oct(0,8));write(124,oct(data.length,12));write(136,oct(0,12));write(148,'        ');write(156,'0');write(257,'ustar\0');write(263,'00');
      write(148,h.reduce((a,b)=>a+b,0).toString(8).padStart(6,'0')+'\0 ');
      blocks.push(h,data,new Uint8Array((512-data.length%512)%512));
    }
    blocks.push(new Uint8Array(1024));
    return new Blob(blocks,{type:'application/x-tar'});
  }
  const tarGz=async(files,dir)=>new Response(tar(files,dir).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  async function readResults(file){
    const max=512*1024;
    requireThat(file.size<=max,'回传包超过 512 KiB。');
    const stream=file.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    let total=0;const chunks=[];
    try{while(true){const part=await stream.read();if(part.done)break;total+=part.value.length;requireThat(total<=max,'解压结果超过上限。');chunks.push(part.value);}}finally{await stream.cancel().catch(()=>{});}
    const all=new Uint8Array(total);let n=0;for(const p of chunks){all.set(p,n);n+=p.length;}
    requireThat(total>=1024&&total%512===0,'tar 数据截断。');
    const files={};let end=false;
    for(let offset=0;offset+512<=total;){
      const h=all.subarray(offset,offset+512);
      if(h.every(b=>b===0)){requireThat(total-offset>=1024&&all.subarray(offset).every(b=>b===0),'tar 尾部无效。');end=true;break;}
      const field=(pos,size)=>decoder.decode(h.subarray(pos,pos+size)).split('\0')[0].trim();
      const oct=(pos,size)=>{const s=field(pos,size);requireThat(/^[0-7]+$/.test(s),'tar 数字字段无效。');return parseInt(s,8);};
      const size=oct(124,12),name=field(0,100);
      requireThat(oct(148,8)===h.reduce((s,b,i)=>s+(i>=148&&i<156?32:b),0),'tar 头部校验失败。');
      requireThat(['output.csv','result_receipt.json'].includes(name)&&!Object.hasOwn(files,name)&&[0,48].includes(h[156])&&!field(345,155),'回传包包含重复或非预期项。');
      offset+=512;requireThat(offset+size<=total,'tar 文件条目截断。');
      files[name]=all.slice(offset,offset+size);offset+=Math.ceil(size/512)*512;
    }
    requireThat(end&&files['result_receipt.json'],'缺少回传签收单。');return files;
  }
  async function verify(raw,files){
    const m=JSON.parse(raw),r=JSON.parse(decoder.decode(files['result_receipt.json']));
    requireThat(m.schema==='workbench.xirang-job/v1'&&validUuid(m.job_uuid)&&m.workload==='synthetic-linear-1'&&m.data_origin==='synthetic'&&m.files&&filenames.every(k=>hex(m.files[k]))&&m.files['input_data.csv']===await hash(input),'原始任务清单格式或输入样本无效。');
    validateOptions(m);
    requireThat(r.schema==='workbench.xirang-receipt/v1'&&r.job_uuid===m.job_uuid&&r.manifest_sha256===await hash(raw),'作业编号或原始清单指纹不一致。');
    requireThat(r.input_sha256===m.files['input_data.csv']&&r.mode===m.mode&&r.data_origin==='synthetic','任务输入、模式或数据来源不一致。');
    requireThat(typeof r.log_tail==='string'&&r.log_tail.length<=1200&&Number.isInteger(r.exit_code)&&r.exit_code>=0&&
      Number.isFinite(Date.parse(r.start_time))&&Date.parse(r.end_time)>=Date.parse(r.start_time)&&
      (r.slurm_job_id===null||typeof r.slurm_job_id==='string'&&r.slurm_job_id.length<=120),'签收单状态、作业标识或时间缺失。');
    if(r.exit_code!==0){
      requireThat(r.output_csv_sha256===null&&!files['output.csv'],'失败签收单含有未核实的结果。');return r;
    }
    requireThat(r.python===m.python&&(m.mode==='cuda'?(typeof r.gpu_model==='string'&&r.gpu_model.toUpperCase().includes('A800')&&r.torch===m.torch&&r.cuda===m.cuda):r.gpu_model===null),'运行环境与申请模式不一致。');
    requireThat(files['output.csv']&&r.output_csv_sha256===await hash(files['output.csv']),'缺少输出 CSV，或输出指纹不同。');
    requireThat(decoder.decode(files['output.csv'])===output,'输出与公开模拟算例的独立复算不一致。');
    return r;
  }
  if(typeof module!=='undefined'&&module.exports&&typeof document==='undefined'){module.exports={build,tarGz,readResults,verify};return;}
  function mount(){
    const host=document.getElementById('xirang-code'),download=window.WorkbenchDataFiles?.download;
    if(!host||!download||document.getElementById('wb-xirang-stage1'))return;
    const section=document.createElement('section');section.id='wb-xirang-stage1';section.className='wpp-block';
    const el=(tag,txt)=>{const node=document.createElement(tag);if(txt)node.textContent=txt;return node;};
    const head=el('h4','模拟数值作业 · 打包与回传核对');section.append(head);
    const status=el('p');status.setAttribute('role','status');
    const run=fn=>async event=>{const b=event.currentTarget;b.disabled=true;try{await fn();}catch(e){status.textContent=e.message||'操作未完成。';}finally{b.disabled=false;}};
    const button=(name,fn)=>{const b=el('button',name);b.type='button';b.onclick=run(fn);return b;};
    function field(name,node){const label=el('label',name+' ');label.append(node);section.append(label);return label;}
    section.append(el('p','用两个模拟批次和四个读数验证作业传输、计算与回传。CPU 演练使用 Python 标准库，CUDA 路径在分配到的 A800 上实际计算。'));
    const mode=el('select');mode.add(new Option('CPU 演练','cpu'));mode.add(new Option('A800 CUDA 验证','cuda'));
    const versionField=(name,placeholder)=>{const node=el('input');node.placeholder=placeholder;node.maxLength=50;return {node,label:field(name,node)};};
    field('执行方式',mode);
    const python=versionField('Python 完整版本','例如 3.11.9'),torch=versionField('PyTorch 版本','含镜像中的构建后缀'),cuda=versionField('CUDA 构建版本','例如 12.4');
    const show=()=>{torch.label.hidden=cuda.label.hidden=mode.value==='cpu';};mode.onchange=show;show();
    const author=versionField('提交人（可选）','姓名或组内代号');
    const instructions=el('details');instructions.append(el('summary','查看镜像版本、运行与回传步骤'),el('p','1. 在管理员已分配的环境运行以下版本查询，按实际输出填写。GPU 模式需同时登记已安装的 PyTorch 与 CUDA 构建版本。'),
      el('pre','python3 -V\npython3 -c "import torch; print(torch.__version__, torch.version.cuda)"'),el('p','2. 下载作业包。在批准的开发机解压进入作业目录，运行下面的命令。若管理员确认当前集群提供 Slurm，在分配的账户、队列和 GPU 参数下提交 run_a800.sbatch。开发机可直接运行 Python。'),
      el('pre','python3 verify_and_pack.py'),el('p','3. 从脚本打印的目录下载 wb_result_*.tar.gz。在本页选择回传包校验。跨浏览器操作时同时选取发送前留存的 job_manifest.json。校验将复算模拟读数，签收单里的设备与时间取自运行环境。'));
    section.append(instructions);
    let exported='';
    const make=button('下载模拟作业包',async()=>{
      requireThat(typeof CompressionStream!=='undefined','当前浏览器不支持 gzip 压缩。');
      const p=await build({mode:mode.value,python:python.node.value.trim(),torch:torch.node.value.trim(),cuda:cuda.node.value.trim(),author:author.node.value.trim()});
      const name='wb_job_'+p.manifest.job_uuid+'_'+p.manifest.created_at.slice(0,10).replaceAll('-','');
      const blob=await tarGz(p.files,name);download(blob,name+'.tar.gz');exported=p.raw;let saved=true;
      try{localStorage.setItem(jobPrefix+p.manifest.job_uuid,p.raw);}catch{saved=false;}
      status.textContent='已发起下载。作业 '+p.manifest.job_uuid+'。'+(saved?'已在此浏览器登记原始清单。':'请留存压缩包内的原始清单。');
    });section.append(make,el('h5','核对回传结果'));
    const original=el('input');original.type='file';original.accept='.json';field('原始 job_manifest.json（本机已登记时可省略）',original);
    const result=el('input');result.type='file';result.accept='.gz,.tgz';field('回传 wb_result_*.tar.gz',result);
    section.append(button('校验签收单与结果',async()=>{
      requireThat(result.files[0],'请选择回传包。');
      const files=await readResults(result.files[0]),receipt=JSON.parse(decoder.decode(files['result_receipt.json']));
      requireThat(validUuid(receipt.job_uuid),'回传作业编号无效。');
      let raw;if(original.files[0]){requireThat(original.files[0].size<32768,'任务清单过大。');raw=await original.files[0].text();}
      else{if(exported&&JSON.parse(exported).job_uuid===receipt.job_uuid)raw=exported;else try{raw=localStorage.getItem(jobPrefix+receipt.job_uuid);}catch{}}
      requireThat(raw,'当前浏览器没有此任务登记。请选择发送时留存的 job_manifest.json。');
      const r=await verify(raw,files);
      status.textContent=r.exit_code===0?`已匹配原始任务 ${r.job_uuid}，输出指纹和 4 条模拟结果均通过。运行端登记 ${r.gpu_model||'CPU'}，作业号 ${r.slurm_job_id||'无 Slurm 记录'}。`:`作业 ${r.job_uuid} 已匹配，运行失败（${r.exit_code}）。${r.log_tail}`;
    }),status);host.append(section);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})(String.raw`"""Run the workbench synthetic numeric check from an unpacked job directory."""
import csv
import hashlib
import io
import json
import math
import os
import platform
import re
import sys
import tarfile
from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)

def utc():
    return datetime.now(timezone.utc).isoformat()

def digest(data):
    return hashlib.sha256(data).hexdigest()

def main():
    m = json.loads(Path('job_manifest.json').read_text(encoding='utf8'))
    job = str(UUID(m['job_uuid']))
    if m['schema'] != 'workbench.xirang-job/v1' or job != m['job_uuid']:
        raise ValueError('Invalid job manifest')
    receipt = dict(schema='workbench.xirang-receipt/v1', job_uuid=job,
                   manifest_sha256=digest(Path('job_manifest.json').read_bytes()),
                   start_time=utc(), slurm_job_id=os.environ.get('SLURM_JOB_ID') or None,
                   python=platform.python_version(), gpu_model=None, torch=None, cuda=None,
                   input_sha256=None, output_csv_sha256=None, mode=m['mode'],
                   data_origin='synthetic', exit_code=1, log_tail='')
    dest = ROOT / ('run_' + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'))
    dest.mkdir()
    try:
        for name in ('input_data.csv', 'env_lock.yml', 'run_a800.sbatch', 'verify_and_pack.py'):
            actual = digest(Path(name).read_bytes())
            if name == 'input_data.csv':
                receipt['input_sha256'] = actual
            if actual != m['files'][name]:
                raise ValueError('File fingerprint mismatch: ' + name)
        if receipt['python'] != m['python']:
            raise ValueError('Expected Python ' + m['python'] + ', found ' + receipt['python'])
        data = list(csv.DictReader(io.StringIO(Path('input_data.csv').read_text(encoding='utf8'))))
        ids = set()
        values = []
        for row in data:
            if set(row) != {'sample_id','batch_id','value','unit','data_origin'} or row['unit'] != 'a.u.' or row['data_origin'] != 'synthetic':
                raise ValueError('Unrecognized columns, unit or provenance')
            key = row['sample_id']
            value = float(row['value'])
            if not re.fullmatch('[A-Za-z0-9_-]{1,40}',key) or key in ids or not row['batch_id'].strip() or not math.isfinite(value):
                raise ValueError('Invalid sample, batch or numeric value')
            ids.add(key)
            values.append(value)
        if not values:
            raise ValueError('Input is empty')
        if m['mode'] == 'cuda':
            import torch
            receipt['torch'], receipt['cuda'] = torch.__version__, torch.version.cuda
            if receipt['torch'] != m['torch'] or receipt['cuda'] != m['cuda']:
                raise ValueError('PyTorch or CUDA build version mismatch')
            if not torch.cuda.is_available():
                raise RuntimeError('CUDA device unavailable')
            receipt['gpu_model'] = torch.cuda.get_device_name(0)
            if 'A800' not in receipt['gpu_model'].upper():
                raise RuntimeError('Allocated GPU is not an A800')
            tensor = torch.tensor(values, dtype=torch.float64, device='cuda:0')
            predicted = (tensor * 2 + 1).cpu().tolist()
            torch.cuda.synchronize()
        elif m['mode'] == 'cpu':
            predicted = [value * 2 + 1 for value in values]
        else:
            raise ValueError('Unsupported execution mode')
        output = dest / 'output.csv'
        with output.open('w',newline='',encoding='utf8') as handle:
            writer = csv.writer(handle, lineterminator='\n')
            writer.writerow(['sample_id','batch_id','calibrated','unit','data_origin'])
            for row, value in zip(data, predicted):
                writer.writerow([row['sample_id'],row['batch_id'],format(value,'.12g'),'a.u.','synthetic'])
        receipt.update(exit_code=0, output_csv_sha256=digest(output.read_bytes()), log_tail='Calibration complete: ' + str(len(values)) + ' synthetic rows')
    except Exception as error:
        receipt['log_tail'] = (type(error).__name__ + ': ' + str(error))[-1000:]
    receipt['end_time'] = utc()
    (dest/'result_receipt.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2)+'\n',encoding='utf8')
    archive = dest / ('wb_result_'+job+'.tar.gz')
    with tarfile.open(archive,'w:gz',format=tarfile.USTAR_FORMAT) as package:
        for name in ('result_receipt.json','output.csv'):
            if (dest/name).is_file() and (name != 'output.csv' or receipt['exit_code'] == 0):
                package.add(dest/name,arcname=name,recursive=False)
    print(str(archive), receipt['log_tail'])
    return receipt['exit_code']

if __name__ == '__main__':
    sys.exit(main())
`);
