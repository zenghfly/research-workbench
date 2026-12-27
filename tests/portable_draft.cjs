(function(){
  'use strict';
  const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
  const {test}=require('node:test');
  globalThis.crypto ||= require('node:crypto').webcrypto;
  const core=require('../src/extensions/portable-draft.js');
  const runtime={window:{},localStorage:{getItem:()=>null},URL};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/legacy/scripts/0144-wb-shared-evidence.js'),'utf8'),runtime);
  const {clean}=runtime.window.WBResearch;
  const record={id:'paper',title:'Test',figure:'Fig. 2',doi:'',url:'',image:'',asset:'',imageName:'',availability:'待核实',annotations:[{id:'a',label:'Note',figure:'Fig. 2a',excerpt:'old',box:[0,.2,.2,.3]}]};
  const evidence={records:[record],bindings:{'route/ref':{record:'paper',annotation:'a',status:'待核实'}}};
  const composer={name:'Figure',width:1120,height:580,font:'sans',version:1,size:15,legend:'',panels:[],selected:''};
  const sample=()=>core.snapshot(evidence,composer);
  const file=async data=>{
    const payload={$schema:'workbench.local-draft/v1',exported_at:new Date().toISOString(),source_workbench_version:'test',author:'',...data,images:{}};
    return {...payload,draft_sha256:await core.fingerprint(payload)};
  };
  test('source annotations, bindings and active canvas round trip through the actual editor data model',async()=>{
    const draft=await file(sample());await core.validateFile(draft,clean);
    assert.equal(JSON.stringify(core.unpack(draft)),JSON.stringify(evidence));
    assert.deepEqual(core.differences(sample(),draft),[]);
    assert.deepEqual(draft.composer_snapshots[0].canvas,composer);
  });
  test('changed bytes, unknown protocol, duplicate notes, broken references and missing images fail before writes',async()=>{
    const changed=await file(sample());changed.author='edited';await assert.rejects(()=>core.validateFile(changed,clean),/SHA-256/);
    changed.$schema+='x';await assert.rejects(()=>core.validateFile(changed,clean),/协议/);
    for(const mutate of [
      d=>d.annotations.push(d.annotations[0]),d=>d.evidence_bindings[0].annotation='wrong',
      d=>d.sources[0].image='missing',d=>d.composer_snapshots[0].canvas.panels.push({id:'bad'}),d=>d.annotations[0].box=[2,3,4,5]
    ]){
      const d=sample();mutate(d);await assert.rejects(async()=>core.validateFile(await file(d),clean));
    }
  });
  test('merges independent annotations, keeps conflicting local content by default, handles explicit per-item selections',()=>{
    const previous=sample(),incoming=sample();incoming.annotations[0].excerpt='incoming';
    incoming.annotations.push({...incoming.annotations[0],panel_id:'other'});
    incoming.composer_snapshots[0].canvas.name='New';
    const choices=core.differences(previous,incoming);
    assert.equal(choices.filter(c=>c.conflict).length,2);
    const kept=core.merge(previous,choices);assert.equal(kept.annotations[0].excerpt,'old');assert.equal(kept.annotations.length,2);assert.equal(kept.composer_snapshots[0].canvas.name,'Figure');
    choices.find(c=>c.kind==='annotations'&&c.conflict).useFile=true;
    const mixed=core.merge(previous,choices);assert.equal(mixed.annotations[0].excerpt,'incoming');assert.equal(mixed.composer_snapshots[0].canvas.name,'Figure');core.checkStructure(mixed,clean);
  });
  test('when one storage write fails, all previous values survive',()=>{
    const memory=new Map([['records','before']]);const store={getItem:k=>memory.get(k)??null,setItem:(k,v)=>{if(k==='bad')throw Error('quota');memory.set(k,v);},removeItem:k=>memory.delete(k)};
    assert.throws(()=>core.writeStores(store,[['records','new'],['created','ok'],['bad','failure']]),/quota/);
    assert.deepEqual([...memory],[['records','before']]);
    const undo=core.writeStores(store,[['records','ok']]);assert.equal(memory.get('records'),'ok');undo();assert.equal(memory.get('records'),'before');
  });
  test('change count includes additions, deletions and edits relative to downloaded snapshot',async()=>{
    const previous=sample(),incoming=sample();
    const a=await core.indexSnapshot(previous);incoming.annotations[0].label='Edit';incoming.evidence_bindings=[];incoming.sources.push({...incoming.sources[0],id:'other'});
    assert.equal(core.deltaCount(a,await core.indexSnapshot(incoming)),3);
    assert.equal(core.deltaCount(a,await core.indexSnapshot(previous)),0);
  });
})();
