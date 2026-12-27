const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const scripts = path.join(__dirname,'../src/legacy/scripts');
function source(prefix) {
  return fs.readFileSync(path.join(scripts,fs.readdirSync(scripts).find(name => name.startsWith(prefix))), 'utf8');
}
function loadAPI(prefixes, provider) {
  const window = {WBSearchPrivacy:{fetch:async (url, options) => {
    options.signal?.throwIfAborted();
    const value = await provider(new URL(url),options);
    return {ok:true,status:200,json:async () => value,text:async () => value};
  }}};
  const context = {window,URL,URLSearchParams,AbortSignal,AbortController,performance,setTimeout,clearTimeout};
  for (const prefix of prefixes) vm.runInNewContext(source(prefix),context);
  return window;
}
function record(id,gene,{aliases=[],taxon=9606,reviewed=true,name=gene}={}) {
  return {primaryAccession:id,genes:[{geneName:{value:gene},synonyms:aliases.map(value => ({value}))}],
    entryType:reviewed?'UniProtKB reviewed (Swiss-Prot)':'UniProtKB unreviewed (TrEMBL)',
    organism:{taxonId:taxon},proteinDescription:{recommendedName:{fullName:{value:name}}},sequence:{value:'AAAA'}};
}
test('UniProt groups exact symbols ahead of aliases, checks taxon and deduplicates',async () => {
  const db = loadAPI(['0194'], () => ({results:[
    record('P00001','FOO',{aliases:['MYC']}),record('P00002','MYCN'),record('P00003','MYC',{taxon:10090}),
    record('P00004','MYC',{reviewed:false}),record('P00004','MYC',{reviewed:false})]}));
  const rows = await db.WorkbenchProteinLookup.search('MYC');
  assert.deepEqual(Array.from(rows,r=>r.accession),['P00004','P00001']);
  assert.match(rows[1].matchReason,/别名/);
});
test('UniProt rejects wrong accession, honors declared old accession and exact requested isoform',async () => {
  const item=record('P00001','X');
  const engine=loadAPI(['0194'],()=>item).WorkbenchProteinLookup;
  assert.equal((await engine.search('P00002')).length,0);
  item.secondaryAccessions=['P00002'];
  assert.equal((await engine.search('P00002'))[0].accession,'P00001');
  assert.equal((await engine.search('P00002-2')).length,0);
  assert.equal((await engine.search('P00001 @10090')).length,0);
});
test('UniProt protein names require a complete phrase with boundaries',async () => {
  const engine=loadAPI(['0194'],url => ({results:url.searchParams.get('query').includes('protein_name')?
    [record('P00002','ABC',{name:'malate binding proteinase'}),record('P00001','DEF',{name:'malate-binding protein alpha'})]:[]})).WorkbenchProteinLookup;
  const rows=await engine.search('malate binding protein');
  assert.equal(rows.length,1);
  assert.equal(rows[0].matchLevel,1);
});
const header='Entry\tGene Names (primary)\tGene Names (synonym)\tProtein names\tOrganism (ID)\tOrganism';
function tsv(...rows) {return [header,...rows.map(r=>r.join('\t'))].join('\n')+'\n';}
test('Reactome uses verified target aliases, excludes wrong species and disease pathways',async () => {
  const row={stId:'R-HSA-101',speciesName:'Homo sapiens',schemaClass:'Pathway',displayName:'Normal',isInDisease:false,isInferred:false};
  const engine=loadAPI(['0152'],url=>{
    if(url.host==='rest.uniprot.org') return tsv(['P00001','FAKE1','OLD1','alpha',9606,'Homo sapiens (Human)'],
      ['P00002','OLD1','','other',10090,'Mus musculus']);
    if(url.pathname.includes('/mapping/')) {
      assert.match(url.pathname,/P00001/);
      return [row,row,{...row,stId:'R-HSA-222',isInDisease:true},{...row,stId:'R-HSA-223',isInferred:true}];
    }
    return [];
  }).WBTargetData;
  const result=await engine.lookup('old1',{online:true});
  assert.equal(result.target.matchedBy,'基因别名');
  assert.equal(result.mappingExamined,4);
  assert.equal(result.pathways.length,1);
  assert.equal(result.mappingStatus,'ok');
});
test('Reactome unmapped, ambiguous alias and offline states do not query pathways',async () => {
  let calls=0;
  const engine=loadAPI(['0152'],url=>{
    calls++;assert.equal(url.host,'rest.uniprot.org');
    return tsv(['P00001','FIRST','OLD','alpha',9606,'Human'],['P00002','SECOND','OLD','beta',9606,'Human']);
  }).WBTargetData;
  await assert.rejects(engine.lookup('OLD',{online:true}),/P00001、P00002/);
  await assert.rejects(engine.lookup('UNKNOWN',{online:true}),e=>e.resolvedEmpty);
  await assert.rejects(engine.lookup('OLD',{online:false}),/离线/);
  assert.equal(calls,2);
});
test('ChEMBL separates preferred, synonym and phrase from substring-only matches',async () => {
  const compound=(id,name,alias)=>({molecule_chembl_id:id,pref_name:name,molecule_synonyms:alias?[{molecule_synonym:alias}]:[]});
  const engine=loadAPI(['0194','0201'],()=>({molecules:[
    compound('CHEMBL1','ASPIRINASE'), compound('CHEMBL2','SODIUM ASPIRIN'), compound('CHEMBL3','Alternate','Aspirin'),
    compound('CHEMBL4','ASPIRIN'),compound('CHEMBL4','ASPIRIN')],page_meta:{next:'page2'}})).WorkbenchDrugData;
  const result=await engine.search('Aspirin');
  assert.deepEqual(Array.from(result.entries,r=>r.id),['CHEMBL4','CHEMBL3','CHEMBL2']);
  assert.match(result.warnings.join(' '),/5.*3/);
  assert.match(result.warnings.join(' '),/另有记录/);
});
test('ChEMBL rejects wrong returned identifiers and exact structure-key mismatches',async () => {
  const engine=loadAPI(['0194','0201'],url=>url.search?
    {molecules:[{molecule_chembl_id:'CHEMBL7',molecule_structures:{standard_inchi_key:'wrong'}}]}:
    {molecule_chembl_id:'CHEMBL2'}).WorkbenchDrugData;
  await assert.rejects(engine.search('CHEMBL4'),/不一致/);
  assert.equal((await engine.search('AAAAAAAAAAAAAA-BBBBBBBBBB-C')).entries.length,0);
});

test('ChEMBL mechanism requires target identity and direct evidence; limited empty page stays explicit',async () => {
  const target={target_chembl_id:'CHEMBL42',tax_id:9606,target_type:'SINGLE PROTEIN',target_components:[{accession:'P00001'}]};
  const engine=loadAPI(['0194','0199'],url => {
    if (url.pathname.includes('/target.')) return {targets:[target,{...target,tax_id:10090}]};
    return {mechanisms:[{target_chembl_id:'CHEMBL42',molecule_chembl_id:'CHEMBL12',direct_interaction:0,action_type:'test'},
      {target_chembl_id:'CHEMBL41',molecule_chembl_id:'CHEMBL12',direct_interaction:1,action_type:'test'}],page_meta:{next:'page2'}};
  }).WorkbenchDrugEvidence;
  const result=await engine.search('P00001');
  assert.equal(result.status,'no-evidence');
  assert.match(result.warnings.join(' '),/后续页/);
});
function ppiPlan(provider) {
  const code=source('0080');
  const begin=code.indexOf('const designSearch =');
  const end=code.indexOf('function createEngineOnlineView',begin);
  return vm.runInNewContext(code.slice(begin,end)+'\ndesignSearch',{URL,designProviders:provider,plannerTasks:{structure:{label:'Structure'}}});
}
test('PPI title filter treats MYC/MYCN as distinct and distinguishes full phrases',async () => {
  const rows=[
    {title:'MYCN protein structure'},{title:'MYC structure in a cell'},
    {title:'MYC crystal structure'},{title:'MYC protein structure'}];
  const plan=ppiPlan({crossref:async()=>rows,papers:async()=>rows,pubmed:async()=>rows});
  const {jobs}=plan.make({title:'Structure'},'','MYC');
  const paper=jobs.find(j=>j.kind==='papers');
  assert.ok(paper);
  const keep=await paper.attempts.find(a=>a.db==='Crossref').call();
  assert.deepEqual(Array.from(keep,r=>r.title),['MYC crystal structure','MYC protein structure']);
  const labelled=await paper.attempts.find(a=>a.db==='PubMed').call();
  assert.match(labelled.find(r=>r.title.startsWith('MYCN')).tags[0],/1\/2/);
});
test('PPI preserves PERK versus pERK as separate queries; lowercase ambiguity makes no network job',() => {
  const plan=ppiPlan({});
  const keys=plan.make({title:'Structure'},'','PERK,pERK').jobs.map(j=>j.key);
  assert.ok(keys.includes('protein:EIF2AK3'.toLowerCase()));
  assert.ok(keys.includes('protein:mapk1'));
  assert.ok(keys.includes('protein:mapk3'));
  assert.equal(plan.make({title:'Structure'},'','perk').jobs.length,0);
});
test('Single-protein pathway and structure searches request precise identifiers for a modification state',async () => {
  const db=loadAPI(['0152','0194'],()=>{throw Error('unexpected network query');});
  await assert.rejects(db.WBTargetData.lookup('pERK',{online:true}), e=>e.ambiguousState && /MAPK1/.test(e.message));
  await assert.rejects(db.WorkbenchProteinLookup.search('pERK @9606'),/磷酸化状态/);
  await assert.rejects(db.WorkbenchProteinLookup.search('perk'),/EIF2AK3/);
});
test('Structure selector requires a choice for equivalent hits and stale responses cannot replace current choices',async () => {
  const nodes=new Map();
  function node(id) {
    if (nodes.has(id)) return nodes.get(id);
    const el={handlers:{},dataset:{},value:'',hidden:false,options:[],addEventListener(type,fn){this.handlers[type]=fn;},
      dispatchEvent(){},replaceChildren(...children){this.options=children;},prepend(x){this.options.unshift(x);}};
    nodes.set(id,el);return el;
  }
  let release;
  const entries=[{accession:'P00001',matchLevel:3,matchReason:'基因别名'},{accession:'P00002',matchLevel:3,matchReason:'基因别名'}];
  const calls=[];
  const window={WorkbenchProteinLookup:{search:async term=>term==='first'?new Promise(r=>{release=r;}):entries,
    structures:async (...args)=>{calls.push(args);}},WorkbenchProteinFeedback:{failureText:e=>String(e)}};
  vm.runInNewContext(source('0197'),{window,document:{getElementById:node},AbortController,AbortSignal,Option:class {},CustomEvent:class {}});
  const form=node('pv-target-search'),input=node('pv-target');
  input.value='first';
  const old=form.handlers.submit({preventDefault(){}});
  input.value='second';
  await form.handlers.submit({preventDefault(){}});
  release([{accession:'P00003',matchLevel:4}]);await old;
  assert.equal(node('pv-results').dataset.awaitingChoice,'true');
  assert.equal(node('pv-protein-choice').value,'');
  assert.equal(node('pv-protein-choice').options.length,3);
  assert.equal(calls.length,0);
});

test('AlphaFold requires the exact reference sequence and distinguishes reference and variant structures',async () => {
  const m={uniprotAccession:'P00001',modelEntityId:'AF-P00001-F1',sequence:'AAAA',sequenceStart:1,sequenceEnd:4,
    cifUrl:'https://alphafold.ebi.ac.uk/files/AF-P00001-F1-model_v6.cif'};
  const engine=loadAPI(['0194'],()=>[m,{...m,sequence:'AATA'},{...m,isComplex:true},{...m,uniprotAccession:'P00002'}]).WorkbenchProteinLookup;
  const result=await engine.structures({accession:'P00001',sequence:'AAAA',length:4,name:'Alpha',variant:'A2T'});
  assert.equal(result.predicted.length,1);
  assert.equal(result.predicted[0].variantStatus,'reference');
  assert.equal(result.experimental.length,0);
});
test('Open Targets screens species locally and records unconfirmed provider failure separately',async () => {
  let n=0;
  const api=loadAPI(['0194','0196'],()=>{n++;throw Error('offline');}).WorkbenchTractability;
  assert.equal((await api.search({accession:'P00001',taxon:10090})).status,'nonhuman');
  assert.equal(n,0);
  assert.equal((await api.search({accession:'P00001',taxon:9606})).status,'unavailable');
  assert.equal(n,1);
});
test('PDBe contact lookup and RCSB CCD reject records for a different structure or ligand',async () => {
  const win=loadAPI(['0194','0198','0202'],()=>({wrong:[],chem_comp:{id:'ADP'}}));
  await assert.rejects(win.WorkbenchPocketData.search('1ATP'),/缺少该结构/);
  assert.equal((await win.WorkbenchPocketData.search('AF-P00558-F1')).sites.length,0);
  await assert.rejects(win.WorkbenchDrugCCD.lookup('ATP'),/配体编号/);
});

