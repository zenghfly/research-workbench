(() => {
  'use strict';
  const EPMC = 'Europe PMC';
  const CROSSREF = 'Crossref';
  const HUB = 'Hugging Face Hub';
  const DAY = 86400000;
  const domains = [
    {name: '激酶与磷酸化信号', test: /\b(?:kinases?|phosphorylation|phosphoproteom\w*)\b/i, query: 'kinase phosphorylation prediction deep learning model', use: '查阅激酶或磷酸化信号研究'},
    {name: '细胞状态与表征', test: /\b(?:single[- ]cell|cell[- ]type annotation|cellular embeddings?|cell[- ]state|transcriptomic foundation)\b/i, query: 'single-cell transcriptomics foundation model', use: '查阅细胞状态或细胞类型表征研究'},
    {name: '蛋白质结构', test: /\b(?:protein[- ](?:structure|folding)|structural[- ]biology|structure[- ]prediction of proteins?)\b/i, query: 'protein structure prediction deep learning model', use: '查阅蛋白质结构预测或结构评估研究'}
  ];
  const outOfScope = /\b(?:protein[- ](?:design|engineering|generation)|inverse[- ]folding|sequence[- ]design|pathogens?|vir(?:al|us|uses|ulence)|antibod(?:y|ies)[- ](?:design|generation)|drug[- ]design|therapeutic[- ]design)\b/i;
  const modelTerm = /\b(?:models?|framework|predictor|neural network|transformer|architecture|algorithm|classifier|encoder|method|embedding)\b/i;
  const generic = /^(?:[A-Z]|AI|ML|RNA|DNA|BERT-based|model|tool|deep|single[- ]cell|protein|modeling|modelling|kinase|foundation|attention|transformer|neural|graph|benchmark|review|results|methods|discussion|conclusions?|background|introduction|abstract|analysis|prediction|approach|algorithm|predicting|decoding|mapping|learning|predictive|comparing|using|applications?|commentary|correction|erratum|phosphorylation|towards?|transcriptomics|evaluating|assessment|folding|a|an|the)$/i;
  const token = '[A-Za-z][A-Za-z0-9_-]*(?:\\.[A-Za-z0-9]+)*(?:\\s+(?:v(?:ersion)?\\.?\\s*)?\\d+(?:\\.\\d+)*)?';
  const introduction = new RegExp('\\bwe\\s+(?:(?:here|herein|also|therefore)\\s+)?(?:introduce[d]?|propose[d]?|present(?:ed)?|develop(?:ed)?|release[d]?)\\s+(' + token + ')(?=[,;:(\\s.]|$)', 'ig');
  const named = new RegExp('\\b(?:model|predictor|framework|network|classifier|encoder)\\s+(?:called|named|termed|dubbed)\\s+(' + token + ')', 'ig');
  const colonTitle = /^([^:\u2013\u2014]{2,65})\s*[:\u2013\u2014]\s*(.+)$/;
  const modelName = /^[a-zA-Z][\w.-]*(?:\s+[A-Z][\w.-]*){0,2}(?:\s+v?\d+(?:\.\d+)*)?$/;

  const taskRules = [
    [/\b(?:kinase.{0,36}substrate|substrate.{0,36}kinase).{0,44}(?:predict|assign|identif|classif|specificit|recognition)|(?:predict|assign|identif)\w*.{0,55}\bkinase[- ]substrate|kinase assignment|upstream kinase prediction/i,
      '识别激酶与底物的可能对应关系', '对照磷酸化数据，整理待核查的上游激酶归属。'],
    [/(?:phosphorylation|phospho)[ -]?sites?.{0,35}(?:predict|identif|detect|classif)|(?:predict|identif|detect|classif)\w*.{0,38}(?:phosphorylation|phospho)[ -]?sites?/i,
      '识别或预测蛋白质的磷酸化位点', '为位点级文献核对整理候选残基。'],
    [/\b(?:cell[- ]type|single[- ]cell(?:[- ]type)?)[- ](?:annotation|classification|identification|label(?:ing|ling))|\b(?:annotat|classif)\w* (?:individual cells|cell types)/i,
      '给单细胞观测分配细胞类型标签', '与参考细胞图谱的标签比较，复核细胞亚群注释。'],
    [/\bperturbation[- ](?:effect[- ]|response[- ])?(?:prediction|forecasting|modeling)|(?:predict|forecast)\w*.{0,52}(?:perturbation responses?|responses? to perturbations?|perturbation effects?)/i,
      '预测细胞受到扰动后的响应', '对照已测细胞扰动数据，检查模型能否解释观察到的响应。'],
    [/\b(?:cytokine|cellular|cell)[- ]response (?:inference|prediction)|(?:infer|predict)\w*.{0,22}cytokine responses?/i,
      '从细胞数据推断响应状态', '按响应状态比较细胞群，复核来源文献采用的评价指标。'],
    [/\b(?:protein )?structur(?:e|al) (?:representations?|embeddings?)|predict\w* masked residue embeddings/i,
      '将蛋白质结构编码为数值表征', '比较结构的数值表征，并对照已知的折叠或结构分组。'],
    [/\b(?:predict|estimat)\w*.{0,46}(?:residue[- ]level|protein|backbone) flexibility|\b(?:residue|protein) flexibility prediction/i,
      '预测蛋白质残基或骨架的柔性', '比较蛋白质不同区域的活动性，并与实验结构证据核对。'],
    [/\b(?:cell[- ]type|transcriptom\w*|bulk[- ]RNA[ -]seq|cellular) deconvolution|deconvol\w*.{0,32}(?:bulk|cell[- ]type)/i,
      '估计混合转录组中的细胞组成', '比较不同样本估算出的细胞成分，并核对参考图谱。'],
    [/\b(?:single[- ]cell|cell(?:ular)?|transcriptom\w*)[- ](?:representation(?: learning)?|embedding)s?|\b(?:representations?|embeddings?) (?:of|for) (?:single )?cells\b/i,
      '将细胞数据编码为可比较的表征', '在同一表征空间中比较细胞状态、距离或聚类结果。'],
    [/\b(?:regulatory network|gene regulatory network)s?.{0,26}(?:inference|reconstruction)|(?:infer|reconstruct)\w*.{0,25}gene regulatory networks?/i,
      '从表达数据推断基因调控网络', '对照已有的调控关系，复核推断出的基因关联。'],
    [/\b(?:protein |structural? )?(?:model |structure )?quality (?:assessment|estimation|evaluation)|(?:assess|evaluat)\w*.{0,35}(?:structure quality|quality of (?:predicted )?protein structures)/i,
      '评估蛋白质结构模型的质量', '比较候选结构的质量评分，筛选需要复核的区域。'],
    [/\b(?:protein\s+)?(?:structure|fold(?:ing)?)[- ]prediction|\bpredict\w* (?:the )?(?:three[- ]dimensional |3d )?protein structures?|\bprotein[- ]folding[- ]model/i,
      '预测蛋白质的三维结构或折叠', '将预测结构与实验结构对照，检查折叠及局部差异。'],
    [/\b(?:residue|protein|inter[- ]residue)[- ]contact (?:map )?prediction|predict\w*.{0,25}residue contacts?/i,
      '预测蛋白质残基之间的接触', '比较接触图与参考结构中的残基邻近关系。'],
    [/\b(?:protein|amino[- ]acid|sequence)[- ](?:sequence[- ])?(?:representation learning|embeddings?)|(?:embed|represent)\w*.{0,25}protein sequences?/i,
      '将蛋白质序列编码为数值表征', '比较不同序列的表征与已知序列分组。'],
    [/\b(?:structure|structural|protein)[- ]tokeniz(?:ation|er)|tokeniz\w*.{0,24}protein structures?/i,
      '将蛋白质结构编码成离散符号', '比较结构片段的编码与原始几何信息。'],
    [/\bfeature[- ]extraction\b/i,'提取特征表征','查阅公开的特征提取任务及表征评估结果。']
  ];

  function interpret(fields) {
    for (const [basis, value] of fields) {
      const cleaned = plain(value);
      const searchable = cleaned.replace(/[_‐‑–-]/g,' ');
      const clauses = searchable.split(/(?<=[.!?;])\s+|,?\s+but\s+/i).filter(clause =>
        !/\b(?:cannot|unable to|does not|did not|was not|not (?:intended|designed|trained|suitable)|fails? to|unlike|baseline(?:s)? (?:can|perform)|compared (?:with|to))\b/i.test(clause));
      const rule = taskRules.find(([pattern]) => clauses.some(clause=>pattern.test(clause)));
      if (rule) return {capability:rule[1],uses:[rule[2]],evidence:cleaned.slice(0,520),basis,capabilityRank:0};
    }
    return null;
  }

  function distributionOnly(id, tags) {
    const last = id.split('/').at(-1);
    return /(?:^|[_.-])(?:gguf|ggml|mlx|litert|awq|gptq|onnx|rocmfpx|[mn]xfp[48]|nvfp[48]|safetensors|mirror(?:ed)?|reproduction|quantized|int[48])(?:$|[_.-])/i.test(last) ||
      tags.some(t => /^(?:gguf|ggml|mlx|litert|awq|gptq|quantized|mirror|reproduction|base_model:quantized:.*)$/i.test(t));
  }

  function plain(value) {
    return String(value || '').replace(/<[^>]*>/g, ' ').replace(/&(nbsp|amp|lt|gt|quot|apos|#39);/gi,
      (_, entity) => ({nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",'#39':"'"}[entity.toLowerCase()]))
      .replace(/\s+/g, ' ').trim();
  }

  function key(name) {
    return String(name || '').normalize('NFKC').trim().toLowerCase().replace(/[\s_\u2010-\u2015-]+/g, '');
  }

  function distinctive(name) {
    return modelName.test(name) && name.length >= 2 && name.length <= 65 && !generic.test(name) &&
      (/[a-z][A-Z]|[A-Z]{2}|[0-9]/.test(name) || /[-_]/.test(name) || /^[A-Z][a-z]{2,}$/.test(name));
  }

  function extractModel(title, abstract) {
    const heading = plain(title).replace(/\.$/, '');
    const summary = plain(abstract);
    if (!modelTerm.test(heading + ' ' + summary) ||
        /^(?:correction|erratum|retraction|withdrawal|addendum)\b/i.test(heading)) return null;
    for (const sentence of summary.split(/(?<=[.!?])\s+(?=[A-Z])/)) {
      for (const pattern of [introduction, named]) {
        pattern.lastIndex = 0;
        for (const match of sentence.matchAll(pattern)) {
          let name = match[1].replace(/[.]$/, '');
          let rest = sentence.slice(match.index + match[0].length);
          const suffix = rest.match(/^((?:\s+[A-Z][a-zA-Z\d_-]*){1,2}(?:\s+v?\d+(?:\.\d+)*)?)(?=$|[\s,:;(.])/);
          if (suffix) {
            name += suffix[1].trimEnd();
            rest = rest.slice(suffix[0].length);
          }
          if (!distinctive(name)) continue;
          // An ordinary capitalized word or multiword subject needs punctuation or a title match.
          if (!/^\s*[,;:(.]/.test(rest) &&
              !(/^\s+(?:for|as|to|which|that|is|can)\b/i.test(rest) && heading.toLowerCase().includes(name.toLowerCase()))) continue;
          const alias = rest.match(/^\s*\((?:also (?:called|known as)\s+|abbreviated\s+)([A-Za-z][\w.-]*(?:\s+v?\d+(?:\.\d+)*)?)\)/i);
          return {name, aliases: alias && distinctive(alias[1]) ? [alias[1]] : [], evidence: sentence};
        }
      }
    }
    const match = heading.match(colonTitle);
    if (!match || !distinctive(match[1].trim()) || !/[a-z][A-Z]|[A-Z]{2}|[\d_-]/.test(match[1]) || !modelTerm.test(match[2]) ||
        !/^(?:a[n]?\s|the\s|deep[- ]learning|predict(?:ing|ion)|(?:an? )?(?:interpretable|multi[- ]?modal|self[- ]supervised)|learning\s)/i.test(match[2]) ||
        /\b(?:review|systematic comparison|benchmarking existing|performance of existing)\b/i.test(match[2])) return null;
    return {name: match[1].trim(), aliases: [], evidence: heading};
  }

  function dateOnly(value) {
    const match = typeof value === 'string' && value.match(/^(\d{4}-\d{2}-\d{2})(?:T.*)?$/);
    if (!match) return '';
    const millis = Date.parse(match[1] + 'T00:00:00Z');
    return Number.isFinite(millis) && new Date(millis).toISOString().slice(0,10) === match[1] ? match[1] : '';
  }

  function inWindow(date, range) {
    return date && date >= range.from && date <= range.to;
  }

  function buildRecord(name, aliases, domain, info, task) {
    const details = task || {capability:'仅有主题线索，具体能力待核。', uses:[domain.use + '的原始证据。'],
      evidence:info.evidence,basis:info.source === HUB ? '仓库标签' : '文献',capabilityRank:1};
    const source = {...info,evidence:details.basis + ' · ' + details.evidence};
    return {name, aliases, category: domain.name,...details,...source,sources:[source]};
  }

  const authorTraining=/\b(?:we (?:trained|fine[- ]tuned) (?:an?|our|the) [^.;]{0,50}?(?:model|classifier|predictor|network)|our (?:new )?(?:model|classifier|predictor|network) (?:is |was )?(?:trained|fine[- ]tuned))\b/i;
  const softwareLabel=/^(?:\s*[,:(–—]\s*|\s+is\s+)(?:(?:an?|the|comprehensive|integrated|modular|interactive|open[- ]source|web[- ]based|computational|new|novel|analysis|software)\s+)*(?:toolbox|toolkit|R\s*\/\s*Shiny (?:framework|app(?:lication)?|platform)|analysis workbench|software suite)\b/i;

  function describedAsSoftware(name,fields) {
    return fields.some(field=>{
      const text=plain(field);
      const start=text.toLowerCase().indexOf(name.toLowerCase());
      return start>=0 && softwareLabel.test(text.slice(start+name.length));
    });
  }

  function cachedCandidateEligible(item) {
    const name=plain(item?.name);
    if (!name) return true;
    const refs=[item,...(Array.isArray(item.sources) ? item.sources : [])].filter(Boolean);
    const fields=refs.flatMap(ref=>[ref.title,ref.evidence]);
    if (!describedAsSoftware(name,fields)) return true;
    return refs.some(ref=>ref.authorTraining===true) || fields.some(field=>authorTraining.test(plain(field)));
  }

  function paperRecord({title, abstract, date, dateLabel, source, url, doi,recordType}, range) {
    title = plain(title);
    abstract = plain(abstract);
    const text = title + ' ' + abstract;
    const domain = domains.find(item => item.test.test(title)) || domains.find(item => item.test.test(abstract));
    if (!domain || !inWindow(date, range) || outOfScope.test(text)) return null;
    const identified = extractModel(title, abstract);
    if (!identified) return null;
    // Wrapping established methods in a workbench does not establish a new model.
    const softwareOnly=describedAsSoftware(identified.name,[title,identified.evidence]);
    const trainedModel=authorTraining.test(text);
    if (softwareOnly && !trainedModel) return null;
    const evidence = identified.evidence;
    const info = {source, url, date, dateLabel, title, evidence, recordType, doi: String(doi || '').toLowerCase(),
      ...(trainedModel ? {authorTraining:true} : {})};
    const sentences = abstract.split(/(?<=[.!?])\s+(?=[A-Z])/);
    const modelSentences = sentences.filter(s => s.includes(identified.name) || /^(?:Our|This) (?:new )?(?:model|framework|predictor|method)\b/i.test(s));
    const task = interpret([['论文标题',title],['模型介绍',identified.evidence],...modelSentences.map(s => ['摘要',s])]);
    return buildRecord(identified.name, identified.aliases, domain, info, task);
  }

  function epmcRecord(item, range) {
    const types=Array.isArray(item?.pubTypeList?.pubType) ? item.pubTypeList.pubType :
      String(item?.pubType || '').split(/[,;|]/).map(t=>t.trim());
    if (!item || !item.id || !/^[A-Z]{2,10}$/.test(item.source) || item.isRetracted === 'Y' ||
        types.some(t => /^(?:retraction of publication|retracted publication|published erratum|review|systematic review)$/i.test(t))) return null;
    return paperRecord({title: item.title, abstract: item.abstractText, date: dateOnly(item.firstPublicationDate),
      dateLabel: item.source === 'PPR' ? '预印本首次公开' : '文献首次发表', source: EPMC,
      recordType: item.source === 'PPR' ? '预印本' : '论文记录',
      doi: item.doi, url: 'https://europepmc.org/article/' + item.source + '/' + encodeURIComponent(item.id)}, range);
  }

  function crossDate(value) {
    const parts = value?.['date-parts']?.[0];
    return Array.isArray(parts) && parts.length === 3 ?
      dateOnly(parts.map((n,i) => String(n).padStart(i === 0 ? 4 : 2, '0')).join('-')) : '';
  }

  function crossrefRecord(item, range) {
    if (!item || !/^10\.\d{4,9}\/\S+$/i.test(item.DOI || '') ||
        !['journal-article','posted-content','proceedings-article'].includes(item.type)) return null;
    const date = [item['published-online'], item['published-print'], item.published].map(crossDate).filter(Boolean).sort()[0];
    return paperRecord({title: item.title?.[0], abstract: item.abstract, date,
      dateLabel: item.type === 'posted-content' ? '文稿公开日期' : '文献发表日期', source: CROSSREF,
      recordType: item.type === 'posted-content' ? (item.subtype === 'preprint' ? '预印本' : '公开文稿') :
        item.type === 'proceedings-article' ? '会议论文' : '期刊论文',
      doi: item.DOI, url: 'https://doi.org/' + item.DOI.split('/').map(encodeURIComponent).join('/')}, range);
  }

  function hubRecord(item, range) {
    if (!item || !/^[\w.-]+\/[\w.-]+$/.test(item.id) ||
        item.id.split('/').some(part=>part==='.' || part==='..') || item.private || item.disabled) return null;
    const allTags = Array.isArray(item.tags) ? item.tags.filter(tag => typeof tag === 'string') : [];
    if (distributionOnly(item.id,allTags)) return null;
    const tags = allTags.filter(tag => !tag.includes(':'));
    const domain = domains.find(d => tags.some(tag => d.test.test(tag)));
    const date = dateOnly(item.createdAt);
    if (!domain || !inWindow(date, range) || outOfScope.test([item.id,...tags].join(' '))) return null;
    const name = item.id.split('/')[1];
    const evidence = '仓库 ' + item.id + ' · 标签 ' + tags.slice(0,30).join(', ');
    const info = {source: HUB, recordType:'模型仓库', url: 'https://huggingface.co/' + item.id, date, dateLabel: '仓库创建日期',
      updatedAt: dateOnly(item.lastModified), title: item.id, evidence};
    const task = interpret([['仓库任务标签',[...tags,item.pipeline_tag || ''].join(', ')]]);
    return buildRecord(name, [item.id], domain, info, task);
  }

  function mergeRecords(records, known = []) {
    const knownKeys = new Set(known.filter(v => typeof v === 'string').map(key).filter(Boolean));
    const groups = [];
    const lookup = new Map();
    const unique = Array.from(new Map(records.filter(Boolean).map(r => [r.url, r])).values());
    // Two publishers may use the same repository name. Retain both namespaces.
    const hubNames = new Map();
    const publications = new Map();
    const bibliographicKey = row => row.doi || plain(row.title).toLowerCase();
    for (const row of unique.filter(r=>r.source!==HUB)) {
      const name = row.category + '/' + key(row.name);
      if (!publications.has(name)) publications.set(name, new Set());
      publications.get(name).add(bibliographicKey(row));
    }
    for (const r of unique.filter(r => r.source === HUB)) {
      const k = r.category + '/' + key(r.name);
      hubNames.set(k, (hubNames.get(k) || 0) + 1);
    }
    for (const r of unique) {
      const names = [r.name,...r.aliases].map(key).filter(Boolean);
      const sameName = r.category + '/' + names[0];
      const ambiguous = publications.get(sameName)?.size > 1;
      let ids = names.map(n=>r.category+'/'+n);
      if (r.source === HUB && (hubNames.get(sameName) > 1 || ambiguous)) ids = ids.slice(1);
      if (r.source !== HUB && ambiguous) ids = [sameName + '/publication/' + bibliographicKey(r)];
      const hits = [...new Set(ids.map(k => lookup.get(k)).filter(Boolean))];
      const group = hits[0] || {records:[], keys:new Set()};
      if (!hits.length) groups.push(group);
      for (const other of hits.slice(1)) {
        group.records.push(...other.records);
        other.keys.forEach(k => group.keys.add(k));
        groups.splice(groups.indexOf(other),1);
      }
      group.records.push(r);
      ids.forEach(k => group.keys.add(k));
      group.keys.forEach(k => lookup.set(k, group));
    }
    let knownCount = 0;
    const candidates = [];
    for (const group of groups) {
      if (group.records.some(r => [r.name,...r.aliases].some(n => knownKeys.has(key(n))))) {
        knownCount++;
        continue;
      }
      // Prefer bibliographic evidence, and retain each source's own event and date.
      const sorted = group.records.sort((a,b) => a.capabilityRank - b.capabilityRank || Number(a.source === HUB) - Number(b.source === HUB) ||
        a.date.localeCompare(b.date) || a.url.localeCompare(b.url));
      const first = sorted[0];
      const aliases = [...new Set(sorted.flatMap(r => [r.name,...r.aliases]))].filter(n => n !== first.name);
      const sameName=first.category+'/'+key(first.name);
      const ambiguous=publications.get(sameName)?.size>1;
      let id='model:'+sameName;
      if(first.source===HUB && (hubNames.get(sameName)>1 || ambiguous)) id='repo:'+first.title;
      else if(first.source!==HUB && ambiguous) id='paper:'+sameName+'/'+bibliographicKey(first);
      candidates.push({...first,id,aliases,sources:sorted.flatMap(r => r.sources)});
    }
    candidates.sort((a,b) => a.capabilityRank - b.capabilityRank || b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
    return {candidates,knownCount};
  }

  function urlWith(base, params) {
    return base + '?' + new URLSearchParams(params);
  }

  function feeds(range) {
    const dates = 'FIRST_PDATE:[' + range.from + ' TO ' + range.to + ']';
    const modelQuery = '(TITLE:model OR TITLE:transformer OR TITLE:predictor OR TITLE:framework OR TITLE:"deep learning")';
    const fieldQuery = '(TITLE:"protein structure" OR TITLE:"protein folding" OR TITLE:kinase OR TITLE:phosphorylation OR TITLE:"single-cell")';
    const hubTags = ['protein-structure','protein-folding','kinase','phosphorylation','single-cell'];
    return [
      {name:EPMC, urls:[urlWith('https://www.ebi.ac.uk/europepmc/webservices/rest/search',{
        query:dates + ' AND ' + fieldQuery + ' AND ' + modelQuery + ' sort_date:y', format:'json', resultType:'core', pageSize:'25'})],
        list:j => j?.resultList?.result, record:epmcRecord, retryWithLite:true},
      {name:CROSSREF, urls:domains.map(d => urlWith('https://api.crossref.org/works',{
        'query.bibliographic':d.query, filter:'from-pub-date:' + range.from + ',until-pub-date:' + range.to,
        select:'DOI,title,abstract,published-online,published-print,published,type', rows:'30'})),
        list:j => j?.message?.items, record:crossrefRecord},
      {name:HUB, urls:hubTags.map(tag => urlWith('https://huggingface.co/api/models',[
        ['filter',tag],['sort','createdAt'],['direction','-1'],['limit','25'],
        ...['createdAt','lastModified','tags','pipeline_tag','private','disabled'].map(v => ['expand',v])])),
        list:j => j, record:hubRecord}
    ];
  }

  function aborted() {
    return new DOMException('扫描已取消', 'AbortError');
  }

  function parseRetryAfter(value, now) {
    if (!value) return null;
    if (/^\d+$/.test(value)) {
      const duration=Number(value)*1000;
      return Number.isSafeInteger(duration) && now+duration<=8640000000000000 ? duration : null;
    }
    if (!/GMT$/i.test(value)) return null;
    const time=Date.parse(value);
    return Number.isFinite(time) ? Math.max(0,time-now) : null;
  }

  function waitForRetry(ms, signal) {
    if (signal?.aborted) return Promise.reject(aborted());
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{signal?.removeEventListener('abort',cancel);resolve();},ms);
      function cancel(){clearTimeout(timer);reject(aborted());}
      signal?.addEventListener('abort',cancel,{once:true});
    });
  }

  // Some platform bridges do not propagate AbortSignal through fetch or response.json().
  // Settle the UI immediately and ignore a late completion without losing sibling sources.
  async function boundedRead(read, signal) {
    if (signal.aborted) throw aborted();
    let cancel;
    const interrupted = new Promise((_,reject)=>{
      cancel = ()=>reject(aborted());
      signal.addEventListener('abort',cancel,{once:true});
    });
    try {
      return await Promise.race([interrupted, Promise.resolve().then(()=>{
        if (signal.aborted) throw aborted();
        return read();
      })]);
    } finally {
      signal.removeEventListener('abort',cancel);
    }
  }

  async function queryFeed(feed, url, range, signal, fetcher, timeout, retryTimeout) {
    const check={url,attempts:[]};
    let currentUrl=url;
    for (;;) {
      if (signal?.aborted) throw aborted();
      const controller=new AbortController();
      const cancel=()=>controller.abort();
      signal?.addEventListener('abort',cancel,{once:true});
      const timeoutMs=check.attempts.length===0 ? timeout : feed.retryWithLite ? retryTimeout : Math.min(timeout,6000);
      const timer=setTimeout(cancel,timeoutMs);
      const started=Date.now();
      const attempt={url:currentUrl,status:'network-error',http:null,timeoutMs};
      check.attempts.push(attempt);
      try {
        const response=await boundedRead(()=>fetcher(currentUrl,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'}),controller.signal);
        attempt.http=response.status ?? (response.ok ? 200 : null);
        if (!response.ok) {
          attempt.status='http-error';
          const pause=parseRetryAfter(response.headers?.get?.('Retry-After'),Date.now());
          if (pause!==null) attempt.retryAfterMs=pause;
          throw new Error(response.status===429 ? '请求受限（HTTP 429）' : 'HTTP '+response.status);
        }
        attempt.status='invalid-response';
        const payload=await boundedRead(()=>response.json(),controller.signal);
        const list=feed.list(payload);
        if (!Array.isArray(list) || (feed.retryWithLite && payload.error)) throw new Error('响应缺少记录列表或报告错误');
        if (feed.retryWithLite && Number.isSafeInteger(payload.hitCount) && payload.hitCount>=0) {
          check.hitCount=payload.hitCount;
        }
        const found=list.map(item=>feed.record(item,range)).filter(Boolean);
        attempt.status='ok';
        check.rows=list.length;
        check.matched=found.length;
        if (feed.retryWithLite) {
          const lite=currentUrl!==url;
          check.mode=lite ? 'lite' : 'core';
          check.degraded=lite && !(check.hitCount===0 && list.length===0);
          const limit=new URL(currentUrl).searchParams.get('pageSize');
          check.coverage=(lite ? '轻量书目页，按实际返回的题名和日期筛选，缺少摘要的记录只能根据题名判断' :
            '完整书目字段，按题名和可用摘要筛选')+'。只读取首 '+limit+' 条以内'+
            (check.hitCount===undefined ? '。' : '，来源报告共 '+check.hitCount+' 条。');
        }
        return {found,check};
      } catch (e) {
        if (signal?.aborted) throw aborted();
        if (controller.signal.aborted) attempt.status='timeout';
        attempt.error=attempt.status==='timeout' ? '请求超时' : String(e?.message || '请求失败');
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort',cancel);
        attempt.elapsedMs=Math.max(0,Date.now()-started);
      }

      const transient=attempt.status==='timeout' || attempt.status==='network-error' ||
        [408,429,500,502,503,504].includes(attempt.http);
      // Retry a single failed Crossref read, never a whole successful batch.
      // A timeout has already spent the full budget. Leave rate limits to the caller.
      const retryRead=feed.name===CROSSREF && (attempt.status==='network-error' ||
        [502,503,504].includes(attempt.http));
      if (!(feed.retryWithLite && transient || retryRead) || check.attempts.length>=2 || attempt.retryAfterMs>2500) {
        if (attempt.retryAfterMs>0) check.retryAt=new Date(Date.now()+attempt.retryAfterMs).toISOString();
        const advice=attempt.retryAfterMs>2500 && Number.isFinite(attempt.retryAfterMs) ?
          '，服务端要求等待 '+Math.ceil(attempt.retryAfterMs/1000)+' 秒后再试' : '';
        check.error=attempt.error+advice;
        return {found:[],check};
      }
      attempt.waitMs=attempt.retryAfterMs ?? (attempt.http===429 ? 1000 : 350);
      await waitForRetry(attempt.waitMs,signal);
      if (!feed.retryWithLite) continue;
      const lighter=new URL(url);
      lighter.searchParams.set('resultType','lite');
      lighter.searchParams.set('pageSize','15');
      currentUrl=lighter.href;
    }
  }

  async function readFeed(feed, range, signal, fetcher, timeout, retryTimeout) {
    const found = [];
    const failures = [];
    let ok = 0;
    let rows = 0, passed = 0;
    const pending = feed.urls.slice();
    const checks = new Map();
    async function worker() {
      while (pending.length) {
        if (signal?.aborted) throw aborted();
        const url = pending.shift();
        const result=await queryFeed(feed,url,range,signal,fetcher,timeout,retryTimeout);
        checks.set(url,result.check);
        if (result.check.error) {failures.push(result.check.error);continue;}
        found.push(...result.found);
        rows+=result.check.rows;
        passed+=result.check.matched;
        ok++;
      }
    }
    await Promise.all([worker(),worker()]);
    const count = new Set(found.map(r => r.url)).size;
    const reports=feed.urls.map(url=>checks.get(url));
    const recovered=reports.filter(c=>c.attempts.length>1 && !c.error);
    const status = failures.length ? (ok ? 'partial' : 'error') : reports.some(c=>c.degraded) ? 'partial' : 'ok';
    const message = ok + '/' + feed.urls.length + ' 项查询成功，检查 ' + rows + ' 条记录，筛除 ' + (rows-passed) +
      ' 条，合并重复返回 ' + (passed-count) + ' 条，留下 ' + count + ' 条模型线索' +
      (failures.length ? '。' + [...new Set(failures)].join('，') : '。')+
      (recovered.length ? (feed.retryWithLite ? '轻量查询取得响应。' : '临时失败的查询已通过重试恢复。') : '')+reports.map(c=>c.coverage || '').join('');
    const retryAt=reports.map(c=>c.retryAt).filter(Boolean).sort().pop();
    return {found,summary:{name:feed.name,status,count,message,recordsChecked:rows,screenedOut:rows-passed,...(retryAt ? {retryAt} : {}),
      duplicateRows:passed-count,checks:reports}};
  }

  async function readCardIntro(response) {
    if (!response.body?.getReader) return '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    let bytes = 0;
    try {
      while (bytes < 32768) {
        const chunk = await reader.read();
        if (chunk.done) break;
        const part = chunk.value.subarray(0,32768 - bytes);
        text += decoder.decode(part,{stream:true});
        bytes += part.length;
      }
      text += decoder.decode();
    } finally {
      await reader.cancel().catch(() => {});
    }
    return text.replace(/^---\s*\n[\s\S]*?\n---/,'').replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)/g,' ')
      .replace(/!\[[^\]]*]\([^)]*\)/g,' ').replace(/\[([^\]]+)]\([^)]*\)/g,'$1')
      .split(/^#{1,4}\s+(?:usage|installation|training|citation|references|license|evaluation|limitations|benchmarks|acknowledg\w*)\b/im)[0]
      .slice(0,5500);
  }

  async function enrichHub(records, signal, fetcher, timeout) {
    const options = Array.from(new Map(records.filter(r => r.capabilityRank > 0).map(r => [r.url,r])).values())
      .sort((a,b) => b.date.localeCompare(a.date) || a.url.localeCompare(b.url));
    // Give each subject room in the six optional public card lookups.
    const selected = [];
    for (const domain of domains) {
      const item = options.find(r => r.category === domain.name);
      if (item) selected.push(item);
    }
    const pending = [...new Set([...selected,...options])].slice(0,6);
    let enhanced = 0;
    async function worker() {
      while (pending.length) {
        if (signal?.aborted) throw aborted();
        const record = pending.shift();
        const controller = new AbortController();
        const cancel = () => controller.abort();
        signal?.addEventListener('abort',cancel,{once:true});
        const timer = setTimeout(cancel,Math.min(timeout,5000));
        try {
          const res = await boundedRead(()=>fetcher(record.url + '/raw/main/README.md',{
            signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'}),controller.signal);
          if (!res.ok) continue;
          const intro = await boundedRead(()=>readCardIntro(res),controller.signal);
          const lines = intro.split(/\n\s*\n|(?<=[.!?])\s+(?=[A-Z])/)
            .map(plain).filter(s => s.length >= 25 && s.length <= 480 &&
              !/^(?:#|>|[-*]\s*https?:)|\blimitations?\b|\b(?:does not|cannot|can't|is not|was not|not (?:intended|designed|trained|suitable))\b/i.test(s));
          if (outOfScope.test(intro)) continue;
          const task = interpret(lines.map(s => ['模型卡介绍',s]));
          if (!task) continue;
          const source = {...record.sources[0],evidence:task.basis + ' · ' + task.evidence,
            evidenceUrl:record.url + '/blob/main/README.md'};
          Object.assign(record,task,source,{sources:[source]});
          enhanced++;
        } catch {
          if (signal?.aborted) throw aborted();
          // The repository metadata remains valid when an optional card cannot be read.
        } finally {
          clearTimeout(timer);
          signal?.removeEventListener('abort',cancel);
        }
      }
    }
    await Promise.all([worker(),worker(),worker()]);
    return enhanced;
  }

  async function scan({known = [], signal, days = 180, now = new Date(), rangeEnd, sources, onProgress,
    fetcher = globalThis.WBSearchPrivacy?.fetch, timeout} = {}) {
    if (signal?.aborted) throw aborted();
    const checkedAt = new Date(now).toISOString();
    if (rangeEnd!==undefined && (!dateOnly(rangeEnd) || rangeEnd.length!==10)) throw new RangeError('检索截止日期须为有效的 YYYY-MM-DD 日期。');
    const to = rangeEnd ?? checkedAt.slice(0,10);
    const span = Math.max(1,Math.min(730, Math.trunc(Number(days)) || 180));
    const from = new Date(Date.parse(to + 'T00:00:00Z') - (span - 1) * DAY).toISOString().slice(0,10);
    const range = {from,to};
    const selected = feeds(range).filter(feed=>sources===undefined || (Array.isArray(sources) && sources.includes(feed.name)));
    const completed=new Map();
    function snapshot() {
      const results=selected.map(feed=>completed.get(feed.name)).filter(Boolean);
      return {...mergeRecords(results.flatMap(r=>r.found),known),
        sources:results.map(r=>r.summary), checkedAt, ...range};
    }
    await Promise.all(selected.map(async feed => {
      const budget=timeout ?? (feed.retryWithLite ? 18000 : 8000);
      const retryBudget=timeout ?? (feed.retryWithLite ? 20000 : 8000);
      const result = await readFeed(feed,range,signal,fetcher,budget,retryBudget);
      if (feed.name === HUB && result.found.length) {
        result.found = [...new Map(result.found.map(r => [r.url,r])).values()];
        const registered = new Set(known.map(key));
        const pool = result.found.filter(r => ![r.name,...r.aliases].some(n => registered.has(key(n))));
        const enriched = await enrichHub(pool,signal,fetcher,budget);
        if (enriched) result.summary.message += '另从 ' + enriched + ' 份模型卡提取了具体任务。';
      }
      if (signal?.aborted) throw aborted();
      completed.set(feed.name,result);
      if (typeof onProgress==='function') onProgress(snapshot());
    }));
    if (signal?.aborted) throw aborted();
    return snapshot();
  }
  const api = {scan,key,extractModel,mergeRecords,epmcRecord,crossrefRecord,hubRecord,cachedCandidateEligible};
  if (typeof window !== 'undefined') window.WBModelDiscovery = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
