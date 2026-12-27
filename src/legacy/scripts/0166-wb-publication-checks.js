
(() => {
  'use strict';
  const europe = 'https://www.ebi.ac.uk/europepmc/webservices/rest/';
  const cacheKey = 'wb-publication-updates-v1';
  const captionIndexes = new Map();
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function link(label, url) {
    const node = el('a',label);
    node.href = url;
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
    return node;
  }
  function doiKey(text) {
    const value = String(text || '').trim().toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//,'');
    return /^10\.\d{4,9}\/[^\s"<>]{1,250}$/.test(value) ? value : '';
  }
  const recent = () => {
    try {
      const entries = JSON.parse(localStorage.getItem(cacheKey) || '[]');
      return Array.isArray(entries) ? entries.slice(0,40) : [];
    } catch { return []; }
  };
  function remember(doi, value) {
    try {
      const older = recent().filter(item=>item?.doi!==doi);
      localStorage.setItem(cacheKey,JSON.stringify([{doi,value},...older.slice(0,39)]));
    } catch { /* The current card still shows the fetched data. */ }
  }
  async function fetchText(url, bytes, signal) {
    const controller = new AbortController();
    signal?.throwIfAborted();
    const abort=()=>controller.abort(signal.reason);
    signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(()=>controller.abort(),url.startsWith(europe)?30000:16000);
    try {
      const response = await window.WBSearchPrivacy.fetch(url,{credentials:'omit',signal:controller.signal});
      if (!response.ok) {
        throw new Error('来源返回 HTTP '+response.status+'。');
      }
      if (Number(response.headers.get('content-length')) > bytes) throw new Error('文件超过本页读取上限，可打开来源页面查看。');
      if (!response.body) throw new Error('来源未提供可读内容。');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const parts = [];
      let size = 0;
      for (;;) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > bytes) throw new Error('文件超过本页读取上限，可打开来源页面查看。');
        parts.push(decoder.decode(value,{stream:true}));
      }
      parts.push(decoder.decode());
      return parts.join('');
    } finally {clearTimeout(timer);signal?.removeEventListener('abort',abort);controller.abort();}
  }
  function updateUrl(doi) {
    const query = new URLSearchParams({filter:'updates:'+doi,rows:'20'});
    return 'https://api.crossref.org/works?'+query;
  }
  const types = {retraction:'撤稿',correction:'更正',corrigendum:'勘误',erratum:'勘误',withdrawal:'撤回',expression_of_concern:'关注声明',clarification:'澄清',addendum:'补遗'};
  async function getUpdates(doi,signal) {
    const data = JSON.parse(await fetchText(updateUrl(doi),512*1024,signal));
    const hits = data.message?.items;
    const total = data.message?.['total-results'];
    if (!Array.isArray(hits) || !Number.isInteger(total) || total<0 || total<hits.length || (total>0 && !hits.length)) throw new Error('Crossref 的记录数与返回内容无法核对。');
    const updates = [];
    for (const item of hits) {
      for (const update of Array.isArray(item?.['update-to']) ? item['update-to'] : []) {
        if (doiKey(update.DOI || update.doi)!==doi) continue;
        const type = String(update.type || '其他更新').slice(0,60);
        const label = Object.hasOwn(types,type) ? types[type] : type;
        const parts = (update.updated || item.published || item.issued)?.['date-parts']?.[0];
        const date = Array.isArray(parts) ? parts.slice(0,3).map(value=>String(value).padStart(2,'0')).join('-') : '';
        const origin = {publisher:'出版方', 'retraction-watch':'Retraction Watch'}[update.source] || 'Crossref 更新记录';
        const notice = doiKey(item.DOI);
        const title = Array.isArray(item.title) ? String(item.title[0] || '').slice(0,180) : '';
        updates.push({label,date,origin,notice,title});
      }
    }
    return {checked:new Date().toISOString(),total,examined:hits.length,updates:updates.slice(0,20)};
  }
  function paintUpdates(box,doi,value,cached=false) {
    const stamp = new Date(value.checked).toLocaleString('zh-CN');
    const message = !value.total ? 'Crossref 此次未返回该 DOI 的发表后更新记录。'
      : value.updates.length ? 'Crossref 返回相关更新，下面列出可核对的通知。'
      : 'Crossref 返回了相关记录，更新类型和目标 DOI 尚待核实。';
    box.replaceChildren(el('p',message),el('p',(cached?'Crossref 历史缓存 · 取得于 ':'Crossref 联网取得于 ')+stamp,'sc-meta'));
    if (value.total>value.examined) box.append(el('p','本页已核查前 '+value.examined+' 条返回记录，来源共 '+value.total+' 条。','sc-meta'));
    for (const item of value.updates) {
      const row=el('p');
      row.append(el('strong',String(item.label)),document.createTextNode(' · '+[item.date,item.origin].filter(Boolean).join(' · ')+' '));
      if (doiKey(item.notice)) row.append(link(item.title || '打开通知','https://doi.org/'+encodeURI(doiKey(item.notice))));
      box.append(row);
    }
    box.append(link('查看 Crossref 返回记录 ↗',updateUrl(doi)));
  }
  function europeQuery(doi,pmid,pmcid) {
    return pmid ? 'EXT_ID:'+pmid+' AND SRC:MED' : pmcid ? 'PMCID:'+pmcid : 'DOI:"'+doi+'"';
  }
  async function figureIndex(doi,pmid,pmcid,signal) {
    const query = new URLSearchParams({query:europeQuery(doi,pmid,pmcid),format:'json',resultType:'lite',pageSize:'8'});
    const data = JSON.parse(await fetchText(europe+'search?'+query,384*1024,signal));
    if (!Array.isArray(data?.resultList?.result)) throw new Error('Europe PMC 的文献记录无法读取。');
    const match = data.resultList.result.find(row => {
      const samePmid = pmid && row?.source==='MED' && String(row.pmid || row.id)===pmid;
      const sameDoi = doi && doiKey(row?.doi)===doi;
      if (doi && row?.doi && !sameDoi || pmcid && row?.pmcid!==pmcid) return false;
      return pmid ? samePmid : pmcid ? row?.pmcid===pmcid : sameDoi;
    });
    const id = String(match?.pmcid || '').toUpperCase();
    if (!/^PMC\d+$/.test(id)) return {note:match ? 'Europe PMC 已取得题录，该记录未列出可核对的 PMC 全文编号。'
      : 'Europe PMC 已返回，当前文献编号没有精确匹配的题录。'};
    const article = 'https://pmc.ncbi.nlm.nih.gov/articles/'+id+'/';
    try {
    const xml=await fetchText(europe+id+'/fullTextXML',3*1024*1024,signal);
    const doc = new DOMParser().parseFromString(xml,'application/xml');
    if (doc.querySelector('parsererror') || doc.documentElement?.localName!=='article' && !doc.querySelector('article > front')) throw new Error('来源未返回有效的文章 XML。');
    const meta=doc.querySelector('article > front > article-meta');
    const ids=type=>[...(meta?.querySelectorAll('article-id[pub-id-type="'+type+'"]') || [])].map(node=>node.textContent.trim());
    const xmlPmc=[...ids('pmc'),...ids('pmcid')].map(value=>value.replace(/^(?:PMC)?(\d+)$/i,'PMC$1'));
    const xmlPmid=ids('pmid'),xmlDoi=ids('doi').map(doiKey).filter(Boolean);
    if (!(xmlPmc.includes(id) || (pmid && xmlPmid.includes(pmid)) || (doi && xmlDoi.includes(doi)))
      || (xmlPmc.length && !xmlPmc.includes(id)) || (pmid && xmlPmid.length && !xmlPmid.includes(pmid))
      || (doi && xmlDoi.length && !xmlDoi.includes(doi))) throw new Error('全文标识与题录不能相互核对。');
    const figures = Array.from(doc.querySelectorAll('article > body fig, article > floats-group fig')).filter(fig=>!fig.closest('sub-article'));
    const rows = figures.slice(0,32).map(figure=>{
      const text = selector => (figure.querySelector(selector)?.textContent || '').replace(/\s+/g,' ').trim();
      const anchor = figure.getAttribute('id') || '';
      return {label:text(':scope > label').slice(0,55) || '原文未标图号',title:text(':scope > caption > title').slice(0,180),
        href:/^[\w.:-]{1,150}$/.test(anchor) ? article+'#'+encodeURIComponent(anchor) : ''};
    });
    return {article,rows,n:figures.length,note:rows.length?'原文图号与图题 · '+id:'该全文的正文及浮动图区未列出图号。'};
    } catch(error) {
      signal?.throwIfAborted();
      const reason=error.name==='AbortError'?'读取超时。':error.name==='TypeError'?'未能连接来源。':error.message;
      return {article,incomplete:true,note:'Europe PMC 已取得题录 '+id+'。全文图号检索未完成。'+reason+' 可再次点击查询。'};
    }
  }
  function paintFigures(box,entry,cached=false) {
    box.replaceChildren(el('p',entry.note));
    if (entry.checked) box.append(el('p',(cached?'Europe PMC 历史缓存 · 取得于 ':'Europe PMC 联网查询于 ')+
      new Date(entry.checked).toLocaleString('zh-CN'),'sc-meta'));
    if (entry.rows?.length) {
      const list=el('ul');
      for (const row of entry.rows) {
        const item=el('li');
        const label=[row.label,row.title].filter(Boolean).join(' · ');
        item.append(row.href ? link(label,row.href) : document.createTextNode(label));
        list.append(item);
      }
      box.append(list);
      if (entry.n>entry.rows.length) box.append(el('p','列出前 '+entry.rows.length+' 幅，共 '+entry.n+' 幅。','sc-meta'));
    }
    if (entry.article) box.append(link('打开 PMC 全文 ↗',entry.article));
  }
  function action(text,source,load,box,paint,fallback,readCache) {
    const control=el('button',text);control.type='button';
    let active=null;
    control.addEventListener('click',async()=>{
      if (active) { active.abort();return; }
      const request=new AbortController();active=request;
      const prior=readCache();
      if (prior) paint(box,prior,true);else box.replaceChildren();
      const status=el('p','正在查询 '+source+'…','sc-meta');
      box.prepend(status);box.setAttribute('aria-busy','true');control.textContent='取消'+text;
      const checkOwner=()=>{if(!box.isConnected || box.closest('[hidden]')) request.abort();};
      const watcher=new MutationObserver(checkOwner);
      watcher.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
      try {
        const value=await load(request.signal);
        request.signal.throwIfAborted();
        if (value.incomplete && prior) {
          paint(box,prior,true);
          box.prepend(el('p',value.note), link('打开 PMC 全文 ↗',value.article));
        } else paint(box,value,false);
      } catch (error) {
        const reason=request.signal.aborted?'已取消。':error.name==='AbortError'?'连接超时。':
          error.name==='TypeError'?'未能连接来源。':error instanceof SyntaxError?'来源返回内容无法读取。':error.message;
        if (prior) paint(box,prior,true);else box.replaceChildren();
        box.prepend(el('p',source+' 检索未完成。'+reason+' 可再次点击查询。'),link('打开来源 ↗',fallback));
      } finally {
        watcher.disconnect();active=null;control.textContent=text;box.removeAttribute('aria-busy');
      }
    });
    return control;
  }
  function attach(card,record) {
    const doi=doiKey(record.doi);
    const pmid=/^\d{1,10}$/.test(record.pmid) ? String(record.pmid) : '';
    const pmcid=/^PMC\d+$/.test(record.pmcid || '') ? record.pmcid : '';
    if (record.kind!=='paper' || !doi && !pmid && !pmcid) return;
    const details=el('details'); details.dataset.publicationChecks='';
    details.append(el('summary','核查发表后更新与原文图号'));
    const controls=el('div',null,'sc-actions');
    const updates=el('div'); const figs=el('div');
    updates.setAttribute('role','status');figs.setAttribute('role','status');
    const key=JSON.stringify([doi,pmid,pmcid]);
    const savedUpdates=()=>{
      const value=doi && recent().find(item=>item?.doi===doi)?.value;
      return value?.checked && Array.isArray(value.updates) ? value : null;
    };
    if (doi) controls.append(action('查 Crossref 更新','Crossref',async signal=>{
      const value=await getUpdates(doi,signal);signal.throwIfAborted();remember(doi,value);return value;
    },updates,(box,value,cached)=>paintUpdates(box,doi,value,cached),updateUrl(doi),savedUpdates));
    const discovery='https://europepmc.org/search?query='+encodeURIComponent(europeQuery(doi,pmid,pmcid));
    controls.append(action('查开放全文图号','Europe PMC',async signal=>{
      const value=await figureIndex(doi,pmid,pmcid,signal);signal.throwIfAborted();
      value.checked=new Date().toISOString();
      if (!value.incomplete) {
        if (captionIndexes.size>=32) captionIndexes.delete(captionIndexes.keys().next().value);
        captionIndexes.set(key,value);
      }
      return value;
    },figs,paintFigures,discovery,()=>captionIndexes.get(key)));
    details.append(controls,updates,figs);
    details.addEventListener('toggle',()=>{
      if (!details.open) return;
      const value=doi && recent().find(item=>item?.doi===doi)?.value;
      if (value?.checked && Array.isArray(value.updates) && !updates.hasChildNodes()) paintUpdates(updates,doi,value,true);
      if (captionIndexes.has(key) && !figs.hasChildNodes()) paintFigures(figs,captionIndexes.get(key),true);
    });
    card.append(details);
  }
  window.WBPublicationChecks=Object.freeze({attach});
})();
