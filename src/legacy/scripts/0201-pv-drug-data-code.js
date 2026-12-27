
(() => {
  const api = 'https://www.ebi.ac.uk/chembl/api/data/';
  const compoundPages = 'https://www.ebi.ac.uk/chembl/explore/compound/';
  const pubchem = 'https://pubchem.ncbi.nlm.nih.gov/';
  const chemblId = /^CHEMBL[1-9][0-9]*$/;
  const keyPattern = /^[A-Z]{14}-[A-Z]{10}-[A-Z]$/;
  const listLimit = 12;
  const kindNames = {
    'Small molecule': '小分子',
    'Antibody': '抗体',
    'Antibody drug conjugate': '抗体偶联药物',
    'Protein': '蛋白质',
    'Enzyme': '酶',
    'Peptide': '肽',
    'Oligonucleotide': '寡核苷酸',
    'Oligosaccharide': '寡糖',
    'Unclassified': '未分类'
  };

  function clean(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }

  async function getJson(url, signal, allowMissing = false) {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(10000);
    const response = await window.WBSearchPrivacy.fetch(url, {
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: {Accept: 'application/json'}
    });
    if (allowMissing && response.status === 404) return null;
    if (!response.ok) throw window.WorkbenchProteinFeedback.httpError(response, new URL(url).hostname);
    const data = await response.json();
    if (data === null) throw Error('服务返回的数据结构不完整。');
    return data;
  }

  function candidate(row) {
    const id = row?.molecule_chembl_id;
    if (!chemblId.test(id || '')) return null;
    const moleculeType = clean(row.molecule_type);
    return {
      id,
      name: clean(row.pref_name) || id,
      formula: clean(row.molecule_properties?.full_molformula),
      kind: kindNames[moleculeType] || moleculeType || '类型未标明',
      moleculeType
    };
  }

  let lastExact = null;
  async function getCompound(id, signal) {
    const row = await getJson(api + 'molecule/' + id + '.json', signal, true);
    if (row && row.molecule_chembl_id !== id) {
      throw Error('ChEMBL 返回的记录编号与提交的编号不一致。');
    }
    return row;
  }

  async function search(value, signal) {
    const query = String(value ?? '').normalize('NFKC').trim();
    if (!query || query.length > 100) {
      throw Error('请输入 1–100 个字符的药物名、ChEMBL 编号或标准 InChIKey。');
    }
    const id = query.toUpperCase();
    const warnings = [];
    if (chemblId.test(id)) {
      const row = await getCompound(id, signal);
      signal?.throwIfAborted();
      const entry = candidate(row);
      if (entry) {
        entry.matchReason = '精确 ChEMBL 编号';
        lastExact = {id, row, at: performance.now()};
      }
      return {entries: entry ? [entry] : [], warnings};
    }
    const exactKey = keyPattern.test(id);
    const params = new URLSearchParams(exactKey
      ? {molecule_structures__standard_inchi_key: id, limit: String(listLimit)}
      : {q: query, limit: String(listLimit)});
    const resource = exactKey ? 'molecule.json?' : 'molecule/search.json?';
    const payload = await getJson(api + resource + params, signal);
    if (!Array.isArray(payload?.molecules)) throw Error('ChEMBL 未返回有效的药物候选列表。');
    const entries = [];
    const seen = new Set();
    const normalize = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const term = normalize(query);
    for (const row of payload.molecules) {
      if (exactKey && row?.molecule_structures?.standard_inchi_key !== id) continue;
      const entry = candidate(row);
      if (!entry || seen.has(entry.id)) continue;
      const preferred = normalize(row.pref_name);
      const aliases = (row.molecule_synonyms || []).flatMap(alias => [alias?.molecule_synonym,alias?.synonyms]).map(normalize).filter(Boolean);
      const rank = exactKey ? 4 : term && preferred === term ? 3 : term && aliases.includes(term) ? 2 :
        term && [preferred,...aliases].some(name => (' ' + name + ' ').includes(' ' + term + ' ')) ? 1 : 0;
      if (!rank) continue;
      seen.add(entry.id);
      entries.push({...entry,matchLevel:rank,matchReason:['','名称短语','同义名精确匹配','首选名精确匹配','精确 InChIKey'][rank]});
    }
    entries.sort((a,b) => b.matchLevel - a.matchLevel || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    if (payload.molecules.length > entries.length) warnings.push(`本页 ${payload.molecules.length} 条原始记录，${entries.length} 条通过身份核对及去重。`);
    if (payload.page_meta?.next || Number(payload.page_meta?.total_count) > listLimit) {
      warnings.push(`已核对 ChEMBL 当前页，数据库另有记录。可用完整名称或编号缩小范围。`);
    }
    return {entries, warnings};
  }

  async function pubchemCompound(inchiKey, signal) {
    const endpoint = pubchem + 'rest/pug/compound/inchikey/' + inchiKey + '/property/InChIKey/JSON';
    const payload = await getJson(endpoint, signal, true);
    if (!payload) return null;
    const properties = payload.PropertyTable?.Properties;
    if (!Array.isArray(properties)) throw Error('PubChem 未返回可核验的结构标识。');
    const cids = new Set(properties
      .filter(row => row.InChIKey === inchiKey && Number.isSafeInteger(row.CID) && row.CID > 0)
      .map(row => row.CID));
    if (cids.size !== 1) return null;
    const [cid] = cids;
    return {cid, source: pubchem + 'compound/' + cid};
  }

  function componentLength(sequence, type) {
    if (typeof sequence !== 'string') return null;
    const normalized = sequence.replace(/\s+/g, '').toUpperCase();
    const alphabet = type === 'protein' ? /^[A-Z]+$/ : /^[ACGTUNRYKMSWBDHV]+$/;
    return alphabet.test(normalized) ? normalized.length : null;
  }

  async function components(id, signal) {
    const source = api + 'biotherapeutic.json?' + new URLSearchParams({molecule_chembl_id: id, limit: '2'});
    const payload = await getJson(source, signal, true);
    if (!payload) return [];
    if (!Array.isArray(payload.biotherapeutics)) throw Error('ChEMBL 未返回有效的生物治疗药物组分。');
    const rows = payload.biotherapeutics.filter(row => row.molecule_chembl_id === id);
    if (rows.length !== 1 || !Array.isArray(rows[0].biocomponents)) return [];
    const chains = [];
    for (const component of rows[0].biocomponents) {
      const type = String(component.component_type ?? '').toLowerCase();
      if (!['protein', 'rna', 'dna'].includes(type)) continue;
      const length = componentLength(component.sequence, type);
      if (!length) continue;
      const kind = type === 'protein' ? '蛋白链' : type.toUpperCase() + ' 链';
      chains.push({
        label: `${kind} ${chains.length + 1}`,
        kind,
        length,
        unit: type === 'protein' ? 'aa' : 'nt',
        sequence: null,
        source
      });
    }
    return chains;
  }

  async function detail(value, signal) {
    const id = String(value ?? '').trim().toUpperCase();
    if (!chemblId.test(id)) throw Error('请选择有效的 ChEMBL 药物编号。');
    signal?.throwIfAborted();
    const recent = lastExact?.id === id && performance.now() - lastExact.at < 30_000;
    const row = recent ? lastExact.row : await getCompound(id, signal);
    if (recent) lastExact = null;
    if (!row) throw Error('ChEMBL 未找到该编号。');
    const entry = candidate(row);
    const key = row.molecule_structures?.standard_inchi_key;
    const inchiKey = keyPattern.test(key || '') ? key : null;
    const parent = row.molecule_hierarchy?.parent_chembl_id;
    const parentId = chemblId.test(parent || '') ? parent : null;
    const structurePresent = Boolean(clean(row.molecule_structures?.canonical_smiles) || inchiKey);
    const weight = Number(row.molecule_properties?.full_mwt);
    const hasBiocomponents = ['Antibody', 'Antibody drug conjugate', 'Protein', 'Enzyme', 'Peptide',
      'Oligonucleotide', 'Oligosaccharide'].includes(entry.moleculeType);
    const [crossReference, polymer] = await Promise.allSettled([
      inchiKey ? pubchemCompound(inchiKey, signal) : Promise.resolve(null),
      hasBiocomponents ? components(id, signal) : Promise.resolve([])
    ]);
    signal?.throwIfAborted();
    const warnings = [];
    const chains = polymer.status === 'fulfilled' ? polymer.value : [];
    const linkedCompound = crossReference.status === 'fulfilled' ? crossReference.value : null;
    if (crossReference.status === 'rejected') warnings.push('本次未完成 PubChem 结构标识交叉核对。');
    if (polymer.status === 'rejected') warnings.push('本次未取得 ChEMBL 链组分数据。');
    else if (hasBiocomponents && !chains.length && !structurePresent) warnings.push('ChEMBL 未提供可绘制的链组分。');
    return {
      ...entry,
      weight: Number.isFinite(weight) && weight > 0 ? weight : null,
      inchiKey,
      parentId,
      source: compoundPages + id,
      image: linkedCompound ? pubchem + 'rest/pug/compound/cid/' + linkedCompound.cid + '/PNG?image_size=large'
        : structurePresent ? api + 'image/' + id + '.svg' : null,
      pubchem: linkedCompound?.source || null,
      chains,
      partial:crossReference.status === 'rejected' || polymer.status === 'rejected',
      warnings
    };
  }

  window.WorkbenchDrugData = Object.freeze({search, detail});
})();

