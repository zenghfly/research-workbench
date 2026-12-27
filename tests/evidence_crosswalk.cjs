'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createIndex,panelLocation}=require('../src/extensions/evidence-crosswalk.js');
const load=name=>require('../src/legacy/data/'+name+'.json');
const data={dose:load('0098-dose-response-data'),external:load('0181-ep-source-data'),responseAudit:load('0113-response-audit-data'),
  mechanisms:load('0099-mechanism-data'),figures:load('0143-wb-source-index'),audit:load('0118-credibility-audit-data')};

function card(extra={}) {
  return {title:'Readout',fig:'Fig. 2B',condition:'Condition A',model:'Model 1',readout:'Assay 1',
    url:'https://pubmed.ncbi.nlm.nih.gov/100/',pmid:'100',...extra};
}
function withCards(cards,extra={}) {
  return createIndex({external:[{route:'example',title:'Example',cards}],...extra});
}

test('production records stay separate from their mirrors, assets, works and explicit links',()=>{
  const index=createIndex(data);
  assert.equal(index.records.length,134);
  assert.equal(new Set(index.records.map(r=>r.id)).size,134);
  assert.deepEqual([index.stats.responses,index.stats.external,index.mechanisms.length],[66,68,115]);
  assert.equal(index.query({gap:'missing-asset'}).length,12);
  assert.equal(index.forMechanism('route-erk_fire').includes(index.getRecord('response:gcv:0')),true);
  assert.equal(index.forMechanism('no-such-mechanism').length,0);
  assert.equal(index.externalFor('adcy7','cd4-pge2')?.id,'external:adcy7:4');
  assert.equal(index.externalFor('none',0),null);
  const all=Array.from({length:data.responseAudit.rows.length},(_,i)=>index.responseForAudit(i));
  assert.ok(all.every(Boolean));assert.equal(new Set(all).size,66);
  assert.equal(index.getRecord('response:gcv:0').href,'#response-audit/audit-response-table/response%3Agcv%3A0');
  assert.ok(all.every(x=>x.auditReview?.note && x.auditReview.grade===x.grade));
});

test('source reordering keeps each published number, audit note, archive row and route attached to its record',()=>{
  const baseline=createIndex(data);
  const copy=structuredClone(data);
  for (const items of [...Object.values(copy.dose),...copy.external.map(g=>g.cards)]) {
    assert.ok(items.every(item=>Number.isSafeInteger(item.recordIndex) && item.recordIndex>=0));
    items.reverse();
  }
  copy.external.reverse();
  copy.audit.cases.reverse();
  copy.responseAudit.rows.reverse();
  const reordered=createIndex(copy);
  for(const row of baseline.records) {
    const rebuilt=reordered.getRecord(row.id);
    assert.deepEqual(rebuilt,row,row.id);
    if(row.kind==='external') assert.equal(reordered.externalFor(row.group,row.index),rebuilt);
  }
  const n=copy.responseAudit.rows.length;
  for(let i=0;i<n;i++) assert.equal(reordered.responseForAudit(n-1-i)?.id,baseline.responseForAudit(i).id);
  const alias=reordered.externalFor('adcy7','cd4-pge2');
  assert.equal(alias.href,'#atlas/exogenous-dose-evidence/adcy7/4');
  assert.equal(alias,reordered.getRecord('external:adcy7:4'));
});

test('sparse numbers never recycle a removed link, old inputs still work, and ambiguous identifiers fail explicitly',()=>{
  const d=withCards([card({recordIndex:15,id:'retained'}),card({recordIndex:0})]);
  assert.equal(d.externalFor('example',1),null);
  assert.equal(d.getRecord('external:example:1'),null);
  assert.equal(d.externalFor('example','retained').href,'#atlas/exogenous-dose-evidence/example/15');
  assert.equal(withCards([card(),card()]).externalFor('example',1).id,'external:example:1');
  assert.throws(()=>withCards([card({recordIndex:1}),card({recordIndex:1})]),/duplicate evidence ID/);
  assert.throws(()=>withCards([card({recordIndex:-1})]),/Invalid/);
  assert.throws(()=>withCards([card({id:'same'}),card({id:'same'})]),/Ambiguous/);
  assert.throws(()=>createIndex({dose:{group:[{recordIndex:3},{recordIndex:3}]}}),/duplicate evidence ID/);
});

test('same subpanel preserves different conditions and does not imply the same observation',()=>{
  const d=createIndex(data),a=d.getRecord('response:prsim:0'),b=d.getRecord('response:prsim:1');
  assert.ok(d.related(a.id).samePanel.includes(b));
  assert.notEqual(a.panel,b.panel);
  assert.equal(a.panelId,b.panelId);
  assert.notEqual(a.id,b.id);
  assert.equal(a.condition,'');
  assert.ok(a.sourceDescription);
  assert.ok(a.gaps.some(g=>g.code==='missing-condition'));
  const map=d.getRecord('external:mapk:0'),second=d.getRecord('external:mapk:1');
  assert.equal(map.workId,second.workId);
  assert.ok(d.related(map.id).otherPanel.includes(second));
  assert.ok(map.gaps.some(g=>g.code==='indirect-readout'));
  assert.equal(second.gaps.some(g=>g.code==='indirect-readout'),false);
  assert.ok(d.query({text:a.id}).includes(a));
  assert.ok(d.query({text:'route-erk_fire'}).includes(d.getRecord('response:gcv:0')));
});

test('supplements, extended data, compounds, uncertain locators and absent sources keep their boundaries',()=>{
  const labels=['Fig. 2B','Suppl. Fig. 2B','Extended Data Fig. 2b','Fig. 2A–C','Fig. 2','未能核实 Fig. 2B',''];
  const d=withCards(labels.map(fig=>card({fig})));
  assert.equal(d.works.length,1);
  assert.equal(d.works[0].panels.length,3);
  assert.deepEqual(d.records.map(r=>r.locator),['panel','panel','panel','compound','figure','uncertain','missing']);
  assert.deepEqual(d.related(d.records[0].id).samePanel,[]);
  assert.equal(d.related(d.records[0].id).otherPanel.length,2);
  assert.equal(d.related(d.records[0].id).sameWorkUnresolved.length,4);
  assert.equal(panelLocation('Fig. 2B','未搜索到组合文献图').kind,'uncertain');
  assert.equal(panelLocation('Fig. 2B (see Fig. 3C)').kind,'compound');
  const unknown=withCards([card({url:'',pmid:''}),card({url:'https://example.org/',pmid:''})]);
  assert.equal(unknown.works.length,0);
  assert.ok(unknown.records.every(r=>r.gaps.some(g=>g.code==='missing-source')));
});

test('canonical identifiers may join publications but titles, shared URLs, markers and asset IDs cannot bridge a conflict',()=>{
  const source={id:'s1',title:'Registered article',url:'https://pubmed.ncbi.nlm.nih.gov/100/',pmid:'100',doi:'10.1234/example',pmcid:'PMC120'};
  const d=withCards([card(),card({pmid:'',url:'https://pmc.ncbi.nlm.nih.gov/articles/PMC120/#fig2'}),card({pmid:'',url:'https://doi.org/10.1234/EXAMPLE'})],{audit:{sources:[source]}});
  assert.equal(d.works.length,1);
  assert.ok(d.records.every(r=>r.workId==='doi:10.1234/example'));
  assert.equal(d.works[0].title,'Registered article');
  const conflict=withCards([card({doi:'10.1234/other'}),card()],{audit:{sources:[source]}});
  assert.equal(conflict.works.length,0);
  assert.ok(conflict.records.every(r=>r.gaps.some(g=>g.code==='conflicting-identity')));
  const ambiguous=withCards([card({pmid:'',url:'https://example.org/catalog'})],{audit:{sources:[
    {doi:'10.1234/a',url:'https://example.org/catalog'},{doi:'10.1234/b',url:'https://example.org/catalog'}
  ]}});
  assert.ok(ambiguous.records[0].gaps.some(g=>g.code==='conflicting-identity'));
  const unrelated=withCards([card(),card({pmid:'200',url:'https://pubmed.ncbi.nlm.nih.gov/200/'})]);
  assert.equal(unrelated.works.length,2);
});

test('archive linkage requires unique matching title, figure, URL and module; conflicting grades are withheld',()=>{
  const item={title:'Example',url:'https://doi.org/10.1234/a',panel:'Fig. 2B',credibility:{noteGrade:'旧备注'},imageAsset:'x'};
  const raw=['Example · sys-a','demo','','','','Fig. 2B',item.url];
  const check={token:'demo:0',key:'demo',index:0,title:item.title,sourceUrl:item.url,figure:item.panel,grade:'中',note:'sample'};
  const base={dose:{demo:[item]},mechanisms:[{id:'sys-a',title:'Example'}],audit:{cases:[check]},responseAudit:{rows:[raw]}};
  const same=createIndex(base);
  assert.equal(same.responseForAudit(0).id,'response:demo:0');
  assert.deepEqual(same.responseForAudit(0).auditReview,{grade:'中',note:'sample'});
  const stale=createIndex({...base,responseAudit:{rows:[[...raw.slice(0,5),'Fig. 3G',item.url]]},
    audit:{cases:[{...check,title:'Changed'}]}});
  assert.equal(stale.responseForAudit(0),null);
  assert.equal(stale.getRecord('response:demo:0').auditReview,null);
  assert.equal(stale.getRecord('response:demo:0').grade,'');
  assert.ok(stale.getRecord('response:demo:0').gaps.some(g=>g.code==='conflicting-audit'));
  const dup=createIndex({...base,dose:{demo:[item,{...item}]},audit:{cases:[check,{...check,grade:'高'}]}});
  assert.equal(dup.responseForAudit(0),null);assert.equal(dup.getRecord('response:demo:0').grade,'');
  assert.deepEqual(dup.forMechanism('sys-a'),[]);
});

test('assets for another panel cannot imply a shared subpanel; separate source gaps retain their original words',()=>{
  const first=card({gaps:['At another endpoint','Unreported comparison'],inputDetail:'original input',grade:'original grade',endpoint:'context'});
  const d=withCards([first],{figures:[
    {asset:'x',figure:'Fig. 2C',url:first.url},{asset:'x',figure:'Fig. 2B',url:first.url},
    {asset:'y',figure:'Fig. 2B',url:'https://pubmed.ncbi.nlm.nih.gov/200/'}
  ]});
  assert.equal(d.records[0].figures.length,1);
  assert.equal(d.records[0].figures[0].figure,'Fig. 2B');
  assert.deepEqual(d.records[0].declaredGaps,first.gaps);
  assert.equal(d.records[0].inputDetail,'original input');
  assert.equal(d.records[0].grade,'original grade');
  assert.equal(d.records[0].comparisonStatus,'本索引未登记同批比较关系');
  const invalid=createIndex({dose:{orphan:[{title:'x',panel:'Fig. 2B',imageAsset:'x'}]},
    figures:[{asset:'x',figure:'Fig. 2B'}]});
  assert.deepEqual(invalid.records[0].figures,[]);
});

test('identifier searches accept labels and official links and match complete identifiers only',()=>{
  const d=createIndex(data),id='external:mapk:0';
  for(const keyword of ['PMID 40118060','PMID: 40118060','40118060','https://pubmed.ncbi.nlm.nih.gov/40118060/',
    'DOI: 10.1016/j.cels.2025.101239','https://doi.org/10.1016/j.cels.2025.101239','PMID 40118060 M397']) {
    assert.ok(d.query({text:keyword}).some(r=>r.id===id),keyword);
  }
  for(const keyword of ['PMID 4011806','10.1016/j.cels.2025.10123','PMID 40118060 other-subject']) {
    assert.ok(!d.query({text:keyword}).some(r=>r.id===id),keyword);
  }
  const pmc=withCards([card({pmcid:'PMC1234'})]);
  assert.equal(pmc.query({text:'PMCID: PMC1234'}).length,1);
  assert.equal(pmc.query({text:'PMCID PMC123'}).length,0);
});

test('archive data drift in the displayed model, endpoint or figure status cannot inherit the matched note',()=>{
  const record={title:'Study note',panel:'Fig. 2B',cellType:'Model A',model:'Observation',endpoint:'Endpoint',auditFinding:'review',
    figureStatus:'Acquired',imageAsset:'original-asset',url:'https://pubmed.ncbi.nlm.nih.gov/100/'};
  const check={token:'case:0',key:'case',index:0,title:record.title,sourceUrl:record.url,figure:record.panel,
    figureStatus:record.figureStatus,imageEmbedded:true,grade:'中',note:'Audited'};
  const archive=[record.title,'case',record.cellType,'Observation / 终点：Endpoint · 本轮核查：review',record.figureStatus,record.panel,record.url];
  function build(item,cells=archive) {
    return createIndex({dose:{case:[item]},audit:{cases:[check]},responseAudit:{rows:[cells]}});
  }
  assert.equal(build(record).responseForAudit(0).auditReview.note,'Audited');
  for(const patch of [{cellType:'Model B'},{model:'Another observation'},{endpoint:'Other endpoint'},{figureStatus:'Unavailable'},{auditFinding:'changed note'}]){
    const changed=build({...record,...patch});
    assert.equal(changed.responseForAudit(0),null);
    assert.ok(changed.getRecord('response:case:0').gaps.some(g=>g.code==='archive-mismatch'));
  }
  assert.equal(build(record,[...archive,'outdated methods reference']).responseForAudit(0),null);
  const removed=build({...record,imageAsset:''}).getRecord('response:case:0');
  assert.equal(removed.auditReview,null);
  assert.ok(removed.gaps.some(g=>g.code==='conflicting-audit'));
});

test('panel annotations cannot promote additional subpanels or conflicting asset identifiers into exact links',()=>{
  for(const label of ['Fig. 2B (see panel C)','Fig. 2B (and 3C)','Fig. 2B (C–F)','Fig. 2B（另见 3A）']){
    assert.equal(panelLocation(label).kind,'compound',label);
  }
  assert.equal(panelLocation('Fig. 2B (48 h)').kind,'panel');
  const url='https://pubmed.ncbi.nlm.nih.gov/100/';
  const d=createIndex({dose:{a:[{title:'Test',panel:'Fig. 2B',url,imageAsset:'x'}]},
    audit:{sources:[{url,doi:'10.1234/right',pmid:'100'}]},
    figures:[{asset:'x',figure:'Fig. 2B',url,doi:'10.1234/wrong'}]});
  assert.equal(d.works.length,1);
  assert.deepEqual(d.records[0].figures,[]);
});
