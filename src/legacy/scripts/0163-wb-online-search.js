
(() => {
  'use strict';
  const jobs = {
    europepmc: { name: 'Europe PMC', kind: 'paper', run: (q, signal) => window.WBExtraSources.search(q, {source:'europepmc', signal}) },
    crossref: { name: 'Crossref', kind: 'paper', run: (q, signal) => window.WBSkillSources.search(q, {source:'crossref', signal}) },
    pubmed: { name: 'PubMed', kind: 'paper', run: (q, signal) => window.WBSkillSources.search(q, {source:'pubmed', project:true, signal}) },
    openalex: { name: 'OpenAlex', kind: 'paper', run: (q, signal) => window.WBExtraSources.search(q, {source:'openalex', signal, project:true}) },
    dataset: { name: 'DataCite', kind: 'dataset', run: (q, signal) => window.WBResourceSearch.search(q, {kinds:['dataset'], signal}) },
    software: { name: 'GitHub', kind: 'software', run: (q, signal) => window.WBResourceSearch.search(q, {kinds:['software'], signal}) },
    gene: { name: 'NCBI Gene', kind: 'gene', run: (q, signal) => window.WBExtraSources.search(q, {source:'gene', signal}) },
    pathway: { name: 'Reactome', kind: 'pathway', run: (q, signal) => window.WBExtraSources.search(q, {source:'pathway', signal}) }
  };
  const routes = {
    all: ['europepmc', 'crossref', 'pubmed', 'openalex'],
    papers: ['europepmc', 'crossref', 'pubmed', 'openalex'],
    europepmc: ['europepmc'],
    crossref: ['crossref'],
    pubmed: ['pubmed'],
    openalex: ['openalex'],
    dataset: ['dataset'],
    software: ['software'],
    'dataset-lookup':['dataset'], 'software-lookup':['software'],
    gene: ['gene'],
    pathway: ['pathway']
  };
  const kinds = ['paper', 'dataset', 'software', 'gene', 'pathway'];

  function orderRecords(stages) {
    const rows = stages.flatMap(stage=>stage.records);
    const merged = window.WBPublicationMetadata ? window.WBPublicationMetadata.merge(rows) : rows;
    const lists = kinds.map(kind => merged.filter(row => row.kind === kind));
    return Array.from({length: Math.max(0,...lists.map(list=>list.length))}, (_, index) =>
      lists.map(list=>list[index]).filter(Boolean)
    ).flat();
  }

  function searchPlan(text, scope) {
    const exact = window.WBProjectSearch.requested(text,scope).exact || window.WBProjectSearch.reference(text);
    const route = Object.hasOwn(routes,scope) ? routes[scope] : routes.all;
    const dedicated = {pmcid:['europepmc'],pathway:['pathway'],software:['software'],gene:['gene']};
    if (exact && Object.hasOwn(dedicated,exact.kind)) {
      const options=dedicated[exact.kind];
      if (scope!=='all' && !route.includes(options[0])) throw new Error('此编号请在 '+jobs[options[0]].name+' 来源或全库检索中查询。');
      return {value:exact.key,planned:options};
    }
    if (exact?.kind === 'pmid') {
      const planned = route.filter(source=>['europepmc','pubmed','openalex'].includes(source));
      if (!planned.length) throw new Error('PMID 请使用课题证据、论文、Europe PMC、PubMed 或 OpenAlex。');
      return {value:'PMID:' + exact.key, planned};
    }
    if (exact?.kind === 'doi') {
      if (['software','software-lookup','gene','pathway'].includes(scope)) throw new Error('DOI 请使用课题证据、论文或公开数据。');
      return {value:exact.key, planned:scope === 'all' ? [...route,'dataset'] : route};
    }
    const value = ['gene','pathway','dataset-lookup','software-lookup'].includes(scope) ? text : window.WBProjectSearch.sourceQuery(text);
    if (!value) throw new Error('请至少输入一个靶点名称或基因符号，再添加模型、药物或读出。');
    return {value, planned:route};
  }

  // Rank only the passage that satisfied the project filter. A treatment mention is a lead for figure review.
  function externalInputPassage(passage) {
    const namedAfter = /\b(?:treated\s+with|exposed\s+to|(?:treatment|stimulation|irradiation|incubation)\s+(?:with|by)|addition\s+of)\s+(?:(?:\d+(?:\.\d+)?\s*(?:[µμumnp]m|[µμum]?g\/ml))\s+)?([a-z][a-z0-9-]{1,45})\b/gi;
    const generic = /^(?:an?|the|this|these|different|various|increasing|several|both|exogenous|selected|drug|drugs|inhibitors?|compounds?|agents?|cells?|medium|buffer|vehicle|dmso|sirnas?|shrna|rna|plasmids?|vectors?|control|antibodies|purified|recombinant|aav|crispr|indicated|high|low|either|each|one|two|growth|phosphate|normal|culture|therapeutic|chemical|multiple|inducers?)$/i;
    const before = /\b(?:[a-z][a-z-]{2,}(?:tinib|mab|platin|rubicin|mycin|nib|statin|limus|cept|azole|pril|vir)|[a-z]{1,8}-\d{1,6}[a-z]{0,3}|BCI|GCV|EGF|5-FC)[ -](?:treated|treatment|stimulation|exposure|administration)\b/gi;
    const illumination = /\b(?:blue|red|green|violet|near[- ]infrared|uv|ultraviolet|pulsed) (?:light|irradiation|illumination)\b|\b\d{3}\s*nm\s+(?:light|irradiation|illumination)\b|(?:蓝光|红光|紫外光)(?:照射|刺激)/gi;
    const cn = /(?:给予|外加|加入|施用)(?:了)?(?:厄洛替尼|吉非替尼|顺铂|更昔洛韦|曲美替尼|[A-Za-z][A-Za-z0-9-]{1,35})/g;
    return String(passage||'').split(/[.!?。！？;\n；]+/).some(part => {
      function affirmed(hit) {
        const left = part.slice(0,hit.index);
        const right = part.slice(hit.index+hit[0].length);
        const absentBefore = /\b(?:not|never|no|without|absence of|instead of|may be|could be|can be)\s+(?:(?:any|prior|additional|the|being|previously)\s+)*$|(?:未经|未|未曾|没有)$/i;
        const absentAfter = /^\s+(?:(?:was|were|is|are|has been|had been)\s+)?not\s+(?:used|given|administered|applied|performed|tested|carried out)\b|^(?:未进行|未实施)/i;
        return !absentBefore.test(left) && !absentAfter.test(right);
      }
      for (const hit of part.matchAll(namedAfter)) {
        if (!generic.test(hit[1]) && affirmed(hit)) return true;
      }
      return [before,illumination,cn].some(pattern=>Array.from(part.matchAll(pattern)).some(affirmed));
    });
  }

  // Previous cache entries omitted publication status metadata.
  const storagePrefix = 'wb-project-search-cache-v4/';
  const memoryCache = new Map();
  let lastAttempt = null;

  function savedEntries(source) {
    if (memoryCache.has(source)) return memoryCache.get(source);
    try {
      const raw = localStorage.getItem(storagePrefix + source);
      if (!raw || raw.length > 128000) return [];
      const entries = JSON.parse(raw);
      return Array.isArray(entries) ? entries.slice(0,8).filter(entry =>
        typeof entry?.key === 'string' && Number.isFinite(Date.parse(entry.at)) && Array.isArray(entry.records)
        && entry.records.length <= 40 && entry.records.every(row => row && typeof row.title === 'string' && Array.isArray(row.sources))
      ) : [];
    } catch { return []; }
  }

  function saveSource(source, key, at, records) {
    const prior = savedEntries(source).filter(entry=>entry.key !== key);
    const latest = {key,at,records};
    // An oversized response invalidates only its previous copy.
    const entries = JSON.stringify([latest]).length <= 128000 ? [latest,...prior].slice(0,8) : prior;
    let raw = JSON.stringify(entries);
    while (raw.length > 128000 && entries.length) {
      entries.pop();
      raw = JSON.stringify(entries);
    }
    memoryCache.set(source,entries);
    try { localStorage.setItem(storagePrefix + source,raw); } catch { /* Session cache remains available. */ }
  }

  function officialSearchUrl(source, text) {
    const sites = {
      crossref:['https://search.crossref.org/','q'],openalex:['https://openalex.org/works','search'],
      dataset:['https://commons.datacite.org/doi.org','query'],software:['https://github.com/search','q'],
      gene:['https://www.ncbi.nlm.nih.gov/gene/','term'],pathway:['https://reactome.org/content/query','q']
    };
    if (sites[source]) {
      const [url,param]=sites[source];
      const site=new URL(url);
      site.searchParams.set(param,text);
      if (source==='software') site.searchParams.set('type','repositories');
      return site.href;
    }
    const ref = window.WBProjectSearch.reference(text);
    if (ref?.kind === 'pmcid') return 'https://europepmc.org/articles/'+ref.key;
    if (ref?.kind === 'pmid') {
      return source === 'pubmed' ? 'https://pubmed.ncbi.nlm.nih.gov/' + ref.key + '/'
        : 'https://europepmc.org/article/MED/' + ref.key;
    }
    const term = ref?.kind === 'doi'
      ? (source === 'pubmed' ? '"' + ref.key + '"[AID]' : 'DOI:"' + ref.key + '"')
      : window.WBProjectSearch.databaseQuery(text,source);
    const site = new URL(source === 'pubmed' ? 'https://pubmed.ncbi.nlm.nih.gov/' : 'https://europepmc.org/search');
    site.searchParams.set(source === 'pubmed' ? 'term' : 'query',term);
    return site.href;
  }

  function selectRecords(merged,selection) {
    if(selection.mode!=='project') return {records:merged.filter(row=>window.WBProjectSearch.matches(row,selection)),held:[]};
    const records=[],held=[];
    for(const record of merged) {
      if(window.WBPublicationMetadata?.held(record)) {
        if(window.WBProjectSearch.matchesTopicText([record.title,record.abstract].join(' '),selection)) held.push(record);
        continue;
      }
      const evidenceExcerpt=window.WBProjectSearch.evidenceExcerpt(record,selection);
      if(evidenceExcerpt)records.push({...record,evidenceExcerpt,inputMention:externalInputPassage(evidenceExcerpt)});
    }
    // Keep distinct evidence tiers; unknown publication status never implies peer review.
    const needsCheck=row=>row.publicationFlags?.some(tag=>['corrected','posted','preprint'].includes(tag));
    records.sort((a,b)=>Number(!!needsCheck(a))-Number(!!needsCheck(b)) || Number(b.inputMention)-Number(a.inputMention));
    return {records,held};
  }
  function freshEntry(source,key) {
    const item=savedEntries(source).find(row=>row.key===key);
    const age=item ? Date.now()-Date.parse(item.at) : Infinity;
    return age>=0 && age<6*60*60*1000 ? item : null;
  }
  function cached(query,scope) {
    const text=String(query ?? '').normalize('NFKC').trim();
    const key=JSON.stringify([scope,text]);
    const found=[];
    let plan;
    try {plan=searchPlan(text,scope);} catch {return {records:[],sources:[]};}
    for(const source of plan.planned){
      const item=freshEntry(source,key);
      if(item) found.push({...item,name:jobs[source].name});
    }
    return {...selectRecords(orderRecords(found),window.WBProjectSearch.requested(text,scope)),
      sources:found.map(item=>({name:item.name,at:item.at}))};
  }
  async function search(query, {scope = 'all', signal, onUpdate, retryFailed = false, retrySource = '', refresh = false} = {}) {
    signal?.throwIfAborted();
    window.WBSearchPrivacy.requirePublic();
    const text = String(query ?? '').normalize('NFKC').trim();
    if (!text) throw new Error('请输入主题、标题或文献编号。');
    if (text.length > 180) throw new Error('查询最多可输入 180 个字符。');
    const { value, planned } = searchPlan(text, scope);
    const selection = window.WBProjectSearch.requested(text,scope);
    const key = JSON.stringify([scope,text]);
    const previous = (retryFailed || retrySource) && lastAttempt?.key === key ? lastAttempt.results : null;
    if (retrySource && (!previous || !planned.includes(retrySource) || previous.get(retrySource)?.ok || refresh)) {
      throw new Error('重试来源与当前查询不符。请重新检索。');
    }
    const fetching = retrySource ? [retrySource] : previous
      ? planned.filter(source => !previous.get(source)?.ok) : planned;
    const outstanding = new Set(fetching);
    const results = new Map();
    const cachedStages = new Map();
    for (const source of planned) {
      const stage = previous?.get(source);
      if (outstanding.has(source)) {
        const saved = freshEntry(source,key);
        if (saved && !refresh && !retryFailed && !retrySource) {
          const name = jobs[source].name;
          results.set(source,{ok:true,records:saved.records,reports:[{name,providerName:name,
            status:'ok',count:saved.records.length,retrievedAt:saved.at,cachedAt:saved.at,
            cachedRawCount:saved.records.length,message:'复用最近 6 小时内的来源缓存'}]});
          outstanding.delete(source);
        } else if (saved) cachedStages.set(source,saved);
      } else if (stage) {
        results.set(source,{...stage,
          reports:stage.reports.map(report=>({...report,retainedFromPreviousAttempt:true}))});
      } else {
        // An aborted query may not yet have a report for this unrequested provider.
        results.set(source,{ok:false,records:[],reports:[{name:jobs[source].name,
          providerName:jobs[source].name,status:'cancelled',message:'上次查询已取消。'}]});
      }
    }
    lastAttempt = {key,results};
    const startedAt=new Date().toISOString();
    function snapshot() {
      const stages = planned.map(source => results.get(source) || cachedStages.get(source)).filter(Boolean);
      const merged = orderRecords([...stages].sort((a,b) => Number(Boolean(b.ok)) - Number(Boolean(a.ok))));
      const {records,held}=selectRecords(merged,selection);
      return {
        records, held, mode:selection.mode, excluded:merged.length-records.length,
        reports: planned.flatMap(source => {
          if (!outstanding.has(source)) return results.get(source).reports.map(report=>({...report,sourceId:source,
            representedCount:records.filter(row=>row.sources.includes(jobs[source].name)).length}));
          const saved = cachedStages.get(source);
          return [{name:jobs[source].name,providerName:jobs[source].name,sourceId:source,status:'pending',attemptedAt:startedAt,
            ...(saved ? {cachedAt:saved.at,cachedRawCount:saved.records.length} : {})}];
        }),
        pending:outstanding.size,
        totalSources: planned.length
      };
    }
    if (fetching.length) onUpdate?.(snapshot());
    await Promise.all([...outstanding].map(async source => {
      const job = jobs[source];
      let stage;
      signal?.throwIfAborted();
      try {
        const response = await job.run(value, signal);
        const records = Array.isArray(response?.records) ? response.records.filter(Boolean).map(record => (
          {...record, kind:job.kind, sources:Array.isArray(record.sources) ? record.sources : [job.name]}
        )) : [];
        const reports = Array.isArray(response?.reports) && response.reports.length ? response.reports :
          [{name:job.name,status:'ok',count:records.length}];
        stage = {records, reports};
      } catch (error) {
        signal?.throwIfAborted();
        stage = {records:[], reports:[{name:job.name,status:'error',count:0,message:error?.message || '连接失败。'}]};
      }
      signal?.throwIfAborted();
      const at = new Date().toISOString();
      stage.ok = stage.reports.every(report=>report.status === 'ok');
      stage.reports = stage.reports.map(report => ({
        ...report,providerName:job.name,attemptedAt:startedAt,
        ...(report.status === 'ok' ? {retrievedAt:at} : {officialUrl:officialSearchUrl(source,value) || report.requestUrl || ''})
      }));
      if (window.WBSearchPrivacy.isPublic) {
        if (stage.ok) {
          saveSource(source,key,at,stage.records);
        } else {
          const saved = freshEntry(source,key);
          if (saved) {
            stage.records = saved.records;
            stage.reports = stage.reports.map(report=>({...report,providerName:job.name,cachedAt:saved.at,cachedRawCount:saved.records.length}));
          }
        }
      }
      results.set(source,stage);
      outstanding.delete(source);
      onUpdate?.(snapshot());
    }));
    signal?.throwIfAborted();
    return snapshot();
  }
  window.WBOnlineSearch = Object.freeze({search,cached});
})();
