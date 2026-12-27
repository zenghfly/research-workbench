
(() => {
  const panel = document.getElementById('protein-viewer');
  const get = id => document.getElementById('pv-' + id);
  const viewport = get('surface-viewport');
  const placeholder = get('surface-placeholder');
  const surfaceNote = get('surface-note');
  const chainSelector = get('chain');
  const chainPalette = ['#7669b4', '#d2a67a', '#75828e', '#ce898a', '#79a8ac', '#b495be', '#9a7a63', '#d7bc64'];
  const pocketColor = '#83e72d';
  const state = {
    load: null, viewer: null, model: null, atoms: [], site: null, pose: null, pausedView: null,
    visible: false, mesh: 0, pocketRequest: null, drugRequest: null, drugAccession: ''
  };

  const chain = atom => String(atom.chain ?? '').trim();
  const residueNumber = atom => String(atom.resi) + String(atom.icode ?? '').trim().replace(/^[.?]$/, '');
  const key = (name, number) => JSON.stringify([String(name).trim(), String(number).trim().toUpperCase()]);
  const selectedChain = () => chainSelector.value ? chainSelector.value.slice(6) : null;
  const showChain = atom => selectedChain() === null || chain(atom) === selectedChain();
  const polymer = atom => !atom.hetflag || /^(MSE|SEC|SEP|TPO|PTR)$/i.test(atom.resn);

  function visiblePlaceholder(message) {
    placeholder.textContent = message;
    placeholder.hidden = false;
  }

  function sourceLink(url, label) {
    if (!url) return null;
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    const node = document.createElement('a');
    node.href = parsed.href;
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
    node.textContent = label;
    return node;
  }

  function pdbID(record) {
    return String(record.source || '').match(/^https:\/\/www\.rcsb\.org\/structure\/([1-9][0-9A-Z]{3}|PDB_[0-9A-Z]{8})$/i)?.[1] || '';
  }

  function evidenceTarget(record) {
    return record.accession || { '2J1X': 'P04637', '1NKP': 'P01106' }[record.sample] || '';
  }

  function createSurface() {
    if (!state.visible || !state.load || !viewport.clientWidth) return;
    if (!state.viewer) {
      try {
        state.viewer = window.$3Dmol.createViewer(viewport, {
          backgroundColor: '#f2efe9', antialias: true, disableFog: true
        });
        if (!state.viewer) throw Error('WebGL unavailable');
        new ResizeObserver(() => {
          if (!viewport.clientWidth) return;
          state.viewer.resize();
          state.viewer.render();
        }).observe(viewport);
      } catch {
        visiblePlaceholder('当前浏览器未能开启第二个 WebGL 画布。');
        return;
      }
    }
    if (!state.model) {
      try {
        state.model = state.viewer.addModel(state.load.data, state.load.format, {keepH: false, doAssembly: false});
        state.atoms = state.model.selectedAtoms({predicate: polymer});
        get('surface-title').textContent = state.load.record.title;
        get('surface-reset').disabled = false;
      } catch {
        visiblePlaceholder('没有读到可绘制表面的坐标。');
        return;
      }
    }
    const paused = state.pausedView;
    state.pausedView = null;
    drawSurface(!paused);
    if (paused) state.viewer.setView(paused);

  }

  function drawSurface(reframe = false) {
    if (!state.model || !state.visible || !viewport.clientWidth) return;
    const viewer = state.viewer;
    const revision = ++state.mesh;
    const active = new Set((state.site?.residues || []).map(location => key(location.chain, location.number)));
    const chains = [...chainSelector.options].slice(1).map(option => option.value.slice(6));
    const map = Object.fromEntries(chains.map((name, index) => ['chain:' + name, chainPalette[index % chainPalette.length]]));
    map.pocket = pocketColor;
    const matched = new Set();
    for (const atom of state.atoms) {
      const id = key(chain(atom), residueNumber(atom));
      const highlight = active.has(id) && showChain(atom);
      atom.properties ||= {};
      atom.properties.wbSurfaceColor = highlight ? 'pocket' : 'chain:' + chain(atom);
      if (highlight) matched.add(id);
    }
    const count = state.atoms.filter(showChain).length;
    get('pocket-match').textContent = state.site
      ? matched.size
        ? `当前坐标与链筛选中匹配 ${matched.size} 个残基。表面着色显示暴露的部分。`
        : '当前坐标与链筛选中没有匹配的口袋残基。'
      : '';
    viewer.removeAllSurfaces();
    viewer.render();
    viewport.removeAttribute('data-surface-ready');
    if (!count) {
      visiblePlaceholder('当前链筛选下没有可绘制表面的蛋白质或核酸坐标。');
      return;
    }
    if (count > 42000) {
      visiblePlaceholder('该结构原子数较多。请在上方选择一条链，查看其分子表面。');
      return;
    }
    const shown = {model: state.model, predicate: atom => polymer(atom) && showChain(atom)};
    if (reframe || !state.pose) {
      viewer.zoomTo(shown);
      state.pose = viewer.getView();
    }
    visiblePlaceholder('正在计算分子表面…');
    Promise.resolve().then(() => {
      if (revision !== state.mesh) return;
      return viewer.addSurface(window.$3Dmol.SurfaceType.SES, {opacity: 1,
        colorscheme: {prop: 'wbSurfaceColor', map}}, shown, shown);
    }).then(() => {
      if (revision !== state.mesh) return;
      placeholder.hidden = true;
      viewer.render();
      viewport.dataset.surfaceReady = 'true';
      surfaceNote.textContent = '溶剂排除表面按链着色。拖动旋转，滚轮或双指缩放。';
    }).catch(() => {
      if (revision === state.mesh) visiblePlaceholder('未能生成分子表面。可缩小到单条链后重试。');
    });
  }

  function showSites(sites) {
    const container = get('pocket-list');
    container.replaceChildren();
    if (!sites.length) {
      panel.dispatchEvent(new CustomEvent('workbench:pocket-selected', {detail:{site:null}}));
      return;
    }
    const box = document.createElement('label');
    box.className = 'pv-pocket-field';
    box.append('配体位点');
    const select = document.createElement('select');
    select.id = 'pv-pocket-choice';
    select.append(...sites.map((site, index) => new Option(site.label, String(index))));
    box.append(select);
    const record = document.createElement('div');
    record.className = 'pv-pocket-record';
    function choose() {
      const site = sites[Number(select.value)];
      state.site = site;
      const ligand = document.createElement('strong');
      ligand.textContent = site.ligandName || site.ligand || site.label;
      const evidence = document.createElement('p');
      evidence.textContent = site.note || '结构数据库记录的配体接触位点。';
      const links = document.createElement('div');
      links.className = 'pv-inline';
      const entry = sourceLink(site.entry, '数据库结构记录 ↗');
      const contacts = sourceLink(site.source, '配体接触数据 ↗');
      if (entry) links.append(entry);
      if (contacts) links.append(contacts);
      record.replaceChildren(ligand, evidence, links);
      panel.dispatchEvent(new CustomEvent('workbench:pocket-selected', {detail:{site}}));
      drawSurface();
    }
    select.addEventListener('change', choose);
    container.append(box, record);
    choose();
  }

  async function findPockets(record) {
    state.pocketRequest?.abort();
    const hadSite = Boolean(state.site);
    state.site = null;
    showSites([]);
    if (hadSite) drawSurface();
    const status = get('pocket-status');
    const id = pdbID(record);
    if (!id) {
      status.textContent = '该坐标没有可核对的公开 PDB 条目。口袋与成药能力尚待验证。';
      return;
    }
    const request = new AbortController();
    state.pocketRequest = request;
    status.textContent = `正在查询 ${id} 的公开配体位点…`;
    try {
      const {sites, warnings, coverage} = await window.WorkbenchPocketData.search(id, request.signal);
      if (request.signal.aborted) return;
      const message = sites.length ? `找到 ${sites.length} 条可查证的配体位点记录。选择一项查看。`
        : coverage === 'unavailable' ? '配体接触查询未完成，暂无法判断有无匹配位点。'
          : coverage === 'partial' ? '已完成的查询未返回匹配位点。'
            : '本次未返回有坐标映射的配体位点。当前证据下，成药口袋尚待验证。';
      status.textContent = [message, ...(warnings || [])].join(' ');
      showSites(sites);
    } catch (error) {
      if (!request.signal.aborted) status.textContent = 'PDBe 位点查询未完成。' + window.WorkbenchProteinFeedback.failureText(error);
    }
  }

  async function findDrugEvidence(accession) {
    state.drugRequest?.abort();
    state.drugAccession = accession;
    panel.dispatchEvent(new CustomEvent('workbench:drug-evidence-state', {detail:{accession}}));
    const status = get('drug-status');
    const list = get('drug-list');
    list.replaceChildren();
    list.hidden = true;
    if (!accession) {
      status.textContent = '当前结构未关联可确认的 UniProt 条目。可先从靶点检索选择对应蛋白。';
      return;
    }
    const request = new AbortController();
    state.drugRequest = request;
    status.textContent = `正在查询 ${accession} 的成药证据…`;
    try {
      const result = await window.WorkbenchDrugEvidence.search(accession, request.signal);
      if (request.signal.aborted) return;
      panel.dispatchEvent(new CustomEvent('workbench:drug-evidence-state', {detail:{accession,result}}));
      const lead = result.entries.length ? '有已收录的直接作用机制记录。具体口袋需结合相应结构核对。'
        : result.status === 'unavailable' || result.status === 'ambiguous'
          ? '本次未能完成靶点证据核查。'
          : '所查来源暂无直接成药验证，后续可结合新技术和证据复核。';
      status.textContent = [`${result.target?.name || accession}（${accession}）`, lead, ...(result.warnings || [])].join(' ');
      const extra = document.createElement('ul');
      for (const [index, entry] of result.entries.entries()) {
        const item = document.createElement('li');
        const source = sourceLink(entry.source, entry.name);
        item.append(source || entry.name, entry.label ? ' · ' + entry.label : '');
        (index < 3 ? list : extra).append(item);
      }
      if (extra.childElementCount) {
        const item = document.createElement('li');
        const disclosure = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = `另有 ${extra.childElementCount} 条药物记录`;
        disclosure.append(summary, extra);
        item.append(disclosure);
        list.append(item);
      }
      if (result.source) {
        const item = document.createElement('li');
        const source = sourceLink(result.source, '靶点证据来源 ↗');
        if (source) {
          item.append(source);
          list.append(item);
        }
      }
      list.hidden = !list.children.length;
    } catch {
      if (!request.signal.aborted) status.textContent = `暂未取得 ${accession} 的成药证据。请稍后重试。`;
    }
  }

  panel.addEventListener('workbench:structure-ready', event => {
    state.load = event.detail;
    state.pausedView = null;
    state.pocketRequest?.abort();
    state.site = null;
    state.pose = null;
    state.mesh++;
    get('pocket-list').replaceChildren();
    panel.dispatchEvent(new CustomEvent('workbench:pocket-selected', {detail:{site:null}}));
    const nextAccession = evidenceTarget(state.load.record);
    if (!state.drugAccession || (nextAccession && nextAccession !== state.drugAccession)) {
      state.drugRequest?.abort();
      state.drugAccession = '';
      get('drug-list').replaceChildren();
      get('drug-list').hidden = true;
      panel.dispatchEvent(new CustomEvent('workbench:drug-evidence-state', {detail:{accession:nextAccession}}));
      get('drug-status').textContent = '可按匹配到的 UniProt 条目查询。';
    }
    get('pocket-match').textContent = '';
    get('pocket-status').textContent = '可查询当前 PDB 结构中已有记录的配体位点。';
    get('surface-title').textContent = state.load.record.title;
    get('pocket-load').disabled = false;
    get('surface-reset').disabled = true;
    viewport.removeAttribute('data-surface-ready');
    visiblePlaceholder('正在等待分子表面绘制。');
    if (state.viewer) {
      state.viewer.removeAllSurfaces();
      state.viewer.removeAllModels();
      state.viewer.render();
    }
    state.model = null;
    createSurface();
    if (state.load.record.autoCheckPocket) findPockets(state.load.record);
  });
  panel.addEventListener('workbench:protein-target-evidence', event => {
    if (event.detail.scroll !== false) get('surface-workspace').scrollIntoView({block: 'start'});
    findDrugEvidence(event.detail.accession);
  });
  chainSelector.addEventListener('change', () => drawSurface(true));
  get('pocket-load').addEventListener('click', () => {
    if (!state.load) return;
    state.visible = true;
    if (!state.model) createSurface();
    findPockets(state.load.record);
    findDrugEvidence(evidenceTarget(state.load.record));
  });
  get('surface-reset').addEventListener('click', () => {
    if (!state.pose) return;
    state.viewer.setView(state.pose);
    state.viewer.render();
  });
  viewport.addEventListener('keydown', event => {
    if (!state.model) return;
    const rotation = {ArrowLeft: [-12, 'y'], ArrowRight: [12, 'y'],
      ArrowUp: [-12, 'x'], ArrowDown: [12, 'x']}[event.key];
    if (rotation) state.viewer.rotate(...rotation);
    else if (event.key === '+' || event.key === '=') state.viewer.zoom(1.15);
    else if (event.key === '-') state.viewer.zoom(1 / 1.15);
    else return;
    event.preventDefault();
  });
  new MutationObserver(() => {
    if (!panel.hidden) return;
    state.visible = false;
    state.pocketRequest?.abort();
    state.drugRequest?.abort();
    if (!state.viewer || !state.model) return;
    state.mesh++;
    state.pausedView = state.viewer.getView();
    state.viewer.removeAllSurfaces();
    state.viewer.removeAllModels();
    state.model = null;
    state.atoms = [];
    viewport.removeAttribute('data-surface-ready');
    visiblePlaceholder('返回该区域后重新绘制分子表面。');
  }).observe(panel, {attributes:true, attributeFilter:['hidden']});
  new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    state.visible = true;
    if (!state.load) panel.dispatchEvent(new Event('workbench:structure-needed'));
    else if (!state.model) createSurface();
  }).observe(viewport);
})();

