
(function () {
  'use strict';

  const demoQuery = 'PGK1';
  const demoAccession = 'P00558';
  const species = 'Homo sapiens';
  const maxPathways = 9;
  const maxNodes = 200;
  const uniprotSearch = 'https://rest.uniprot.org/uniprotkb/search';
  const reactomeService = 'https://reactome.org/ContentService/data/';
  const reactomeDetail = 'https://reactome.org/content/detail/';
  const uniprotAccession = /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})$/;
  const targetInput = /^[A-Z0-9][A-Z0-9.-]{0,23}$/;
  const demoPathways = [
    ['R-HSA-70171', 'Glycolysis（糖酵解）', [
      ['P00558', 'PGK1', 'R-HSA-71850', 'PGK 复合物催化反应'],
      ['P04406', 'GAPDH', 'R-HSA-70449', 'GAPDH 四聚体催化反应'],
      ['P60174', 'TPI1', 'R-HSA-70454', 'TPI1 二聚体催化反应'],
      ['P06744', 'GPI', 'R-HSA-70471', 'GPI 二聚体催化反应'],
      ['P06733', 'ENO1', 'R-HSA-71660', '烯醇化酶二聚体催化反应'],
      ['P08237', 'PFKM', 'R-HSA-70467', '磷酸果糖激酶四聚体催化反应']
    ]],
    ['R-HSA-70263', 'Gluconeogenesis（糖异生）', [
      ['P00558', 'PGK1', 'R-HSA-70486', 'PGK 复合物催化反应'],
      ['P04406', 'GAPDH', 'R-HSA-70482', 'GAPDH 四聚体催化反应'],
      ['P60174', 'TPI1', 'R-HSA-70481', 'TPI1 二聚体催化反应'],
      ['P06744', 'GPI', 'R-HSA-70475', 'GPI 二聚体催化反应'],
      ['P06733', 'ENO1', 'R-HSA-70494', '烯醇化酶二聚体催化反应'],
      ['P35558', 'PCK1', 'R-HSA-70241', 'PCK1 催化反应']
    ]]
  ];

  function uniprotUrl(id) {
    return `https://www.uniprot.org/uniprotkb/${id}/entry`;
  }

  function member(id, name, kind, evidence, url) {
    return { id, name, kind, direction: '成员', evidence, url };
  }

  function demo() {
    return {
      target: {
        id: demoAccession, name: 'Phosphoglycerate kinase 1（磷酸甘油酸激酶 1）',
        gene: demoQuery, species, url: uniprotUrl(demoAccession)
      },
      pathways: demoPathways.map(([id, name, entries]) => ({
        id, name, url: reactomeDetail + id,
        nodes: entries.map(([accession, gene, eventId, eventName]) => (
          member(`UniProt:${accession}`, gene, '蛋白质', `Reactome 人工审核反应 ${eventId} · ${eventName}`, reactomeDetail + eventId)
        ))
      })),
      otherPathways: [],
      origin: '离线样例 · Reactome 与 UniProtKB',
      limits: [
        '内置样例选录两条人类代谢通路，每条列出 6 个可在反应条目核对的蛋白成员。',
        '共享节点依据同一个 UniProt 蛋白参考编号匹配。亚型、定位和修饰状态需单独查证。',
        '成员标签表示数据库记录的参与关系。具体反应角色及方向见来源条目。'
      ]
    };
  }

  async function getData(url, source, signal, format = 'json') {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const onAbort = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    const deadline = source.trim() === 'Reactome' ? 20000 : 16000;
    const timeout = setTimeout(() => controller.abort(), deadline);

    try {
      let response;
      try {
        response = await window.WBSearchPrivacy.fetch(url, { signal: controller.signal, credentials: 'omit' });
      } catch (error) {
        signal?.throwIfAborted();
        if (window.WBSearchPrivacy.isPublic === false) throw error;
        throw new Error(`${source}连接${controller.signal.aborted ? '超时' : '失败，请检查网络或浏览器的联网权限'}。`);
      }
      if (response.status === 429) throw new Error(`${source}请求过于频繁（HTTP 429），请稍后重试。`);
      if (!response.ok) throw new Error(`${source}返回 HTTP ${response.status}。`);
      try {
        return await response[format]();
      } catch (error) {
        signal?.throwIfAborted();
        throw new Error(controller.signal.aborted ? `${source}读取超时。` : `${source}返回数据暂时无法读取。`);
      }
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async function resolveTarget(query, signal) {
    const accession = uniprotAccession.test(query);
    const match = accession ? `accession:${query}` : `gene_exact:${query}`;
    const search = new URLSearchParams({
      query: `${match} AND organism_id:9606 AND reviewed:true`,
      fields: 'accession,gene_primary,gene_synonym,protein_name,organism_id,organism_name', format: 'tsv', size: '16'
    });
    const table = await getData(`${uniprotSearch}?${search}`, 'UniProtKB ', signal, 'text');
    const [header,...lines] = table.trimEnd().split(/\r?\n/);
    const columns = header.split('\t');
    if (columns.length !== 6 || columns[0] !== 'Entry' || !/gene/i.test(columns[1]) || !/synonym/i.test(columns[2]) ||
      !/protein/i.test(columns[3]) || !/organism.*id/i.test(columns[4]) || !/organism/i.test(columns[5])) {
      throw new Error('UniProtKB 返回列与请求不符。');
    }
    const matches = new Map();
    for (const line of lines) {
      const [id, gene, aliases, name, taxon, organism] = line.split('\t');
      if (!uniprotAccession.test(id) || !organism || !name || !taxon) throw new Error('UniProtKB 返回了不完整的靶点行。');
      if (taxon !== '9606') continue;
      const rank = accession ? Number(id === query) * 3 : gene.toUpperCase() === query ? 2 : Number(aliases.toUpperCase().split(/\s+/).includes(query));
      if (rank) matches.set(id,{id,name,gene,species:organism,url:uniprotUrl(id),rank,matchedBy:['','基因别名','主基因符号','UniProt 编号'][rank]});
    }
    const ranked = [...matches.values()].sort((a,b) => b.rank - a.rank);
    if (!ranked.length) throw Object.assign(new Error('UniProtKB 本次查询没有匹配的人类已审核条目。'),{resolvedEmpty:true});
    const top = ranked.filter(record => record.rank === ranked[0].rank);
    if (top.length > 1) throw new Error(`名称匹配多个已审核条目，请指定 UniProtKB 编号 ${top.map(target => target.id).join('、')}。`);
    return top[0];
  }

  function referenceMember(entry, pathway) {
    if (!entry || typeof entry.identifier !== 'string') return null;
    const key = entry.identifier.toUpperCase();
    const displayName = entry.name?.[0] || entry.displayName || key;
    const evidence = `Reactome 通路参与实体 ${pathway.id}`;
    if (entry.databaseName === 'UniProt' && uniprotAccession.test(key)) {
      return member(`UniProt:${key}`, displayName, '蛋白质', evidence, pathway.url);
    }
    if (entry.databaseName === 'ChEBI' && /^(?:CHEBI:)?[0-9]+$/.test(key)) {
      const accession = key.replace(/^CHEBI:/, '');
      return member(`ChEBI:CHEBI:${accession}`, displayName, '化学实体', evidence, pathway.url);
    }
    return null;
  }

  async function listMembers(pathway, target, signal) {
    const nodes = new Map();
    const entries = await getData(`${reactomeService}participants/${pathway.id}/referenceEntities`, 'Reactome ', signal);
    if (!Array.isArray(entries)) throw new Error('Reactome 返回的参与实体格式有变化。');
    if (entries.some(entry => !entry || typeof entry !== 'object' || Array.isArray(entry) ||
      !('identifier' in entry || 'schemaClass' in entry || 'databaseName' in entry))) {
      throw new Error('Reactome 返回的参与实体结构无法核对。');
    }
    entries.forEach(entry => {
      const node = referenceMember(entry, pathway);
      if (node && !nodes.has(node.id)) nodes.set(node.id, node);
    });

    const targetId = `UniProt:${target.id}`;
    const ordered = [...nodes.values()].sort((a, b) => {
      const targetFirst = Number(b.id === targetId) - Number(a.id === targetId);
      return targetFirst || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    });
    return { ...pathway, nodes: ordered.slice(0, maxNodes), nodeTotal: ordered.length };
  }

  async function getPathways(target, signal, previous) {
    let matched, mappingRetrievedAt, mappingExamined;
    if (previous?.mappingStatus === 'ok') {
      matched = [...previous.pathways,...previous.otherPathways].map(({id,name,url}) => ({id,name,url}));
      mappingRetrievedAt = previous.mappingRetrievedAt;
      mappingExamined = previous.mappingExamined;
    } else {
      const records = await getData(`${reactomeService}mapping/UniProt/${target.id}/pathways`, 'Reactome ', signal);
      if (!Array.isArray(records) || records.some(record => !record || typeof record.stId !== 'string' ||
        typeof record.schemaClass !== 'string' || typeof record.displayName !== 'string' ||
        typeof record.speciesName !== 'string' || typeof record.isInDisease !== 'boolean' || typeof record.isInferred !== 'boolean')) {
        throw new Error('Reactome 返回的通路格式有变化。');
      }
      mappingExamined = records.length;
      const paths = new Map();
      for (const record of records) {
        if (/^R-HSA-\d+$/.test(record.stId) && record.speciesName === species && record.schemaClass === 'Pathway' &&
          record.isInDisease === false && record.isInferred === false) {
          paths.set(record.stId,{id:record.stId,name:record.displayName,url:reactomeDetail+record.stId});
        }
      }
      matched = [...paths.values()].sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
      mappingRetrievedAt = new Date().toISOString();
    }
    const selected = matched.slice(0, maxPathways);
    const otherPathways = matched.slice(maxPathways);
    const limits = [
      '检索范围为 Reactome 人类通路中的非疾病、非物种推断记录。',
      '节点按 UniProt 或 ChEBI 参考编号识别。蛋白亚型、定位和修饰状态需单独查证。',
      '通路参与或同一参考编号的共现只代表数据库关联。具体反应角色及方向见原始通路条目。'
    ];
    if (Number.isInteger(mappingExamined)) limits.unshift(`Reactome 原始映射 ${mappingExamined} 条，按物种、类型、疾病与推断状态筛选并去重后保留 ${matched.length} 条。`);
    if (otherPathways.length) {
      limits.push(`符合范围的通路共 ${matched.length} 条。按名称排序的前 ${selected.length} 条可展开节点，其余条目提供来源链接。`);
    }

    const previousPaths = new Map((previous?.pathways || []).map(pathway => [pathway.id,pathway]));
    const pending = selected.filter(pathway => previousPaths.get(pathway.id)?.nodeStatus !== 'ok');
    const byId = new Map(selected.map(pathway => [pathway.id,previousPaths.get(pathway.id) || pathway]));
    for (let index = 0; index < pending.length; index += 3) {
      const batch = pending.slice(index, index + 3);
      const results = await Promise.allSettled(batch.map(pathway => listMembers(pathway,target,signal)));
      signal?.throwIfAborted();
      for (const [offset,result] of results.entries()) {
        const p = batch[offset];
        byId.set(p.id, result.status === 'fulfilled' ? {...result.value,nodeStatus:'ok',
          nodeRetrievedAt:new Date().toISOString(),nodeUnavailable:false,status:''} :
          {...p,nodes:[],nodeStatus:'error',nodeUnavailable:true,status:'成员检索未完成。' + result.reason.message});
      }
      if (results.every(result => result.status === 'rejected')) {
        for (const p of pending.slice(index + batch.length)) byId.set(p.id,
          {...p,nodes:[],nodeStatus:'notRequested',nodeUnavailable:true,status:'同批成员请求均失败，此通路的成员尚未请求。'});
        break;
      }
    }
    const pathways = selected.map(pathway => byId.get(pathway.id));
    const truncated = pathways.filter(pathway => pathway.nodeTotal > maxNodes).length;
    if (truncated) limits.push(`${truncated} 条通路的参考实体超过 ${maxNodes} 项，显示有限，交集基于已显示节点。`);
    if (!selected.length) limits.push('Reactome 本次查询未返回符合上述范围的通路记录。');
    return { pathways, otherPathways, limits, mappingStatus:'ok', mappingRetrievedAt, mappingExamined };
  }

  async function lookup(query, { signal, online = false, previous } = {}) {
    signal?.throwIfAborted();
    const raw = String(query ?? '').normalize('NFKC').trim();
    if (/^perk$/i.test(raw) && raw !== 'PERK') throw Object.assign(new Error(raw === 'pERK'
      ? 'pERK 表示 ERK 的磷酸化状态。请分别输入 MAPK1（ERK2）或 MAPK3（ERK1）查询基因通路。'
      : '请明确输入 EIF2AK3（PERK），或用 MAPK1 / MAPK3 查 ERK。'),{ambiguousState:true});
    const normalized = raw.toUpperCase();
    if (!targetInput.test(normalized)) throw new Error('请输入一个人类基因符号或 UniProtKB 编号。');
    if (!online && (normalized === demoQuery || normalized === demoAccession)) return demo();

    if (!online) throw new Error('当前为离线模式。请启用公开检索以查询其他靶点，或打开 PGK1 离线示例。');
    if (previous?.query !== normalized || !previous.targetRetrievedAt) previous = null;
    const target = previous?.target || await resolveTarget(normalized,signal);
    const targetRetrievedAt = previous?.targetRetrievedAt || new Date().toISOString();
    let paths;
    try {
      paths = await getPathways(target,signal,previous);
    } catch (error) {
      signal?.throwIfAborted();
      paths = {pathways:[],otherPathways:[],limits:[],mappingStatus:'error',
        mappingIssue:error.message || 'Reactome 通路检索未完成。'};
    }
    return {target,query:normalized,targetRetrievedAt,...paths,origin:'在线查询 · Reactome 与 UniProtKB'};
  }

  window.WBTargetData = Object.freeze({ lookup, demoQuery });
}());
