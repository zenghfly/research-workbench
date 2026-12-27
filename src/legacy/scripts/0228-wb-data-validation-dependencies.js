
(() => {
  const panel = document.getElementById('dependency-maintenance');
  if (!panel) return;

  const catalog = [
    {id:'scientisttwo', name:'ScientistTwo', role:'Google 研究框架 · 公开版本跟踪', links:[
      ['预印本版本历史','https://arxiv.org/abs/2609.19644'],
      ['作者项目页','https://scientist-two.github.io/'],
      ['Google 研究发布索引','https://aiinfra.google/cair/']]},
    {id:'alphafold3', name:'AlphaFold 3', role:'外部结果回填', links:[
      ['发布记录','https://github.com/google-deepmind/alphafold3/releases'],
      ['代码许可','https://github.com/google-deepmind/alphafold3/blob/main/LICENSE'],
      ['权重条款','https://github.com/google-deepmind/alphafold3/blob/main/WEIGHTS_TERMS_OF_USE.md'],
      ['输出条款','https://github.com/google-deepmind/alphafold3/blob/main/OUTPUT_TERMS_OF_USE.md']]},
    {id:'alphafold-kinome', name:'AlphaFold Kinome', role:'预计算激酶–位点预测与许可复核', links:[
      ['官方发布','https://deepmind.google/blog/alphafold-kinome-mapping-the-internal-wiring-of-the-cell/'],
      ['数据范围与读数','https://www.embl.org/news/science-technology/alphafold-database-to-integrate-kinase-data/'],
      ['预测数据库','https://alphafold.ebi.ac.uk/']]},
    {id:'cellgemma', name:'CellGemma', role:'外部结果回填', links:[
      ['检查点修订历史','https://huggingface.co/google/cellgemma-e4b/commits/main'],
      ['模型卡','https://gemma.ai/models/cellgemma/model-card/'],
      ['检查点及许可标识','https://huggingface.co/google/cellgemma-e4b']]},
    {id:'mlflow', name:'MLflow', role:'可选本机记录桥接', links:[
      ['发布记录','https://github.com/mlflow/mlflow/releases'],
      ['代码许可','https://github.com/mlflow/mlflow/blob/master/LICENSE.txt']]},
    {id:'scikit-learn', name:'scikit-learn', role:'外部分析与比对参考', links:[
      ['版本变更','https://scikit-learn.org/stable/whats_new.html'],
      ['代码许可','https://github.com/scikit-learn/scikit-learn/blob/main/COPYING']]},
    {id:'papaparse', name:'Papa Parse', role:'完整版内嵌 CSV 工具', installed:'5.7.0', links:[
      ['发布记录','https://github.com/mholt/PapaParse/releases'],
      ['代码许可','https://github.com/mholt/PapaParse/blob/master/LICENSE']]},
    {id:'3dmol', name:'3Dmol.js', role:'完整版内嵌结构显示工具', installed:'2.5.5', links:[
      ['发布记录','https://github.com/3dmol/3Dmol.js/releases'],
      ['代码许可','https://github.com/3dmol/3Dmol.js/blob/master/LICENSE']]}
  ];
  const projects = new Map(catalog.map(project => [project.id, project]));
  const statuses = new Map([['pending','待复核'],['hold','暂缓'],['pass','人工复核通过'],['reverted','已回滚']]);
  const formFields = [
    ['source','官方发布页或变更对比链接',500], ['current','当前版本',120], ['next','候选版本',120],
    ['scope','影响范围',200], ['env','运行环境与数据口径',1200], ['risk','已核对的变更与成本',1200],
    ['evidence','验证报告或运行编号',220], ['reviewer','复核人',120], ['rollback','回滚版本与恢复材料',1200]
  ];
  const schema = 'workbench.dependency-review/v1';
  const recordLimit = 200;
  const recordId = /^dep-[0-9a-f]{32}$/;
  const records = new Map();
  const get = id => panel.querySelector(`#dep-${id}`);
  let previousSelection = 'custom';
  let parentId = '';
  let importRevision = 0;

  function el(tag, value, className) {
    const node = document.createElement(tag);
    if (value) node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function link(label, url) {
    const node = el('a', label);
    node.href = url;
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
    return node;
  }

  function status(message) {
    get('status').textContent = message;
  }

  function updateSelection(useDefaults) {
    const id = get('project').value;
    const project = projects.get(id);
    const previous = projects.get(previousSelection);
    get('custom').disabled = id !== 'custom';
    if (useDefaults) {
      if (!get('source').value || get('source').value === previous?.links[0][1]) get('source').value = project?.links[0][1] ?? '';
      if (!get('scope').value || get('scope').value === previous?.role) get('scope').value = project?.role ?? '';
    }
    previousSelection = id;
  }

  function previewSources() {
    const list = el('ul', '', 'dep-sources-list');
    for (const project of catalog) {
      const option = el('option', project.name);
      option.value = project.id;
      get('project').append(option);
      const line = el('li');
      const installed = project.installed ? ` ${project.installed}` : '';
      line.append(el('strong', project.name), el('span', ` · ${project.role}${installed}`));
      const links = el('div', '', 'dep-links');
      for (const [label,url] of project.links) links.append(link(label,url));
      line.append(links);
      list.append(line);
    }
    get('sources').append(list);
  }

  function text(value, label, max) {
    if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) {
      throw new Error(`${label}的格式或长度无效。`);
    }
    return value.trim();
  }

  function validate(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !recordId.test(raw.id)
        || typeof raw.parent_id !== 'string' || (raw.parent_id !== '' && (!recordId.test(raw.parent_id) || raw.parent_id === raw.id))
        || typeof raw.recorded_at !== 'string' || !Number.isFinite(Date.parse(raw.recorded_at))
        || !statuses.has(raw.outcome) || typeof raw.project !== 'string'
        || !/^[a-z0-9-]{1,50}$/.test(raw.project)) {
      throw new Error('记录编号、项目标识、日期或结论无效。');
    }
    const project = projects.get(raw.project);
    const standard = {
      id: raw.id, parent_id: raw.parent_id, recorded_at: new Date(raw.recorded_at).toISOString(),
      project: raw.project, name: project?.name ?? text(raw.name,'项目名',120), outcome: raw.outcome
    };
    for (const [key,label,max] of formFields) standard[key] = text(raw[key],label,max);

    if (!standard.name || !standard.next || !standard.source) throw new Error('请登记项目名称、候选版本和官方链接。');
    let url;
    try { url = new URL(standard.source); }
    catch { throw new Error('请输入有效的 HTTPS 发布或变更链接。'); }
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('发布或变更链接须使用 HTTPS，且不包含登录凭据。');
    standard.source = text(url.href,'规范化后的发布链接',500);

    if (raw.outcome === 'pass' || raw.outcome === 'reverted') {
      const required = new Set(['current','scope','env','risk','evidence','reviewer','rollback']);
      const missing = formFields.filter(([key]) => required.has(key) && !standard[key]).map(([,label]) => label);
      if (missing.length) throw new Error(`复核或回滚记录还缺少${missing.join('、')}。`);
      const movingAlias = /^(latest|stable|main|master|head|nightly|最新版|未登记)$/i;
      if (standard.current === standard.next || [standard.current,standard.next].some(value => movingAlias.test(value))) {
        throw new Error('请分别填写固定的当前版本和候选版本，可用发布号、提交号或权重修订号。');
      }
    }
    return standard;
  }

  function readForm() {
    const id = get('project').value;
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const key = 'dep-' + Array.from(bytes, value => value.toString(16).padStart(2,'0')).join('');
    const source = {
      id: key, parent_id: parentId, recorded_at: new Date().toISOString(),
      project: id, name: id === 'custom' ? get('custom').value : projects.get(id)?.name,
      outcome: get('outcome').value
    };
    for (const [name] of formFields) source[name] = get(name).value;
    return source;
  }

  function resume(record) {
    const known = projects.has(record.project);
    get('project').value = known ? record.project : 'custom';
    get('custom').value = known ? '' : record.name;
    updateSelection(false);
    formFields.forEach(([key]) => { get(key).value = record[key]; });
    get('outcome').value = 'pending';
    get('reviewer').value = '';
    parentId = record.id;
    get('form-hint').textContent = `正在续记 ${record.name} ${record.next}。提交后保留为一条新记录。`;
    get('next').focus();
  }

  function rows() {
    return [...records.values()].sort((a,b) => a.recorded_at.localeCompare(b.recorded_at) || a.id.localeCompare(b.id));
  }

  function render() {
    const fragments = rows().reverse().map(record => {
      const card = el('details', '', 'dv-disclosure dep-record');
      card.append(el('summary', `${record.name} · ${record.current || '当前版本待登记'} → ${record.next} · ${statuses.get(record.outcome)}`));
      const date = new Date(record.recorded_at).toLocaleString('zh-CN');
      card.append(el('p', `${date} · ${record.id}`, 'dv-muted'));
      if (record.parent_id) card.append(el('p', `续记自 ${record.parent_id}`, 'dv-muted'));
      card.append(link('查看登记的变更来源',record.source));
      const meta = el('dl');
      for (const [key,label] of formFields) {
        if (key === 'source' || !record[key]) continue;
        meta.append(el('dt', label),el('dd', record[key]));
      }
      card.append(meta);
      const extend = el('button','续记此项目');
      extend.type = 'button';
      extend.addEventListener('click',() => resume(record));
      card.append(extend);
      return card;
    });
    get('ledger').replaceChildren(...(fragments.length ? fragments : [el('p','暂无已登记的变更。','dv-muted')]));
    get('export').disabled = !fragments.length;
  }

  function merge(input) {
    if (!Array.isArray(input) || input.length > recordLimit) throw new Error('台账记录数量无效。');
    const merged = new Map(records);
    for (const raw of input) {
      const entry = validate(raw);
      const existing = merged.get(entry.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(entry)) {
        throw new Error(`记录 ${entry.id} 与已保存内容冲突。`);
      }
      merged.set(entry.id,entry);
    }
    if (merged.size > recordLimit) throw new Error('单个台账最多容纳 200 条记录。');
    const added = merged.size - records.size;
    for (const [id,entry] of merged) records.set(id,entry);
    return added;
  }

  get('project').addEventListener('change',() => {
    if (parentId && records.get(parentId)?.name !== projects.get(get('project').value)?.name) clearParent();
    updateSelection(true);
  });
  get('custom').addEventListener('input',clearParent);
  function clearParent() {
    parentId = '';
    get('form-hint').textContent = '';
  }

  get('form').addEventListener('submit', event => {
    event.preventDefault();
    try {
      merge([readForm()]);
      render();
      clearParent();
      get('form').reset();
      updateSelection(false);
      status(`已登记一条变更。台账共 ${records.size} 条，可下载留档。`);
    } catch (error) { status(error.message); }
  });

  get('import').addEventListener('change', async event => {
    const input = event.currentTarget, file = input.files[0], revision = ++importRevision;
    if (!file) return;
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error('请选择 4 MiB 以内的台账 JSON。');
      const contents = await file.text();
      if (revision !== importRevision) return;
      let payload;
      try { payload = JSON.parse(contents); }
      catch { throw new Error('台账 JSON 格式无效。'); }
      if (payload?.schema !== schema) throw new Error('请选择从此页导出的依赖变更台账。');
      const added = merge(payload.records);
      render();
      status(`导入完成，新增 ${added} 条，台账共 ${records.size} 条。`);
    } catch (error) {
      if (revision === importRevision) status(error.message);
    } finally {
      if (revision === importRevision) input.value = '';
    }
  });

  get('export').addEventListener('click', () => {
    const payload = {schema, exported_at:new Date().toISOString(), records:rows()};
    const blob = new Blob([JSON.stringify(payload,null,2)+'\n'], {type:'application/json;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const anchor = el('a');
    anchor.href = url;
    anchor.download = '模型与开源依赖_变更台账.json';
    panel.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url),5000);
  });

  previewSources();
  updateSelection(false);
})();

