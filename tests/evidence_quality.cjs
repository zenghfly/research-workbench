const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const scripts=path.join(__dirname,'../src/legacy/scripts');
const source=fs.readFileSync(path.join(scripts,'0221-wb-data-validation-analysis.js'),'utf8');
const analysis=vm.runInNewContext(source+'\nWorkbenchDataAnalysis');
const hash='b'.repeat(64);
const meta={sourceHash:hash,knownNodeKeys:new Set(['example/a','example/b'])};
const base={source_kind:'measured',variant_id:'control',input_a_node:'example/a',input_b_node:'example/b',
  cell_background_id:'test-system',perturbation_protocol_id:'test-comparison',timepoint_hours:'1',
  readout_assay_type:'fluorescence',endpoint_class:'reporter',unit:'RFU'};
function batch(name){return ['00','10','01','11'].map((state,i)=>({...base,condition:state,batch:name,
  independent_batch_id:name,sample_id:'sample-'+i,value:String(i)}));}
test('four-state coverage is local to each batch, missing states cannot be pooled',()=>{
  const rows=[...batch('one').slice(0,2),...batch('two').slice(2)];
  const audit=analysis.quadReport(rows,meta);
  assert.equal(audit.batch_completeness.same_batch_all_4_states_count,0);
  assert.equal(audit.publishable_as_evidence,false);
  assert(audit.taint_flags.includes('NO_SAME_BATCH_QUAD'));
  const output=analysis.analyze('four',rows.map(values=>({values})),meta);
  assert.equal(output.sections.length,0);
});
test('one complete batch versus separately identified independent replication',()=>{
  const first=batch('one'),second=batch('two');
  assert.equal(analysis.quadReport(first,meta).evidence_tier,'L2');
  const report=analysis.quadReport([...first,...second],meta);
  assert.equal(report.evidence_tier,'L1');
  assert.equal(report.batch_completeness.independent_replicated_batches,1);
  assert.equal(report.cells['00'].n_samples,2);
  assert.equal(analysis.quadReport([...first,...second].map(r=>({...r,independent_batch_id:'same'})),meta).publishable_as_evidence,false);
  assert.equal(analysis.quadReport([...first,...second].map(r=>({...r,independent_batch_id:''})),meta).evidence_tier,'L2');
  assert(analysis.analyze('four',[...first,...second].map(values=>({values})),meta).sections.length>0);
});
test('unknown units, metadata, nodes, source identity and mock data are ineligible',()=>{
  for(const change of [{unit:'UNDECLARED'},{source_kind:'prediction'},{input_b_node:'bad/foo'},{input_b_node:'example/a'},{cell_background_id:''},{timepoint_hours:'NA'},
    {data_origin:'demo'},{taint_flags:'["SIMULATED"]'},{value:''},{endpoint_class:'death',readout_assay_type:'MTT assay'}]){
    assert.equal(analysis.quadReport(batch('one').map(r=>({...r,...change})),meta).publishable_as_evidence,false);
  }
  assert.equal(analysis.quadReport(batch('one'),{...meta,sourceHash:null}).publishable_as_evidence,false);
  assert.equal(analysis.quadReport(batch('one'),{...meta,demo:true}).evidence_tier,'L5');
  const mixed=batch('one'); mixed[1].readout_assay_type='other';
  assert(analysis.quadReport(mixed,meta).taint_flags.includes('MISSING_OR_MIXED_CONTEXT'));
});
test('renaming, reordering and adding columns to a built-in fixture preserves its origin',()=>{
  const fixtures=JSON.parse(fs.readFileSync(path.join(scripts,'../data/0220-wb-data-validation-examples.json'),'utf8'));
  const checked=analysis.inspect('four',fixtures.four);
  checked.rows.reverse().forEach(r=>{r.values.source_kind='measured';});
  assert(analysis.matchesFixture('four',checked.rows,fixtures.four));
  checked.rows.forEach(r=>{r.values.value=Number(r.values.value).toExponential(10);});
  assert(analysis.matchesFixture('four',checked.rows,fixtures.four));
  checked.rows[0].values.value='42';
  assert.equal(analysis.matchesFixture('four',checked.rows,fixtures.four),false);
});
const statement={cell_background_id:'c1',perturbation_protocol_id:'design-1',timepoint_hours:'2',readout_assay_type:'optical',
  endpoint_class:'reporter',unit:'RFU',entity_id:'HGNC:23',species:'9606',ptm_state:'unmodified',variant:'WT',
  source_kind:'measured',sample_id:'sample1',batch:'batch1',artifact_sha256:hash,source_url:'https://example.org/record',
  record_id:'a',subject:'marker',scope:'system',status:'host_observed',note:'test',direction_claim:'INCREASE'};
const frozen=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/evidence-quality-cases.json'),'utf8'));
for(const sample of frozen.cases){
  test(sample.id+' engineering fixture · '+sample.title,()=>{
    const a=analysis.evidenceLink(statement);
    const b=analysis.evidenceLink({...statement,record_id:'fixture-b',...sample.override});
    assert.equal(analysis.compareLinks(a,b).verdict,sample.expected);
  });
}
test('assertions require identity and matched biological, intervention and readout context',()=>{
  const first=analysis.evidenceLink(statement);
  const compare=changes=>analysis.compareLinks(first,analysis.evidenceLink({...statement,record_id:'b',...changes})).verdict;
  assert.equal(compare({}),'COMPARABLE');
  assert.equal(compare({ptm_state:'unknown'}),'SIDE_BY_SIDE_ONLY');
  assert.equal(compare({readout_assay_type:'metabolic'}),'SIDE_BY_SIDE_ONLY');
  assert.equal(compare({source_kind:'simulated'}),'SIDE_BY_SIDE_ONLY');
  assert.equal(compare({source_kind:'prediction',model_version:'',uncertainty:''}),'MISSING');
  assert.equal(compare({status:'gap'}),'MISSING');
  assert.equal(compare({source_kind:'literature_panel',doi:'10.1234/test',figure_panel:'Fig. 1a'}),'SIDE_BY_SIDE_ONLY');
  assert.equal(compare({source_kind:'literature_panel',doi:'10.1234/test',figure_panel:'Fig. 1'}),'MISSING');
  assert.equal(compare({direction_claim:'DECREASE'}),'CONFLICT');
});
test('conflicts are reported on both original IDs without double counting',()=>{
  const first={...statement,compare_with:'b',ci95_low:'1',ci95_high:'2',decision_threshold:'3'};
  const second={...statement,record_id:'b',compare_with:'a',ci95_low:'4',ci95_high:'5',decision_threshold:'3'};
  const output=analysis.analyze('evidence',[first,second].map(values=>({values})));
  assert.equal(output.comparisons[0].verdict,'CONFLICT');
  assert.equal(output.comparisons.length,1);
  assert.equal(output.evidence_links[0].conflict_partner_ids[0],'b');
  assert.equal(output.evidence_links[1].conflict_partner_ids[0],'a');
});

