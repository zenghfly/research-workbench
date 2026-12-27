
(() => {
  const find = id => document.getElementById('pv-' + id);
  const panel = document.getElementById('protein-viewer');
  const viewport = find('viewport');
  const example = find('example');
  const chain = find('chain');
  const residue = find('residue');
  const measure = find('measure');
  const status = find('status');
  const selection = find('selection');
  const samples = JSON.parse(find('samples').textContent);
  const maxBytes = 12 * 1024 * 1024;
  const startHint = '点击结构或输入残基编号。测距使用两个蛋白残基的 Cα 坐标。';
  const palette = ['#65594b', '#647985', '#82917c', '#987556', '#85778e', '#a07579'];
  const state = {
    viewer: null, model: null, view: null, residues: new Map(),
    marks: [], measuring: false, loading: 0, download: null, resize: 0
  };

  const chainName = atom => String(atom.chain ?? '').trim();
  const insertion = atom => String(atom.icode ?? '').trim().replace(/^[.?]$/, '');
  const number = atom => String(atom.resi) + insertion(atom);
  const key = atom => JSON.stringify([chainName(atom), number(atom), atom.resn]);
  const atomLabel = atom => `${chainName(atom) || '空链'} · ${atom.resn} ${number(atom)}`;
  const displayedChain = () => chain.value ? chain.value.slice(6) : null;
  const isWater = atom => /^(HOH|WAT|DOD)$/i.test(atom.resn);
  const isCalpha = atom => !atom.hetflag && atom.atom?.trim() === 'CA' && atom.elem?.toUpperCase() === 'C';

  function report(message, error = false) {
    status.textContent = message;
    status.dataset.error = String(error);
  }

  function makeIndex(atoms) {
    const index = new Map();
    for (const atom of atoms) {
      if (isWater(atom)) continue;
      const id = key(atom);
      if (!index.has(id)) index.set(id, {atom, members: [], ca: null});
      const entry = index.get(id);
      entry.members.push(atom.index);
      if (isCalpha(atom) && (!entry.ca || (entry.ca.altLoc && atom.altLoc === 'A'))) entry.ca = atom;
    }
    return index;
  }

  function setChainOptions() {
    const names = [...new Set([...state.residues.values()].map(entry => chainName(entry.atom)))].sort();
    chain.replaceChildren(new Option('全部链', ''));
    for (const name of names) chain.append(new Option(name || '空链（未命名）', 'chain:' + name));
    return names;
  }

  function visibleAtoms() {
    return {model: state.model, predicate: atom => !isWater(atom) &&
      (displayedChain() === null || displayedChain() === chainName(atom))};
  }

  function applyStyle() {
    if (!state.model) return;
    const viewer = state.viewer;
    const representation = find('style').value;
    const shown = visibleAtoms();
    const colorscheme = {prop: 'chain', map: Object.fromEntries(
      [...chain.options].slice(1).map((option, index) => [option.value.slice(6), palette[index % palette.length]])
    )};
    viewer.setStyle({model: state.model}, {});
    viewer.setStyle(shown, {[representation]: {colorscheme, ...(representation === 'stick' ? {radius: .18} : {})}});
    if (representation === 'cartoon') {
      viewer.addStyle({model: state.model, predicate: atom => shown.predicate(atom) && atom.hetflag},
        {stick: {radius: .17}, sphere: {scale: .28}});
    }
    viewer.setClickable({model: state.model}, false);
    viewer.setClickable(shown, true, atom => pick(state.residues.get(key(atom))));
    drawMarks();
  }

  function drawMarks() {
    const viewer = state.viewer;
    viewer.removeAllLabels();
    viewer.removeAllShapes();
    state.marks.forEach((entry, index) => {
      const point = entry.ca || entry.atom;
      const color = index ? '#405b70' : '#9a552c';
      viewer.addSphere({center: point, radius: .72, color, opacity: .88});
      viewer.addLabel(atomLabel(entry.atom), {
        position: point, fontSize: 12, backgroundColor: 'white', backgroundOpacity: .94,
        fontColor: color, borderThickness: 1, borderColor: color, inFront: true
      });
    });
    if (state.marks.length === 2) {
      const [first, second] = state.marks;
      viewer.addLine({start: first.ca, end: second.ca, dashed: true, color: '#504538'});
    }
    viewer.render();
  }

  function clearMarks(message = startHint) {
    state.marks = [];
    selection.textContent = message;
    if (state.model) drawMarks();
  }

  function pick(entry, focus = false) {
    if (!entry) return;
    if (state.measuring && !entry.ca) {
      selection.textContent = atomLabel(entry.atom) + ' 没有蛋白 Cα 坐标。请选择其他残基。';
      return;
    }
    if (state.measuring && state.marks.length === 1) {
      const first = state.marks[0];
      if (entry === first) {
        selection.textContent = '请选择另一个含 Cα 坐标的残基。';
        return;
      }
      state.marks.push(entry);
      const a = first.ca;
      const b = entry.ca;
      const distance = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      selection.textContent = `${atomLabel(first.atom)} ↔ ${atomLabel(entry.atom)} · Cα–Cα ${distance.toFixed(2)} Å`;
    } else {
      state.marks = [entry];
      selection.textContent = atomLabel(entry.atom) +
        (state.measuring ? ' 已设为起点。请选第二个残基。' : ' 已标记。');
    }
    if (focus) state.viewer.center({model: state.model, index: entry.members});
    drawMarks();
  }

  function setRecord(record, atoms, names) {
    find('title').textContent = record.title;
    find('meta').textContent = [record.meta, `${names.length} 条含非水分子坐标的链`, `${atoms.length.toLocaleString()} 个已读原子坐标`].filter(Boolean).join(' · ');
    find('note').textContent = record.note;
    for (const [node, href] of [[find('source'), record.source], [find('coordinates'), record.download]]) {
      node.hidden = !href;
      if (href) node.href = href;
      else node.removeAttribute('href');
    }
  }

  function loadStructure(record, data, format) {
    if ((format === 'pdb' && !/^(?:ATOM  |HETATM)/m.test(data)) ||
        (format === 'cif' && !/(?:^|\n)_atom_site\./.test(data))) {
      throw Error('文件缺少可读取的原子坐标。请选择 PDB 或文本 mmCIF 文件。');
    }
    const viewer = state.viewer;
    const next = viewer.addModel(data, format, {keepH: false, doAssembly: false});
    const atoms = next.selectedAtoms({});
    const index = makeIndex(atoms);
    if (!atoms.length || !index.size || !atoms.every(atom => Number.isFinite(atom.x) && Number.isFinite(atom.y) && Number.isFinite(atom.z))) {
      viewer.removeModel(next);
      throw Error('结构中没有有效的非水分子坐标。');
    }
    if (state.model) viewer.removeModel(state.model);
    state.residues = index;
    state.model = next;
    state.marks = [];
    state.measuring = false;
    chain.disabled = residue.disabled = find('locate-button').disabled = measure.disabled = find('clear').disabled = false;
    measure.setAttribute('aria-pressed', 'false');
    residue.value = '';
    selection.textContent = startHint;
    const names = setChainOptions();
    setRecord(record, atoms, names);
    viewer.resize();
    applyStyle();
    viewer.zoomTo(visibleAtoms());
    viewer.render();
    state.view = viewer.getView();
    example.value = record.sample || '';
    viewport.dataset.ready = 'true';
    report(record.status);
    panel.dispatchEvent(new CustomEvent('workbench:structure-ready', {detail: {record, data, format}}));
  }

  function publicRecord(id, format = 'cif') {
    const urlId = id.toUpperCase();
    return {
      title: urlId,
      source: 'https://www.rcsb.org/structure/' + urlId,
      download: 'https://files.rcsb.org/download/' + urlId + '.' + format,
      meta: format === 'pdb' ? 'PDB 坐标' : 'mmCIF 坐标',
      note: '当前显示条目的存档坐标。实验方法、组装体和质量报告见 RCSB 原始条目。',
      status: '已从 RCSB 加载公开坐标。'
    };
  }

  function startLoad() {
    state.download?.abort();
    state.download = null;
    return ++state.loading;
  }

  function sample(id) {
    startLoad();
    const entry = samples[id];
    if (!entry) return;
    loadStructure({...publicRecord(id, entry.format), ...entry.record, sample: id,
      status: '已加载内置结构。离线可查看。'}, entry.data, entry.format);
  }

  async function readResponse(response) {
    if (!response.ok) throw window.WorkbenchProteinFeedback.httpError(response, '坐标服务');
    if (Number(response.headers.get('content-length')) > maxBytes) throw Error('结构文件超过 12 MiB。');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const chunks = [];
    let bytes = 0;
    try {
      while (true) {
        const {value, done} = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxBytes) throw Error('结构文件超过 12 MiB。');
        chunks.push(decoder.decode(value, {stream: true}));
      }
      chunks.push(decoder.decode());
    } finally {
      await reader.cancel().catch(() => {});
    }
    return chunks.join('');
  }

  function initialize() {
    if (state.viewer) return true;
    if (panel.hidden || !panel.getClientRects().length) return false;
    try {
      if (!window.$3Dmol) {
        const script = document.createElement('script');
        const bytes = Uint8Array.from(atob(find('vendor').textContent.trim()), char => char.charCodeAt(0));
        script.textContent = new TextDecoder().decode(bytes);
        document.head.append(script);
      }
      state.viewer = window.$3Dmol.createViewer(viewport, {
        backgroundColor: '#f2efe9', antialias: true, disableFog: true
      });
      if (!state.viewer) throw Error('WebGL unavailable');
      find('loading').hidden = true;
      sample('1UBQ');
    } catch (error) {
      find('loading').hidden = false;
      find('loading').textContent = '三维画布未能启动。请在启用了 WebGL 的 Chrome 或 Edge 打开工作台。';
      report('三维画布未能启动。', true);
      state.viewer = null;
      return false;
    }
    new ResizeObserver(() => {
      if (!viewport.clientWidth || state.resize) return;
      state.resize = requestAnimationFrame(() => {
        state.resize = 0;
        if (viewport.clientWidth) {
          state.viewer.resize();
          state.viewer.render();
        }
      });
    }).observe(viewport);
    return true;
  }

  function resetView() {
    if (!state.model) return;
    state.viewer.setView(state.view);
    state.viewer.zoomTo(visibleAtoms());
    state.viewer.render();
  }

  example.addEventListener('change', () => {
    const id = example.value;
    if (!initialize()) return;
    try { sample(id); }
    catch (error) { report(error.message, true); }
  });
  find('file').addEventListener('change', async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !initialize()) return;
    const format = /\.(?:cif|mmcif)$/i.test(file.name) ? 'cif' : /\.(?:pdb|ent)$/i.test(file.name) ? 'pdb' : '';
    if (!format || file.size > maxBytes) {
      report('请选择 12 MiB 以内的 PDB 或 mmCIF 文件。', true);
      return;
    }
    const request = startLoad();
    try {
      const data = await file.text();
      if (request !== state.loading) return;
      loadStructure({title: file.name, meta: '本地文件 · ' + format.toUpperCase(),
        note: '请用文件的原始来源核对构建体、编号和模型质量。',
        status: '已读取本地坐标。'}, data, format);
    } catch (error) {
      if (request === state.loading) report(error.message, true);
    }
  });
  async function loadRemote(record, format) {
    if (!initialize()) return;
    const request = startLoad();
    const download = new AbortController();
    state.download = download;
    const timeout = setTimeout(() => download.abort(new DOMException('坐标下载超时。', 'TimeoutError')), 25_000);
    report(`正在加载 ${record.title}…`);
    try {
      const data = await readResponse(await window.WBSearchPrivacy.fetch(record.download, {
        signal: download.signal, credentials: 'omit', referrerPolicy: 'no-referrer'
      }));
      if (request === state.loading) loadStructure(record, data, format);
    } catch (error) {
      if (request === state.loading) {
        report(window.WorkbenchProteinFeedback.failureText(download.signal.reason || error) +
          ' 可下载坐标后用「导入结构文件」查看。', true);
      }
    } finally {
      clearTimeout(timeout);
      if (state.download === download) state.download = null;
    }
  }
  find('fetch').addEventListener('submit', event => {
    event.preventDefault();
    const id = find('pdb-id').value.trim().toUpperCase();
    if (!/^[1-9][A-Z0-9]{3}$/.test(id)) {
      report('请输入四位 PDB ID，例如 1TUP。', true);
      return;
    }
    if (samples[id] && initialize()) {
      try { sample(id); }
      catch (error) { report(error.message, true); }
    } else loadRemote(publicRecord(id), 'cif');
  });
  find('locate').addEventListener('submit', event => {
    event.preventDefault();
    const requested = residue.value.trim().toUpperCase();
    if (!requested) {
      selection.textContent = '请输入当前结构的作者残基编号。';
      return;
    }
    const selectedChain = displayedChain();
    const matches = [...state.residues.values()].filter(entry =>
      number(entry.atom).toUpperCase() === requested &&
      (selectedChain === null || chainName(entry.atom) === selectedChain));
    if (matches.length === 1) pick(matches[0], true);
    else selection.textContent = matches.length
      ? '该编号对应多个位置。请选择一条链，或直接点击结构。'
      : '当前显示的链中没有该编号的坐标。';
  });
  chain.addEventListener('change', () => {
    if (!state.model) return;
    if (!state.measuring) clearMarks();
    else selection.textContent = state.marks.length === 1
      ? atomLabel(state.marks[0].atom) + ' 已设为起点。请选第二个残基。'
      : '点击或定位一个含 Cα 坐标的残基。';
    applyStyle();
    state.viewer.zoomTo(visibleAtoms());
    state.viewer.render();
  });
  find('style').addEventListener('change', applyStyle);
  find('reset').addEventListener('click', resetView);
  find('clear').addEventListener('click', () => clearMarks(state.measuring ? '请选一个含 Cα 坐标的残基作为起点。' : startHint));
  measure.addEventListener('click', () => {
    state.measuring = !state.measuring;
    measure.setAttribute('aria-pressed', String(state.measuring));
    clearMarks(state.measuring ? '请选一个含 Cα 坐标的残基作为起点。' : startHint);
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
    if (!panel.hidden || !state.download) return;
    startLoad();
    report('已在离开页面时停止下载。返回后可重新选择结构。');
  }).observe(panel, {attributes:true, attributeFilter:['hidden']});

  const activation = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    initialize();
    activation.disconnect();
  });
  activation.observe(viewport);
  panel.addEventListener('workbench:structure-needed', initialize);
  panel.addEventListener('workbench:protein-open', event => {
    const {record, format} = event.detail;
    viewport.scrollIntoView({block: 'center'});
    loadRemote(record, format);
  });
})();

