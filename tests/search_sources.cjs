const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function engine(respond) {
  const calls=[], saved=new Map();
  const localStorage={getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)};
  const window={WBSearchPrivacy:{isPublic:true,requirePublic(){},async fetch(input) {
    const url=new URL(input);
    calls.push(url);
    const value=await respond(url);
    return new Response(JSON.stringify(value),{status:200});
  }}};
  const context=vm.createContext({window,localStorage,AbortController,URL,URLSearchParams,performance,setTimeout,clearTimeout});
  for (const name of ['0159-wb-skill-sources','0160-wb-public-resources','0161-wb-project-search-filter','0162-wb-extra-sources','0163-wb-online-search']) {
    const file=path.join(__dirname,'../src/legacy/scripts',name+'.js');
    vm.runInContext(fs.readFileSync(file,'utf8'),context,{filename:name});
  }
  return {find:(query,scope)=>window.WBOnlineSearch.search(query,{scope}),window,calls,saved};
}

test('PMCID, human NCBI Gene ID and repository slug route only to their authoritative adapter', async()=>{
  const app=engine(url=>{
    if(url.hostname.includes('ebi.')) return {resultList:{result:[
      {title:'Fixture paper',pmcid:'PMC1234'},{title:'Adjacent record',pmcid:'PMC12345'}]}};
    if(url.hostname.includes('ncbi.')) return {reports:[{gene:{tax_id:9606,gene_id:672,symbol:'BRCA1'}},{gene:{tax_id:10090,gene_id:672,symbol:'Brca1'}}]};
    return {full_name:'example/microscopy',html_url:'https://github.com/example/microscopy',archived:true};
  });
  assert.equal((await app.find('https://pmc.ncbi.nlm.nih.gov/articles/PMC1234/','all')).records[0].pmcid,'PMC1234');
  assert.equal(app.calls[0].searchParams.get('query'),'PMCID:PMC1234');
  assert.equal((await app.find('672','gene')).records[0].identifier,'NCBI Gene:672');
  assert.match(app.calls[1].pathname,/\/gene\/id\/672\/dataset_report$/);
  assert.equal((await app.find('example/microscopy','software-lookup')).records[0].archived,true);
  assert.equal(app.calls[2].pathname,'/repos/example/microscopy');
  await assert.rejects(app.find('PMC1234','crossref'),/Europe PMC/);
  await assert.rejects(app.find('PMID:12345','pathway'),/PMID/);
  assert.equal(app.calls.length,3);
});

test('DataCite metadata and GitHub topics support cross-field terms; partial tokens are excluded',async()=>{
  const dataset=(id,title,subject)=>({id,attributes:{doi:id,titles:[{title}],types:{resourceTypeGeneral:'Dataset'},subjects:[{subject}]}});
  const repo=(name,topics)=>({full_name:'org/'+name,html_url:'https://github.com/org/'+name,topics});
  const app=engine(url=>url.hostname.includes('datacite')?
    {data:[dataset('10.1234/ok','Microscopy atlas','optics'),dataset('10.1234/no','Microscopy atlas','opticsplus')]}:
    {items:[repo('microscopy',['optics']),repo('microscopy',['opticsplus'])].map((r,i)=>i?{...r,full_name:'org/microscopy-2',html_url:'https://github.com/org/microscopy-2'}:r)});
  for(const [scope,name] of [['dataset-lookup','DataCite'],['software-lookup','GitHub']]){
    const response=await app.find('microscopy optics',scope);
    assert.equal(response.reports[0].providerName,name);
    assert.equal(response.reports[0].count,2);
    assert.equal(response.reports[0].representedCount,1);
    assert.equal(response.records.length,1);
  }
});

test('a DOI-PMID bridge merges prior records, preserves review/retraction metadata and separates conflicting IDs',async()=>{
  const app=engine(()=>{throw Error('unexpected request');});
  const sample=(name,doi,pmid,url)=>({kind:'paper',title:name,sources:[name],doi,pmid,url});
  function source(name,records){return {records,reports:[{name,status:'ok',count:records.length}]};}
  const doi='10.1234/test', pmid='12345';
  app.window.WBExtraSources={search:async(q,{source:id})=>id==='europepmc'?source('Europe PMC',[sample('Europe PMC',doi,'','https://doi.org/'+doi)]):
    source('OpenAlex',[{...sample('OpenAlex',doi,pmid,'https://openalex.org/W1'),retracted:true}])};
  app.window.WBSkillSources={search:async(q,{source:id})=>id==='pubmed'?source('PubMed',[sample('PubMed','',pmid,'https://pubmed.ncbi.nlm.nih.gov/12345/')]):
    source('Crossref',[sample('Crossref','10.1234/conflict','99999','https://doi.org/'+doi)])};
  app.window.WBResourceSearch={search:async()=>source('DataCite',[])};
  const response=await app.find(doi,'all');
  assert.equal(response.records.length,1);
  assert.deepEqual([...response.records[0].sources].sort(),['Europe PMC','OpenAlex','PubMed']);
  assert.equal(response.records[0].retracted,true);
  assert.equal(response.reports.find(r=>r.providerName==='Crossref').representedCount,0);
});

test('equivocal Crossref DOI, Reactome stable ID and OpenAlex incomplete response do not become confirmed hits',async()=>{
  const app=engine(url=>{
    if(url.hostname.includes('crossref')) return {message:{DOI:'10.1234/other',title:['Different record']}};
    if(url.hostname.includes('reactome')) return {schemaClass:'Pathway',speciesName:'Homo sapiens',stId:'R-HSA-999',displayName:'Other'};
    return {meta:{timed_out:true},results:[]};
  });
  assert.equal((await app.find('10.1234/exact','crossref')).records.length,0);
  assert.equal((await app.find('R-HSA-123','pathway')).records.length,0);
  const o=await app.find('microscopy','openalex');
  assert.equal(o.reports[0].errorType,'timeout');
  assert.equal(o.reports[0].status,'error');
});

test('expired cache is never presented as a current hit after a provider outage', async()=>{
  const app=engine(()=>{throw new Error('offline');});
  app.saved.set('wb-project-search-cache-v4/crossref',JSON.stringify([{key:JSON.stringify(['crossref','10.1234/old']),
    at:new Date(Date.now()-7*3600*1000).toISOString(),records:[{kind:'paper',title:'Old',doi:'10.1234/old',sources:['Crossref']}]}]));
  const result=await app.find('10.1234/old','crossref');
  assert.equal(result.records.length,0);
  assert.equal(result.reports[0].cachedAt,undefined);
  assert.match(result.reports[0].officialUrl,/search\.crossref\.org/);
});

test('a Crossref dataset registration is not labelled a paper even when its DOI matches',async()=>{
  const app=engine(()=>({message:{DOI:'10.1234/data',title:['Microscopy data'],type:'dataset'}}));
  const result=await app.find('10.1234/data','crossref');
  assert.equal(result.records.length,0);
  assert.equal(result.reports[0].status,'ok');
});

test('one-source retry preserves the other successes and failures without requesting them again', async()=>{
  const app=engine(()=>{throw Error('unexpected request');});
  const calls=[];
  const search=async(q,{source})=>{
    calls.push(source);
    if (source==='openalex' || source==='pubmed' && calls.filter(s=>s===source).length===1) throw Error('offline');
    return {records:[{pmid:'12345',title:'Fixture',url:'https://pubmed.ncbi.nlm.nih.gov/12345/'}]};
  };
  app.window.WBExtraSources=app.window.WBSkillSources={search};
  const api=app.window.WBOnlineSearch, query='PMID:12345';
  const first=await api.search(query);
  assert.equal(first.reports.filter(r=>r.status==='error').length,2);
  assert.equal(first.records.length,1);
  assert.deepEqual(calls,['europepmc','pubmed','openalex']);
  const second=await api.search(query,{retrySource:'pubmed'});
  assert.deepEqual(calls.slice(3),['pubmed']);
  assert.equal(second.reports.find(r=>r.sourceId==='europepmc').retainedFromPreviousAttempt,true);
  assert.equal(second.reports.find(r=>r.sourceId==='openalex').status,'error');
  assert.deepEqual([...second.records[0].sources].sort(),['Europe PMC','PubMed']);
  await assert.rejects(api.search(query,{retrySource:'europepmc'}),/重试来源/);
  await assert.rejects(api.search(query,{retrySource:'crossref'}),/重试来源/);
  await assert.rejects(api.search('PMID:54321',{retrySource:'openalex'}),/重试来源/);
  await api.search(query,{retryFailed:true});
  assert.deepEqual(calls.slice(3),['pubmed','openalex']);
});

test('refresh bypasses a fresh cache, retains its provenance on failure, recovers with live data',async()=>{
  let calls=0;
  const app=engine(()=>{throw Error('unexpected request');});
  const api=app.window.WBOnlineSearch, query='10.1234/example', scope='crossref';
  app.window.WBSkillSources={search:async()=>{
    if (++calls===2) throw Error('provider unavailable');
    return {records:[{title:'Fixture '+calls,doi:query}]};
  }};
  await api.search(query,{scope});
  const cached=await api.search(query,{scope});
  assert.equal(calls,1);
  const snapshots=[];
  const fallback=await api.search(query,{scope,refresh:true,onUpdate:r=>snapshots.push(r)});
  assert.equal(calls,2);
  assert.equal(snapshots[0].reports[0].status,'pending');
  assert.equal(snapshots[0].records[0].title,'Fixture 1');
  assert.equal(fallback.reports[0].status,'error');
  assert.equal(fallback.reports[0].cachedAt,cached.reports[0].cachedAt);
  assert.equal(fallback.records[0].title,'Fixture 1');
  const live=await api.search(query,{scope,retrySource:'crossref'});
  assert.equal(live.reports[0].cachedAt,undefined);
  assert.equal(live.records[0].title,'Fixture 3');
  assert.equal(api.cached(query,scope).records[0].title,'Fixture 3');
});

test('retry after cancellation leaves unrequested, unfinished providers explicitly cancelled',async()=>{
  const app=engine(()=>{throw Error('unexpected request');});
  const api=app.window.WBOnlineSearch, query='PMID:12345', request=new AbortController();
  const calls=[];
  app.window.WBExtraSources=app.window.WBSkillSources={search:async(q,{source,signal})=>{
    if (signal) signal.throwIfAborted();
    calls.push(source);
    return {records:[]};
  }};
  await assert.rejects(api.search(query,{signal:request.signal,onUpdate:()=>request.abort()}),{name:'AbortError'});
  const response=await api.search(query,{retrySource:'pubmed'});
  assert.deepEqual(calls,['pubmed']);
  assert.deepEqual(Array.from(response.reports,r=>r.status),['cancelled','ok','cancelled']);
});

test('all-cached replay emits a single settled update without fictitious pending providers',async()=>{
  const app=engine(()=>{throw Error('unexpected request');});
  let calls=0;
  const search=async()=>{calls++;return {records:[]};};
  app.window.WBExtraSources=app.window.WBSkillSources={search};
  const api=app.window.WBOnlineSearch, query='PMID:12345';
  await api.search(query);
  const states=[];
  const result=await api.search(query,{onUpdate:r=>states.push(r.pending)});
  assert.equal(calls,3);
  assert.deepEqual(states,[0]);
  assert(result.reports.every(report=>report.cachedAt && report.sourceId));
});
