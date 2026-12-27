// Run with the same Playwright installation used by browser_smoke.cjs.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium}=require('playwright');
const script=name=>path.join(__dirname,'../src/legacy/scripts',name+'.js');
async function run(){
  const browser=await chromium.launch({headless:true,...(process.env.WORKBENCH_QA_BROWSER ? {channel:process.env.WORKBENCH_QA_BROWSER} : {})});
  try{
    const page=await browser.newPage();
    await page.setContent('<main id="cards"></main>');
    for(const name of ['0159-wb-skill-sources','0160-wb-public-resources','0161-wb-project-search-filter','0162-wb-extra-sources','0163-wb-online-search','0166-wb-publication-checks']){
      await page.addScriptTag({path:script(name)});
    }
    const result=await page.evaluate(async()=>{
      window.fixtureCalls=[];
      window.WBSearchPrivacy={isPublic:true,requirePublic(){},fetch:async(url)=>{
        const path=new URL(url).pathname;
        fixtureCalls.push(path);
        if(path.endsWith('/esearch.fcgi')) return Response.json({esearchresult:{idlist:['98765','98766','98767','98768']}});
        if(path.endsWith('/efetch.fcgi')) return new Response('<PubmedArticleSet>'+['98765','98766','98767','98768'].map(id=>
          '<PubmedArticle><MedlineCitation><PMID>'+id+'</PMID><Article><ArticleTitle>Microscopy in cultured cells</ArticleTitle>'+
          '<Abstract><AbstractText>Increased reporter activity was associated with cell viability.</AbstractText></Abstract>'+
          '<PublicationTypeList><PublicationType>'+(id==='98766'?'Review':'Journal Article')+'</PublicationType></PublicationTypeList>'+
          '</Article><CommentsCorrectionsList><CommentsCorrections RefType="'+
          ({98765:'ErratumIn',98766:'CommentIn',98767:'RetractionIn',98768:'ExpressionOfConcernIn'})[id]+
          '"><RefSource>Other article</RefSource></CommentsCorrections></CommentsCorrectionsList></MedlineCitation>'+
          '<PubmedData><ArticleIdList><ArticleId IdType="pmc">PMC'+id+'</ArticleId></ArticleIdList>'+
          '<ReferenceList><Reference><ArticleIdList><ArticleId IdType="doi">10.1234/other</ArticleId></ArticleIdList>'+
          '</Reference></ReferenceList></PubmedData></PubmedArticle>').join('')+'</PubmedArticleSet>');
        if(path.endsWith('/search')) return Response.json({resultList:{result:[{pmcid:'PMC98765',pmid:'98765',source:'MED'}]}});
        if(path.endsWith('/fullTextXML')) return new Response('<article><front><article-meta><article-id pub-id-type="pmc">98764</article-id></article-meta></front><body><fig id="wrong"><label>Fig. 99</label></fig></body></article>');
        throw Error('Unexpected fixture endpoint: '+path);
      }};
      return await window.WBOnlineSearch.search('microscopy',{scope:'pubmed'});
    });
    assert.equal(result.reports[0].count,4);
    assert.deepEqual(result.held.map(row=>row.publicationFlags[0]),['retracted','concern']);
    assert.deepEqual(result.records[0].publicationFlags,['corrected']);
    assert.equal(result.records[0].doi,'');
    assert.equal(result.reports[0].representedCount,1);
    assert.equal(result.records[0].pmid,'98765');
    assert.equal(result.records[0].pmcid,'PMC98765');
    assert.match(result.records[0].evidenceExcerpt,/reporter activity/);
    await page.evaluate(row=>{
      window.WBPublicationChecks.attach(document.querySelector('main'),row);
      document.querySelector('details').open=true;
    },result.records[0]);
    await page.getByRole('button',{name:'查开放全文图号'}).click();
    await page.getByText(/全文标识与题录不能相互核对/).waitFor();
    assert.equal(await page.getByText('Fig. 99').count(),0);
    assert.equal(await page.evaluate(()=>fixtureCalls.length),4);
    await page.close();
    console.log('PASS PubMed full abstract, review exclusion, independent source counts, JATS identity guard', browser.version());
  } finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
