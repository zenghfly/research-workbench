
(() => {
  const endpoint = 'https://data.rcsb.org/rest/v1/core/chemcomp/';
  const source = 'https://www.rcsb.org/ligand/';
  const componentCode = /^[A-Z0-9]{1,8}$/;
  const standardKey = /^[A-Z]{14}-[A-Z]{8}S[A-Z]-[A-Z]$/;
  const readText = value => typeof value === 'string' && !/^[.?]$/.test(value.trim()) ? value.trim() : '';

  async function lookup(ccd, signal) {
    const id = readText(ccd).toUpperCase();
    if (!componentCode.test(id)) return null;
    const timeout = AbortSignal.timeout(12000);
    const response = await window.WBSearchPrivacy.fetch(endpoint + id, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: {Accept: 'application/json'}
    });
    if (response.status === 404) return null;
    if (!response.ok) throw window.WorkbenchProteinFeedback.httpError(response, 'RCSB 配体字典');
    const summary = await response.json();
    const component = summary?.chem_comp;
    if (component?.id !== id) throw Error('返回的 RCSB 配体编号与查询不符。');
    const inchiKey = readText(summary.rcsb_chem_comp_descriptor?.InChIKey);
    return {
      id,
      name: readText(component.name) || id,
      formula: readText(component.formula),
      inchiKey: standardKey.test(inchiKey) ? inchiKey : '',
      source: source + id
    };
  }

  window.WorkbenchDrugCCD = Object.freeze({lookup});
})();

