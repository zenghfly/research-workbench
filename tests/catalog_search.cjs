const test = require('node:test');
const assert = require('node:assert/strict');
global.window = {};
require('../src/legacy/scripts/0243-wb-catalog-match.js');
const {reference,references,normalize,compile,valueText} = window.WBCatalogMatch;
const match = (query,text) => compile(query).matches(normalize(text));

test('identifiers retain their namespace and full value', () => {
  const ids=references('PMID:40118060','https://doi.org/10.1234/Example?ref=1','PMC98765');
  assert.deepEqual([...ids].sort(),['doi:10.1234/example','pmcid:PMC98765','pmid:40118060']);
  assert.equal(ids.has('pmid:4011806'),false);
  assert.deepEqual(reference('https://pubmed.ncbi.nlm.nih.gov/40118060/#fig'),{kind:'pmid',id:'40118060'});
});
test('terms can be reordered and preserve target boundaries', () => {
  assert(match('2010 Culler','Culler_2010_作者稿.pdf'));
  assert(match('TNF-α','TNF alpha'));
  assert(match('ERK','pERK2（细胞内）'));
  assert(!match('PERK','pERK'));
  assert(!match('pERK','PERK'));
  assert(match('pERK','(pERK)'));
  assert(!match('MYC','MYCN'));
  assert(!match('!!!','Culler'));
  assert(match('','Culler'));
  assert(!match('secret',valueText({secret:'ERK'})));
});
