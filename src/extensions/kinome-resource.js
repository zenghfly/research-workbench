(() => {
  'use strict';

  const base = 'https://alphafold.ebi.ac.uk';
  const sources = Object.freeze({
    release: 'https://deepmind.google/blog/alphafold-kinome-mapping-the-internal-wiring-of-the-cell/',
    embl: 'https://www.embl.org/news/science-technology/alphafold-database-to-integrate-kinase-data/',
    paper: 'https://storage.googleapis.com/deepmind-media/DeepMind.com/Blog/alphafold-kinome-mapping-the-internal-wiring-of-the-cell/Structure-based%20prediction%20of%20kinase%20signalling%20across%20evolution.pdf',
    license: 'https://creativecommons.org/licenses/by-nc/4.0/',
    docs: base + '/api-docs'
  });
  const tiers = { 'very low': '极低', low: '低', medium: '中', high: '高', 'very high': '极高' };
  const accessionPattern = /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})(?:-[1-9][0-9]*)?$/;
  const siteCache=new Map();
  let current;
  let pendingAccession;

  function normalizeAccession(raw) {
    const accession = String(raw || '').trim().toUpperCase();
    return accessionPattern.test(accession) ? accession : '';
  }

  function parseResidue(raw) {
    const match = /^([ST]?)([1-9][0-9]*)$/i.exec(String(raw || '').trim());
    if (!match || !Number.isSafeInteger(Number(match[2]))) return null;
    return { letter: match[1].toUpperCase(), number: Number(match[2]) };
  }

  function apiUrl(accession, residue) {
    return base + '/api/kinase-annotations/' + encodeURIComponent(accession) + '?residue=' + residue.number;
  }

  function validScore(value, max) {
    return Number.isFinite(value) && value >= 0 && value <= max;
  }

  function readSite(payload, accession, residue) {
    if (!payload || !Array.isArray(payload.results)) throw new Error('AFDB 返回的数据格式与公开规范不符。');
    if (payload.results.length === 0) return null;
    const matches = payload.results.filter(item => item && item.substrate_accession === accession && item.unp_residue_number === residue.number);
    if (matches.length > 1) throw new Error('AFDB 返回多条相同编号与位点的记录，需要核对原始 JSON。');
    const site = matches[0];
    if (!site || !['S', 'T'].includes(site.unp_residue_name) || !validScore(site.site_prediction_confidence, 10)
        || !Object.hasOwn(tiers, site.confidence_classification)) throw new Error('AFDB 返回的位点或置信度字段与查询不符。');
    if (residue.letter && site.unp_residue_name !== residue.letter) {
      throw new Error('AFDB 在该位置记录的残基是 ' + site.unp_residue_name + '，请核对输入的残基字母。');
    }
    const candidates = site.kinases;
    if (!Array.isArray(candidates) || !candidates.every(item => item && normalizeAccession(item.kinase_accession) && validScore(item.score, 1))) {
      throw new Error('AFDB 返回的候选激酶或配对分数字段异常。');
    }
    const distinct = new Map();
    for (const candidate of candidates) {
      const id=normalizeAccession(candidate.kinase_accession);
      if (distinct.has(id) && distinct.get(id).score !== candidate.score) {
        throw new Error('AFDB 同一候选激酶出现不一致的分数，请核对原始 JSON。');
      }
      if (!distinct.has(id)) distinct.set(id,{...candidate,kinase_accession:id});
    }
    return { site, candidates: [...distinct.values()].sort((a,b)=>b.score-a.score || a.kinase_accession.localeCompare(b.kinase_accession)),
      duplicates:candidates.length-distinct.size };
  }

  function link(doc, label, url) {
    const a = doc.createElement('a');
    a.textContent = label;
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }

  function links(container, pairs) {
    container.replaceChildren();
    pairs.forEach(([label, url], index) => {
      if (index) container.append(' · ');
      container.append(link(container.ownerDocument, label, url));
    });
  }

  function renderSite(output, record) {
    const doc = output.ownerDocument;
    const { site, candidates } = record;
    const heading = doc.createElement('h4');
    heading.textContent = site.substrate_accession + ' · ' + site.unp_residue_name + site.unp_residue_number +
      (site.substrate_description ? ' · ' + site.substrate_description : '');
    const confidence = doc.createElement('p');
    confidence.textContent = '位点置信度 ETD@10 为 ' + site.site_prediction_confidence + '（' + tiers[site.confidence_classification] +
      '）。' + (candidates.length ? '显示 ' + candidates.length + ' 个候选中配对分数最高的 ' + Math.min(10, candidates.length) + ' 个。' : '本位点未返回候选激酶。');
    if(record.duplicates) confidence.textContent += ' 已合并 '+record.duplicates+' 条相同编号与分数的重复记录。';
    output.replaceChildren(heading, confidence);
    if (!candidates.length) return;
    const wrap = doc.createElement('div');
    wrap.className = 'mdx-scroll';
    const table = doc.createElement('table');
    table.className = 'mdx-table';
    table.setAttribute('aria-label', '位点候选激酶预测排名');
    const head = table.createTHead().insertRow();
    for (const title of ['顺序', '候选激酶', 'UniProt', '配对分数']) {
      const th = doc.createElement('th');
      th.scope = 'col';
      th.textContent = title;
      head.append(th);
    }
    const body = table.createTBody();
    let rank=0;
    candidates.slice(0, 10).forEach((candidate, index) => {
      const row = body.insertRow();
      if(index===0 || candidates[index-1].score!==candidate.score) rank=index+1;
      row.insertCell().textContent = String(rank);
      row.insertCell().textContent = candidate.kinase_name || candidate.kinase_description || '未命名';
      const id = candidate.kinase_accession;
      row.insertCell().append(link(doc, id, 'https://www.uniprot.org/uniprotkb/' + encodeURIComponent(id) + '/entry'));
      row.insertCell().textContent = String(candidate.score);
    });
    wrap.append(table);
    output.append(wrap);
  }

  function mount(container) {
    if (!container || !container.ownerDocument) return;
    if (current && current.host === container && container.contains(current.section)) return;
    if (current) current.cancel();
    const section = container.ownerDocument.createElement('section');
    section.className = 'mdx-kinome';
    section.innerHTML = `
      <h3>AlphaFold Kinome · 磷酸化位点查询</h3>
      <p>按底物的 UniProt 编号和位点查询候选上游激酶。示例为人 β-肌动蛋白（ACTB，P60709）的丝氨酸 14。</p>
      <form class="mdx-query" novalidate>
        <label>底物 UniProt 编号 <input name="accession" type="text" value="P60709" maxlength="24" autocomplete="off" spellcheck="false"></label>
        <label>残基位置 <input name="residue" type="text" value="14" maxlength="16" placeholder="如 14 或 S14" autocomplete="off" spellcheck="false"></label>
        <button type="submit">查询位点预测</button>
      </form>
      <p class="mdx-status" role="status" aria-live="polite"></p>
      <div class="mdx-links"></div>
      <div class="mdx-results"></div>
      <details class="mdx-notes"><summary>分数、适用范围与来源</summary>
        <p>配对分数（0–1）衡量某个激酶与该位点的匹配程度。位点置信度 ETD@10（0–10）估计前十个候选中真实激酶的数量。数据库按物种将位点分为五档；极低档的排序应谨慎解读。</p>
        <p>2026 年 12 月 10 日发布的预计算注释涵盖人、小鼠、果蝇、线虫、酿酒酵母和裂殖酵母的部分丝氨酸（S）和苏氨酸（T）位点。细胞内能否发生磷酸化还取决于表达、定位和生理状态；排名仅供研究参考。</p>
        <p>截至 2026 年 12 月 11 日，本页从 AFDB 读取已计算的预测，无需运行本地模型。预印本说明，作者计划在论文正式发表时发布完整方法、代码和模型权重。</p>
        <p>预测由 Google DeepMind 提供，EMBL-EBI AlphaFold DB 发布。Kinome 数据使用 CC BY-NC 4.0 许可，要求署名且仅限非商业使用。</p>
        <div class="mdx-references"></div>
      </details>`;
    container.replaceChildren(section);
    links(section.querySelector('.mdx-references'), [
      ['DeepMind 发布说明', sources.release], ['EMBL 数据范围说明', sources.embl], ['Basu 等原始预印本', sources.paper], ['AFDB 接口文档', sources.docs], ['数据许可', sources.license]
    ]);
    const form = section.querySelector('form');
    const accessionInput = form.elements.accession;
    const residueInput = form.elements.residue;
    const status = section.querySelector('.mdx-status');
    const output = section.querySelector('.mdx-results');
    const sourceLinks = section.querySelector('.mdx-links');
    const submit = form.querySelector('button[type="submit"]');
    let request, timer;
    function finish() {
      clearTimeout(timer);
      request = null;
      submit.disabled = false;
      form.removeAttribute('aria-busy');
    }
    function cancel(message) {
      if (!request) return;
      const previous = request;
      finish();
      previous.abort();
      if (message) status.textContent = message;
    }

    function refresh() {
      cancel();
      output.replaceChildren();
      status.textContent = '';
      const accession = normalizeAccession(accessionInput.value);
      const residue = parseResidue(residueInput.value);
      if (!accession) {
        links(sourceLinks, [['进入 AlphaFold DB', base + '/']]);
        return;
      }
      const pairs = [
        ['查看 AFDB 蛋白页面', base + '/entry/' + accession],
        ['查看 UniProt 条目', 'https://www.uniprot.org/uniprotkb/' + accession + '/entry']
      ];
      if (residue) pairs.push(['查看 AFDB 原始 JSON', apiUrl(accession, residue)]);
      links(sourceLinks, pairs);
    }

    function applyAccession(accession) {
      accessionInput.value = accession;
      residueInput.value = '';
      refresh();
      status.textContent = '已填入 ' + accession + '，请输入要查看的残基位置。';
    }

    form.addEventListener('input', refresh);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      refresh();
      const accession = normalizeAccession(accessionInput.value);
      const residue = parseResidue(residueInput.value);
      if (!accession || !residue) {
        status.textContent = !accession ? '请输入有效的 UniProt 编号，如 P60709。' : '请输入正整数位点，可带 S 或 T，如 14 或 S14。';
        (!accession ? accessionInput : residueInput).focus();
        return;
      }
      const key=accession+'/'+residue.number;
      const hit=siteCache.get(key);
      if(hit && Date.now()-hit.at<6*60*60*1000){
        if(residue.letter && hit.record.site.unp_residue_name !== residue.letter) {
          status.textContent='AFDB 缓存记录的残基是 '+hit.record.site.unp_residue_name+'，请核对输入的残基字母。';
          return;
        }
        renderSite(output,hit.record);
        status.textContent="AlphaFold DB · 复用本标签页缓存 · "+new Date(hit.at).toLocaleString("zh-CN");
        return;
      }
      if(!window.WBSearchPrivacy.isPublic){status.textContent="仅本地模式。请先在本页“检索范围”允许公开查询。";return;}
      if (navigator.onLine === false) {status.textContent='当前离线，恢复联网后可重新查询。';return;}
      const controller = new AbortController();
      request = controller;
      form.setAttribute('aria-busy','true');
      submit.disabled = true;
      timer = setTimeout(() => {
        if (request === controller) cancel('查询超时。可重试或打开下方 AFDB 原始 JSON 核对。');
      }, 8000);
      status.textContent = '正在查询 AlphaFold DB…';
      try {
        const response = await window.WBSearchPrivacy.fetch(apiUrl(accession, residue), { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (request !== controller) return;
        if (response.status === 404) {
          status.textContent = 'AFDB 未找到此条目的位点预测，请通过蛋白页面核对编号和位置。';
          return;
        }
        if (!response.ok) throw new Error('AFDB 返回 HTTP ' + response.status + '。');
        const data = await response.json();
        if (request !== controller) return;
        const record = readSite(data, accession, residue);
        if (!record) {
          status.textContent = 'AFDB 未收录此编号和位置的位点预测。';
          return;
        }
        if(!window.WBSearchPrivacy.isPublic) return;
        if(siteCache.size>=32) siteCache.delete(siteCache.keys().next().value);
        siteCache.set(key,{at:Date.now(),record});
        renderSite(output, record);
        status.textContent = '已从 AlphaFold DB 读取预测 · ' + new Date().toLocaleString('zh-CN') + '（本地时间）';
      } catch (error) {
        if (request !== controller) return;
        const reason = !window.WBSearchPrivacy.isPublic ? '已切回仅本地检索，公开查询已停止。' : controller.signal.aborted ? '查询超时。' :
          (error instanceof TypeError ? '无法连接 AFDB。' : error instanceof SyntaxError ? 'AFDB 未返回有效 JSON。' : error.message);
        status.textContent = reason + ' 可打开下方 AFDB 蛋白页面或原始 JSON 核对。';
      } finally {
        if (request === controller) finish();
      }
    });

    current = { host: container, section, applyAccession, cancel };
    refresh();
    if (pendingAccession) {
      applyAccession(pendingAccession);
      pendingAccession = undefined;
    }
  }

  function prefill(raw) {
    const accession = normalizeAccession(raw);
    if (!accession) return false;
    if (current && current.section.isConnected) current.applyAccession(accession);
    else pendingAccession = accession;
    return true;
  }

  function cancel(message = '位点查询已停止，可重新查询。') {
    current?.cancel(message);
  }
  window.addEventListener('wb-search-privacy-change',()=>{
    if (!window.WBSearchPrivacy.isPublic) cancel('已切回仅本地检索，公开查询已停止。');
  });
  window.addEventListener('offline',()=>cancel('当前离线，恢复联网后可重新查询。'));
  window.WBKinomeResource = Object.freeze({ mount, prefill, cancel });
})();
