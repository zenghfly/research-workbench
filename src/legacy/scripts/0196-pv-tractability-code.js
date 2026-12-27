
(() => {
  const endpoint = 'https://api.platform.opentargets.org/api/v4/graphql';
  const documentation = 'https://platform-docs.opentargets.org/target/tractability';
  const accessionPattern = /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})(?:-[1-9][0-9]*)?$/;
  const genePattern = /^ENSG[0-9]{11}(?:\.[0-9]+)?$/;
  const maximumCandidates = 8;
  const targetFields = 'id approvedSymbol proteinIds { id source } tractability { modality label value }';
  const searchQuery = `query FindProtein($accession: String!) {
    search(queryString: $accession, entityNames: ["target"], page: {index: 0, size: 8}) {
      total
      hits { id entity }
    }
  }`;

  function result(status, target = null, records = [], warnings = []) {
    return {status, target, records, source: target ? 'https://platform.opentargets.org/target/' + target.id : documentation, warnings};
  }

  function geneIds(values) {
    return [...new Set(values.filter(value => typeof value === 'string' && genePattern.test(value))
      .map(value => value.split('.')[0]))];
  }

  async function read(url, signal, options = {}, allowMissing = false) {
    const response = await window.WBSearchPrivacy.fetch(url, {
      ...options, credentials: 'omit', referrerPolicy: 'no-referrer', signal,
      headers: {Accept: 'application/json', ...options.headers}
    });
    if (allowMissing && response.status === 404) return null;
    if (!response.ok) throw window.WorkbenchProteinFeedback.httpError(response, new URL(url).hostname);
    return response.json();
  }

  async function graph(query, variables, signal) {
    const body = await read(endpoint, signal, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({query, variables})
    });
    if (!body?.data || body.errors?.length) throw Error('Open Targets GraphQL incomplete response');
    return body.data;
  }

  async function getUniProt(accession, signal) {
    const params = new URLSearchParams({fields: 'accession,organism_id,xref_ensembl'});
    const data = await read('https://rest.uniprot.org/uniprotkb/' + accession + '.json?' + params, signal, {}, true);
    if (!data) return null;
    if (data.primaryAccession !== accession) throw Error('Unexpected UniProt accession');
    return {
      taxon: Number(data.organism?.taxonId),
      ids: geneIds((data.uniProtKBCrossReferences || []).filter(row => row.database === 'Ensembl')
        .flatMap(row => (row.properties || []).filter(item => item.key === 'GeneId').map(item => item.value)))
    };
  }

  async function byAccession(accession, signal) {
    const {search: index} = await graph(searchQuery, {accession}, signal);
    if (!Array.isArray(index?.hits) || !Number.isInteger(index.total)) throw Error('Unexpected Open Targets index');
    return {
      ids: geneIds(index.hits.filter(hit => hit.entity === 'target').map(hit => hit.id)),
      truncated: index.total > index.hits.length
    };
  }

  async function getProfiles(ids, signal) {
    if (!ids.length) return [];
    const keys = ids.map((_, index) => 'target' + index);
    const variables = Object.fromEntries(keys.map((key, index) => [key, ids[index]]));
    const declarations = keys.map(key => '$' + key + ': String!').join(', ');
    const queries = keys.map(key => key + ': target(ensemblId: $' + key + ') { ' + targetFields + ' }');
    const data = await graph('query MatchTargets(' + declarations + ') { ' + queries.join(' ') + ' }', variables, signal);
    return keys.map((key, index) => {
      const target = data[key];
      if (target && target.id !== ids[index]) throw Error('Unexpected Ensembl gene ID');
      return target;
    }).filter(Boolean);
  }

  function isLinked(target, accession) {
    return Array.isArray(target.proteinIds) && target.proteinIds.some(row =>
      /^uniprot_(?:swissprot|trembl)$/.test(row.source || '') && row.id === accession);
  }

  const noTarget = () => result('no-target', null, [], [
    'Open Targets 暂无与所选 UniProt 条目可核对的人类靶点。'
  ]);
  const ambiguous = () => result('ambiguous', null, [], [
    '返回了多个或未完全核对的 Ensembl 候选，需要进一步确认靶点身份。'
  ]);
  const nonhuman = () => result('nonhuman', null, [], [
    'Open Targets 成药线索用于人类靶点，本次没有调用该成药证据索引。'
  ]);

  async function search(entry, signal) {
    signal?.throwIfAborted();
    const id = String(entry?.accession || '').toUpperCase().trim();
    if (!accessionPattern.test(id)) return noTarget();
    const accession = id.split('-')[0];
    const knownTaxon = Number(entry.taxon || entry.taxonomyId || 0);
    if (knownTaxon && knownTaxon !== 9606) return nonhuman();
    const time = AbortSignal.timeout(17000);
    const request = signal ? AbortSignal.any([signal, time]) : time;
    try {
      let refs = geneIds([entry.ensemblId, ...(Array.isArray(entry.ensemblIds) ? entry.ensemblIds : [])]);
      if (!knownTaxon || !refs.length) {
        const uniprot = await getUniProt(accession, request);
        if (!uniprot) return noTarget();
        if (uniprot.taxon !== 9606) return nonhuman();
        refs = uniprot.ids;
      }
      if (refs.length > maximumCandidates) return ambiguous();
      let profiles = await getProfiles(refs, request);
      let linked = profiles.filter(target => isLinked(target, accession));
      if (linked.length > 1) return ambiguous();
      if (!linked.length && refs.length === 1 && profiles.length === 1) {
        linked = profiles;
      }
      if (!linked.length) {
        const index = await byAccession(accession, request);
        if (index.truncated) return ambiguous();
        profiles = await getProfiles(index.ids, request);
        linked = profiles.filter(target => isLinked(target, accession));
      }
      if (linked.length > 1) return ambiguous();
      if (!linked.length) return noTarget();
      const [profile] = linked;
      const target = {id: profile.id, name: profile.approvedSymbol || profile.id};
      if (profile.tractability != null && !Array.isArray(profile.tractability)) {
        throw Error('Unexpected Open Targets tractability');
      }
      const records = (profile.tractability || []).filter(record => typeof record.modality === 'string' &&
        typeof record.label === 'string' && typeof record.value === 'boolean');
      const warnings = ['这些条目描述基因层面的既有证据或评估线索。'];
      if (entry.variant || entry.isoform || accession !== id) {
        warnings.push('具体变体或异构体的成药性仍需对应条目验证。');
      }
      if (!isLinked(profile, accession)) warnings.push('依据 UniProt 的 Ensembl 交叉引用对应。');
      if (!records.some(record => record.value)) {
        warnings.push(records.length
          ? '当前各评估项未标为已具备支持，后续可用新的数据库和实验证据复核。'
          : 'Open Targets 当前未返回成药线索标签。');
        return result('no-evidence', target, records, warnings);
      }
      return result('found', target, records, warnings);
    } catch (error) {
      signal?.throwIfAborted();
      return result('unavailable', null, [], ['Open Targets 或靶点编号映射查询未完成。' + window.WorkbenchProteinFeedback.failureText(error)]);
    }
  }

  window.WorkbenchTractability = Object.freeze({search});
})();

