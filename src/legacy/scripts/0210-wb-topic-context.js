
(() => {
  'use strict';

  const registry = JSON.parse(document.getElementById('wb-native-pathway-data').textContent);
  const pathways = new Map(registry.maps.map(pathway => [pathway.id, pathway]));
  const atlas = new Set(registry.atlas);
  const oncology = new Set(registry.oncology);
  const dosePrefix = '#atlas/exogenous-dose-evidence/';
  const topics = {
    mapk: ['MAPK／ERK', 'ERK', 'ERK'],
    pi3k_akt_mtor: ['PI3K–AKT–mTOR', 'PI3K', 'PI3K AKT mTOR'],
    tgfb_smad: ['TGF‑β／SMAD', 'SMAD', 'TGF beta SMAD'],
    wnt_beta_catenin: ['Wnt／β‑catenin', 'Wnt', 'Wnt beta catenin'],
    nfkb: ['NF‑κB', 'NF-κB', 'NF-kappaB'],
    jak_stat: ['JAK–STAT', 'JAK', 'JAK STAT'],
    notch: ['Notch', 'Notch', 'Notch'],
    hippo_yap_taz: ['Hippo–YAP／TAZ', 'Hippo', 'Hippo YAP TAZ'],
    hedgehog: ['Hedgehog', 'Hedgehog', 'Hedgehog'],
    ampk: ['AMPK', 'AMPK', 'AMPK'],
    cgas_sting: ['cGAS–STING', 'cGAS', 'cGAS STING'],
    nlrp3: ['NLRP3', 'NLRP3', 'NLRP3'],
    'tpmyc-wnt': ['WNT 与 MYC', 'MYC', 'WNT MYC'],
    'tpmyc-ras': ['RAS–ERK 与 MYC', 'MYC', 'RAS ERK MYC'],
    'tpmyc-arf': ['MYC 与 p53应答', 'MYC', 'MYC ARF MDM2 p53'],
    'tpmyc-uri': ['MYC–URI 与 p53', 'MYC', 'MYC URI MDM2 p53'],
    'tpmyc-p53-response': ['p53mut', 'TP53', 'p53mut'],
    'tpmyc-max': ['MYC–MAX', 'MYC', 'MYC MAX'],
    adcy7: ['ADCY7', 'ADCY7', 'ADCY7 cAMP'],
  };
  const mounts = [
    {key:'erk', host:'erk-node-maps', fixed:'mapk', graph:true},
    {key:'atlas', host:'atlas-node-maps', graph:true},
    {key:'dose', host:'exogenous-dose-evidence'},
    {key:'oncology', host:'oncology-node-maps', graph:true},
    {key:'p53', host:'tc-p53', fixed:'tpmyc-p53-response'},
    {key:'myc', host:'tc-myc', fixed:'tpmyc-max'},
    {key:'adcy7', host:'adcy7-evidence', fixed:'adcy7'},
  ];
  const recordedEvidence = new Map([
    ['mapk', ['RAF 节点药理证据', 'mapk/0']],
    ['pi3k_akt_mtor', ['PI3K 药理证据', 'pi3k_akt_mtor/0']],
    ['tgfb_smad', ['TGF‑β 相关药理证据', 'tgfb_smad/1']],
    ['wnt_beta_catenin', ['Wnt 通路药理证据', 'wnt_beta_catenin/0']],
    ['tpmyc-p53-response', ['p53mut 变体与药理响应', 'tpmyc-p53-response/2']],
    ['tpmyc-max', ['MYC 相关给药与转录证据', 'tpmyc-max/myc-omo103-engagement']],
    ['adcy7', ['ADCY7 与 cAMP 原文图', 'adcy7/d439e-pge2']],
  ]);

  function element(tag, label, className) {
    const node = document.createElement(tag);
    if (label) node.textContent = label;
    if (className) node.className = className;
    return node;
  }

  function anchor(label, href, external = false) {
    const item = element('a', label);
    item.href = href;
    if (external) {
      item.target = '_blank';
      item.rel = 'noopener noreferrer';
    }
    return item;
  }

  // Keys are existing node labels. The first entry represents the full group or state;
  // subsequent entries can be selected when the reader wants a narrower literature search.
  const nodeQueries = new Map([
    ['受体酪氨酸激酶（RTK）',['receptor tyrosine kinase','RTK']],
    ['GRB2–SOS1',['GRB2 SOS1','GRB2','SOS1']],
    ['RAS–GTP',['RAS GTP','RAS']],
    ['RAF 家族',['RAF']],['MEK1/2（MAP2K1/2）',['MAP2K1 OR MAP2K2','MAP2K1','MAP2K2']],
    ['ERK1/2（MAPK3/MAPK1）',['ERK','MAPK3','MAPK1']],
    ['Fra‑1（FOSL1）',['FOSL1','Fra-1']],['TAK1（MAP3K7）',['MAP3K7','TAK1']],
    ['MKK4/7（MAP2K4/7）',['MAP2K4 OR MAP2K7','MAP2K4','MAP2K7']],
    ['JNK（MAPK8/9/10）',['JNK','MAPK8','MAPK9','MAPK10']],['c‑Jun（JUN）',['JUN','c-Jun']],
    ['MKK3/6（MAP2K3/6）',['MAP2K3 OR MAP2K6','MAP2K3','MAP2K6']],
    ['MAPKAPK2/3',['MAPKAPK2 OR MAPKAPK3','MAPKAPK2','MAPKAPK3']],
    ['I 类 PI3K',['class I PI3K','PI3K']],['PDPK1（PDK1）',['PDPK1']],
    ['FOXO1/3/4',['FOXO1 OR FOXO3 OR FOXO4','FOXO1','FOXO3','FOXO4']],
    ['FOXO 相关靶基因',['FOXO target genes','FOXO']],['TSC 复合体',['TSC complex']],
    ['Rheb–GTP',['Rheb GTP','Rheb']],['Rag GTP 酶–Ragulator',['Rag Ragulator','Ragulator']],
    ['5′TOP 类 mRNA 翻译',['TOP mRNA translation']],['5′TOP mRNA 翻译',['TOP mRNA translation']],
    ['TGF‑β',['TGF-beta']],['TGFBR1（ALK5）',['TGFBR1','ALK5']],['抑制型 SMAD7',['SMAD7']],
    ['SMAD2/3',['SMAD2 OR SMAD3','SMAD2','SMAD3']],
    ['活化 SMAD–SMAD4 复合体',['SMAD4 complex','SMAD4']],['SMAD3–SMAD4',['SMAD3 SMAD4','SMAD3','SMAD4']],
    ['SERPINE1（PAI‑1）',['SERPINE1','PAI-1']],['WNT 配体',['WNT']],['经典 WNT 配体',['WNT']],
    ['FZD–LRP5/6',['FZD (LRP5 OR LRP6)','LRP5','LRP6','FZD']],['FZD／LRP5/6',['FZD (LRP5 OR LRP6)','LRP5','LRP6','FZD']],
    ['受体相关 AXIN 复合体',['AXIN complex','AXIN']],['β‑catenin 降解复合体',['beta-catenin destruction complex','CTNNB1']],
    ['胞质 β‑catenin（CTNNB1）',['cytoplasmic beta-catenin','CTNNB1']],['核 β‑catenin',['nuclear beta-catenin','CTNNB1']],
    ['TCF/LEF',['TCF OR LEF','TCF','LEF']],['TCF／LEF',['TCF OR LEF','TCF','LEF']],
    ['TNFR1 接头复合体',['TNFR1 complex','TNFR1']],['TAK1–TAB2',['TAK1 TAB2','TAK1','TAB2']],['IKK 复合体',['IKK complex','IKK']],
    ['IκBα（NFKBIA）',['NFKBIA','IkappaBalpha']],['核 NF‑κB（p65/p50）',['nuclear NF-kappaB','p65 p50']],
    ['含 κB 位点的内源调控区',['kappaB binding site']],['NFKBIA 转录',['NFKBIA transcription','NFKBIA']],
    ['IFN‑γ / IFNGR',['IFN-gamma IFNGR','IFN-gamma','IFNGR']],['IL‑6 / IL6R–gp130',['IL-6 IL6R gp130','IL-6','IL6R','gp130']],
    ['催乳素 / PRLR',['prolactin PRLR','prolactin','PRLR']],['IFNGR 相关 JAK1/2',['IFNGR (JAK1 OR JAK2)','JAK1','JAK2']],
    ['gp130 相关 JAK',['gp130 JAK','gp130']],['PRLR 相关 JAK2',['PRLR JAK2','JAK2','PRLR']],
    ['STAT1 同二聚体（GAF）',['STAT1 homodimer','STAT1']],['IL‑6 诱导的 STAT3 二聚体',['IL-6 STAT3 dimer','STAT3']],
    ['STAT5A/B',['STAT5A OR STAT5B','STAT5A','STAT5B']],['STAT1 响应基因的 GAS 区域',['STAT1 GAS']],
    ['IL‑6 响应基因',['IL-6 responsive genes','IL-6']],['β‑casein（CSN2）调控区',['CSN2 regulatory region','CSN2']],
    ['邻细胞 DLL/JAG',['DLL OR JAG','DLL','JAG']],['NOTCH1 受体',['NOTCH1']],['核 NICD1',['nuclear NICD1','NICD1']],
    ['RBPJ／CSL–MAML',['RBPJ MAML','RBPJ','CSL','MAML']],['Notch 靶基因转录',['Notch target genes','Notch']],
    ['CSL 应答元件',['CSL response element','CSL']],['NOTCH1 膜残段（NEXT）',['NOTCH1 NEXT','NOTCH1']],
    ['MST1/2–SAV1',['SAV1 (MST1 OR MST2)','SAV1','MST1','MST2']],['LATS1/2',['LATS1 OR LATS2','LATS1','LATS2']],
    ['核 YAP1／TAZ',['nuclear (YAP1 OR TAZ)','nuclear YAP1','nuclear TAZ']],['TEAD 相关转录',['TEAD transcription','TEAD']],['MCAT 元件',['MCAT element']],
    ['磷酸化 YAP1／TAZ',['phosphorylation (YAP1 OR TAZ)','YAP1 phosphorylation','TAZ phosphorylation']],
    ['Hedgehog 配体',['Hedgehog ligand','Hedgehog']],['GLI 转录调控',['GLI transcription','GLI']],
    ['Hedgehog 靶基因转录',['Hedgehog target genes','Hedgehog']],['GLI 响应元件',['GLI response element','GLI']],
    ['GLI–SUFU 复合体',['GLI SUFU','GLI','SUFU']],['GLI3 抑制型',['GLI3 repressor','GLI3']],
    ['能量状态',['AMPK energy status','AMPK']],['LKB1–STRAD–MO25',['LKB1 STRAD MO25','LKB1','STRAD','MO25']],
    ['RPTOR 磷酸化',['RPTOR phosphorylation','RPTOR']],['胞质 DNA',['cytosolic DNA']],
    ['NF-κB',['NF-kappaB']],['转运后的 STING',['STING trafficking','STING']],['IFNB1 转录',['IFNB1 transcription','IFNB1']],
    ['ASC／PYCARD',['PYCARD','ASC']],['IL-1β／IL-18 成熟',['maturation (IL-1beta OR IL-18)','IL-1beta','IL-18']],
    ['APC 破坏复合物',['APC destruction complex','APC']],['β-catenin（CTNNB1）',['CTNNB1','beta-catenin']],
    ['MYC 转录',['MYC transcription','MYC']],['DVL／LRP6 信号复合物',['DVL LRP6','DVL','LRP6']],
    ['SCF–β-TrCP／蛋白酶体',['beta-TrCP proteasome','beta-TrCP']],['胞质游离 β-catenin',['cytosolic beta-catenin','CTNNB1']],
    ['ERK 支路',['ERK']],['PI3K 支路',['PI3K']],['MYC 蛋白',['MYC']],['MEK1／2',['MAP2K1 OR MAP2K2','MAP2K1','MAP2K2']],
    ['ARF（CDKN2A 产物）',['CDKN2A ARF','CDKN2A']],['APC 缺失背景',['APC loss','APC']],
    ['p53 蛋白丰度',['p53 abundance','p53']],['β-catenin／TCF 活性',['beta-catenin TCF','CTNNB1','TCF']],
    ['URI1／Uri1 转录',['URI1 transcription','URI1']],['p53 泛素化与周转',['p53 ubiquitination','p53']],
    ['DNA 损伤应答',['DNA damage response']],['CDKN1A／p21',['CDKN1A','p21']],['细胞周期阻滞',['p53 cell cycle arrest']],
    ['内源性凋亡',['p53 intrinsic apoptosis']],['周期蛋白 E–CDK2',['cyclin E CDK2','CDK2']],
    ['线粒体外膜通透性改变',['mitochondrial outer membrane permeabilization','MOMP']],
    ['MYC（c-Myc）',['MYC','c-Myc']],['MYC–MAX 复合物',['MYC MAX','MYC','MAX']],['靶基因转录',['MYC target genes','MYC']],
    ['含 E-box 的染色质位点',['E-box chromatin','E-box']]
  ]);

  function nodeTerms(node) {
    const explicit = Array.isArray(node.searchQueries) ? node.searchQueries : [node.searchQuery];
    const registered = explicit.filter(value => typeof value === 'string' && value.trim()).map(value => value.trim());
    if (registered.length) return registered;
    const fallback = String(node.label || node.id).normalize('NFKC').replace(/[‐‑–—]/g,'-').trim();
    return nodeQueries.get(node.label) || [fallback];
  }

  function resolve(mount, id, nodeId) {
    if ((!pathways.has(id) && !Object.hasOwn(topics,id)) || (mount.fixed && mount.fixed !== id)) return null;
    if (mount.key === 'atlas' && !atlas.has(id)) return null;
    if (mount.key === 'oncology' && !oncology.has(id)) return null;
    const pathway = pathways.get(id);
    const node = pathway?.nodes.find(item => item.id === nodeId);
    if (nodeId && !node) return null;
    const title = pathway?.title || id;
    const baseTerm = pathway?.searchQuery || title;
    const [name, query, onlineBase] = topics[id] || [title,baseTerm,baseTerm];
    const map = atlas.has(id) ? '#atlas/atlas-node-maps/' : '#tp53-myc/oncology-node-maps/';
    const graph = pathway && (atlas.has(id) || oncology.has(id)) ? map + id + (node ? '/' + node.id : '') : '';
    const detail = mount.key === 'erk' ? '#erk/erk-node-maps/mapk' + (node ? '/' + node.id : '') : mount.key === 'dose' ? dosePrefix + id
      : mount.key === 'p53' || mount.key === 'myc' ? '#tp53-myc/' + mount.host
      : mount.key === 'adcy7' ? '#target-evidence/' + mount.host : graph || '#atlas';

    const related = [];
    if (mount.key === 'erk') {
      related.push(['MAPK 总览' + (node ? ' · ' + node.label : ''), graph],
        ['RAS–ERK 与 MYC 的相关通路', '#tp53-myc/oncology-node-maps/tpmyc-ras']);
    } else if (id === 'mapk') {
      related.push(['ERK 专题', '#erk/erk-node-maps']);
    } else if (atlas.has(id) && mount.key !== 'atlas' && graph) {
      related.push(['通路机制图', graph]);
    } else if (id.startsWith('tpmyc-') && graph && mount.key !== 'oncology') {
      related.push(['通路机制图', graph]);
    }
    if (mount.key === 'oncology') {
      const isP53 = id === 'tpmyc-p53-response';
      related.push([isP53 ? 'p53mut 专题' : 'MYC 专题', '#tp53-myc/' + (isP53 ? 'tc-p53' : 'tc-myc')]);
    }
    if (id === 'adcy7') {
      related.push(['ADCY7 专题', '#target-evidence/adcy7-evidence']);
    }
    const evidence = recordedEvidence.get(id);
    if (evidence && mount.key !== 'dose') related.push([evidence[0], dosePrefix + evidence[1]]);
    if (mount.key === 'dose' && graph && !related.some(([, href]) => href === graph)) {
      related.push(['通路机制图', graph]);
    }

    const source = pathway?.source;
    if (source && /^https:\/\/(?:www\.)?reactome\.org\/content\/detail\/R-HSA-\d+$/i.test(source)) {
      related.push(['Reactome 通路资料', source, true]);
    }
    const terms = node ? nodeTerms(node) : [onlineBase];
    const onlineQuery = terms[0];
    const searchRoute = '#skill-center/search/context/' + [mount.key,id,node?.id].filter(Boolean).join('/');
    const label = mount.key === 'erk' ? 'ERK 专题' : name;
    const localQuery = node ? node.label : query;
    return {
      label, query:localQuery, onlineQuery, searchRoute, detail, related:related.filter(([, href]) => href && href !== detail),
      caption:node ? label + ' · ' + node.label : label,
      pathId:id, pathLabel:name, nodeId:node?.id || '', nodeLabel:node?.label || name,
      source:node?.source || source || '', alternatives:terms.slice(1),
    };
  }

  function entry(model) {
    if (!model) return null;
    return {pathId:model.pathId,pathLabel:model.pathLabel,nodeId:model.nodeId,label:model.nodeLabel,
      query:model.onlineQuery,route:model.searchRoute,source:model.source,alternatives:[...model.alternatives]};
  }

  function listEntries() {
    const entries = [];
    for (const path of registry.maps) {
      const mount = atlas.has(path.id) ? mounts.find(item=>item.key==='atlas')
        : oncology.has(path.id) ? mounts.find(item=>item.key==='oncology')
        : {key:'registry',host:'',graph:true};
      for (const node of path.nodes) {
        const item = entry(resolve(mount,path.id,node.id));
        if (item) entries.push(item);
      }
    }
    // Standalone topic without a node map.
    if (!pathways.has('adcy7')) entries.push(entry(resolve(mounts.find(item=>item.key==='adcy7'),'adcy7')));
    return entries;
  }
  function showLocal(model) {
    const relatedPaths = model.related.filter(([, href]) => href.startsWith('#')).map(([, href]) => href);
    window.workbenchOpenContextSearch({
      title:model.label, query:model.query, paths:[model.detail,...relatedPaths], online:model.searchRoute,
      group:model.label === 'ADCY7' ? 'sources' : 'pathways',
    });
  }

  const renderers = [];
  for (const mount of mounts) {
    const host = document.getElementById(mount.host);
    if (!host) continue;
    const box = element('aside',null,'wb-context-box');
    box.id = 'context-' + mount.key;
    box.setAttribute('aria-label','当前主题相关资料');
    const top = element('div',null,'wb-context-top');
    const heading = element('div',null,'wb-context-heading');
    const title = element('strong','相关资料与搜索');
    const caption = element('span',null,'wb-context-caption');
    caption.dataset.contextTopic = '';
    heading.append(title,caption);
    const actions = element('div',null,'wb-context-actions');
    const local = element('button','站内搜索');
    local.type = 'button';
    local.dataset.contextLocal = '';
    const online = anchor('查公开文献','#skill-center/search');
    online.dataset.contextOnline = '';
    actions.append(local,online);
    top.append(heading,actions);
    const related = element('div',null,'wb-context-related');
    box.append(top,related);
    const header = host.querySelector(':scope > header');
    const introduction = header || host.querySelector(':scope > h3');
    if (introduction) introduction.after(box);
    else host.prepend(box);

    const status = mount.graph ? host.querySelector('[data-nm-status]') : null;
    const routeSelect = host.querySelector(mount.graph ? '[data-nm-path]' : '[data-ep-path]');
    let current = null;
    function update() {
      const id = mount.fixed || status?.dataset.path || routeSelect?.value;
      const model = resolve(mount,id,status?.dataset.node);
      if (!model || model.searchRoute === current?.searchRoute) return;
      current = model;
      caption.textContent = model.caption;
      online.href = model.searchRoute;
      related.replaceChildren(...model.related.map(item => anchor(...item)));
    }
    local.addEventListener('click',() => {if (current) showLocal(current);});
    if (status) new MutationObserver(update).observe(status,{attributes:true,attributeFilter:['data-path','data-node']});
    routeSelect?.addEventListener('change',update);
    renderers.push(update);
    update();
  }

  const skillView = document.getElementById('sc-view-search');
  const skillQuery = document.getElementById('sc-query');
  const banner = element('aside',null,'wb-context-box wb-context-banner');
  banner.id = 'sc-topic-context';
  banner.hidden = true;
  banner.setAttribute('aria-label','检索来源');
  const bannerCaption = element('span',null,'wb-context-caption');
  const back = anchor('返回主题','#home');
  back.dataset.contextReturn = '';
  const localAgain = element('button','查看站内相关');
  localAgain.type = 'button';
  banner.append(bannerCaption,back,localAgain);
  skillView.prepend(banner);
  let searchContext = null;
  window.WBResearchTopics = Object.freeze({
    list:listEntries,
    current:() => {
      if (!searchContext) return null;
      const activeQuery=skillQuery.value.trim();
      const item=entry(searchContext);
      return [item.query,...item.alternatives].includes(activeQuery) ? {...item,query:activeQuery} : null;
    }
  });
  localAgain.addEventListener('click',() => {if (searchContext) showLocal(searchContext);});

  function readHash() {
    const [page,tab,mode,kind,id,node] = location.hash.slice(1).split('/');
    if (page === 'erk' && tab === 'erk-node-maps' && mode === 'mapk') {
      const control = document.querySelector('#erk-node-maps [data-nm-node]');
      if (control && kind && control.value !== kind && [...control.options].some(option => option.value === kind)) {
        control.value = kind;
        control.dispatchEvent(new Event('change',{bubbles:true}));
      }
    }
    for (const update of renderers) update();
    const mount = mounts.find(item => item.key === kind) || (kind === 'registry' && pathways.has(id) ? {key:'registry'} : null);
    const next = page === 'skill-center' && tab === 'search' && mode === 'context' && mount
      ? resolve(mount,id,node) : null;
    banner.hidden = !next;
    searchContext = next;
    if (!next) return;
    bannerCaption.textContent = '来自 ' + next.caption;
    back.textContent = '返回' + next.label;
    back.href = next.detail;
    window.workbenchPrefillTopicLiterature(next.onlineQuery);
    requestAnimationFrame(() => {
      if (location.hash === next.searchRoute) skillQuery.focus({preventScroll:true});
    });
  }
  skillQuery.addEventListener('input',()=>{
    banner.hidden=!window.WBResearchTopics.current();
  });
  window.addEventListener('hashchange',readHash);
  readHash();
})();
