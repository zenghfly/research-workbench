const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'../src/legacy/scripts');
const source=name=>fs.readFileSync(path.join(root,name),'utf8');
function harness(){
  const window=new EventTarget();
  const saved=new Map(),store={getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
  const document=new EventTarget();document.querySelectorAll=()=>[];
  const sandbox={window,document,sessionStorage:store,localStorage:store,Event,AbortController,AbortSignal,Date,URL};
  let calls=0;
  window.fetch=async(input,opts)=>{calls++;return {input,signal:opts.signal};};
  vm.runInNewContext(source('0003-wb-optical-first-frame.js'),sandbox);
  return {window,sandbox,calls:()=>calls};
}
test('local is the default, explicit public mode is reversible and aborts a live request',async()=>{
  const {window,calls}=harness(),p=window.WBSearchPrivacy;
  assert.equal(p.isPublic,false);
  await assert.rejects(p.fetch('https://example.org'),/仅检索本地/);
  assert.equal(calls(),0);
  p.setPublic(true);
  const response=await p.fetch('https://example.org',{signal:new AbortController().signal});
  assert.equal(calls(),1);
  p.setPublic(false);
  assert(response.signal.aborted);
  await assert.rejects(p.fetch('https://example.org'));
  assert.equal(calls(),1);
});
test('each source uses its six-hour cache; local-only reading issues zero queries',async()=>{
  const {window,sandbox}=harness();
  let hits=0;
  window.WBProjectSearch={reference:()=>null,sourceQuery:q=>q,requested:()=>({mode:'reference'}),matches:()=>true};
  window.WBSkillSources={search:async()=>{hits++;return {records:[{title:'Public record',doi:'10.1234/test',sources:['Crossref']}],reports:[{name:'Crossref',status:'ok',count:1}]};}};
  vm.runInNewContext(source('0163-wb-online-search.js'),sandbox);
  const api=window.WBOnlineSearch, privacy=window.WBSearchPrivacy;
  assert.equal(api.cached('optics','crossref').records.length,0);
  await assert.rejects(api.search('optics',{scope:'crossref'}));
  assert.equal(hits,0);
  privacy.setPublic(true);
  const live=await api.search('optics',{scope:'crossref'});assert(live.reports[0].retrievedAt);
  const cached=await api.search('optics',{scope:'crossref'});assert(cached.reports[0].cachedAt);
  privacy.setPublic(false);
  await assert.rejects(api.search('optics',{scope:'crossref',refresh:true}),/仅检索本地/);
  await assert.rejects(api.search('optics',{scope:'crossref',retrySource:'crossref'}),/仅检索本地/);
  assert.equal(api.cached('optics','crossref').records[0].doi,'10.1234/test');
  assert.equal(api.cached('unpublished','crossref').records.length,0);
  assert.equal(hits,1);
});

