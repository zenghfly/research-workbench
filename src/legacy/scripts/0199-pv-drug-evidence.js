
(() => {
  const api = 'https://www.ebi.ac.uk/chembl/api/data/';
  const website = 'https://www.ebi.ac.uk/chembl/explore/';
  const docs = 'https://chembl.gitbook.io/chembl-interface-documentation/web-services/chembl-data-web-services';
  const accessionPattern = /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})(?:-[1-9][0-9]*)?$/;
  const chemblId = /^CHEMBL[1-9][0-9]*$/;
  const displayLimit = 8;

  async function readList(resource, key, filters, signal) {
    const url = api + resource + '.json?' + new URLSearchParams(filters);
    const response = await window.WBSearchPrivacy.fetch(url, {
      signal, credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: {Accept: 'application/json'}
    });
    if (!response.ok) throw window.WorkbenchProteinFeedback.httpError(response, 'ChEMBL');
    const data = await response.json();
    if (!Array.isArray(data?.[key])) throw Error('Unexpected ChEMBL response');
    return {rows: data[key], more: Boolean(data.page_meta?.next)};
  }

  function result(status, target = null, warnings = [], entries = []) {
    return {
      status, target, entries, warnings,
      source: target ? website + 'target/' + target.id : docs
    };
  }

  async function search(accession, signal) {
    signal?.throwIfAborted();
    const id = String(accession ?? '').trim().toUpperCase();
    if (!accessionPattern.test(id)) {
      return result('no-target', null, ['请输入有效的 UniProt 编号。']);
    }
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(16000)].filter(Boolean));
    let target;
    try {
      const matches = await readList('target', 'targets', {
        target_components__accession: id, target_type: 'SINGLE PROTEIN', organism: 'Homo sapiens',
        only: 'target_chembl_id,pref_name,organism,tax_id,target_type,target_components', limit: 15
      }, requestSignal);
      const exact = matches.rows.filter(row =>
        chemblId.test(row?.target_chembl_id) &&
        Number(row.tax_id) === 9606 && row.target_type === 'SINGLE PROTEIN' &&
        row.target_components?.length === 1 && row.target_components[0]?.accession === id
      );
      if (exact.length > 1 || matches.more) {
        return result('ambiguous', null, ['ChEMBL 返回多个候选，暂无法唯一核对精确的人类单蛋白靶点。']);
      }
      if (!exact.length) {
        return result('no-target', null, ['ChEMBL 暂无此编号精确匹配的人类单蛋白靶点记录。']);
      }
      const match = exact[0];
      target = {id: match.target_chembl_id, name: match.pref_name || id, accession: id};

      const mechanisms = await readList('mechanism', 'mechanisms', {
        target_chembl_id: target.id, direct_interaction: 1, limit: 36,
        only: 'molecule_chembl_id,target_chembl_id,direct_interaction,action_type,mechanism_of_action'
      }, requestSignal);
      const direct = new Map();
      for (const record of mechanisms.rows) {
        if (record?.target_chembl_id !== target.id || Number(record.direct_interaction) !== 1 ||
            !chemblId.test(record.molecule_chembl_id)) continue;
        const description = record.mechanism_of_action?.trim() || record.action_type?.trim();
        if (!description) continue;
        if (!direct.has(record.molecule_chembl_id)) direct.set(record.molecule_chembl_id, new Set());
        direct.get(record.molecule_chembl_id).add(description);
      }
      if (!direct.size) {
        return result('no-evidence', target, [mechanisms.more
          ? '当前页没有通过靶点与直接作用核对的机制记录。ChEMBL 尚有后续页，完整结果待核。'
          : '本次 ChEMBL 检索没有返回通过靶点与直接作用核对的机制记录。']);
      }
      const ids = [...direct.keys()].slice(0, displayLimit);
      const warnings = ['这是单蛋白靶点层面的机制记录。具体变体及其三维结合位点须查对应原始证据。'];
      if (mechanisms.more || direct.size > displayLimit) warnings.push(`本页展示 ${ids.length} 个通过核对的化合物，完整记录见 ChEMBL。`);

      let names = new Map();
      try {
        const compounds = await readList('molecule', 'molecules', {
          molecule_chembl_id__in: ids.join(','), only: 'molecule_chembl_id,pref_name', limit: displayLimit
        }, requestSignal);
        names = new Map(compounds.rows.map(row => [row.molecule_chembl_id, row.pref_name]));
      } catch (error) {
        signal?.throwIfAborted();
        warnings.push('化合物名称查询未完成。' + window.WorkbenchProteinFeedback.failureText(error) + ' 已保留 ChEMBL 编号与机制记录。');
      }
      return result('found', target, warnings, ids.map(molecule => ({
        id: molecule,
        name: names.get(molecule) || molecule,
        label: 'ChEMBL 直接作用机制 · ' + [...direct.get(molecule)].join(' / '),
        source: website + 'compound/' + molecule
      })));
    } catch (error) {
      signal?.throwIfAborted();
      return result('unavailable', target, ['本次 ChEMBL 查询未完成。' + window.WorkbenchProteinFeedback.failureText(error)]);
    }
  }

  window.WorkbenchDrugEvidence = Object.freeze({search});
})();

