
(() => {
  'use strict';
  const endpointLabel = {
    death: '细胞死亡读出', survival: '存活读出', marker: '死亡相关标志',
    proxy: '活性、增殖或其他间接读出', context: '背景或信号读出'
  };
  let library;
  let topicTerms;
  function data(id) {
    const source = document.getElementById(id);
    return source ? JSON.parse(source.textContent) : null;
  }
  function sourceUrl(value) {
    try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; }
    catch { return ''; }
  }
  function assertedText(value) {
    // Exclusions and caveats are valid display content but cannot establish a target match.
    return String(value||'').split(/[。；;？！!?]/u).filter(part=>
      !/(?:未|没有|不能|无法|并非)(?:直接)?(?:按|检验|证明|归因|验证|确定|区分|测量|检测|测试|证实|推出|推断)|仅作.{0,4}背景/.test(part)
    ).join(' ');
  }
  function index() {
    if (library) return library;
    const deck = data('ep-source-data'), registry = data('wb-native-pathway-data');
    if (!Array.isArray(deck) || !Array.isArray(registry?.maps)) return null;
    const cards = [], nodes = [];
    for (const group of deck) {
      for (const card of group.cards || []) {
        if (!sourceUrl(card.url) || (!card.doi && !card.pmid)) continue;
        const primary = [card.title,card.nodeShort,card.signal,card.inputLabel].map(assertedText).join(' ');
        const text = [primary,card.genotype,card.readout,card.finding,card.model,card.condition].map(assertedText).join(' ');
        cards.push({card,primary,text});
      }
    }
    for (const pathway of registry.maps) {
      for (const node of pathway.nodes || []) {
        if (!node.label || !sourceUrl(node.source)) continue;
        nodes.push({label:node.label,title:pathway.title,source:node.source,
          id:pathway.id,nodeId:node.id,
          text: String(node.label)});
      }
    }
    library = {cards,nodes};
    return library;
  }
  function search(value, scope = 'all') {
    const query = String(value||'').trim();
    if (!query) return null;
    const project = window.WBProjectSearch;
    const request = project.requested(query,scope);
    if (request.mode === 'lookup') return null;
    const store = index();
    if (!store) return null;
    const exact = request.mode === 'exact';
    const byId = card => window.WBCatalogMatch.references(card.doi,card.pmcid,card.url,
      card.pmid ? 'PMID:'+card.pmid : '').has(request.exact.kind+':'+request.exact.key);
    if (exact && request.exact.kind === 'pathway') return null;
    if (!exact && !request.anchors.length) return null;
    const matches = text => project.matchesTopicText(text,request);
    const cards = store.cards.filter(row=>exact ? byId(row.card) : matches(row.text))
      .map(row=>({...row,priority: exact || matches(row.primary) ? 1 : 0}))
      .sort((a,b)=>b.priority-a.priority || Number(a.card.curve === 'unverified')-Number(b.card.curve === 'unverified'));
    if (!topicTerms && window.WBResearchTopics?.list) {
      topicTerms = new Map(window.WBResearchTopics.list().map(entry=>[
        entry.pathId+'/'+entry.nodeId,[entry.query,...(entry.alternatives||[])].join(' ')
      ]));
    }
    const nodes = exact ? [] : store.nodes.filter(node=>
      matches(node.text+' '+(topicTerms?.get(node.id+'/'+node.nodeId)||'')));
    return {cards:cards.map(row=>row.card),nodes};
  }
  function el(tag,text) {
    const node=document.createElement(tag);
    if(text) node.textContent=text;
    return node;
  }
  function link(label,url) {
    const a=el('a',label);a.href=url;
    if (url.startsWith('https:')) {a.target='_blank';a.rel='noopener noreferrer';}
    return a;
  }
  function cardRow(card) {
    const item=el('details');
    const heading=el('summary',card.title);
    item.append(heading);
    const fields = [
      ['登记终点',endpointLabel[card.endpoint] || '终点待核'],
      ['细胞与模型',card.model],['外加条件或比较',card.condition || card.inputLabel],
      ['信号读出',card.signal || '索引未单列，需核对图板'],
      ['实测终点',card.readout],['观察结果',card.finding],['适用范围',card.gaps],['图板位置',card.fig || '原图未定位']
    ];
    const body=el('dl');
    for(const [name,value] of fields) body.append(el('dt',name),el('dd',value||'索引未登记'));
    item.append(body,link(card.pmid?'原文 · PMID '+card.pmid+' ↗':'原文 · DOI '+card.doi+' ↗',sourceUrl(card.url)));
    return item;
  }
  function appendBatch(parent,rows,create) {
    let shown=0;
    const more=el('button');
    more.type='button';
    function add() {
      more.remove();
      const end=Math.min(shown+8,rows.length);
      for(;shown<end;shown++) parent.append(create(rows[shown]));
      if(shown<rows.length) {
        more.textContent='查看更多（余 '+(rows.length-shown)+' 条）';
        parent.append(more);
      }
    }
    more.addEventListener('click',add);add();
  }
  function render(panel, result, query, curated) {
    panel.hidden=!result;
    if(!result) {panel.replaceChildren();return;}
    const total=result.cards.length;
    const summary=el('summary','站内证据 · '+query.trim()+'　'+total+' 条来源索引'+ (result.nodes.length ? ' · '+result.nodes.length+' 条节点出处':''));
    panel.replaceChildren(summary);
    if(total) {
      panel.append(el('p','按单条记录的题名、模型和原文读出匹配。展开可看实测终点、已有图号与缺项。'));
      const list=el('div');list.className='sc-source-card-list';
      const select=el('select');
      const label=el('label','图板实测终点　');
      label.append(select);
      const counts=new Map();
      for(const card of result.cards) {
        const key=card.endpoint || 'unknown';
        counts.set(key,(counts.get(key)||0)+1);
      }
      select.add(new Option('全部终点（'+total+'）',''));
      for(const [key,count] of counts) select.add(new Option((endpointLabel[key]||'终点待核')+'（'+count+'）',key));
      const status=el('p');
      status.setAttribute('aria-live','polite');
      function showCards() {
        const rows=result.cards.filter(card=>!select.value || (card.endpoint||'unknown')===select.value);
        list.replaceChildren();
        appendBatch(list,rows,cardRow);
        status.textContent='显示 '+rows.length+' / '+total+' 条图板记录。同一文献可包含多个图板。';
      }
      select.addEventListener('change',showCards);
      panel.append(label,status,list);
      showCards();
    } else {
      panel.append(el('p',curated?'下方可查看专题已核查的独立比较组。':'当前站内图板索引没有符合这些条件的记录。可继续联网核查。'));
    }
    if (result.nodes.length) {
      const background=el('details');
      background.append(el('summary','节点名称匹配的通路背景出处 · '+result.nodes.length+' 条'));
      const list=el('ul');
      appendBatch(list,result.nodes,node=>{
        const li=el('li');
        li.append(el('span',node.title+' · '+node.label+'　'),link('节点登记来源 ↗',sourceUrl(node.source)));
        return li;
      }); background.append(list);panel.append(background);
    }
  }
  function records(result) {
    const papers=new Map();
    for(const card of result?.cards || []) {
      const key=String(card.doi||card.pmid).toLowerCase();
      if(!papers.has(key)) papers.set(key,{
        kind:'paper',title:'图板索引 · '+card.title,doi:card.doi,pmid:card.pmid,url:card.url,year:card.year,
        description:'站内图板索引 · '+card.fig+' · '+(endpointLabel[card.endpoint] || '终点待核'),
        sources:['工作台原文图板索引']
      });
    }
    return [...papers.values()];
  }
  window.WBLocalEvidence=Object.freeze({search,render,records});
})();
