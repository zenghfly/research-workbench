'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

function setup(respond) {
  const storage=new Map();
  const window={WBSearchPrivacy:{isPublic:true,requirePublic(){},async fetch(url){
    return Response.json(respond(new URL(url)));
  }}};
  const sandbox=vm.createContext({window,AbortController,URL,URLSearchParams,setTimeout,clearTimeout,performance,
    localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)}});
  for(const file of ['0159-wb-skill-sources','0160-wb-public-resources','0161-wb-project-search-filter','0162-wb-extra-sources','0163-wb-online-search']){
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/legacy/scripts/'+file+'.js'),'utf8'),sandbox);
  }
  return window;
}
const title='Microscopy in cultured cells';
const abstract='Increased reporter activity was associated with cell viability.';
const article=(key,details={})=>({DOI:'10.1234/'+key,title:[title],abstract,type:'journal-article',...details});

test('an original, a correction notice and a retracted paper keep distinct roles in the project and by DOI',async()=>{
  const paper=article('original',{'updated-by':[{type:'correction',DOI:'10.1234/notice'}]});
  const corrections=article('notice',{'update-to':[{type:'correction',DOI:'10.1234/original'}]});
  const retracted=article('withdrawn',{'updated-by':[{type:'retraction'}]});
  const response=setup(url=>{
    if(url.pathname!=='/works') return {message:retracted};
    const selected=url.searchParams.get('select').split(',');
    assert(selected.includes('updated-by') && selected.includes('update-to'));
    assert(!selected.includes('subtype'));
    return {message:{items:[paper,corrections,retracted,article('caution',{'updated-by':[{type:'expression_of_concern'}]})]}};
  });
  const api=response.WBOnlineSearch;
  const project=await api.search('microscopy',{scope:'crossref'});
  assert.equal(project.records.length,1);
  assert.deepEqual([...project.records[0].publicationFlags],['corrected']);
  assert.deepEqual(Array.from(project.held,row=>row.publicationFlags[0]),['correctionNotice','retracted','concern']);
  assert.equal(project.records[0].relatedDOIs[0].type,'notice');
  assert.equal(project.records[0].relatedDOIs[0].doi,corrections.DOI);
  assert.equal(project.held[0].relatedDOIs[0].type,'original');
  assert.equal(project.held[0].relatedDOIs[0].doi,paper.DOI);
  assert.equal(project.reports[0].representedCount,1);
  assert.equal(api.cached('microscopy','crossref').held.length,3);
  const exact=await api.search('10.1234/withdrawn',{scope:'crossref'});
  assert.equal(exact.records[0].retracted,true);
  assert.equal(exact.held.length,0);
});

test('preprint survives multi-source DOI merging, and posted content is not assumed to be a preprint',async()=>{
  const w=setup(url=>{
    if(url.hostname.includes('crossref'))return {message:{items:[
      article('pre', {type:'posted-content',relation:{'is-preprint-of':[{id:'10.1234/other'}]}}),
      article('uncertain',{type:'posted-content'}),article('final')
    ]}};
    if(url.hostname.includes('openalex'))return {results:[{id:'https://openalex.org/W8',display_name:title,doi:'10.1234/o',type:'preprint'}]};
    if(url.hostname.includes('ebi.'))return {resultList:{result:[{source:'PPR',id:'PPR712',title,doi:'10.1234/p',abstractText:abstract}]}};
    return {result:{'12345':{uid:'12345',pubtype:['Preprint'],title}}};
  });
  const cross=await w.WBOnlineSearch.search('microscopy',{scope:'crossref'});
  assert.deepEqual(Array.from(cross.records,row=>row.doi),['10.1234/final','10.1234/pre','10.1234/uncertain']);
  assert.equal(cross.records[1].publicationType,'preprint');
  assert.deepEqual([...cross.records[2].publicationFlags],['posted']);
  const oa=(await w.WBExtraSources.search('microscopy',{source:'openalex'})).records[0];
  const pmc=(await w.WBExtraSources.search('microscopy',{source:'europepmc'})).records[0];
  const pm=(await w.WBSkillSources.search('PMID:12345',{source:'pubmed'})).records[0];
  for(const row of [oa,pmc,pm])assert.equal(row.publicationType,'preprint');
  const merged=w.WBPublicationMetadata.merge([{title,doi:'https://doi.org/10.1234/Pre',sources:['A']},cross.records[1]]);
  assert.equal(merged.length,1);
  assert.equal(merged[0].publicationType,'preprint');
  assert.equal(merged[0].relatedDOIs[0].type,'published');
  assert.equal(merged[0].relatedDOIs[0].doi,'10.1234/other');
  assert.equal(merged[0].doi,'10.1234/pre');
  assert.equal(w.WBPublicationMetadata.relatedDOIs([null,{type:'bad',doi:'10.1234/bad'},{type:'published',doi:'javascript:error'}]).length,0);
});

test('conflicting identifiers do not borrow an abstract or notice from an ambiguous bridge in any provider order',()=>{
  const m=setup().WBPublicationMetadata;
  const doi='10.1234/shared';
  const rows=[{doi,abstract:'Unknown attribution'},{doi,pmid:'81',abstract:'short'},
    {doi,pmid:'82',retracted:true},{pmid:'81',pmcid:'PMC391'}].map((r,i)=>({...r,kind:'paper',title,sources:[String(i)]}));
  for(const list of [rows,rows.toReversed(),[rows[1],rows[3],rows[0],rows[2]]]){
    const merged=m.merge(list);
    assert.equal(merged.length,4);
    assert(merged.every(row=>m.held(row)&&row.publicationFlags.includes('conflict')));
    assert.equal(merged.find(r=>r.pmid==='81'&&r.doi).abstract,'short');
    assert(!merged.find(r=>!r.pmid).retracted);
    assert(!m.same(merged.find(r=>r.pmid==='82'),merged.find(r=>!r.pmid)));
  }
});

test('duplicate provider rows retain adverse notices, articles and datasets with a shared DOI stay separate',async()=>{
  const w=setup(()=>({message:{items:[article('dup'),article('dup',{'update-to':[{type:'retraction'}]})]}}));
  const output=await w.WBOnlineSearch.search('microscopy',{scope:'crossref'});
  assert.equal(output.records.length,0);
  assert.equal(output.held.length,1);
  assert(output.held[0].publicationFlags.includes('retractionNotice'));
  const a={kind:'paper',title,doi:'10.1234/test',url:'https://example.com'};
  const b={...a,kind:'dataset'};
  assert.equal(w.WBPublicationMetadata.merge([a,b]).length,2);
  assert(!w.WBPublicationMetadata.same(a,b));
});

test('title-based notices require publication-specific wording',()=>{
  const m=setup().WBPublicationMetadata;
  assert.equal(m.classify({title:'Correction of the imaging error'}).publicationFlags.length,0);
  assert.equal(m.classify({title:'Retraction of a cell protrusion'}).publicationFlags.length,0);
  assert.equal(m.classify({title:'Retraction: a disputed study'}).publicationFlags[0],'retractionNotice');
  assert.equal(m.classify({title:'Author Correction: a study'}).publicationFlags[0],'correctionNotice');
});
