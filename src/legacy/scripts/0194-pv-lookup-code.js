
(() => {
  function httpError(response, source) {
    let text = source + ' 返回 HTTP ' + response.status + '。';
    if (response.status === 429 || response.status === 503) {
      const header = response.headers.get('Retry-After') || '';
      const seconds = /^\d+$/.test(header) ? Number(header) :
        /[a-z]/i.test(header) ? Math.ceil((Date.parse(header) - Date.now()) / 1000) : NaN;
      if (Number.isSafeInteger(seconds)) text += '服务端建议 ' + Math.max(0, seconds) + ' 秒后重试。';
      else if (response.status === 429) text += '当前请求受限，请稍后重试。';
    }
    return Error(text);
  }

  function failureText(error) {
    if (error?.name === 'TimeoutError') return '查询超时，可稍后重试。';
    if (error?.name === 'AbortError') return '查询已取消。';
    if (error?.name === 'TypeError') return '连接失败，请检查网络或浏览器联网权限。';
    if (error?.name === 'SyntaxError') return '服务返回的数据无法解析。';
    if (/^(Unexpected |Open Targets GraphQL)/.test(error?.message || '')) return '服务返回的数据结构不完整。';
    return error?.message || '来源暂不可用。';
  }

  window.WorkbenchProteinFeedback = Object.freeze({httpError, failureText});

  const uniprot = 'https://rest.uniprot.org/uniprotkb/';
  const accessionPattern = /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})(?:-[1-9][0-9]*)?$/;
  const pdbPattern = /^(?:[1-9][A-Z0-9]{3}|PDB_[A-Z0-9]{8})$/;
  const ensemblPattern = /^(ENSG[0-9]{11})(?:\.[0-9]+)?$/;
  const maxAnnotations = 240;
  const maxRows = 1000;
  const pdbReferences = new WeakMap();

  async function json(url, signal, allowMissing = false) {
    const response = await window.WBSearchPrivacy.fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(14000)].filter(Boolean)),
      credentials: 'omit', referrerPolicy: 'no-referrer', headers: {Accept: 'application/json'}
    });
    if (allowMissing && response.status === 404) return null;
    if (!response.ok) throw httpError(response, new URL(url).hostname);
    const data = await response.json();
    if (data === null) throw Error('服务返回的数据结构不完整。');
    return data;
  }

  const property = (item, name) => item.properties?.find(field => field.key === name)?.value;
  const residueAt = (sequence, position) => sequence.charAt(position - 1);

  function geneCrossReferences(item, references) {
    if (Number(item.organism?.taxonId) !== 9606) return [];
    const ids = new Set();
    for (const reference of references) {
      if (reference.database !== 'Ensembl') continue;
      for (const value of [reference.id, property(reference, 'GeneId')]) {
        const hit = ensemblPattern.exec(value || '');
        if (hit) ids.add(hit[1]);
      }
    }
    return [...ids].sort();
  }

  function queryParts(value) {
    let target = String(value).normalize('NFKC').trim().replace(/\s+/g, ' ');
    if (!target || target.length > 100) throw Error('请输入靶点名、基因名或 UniProt ID（1–100 字符）。');
    const taxon = target.match(/\s*@([1-9][0-9]{0,8})$/);
    if (taxon) target = target.slice(0, taxon.index).trim();
    const substitution = target.match(/\s+(?:p\.)?([ACDEFGHIKLMNPQRSTVWY])([1-9][0-9]{0,5})([ACDEFGHIKLMNPQRSTVWY])$/i);
    let variant = null;
    if (substitution) {
      const [, from, position, to] = substitution;
      variant = {from: from.toUpperCase(), position: Number(position), to: to.toUpperCase()};
      variant.label = variant.from + variant.position + variant.to;
      target = target.slice(0, substitution.index).trim();
    }
    if (!target) throw Error('请输入蛋白名或 UniProt ID，例如 TP53。');
    return {target, taxon: taxon?.[1] || '9606', explicitTaxon: Boolean(taxon), variant};
  }

  function protein(item, variant) {
    const accession = item.primaryAccession;
    const description = item.proteinDescription || {};
    const sequence = item.sequence?.value || '';
    if (!accessionPattern.test(accession || '') || !sequence) return null;
    const accepted = variant && variant.from !== variant.to && residueAt(sequence, variant.position) === variant.from;
    const references = item.uniProtKBCrossReferences || [];
    const entry = {
      accession,
      gene: item.genes?.[0]?.geneName?.value || '',
      name: description.recommendedName?.fullName?.value || description.submissionNames?.[0]?.fullName?.value || item.uniProtkbId || accession,
      organism: item.organism?.scientificName || '',
      taxon: item.organism?.taxonId ?? null,
      ensembl: geneCrossReferences(item, references),
      reviewed: item.entryType?.startsWith('UniProtKB reviewed') === true,
      sequence,
      length: sequence.length,
      isoform: accession.includes('-') ? accession : null,
      variant: variant?.label || null,
      variantStatus: variant ? (accepted ? 'reference' : 'unconfirmed') : 'no_variant',
      source: 'https://www.uniprot.org/uniprotkb/' + accession + '/entry'
    };
    pdbReferences.set(entry, references);
    return entry;
  }

  async function search(query, signal) {
    const parts = queryParts(query);
    if (/^perk$/i.test(parts.target) && parts.target !== 'PERK') throw Error(parts.target === 'pERK'
      ? 'pERK 是磷酸化状态。请分别查询 MAPK1（ERK2）或 MAPK3（ERK1）的结构，并核对修饰状态。'
      : '请明确输入 EIF2AK3（PERK），或用 MAPK1 / MAPK3 查 ERK。');
    const id = parts.target.toUpperCase();
    if (accessionPattern.test(id)) {
      const item = await json(uniprot + id + '.json', signal, true);
      const entry = item && protein(item, parts.variant);
      if (!item) return [];
      if (!entry) throw Error('UniProt 返回的蛋白条目缺少有效编号或序列。');
      if (entry.accession !== id && (id.includes('-') || !item.secondaryAccessions?.includes(id))) return [];
      entry.matchLevel = 5;
      entry.matchReason = entry.accession === id ? '精确 UniProt 编号' : 'UniProt 历史编号';
      if (parts.explicitTaxon && String(entry.taxon) !== parts.taxon) return [];
      return [entry];
    }
    const escaped = parts.target.replace(/[\\"]/g, '\\$&');
    const normalizedName = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const nameQuery = normalizedName(parts.target);
    if (!nameQuery) return [];
    const findEntries = async (expression, byName = false) => {
      const params = new URLSearchParams({
        query: `(${expression}) AND (organism_id:${parts.taxon})`,
        format: 'json',
        fields: 'accession,id,gene_names,protein_name,organism_name,organism_id,sequence,length,xref_pdb,xref_ensembl',
        size: '10'
      });
      const data = await json(uniprot + 'search?' + params, signal);
      if (!Array.isArray(data?.results)) throw Error('UniProt 未返回有效的靶点列表。');
      const matches = new Map();
      let valid = 0;
      for (const item of data.results) {
        if (!item) continue;
        const entry = protein(item, parts.variant);
        if (!entry) continue;
        valid++;
        if (String(entry.taxon) !== parts.taxon) continue;
        const genes = item.genes || [];
        const exact = genes.some(g => g.geneName?.value?.toUpperCase() === id);
        const synonym = genes.some(g => g.synonyms?.some(s => s.value?.toUpperCase() === id));
        const desc = item.proteinDescription || {};
        const names = [desc.recommendedName,...(desc.alternativeNames || []),...(desc.submissionNames || [])].filter(Boolean)
          .flatMap(n => [n.fullName,...(n.shortNames || [])]).map(n => normalizedName(n?.value)).filter(Boolean);
        const level = exact ? 4 : synonym ? 3 : byName && names.includes(nameQuery) ? 2 :
          byName && names.some(n => (' ' + n + ' ').includes(' ' + nameQuery + ' ')) ? 1 : 0;
        if (!level || (matches.get(entry.accession)?.matchLevel || 0) >= level) continue;
        entry.matchLevel = level;
        entry.matchReason = ['','蛋白名短语','完整蛋白名称','基因别名','主基因符号'][level];
        matches.set(entry.accession, entry);
      }
      if (data.results.length && !valid) throw Error('UniProt 返回的蛋白条目缺少有效编号或序列。');
      return [...matches.values()];
    };
    const geneLike = /^[A-Za-z0-9_.-]+$/.test(parts.target);
    const exact = geneLike ? await findEntries(`gene_exact:"${escaped}"`) : [];
    const matches = exact.length ? exact : await findEntries(`protein_name:"${escaped}"`, true);
    return matches.sort((a, b) => b.matchLevel - a.matchLevel || Number(b.reviewed) - Number(a.reviewed) || a.accession.localeCompare(b.accession)).slice(0, 8);
  }

  function rangesByChain(coverage, length) {
    const group = new Map();
    for (const match of (coverage || '').matchAll(/([^=,]+)=(\d+)\s*-\s*(\d+)/g)) {
      const start = Number(match[2]);
      const end = Math.min(Number(match[3]), length);
      if (start < 1 || end < start) continue;
      for (const chain of match[1].split('/').map(name => name.trim()).filter(Boolean)) {
        if (!group.has(chain)) group.set(chain, []);
        group.get(chain).push([start,end]);
      }
    }
    return group;
  }

  function countCovered(ranges) {
    let previous = 0;
    let covered = 0;
    for (const [start,end] of ranges.sort((a,b) => a[0] - b[0])) {
      covered += Math.max(0, end - Math.max(start - 1,previous));
      previous = Math.max(previous,end);
    }
    return covered;
  }

  function experimentalRecord(reference, entry, position) {
    const id = reference.id?.toUpperCase();
    if (reference.database !== 'PDB' || !pdbPattern.test(id || '')) return null;
    const method = property(reference, 'Method');
    const resolution = property(reference, 'Resolution');
    const coverage = property(reference, 'Chains');
    const value = String(resolution || '').match(/^\s*(\d+(?:\.\d+)?)(?:\s*(?:[ÅAÅ]|angstroms?))?\s*$/i)?.[1];
    const angstrom = value === undefined ? null : Number(value);
    const mapped = [...rangesByChain(coverage, entry.length).values()];
    const coverageFraction = mapped.length && !entry.isoform
      ? Math.max(...mapped.map(countCovered)) / entry.length
      : null;
    const variantCoverage = !position || !mapped.length || entry.isoform ? 'unknown'
      : mapped.some(ranges => ranges.some(([start,end]) => start <= position && position <= end))
        ? 'in_range' : 'out_of_range';
    return {
      id, title: id, format: 'cif',
      source: 'https://www.rcsb.org/structure/' + id,
      download: 'https://files.rcsb.org/download/' + id + '.cif',
      method: method && method !== '-' ? method : '实验结构',
      resolution: angstrom > 0 ? value + ' Å' : resolution && resolution !== '-' ? resolution : null,
      resolutionAngstrom: angstrom > 0 ? angstrom : null,
      coverage: coverage && coverage !== '-' ? '链与参考序列映射 ' + coverage : null,
      coverageFraction,
      variantCoverage,
      note: entry.isoform
        ? 'UniProt 列出的关联 PDB 条目。当前异构体与 PDB 构建体的对应关系需另核对。'
        : 'UniProt 列出的关联 PDB 条目。链与参考序列的映射范围可能含未解析位置。',
      variantStatus: 'no_variant'
    };
  }

  function mappedPosition(entity, accession, referencePosition) {
    const positions = new Set();
    for (const match of entity.rcsb_polymer_entity_align || []) {
      if (match.reference_database_accession !== accession) continue;
      if (match.reference_database_name && !/^UniProt(?:KB)?$/i.test(match.reference_database_name)) continue;
      for (const range of match.aligned_regions || []) {
        if (![range.ref_beg_seq_id,range.entity_beg_seq_id,range.length].every(Number.isInteger)) continue;
        const offset = referencePosition - range.ref_beg_seq_id;
        if (offset >= 0 && offset < range.length) positions.add(range.entity_beg_seq_id + offset);
      }
    }
    return positions.size === 1 ? [...positions][0] : null;
  }

  function classifyVariant(row, entry, parts, metadata) {
    row.variantStatus = 'unconfirmed';
    if (!metadata) {
      row.note = '相关 PDB 条目。未完成突变位点核对。';
      return;
    }
    row.title = metadata.struct?.title || row.id;
    const entities = metadata.polymer_entities || [];
    const candidates = [];
    for (const entity of entities) {
      const position = mappedPosition(entity, entry.accession, parts.position);
      if (!position) continue;
      const sequence = entity.entity_poly?.pdbx_seq_one_letter_code_can?.replace(/\s/g, '') || '';
      const residue = residueAt(sequence, position);
      const mutation = (entity.rcsb_polymer_entity_feature || []).some(feature =>
        feature.type === 'mutation' && feature.feature_positions?.some(range => range.beg_seq_id === position));
      const count = entity.entity_poly?.rcsb_mutation_count;
      const chains = entity.rcsb_polymer_entity_container_identifiers?.auth_asym_ids?.join('/') || '对应链';
      candidates.push({residue, mutation, count, chains});
    }
    const matches = candidates.filter(value => value.residue === parts.to);
    const single = matches.find(value => value.mutation && value.count === 1);
    const multiple = matches.find(value => value.mutation && value.count > 1);
    if (single) {
      row.variantStatus = 'annotated_single';
      row.note = `链 ${single.chains} 含 ${parts.label}。PDB 对应蛋白实体记录一处工程突变，仍需核对构建体范围与实际坐标。`;
    } else if (multiple) {
      row.variantStatus = 'annotated_multiple';
      row.note = `链 ${multiple.chains} 含 ${parts.label}。PDB 对应实体共记录 ${multiple.count} 处工程突变，属于多突变背景。`;
    } else if (matches.length) {
      row.variantStatus = 'target_residue';
      row.note = `链 ${matches[0].chains} 在该序列位置具有目标残基。突变背景未确认。`;
    } else if (candidates.some(value => value.residue)) {
      row.variantStatus = 'different_residue';
      const residues = [...new Set(candidates.map(value => value.residue).filter(Boolean))].join('/');
      row.note = `所核对蛋白实体在该位置的序列为 ${residues}，与查询 ${parts.label} 的替换残基不同。`;
    } else {
      row.note = '该位点缺少可核对的条目序列映射。';
    }
  }

  async function annotations(ids, signal) {
    const query = `{entries(entry_ids:${JSON.stringify(ids)}){rcsb_id struct{title} polymer_entities{
      rcsb_polymer_entity_container_identifiers{auth_asym_ids}
      entity_poly{rcsb_mutation_count pdbx_seq_one_letter_code_can}
      rcsb_polymer_entity_feature{type feature_positions{beg_seq_id}}
      rcsb_polymer_entity_align{reference_database_name reference_database_accession aligned_regions{entity_beg_seq_id ref_beg_seq_id length}}
    }}}`;
    const payload = await json('https://data.rcsb.org/graphql?' + new URLSearchParams({query}), signal);
    if (payload.errors?.length || !Array.isArray(payload.data?.entries)) throw Error('RCSB 突变注释不可用');
    return payload.data.entries.filter(Boolean);
  }

  function rankCandidate(row) {
    return row.variantCoverage === 'in_range' ? 2 : row.variantCoverage === 'out_of_range' ? 0 : 1;
  }

  function qualityOrder(a,b) {
    return rankCandidate(b) - rankCandidate(a) ||
      (b.coverageFraction ?? -1) - (a.coverageFraction ?? -1) ||
      (a.resolutionAngstrom ?? Infinity) - (b.resolutionAngstrom ?? Infinity) ||
      a.id.localeCompare(b.id);
  }

  function catalog(rows, warnings, annotationStatus = 'not_requested') {
    const subset = rows.slice(0,maxRows);
    if (rows.length > maxRows) warnings.push(`本次筛选 ${maxRows} 条结构候选，共发现 ${rows.length} 条关联。更多条目见 UniProt 交叉引用。`);
    const status = !rows.length ? 'not_found'
      : rows.length > maxRows || ['partial','unavailable'].includes(annotationStatus) ? 'partial' : 'found';
    return {rows:subset,warnings,status,total:rows.length,annotationStatus};
  }

  async function experimental(entry, signal) {
    const parts = entry.variant?.match(/^([A-Z])([0-9]+)([A-Z])$/);
    const position = parts && entry.variantStatus === 'reference' ? Number(parts[2]) : null;
    const byId = new Map();
    for (const reference of pdbReferences.get(entry) || []) {
      const record = experimentalRecord(reference,entry,position);
      if (record) byId.set(record.id, record);
    }
    const rows = [...byId.values()];
    const warnings = [];
    if (entry.isoform) {
      warnings.push('PDB 关联来自 UniProt 的交叉引用。异构体与构建体关系以具体条目的序列映射为准。');
    }
    if (!parts || entry.variantStatus !== 'reference') {
      if (parts) {
        for (const row of rows) {
          row.variantStatus = 'unconfirmed';
          row.note = '参考序列中的残基与查询写法不一致。此结构为关联条目。';
        }
        warnings.push('查询位点与所选参考序列不一致，请核对异构体和编号。');
      }
      return catalog(rows.sort(qualityOrder),warnings,parts ? 'reference_mismatch' : 'not_requested');
    }
    const variant = {position, to: parts[3], label: entry.variant};
    rows.sort(qualityOrder);
    const relevant = rows.filter(row => rankCandidate(row) > 0);
    const ids = relevant.slice(0, maxAnnotations).map(row => row.id);
    const batches = [];
    for (let start = 0; start < ids.length; start += 36) {
      batches.push(annotations(ids.slice(start, start + 36), signal));
    }
    const response = await Promise.allSettled(batches);
    signal?.throwIfAborted();
    const metadata = new Map();
    for (const batch of response) {
      if (batch.status === 'fulfilled') {
        for (const value of batch.value) metadata.set(value.rcsb_id, value);
      }
    }
    const missing = ids.length - metadata.size;
    if (missing) warnings.push(`本次有 ${missing} 条 RCSB 突变注释未取得。未核实的关联结构仍单独标记。`);
    if (relevant.length > maxAnnotations) warnings.push(`本次核对前 ${maxAnnotations} 个相关 PDB 条目。`);
    for (const row of rows) {
      if (row.variantCoverage === 'out_of_range') {
        row.variantStatus = 'out_of_range';
        row.note = '当前 UniProt 交叉引用标注的链映射范围未覆盖查询位置。';
      } else classifyVariant(row, entry, variant, metadata.get(row.id));
    }
    const weights = {annotated_single: 4, annotated_multiple: 3, target_residue: 2, unconfirmed: 1, different_residue: 0};
    rows.sort((a,b) => (weights[b.variantStatus] ?? -1) - (weights[a.variantStatus] ?? -1) || qualityOrder(a,b));
    const annotationStatus = ids.length && !metadata.size ? 'unavailable'
      : missing || relevant.length > maxAnnotations ? 'partial' : 'complete';
    return catalog(rows,warnings,annotationStatus);
  }

  async function predicted(entry, signal) {
    const models = await json('https://alphafold.ebi.ac.uk/api/prediction/' + entry.accession.split('-')[0], signal, true);
    if (models === null) return [];
    if (!Array.isArray(models)) throw Error('AlphaFold DB 未返回有效的结构列表。');
    const rows = [];
    for (const model of models) {
      const accession = model.uniprotAccession;
      const id = model.modelEntityId || model.entryId;
      if (accession !== entry.accession || model.isComplex || !/^AF-[A-Z0-9-]+$/.test(id || '')) continue;
      const sequence = model.sequence || model.uniprotSequence;
      const start = model.sequenceStart ?? model.uniprotStart;
      const end = model.sequenceEnd ?? model.uniprotEnd;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end > entry.length || end < start ||
          (sequence !== entry.sequence.slice(start - 1, end) &&
            !(model.sequence == null && sequence === entry.sequence))) continue;
      if (!/^https:\/\/alphafold\.ebi\.ac\.uk\/files\/AF-[A-Z0-9-]+-model_v[1-9][0-9]*\.cif$/.test(model.cifUrl || '')) continue;
      const confidence = model.globalMetricValue;
      const quality = Number.isFinite(confidence) && confidence >= 0 && confidence <= 100
        ? `全模型平均 pLDDT ${confidence.toFixed(1)}。局部置信度见来源页。` : '局部置信度见来源页。';
      rows.push({
        id, title: `${entry.name} · AlphaFold`, format: 'cif',
        source: 'https://alphafold.ebi.ac.uk/entry/' + accession,
        download: model.cifUrl,
        method: 'AlphaFold 预测结构', resolution: null,
        resolutionAngstrom: null,
        coverageFraction: (end - start + 1) / entry.length,
        variantCoverage: 'unknown',
        coverage: `与所选序列匹配的 ${start}–${end} aa`,
        note: (entry.variant ? '所选 UniProt 参考序列的预测结构。查询的突变体仍需独立结构记录。' : '') + quality,
        variantStatus: entry.variant ? 'reference' : 'no_variant'
      });
    }
    return rows;
  }

  async function structures(entry, signal) {
    if (!entry || !accessionPattern.test(entry.accession || '')) throw Error('请先选择有效的 UniProt 条目。');
    const [observed, model] = await Promise.allSettled([experimental(entry, signal), predicted(entry, signal)]);
    signal?.throwIfAborted();
    const warnings = observed.status === 'fulfilled' ? observed.value.warnings : ['实验结构索引暂不可用。' + failureText(observed.reason)];
    if (model.status === 'rejected') warnings.push('AlphaFold DB 查询未完成。' + failureText(model.reason));
    const experimentalRows = observed.status === 'fulfilled' ? observed.value.rows : [];
    const predictedRows = model.status === 'fulfilled' ? model.value : [];
    const sources = {
      experimental: observed.status === 'fulfilled'
        ? {status:observed.value.status,total:observed.value.total,returned:experimentalRows.length,annotationStatus:observed.value.annotationStatus}
        : {status:'unavailable',total:null,returned:0,annotationStatus:'unavailable'},
      predicted: model.status === 'fulfilled'
        ? {status:predictedRows.length ? 'found' : 'not_found',total:predictedRows.length,returned:predictedRows.length}
        : {status:'unavailable',total:null,returned:0}
    };
    return {experimental:experimentalRows,predicted:predictedRows,sources,warnings};
  }

  window.WorkbenchProteinLookup = Object.freeze({search, structures});
})();

