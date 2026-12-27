
(() => {
  'use strict';
  const limit = 8;
  const oaBase = 'https://api.openalex.org/works';
  const geneBase = 'https://api.ncbi.nlm.nih.gov/datasets/v2/gene/symbol';
  const reactomeBase = 'https://reactome.org/ContentService';
  const providers = {
    openalex: {name:'OpenAlex',run:openAlex},
    europepmc: {name:'Europe PMC',run:europePMC},
    gene: {name:'NCBI Gene',run:ncbiGene},
    pathway: {name:'Reactome',run:reactome}
  };
  const list = value => Array.isArray(value) ? value : [];

  function plain(value, size = 260) {
    return typeof value === 'string' ? value.replace(/<\/?[a-z][^>]*>/gi,'').replace(/\s+/g,' ').trim().slice(0,size) : '';
  }

  function asDOI(value) {
    let doi = String(value ?? '').trim().replace(/^(?:doi\s*[:：]\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i,'');
    try {
      if (/%[0-9a-f]{2}/i.test(doi)) doi = decodeURIComponent(doi);
    } catch { return ''; }
    if (!/^10\.\d{4,9}\/[^\s\u0000-\u001f\u007f]+$/i.test(doi)) return '';
    if (doi.split('/').some(part=>part==='.' || part==='..')) return '';
    return doi.toLowerCase();
  }

  function idPath(doi) {
    return doi.split('/').map(encodeURIComponent).join('/');
  }

  function asPMID(value) {
    const text = String(value ?? '').trim();
    return text.match(/^(?:(?:pmid\s*[:：]\s*)|(?:https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/))?(\d{1,10})\/?$/i)?.[1] || '';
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

  async function read(url, signal, missing = false, timeout = 8000) {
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
      return await response.json();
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

  function normalize(type, details) {
    const name = providers[type].name;
    const kind = ['openalex','europepmc'].includes(type) ? 'paper' : type;
    return {kind, authors:'', year:'', journal:'', doi:'', pmid:'', description:'', license:'', sources:[name], ...details};
  }

  function openAlexAbstract(index) {
    if (!index || typeof index !== 'object') return '';
    const words = [];
    for (const [word, positions] of Object.entries(index)) {
      if (!Array.isArray(positions)) continue;
      for (const position of positions) {
        if (Number.isInteger(position) && position >= 0 && position < 1300) words[position] = word;
      }
    }
    return plain(words.join(' '),7500);
  }

  function article(work) {
    const id = String(work?.id || '').match(/^https:\/\/openalex\.org\/(W\d+)$/)?.[1];
    const title = plain(work?.display_name,520);
    if (!title || !id) return null;
    const doi = asDOI(work.doi);
    const pmid = asPMID(work.ids?.pmid);
    const byline = list(work.authorships).slice(0,6).map(item=>plain(item?.author?.display_name,100)).filter(Boolean);
    const authors = byline.join('、') + (byline.length && work.authorships.length > 6 ? ' 等' : '');
    return normalize('openalex',{
      identifier:'OpenAlex:' + id,
      title, authors, doi, pmid,
      url:doi ? 'https://doi.org/' + idPath(doi) : 'https://openalex.org/' + id,
      year:/^\d{4}$/.test(work.publication_year) ? String(work.publication_year) : '',
      journal:plain(work.primary_location?.source?.display_name,140),
      abstract:openAlexAbstract(work.abstract_inverted_index),
      ...window.WBPublicationMetadata.classify({title,publicationType:work.type,retracted:work.is_retracted===true,
        publicationFlags:work.type==='erratum' ? ['correctionNotice'] : []}),
      description:work.is_retracted === true ? 'OpenAlex 标注撤稿，请核对出版方记录。' : ''
    });
  }

  async function europePMC(text, signal) {
    const exact = window.WBProjectSearch.reference(text);
    const query = exact?.kind === 'pmid' ? 'EXT_ID:' + exact.key + ' AND SRC:MED'
      : exact?.kind === 'pmcid' ? 'PMCID:' + exact.key
      : exact?.kind === 'doi' ? 'DOI:"' + exact.key.replace(/"/g,'') + '"'
      : window.WBProjectSearch.databaseQuery(text,'europepmc');
    const params = new URLSearchParams({query, resultType:'core', pageSize:'12', format:'json'});
    const data = await read('https://www.ebi.ac.uk/europepmc/webservices/rest/search?' + params, signal, false, 30_000);
    if (!Array.isArray(data?.resultList?.result)) throw providerError('parse', 'Europe PMC 返回结构无法读取。');
    return data.resultList.result.slice(0,12).flatMap(row => {
      const title = plain(row.title,520);
      const doi = asDOI(row.doi);
      const pmid = /^\d{1,10}$/.test(String(row.pmid || '')) ? String(row.pmid) : '';
      const pmcid = /^PMC\d+$/.test(row.pmcid || '') ? row.pmcid : '';
      const url = doi ? 'https://doi.org/' + idPath(doi)
        : pmcid ? 'https://pmc.ncbi.nlm.nih.gov/articles/'+pmcid+'/'
        : pmid ? 'https://pubmed.ncbi.nlm.nih.gov/'+pmid+'/' : '';
      if (!title || !url || (exact?.kind === 'pmcid' && exact.key !== pmcid)
          || (exact?.kind === 'pmid' && exact.key !== pmid) || (exact?.kind === 'doi' && exact.key !== doi)) return [];
      const flags=window.WBPublicationMetadata.pubmedFlags(row.pubTypeList?.pubType);
      if(row.source==='PPR' || /^PPR\d+$/i.test(row.id || '')) flags.push('preprint');
      return [normalize('europepmc',{
        title, doi, pmid, pmcid, url,
        authors:plain(row.authorString,300),
        journal:plain(row.journalTitle || row.journalInfo?.journal?.title,140),
        year:plain(row.pubYear,8),
        abstract:plain(row.abstractText,7500),
        ...window.WBPublicationMetadata.classify({title,publicationFlags:flags}),
      })];
    });
  }

  async function openAlex(text, signal, project) {
    const doi = asDOI(text);
    const pmid = asPMID(text);
    const select = 'id,display_name,ids,doi,publication_year,authorships,primary_location,is_retracted,abstract_inverted_index,type';
    if (doi || pmid) {
      const key = doi ? 'doi:' + idPath(doi) : 'pmid:' + pmid;
      const query = new URLSearchParams({select});
      const response = await read(oaBase + '/' + key + '?' + query,signal,true);
      const record = article(response);
      if (!record || (doi && record.doi !== doi) || (pmid && record.pmid !== pmid)) return [];
      return [record];
    }
    const query = new URLSearchParams({
      per_page:String(limit), select, filter:'type:article|review|preprint'
    });
    if (project) {
      query.set('search.title_and_abstract',window.WBProjectSearch.databaseQuery(text,'openalex'));
    } else query.set('search',text);
    const response = await read(oaBase + '?' + query,signal);
    if (!Array.isArray(response?.results)) throw providerError('parse', '返回的文献结构无法读取。');
    if (response.meta?.timed_out === true) {
      throw providerError('timeout','OpenAlex 标明查询在服务端超时，本次检索未完成。请缩短主题或稍后重试。');
    }
    return response.results.slice(0,limit).map(article).filter(Boolean);
  }

  async function ncbiGene(text, signal) {
    const id = text.match(/^(?:NCBI Gene:)?(\d{1,12})$/i)?.[1];
    if (!id && !/^[A-Za-z][A-Za-z0-9-]{0,29}$/.test(text)) throw new Error('请输入人类基因符号或 NCBI Gene 编号。');
    const symbol = text.toUpperCase();
    const endpoint = id ? 'https://api.ncbi.nlm.nih.gov/datasets/v2/gene/id/'+id+'/dataset_report'
      : geneBase + '/' + encodeURIComponent(symbol) + '/taxon/9606/dataset_report';
    const response = await read(endpoint,signal,true,18_000);
    if (!response) return [];
    if (!Array.isArray(response.reports) && response.total_count !== 0) throw providerError('parse', '返回的基因标识结构无法读取。');
    return list(response.reports).map(item=>item?.gene).filter(gene=>(
      String(gene?.tax_id) === '9606' && /^\d+$/.test(String(gene.gene_id)) &&
      (id ? String(gene.gene_id) === id : [gene.symbol,...list(gene.synonyms)].some(alias=>String(alias).toUpperCase()===symbol))
    )).slice(0,limit).map(gene=>normalize('gene',{
      identifier:'NCBI Gene:' + gene.gene_id,
      title:[plain(gene.symbol,60),plain(gene.description,130)].filter(Boolean).join(' · '),
      url:'https://www.ncbi.nlm.nih.gov/gene/' + gene.gene_id,
      journal:'Homo sapiens',
      description:[!id && gene.symbol.toUpperCase()!==symbol ? '按 NCBI 别名 '+symbol+' 匹配' : '',
        list(gene.chromosomes).length ? '染色体标注 ' + list(gene.chromosomes).map(value=>plain(value,10)).filter(Boolean).join('、') : ''].filter(Boolean).join(' · ')
    }));
  }

  function pathway(id, title) {
    return /^R-HSA-\d+$/.test(id) && title ? normalize('pathway',{
      identifier:'Reactome:' + id,
      title, url:'https://reactome.org/content/detail/' + id, journal:'Homo sapiens'
    }) : null;
  }

  async function reactome(text, signal) {
    if (/^R-HSA-\d+(?:\.\d+)?$/i.test(text)) {
      const id = text.toUpperCase().split('.')[0];
      const row = await read(reactomeBase + '/data/query/' + id,signal,true,18_000);
      if (!row || row.stId !== id || row.schemaClass !== 'Pathway' || row.speciesName !== 'Homo sapiens') return [];
      return [pathway(row.stId,plain(row.displayName,260))].filter(Boolean);
    }
    const query = new URLSearchParams({
      query:text, types:'Pathway', species:'Homo sapiens', cluster:'true', pageSize:String(limit)
    });
    const response = await read(reactomeBase + '/search/query?' + query,signal,false,18_000);
    if (!Array.isArray(response?.results) && response?.numberOfMatches !== 0) throw providerError('parse', '返回的通路结构无法读取。');
    const records = list(response?.results).flatMap(group=>list(group?.entries)).filter(row=>(
      row?.exactType === 'Pathway' && list(row.species).includes('Homo sapiens')
    )).map(row=>pathway(row.stId,plain(row.name,260))).filter(Boolean);
    return [...new Map(records.map(row=>[row.identifier,row])).values()].slice(0,limit);
  }

  async function search(value, {signal,source,project=false} = {}) {
    signal?.throwIfAborted();
    if (!Object.hasOwn(providers,source)) throw new Error('请选择一个受支持的公开资料库。');
    const text = String(value ?? '').trim().replace(/\s+/g,' ');
    if (!text || text.length > 180) throw new Error('请输入 1–180 字的主题、标题或标识。');
    const provider = providers[source];
    try {
      const records = await provider.run(text,signal,project);
      return {records,reports:[{name:provider.name,status:'ok',count:records.length,message:''}]};
    } catch (error) {
      signal?.throwIfAborted();
      return {records:[],reports:[{name:provider.name,status:'error',count:0,...failureDetails(error),message:error?.message || '查询失败。'}]};
    }
  }

  window.WBExtraSources = Object.freeze({search});
})();
