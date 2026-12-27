
(() => {
  const panel = document.getElementById('protein-viewer');
  const get = id => document.getElementById('pv-' + id);
  const lookup = window.WorkbenchDrugData;
  const exactKey = /^[A-Z]{14}-[A-Z]{10}-[A-Z]$/;
  const chemblID = /^CHEMBL[1-9][0-9]*$/;
  const accessionID = /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})(?:-[1-9][0-9]*)?$/;
  const choice = get('medicine-choice');
  const second = get('medicine-second');
  const primaryBox = get('medicine-detail');
  const secondBox = get('medicine-second-detail');
  const status = get('medicine-status');
  const compareStatus = get('medicine-compare-result');
  const records = new Map();
  const direct = new Map();
  const searched = new Map();
  const manualCaveat = '名称检索结果来自 ChEMBL。请核对所选编号及盐型。';
  const state = { search: null, detail: null, compare: null, ccd: null, pocket: null, primary: null };

  function anchor(href, label) {
    if (!href) return null;
    let parsed;
    try { parsed = new URL(href); } catch { return null; }
    if (parsed.protocol !== 'https:') return null;
    const link = document.createElement('a');
    link.href = parsed.href;
    link.rel = 'noopener noreferrer';
    link.target = '_blank';
    link.textContent = label;
    return link;
  }

  function markTrail(id, label, href) {
    get('drug-trail-' + id).replaceChildren(anchor(href, label) || label);
  }

  function report(text, error = false) {
    status.textContent = text;
    status.dataset.error = String(error);
  }

  function restart(name) {
    state[name]?.abort();
    return state[name] = new AbortController();
  }

  function resetCompare() {
    state.compare?.abort();
    compareStatus.textContent = '';
    secondBox.hidden = true;
    secondBox.replaceChildren();
  }

  function options(target, elements, defaultID, excluded) {
    const selected = elements.filter(item => item.id !== excluded);
    target.replaceChildren(new Option('请选择药物记录', ''), ...selected.map(({id, name, tag}) =>
      new Option([name, id, tag].filter(Boolean).join(' · '), id)));
    target.value = selected.some(item => item.id === defaultID) ? defaultID : '';
  }

  function candidateRows() {
    return [...new Map([...searched, ...direct]).values()];
  }

  function rebuild(defaultID = choice.value) {
    const rows = candidateRows();
    const priorID = choice.value;
    const secondID = second.value;
    options(choice, rows, defaultID);
    options(second, rows, secondID, choice.value);
    get('medicine-results').hidden = !rows.length;
    if (priorID && priorID !== choice.value) showPrimary('');
    else if (secondID && secondID !== second.value) resetCompare();
  }

  async function fetchDetail(id, signal) {
    if (!chemblID.test(id)) throw Error('请选择有效的 ChEMBL 记录。');
    if (records.has(id)) return records.get(id);
    const record = await lookup.detail(id, signal);
    if (!record || record.id !== id) throw Error('未取得该编号的药物详情。');
    signal?.throwIfAborted();
    if (!record.partial) records.set(id, record);
    return record;
  }

  function block(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function canonicalChains(record) {
    return (record.chains || []).map(chain => chain.sequence?.replace(/\s/g, '').toUpperCase()).filter(Boolean).sort();
  }

  function moleculeRelation(a, b) {
    const sameRecord = Boolean(a.id && b.id && a.id === b.id);
    const keys = exactKey.test(a.inchiKey || '') && exactKey.test(b.inchiKey || '');
    const parentA = a.parentId || a.id;
    const parentB = b.parentId || b.id;
    if (keys && a.inchiKey === b.inchiKey) {
      return '完整标准 InChIKey 一致。两个来源指向同一标准化分子结构。';
    }
    if (sameRecord) return '两者指向同一条 ChEMBL 记录。缺少完整结构标识时，无法再做独立的结构核对。';
    if (parentA && parentA === parentB) {
      return 'ChEMBL 归入同一母体。具体记录可能对应游离体、盐型或其他形式，请对照分子式及来源。';
    }
    if (keys) {
      return a.inchiKey.slice(0, 14) === b.inchiKey.slice(0, 14)
        ? '原子连接层一致，完整标准 InChIKey 有差异。请核对立体化学、同位素或质子化信息。'
        : '标准 InChIKey 的连接层不同，属于不同的结构记录。';
    }
    const chainA = canonicalChains(a);
    const chainB = canonicalChains(b);
    if (chainA.length && chainB.length) {
      return chainA.length === chainB.length && chainA.every((seq,index) => seq === chainB[index])
        ? '来源公开列出的链序列逐条一致。修饰、糖基化和产品形式还需核对。'
        : '来源公开列出的链序列或链数有差异。';
    }
    return '来源缺少足够的结构标识或可比对的链序列，同一性待核对。';
  }

  function pocketSummary() {
    const existing = primaryBox.querySelector('.pv-medicine-pocket-relation');
    existing?.remove();
    if (!state.pocket || !state.primary || primaryBox.hidden) return;
    const record = state.pocket.data;
    const title = `当前口袋配体 ${state.pocket.id}`;
    const verdict = state.pocket.status || (record ? moleculeRelation(state.primary, record) : '等待配体结构资料。');
    primaryBox.firstElementChild?.append(block('p', title + ' · ' + verdict, 'pv-medicine-pocket-relation'));
  }

  function draw(box, record, label) {
    const text = block('div');
    const title = block('h4', `${label} · ${record.name || record.id}`);
    const grid = block('dl');
    const data = [
      ['数据库编号', record.id],
      ['类型', record.kind],
      ['分子式', record.formula],
      ['分子量', record.weight == null ? null : `${record.weight} Da`],
      ['标准 InChIKey', record.inchiKey],
      ['母体编号', record.parentId && record.parentId !== record.id ? record.parentId : null]
    ];
    for (const [name,value] of data) {
      if (value != null && value !== '') grid.append(block('dt',name),block('dd',String(value)));
    }
    text.append(title, grid);
    if (!record.partial && !record.formula && !record.chains?.length) text.append(block('p','当前条目暂无分子式或已公开链序列。','pv-muted'));
    if (record.chains?.length) {
      const info = block('details', '', 'pv-medicine-chain');
      const lengths = record.chains.map(chain => Number(chain.length) || chain.sequence?.replace(/\s/g,'').length || 0);
      const longest = Math.max(...lengths, 1);
      info.append(block('summary',`公开链组成 · ${record.chains.length} 条记录`));
      for (const [index, chain] of record.chains.entries()) {
        const sequence = chain.sequence?.replace(/\s/g,'');
        const row = block('div','','pv-medicine-chain-row');
        const unit = chain.unit === 'nt' ? 'nt' : 'aa';
        row.append(block('strong',[chain.label || `链 ${index + 1}`,lengths[index] ? `${lengths[index]} ${unit}` : '长度暂无记录'].join(' · ')));
        if (lengths[index]) {
          const bar = block('span','','pv-medicine-chain-bar');
          bar.style.width = (100 * lengths[index] / longest).toFixed(1) + '%';
          bar.setAttribute('aria-hidden','true');
          row.append(bar);
        }
        if (sequence) row.append(block('pre',sequence.match(/.{1,60}/g)?.join('\n') || sequence));
        info.append(row);
      }
      const chainSource = anchor(record.chains.find(chain => chain.source)?.source, '公开链数据 ↗');
      if (chainSource) info.append(chainSource);
      text.append(info);
    }
    const targetRecord = direct.get(record.id);
    if (targetRecord?.label) text.append(block('p', targetRecord.label,'pv-muted'));
    if (record.warnings?.length) text.append(block('p', record.warnings.join(' '), 'pv-muted'));
    const links = block('div','','pv-medicine-sources');
    for (const pair of [[record.source,'ChEMBL 药物条目 ↗'],[record.pubchem,'PubChem 对应结构 ↗']]) {
      const link = anchor(...pair);
      if (link) links.append(link);
    }
    text.append(links);
    box.replaceChildren(text);
    if (record.image && window.WBSearchPrivacy.isPublic) {
      const figure = block('figure');
      const image = document.createElement('img');
      image.alt = `${record.name || record.id} 的二维化学结构`;
      image.referrerPolicy = 'no-referrer';
      image.loading = 'lazy';
      image.addEventListener('error', () => {
        figure.replaceChildren(block('figcaption','二维图暂未加载。可从原始条目查看。'));
      }, {once:true});
      image.src = record.image;
      const imageSource = record.image.startsWith('https://pubchem.ncbi.nlm.nih.gov/') ? 'PubChem' : 'ChEMBL';
      figure.append(image,block('figcaption','二维结构 · ' + imageSource));
      box.append(figure);
    }
    box.hidden = false;
  }

  async function showPrimary(id, searchNote = '') {
    const request = restart('detail');
    options(second, candidateRows(), second.value, id);
    resetCompare();
    primaryBox.replaceChildren();
    primaryBox.hidden = true;
    state.primary = null;
    if (!id) return;
    report(`正在读取 ${id} 的在线资料…`);
    try {
      const record = await fetchDetail(id, request.signal);
      if (request.signal.aborted) return;
      state.primary = record;
      draw(primaryBox, record, '药物 A');
      pocketSummary();
      report([`已取得 ${id} 的药物资料。`,searchNote].filter(Boolean).join(' '));
    } catch (error) {
      if (!request.signal.aborted) report(window.WorkbenchProteinFeedback.failureText(error), true);
    }
  }

  async function search(query, replace = false) {
    if (!query) {
      report('请输入药物名或 ChEMBL 编号。', true);
      return;
    }
    const request = restart('search');
    state.detail?.abort();
    for (const [id,item] of searched) {
      if (id === choice.value || id === second.value) searched.set(id,{...item,tag:'先前选中的对照记录'});
      else searched.delete(id);
    }
    rebuild();
    report('正在查询在线药物记录…');
    try {
      const {entries,warnings} = await lookup.search(query, request.signal);
      if (request.signal.aborted) return;
      const candidates = entries.filter(item => chemblID.test(item.id || ''));
      for (const item of candidates) searched.set(item.id,{...item,tag:item.matchReason || '名称或编号检索'});
      rebuild();
      if (!candidates.length) {
        report(['当前未找到药物记录。可尝试英文通用名或 ChEMBL 编号。',...(warnings || [])].join(' '));
      } else if (candidates.length === 1 && candidates[0].matchLevel !== 1 && (replace || !state.primary)) {
        choice.value = candidates[0].id;
        await showPrimary(choice.value, [candidates[0].matchReason,...(warnings || [])].filter(Boolean).join(' · '));
      } else {
        report([`本次返回 ${candidates.length} 条。请在药物 A/B 中选取要查看的记录。`,...(warnings || []),manualCaveat].join(' '));
      }
    } catch (error) {
      if (!request.signal.aborted) report(window.WorkbenchProteinFeedback.failureText(error), true);
    }
  }
  get('medicine-search').addEventListener('submit', event => {
    event.preventDefault();
    search(get('medicine-query').value.trim());
  });
  get('medicine-from-pocket').addEventListener('click', () => {
    const key = state.pocket?.data?.inchiKey;
    if (!exactKey.test(key || '')) return;
    get('medicine-query').value = key;
    search(key, true);
  });
  choice.addEventListener('change', () => showPrimary(choice.value));
  second.addEventListener('change', resetCompare);
  get('medicine-compare-form').addEventListener('submit', async event => {
    event.preventDefault();
    resetCompare();
    if (!choice.value || !second.value) {
      compareStatus.textContent = '请先选好药物 A 和药物 B。';
      return;
    }
    const a = choice.value;
    const b = second.value;
    const request = restart('compare');
    compareStatus.textContent = '正在核对两条记录…';
    try {
      const [first, next] = await Promise.all([fetchDetail(a,request.signal),fetchDetail(b,request.signal)]);
      if (request.signal.aborted) return;
      compareStatus.textContent = moleculeRelation(first, next);
      draw(secondBox,next,'药物 B');
    } catch (error) {
      if (!request.signal.aborted) compareStatus.textContent = window.WorkbenchProteinFeedback.failureText(error);
    }
  });

  panel.addEventListener('workbench:drug-evidence-state', event => {
    const {accession,result} = event.detail;
    const valid = accessionID.test(accession || '');
    direct.clear();
    markTrail('target', valid ? '① UniProt ' + accession : '① 选择靶点',
      valid ? 'https://www.uniprot.org/uniprotkb/' + accession + '/entry' : null);
    markTrail('mechanism', result?.target ? '② ' + result.target.id + ' · 靶点作用记录' : '② 查询相关药物',
      result?.target ? result.source : null);
    for (const item of result?.entries || []) {
      if (chemblID.test(item.id || '')) direct.set(item.id,{...item,tag:'当前靶点 · ChEMBL'});
    }
    rebuild();
    if (direct.size) {
      report(`已从 ${accession} 的靶点证据加入 ${direct.size} 条药物候选。请选药物 A。`);
    }
  });
  panel.addEventListener('workbench:pocket-selected', async event => {
    const site = event.detail?.site;
    const request = restart('ccd');
    state.pocket = null;
    get('medicine-from-pocket').hidden = true;
    markTrail('structure','③ 核对结构与口袋', null);
    pocketSummary();
    const id = site?.ligand;
    if (!/^[A-Z0-9]{1,8}$/.test(id || '')) return;
    const url = 'https://www.rcsb.org/ligand/' + id;
    state.pocket = {id};
    markTrail('structure','③ 当前口袋配体 ' + id, url);
    pocketSummary();
    try {
      const record = await window.WorkbenchDrugCCD.lookup(id, request.signal);
      if (request.signal.aborted) return;
      state.pocket = record ? {id,data:record} : {id,status:'RCSB 字典未返回该编号。'};
    } catch (error) {
      if (request.signal.aborted) return;
      state.pocket = {id,status:'RCSB 配体字典查询未完成。' + window.WorkbenchProteinFeedback.failureText(error)};
    }
    if (state.pocket.status) markTrail('structure','③ '+id+' · '+state.pocket.status,url);
    get('medicine-from-pocket').hidden = !exactKey.test(state.pocket?.data?.inchiKey || '');
    pocketSummary();
  });
})();

