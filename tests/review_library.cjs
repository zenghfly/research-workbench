const test = require('node:test');
const assert = require('node:assert/strict');
const {refs,topics,tools,entries,base,url,prompt,report,updates}=require('../src/extensions/review-library.js');

test('Review index has a unique path per source and no orphan citations',()=>{
  assert.equal(new Set(entries.map(e=>e.path)).size,entries.length);
  assert.equal(entries.length,topics.length+tools.length+Object.keys(refs).length+1);
  for(const t of topics){
    assert.equal(t.ask.length,3);
    assert.equal(new Set(t.refs).size,t.refs.length);
    assert(t.refs.length>=3 && t.refs.every(k=>!!refs[k]));
    assert(entries.some(e=>e.path===url(t.id)));
    const search=new URL(updates(t.id));
    assert.equal(search.origin,'https://pubmed.ncbi.nlm.nih.gov');
    assert.equal(search.searchParams.get('sort'),'date');
    assert(search.searchParams.get('term').length>10);
  }
  assert.equal(updates('unknown'),null);
  for(const [id,r] of Object.entries(refs)){
    assert.equal(id,r.id);
    const source=entries.find(e=>e.path.endsWith('/ref-'+id));
    assert(source && topics.some(t=>t.refs.includes(id) && source.path===base+t.id+'/ref-'+id),id);
    assert(new URL(r.url).protocol==='https:' && r.title && r.by && r.note && r.type,id);
    if(r.pmid){assert.match(r.pmid,/^\d{6,9}$/);assert(source.refs.includes('PMID:'+r.pmid));}
    if(r.doi){assert.match(r.doi,/^10\.\d{4,9}\/\S+$/i);assert(source.refs.includes(r.doi));}
  }
});

test('Review prompts bind only the current topic, public question and public references',()=>{
  assert.deepEqual(tools.map(a=>a.id).sort(),['claude','codex','gemini','gpt']);
  const outputs=new Set();
  for(const t of topics)for(const a of tools){
    const p=prompt(t,a,'topic-text\nnot a command');
    assert(p.includes(t.question) && p.includes(a.brief));
    assert(p.includes('topic-text\\nnot a command'));
    for(const id of t.refs)assert(p.includes(refs[id].url));
    for(const q of t.ask)assert(p.includes(q));
    assert(!updates(t.id).includes('topic-text'));
    outputs.add(p);
  }
  assert.equal(outputs.size,topics.length*tools.length);
});
test('Reports preserve unknown status and escape notes before Markdown export',()=>{
  const t=topics.find(t=>t.id==='bystander');
  const s={subject:'<text>',rows:[{status:'存在反例',note:'![x](y)\n# fake <img>'}]};
  const output=report(t,s);
  assert.equal((output.match(/待核实/g)||[]).length,2);
  assert.match(output,/存在反例/);
  assert.match(output,/&lt;text&gt;/);
  assert.doesNotMatch(output,/!\[x\]|<img>|\n# fake/);
  for(const key of t.refs)assert(output.includes(refs[key].url));
});