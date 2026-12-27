
(() => {
  const api = 'https://www.ebi.ac.uk/pdbe/api/v2/';
  const limit = 24;
  const water = new Set(['HOH','WAT','DOD']);
  const sugar = new Set(['NAG','NDG','MAN','BMA','FUC','GAL','GLC','SIA']);

  async function fetchData(path, id, signal) {
    const timeout = AbortSignal.timeout(10000);
    const response = await window.WBSearchPrivacy.fetch(api + path, {
      credentials:'omit',
      referrerPolicy:'no-referrer',
      headers:{Accept:'application/json'},
      signal:signal ? AbortSignal.any([signal,timeout]) : timeout
    });
    if (response.status === 404) return null;
    if (!response.ok) throw window.WorkbenchProteinFeedback.httpError(response, 'PDBe');
    const payload = await response.json();
    if (!Object.hasOwn(payload,id)) throw Error('PDBe 返回的数据缺少该结构条目。');
    return payload[id];
  }

  function authorNumber(value) {
    if (!Number.isInteger(value.author_residue_number)) return null;
    const insertion = String(value.author_insertion_code ?? '').trim().replace(/^[.?]$/, '');
    return String(value.author_residue_number) + insertion;
  }

  const residueKey = (chain, number, code) => JSON.stringify([chain,number,code]);

  function humanResidues(entities, listing) {
    const human = new Set(entities.filter(entity => {
      const origins = entity.source || [];
      return entity.molecule_type === 'polypeptide(L)' && origins.length &&
        origins.every(origin => Number(origin.tax_id) === 9606);
    }).map(entity => entity.entity_id));
    const residues = new Set();
    for (const molecule of listing.molecules || []) {
      if (!human.has(molecule.entity_id)) continue;
      for (const chain of molecule.chains || []) {
        if (typeof chain.chain_id !== 'string') continue;
        for (const residue of chain.residues || []) {
          const number = authorNumber(residue);
          if (number !== null && residue.observed_ratio > 0) {
            residues.add(residueKey(chain.chain_id.trim(),number,residue.residue_name));
          }
        }
      }
    }
    return residues;
  }

  function ligandCategory(ligand, residueChains) {
    if (/\bion\b/i.test(ligand.chem_comp_name || '')) {
      return {kind:'ion',concept:'离子接触',detail:'离子或金属配位的坐标证据。'};
    }
    if (ligand.carbohydrate_polymer || sugar.has(ligand.chem_comp_id)) {
      return {kind:'carbohydrate',concept:'糖组分接触',detail:'糖基或糖分子组分的接触记录。'};
    }
    const isDrugLike = (ligand.annotations || []).some(annotation =>
      annotation.type === 'drug-like' && residueChains.has(annotation.interacting_entity?.auth_asym_id)
    );
    return isDrugLike
      ? {kind:'drug_like',concept:'类药配体接触',detail:'PDBe 对相应蛋白链和配体给出类药注释。'}
      : {kind:'ligand',concept:'小分子接触',detail:'条目中解析的小分子。可能是实验化合物或结晶组分。'};
  }

  async function ligandSite(id, ligand, residueIndex, signal) {
    const ligandNumber = authorNumber(ligand);
    const chain = ligand.chain_id;
    const code = ligand.chem_comp_id;
    const path = 'pdb/bound_ligand_interactions/' + id + '/' +
      encodeURIComponent(chain) + '/' + encodeURIComponent(ligandNumber) + '?preserve_case=true';
    const payload = await fetchData(path,id,signal);
    const match = (payload || []).find(item => {
      const bound = item.ligand;
      return bound?.chain_id === chain && authorNumber(bound) === ligandNumber && bound.chem_comp_id === code;
    });
    if (!match) return null;
    const residues = new Map();
    for (const contact of match.interactions || []) {
      const end = contact.end;
      if (!end || typeof end.chain_id !== 'string') continue;
      const mappedChain = end.chain_id.trim();
      const number = authorNumber(end);
      if (number === null || !residueIndex.has(residueKey(mappedChain,number,end.chem_comp_id))) continue;
      residues.set(residueKey(mappedChain,number,end.chem_comp_id),{chain:mappedChain,number});
    }
    if (!residues.size) return null;
    const values = [...residues.values()];
    const category = ligandCategory(ligand,new Set(values.map(value => value.chain)));
    return {
      id:[code,chain,ligandNumber].join(':'),
      label:`${category.concept} · ${code} · ${chain || '空链'} ${ligandNumber}`,
      ligand:code,
      ligandName:ligand.chem_comp_name || code,
      ligandChain:chain,
      ligandNumber,
      kind:category.kind,
      evidence:'experimental_coordinates',
      note:category.detail + ' 接触由 PDBe 从存档实验坐标判定。成药性需结合独立证据核对。',
      residues:values,
      source:api + path,
      entry:'https://www.ebi.ac.uk/pdbe/entry/pdb/' + id
    };
  }

  async function search(pdbId, signal) {
    const id = String(pdbId ?? '').trim().toLowerCase();
    if (!/^[0-9][a-z0-9]{3}$/.test(id)) {
      return {sites:[],warnings:['当前结构没有可查询的四位实验 PDB 编号。']};
    }
    const ligandPath = 'pdb/entry/ligand_monomers/' + id;
    const ligands = await fetchData(ligandPath,id,signal);
    if (ligands !== null && !Array.isArray(ligands)) throw Error('PDBe 配体列表结构不完整。');
    if (!ligands?.length) return {sites:[],warnings:['PDBe 当前未返回该条目的配体记录。']};
    const [entities,listing] = await Promise.all([
      fetchData('pdb/entry/molecules/' + id,id,signal),
      fetchData('pdb/entry/residue_listing/' + id,id,signal)
    ]);
    if (!entities || !listing) {
      return {sites:[],warnings:['PDBe 当前未返回足以核对作者链号和残基编号的数据。']};
    }
    if (!Array.isArray(entities) || !Array.isArray(listing.molecules)) throw Error('PDBe 映射数据结构不完整。');
    const index = humanResidues(entities,listing);
    if (!index.size) return {sites:[],warnings:['该条目未查到可与人类蛋白链可靠映射的已解析残基。']};
    const eligible = ligands.filter(ligand =>
      typeof ligand.chain_id === 'string' && authorNumber(ligand) !== null &&
      /^[A-Z0-9]{1,8}$/.test(ligand.chem_comp_id || '') && !water.has(ligand.chem_comp_id)
    );
    const unique = new Map(eligible.map(ligand => [
      JSON.stringify([ligand.chain_id,authorNumber(ligand),ligand.chem_comp_id]),ligand
    ]));
    const ordered = [...unique.values()].sort((a,b) => Number(Boolean(b.bm_id)) - Number(Boolean(a.bm_id)));
    const selected = ordered.slice(0,limit);
    const sites = [];
    const warnings = [];
    let failed = 0;
    let firstFailure;
    for (let indexInList = 0; indexInList < selected.length; indexInList += 6) {
      const batch = await Promise.allSettled(
        selected.slice(indexInList,indexInList + 6).map(ligand => ligandSite(id,ligand,index,signal))
      );
      signal?.throwIfAborted();
      for (const result of batch) {
        if (result.status === 'fulfilled' && result.value) sites.push(result.value);
        if (result.status === 'rejected') {
          failed++;
          firstFailure ??= result.reason;
        }
      }
    }
    if (failed) warnings.push('有 ' + failed + ' / ' + selected.length + ' 项接触查询未完成。' +
      window.WorkbenchProteinFeedback.failureText(firstFailure));
    if (ordered.length > limit) warnings.push(`已核对前 ${limit} 个不同配体实例。`);
    if (!sites.length && !failed) warnings.push('暂无能映射到已解析人类蛋白残基的配体接触记录。');
    sites.sort((a,b) => Number(b.kind === 'drug_like') - Number(a.kind === 'drug_like'));
    return {sites,warnings, coverage:failed === 0 ? 'complete' : failed === selected.length ? 'unavailable' : 'partial'};
  }

  window.WorkbenchPocketData = Object.freeze({search});
})();

