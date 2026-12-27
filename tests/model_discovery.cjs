'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const discovery = require('../src/extensions/model-discovery.js');
const {extractModel, hubRecord, epmcRecord, crossrefRecord, mergeRecords, scan} = discovery;
const range = {from:'2026-10-01',to:'2026-12-11'};

test('interprets published titles and explicit tasks, preserves evidence, and ranks unverified topics below them', () => {
  // Real title metadata returned by Crossref for DOI 10.64898/2026.11.26.769597.
  const cytokine = crossrefRecord(cross('CYTAP',{
    title:['Task-aligned foundation model representations enable single-cell cytokine response inference'],
    abstract:'Here, we introduce CYTAP, a foundation model for single-cell cytokine response inference.'}),range);
  assert.equal(cytokine.capability,'从细胞数据推断响应状态');
  assert.match(cytokine.evidence,/论文标题.*cytokine response inference/);
  assert.match(cytokine.uses[0],/细胞群/);
  const site = epmcRecord(paper('PhosSite',{
    title:'PhosSite: a model for phosphorylation site prediction',abstractText:''}),range);
  const kinase = epmcRecord(paper('KinRel',{
    title:'KinRel: a model for kinase-substrate assignment',abstractText:''}),range);
  assert.match(site.capability,/位点/);
  assert.match(kinase.capability,/对应关系/);
  const vague = hubRecord(repo('Folding-Predict-9000',{tags:['protein-structure']}),range);
  assert.equal(vague.capabilityRank,1);
  const annotation = hubRecord(repo('CellLabels',{tags:['single-cell','cell-type-annotation']}),range);
  assert.match(annotation.capability,/分配细胞类型/);
  const quality = epmcRecord(paper('ProtQA',{title:'ProtQA: a neural model for protein structure quality assessment',abstractText:''}),range);
  const folding = epmcRecord(paper('FoldingX',{title:'FoldingX: a model for protein structure prediction',abstractText:''}),range);
  assert.match(quality.capability,/质量/);
  assert.match(folding.capability,/三维结构/);
  assert.deepEqual(mergeRecords([vague,cytokine]).candidates.map(r=>r.capabilityRank),[0,1]);
});

test('excludes explicit mirrors, reproductions and format conversions while retaining task variants', () => {
  for (const name of ['cellgemma-reproduction','cellgemma-e4b-i1-GGUF','BioEmu2-preview-safetensors','esmfold-v1-mirror','test-MXFP4']) {
    assert.equal(hubRecord(repo(name),range),null);
  }
  assert.equal(hubRecord(repo('Variant',{tags:['single-cell','base_model:quantized:lab/Atlas']}),range),null);
  assert.ok(hubRecord(repo('CellGemma-Annotation-v2',{tags:['single-cell','cell-type-annotation','safetensors']}),range));
});

test('optional model cards provide bounded additional evidence when the metadata only supplies the subject', async () => {
  const original = 'Our model predicts the three-dimensional protein structure from an amino-acid sequence.';
  let lookups = 0;
  const fetcher = async url => {
    if (url.includes('ebi.')) return okay({resultList:{result:[]}});
    if (url.includes('crossref')) return okay({message:{items:[]}});
    if (url.endsWith('/README.md')) {
      lookups++;
      return new Response('---\ntags: [protein]\n---\n\n' + original + '\n\n## Installation\nExample only.');
    }
    return okay(Array.from({length:9},(_,i) => repo('Novel' + i,{tags:['protein-structure']})));
  };
  const d = await scan({fetcher,now:range.to});
  assert.equal(lookups,6);
  assert.equal(d.candidates.filter(r=>r.capabilityRank === 0).length,6);
  assert.equal(d.candidates[0].evidence,'模型卡介绍 · ' + original);
  assert.match(d.candidates[0].sources[0].evidenceUrl,/README.md$/);
});

function paper(name, changes = {}) {
  return {title:name + ': a foundation model for single-cell transcriptomics',
    abstractText:'We introduce ' + name + ', a model for single-cell annotation.',
    id:'988', source:'MED',doi:'10.1111/abc', firstPublicationDate:'2026-11-18',...changes};
}
function repo(name, changes = {}) {
  return {id:'lab/' + name,tags:['biology','single-cell'],createdAt:'2026-12-01T02:00:00Z',
    lastModified:'2026-12-09T10:00:00Z', ...changes};
}
function cross(name, changes = {}) {
  return {DOI:'10.1111/abc',type:'journal-article',title:[name + ': a single-cell foundation model'],
    'published-online':{'date-parts':[[2026,11,18]]},...changes};
}
function okay(payload) {
  return {ok:true,json:async () => payload};
}

test('extracts names only from evidence of introduction or a named title', () => {
  assert.equal(extractModel('Deep learning for single-cell transcriptomics','We evaluate an existing model.'), null);
  assert.equal(extractModel('ESMFold benchmarks improve','We compare models using ESMFold.'), null);
  assert.equal(extractModel('Protein structure models in 2025: a perspective', ''), null);
  assert.equal(extractModel('Prediction: A model for protein structure', ''), null);
  assert.equal(extractModel('Correction: ProtCell is a foundation model', 'We introduce ProtCell, a model.'), null);
  assert.equal(extractModel('ESMFold: a deep learning model for protein structure','').name,'ESMFold');
  assert.equal(extractModel('Single-cell embeddings','We propose a model called scAtlas2, a new encoder.').name,'scAtlas2');
  assert.deepEqual(extractModel('Structure predictor','We introduce FoldXYZ (also known as FXYZ), a model.').aliases,['FXYZ']);
});

test('exact known names, aliases and versions stay distinct', () => {
  const known = ['AlphaFold 3','Cell-M1','Alias-M2','X 1.5','ESM Cambrian'];
  const names = ['AlphaFold 3','AlphaFold Kinome','CellM1','CellM12','AlphaFold 2','X 15','ESM Cambrian','ESM Atlas'];
  const rows = names.map((name,i) => epmcRecord(paper(name,{id:String(i)}),range));
  assert.equal(rows[1].name,'AlphaFold Kinome');
  assert.equal(rows[6].name,'ESM Cambrian');
  const newAlias = epmcRecord(paper('CellData2',{id:'alias',abstractText:'We present CellData2 (also known as Alias-M2), a single-cell model.'}),range);
  const merged = mergeRecords([...rows,newAlias],known);
  assert.equal(merged.knownCount,4);
  assert.deepEqual(merged.candidates.map(x=>x.name).sort(), ['AlphaFold Kinome','CellM12','AlphaFold 2','X 15','ESM Atlas'].sort());
});

test('cross-source model links and dates survive deduplication, same slug in different namespaces stays distinct', () => {
  const literature = epmcRecord(paper('scAtlas2'),range);
  const catalog = hubRecord(repo('scAtlas2'),range);
  const journal = crossrefRecord(cross('scAtlas2'),range);
  const merged = mergeRecords([literature,catalog,catalog,journal]).candidates;
  assert.equal(merged.length,1);
  assert.deepEqual(merged[0].sources.map(x=>x.source).sort(),['Crossref','Europe PMC','Hugging Face Hub']);
  assert.equal(catalog.dateLabel,'仓库创建日期');
  assert.equal(catalog.sources[0].updatedAt,'2026-12-09');
  const fork = hubRecord(repo('scAtlas2',{id:'other/scAtlas2'}),range);
  const independent = mergeRecords([catalog,fork]).candidates;
  assert.equal(new Set(independent.map(r=>r.id)).size,2);
  assert.equal(mergeRecords([catalog,fork], ['lab/scAtlas2']).candidates.length,1);
});

test('limits by real publication/creation events and supported subjects', () => {
  assert.equal(hubRecord(repo('CellNew',{createdAt:'2019-12-01T00:00:00Z'}),range),null);
  assert.equal(hubRecord(repo('CellNew',{createdAt:'2026-11-31'}),range),null);
  assert.equal(hubRecord(repo('CellNew',{tags:['image-classification']}),range),null);
  assert.equal(hubRecord(repo('CellNew',{private:true}),range),null);
  assert.equal(epmcRecord(paper('scAtlas2',{firstPublicationDate:'2026-12-12'}),range),null);
  assert.equal(crossrefRecord(cross('scAtlas2',{'published-online':{'date-parts':[[2026]]}}),range),null);
  assert.equal(crossrefRecord(cross('scAtlas2',{'published-print':{'date-parts':[[2024,10,1]]}}),range),null);
  assert.equal(crossrefRecord(cross('scAtlas2',{type:'posted-content'}),range).dateLabel,'文稿公开日期');
});

test('homonyms in separate subjects, omitted tasks, and publication types remain distinct', () => {
  const structure = epmcRecord(paper('AtlasZ',{id:'2',source:'PPR',
    title:'AtlasZ: a model for protein structure prediction',abstractText:''}),range);
  const cells = epmcRecord(paper('AtlasZ'),range);
  assert.equal(new Set(mergeRecords([structure,cells]).candidates.map(r=>r.id)).size,2);
  assert.equal(structure.recordType,'预印本');
  const other=epmcRecord(paper('AtlasZ',{id:'777',doi:'10.1111/another'}),range);
  const repository=hubRecord(repo('AtlasZ'),range);
  const separate=mergeRecords([cells,other,repository]).candidates;
  assert.equal(new Set(separate.map(r=>r.id)).size,3);
  assert.ok(separate.every(r=>r.sources.length===1));
  assert.equal(epmcRecord(paper('AtlasZ',{pubTypeList:{pubType:['Review']}}),range),null);
  const denied = epmcRecord(paper('AtlasZ',{abstractText:'We introduce AtlasZ, a single-cell model that cannot perform cell-type annotation.'}),range);
  assert.equal(denied.capabilityRank,1);
});

test('per-source diagnostic counts reconcile returned rows, excluded items and duplicate hits', async () => {
  const result=await scan({now:range.to,fetcher:async url=>{
    if(url.includes('ebi.'))return okay({resultList:{result:[paper('CellX'),paper('CellX'),paper('CellY',{isRetracted:'Y'})]}});
    if(url.includes('crossref'))return okay({message:{items:[]}});
    return okay([]);
  }});
  const row=result.sources[0];
  assert.deepEqual([row.recordsChecked,row.screenedOut,row.duplicateRows,row.count],[3,1,1,1]);
  assert.match(new URL(row.checks[0].url).searchParams.get('query'),/FIRST_PDATE/);
  assert.equal(row.checks[0].matched,2);
});

test('directory ranks exact names, allows compound terms and does not confuse version digits', () => {
  const {matchModels}=require('../src/legacy/scripts/0165-aasa-model-controller.js');
  const rows=[
    {name:'Atlas20',summary:'Atlas2 documentation and quality assessment'},
    {name:'Atlas2',summary:'single-cell reference data'},
    {name:'Turnip',summary:'platform for atlas reference'}
  ];
  const search=q=>matchModels(rows,q,r=>({names:[r.name],text:r.summary})).map(x=>x.item.name);
  assert.deepEqual(search('Atlas-2'),['Atlas2','Atlas20']);
  assert.deepEqual(search('2'),['Atlas2','Atlas20']);
  assert.deepEqual(search('atlas 20'),['Atlas20']);
  assert.deepEqual(search('atlas 0'),[]);
  assert.deepEqual(search('tla'),[]);
  assert.deepEqual(search('data   atlas'),['Atlas2']);
});

test('partial failure, rate-limit, malformed response and successful empty results are distinguishable', async () => {
  const read = async url => {
    if (url.includes('ebi.ac.uk')) return {ok:false,status:503};
    if (url.includes('crossref')) return okay({message:{items:[cross('scAtlas2')]}});
    if (url.includes('protein-structure')) return {ok:false,status:429};
    if (url.includes('phosphorylation')) return okay({bad:true});
    return okay([repo('scAtlas2')]);
  };
  const result = await scan({fetcher:read,now:range.to,days:72});
  assert.deepEqual([result.from,result.to],[range.from, range.to]);
  assert.deepEqual(result.sources.map(s=>s.status),['error','ok','partial']);
  assert.match(result.sources[2].message,/429/);
  assert.match(result.sources[2].message,/缺少记录列表/);
  assert.equal(result.candidates.length,1);
  assert.equal(result.candidates[0].sources.length,2);
  const noResults = await scan({now:range.to,fetcher:async url => okay(url.includes('ebi.') ? {resultList:{result:[]}} : url.includes('crossref') ? {message:{items:[]}} : [])});
  assert.deepEqual(noResults.sources.map(s=>s.status),['ok','ok','ok']);
  assert.equal(noResults.candidates.length,0);
});

test('aborting before or during a scan throws AbortError, a timeout is reported per source', async () => {
  const waiting = (url, {signal}) => new Promise((resolve,reject) => signal.addEventListener('abort',
    () => reject(new DOMException('stopped','AbortError')),{once:true}));
  const controller = new AbortController();
  const pending = scan({signal:controller.signal,fetcher:waiting,now:range.to});
  controller.abort();
  await assert.rejects(pending,{name:'AbortError'});
  await assert.rejects(scan({signal:controller.signal,now:range.to}),{name:'AbortError'});
  const expired = await scan({fetcher:waiting,timeout:1,now:range.to});
  assert.ok(expired.sources.every(s => s.status === 'error' && s.message.includes('超时')));
});

test('Europe PMC retries a transient core failure once with lighter metadata, preserving query and accounting', async()=>{
  const urls=[];
  const result=await scan({sources:['Europe PMC'],now:range.to,fetcher:async url=>{
    urls.push(new URL(url));
    if (urls.length===1) return new Response(null,{status:503,headers:{'Retry-After':'0'}});
    return okay({hitCount:178,resultList:{result:[
      paper('CellX',{abstractText:undefined}),paper('Reviewed',{pubType:'Journal Article; Review'})
    ]}});
  }});
  assert.equal(urls.length,2);
  assert.deepEqual(urls.map(u=>u.searchParams.get('resultType')),['core','lite']);
  assert.deepEqual(urls.map(u=>u.searchParams.get('pageSize')),['25','15']);
  assert.equal(urls[0].searchParams.get('query'),urls[1].searchParams.get('query'));
  const source=result.sources[0], check=source.checks[0];
  assert.equal(source.status,'partial');
  assert.equal(check.hitCount,178);
  assert.deepEqual([source.recordsChecked,source.screenedOut,source.count],[2,1,1]);
  assert.deepEqual(check.attempts.map(a=>[a.status,a.http]),[['http-error',503],['ok',200]]);
  assert.deepEqual(check.attempts.map(a=>a.timeoutMs),[18000,20000]);
  assert.equal(check.attempts[0].waitMs,0);
  assert.match(source.message,/轻量书目页/);
});

test('success with explicitly zero hits, permanent errors, and prolonged rate limits are distinct',async()=>{
  let count=0;
  const only=fetcher=>scan({sources:['Europe PMC'],now:range.to,fetcher});
  const first=await only(async()=>{
    if (++count===1) return new Response(null,{status:503,headers:{'Retry-After':'0'}});
    return okay({hitCount:0,resultList:{result:[]}});
  });
  assert.equal(first.sources[0].status,'ok');
  assert.equal(first.sources[0].count,0);
  for (const status of [400,401,403]) {
    const {sources:[s]}=await only(async()=>new Response(null,{status}));
    assert.equal(s.status,'error');
    assert.equal(s.checks[0].attempts.length,1);
  }
  for (const value of ['120',new Date(Date.now()+120000).toUTCString()]) {
    const {sources:[s]}=await only(async()=>new Response(null,{status:429,headers:{'Retry-After':value}}));
    assert.equal(s.checks[0].attempts.length,1);
    assert.ok(Date.parse(s.retryAt)>Date.now()+115000);
    assert.match(s.message,/等待/);
  }
});

test('source scoping, stable progress snapshots and a historical search window are independent', async()=>{
  const jobs=[];
  const progress=[];
  let release;
  const held=new Promise(r=>{release=r;});
  const read=async url=>{
    jobs.push(url);
    if (url.includes('ebi.')) {await held;return okay({resultList:{result:[paper('scAtlas2')]}});}
    if (url.includes('crossref')) return okay({message:{items:[cross('scAtlas2')]}});
    throw Error('Unexpected provider URL');
  };
  const now='2026-12-15T13:40:30Z';
  const result=await scan({sources:['Crossref','Europe PMC','unused'],rangeEnd:range.to,now,days:72,fetcher:read,
    onProgress:snapshot=>{progress.push(snapshot);if(progress.length===1)release();}
  });
  assert.deepEqual([result.from,result.to],[range.from,range.to]);
  assert.equal(result.checkedAt,new Date(now).toISOString());
  assert.deepEqual(progress.map(p=>p.sources.map(s=>s.name)),[['Crossref'],['Europe PMC','Crossref']]);
  assert.equal(progress[0].candidates[0].sources.length,1);
  assert.equal(progress[1].candidates[0].sources.length,2);
  assert.deepEqual(result,progress[1]);
  assert.equal(jobs.length,4);
  for(const selection of [[],['typo'],null]) {
    assert.equal((await scan({sources:selection,fetcher:read})).sources.length,0);
  }
  assert.equal(jobs.length,4);
  await assert.rejects(scan({rangeEnd:'2026-02-30',fetcher:read}),RangeError);
});

test('cancellation during Retry-After stops retries and emits no later progress',async()=>{
  const controller=new AbortController();
  let n=0, notifications=0;
  const result=scan({sources:['Europe PMC'],signal:controller.signal,fetcher:async()=>{
    n++;
    setTimeout(()=>controller.abort(),20);
    return new Response(null,{status:429,headers:{'Retry-After':'1'}});
  },onProgress:()=>{notifications++;}});
  await assert.rejects(result,{name:'AbortError'});
  assert.equal(n,1);
  assert.equal(notifications,0);
});

test('software that wraps existing methods is separate from an original model or statistical method',()=>{
  const toolkit=paper('CoTRA',{
    title:'CoTRA: a comprehensive R/Shiny framework for transparent bulk and single-cell RNA-seq analysis',
    abstractText:'We present CoTRA (Comprehensive Toolbox for RNA-seq Analysis), an open-source R/Shiny framework integrating independent workflows. It supports cell-type annotation.'});
  assert.equal(epmcRecord(toolkit,range),null);
  assert.equal(epmcRecord({...toolkit,abstractText:''},range),null);
  assert.equal(epmcRecord({...toolkit,abstractText:'We present CoTRA, a toolkit that runs a third-party model trained on public data.'},range),null);
  const own=paper('CellLearn',{abstractText:'We present CellLearn, a model for single-cell annotation compared with an existing interactive toolbox.'});
  assert.equal(epmcRecord(own,range).name,'CellLearn');
  const trained=paper('CellToolV2',{title:'CellToolV2: a toolkit for a single-cell model',
    abstractText:'We present CellToolV2, a toolkit for studying single-cell expression. We trained our new classifier on matched samples.'});
  assert.equal(epmcRecord(trained,range).name,'CellToolV2');
  const stats=paper('CellStat',{title:'CellStat: a semiparametric model for single-cell data'});
  assert.equal(epmcRecord(stats,range).name,'CellStat');
});

test('timeout and cancellation release a bridge that ignores AbortSignal during fetch and JSON reads',{timeout:2000},async()=>{
  const never = () => new Promise(()=>{});
  for (const fetcher of [never,async()=>({ok:true,json:never})]) {
    const r=await scan({sources:['Crossref'],timeout:15,fetcher});
    assert.equal(r.sources[0].status,'error');
    assert(r.sources[0].checks.every(c=>c.attempts[0].status==='timeout'));
    const controller=new AbortController();
    const pending=scan({sources:['Crossref'],signal:controller.signal,timeout:1000,fetcher});
    setTimeout(()=>controller.abort(),5);
    await assert.rejects(pending,{name:'AbortError'});
  }
});

test('caller timeout bounds both Europe PMC attempts',async()=>{
  const r=await scan({sources:['Europe PMC'],now:range.to,timeout:36,fetcher:async()=>new Response(null,{status:503,headers:{'Retry-After':'0'}})});
  assert.deepEqual(r.sources[0].checks[0].attempts.map(a=>a.timeoutMs),[36,36]);
});

test('legacy cache screens self-identified toolboxes while retaining missing and independent model evidence',()=>{
  const eligible=discovery.cachedCandidateEligible;
  const title='CoTRA: a comprehensive R/Shiny framework for transparent bulk and single-cell RNA-seq analysis';
  assert.equal(eligible({name:'CoTRA',sources:[{title}]}),false);
  assert.equal(eligible({name:'CoTRA',sources:[{title},{evidence:'We trained a new classifier on matched samples.'}]}),true);
  assert.equal(eligible({name:'Unclassified',sources:[{}]}),true);
  assert.equal(eligible({name:'CellStat',sources:[{title:'CellStat: a semiparametric model for single-cell data'}]}),true);
  const trained=epmcRecord(paper('CellToolV2',{title:'CellToolV2: a toolkit for single-cell annotation',
    abstractText:'We present CellToolV2, a toolkit. We trained a new classifier on independent observations.'}),range);
  assert.equal(eligible(JSON.parse(JSON.stringify(trained))),true);
});

test('Crossref retries a disconnected read in place without re-requesting successful feeds',async()=>{
  const visits=new Map();
  const r=await scan({sources:['Crossref'],now:range.to,fetcher:async url=>{
    visits.set(url,(visits.get(url)||0)+1);
    if(visits.size===1 && visits.get(url)===1) throw new TypeError('Failed to fetch');
    return Response.json({message:{items:[]}});
  }});
  const row=r.sources[0];
  assert.equal(row.status,'ok');
  assert.equal([...visits.values()].filter(n=>n===2).length,1);
  assert.equal(row.checks.flatMap(c=>c.attempts).length,visits.size+1);
  assert.match(row.message,/重试恢复/);
  assert.doesNotMatch(row.message,/轻量/);
});
test('Crossref honours server backoff and never retries invalid metadata',async()=>{
  for(const resp of [()=>new Response(null,{status:503,headers:{'Retry-After':'60'}}),()=>Response.json({message:{}})]) {
    const r=await scan({sources:['Crossref'],now:range.to,fetcher:async()=>resp()});
    const row=r.sources[0];
    assert.equal(row.status,'error');
    assert.ok(row.checks.every(c=>c.attempts.length===1));
    if(row.checks[0].attempts[0].http===503) assert.ok(Date.parse(row.retryAt)>Date.now());
  }
});
