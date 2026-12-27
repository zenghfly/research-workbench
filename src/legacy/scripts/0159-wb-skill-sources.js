
(() => {
  'use strict';

  const LIMIT = 8;
  const TIMEOUT_MS = 10_000;
  const PUBMED_INTERVAL_MS = 360;
  let lastPubMedRequest = -Infinity;
  const DOI_PATTERN = /^10\.\d{4,9}\/[^\s\u0000-\u001f\u007f]+$/i;
  const PMID_PATTERN = /^\d{1,10}$/;
  const PROVIDERS = {
    crossref: { name: 'Crossref', run: crossref },
    pubmed: { name: 'PubMed', run: pubmed }
  };

  function cleanText(value, cap = 520) {
    if (typeof value !== 'string') return '';
    return value.replace(/<\/?[a-z][^>]*>/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, cap);
  }

  function asDOI(value) {
    const raw = String(value ?? '').trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '');
    let decoded = raw;
    if (/%[0-9a-f]{2}/i.test(raw)) {
      try { decoded = decodeURIComponent(raw); } catch {}
    }
    const found = DOI_PATTERN.test(decoded) && !decoded.split('/').some(part => part === '.' || part === '..');
    return found ? decoded.toLowerCase() : '';
  }

  function asPMID(value) {
    const id = String(value ?? '').trim();
    return PMID_PATTERN.test(id) ? id : '';
  }

  function asYear(value) {
    const year = String(value ?? '').slice(0, 4);
    return /^\d{4}$/.test(year) ? year : '';
  }

  function encodeDOI(doi) {
    return doi.split('/').map(part => encodeURIComponent(part)).join('/');
  }

  function getDOIUrl(doi) {
    return 'https://doi.org/' + encodeDOI(doi);
  }

  function getPMIDUrl(pmid) {
    return 'https://pubmed.ncbi.nlm.nih.gov/' + pmid + '/';
  }

  function asList(value) {
    return Array.isArray(value) ? value : [];
  }

  function normalizeInput(value) {
    const text = String(value ?? '').trim().replace(/\s+/g, ' ');
    if (!text || text.length > 220) throw new Error('请输入 1–220 字的题名、主题、DOI 或 PMID。');
    const pmid = text.match(/^(?:pmid\s*[:：]?\s*|https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/)(\d{1,10})\/?$/i)?.[1] || '';
    return { text, doi: asDOI(text), pmid };
  }

  function providerError(errorType, message, details = {}) {
    return Object.assign(new Error(message), {errorType, ...details});
  }

  function retryAfterSeconds(header) {
    if (!header) return null;
    const raw = header.trim();
    if (/^\d+$/.test(raw)) {
      const seconds = Number(raw);
      return Number.isSafeInteger(seconds) ? seconds : null;
    }
    if (!/[a-z]/i.test(raw)) return null;
    const at = Date.parse(raw);
    return Number.isFinite(at) ? Math.max(0, Math.ceil((at - Date.now()) / 1000)) : null;
  }

  function httpError(response) {
    const status = response.status;
    let message = '资料库返回 HTTP ' + status + '。';
    if (status === 429) message = '请求频率受限（HTTP 429）。';
    if (status === 401 || status === 403) message = '资料库拒绝了此次访问（HTTP ' + status + '）。';
    const seconds = retryAfterSeconds(response.headers.get('Retry-After'));
    if (seconds !== null) message += '服务端建议 ' + seconds + ' 秒后重试。';
    else if (status === 429) message += '请稍后重试。';
    return providerError('http', message, {httpStatus:status, retryAfterSeconds:seconds});
  }

  function failureDetails(error) {
    const result = {errorType:error?.errorType || 'other'};
    if (error?.requestUrl) result.requestUrl = error.requestUrl;
    if (error?.httpStatus != null) result.httpStatus = error.httpStatus;
    if (error?.retryAfterSeconds != null) result.retryAfterSeconds = error.retryAfterSeconds;
    return result;
  }

  async function jsonResponse(url, signal, {notFoundOK:missing = false, xml = false} = {}) {
    const timeout = TIMEOUT_MS;
    signal?.throwIfAborted();
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', abort, {once:true});
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await window.WBSearchPrivacy.fetch(url, {
        signal:controller.signal, credentials:'omit', referrerPolicy:'no-referrer'
      });
      if (missing && response.status === 404) return null;
      if (!response.ok) throw httpError(response);
      return xml ? await response.text() : await response.json();
    } catch (error) {
      signal?.throwIfAborted();
      const reportError = err => Object.assign(err,{requestUrl:url});
      if (controller.signal.aborted) throw reportError(providerError('timeout', '查询超时（' + timeout / 1000 + ' 秒）。'));
      if (error instanceof SyntaxError) throw reportError(providerError('parse', '服务响应无法解析为 JSON。'));
      if (error instanceof TypeError) throw reportError(providerError('network', '网络连接失败，请检查网络或浏览器联网权限。'));
      throw reportError(error);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  // Keep work status separate from record type. An erratum is a notice,
  // while the paper to which it points may still contain usable evidence.
  const labels = Object.freeze({
    retracted:'已标记撤稿或撤回，请核对出版方',
    retractionNotice:'撤稿或撤回通知',
    correctionNotice:'勘误或更正通知',
    corrected:'原文有更正，需核对影响范围',
    concern:'原文有关切声明，需复核',
    concernNotice:'关切声明',
    conflict:'来源编号冲突，已分列待核',
    preprint:'预印本，请核对正式版本',
    posted:'公开稿件，具体类型待核',
    review:'综述'
  });
  const excluded = new Set(['retracted','retractionNotice','correctionNotice','concern','concernNotice','conflict']);
  function classify(record) {
    const tags = new Set(asList(record?.publicationFlags).filter(key=>typeof key==='string'&&Object.hasOwn(labels,key)));
    if (record?.retracted && !tags.has('retractionNotice')) tags.add('retracted');
    if (record?.publicationType==='review') tags.add('review');
    if (record?.publicationType==='preprint') tags.add('preprint');
    const title = String(record?.title || '').trim();
    if (/^(?:retracted|withdrawn)\s*[:：\-–—]|^\[(?:retracted|withdrawn)\]/i.test(title)) tags.add('retracted');
    if (/^(?:retraction|withdrawal)(?: notice)?\s*[:：]|^(?:retraction|withdrawal) notice (?:of|for|to)\b/i.test(title)) tags.add('retractionNotice');
    if (/^(?:(?:author|publisher)\s+)?(?:erratum|correction|corrigendum)\s*(?:[:：]|(?:to|for)\b)/i.test(title)) tags.add('correctionNotice');
    if (/^(?:editorial )?expression of concern\s*(?:[:：]|(?:on|for|about)\b)/i.test(title)) tags.add('concernNotice');
    if (tags.has('preprint')) tags.delete('posted');
    const publicationFlags=Object.keys(labels).filter(k=>tags.has(k));
    return {publicationFlags,retracted:tags.has('retracted')||tags.has('retractionNotice'),
      publicationType:tags.has('review')?'review':tags.has('preprint')?'preprint':''};
  }
  function pubmedFlags(types,links=[]) {
    const tags=[];
    const mapping={
      review:'review','systematic review':'review','meta-analysis':'review',preprint:'preprint',
      'retracted publication':'retracted','retraction of publication':'retractionNotice',
      'published erratum':'correctionNotice','expression of concern':'concernNotice',
      retractionin:'retracted',retractionof:'retractionNotice',erratumin:'corrected',erratumfor:'correctionNotice',
      expressionofconcernin:'concern',expressionofconcernfor:'concernNotice',
      correctedandrepublishedin:'corrected',retractedandrepublishedin:'retracted'
    };
    for(const value of [...asList(types),...asList(links)]) {
      const key=String(value || '').toLowerCase().trim();
      if(Object.hasOwn(mapping,key))tags.push(mapping[key]);
    }
    return tags;
  }
  const relationNames=Object.freeze({published:'发表版本',preprint:'关联预印本',notice:'出版更新',original:'所指原文'});
  function relatedDOIs(items,ownDOI) {
    const distinct=new Map();
    for(const item of asList(items)){
      const doi=asDOI(item?.doi);
      if(!doi || doi.length>320 || doi===ownDOI || typeof item.type!=='string' || !Object.hasOwn(relationNames,item.type))continue;
      distinct.set(item.type+':'+doi,{type:item.type,doi});
      if(distinct.size>=10)break;
    }
    return [...distinct.values()];
  }
  function crossrefLinks(row,doi) {
    const versions=(key,type)=>asList(row.relation?.[key])
      .filter(r=>!r?.['id-type']||r['id-type']==='doi').map(r=>({type,doi:r?.id}));
    const updates=(key,type)=>asList(row[key]).map(r=>({type,doi:r?.DOI || r?.doi}));
    return relatedDOIs([...updates('updated-by','notice'),...updates('update-to','original'),
      ...versions('is-preprint-of','published'),...versions('has-preprint','preprint')],doi);
  }
  function crossrefFlags(row) {
    const tags=[];
    if(row.type==='posted-content'){
      const subtype=String(row.subtype || '').toLowerCase();
      if(subtype==='preprint' || asList(row.relation?.['is-preprint-of']).length) tags.push('preprint');
      else tags.push('posted');
    }
    for (const key of ['updated-by','update-to']) {
      const notice=key==='update-to';
      for(const update of asList(row[key])) {
        const type=String(update?.type || '').toLowerCase().replace(/[\s-]/g,'_');
        if (['retraction','withdrawal'].includes(type)) tags.push(notice?'retractionNotice':'retracted');
        if (['correction','corrigendum','erratum'].includes(type)) tags.push(notice?'correctionNotice':'corrected');
        if (type==='expression_of_concern') tags.push(notice?'concernNotice':'concern');
      }
    }
    return tags;
  }

  // Resolve connected bibliographic identifiers before choosing an abstract.
  // In an ambiguous component, a DOI-only row cannot be assigned to a PMID by order of arrival.
  const keys=['doi','pmid','pmcid'];
  function merge(rows) {
    const groups=[], index=new Map();
    const canon=raw=>{
      const row={...raw, kind:raw.kind || 'paper'};
      if(row.doi) row.doi=asDOI(row.doi);
      if(row.pmid) row.pmid=asPMID(row.pmid);
      if(row.pmcid) row.pmcid=/^PMC\d+$/i.test(row.pmcid)?String(row.pmcid).toUpperCase():'';
      return row;
    };
    for (const raw of rows) {
      const row=canon(raw);
      const ids=keys.filter(k=>row[k]).map(k=>k+':'+row[k]);
      if(!ids.length && row.url) ids.push('url:'+row.url);
      if(!ids.length) continue;
      const tokens=ids.map(id=>row.kind+':'+id);
      const linked=new Set(tokens.map(id=>index.get(id)).filter(Boolean));
      const group=groups.find(g=>linked.has(g)) || {rows:[],tokens:new Set()};
      if (!linked.size) groups.push(group);
      for (const other of linked) {
        if (other===group) continue;
        group.rows.push(...other.rows);
        for (const t of other.tokens) group.tokens.add(t);
        groups.splice(groups.indexOf(other),1);
      }
      group.rows.push(row);
      for(const t of tokens) group.tokens.add(t);
      for(const t of group.tokens) index.set(t,group);
    }
    return groups.flatMap(({rows})=>{
      const conflict=keys.some(key=>new Set(rows.map(r=>r[key]).filter(Boolean)).size>1);
      const byTuple=new Map();
      for (const row of rows) {
        const tuple=conflict ? JSON.stringify(keys.map(k=>row[k]||'')) : '';
        const first=byTuple.get(tuple);
        const flags=row.kind==='paper' ? classify(row).publicationFlags : [];
        if(conflict) flags.push('conflict');
        if(!first){
          byTuple.set(tuple,{...row,...(row.kind==='paper'?classify({...row,publicationFlags:flags}):{})});
          continue;
        }
        for (const key of [...keys,'identifier','license','authors','year','journal','url']) {
          if (!first[key] && row[key]) first[key]=row[key];
        }
        for (const key of ['abstract','description']) {
          if((row[key]?.length || 0)>(first[key]?.length || 0)) first[key]=row[key];
        }
        first.sources=[...new Set([...asList(first.sources),...asList(row.sources)])];
        if (row.relatedDOIs) first.relatedDOIs=relatedDOIs([...asList(first.relatedDOIs),...asList(row.relatedDOIs)],first.doi);
        if(row.kind==='paper') Object.assign(first,classify({...first,publicationFlags:[...first.publicationFlags,...flags]}));
      }
      return [...byTuple.values()];
    });
  }
  function same(a,b) {
    if (a.kind!==b.kind || keys.some(k=>a[k] && b[k] && a[k]!==b[k])) return false;
    const ambiguous=[a,b].some(r=>r.publicationFlags?.includes('conflict'));
    if(ambiguous) return keys.every(k=>(a[k]||'')===(b[k]||''));
    return keys.some(k=>a[k] && a[k]===b[k]) ||
      (a.url && a.url===b.url && !keys.some(k=>a[k]) && !keys.some(k=>b[k]));
  }
  window.WBPublicationMetadata=Object.freeze({classify,labels,pubmedFlags,merge,same,relatedDOIs,relationNames,getDOIUrl,
    held:row=>row.kind==='paper' && asList(row.publicationFlags).some(tag=>excluded.has(tag))});

  function crossrefRecord(row) {
    if (['dataset','software','component','peer-review','journal','journal-issue','journal-volume',
      'book-series','book-set','report-series','reference-book','standard-series','grant'].includes(row?.type)) return null;
    const doi = asDOI(row?.DOI);
    const title = cleanText(asList(row?.title)[0]);
    if (!title || !doi) return null;
    const authors = asList(row.author);
    const names = authors.slice(0, 8).map(a => cleanText([a?.given, a?.family || a?.name].filter(Boolean).join(' '), 90)).filter(Boolean);
    return {
      title, doi, pmid: '', url: getDOIUrl(doi),
      ...classify({title,publicationFlags:crossrefFlags(row)}),relatedDOIs:crossrefLinks(row,doi),
      sources: ['Crossref'], abstract: cleanText(row.abstract,7500),
      authors: names.join(', ') + (authors.length > 8 ? ' 等' : ''),
      journal: cleanText(asList(row['container-title'])[0], 160),
      year: asYear(row.published?.['date-parts']?.[0]?.[0] ?? row.issued?.['date-parts']?.[0]?.[0])
    };
  }

  async function crossref(query, signal) {
    if (query.pmid) return { records: [], message: 'PMID 可由 PubMed 查询。' };
    const base = 'https://api.crossref.org/works';
    if (query.doi) {
      const result = await jsonResponse(base + '/' + encodeDOI(query.doi), signal, { notFoundOK: true });
      const record = result && crossrefRecord(result.message);
      return { records: record?.doi === query.doi ? [record] : [] };
    }
    const params = new URLSearchParams({
      'query.bibliographic': query.text,
      rows: String(LIMIT),
      select: 'DOI,title,abstract,author,container-title,published,issued,type,update-to,updated-by,relation'
    });
    const result = await jsonResponse(base + '?' + params, signal);
    if (!Array.isArray(result?.message?.items)) throw providerError('parse', '返回的书目结构无法读取。');
    return { records: result.message.items.slice(0, LIMIT).map(crossrefRecord).filter(Boolean) };
  }

  function pubmedRecord(row) {
    const doi = asDOI(asList(row?.articleids).find(id => id?.idtype === 'doi')?.value);
    const pmid = asPMID(row?.uid);
    const title = cleanText(row?.title);
    if (!title || !pmid) return null;
    const authors = asList(row.authors);
    const names = authors.slice(0, 8).map(author => cleanText(author?.name, 90)).filter(Boolean);
    return {
      title, doi, pmid, url: doi ? getDOIUrl(doi) : getPMIDUrl(pmid),
      sources: ['PubMed'], authors: names.join(', ') + (authors.length > 8 ? ' 等' : ''),
      pmcid:asList(row.articleids).find(id=>id?.idtype==='pmc')?.value || '',
      ...classify({title,publicationFlags:pubmedFlags(row.pubtype,row.links || asList(row.commentscorrections).map(item=>item?.reftype))}),
      journal: cleanText(row.fulljournalname || row.source, 160),
      year: asYear(row.pubdate || row.epubdate)
    };
  }

  function waitForRequest(delay, signal) {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const stop = () => {
        clearTimeout(timer);
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', stop);
        resolve();
      }, delay);
      signal?.addEventListener('abort', stop, {once:true});
    });
  }

  async function fetchPubMed(path, fields, signal, recovery) {
    const params = new URLSearchParams({db:'pubmed', retmode:'json', ...fields});
    const url = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/' + path + '?' + params;
    for (;;) {
      let gap = PUBMED_INTERVAL_MS - (performance.now() - lastPubMedRequest);
      while (gap > 0) {
        await waitForRequest(Math.ceil(gap), signal);
        gap = PUBMED_INTERVAL_MS - (performance.now() - lastPubMedRequest);
      }
      signal?.throwIfAborted();
      lastPubMedRequest = performance.now();
      try {
        return await jsonResponse(url, signal, {xml:fields.retmode === 'xml'});
      } catch (error) {
        signal?.throwIfAborted();
        const temporary = error.errorType === 'network' || error.errorType === 'timeout' ||
          ([408,500,502,503,504].includes(error.httpStatus) && error.retryAfterSeconds == null);
        if (!temporary || recovery.retries >= 1) throw error;
        await waitForRequest(800, signal);
        recovery.retries++;
      }
    }
  }

  async function pubmed(query, signal, recovery) {
    let ids = query.pmid ? [query.pmid] : [];
    if (!query.pmid) {
      const term = query.doi ? '"' + query.doi.replace(/"/g, '') + '"[AID]' : query.project ? window.WBProjectSearch.databaseQuery(query.text,'pubmed') : query.text;
      const matching = await fetchPubMed('esearch.fcgi', { term, retmax: String(LIMIT), sort: 'relevance' }, signal, recovery);
      if (!Array.isArray(matching?.esearchresult?.idlist)) throw providerError('parse', '检索返回的标识结构无法读取。');
      ids = matching.esearchresult.idlist.slice(0, LIMIT).map(asPMID).filter(Boolean);
    }
    if (!ids.length) return { records: [] };
    if (query.project && !query.doi && !query.pmid) {
      // ESummary omits abstracts. EFetch supplies the passages used in local screening.
      const raw = await fetchPubMed('efetch.fcgi', {id:ids.join(','),retmode:'xml'},signal,recovery);
      const xml = new DOMParser().parseFromString(raw,'application/xml');
      if (xml.documentElement?.localName !== 'PubmedArticleSet' || xml.querySelector('parsererror')) {
        throw providerError('parse','PubMed 摘要 XML 无法读取。');
      }
      const articles = new Map();
      for (const node of xml.querySelectorAll('PubmedArticle')) {
        const field = selector => node.querySelector(selector)?.textContent?.trim() || '';
        const all = selector => [...node.querySelectorAll(selector)];
        const record = pubmedRecord({
          uid:field('MedlineCitation > PMID'), title:field('ArticleTitle'),
          articleids:[{idtype:'doi',value:field('PubmedData > ArticleIdList > ArticleId[IdType="doi"]')}],
          pubtype:all('PublicationTypeList > PublicationType').map(n=>n.textContent),
          links:all('MedlineCitation > CommentsCorrectionsList > CommentsCorrections').map(n=>n.getAttribute('RefType')),
          fulljournalname:field('Journal > Title'),
          pubdate:field('PubDate > Year') || field('PubDate > MedlineDate') || field('ArticleDate > Year'),
          authors:all('AuthorList > Author').map(n=>({name:n.querySelector('CollectiveName')?.textContent ||
            ['LastName','Initials'].map(key=>n.querySelector(key)?.textContent).filter(Boolean).join(' ')}))
        });
        if (!record) continue;
        record.abstract = cleanText(all('Article > Abstract > AbstractText').map(n=>n.textContent).join(' '),7500);
        const pmcid = field('PubmedData > ArticleIdList > ArticleId[IdType="pmc"]');
        if (/^PMC\d+$/.test(pmcid)) record.pmcid = pmcid;
        articles.set(record.pmid,record);
      }
      return {records:ids.map(id=>articles.get(id)).filter(Boolean)};
    }
    const data = await fetchPubMed('esummary.fcgi', { id: ids.join(',') }, signal, recovery);
    if (!data?.result || typeof data.result !== 'object') throw providerError('parse', '返回的书目结构无法读取。');
    const records = ids.map(id => pubmedRecord(data.result[id])).filter((row,index)=>row && row.pmid===ids[index]);
    return { records: records.filter(row => !query.doi || row.doi === query.doi) };
  }

  function mergeResults(batches) {
    const rows=Array.from({length:LIMIT},(_,index)=>batches.map(batch=>batch[index]).filter(Boolean)).flat();
    // Single-provider results are merged by the multi-source workbench only
    // after all identifier links are available.
    return batches.length > 1 ? merge(rows) : rows;
  }

  async function search(value, { source = 'all', project = false, signal } = {}) {
    signal?.throwIfAborted();
    const query = {...normalizeInput(value), project};
    const chosen = source === 'all' ? Object.values(PROVIDERS) :
      Object.hasOwn(PROVIDERS, source) ? [PROVIDERS[source]] : [];
    if (!chosen.length) throw new Error('请选择有效的在线检索来源。');
    const recovery = {retries:0};
    const results = await Promise.allSettled(chosen.map(provider => provider.run(query, signal, recovery)));
    signal?.throwIfAborted();
    const batches = [];
    const reports = results.map((result, index) => {
      const name = chosen[index].name;
      const retry = name === 'PubMed' ? {retries:recovery.retries} : {};
      const retryNote = retry.retries ? '本轮已自动重试 1 次。' : '';
      if (result.status === 'rejected') {
        return { name, status: 'error', count: 0, ...retry, ...failureDetails(result.reason), message: (result.reason?.message || '查询失败。') + retryNote };
      }
      const { records, message } = result.value;
      batches.push(records);
      return { name, status: 'ok', count: records.length, ...retry, message: (message || '') + retryNote };
    });
    return { records: mergeResults(batches), reports };
  }

  window.WBSkillSources = Object.freeze({ search });
})();
