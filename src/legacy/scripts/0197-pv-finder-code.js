
(() => {
  const panel = document.getElementById('protein-viewer');
  const find = id => document.getElementById('pv-' + id);
  const lookup = window.WorkbenchProteinLookup;
  const results = find('results');
  const status = find('lookup-status');
  const choice = find('protein-choice');
  const screen = {entry:null, data:null, limit:8};
  let entries = [];
  let request;

  function notify(message, error = false) {
    status.textContent = message;
    status.dataset.error = String(error);
  }

  function begin() {
    request?.abort();
    request = new AbortController();
    const signal = request.signal;
    return {signal};
  }

  const message = window.WorkbenchProteinFeedback.failureText;

  function renderMessage(list, content) {
    const item = document.createElement('li');
    item.textContent = content;
    list.replaceChildren(item);
  }

  function link(href, label) {
    const node = document.createElement('a');
    node.href = href;
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
    node.textContent = label;
    return node;
  }

  function badge(source, kind, text) {
    const node = find('state-' + source);
    node.dataset.sourceState = kind;
    node.textContent = text;
  }

  function drugRequest(accession, scroll = false) {
    panel.dispatchEvent(new CustomEvent('workbench:protein-target-evidence', {detail:{accession,scroll}}));
  }

  function isHuman(entry) {
    return entry.taxon != null ? Number(entry.taxon) === 9606 : entry.organism === 'Homo sapiens';
  }

  const geneLevelAccession = entry => entry.accession.split('-')[0];

  function referenceTitle(entry) {
    if (entry.variant && entry.variantStatus !== 'exact') return 'UniProt 参考序列（未替换为查询变体）';
    return entry.isoform ? 'UniProt 异构体序列' : 'UniProt 参考氨基酸序列';
  }

  function identity(entry) {
    find('identity').textContent = [
      entry.gene, entry.name, entry.organism, entry.matchReason, entry.length ? `${entry.length} aa` : null,
      entry.reviewed === true ? '已审阅' : entry.reviewed === false ? '未审阅' : null
    ].filter(Boolean).join(' · ');
    const source = find('uniprot');
    source.href = 'https://www.uniprot.org/uniprotkb/' + encodeURIComponent(entry.accession) + '/entry';
    find('sequence-title').textContent = referenceTitle(entry);
    find('sequence').open = false;
    find('fasta').textContent = entry.sequence
      ? ['>' + [entry.accession, entry.gene, referenceTitle(entry)].filter(Boolean).join(' · '),
        ...entry.sequence.match(/.{1,60}/g)].join('\n')
      : '当前条目没有返回序列。';
  }

  function renderStructures(list, structures, kind, entry, empty) {
    if (!structures.length) {
      renderMessage(list, empty);
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const structure of structures) {
      const item = document.createElement('li');
      const title = document.createElement('strong');
      const name = [structure.id, structure.title !== structure.id && structure.title].filter(Boolean).join(' · ');
      const resolution = Number(structure.resolution) > 0 ? `${structure.resolution} Å` : structure.resolution || '';
      const coverage = Number.isFinite(structure.coverageFraction)
        ? '参考序列映射 ' + Math.round(structure.coverageFraction * 100) + '%' : '';
      const meta = [kind, structure.method, resolution, coverage, structure.coverage].filter(Boolean).join(' · ');
      title.textContent = name;
      const note = document.createElement('small');
      note.textContent = [meta, structure.note].filter(Boolean).join('。');
      const actions = document.createElement('div');
      actions.className = 'pv-inline';
      const open = document.createElement('button');
      open.type = 'button';
      open.textContent = '查看三维';
      open.disabled = !structure.download;
      open.addEventListener('click', () => {
        panel.dispatchEvent(new CustomEvent('workbench:protein-open', {detail: {
          format: structure.format === 'pdb' ? 'pdb' : 'cif',
          record: {
            title: name, meta, accession: isHuman(entry) ? geneLevelAccession(entry) : '', note: structure.note || '请查看数据库原始条目的结构信息。',
            source: structure.source, download: structure.download,
            autoCheckPocket: kind === '实验结构' && isHuman(entry),
            status: '已加载所选条目的坐标。'
          }
        }}));
      });
      actions.append(open);
      if (structure.source) actions.append(link(structure.source, '原始条目 ↗'));
      item.append(title,note,actions);
      fragment.append(item);
    }
    list.replaceChildren(fragment);
  }

  function methodOf(record) {
    const label = String(record.method || '');
    if (/x.?ray|diffraction|crystal|晶体|射线/i.test(label)) return 'xray';
    if (/electron microscopy|cryo|^em$|电镜/i.test(label)) return 'em';
    if (/nmr/i.test(label)) return 'nmr';
    return 'other';
  }

  function filterStructures() {
    if (!screen.data || !screen.entry) return;
    const {experimental,predicted,sources} = screen.data;
    const method = find('filter-method').value;
    const maxResolution = Number(find('filter-resolution').value);
    const minimumCoverage = Number(find('filter-coverage').value);
    const variant = find('filter-variant').value;
    const query = find('filter-query').value.trim().toLowerCase();
    const matchText = row => !query || [row.id,row.title,row.coverage,row.note]
      .filter(Boolean).join(' ').toLowerCase().includes(query);
    const matchCoverage = row => !minimumCoverage ||
      (Number.isFinite(row.coverageFraction) && row.coverageFraction >= minimumCoverage);
    const observed = experimental.filter(row => {
      if (method === 'predicted' || (method && method !== 'experimental' && methodOf(row) !== method)) return false;
      const resolution = row.resolutionAngstrom ?? parseFloat(row.resolution);
      if (maxResolution && (!Number.isFinite(resolution) || resolution > maxResolution)) return false;
      if (variant === 'single' && row.variantStatus !== 'annotated_single') return false;
      if (variant === 'annotated' && !['annotated_single','annotated_multiple'].includes(row.variantStatus)) return false;
      return matchCoverage(row) && matchText(row);
    });
    const models = predicted.filter(row => (!method || method === 'predicted') && !maxResolution && !variant &&
      matchCoverage(row) && matchText(row));
    const empty = (kind, rows) => sources?.[kind]?.status === 'unavailable'
      ? '来源暂不可用，可重新查询。'
      : rows.length ? '没有条目符合当前筛选条件。' : '该来源本次未返回条目。';
    renderStructures(find('experimental'), observed.slice(0,screen.limit), '实验结构', screen.entry, empty('experimental',experimental));
    renderStructures(find('predicted'), models, '已有预测结构', screen.entry, empty('predicted',predicted));
    const more = find('more-experimental');
    more.hidden = observed.length <= screen.limit;
    if (!more.hidden) more.textContent = `显示更多实验结构（还有 ${observed.length - screen.limit} 条）`;
    const count = (source, visible, rows) => source?.status === 'unavailable'
      ? '来源暂不可用' : visible.length + ' / ' + rows.length;
    find('filter-status').textContent = '筛选后实验结构 ' + count(sources?.experimental,observed,experimental) +
      '，已有预测 ' + count(sources?.predicted,models,predicted) + '。';
  }

  function structureBadge(name, info) {
    if (!info) return;
    if (info.status === 'unavailable') badge(name,'unavailable','来源暂不可用');
    else if (info.status === 'partial') badge(name,'partial',`部分返回 · ${info.returned} / ${info.total} 条`);
    else if (info.status === 'found') badge(name,'found',`已返回 ${info.returned} 条`);
    else badge(name,'not_found','该来源暂无匹配条目');
  }

  async function loadTractability(entry, operation) {
    const body = find('tractability-detail');
    body.textContent = '正在检查 Open Targets 的公开成药线索…';
    if (!isHuman(entry)) {
      badge('ot','not_applicable','适用于人类靶点');
      body.textContent = '当前条目属其他物种。Open Targets 成药线索按人类靶点核对。';
      return;
    }
    try {
      const result = await window.WorkbenchTractability.search({...entry,ensemblIds:entry.ensembl},operation.signal);
      if (operation.signal.aborted) return;
      const records = (result.records || []).filter(record => record.value === true);
      const issue = ['unavailable','ambiguous'].includes(result.status);
      badge('ot', issue ? result.status : records.length ? 'found' : 'not_found',
        result.status === 'unavailable' ? '来源暂不可用'
          : result.status === 'ambiguous' ? '靶点身份待确认'
            : result.status === 'no-target' ? '暂无精确靶点映射'
              : records.length ? `已返回 ${records.length} 项支持线索` : '暂无支持线索');
      const note = document.createElement('p');
      note.textContent = [
        result.target ? [result.target.name,result.target.id].filter(Boolean).join(' · ') : '',
        ...(result.warnings || [])
      ].filter(Boolean).join('。') || '当前查询未返回已记录的成药线索。';
      body.replaceChildren(note);
      if (records.length) {
        const list = document.createElement('ul');
        const modalities = {SM:'小分子',AB:'抗体',PR:'蛋白降解',OC:'其他临床方式'};
        for (const record of records) {
          const item = document.createElement('li');
          item.textContent = [modalities[record.modality] || record.modality,record.label].filter(Boolean).join(' · ');
          list.append(item);
        }
        body.append(list);
      }
      if (result.source) body.append(link(result.source,'Open Targets 原始记录 ↗'));
    } catch (error) {
      if (operation.signal.aborted) return;
      badge('ot','unavailable','来源暂不可用');
      body.textContent = message(error);
    }
  }

  async function loadStructures(entry, operation) {
    if (screen.entry !== entry) {
      for (const filter of ['method','resolution','coverage','query','variant']) find('filter-' + filter).value = '';
    }
    delete results.dataset.awaitingChoice;
    screen.entry = entry;
    screen.data = null;
    screen.limit = 8;
    identity(entry);
    find('target-drug').disabled = !isHuman(entry);
    find('filter-variant').disabled = !entry.variant;
    find('more-experimental').hidden = true;
    find('filter-status').textContent = '';
    const reference = isHuman(entry) ? `药物与成药线索按人类靶点 ${geneLevelAccession(entry)} 核对。` : '当前条目为其他物种，查询序列与结构。';
    find('screen-status').textContent = `当前结构按 ${entry.accession} 查询。${reference}`;
    badge('uniprot','found',`已确认当前条目 · ${entry.accession}`);
    badge('pdb','loading','查询中');
    badge('af','loading','查询中');
    badge('ot','loading','查询中');
    badge('chembl',isHuman(entry) ? 'loading' : 'not_applicable',isHuman(entry) ? '查询中' : '适用于人类靶点');
    drugRequest(isHuman(entry) ? geneLevelAccession(entry) : '');
    loadTractability(entry,operation);
    renderMessage(find('experimental'), '正在查询实验结构…');
    renderMessage(find('predicted'), '正在查询已有预测结构…');
    notify(entries.length > 1 ? '已按当前选中的蛋白条目查询。可切换条目重新核对。' : '已取得蛋白条目，正在查询结构与成药证据…');
    try {
      const data = await lookup.structures(entry, operation.signal);
      if (operation.signal.aborted) return;
      screen.data = data;
      structureBadge('pdb',data.sources?.experimental);
      structureBadge('af',data.sources?.predicted);
      filterStructures();
      notify([
        `已显示 ${entry.accession} 的序列与结构检索结果。`,
        ...data.warnings
      ].join(' '));
    } catch (error) {
      if (operation.signal.aborted) return;
      badge('pdb','unavailable','来源暂不可用');
      badge('af','unavailable','来源暂不可用');
      const failure = message(error);
      renderMessage(find('experimental'), '本次查询未能完成。');
      renderMessage(find('predicted'), '本次查询未能完成。');
      notify('蛋白序列已返回。' + failure, true);
    }
  }

  find('target-search').addEventListener('submit', async event => {
    event.preventDefault();
    const query = find('target').value.trim();
    if (!query) {
      begin(); entries = []; screen.entry = null; screen.data = null;
      results.hidden = true; drugRequest('');
      notify('请输入基因名、蛋白名或 UniProt ID。', true);
      return;
    }
    const operation = begin();
    screen.entry = null;
    screen.data = null;
    drugRequest('');
    entries = [];
    results.hidden = true;
    delete results.dataset.awaitingChoice;
    notify('正在检索 UniProt…');
    try {
      const found = await lookup.search(query, AbortSignal.any([operation.signal, AbortSignal.timeout(25000)]));
      if (operation.signal.aborted) return;
      entries = found;
      if (!entries.length) {
        notify('未找到匹配的蛋白条目。请核对拼写，或用 UniProt ID 查询。', true);
        return;
      }
      choice.replaceChildren(...entries.map((entry, index) => new Option(
        [entry.accession, entry.gene, entry.name, entry.organism, entry.matchReason].filter(Boolean).join(' · '), String(index)
      )));
      results.hidden = false;
      if (entries[0].matchLevel === 1 || (entries.length > 1 && entries[0].matchLevel === entries[1].matchLevel)) {
        const prompt = new Option('请选择靶点条目', '', true, true);
        prompt.disabled = true;
        choice.prepend(prompt);
        choice.value = '';
        results.dataset.awaitingChoice = 'true';
        notify('名称可匹配多个对象或仅命中名称短语。请先选择 UniProt 条目，再查询结构和药物证据。');
        return;
      }
      await loadStructures(entries[0], operation);
    } catch (error) {
      if (!operation.signal.aborted) notify(message(error), true);
    }
  });
  find('literature').addEventListener('click', () => {
    const entry=choice.value === '' ? null : entries[Number(choice.value)];
    if(entry)window.workbenchOpenEvidenceFor({query:entry.gene || entry.name || entry.accession,label:entry.name || entry.gene,pathLabel:'蛋白质结构条目',identity:[entry.accession,entry.organism].filter(Boolean).join(' · ')});
  });
  find('target-drug').addEventListener('click', () => {
    const entry = choice.value === '' ? null : entries[Number(choice.value)];
    if (entry && isHuman(entry)) drugRequest(geneLevelAccession(entry),true);
  });
  choice.addEventListener('change', () => {
    const entry = choice.value === '' ? null : entries[Number(choice.value)];
    if (entry) loadStructures(entry, begin());
  });
  find('retry-screen').addEventListener('click', () => {
    if (screen.entry) loadStructures(screen.entry, begin());
  });
  for (const id of ['filter-method','filter-resolution','filter-variant','filter-query','filter-coverage']) {
    find(id).addEventListener(id === 'filter-query' ? 'input' : 'change', () => {
      screen.limit = 8;
      filterStructures();
    });
  }
  find('more-experimental').addEventListener('click', () => {
    screen.limit += 12;
    filterStructures();
  });
  panel.addEventListener('workbench:drug-evidence-state', event => {
    const {accession,result} = event.detail;
    if (!screen.entry || !isHuman(screen.entry) || geneLevelAccession(screen.entry) !== accession) return;
    if (!result) badge('chembl','loading','查询中');
    else if (result.status === 'unavailable') badge('chembl','unavailable','来源暂不可用');
    else if (result.status === 'ambiguous') badge('chembl','ambiguous','靶点身份待确认');
    else if (result.status === 'no-target') badge('chembl','not_found','暂无精确靶点映射');
    else if (result.entries?.length) badge('chembl','found',`已显示 ${result.entries.length} 个相关药物条目`);
    else badge('chembl','not_found','本次未核得直接作用记录');
  });
})();

