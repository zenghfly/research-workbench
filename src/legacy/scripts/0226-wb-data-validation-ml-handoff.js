
(() => {
  const root = document.getElementById('ml-handoff');
  if (!root) return;

  for (const button of root.closest('#data-validation').querySelectorAll('[data-dv-scroll]')) {
    button.addEventListener('click', () => {
      const section = document.getElementById(button.dataset.dvScroll);
      if (!section) return;
      for (let detail=section.parentElement?.closest('details');detail;detail=detail.parentElement?.closest('details')) detail.open=true;
      if (!section.hasAttribute('tabindex')) section.tabIndex = -1;
      section.scrollIntoView({block: 'start'});
      section.focus({preventScroll: true});
    });
  }

  const field = name => root.querySelector(`#ml-${name}`);
  const maximumFileBytes = 25 * 1024 * 1024;
  const maximumTotalBytes = 100 * 1024 * 1024;
  const maximumFiles = 12;
  const schema = 'workbench.handoff/v1';
  const kinds = new Set(['data', 'external_prediction', 'model_review', 'evidence']);
  const invalidName = /[\u0000-\u001f\u007f/\\]/u;

  function save(content, filename, type = 'application/json') {
    const url = URL.createObjectURL(new Blob([content], {type: `${type};charset=utf-8`}));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    root.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function writeJson(value, filename) {
    save(JSON.stringify(value, null, 2), filename);
  }

  function nameOk(name) {
    return typeof name === 'string' && name.length > 0 && name.length <= 255 && !invalidName.test(name);
  }

  function checkFiles(files) {
    if (files.length > maximumFiles) throw new Error('一次最多核对 12 项附件。');
    if (files.reduce((total, file) => total + file.size, 0) > maximumTotalBytes) {
      throw new Error('所选文件合计超过 100 MiB。');
    }
    const names = new Set();
    for (const file of files) {
      if (!nameOk(file.name)) throw new Error('附件名不可识别。');
      if (names.has(file.name)) throw new Error(`找到同名附件 ${file.name}，请登记各自的唯一文件名。`);
      if (file.size > maximumFileBytes) throw new Error(`${file.name} 超过单文件 25 MiB 的核对上限。`);
      names.add(file.name);
    }
  }

  async function hashFile(file) {
    if (!globalThis.crypto?.subtle) throw new Error('此浏览器环境无法计算 SHA-256，请以本地文件方式打开 Chromium 浏览器再试。');
    const hash = await globalThis.crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function shortText(value, maximum, required = true) {
    return typeof value === 'string' && value.length <= maximum && (!required || value.trim().length > 0);
  }

  function assertManifest(manifest) {
    if (manifest?.schema !== schema || !shortText(manifest.task_id, 100) || !shortText(manifest.version, 100)
        || !shortText(manifest.source, 100) || !shortText(manifest.destination, 100)
        || !shortText(manifest.context, 1000, false) || !kinds.has(manifest.kind)
        || !shortText(manifest.created_at, 40) || !Number.isFinite(Date.parse(manifest.created_at))
        || !Array.isArray(manifest.files) || !manifest.files.length || manifest.files.length > maximumFiles) {
      throw new Error('交接清单版本、任务字段或附件清单无效。');
    }
    for (const entry of manifest.files) {
      if (!entry || !Number.isSafeInteger(entry.size) || entry.size < 0 || typeof entry.sha256 !== 'string'
          || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw new Error('附件大小或指纹格式无效。');
    }
    checkFiles(manifest.files);
  }

  function lock(form, value) {
    form.querySelector('button[type="submit"]').disabled = value;
  }

  field('make-manifest').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = field('manifest-status');
    lock(form, true);
    status.textContent = '正在计算附件指纹。';
    try {
      const selected = [...field('files').files];
      checkFiles(selected);
      if (!selected.length) throw new Error('请添加至少一项附件。');
      const manifest = {
        schema, task_id: field('task').value.trim(), version: field('version').value.trim(),
        source: field('from').value.trim(), destination: field('to').value.trim(),
        kind: field('kind').value, context: field('ref').value.trim(), created_at: new Date().toISOString(), files: []
      };
      for (const file of selected) {
        manifest.files.push({name: file.name, size: file.size, sha256: await hashFile(file)});
      }
      assertManifest(manifest);
      writeJson(manifest, '工作台_交接清单.json');
      status.textContent = `已生成 ${manifest.task_id} 的清单，共 ${manifest.files.length} 项附件。`;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      lock(form, false);
    }
  });

  let receipt;
  let revision = 0;

  function resetReceipt() {
    revision++;
    receipt = null;
    field('receipt-status').textContent = '';
    field('receipt-list').replaceChildren();
    field('save-receipt').disabled = true;
  }

  field('manifest-file').addEventListener('change', resetReceipt);
  field('delivered-files').addEventListener('change', resetReceipt);

  const messages = {
    verified: '文件一致', missing: '缺失附件', different_size: '字节数不一致',
    different_hash: 'SHA-256 不一致', extra: '附件未登记'
  };

  field('check-manifest').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    resetReceipt();
    const ticket = revision;
    const status = field('receipt-status');
    lock(form, true);
    status.textContent = '正在核对接收文件。';
    try {
      const manifestFile = field('manifest-file').files[0];
      if (!manifestFile || manifestFile.size > 256 * 1024) throw new Error('请选择 256 KiB 以内的交接清单。');
      const selected = [...field('delivered-files').files];
      checkFiles(selected);
      const raw = await manifestFile.text();
      let manifest;
      try { manifest = JSON.parse(raw); }
      catch { throw new Error('交接清单的 JSON 格式无效。'); }
      assertManifest(manifest);
      const files = new Map(selected.map(file => [file.name, file]));
      const rows = [];
      for (const recorded of manifest.files) {
        const file = files.get(recorded.name);
        files.delete(recorded.name);
        const result = {name: recorded.name, expected_bytes: recorded.size, expected_sha256: recorded.sha256};
        if (!file) result.status = 'missing';
        else {
          result.received_bytes = file.size;
          if (file.size !== recorded.size) result.status = 'different_size';
          else {
            result.received_sha256 = await hashFile(file);
            result.status = result.received_sha256 === recorded.sha256 ? 'verified' : 'different_hash';
          }
        }
        rows.push(result);
      }
      for (const file of files.values()) rows.push({name: file.name, received_bytes: file.size, status: 'extra'});
      const manifestHash = await hashFile(manifestFile);
      if (ticket !== revision) return;
      const passed = rows.every(row => row.status === 'verified');
      receipt = {
        schema: 'workbench.handoff-receipt/v1', task_id: manifest.task_id, version: manifest.version,
        source: manifest.source, destination: manifest.destination, kind: manifest.kind,
        manifest_sha256: manifestHash, checked_at: new Date().toISOString(),
        status: passed ? 'verified' : 'needs_review', files: rows
      };
      status.textContent = `${manifest.task_id} · ${manifest.version} · ${passed ? '附件全部一致' : '有附件需要复核'}。`;
      field('receipt-list').replaceChildren(...rows.map(row => {
        const item = document.createElement('li');
        item.textContent = `${row.name} · ${messages[row.status]}`;
        return item;
      }));
      field('save-receipt').disabled = false;
    } catch (error) {
      if (ticket === revision) status.textContent = error.message;
    } finally {
      lock(form, false);
    }
  });

  field('save-receipt').addEventListener('click', () => {
    if (receipt) writeJson(receipt, '工作台_交接回执.json');
  });

  field('download-bridge').addEventListener('click', () => {
    const script = document.getElementById('wb-data-validation-mlflow')?.textContent;
    if (script) save(JSON.parse(script), 'mlflow-import.py', 'text/x-python');
  });
})();

