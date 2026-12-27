
(() => {
  const panel = document.getElementById('evidence-resources');
  const byId = id => document.getElementById('er-' + id);
  const input = byId('input');
  const file = byId('file');
  const exportButton = panel.querySelector('[data-er-action="export"]');
  const status = byId('status');
  const preview = byId('preview');
  const labels = {reported:'原表或源文件',digitized:'读图估计',synthetic:'教学数据'};
  let assets, chart, checked, revision = 0;

  function asset(name) {
    assets ??= JSON.parse(byId('assets').textContent);
    return assets[name];
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function decode(name) {
    return Uint8Array.from(atob(asset(name).data), char => char.charCodeAt(0));
  }

  function reset(message = '') {
    revision++;
    checked = null;
    exportButton.disabled = true;
    status.textContent = message;
    byId('errors').replaceChildren();
    preview.hidden = true;
    chart?.destroy();
    chart = null;
  }

  function errors(list) {
    status.textContent = '校验发现 ' + list.length + ' 项问题。修正后重新核查。';
    const items = list.slice(0, 30).map(message => {
      const item = document.createElement('li');
      item.textContent = message;
      return item;
    });
    if (list.length > 30) {
      const extra = document.createElement('li');
      extra.textContent = '已显示前 30 项。';
      items.push(extra);
    }
    byId('errors').replaceChildren(...items);
  }

  function sourceOK(value) {
    try {
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
    } catch {
      return false;
    }
  }

  function render(rows) {
    const first = rows[0];
    const title = labels[first.provenance];
    const groups = Map.groupBy(rows, row => row.series);
    const colors = ['#287758','#355b8b','#9b5629','#785486','#067787'];
    const datasets = Array.from(groups, ([label, points], index) => ({
      label, data:points, backgroundColor:colors[index % colors.length],
      pointRadius:5, pointStyle:['circle','triangle','rect','rectRot','crossRot'][Math.floor(index / colors.length) % 5]
    }));
    const tr = rows.slice(0, 50).map(row => {
      const el = document.createElement('tr');
      for (const key of ['record_id','series','x','y','source_url','locator']) {
        const td = el.insertCell();
        if (key === 'source_url' && row.source_url) {
          const a = document.createElement('a');
          a.href = row.source_url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = '原文';
          td.append(a);
        } else {
          td.textContent = key === 'source_url' ? title : row[key];
        }
      }
      return el;
    });
    byId('rows').replaceChildren(...tr);
    byId('caption').textContent = title + ' · X（' + first.x_unit + '） · Y（' + first.y_unit + '） · 显示 ' + tr.length + ' / ' + rows.length + ' 行';
    preview.hidden = false;
    Chart.defaults.font.family = getComputedStyle(byId('chart')).fontFamily;
    chart = new Chart(byId('chart'), {
      type:'scatter',
      data:{datasets},
      options:{
        maintainAspectRatio:false, animation:false,
        scales:{x:{title:{display:true,text:'X（' + first.x_unit + '）'}},y:{title:{display:true,text:'Y（' + first.y_unit + '）'}}},
        plugins:{title:{display:true,text:title + ' · 导入点'},tooltip:{callbacks:{afterLabel:ctx => [ctx.raw.record_id,ctx.raw.locator]}}}
      }
    });
  }

  function validate() {
    reset();
    const raw = input.value.trim();
    if (!raw) return errors(['请先粘贴 CSV、选择文件或加载教学数据。']);
    if (raw.length > 500000) return errors(['文本超过 50 万字符，请拆成多个 CSV。']);
    const schema = JSON.parse(new TextDecoder().decode(decode('evidence-schema.json')));
    const headers = schema.fields.map(f => f.name);
    const parsed = Papa.parse(raw,{delimiter:',',header:true,skipEmptyLines:'greedy',transformHeader:name=>name.trim()});
    const bad = parsed.errors.map(e => 'CSV 数据行 ' + (typeof e.row === 'number' ? e.row + 1 : '未知') + ' · ' + e.message);
    const actual = parsed.meta.fields || [];
    const missing = headers.filter(h => !actual.includes(h));
    if (missing.length) bad.push('缺少列 ' + missing.join('、'));
    if (parsed.meta.renamedHeaders || actual.length !== headers.length) bad.push('列名必须唯一，并与模板列一致。');
    if (!parsed.data.length) bad.push('至少填写一条记录。');
    if (parsed.data.length > 2000) bad.push('一次最多核查 2000 条记录。');
    if (bad.length) return errors(bad);

    const ids = new Set();
    const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
    const rows = parsed.data.map((record, index) => {
      const row = Object.fromEntries(headers.map(h => [h, String(record[h] ?? '').trim()]));
      const label = '数据行 ' + (index + 1) + ' · ';
      if (headers.some(h => h !== 'source_url' && !row[h])) bad.push(label + '缺少必填字段。');
      if (ids.has(row.record_id)) bad.push(label + 'record_id 已存在。');
      ids.add(row.record_id);
      if (!Object.hasOwn(labels, row.provenance)) bad.push(label + 'provenance 取值无效。');
      if ((row.provenance !== 'synthetic' || row.source_url) && !sourceOK(row.source_url)) bad.push(label + '请填写有效的 HTTP(S) 来源。');
      for (const key of ['x','y']) {
        if (!number.test(row[key]) || !Number.isFinite(Number(row[key]))) bad.push(label + key + ' 必须是有限数值。');
        row[key] = Number(row[key]);
      }
      return row;
    });
    if (rows.some(r => r.x_unit !== rows[0].x_unit || r.y_unit !== rows[0].y_unit)) bad.push('单位混用，请分开核查。');
    if (rows.some(r => r.provenance !== rows[0].provenance)) bad.push('来源类型混用，请分开核查。');
    if (bad.length) return errors(bad);
    render(rows);
    checked = Papa.unparse({fields:headers, data:rows},{escapeFormulae:true});
    exportButton.disabled = false;
    status.textContent = rows.length + ' 条记录通过字段核查。';
  }

  panel.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    const name = button.dataset.erAsset;
    if (name) {
      try {
        download(await window.WBEmbeddedAsset.readBlob(asset(name)), name);
      } catch (error) {
        status.textContent = error.message || '资料暂时无法获取，请重试。';
      }
      return;
    }
    switch (button.dataset.erAction) {
      case 'sample':
        file.value = '';
        input.value = new TextDecoder().decode(decode('sample.csv'));
        validate();
        break;
      case 'check':
        validate();
        break;
      case 'export':
        if (checked) download(new Blob(['\uFEFF',checked],{type:'text/csv;charset=utf-8'}),'已核查证据点.csv');
    }
  });
  input.addEventListener('input', () => reset('内容已更新，请重新核查。'));
  file.addEventListener('change', async () => {
    const selected = file.files[0];
    if (!selected) return;
    reset();
    const reading = revision;
    if (selected.size > 1500000) return errors(['文件超过 1.5 MB，请拆成多个 UTF-8 CSV。']);
    try {
      const bytes = await selected.arrayBuffer();
      if (reading !== revision) return;
      input.value = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
      validate();
    } catch {
      if (reading === revision) errors(['无法读取文件。请保存为 UTF-8 CSV 后重试。']);
    }
  });

  function locate() {
    const [id, key] = location.hash.slice(1).split('/');
    if (id !== panel.id || !key) return;
    window.WBViewMotion.queue(byId(key));
  }
  addEventListener('hashchange', locate);
  locate();
})();

