
(() => {
  'use strict';
  const condition = /\b(?:phosphorylat\w*|dephosphorylat\w*|(?:phosphatase|kinase) activity|hyperactivat\w*|p[- ](?:erk(?:1\/2|[12])?|mapk[13]|akt[123]?|stat3|stat5|jnk|mek)\b|(?:erk(?:1\/2|[12])?|akt[123]?|stat[35]?|jnk|p38|mek|nf-kappa[ -]?b) (?:signall?ing|activit\w*|activat\w*|inactivat\w*)|signal(?:ing|ling)? (?:activat\w*|inhibit\w*|suppress\w*|dynamics|modulat\w*)|pathway (?:activat\w*|inhibit\w*|suppress\w*|modulat\w*)|nuclear translocation)\b|磷酸化|酶活性|信号(?:升高|降低|抑制|激活)|通路(?:抑制|激活)|核转位/i;
const specificReadout = /\b(?:(?:cAMP|cyclic AMP|cyclic adenosine monophosphate) (?:generation|production|accumulation|levels?|concentrations?|response)|(?:increased?|reduced?|elevated|decreased?|unchanged) (?:intracellular )?(?:cAMP|cyclic AMP)|(?:MYC|p53|TP53|STAT[1356]|NF-kappaB) (?:transcriptional activity|transactivation)|calcium (?:flux|transients?)|(?:cytosolic|intracellular) calcium (?:concentrations?|levels?))\b|(?:cAMP|环磷酸腺苷)(?:水平|生成|积累|升高|降低)|转录活性(?:升高|降低|改变|不变)|钙(?:通量|瞬变)/i;

  const stateFamilies = [
    /\b(?:reporter|transcriptional|transactivation|transcription factor|lipid kinase|protease|cyclase|GTPase|enzymatic) activit(?:y|ies)\b|\btarget[- ]gene (?:transcription|induction)\b/i,
    /\b(?:nuclear|cytoplasmic|cytosolic|membrane|lysosomal|mitochondrial) (?:accumulation|export|import|locali[sz]ation|translocation|recruitment|retention)\b|\btranslocat(?:ion|ed) (?:of [\w-]+ )?(?:in)?to (?:the )?(?:nucleus|membrane|cytosol|golgi)\b/i,
    /\b(?:complex (?:formation|assembly|dissociation)|inflammasome (?:assembly|activation)|oligomeri[sz]ation|dimeri[sz]ation|ubiquitinat\w*|proteolytic processing|protein (?:turnover|stability|half-life)|chromatin occupancy|promoter occupancy|DNA[- ]binding activity)\b/i,
    /\b(?:GTP[- ](?:bound|loading)|(?:ATP|AMP)[/: -](?:to[- ])?(?:ATP|AMP|ADP) ratio|translational (?:activity|efficiency)|translation efficiency|(?:PIP3|cGAMP) (?:levels?|production|accumulation)|(?:formation|production|accumulation) of (?:PIP3|cGAMP))\b/i,
    /核内(?:积累|定位)|胞质(?:累积|定位)|(?:转录|报告基因|酶|激酶)活性|(?:复合物|炎症小体)(?:形成|组装|解离)|泛素化|(?:启动子|染色质)占据|蛋白(?:周转|稳定性)|翻译效率|(?:cGAMP|PIP3)(?:浓度|水平|生成)/i
  ];
  const observableCellOutcome = /\b(?:(?:fraction|percentage|number|proportion|counts?) of (?:live|dead|viable|nonviable|non-viable) cells|(?:viable|dead|live) cell (?:counts?|fractions?|percentages?|numbers?)|(?:live|viable|dead) cells (?:increased|decreased|remained)|cells (?:survived|died)|live[-/ ]dead (?:staining|assay)|annexin[- ]?v[- ]positive cells)\b|活细胞(?:数|比例|百分比)|(?:细胞)?死亡率|死细胞(?:数|比例|百分比)/i;
  const notMeasured = /\b(?:not (?:measured|assessed|tested|evaluated|examined|quantified|determined)|(?:will|should|could) be (?:measured|assessed|tested|examined)|(?:remains?|remained) (?:unknown|unclear|to be (?:measured|tested|determined)))\b|未(?:测定|测量|检测|评估)|尚待(?:检测|评估)/i;
  const phenotype = /\b(?:cell(?:ular)? (?:death|viability|survival|killing)|(?:viab\w*|survival) (?:of|in) (?:[a-z0-9-]+ ){0,6}cells|(?:killed|kills|toxic to|lethal to) (?:[a-z0-9-]+ ){0,9}cells|apopto\w*|ferropto\w*|necropto\w*|pyropto\w*|anoikis|cleaved parp)\b|细胞(?:存活|活力|生存|死亡)|凋亡|坏死性凋亡|铁死亡|焦亡/i;
  const infectionContext = /\b(?:viral|bacterial|pathogen) (?:replication|infection|load|clearance)|\b(?:virus|bacteri(?:um|a)|pathogen) (?:infection|replication)|\b(?:infectious|infected|antiviral|antibacterial)\b/i;
  const reviewTitle = /^(?:review|systematic review|scoping review|a(?:n)? (?:systematic |scoping )?review)\b|\b(?:a systematic review|a meta-analysis)\b|^综述[:： ]/i;
  const aliasRoots = [
    {terms:['dusp6','dusp-6','mkp3','mkp-3','pyst1'], pattern:'(?:dusp-?6|mkp[ -]?3|pyst1|dual specificity phosphatase 6)(?!-as[0-9])', label:'DUSP6'},
    {terms:['tp53','p53'], pattern:'(?:tp53|p53)', label:'TP53'},
    {terms:['perk','eif2ak3'], pattern:'(?:perk|eif2ak3)', label:'EIF2AK3'}
  ];
  const kinaseNames = [
    {terms:['erk'], pattern:String.raw`(?:erk(?:1\/2|[12])?|mapk[13])`},
    {terms:['erk1','mapk3'], pattern:String.raw`(?:erk1(?!\s*\/\s*(?:erk)?2)|mapk3)`},
    {terms:['erk2','mapk1'], pattern:'(?:erk2|mapk1)'},
    {terms:['akt'], pattern:'akt[123]?'},
    ...['1','2','3'].map(member => ({terms:['akt'+member], pattern:'akt'+member+String.raw`(?!\s*\/\s*(?:akt)?[123])`}))
  ];
  for (const {terms,pattern} of kinaseNames) {
    aliasRoots.push({terms, pattern, label:terms[0]});
    aliasRoots.push({terms:terms.map(term=>'p-'+term), pattern:String.raw`p-(?:${pattern})`, label:'p-'+terms[0]});
  }
  const namedP53Mutant = /\b(?:t?p53[ -]?(?:mutations?|mutants?|mut)|mutant[ -]+t?p53)\b|\bt?p53\s*突变/i;
  const mutationEvidence = /\b(?:mutations? (?:of|in) (?:the )?t?p53|(?:missense|mutated|mutant)[ -]+t?p53|t?p53[ -]+(?:was |is |missense )?(?:mutations?|mutants?|mutated)|t?p53[- :(/]+(?:p\.)?[a-z]\d{2,3}[a-z])\b|\bt?p53\s*突变/i;
  const aliases = [
    ['beta-catenin','CTNNB1','beta catenin'], ['NF-kappaB','NFkappaB','NF-kappa-B'],
    ['c-Myc','MYC'], ['TAK1','MAP3K7'], ['c-Jun','JUN'], ['Fra-1','FOSL1'],
    ['TNFR1','TNFRSF1A'], ['TGFBR1','ALK5'], ['PAI-1','SERPINE1'],
    ['p65','RELA'], ['IkappaBalpha','NFKBIA'], ['YAP1','YAP'], ['TMEM173','STING1','STING'],
    ['cGAS','MB21D1'], ['ASC','PYCARD'], ['CHK2','CHEK2'], ['p21','CDKN1A'],
    ['ERK1','MAPK3'], ['ERK2','MAPK1'], ['PDPK1','3-phosphoinositide-dependent protein kinase 1']
  ];
  const aliasKeys = terms => terms.map(s=>s.toLowerCase());
  const aliasFor = term => aliases.find(group=>aliasKeys(group).includes(term.toLowerCase()));
  const wordsToIgnore = new Set(('and or with without of the from on in for about its to a an versus vs signal signals signaling signalling pathway pathways state states activation inhibition phosphorylated phosphorylation regulation activity effects effect expression survival viability death apoptosis cytotoxicity ferroptosis necroptosis pyroptosis cells cell cellular outcome outcomes increase increased decrease decreased high low regulation study research').split(' '));
  function fold(value) {
    return String(value ?? '').normalize('NFKC')
      .replace(/[‐‑‒–—−]/g,'-')
      .replace(/(?:\bbeta|β)[- ]?catenin\b/gi,'beta-catenin')
      .replace(/\bNF[- ]?(?:kappa|κ)[- ]?B\b/gi,'NF-kappaB')
      .replace(/\b(p[A-Z][A-Z0-9]{1,12})\b/g,word=>'p-'+word.slice(1))
      .replace(/\b(?:phospho(?:rylated)?[- ]+|phosphorylation of )(?:the )?([A-Z][A-Z0-9]{1,12})\b/g,'p-$1')
      .replace(/\b([A-Z][A-Z0-9]{1,12}) phosphorylation\b/g,'p-$1')
      .replace(/\bp(?=(?:ERK|Erk|AKT|Akt|MAPK|STAT3|STAT5|JNK|MEK)[123]?\b)/g,'p-')
      .replace(/[αβγδκ]/gi,char=>({α:'alpha',β:'beta',γ:'gamma',δ:'delta',κ:'kappa'})[char.toLowerCase()])
      .toLowerCase()
      .replace(/\b(?:phospho(?:rylated)?[- ]+|phosphorylation of (?:the )?)(erk(?:1\/2|[12])?|mapk[13]|akt[123]?)\b/g,'p-$1')
      .replace(/\b(erk(?:1\/2|[12])?|mapk[13]|akt[123]?) phosphorylation\b/g,'p-$1');
  }
  const escape = value => value.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
  function reference(value) {
    let text = String(value).normalize('NFKC').trim();
    if (/[\u3400-\u9fff]/u.test(text)) {
      text = text.replace(/^(?:(?:请|帮我|我想|查询|查找|检索|搜索|查看|查|找|一下|核对|核查|这篇|这条|文献|论文|编号|的)\s*)+/u,'')
        .replace(/(?:\s*(?:的|这篇|该文|原始|论文|文献|原文|图版|图板|图号|位置|链接|记录|信息|有哪些|是什么|给我|[?？。！!，,]))+$/u,'').trim();
    }
    const stable = text.match(/^(?:https?:\/\/reactome\.org\/content\/detail\/)?(R-HSA-\d+)(?:\.\d+)?\/?$/i)?.[1];
    if (stable) return {kind:'pathway', key:stable.toUpperCase()};
    const pmcid = text.match(/^(?:PMCID\s*:\s*|https?:\/\/(?:pmc\.ncbi\.nlm\.nih\.gov\/articles|europepmc\.org\/articles)\/)?(PMC\d+)\/?$/i)?.[1];
    if (pmcid) return {kind:'pmcid',key:pmcid.toUpperCase()};
    const geneId = text.match(/^(?:NCBI\s+Gene(?:\s+ID)?\s*:?\s*|Gene\s*ID\s*:?\s*|https?:\/\/www\.ncbi\.nlm\.nih\.gov\/gene\/)(\d{1,12})\/?$/i)?.[1];
    if (geneId) return {kind:'gene',key:geneId};
    const repo = text.match(/^(?:https?:\/\/github\.com\/)([A-Za-z0-9-]+\/[A-Za-z0-9_.-]+)\/?$/i)?.[1];
    if (repo && !repo.split('/').some(part=>part === '.' || part === '..')) return {kind:'software',key:repo.toLowerCase()};
    const pmid = text.match(/^(?:pmid\s*[:：]?\s*|https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/)(\d{1,10})\/?$/i)?.[1]
      || (/^\d{5,10}$/.test(text) ? text : '');
    if (pmid) return {kind:'pmid',key:pmid};
    let doi = text.replace(/^(?:doi\s*[:：]\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i,'');
    try { doi = decodeURIComponent(doi); } catch {}
    return /^10\.\d{4,9}\/\S+$/i.test(doi) ? {kind:'doi', key:doi.toLowerCase()} : null;
  }

  const requestWords = /\b(?:please|find|search|show|what|which|where|whether|does|did|do|is|are|was|were|had|has|have|me|some|papers?|articles?|original|source|studies|evidence|figures?|fig|numbers?|positions?|locators?|references?|readouts?|report(?:ed)?|related|relevant|following|treatment|treated|under|conditions?|exogenous|input|inputs|compare|comparison|model|models|has been|how|affect|affects|changed|change|observed|measured|measuring|their|and its|findings|linked|using|about|investigate|regarding|evidenced|during)\b/gi;
  // Remove request wording only. Unrecognised Chinese terms stay in the topic,
  // so an unrecognised drug, cell model or target cannot silently broaden the query.
  const chineseRequestWords = /双特异性磷酸酶\s*6|厄洛替尼|吉非替尼|曲美替尼|表皮生长因子|顺铂|正常细胞|能否|请提供|影响|可能|公开|直接|查一下|有没有|哪些|表现|是否存在|对照|药物处理|相关性|科学问题|检索结果|给出|请问|请帮我|我想(?:要)?|想知道|帮忙|帮我|请|查找|查看|查询|搜索|检索|查|关于|相关(?:的)?|有没有|有无|有哪些|有哪几种|有何|是否|如何|什么|哪种|哪个|哪一|研究论文|研究|文献|文章|原始|证据|原文|具体|图板|图号|图注|位置|链接|测到|测量|实测|给药后|加药后|给药|加药|用药|外源|外加|药物|条件|处理|信号状态|信号通路|信号|通路|状态|生死(?:耦联|耦合)|耦联|耦合|细胞(?:存活|活力|死亡|生死|凋亡)|存活|活力|死亡|生死|凋亡|结局|读出|结果|比较|对照组|模型|情况下|之间|中的|下的|后的|和|与|及|在|的|后|下|中|有|吗|呢/g;
  const translatedTerms = new Map([
    ['厄洛替尼','erlotinib'],['吉非替尼','gefitinib'],['曲美替尼','trametinib'],
    ['表皮生长因子','EGF'],['顺铂','cisplatin'],['正常细胞','nonmalignant']
  ]);
  const normalizedLexeme = /[a-z0-9]+(?:-[a-z0-9]+)*|[\u3400-\u9fff]+/gi;
  function topicTerms(value) {
    const text = String(value).normalize('NFKC').replace(/[‐‑‒–—−]/g,'-')
      .replace(/\b(?:NF[- ]?(?:kappa|κ)[- ]?B)\b/gi,'NF-kappaB')
      .replace(/(?:\bbeta|β)[- ]?catenin\b/gi,'beta-catenin')
      .replace(/\b(phospho(?:rylated)?[- ]+|phosphorylation of )(?!the\b)([A-Z][A-Z0-9]{1,12})(?=\b)/g,'p-$2')
      .replace(/\b([A-Z][A-Z0-9]{1,12}) phosphorylation\b/g,'p-$1')
      .replace(/\bp(?=[A-Z][A-Z0-9]{1,12}\b)/g,'p-')
      .replace(namedP53Mutant,'TP53mutation')
      .replace(/\bdual specificity phosphatase 6\b/gi,'DUSP6')
      .replace(/\b(?:p[- ]?ERK1\s*\/\s*(?:ERK)?2)\b/gi,'p-ERK')
      .replace(/\bERK1\s*\/\s*(?:ERK)?2\b/gi,'ERK')
      .replace(/[αβγδκ]/gi, c=>({α:'alpha',β:'beta',γ:'gamma',δ:'delta',κ:'kappa'})[c.toLowerCase()])
      .replace(/\b(?:phospho(?:rylated)?[- ]+|phosphorylation of (?:the )?)(ERK[12]?|MAPK[13]|AKT[123]?)\b/gi,'p-$1')
      .replace(/\b(ERK[12]?|MAPK[13]|AKT[123]?) phosphorylation\b/gi,'p-$1')
      .replace(chineseRequestWords,word=>' '+(/^双特异性磷酸酶/.test(word)?'DUSP6':translatedTerms.get(word)||'')+' ')
      .replace(requestWords,' ');
    const terms = new Map();
    for (const token of text.match(normalizedLexeme) || []) {
      const word = token.toLowerCase();
      if (word.length < 2 || (wordsToIgnore.has(word) && word !== 'phosphorylation')) continue;
      const term = word === 'tp53mutation' ? 'TP53 mutation' : token;
      // Preserve pERK versus PERK during extraction, across retrieval and matching.
      terms.set(fold(term),term);
    }
    return [...terms.values()];
  }
  // Adjacent terms are required. Symbol alternatives may be written as A OR B or (A OR B).
  // Keep the same groups for provider queries and local evidence matching.
  function termGroups(value) {
    const groups = [];
    const choices = /(?:\(\s*)?[\p{L}\p{N}][\p{L}\p{N}_.-]*(?:\s+OR\s+[\p{L}\p{N}][\p{L}\p{N}_.-]*)+(?:\s*\))?/gu;
    const singletons = text => groups.push(...topicTerms(text).map(term=>[term]));
    let offset = 0;
    const original = String(value).normalize('NFKC');
    for (const match of original.matchAll(choices)) {
      singletons(original.slice(offset,match.index));
      const alternatives = match[0].replace(/[()]/g,'').split(/\s+OR\s+/).map(term=>topicTerms(term)).filter(terms=>terms.length===1).map(terms=>terms[0]);
      if (alternatives.length) groups.push([...new Set(alternatives)]);
      offset = match.index + match[0].length;
    }
    singletons(original.slice(offset));
    return groups;
  }
  function anchors(query) {
    return termGroups(query).flatMap(group=>{
      const alternatives = group.map(term=>({patterns:anchorsForTerm(term),mutant:namedP53Mutant.test(term)}))
        .filter(choice=>choice.patterns.length);
      return alternatives.length ? [{test:text=>alternatives.some(choice=>choice.patterns.every(pattern=>pattern.test(text))
        && (!choice.mutant || mutationEvidence.test(text)))}] : [];
    });
  }
  function anchorsForTerm(query) {
    const text = fold(topicTerms(query).join(' ')).replace(namedP53Mutant,'tp53')
      .replace(/\b(p-)?erk1\s*\/\s*(?:erk)?2\b/g,'$1erk')
      .replace(/\bdual specificity phosphatase 6\b/g,'dusp6')
      .replace(/信号状态|相关通路|生死耦联|生死耦合|细胞死亡|细胞存活|细胞活力|去磷酸化|磷酸化|凋亡|毒性|活性|下降|升高|相关|如何/g,' ');
    const labels = new Map();
    for (const part of text.match(normalizedLexeme) || []) {
      if (part === 'phosphorylation') {
        labels.set(part,'(?:phosphorylat[a-z]*|p-[a-z][a-z0-9-]*)');
        continue;
      }
      if (part.length < 2 || wordsToIgnore.has(part)) continue;
      const alias = aliasRoots.find(item=>item.terms.includes(part));
      if (part === 'nonmalignant') labels.set(part,'(?:non[- ]?malignant|non[- ]?transformed|normal) (?:[a-z-]+ ){0,3}cells?');
      else if (alias) labels.set(alias.label,alias.pattern);
      else {
        const equivalents = aliasFor(part);
        labels.set(part,equivalents ? '(?:'+equivalents.map(escape).join('|')+')' : escape(part));
      }
    }
    return [...labels.values()].map(part=>new RegExp('(?:^|[^a-z0-9])(?:'+part+')(?![a-z0-9]|-(?:as[0-9]+|dt)(?:[^a-z0-9]|$))','i'));
  }

  function requested(query, scope) {
    if (scope === 'gene' && /^\d{1,12}$/.test(query)) return {mode:'exact',exact:{kind:'gene',key:query}};
    if (/^software(?:-lookup)?$/.test(scope) && /^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(query) && !/(?:^|\/)\.{1,2}$/.test(query)) {
      return {mode:'exact',exact:{kind:'software',key:query.toLowerCase()}};
    }
    const exact = reference(query);
    if (exact) return {mode:'exact', exact};
    if (scope === 'dataset-lookup' || scope === 'software-lookup') {
      const terms = fold(query).match(/[\p{L}\p{N}]+/gu) || [];
      return {mode:'lookup',kind:scope.split('-')[0],terms:[...new Set(terms)]};
    }
    if (scope === 'gene' || scope === 'pathway') return {mode:'lookup', kind:scope};
    return {mode:'project', anchors:anchors(query), p53Mutant:namedP53Mutant.test(fold(query))};
  }

  function matches(record, request) {
    if (request.mode === 'exact') {
      const {kind,key} = request.exact;
      if (kind === 'doi') return fold(record.doi).replace(/^https?:\/\/doi\.org\//,'') === key;
      if (kind === 'pmid') return String(record.pmid ?? '') === key;
      if (kind === 'pmcid') return record.pmcid === key;
      if (kind === 'software') return record.kind === 'software' && record.url?.toLowerCase() === 'https://github.com/'+key;
      if (kind === 'gene') return record.kind === 'gene' && record.identifier === 'NCBI Gene:'+key;
      return record.kind === 'pathway' && new RegExp('(?:^|[^a-z0-9])' + key + '(?!\\d)','i').test(
        [record.identifier,record.url].join(' ')
      );
    }
    if (request.mode === 'lookup') {
      if (record.kind !== request.kind) return false;
      if (!request.terms) return true;
      const metadata = fold([record.title,record.description,record.abstract,...(record.topics || [])].filter(Boolean).join(' '));
      return request.terms.length > 0 && request.terms.every(term=>/[\u3400-\u9fff]/.test(term) ? metadata.includes(term)
        : new RegExp('(?:^|[^a-z0-9])'+escape(term)+'(?![a-z0-9])','i').test(metadata));
    }
    return Boolean(evidenceExcerpt(record,request));
  }

  function matchesTopicText(text,request) {
    if (request?.mode !== 'project' || !request.anchors.length) return false;
    const normalized = fold(text);
    return request.anchors.every(pattern=>pattern.test(normalized));
  }
  function hasCellOutcome(text) {
    return text.split(/(?<=[.!?。！？;；])\s*|,\s*(?:but|whereas)\s+/i)
      .some(clause => (phenotype.test(clause) || observableCellOutcome.test(clause))
        && !notMeasured.test(clause));
  }

  function evidenceExcerpt(record,request) {
    if (request.mode !== 'project' || !request.anchors.length || record.retracted
        || !['paper','dataset','software'].includes(record.kind)
        || record.publicationType === 'review' || reviewTitle.test(record.title || '')) return '';
    const originalTitle = String(record.title || '').trim();
    const title = fold(originalTitle);
    if (infectionContext.test(title)) return '';
    const sameTopic = text => matchesTopicText(text,request);
    const validReadout = text => (condition.test(text) || specificReadout.test(text)
      || stateFamilies.some(pattern=>pattern.test(text))
      || request.anchors.some(pattern=>Array.from(text.matchAll(/\bp-[a-z][a-z0-9-]{1,20}\b/g)).some(hit=>pattern.test(hit[0]))))
      && hasCellOutcome(text);
    if (sameTopic(title) && validReadout(title)) return originalTitle;

    const abstract = String(record.abstract || record.description || '').slice(0,7500);
    // Keep the source punctuation and spacing for excerpts displayed with the search record.
    const pieces = abstract.split(/(?<=[.!?;])(?=\s)|(?<=[。！？；])/u).filter(part => part.trim());
    for (let i=0;i<pieces.length;i++) {
      for (let width=1;width<=2 && i+width<=pieces.length;width++) {
        const original = pieces.slice(i,i+width).join('').trim();
        const local = fold(original);
        if (!validReadout(local)) continue;
        if (sameTopic(local)) return original;
        if (sameTopic(title + ' ' + local)) return originalTitle + '\n' + original;
      }
    }
    return '';
  }

  function sourceQuery(query) {
    return reference(query) ? String(query).trim() : termGroups(query).map(terms=>terms.length===1 ? terms[0] : '('+terms.join(' OR ')+')').join(' ');
  }
  const termSynonyms = new Map([
    ['dusp6',['DUSP6','MKP-3','PYST1']],['tp53',['TP53','p53']],
    ['erk',['ERK','ERK1','ERK2','ERK1/2','MAPK1','MAPK3']],
    ['p-erk',['pERK','p-ERK','phosphorylated ERK','ERK phosphorylation']],
    ['phosphorylation',['phosphorylation','phosphorylated','phospho']],
    ['nonmalignant',['nonmalignant','non-malignant','nontransformed','normal cells']]
  ]);
  function databaseQuery(topic, source) {
    const field = phrase => {
      const escaped = '"' + phrase.replace(/"/g,'') + '"';
      if (source === 'europepmc') return 'TITLE_ABS:' + escaped;
      if (source === 'pubmed') return escaped + '[Title/Abstract]';
      return escaped;
    };
    const group = terms => '(' + terms.map(field).join(' OR ') + ')';
    const termClause = term=>{
      if (term === 'TP53 mutation') return '('+group(['TP53','p53'])+' AND '+group(['mutation','mutations','mutant','mutated'])+')';
      const key = fold(term);
      const canonical = /^(?:dusp-?6|mkp-?3|pyst1)$/.test(key) ? 'dusp6' : key;
      const forms = termSynonyms.get(canonical) || aliasFor(term);
      if (forms) return group(forms);
      const phospho = /^p-([A-Za-z][A-Za-z0-9-]*)$/i.exec(term);
      if (phospho) {
        const target = phospho[1];
        return group([term,'p'+target,'phospho-'+target,'phosphorylated '+target,target+' phosphorylation']);
      }
      return group([term]);
    };
    const groups = termGroups(topic).map(terms=>terms.length===1 ? termClause(terms[0])
      : '('+terms.map(termClause).join(' OR ')+')');
    const outcomes = ['apoptosis','cell death','cell survival','cell viability','ferroptosis','pyroptosis','necroptosis','viable cells','dead cells','live cells','cell killing','anoikis'];
    return [...groups,group(outcomes)].join(' AND ');
  }
  window.WBProjectSearch = Object.freeze({reference, requested, matches, matchesTopicText, evidenceExcerpt, sourceQuery, databaseQuery});
})();
