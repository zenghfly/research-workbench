
(() => {
  'use strict';

  const root = document.getElementById('curve-compare');
  const dataset = document.getElementById('dose-response-data');
  if (!root || !dataset) return;

  const slots = [...root.querySelectorAll('[data-curve-lane]')].map(item => ({
    filter: item.querySelector('[data-curve-filter]'),
    select: item.querySelector('[data-curve-select]'),
    view: item.querySelector('[data-curve-view]')
  }));
  const status = root.querySelector('[data-curve-comparison]');
  const atlasLink = document.getElementById('curve-compare-from-atlas');
  let current = null;
  let pendingAtlas = false;
  let contextual = false;

  function node(tag, message, className) {
    const result = document.createElement(tag);
    if (message !== undefined) result.textContent = message;
    if (className) result.className = className;
    return result;
  }

  function axisHints(entry) {
    const context = [entry.title, entry.panel, entry.readoutType].filter(Boolean).join(' ');
    const dose = /[（(](?:浓度|剂量)[）)]|(?:浓度|剂量)(?:比较|曲线|[–—-][^。；]{0,9})?响应|(?:浓度|剂量)(?:曲线|与活力)/u.test(context);
    const time = /[（(]时间[）)]|(?:时间|死亡|清除)(?:响应|曲线|动力学|过程)|汇合度随访|肿瘤(?:反应)?随访/u.test(context);
    return {dose, time};
  }

  function paperLink(raw, text) {
    if (!raw) return null;
    try {
      const url = new URL(raw);
      if (!['https:', 'http:'].includes(url.protocol)) return null;
      const link = node('a', text);
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      return link;
    } catch {
      return null;
    }
  }

  function catalog() {
    return Object.entries(JSON.parse(dataset.textContent)).flatMap(([module, items]) =>
      items.map((entry, index) => ({
        ...entry,
        id: module + ':' + (entry.recordIndex ?? index),
        axes: axisHints(entry)
      }))
    );
  }

  function characteristics(list, mode) {
    const seen = new Set();
    return list.filter(entry => {
      if (!entry.imageAsset) return mode === 'missing';
      if (mode === 'missing' || (mode !== 'available' && !entry.axes[mode])) return false;
      const identity = entry.imageAsset + '\u0000' + entry.panel;
      if (seen.has(identity)) return false;
      seen.add(identity);
      return true;
    });
  }

  function choices(slot, wanted, otherImage) {
    const records = slot.filter.value === "atlas"
      ? (current.atlas ? [current.atlas] : [])
      : characteristics(current.list, slot.filter.value);
    const values = records.map(entry => {
      const option = node('option', entry.title + ' · ' + (entry.panel || '图号待核'));
      option.value = entry.id;
      return option;
    });
    slot.select.replaceChildren(...values);
    slot.select.disabled = !values.length;
    const chosen = records.find(entry => entry.id === wanted) ||
      records.find(entry => !otherImage || entry.imageAsset !== otherImage);
    if (chosen) slot.select.value = chosen.id;
  }

  function displayFigure(entry, parent, links) {
    if (!entry.imageAsset) return;
    let asset;
    try {
      asset = window.WBEmbeddedAsset?.get('review-figure-assets', entry.imageAsset);
    } catch {
      // A damaged embedded asset is shown as unavailable and the paper link remains.
    }
    const missing = node('p', '此处无法显示已登记的原文图版。请用原文入口按图号查看。', 'curve-compare-note');
    if (!asset || !window.WBEmbeddedAsset.imageURL(asset.data)) {
      parent.append(missing);
      return;
    }
    const figure = node('figure', undefined, 'curve-compare-figure');
    const image = node('img');
    const full = node('a', '下载原尺寸图版');
    full.href = asset.data;
    full.download = '文献图版-' + entry.id.replace(':', '-') + '.' + (/^[a-z]+$/i.test(asset.extension) ? asset.extension : 'png');
    image.alt = (entry.panel || '文献图版') + ' · ' + entry.title;
    image.loading = 'lazy';
    image.addEventListener('error', () => {
      figure.replaceWith(missing);
      full.remove();
    }, {once: true});
    image.src = asset.data;
    figure.append(image);
    parent.append(figure);
    links.append(full);
  }

  function display(slot) {
    const entry = current.byId.get(slot.select.value);
    if (slot.rendered === slot.select.value) return entry || null;
    slot.rendered = slot.select.value;
    slot.view.replaceChildren();
    if (!entry) {
      const message = slot.select.options.length ? '请选择一条原文记录。' : '这一类没有可选记录。';
      slot.view.append(node('p', message, 'curve-compare-note'));
      return null;
    }

    const metadata = node('dl', undefined, 'curve-compare-meta');
    const axes = [];
    if (entry.axes.dose) axes.push('浓度或剂量');
    if (entry.axes.time) axes.push('时间过程');
    const figureStatus = entry.figureStatus || '图版状态待核实';
    for (const [name, value] of [
      ['原文定位', entry.panel || '图号待核实'],
      ['图版状态', figureStatus],
      ['横轴线索', axes.length ? axes.join('／') : '目录没有标明横轴类型'],
      ['模型', entry.cellType || '未登记细胞或模型'],
      ['纵轴或终点', entry.readoutType || entry.endpoint || '未登记终点']
    ]) {
      metadata.append(node('dt', name), node('dd', value));
    }
    slot.view.append(metadata);
    const linkBox = node('div', undefined, 'curve-compare-links');
    const link = paperLink(entry.url, '打开原文与图号 ↗');
    if (link) linkBox.append(link);
    displayFigure(entry, slot.view, linkBox);
    const points = entry.contextual
      ? '目前没有与这条原文定位可靠对应的馆藏图，可通过原文入口查阅。'
      : entry.sourceDataAudit
        ? '工作台已收录作者数据文件，面板、组别或归一化仍待对齐。'
        : '工作台未登记可对应此图的已核实逐点值。';
    slot.view.append(node('p', points, 'curve-compare-note'));
    if (linkBox.childElementCount) slot.view.append(linkBox);
    return entry;
  }

  function refresh() {
    const entries = slots.map(display);
    if (!entries.every(Boolean)) {
      status.textContent = contextual
        ? entries[0] ? '右图请手动选择要对照的原文记录。' : '当前研究的原文或图号不明确，请手动选图。'
        : '请各选一条原文记录。';
    } else if (!entries.every(entry => entry.imageAsset)) {
      status.textContent = '缺图一侧保留记录状态与原文入口，供追溯图号。';
    } else if (entries[0].imageAsset === entries[1].imageAsset) {
      status.textContent = '两条记录使用同一张完整图版。可按各自定位阅读对应面板。';
    } else {
      status.textContent = '两图使用原文各自坐标。当前缺少已核实并完成对齐的逐点数据，统一采用并排视图。';
    }
  }

  function prepare() {
    if (current) return true;
    try {
      const list = catalog();
      current = { list, byId: new Map(list.map(entry => [entry.id, entry])) };
    } catch {
      status.textContent = '无法读取内嵌文献目录。';
      return false;
    }
    choices(slots[0]);
    choices(slots[1], null, current.byId.get(slots[0].select.value)?.imageAsset);
    for (const slot of slots) {
      slot.filter.addEventListener('change', () => {
        choices(slot);
        refresh();
      });
      slot.select.addEventListener('change', refresh);
    }
    refresh();
    return true;
  }

  function paperIdentity(raw) {
    try {
      const url = new URL(raw);
      return url.hostname.toLowerCase().replace(/^www\./, '') + url.pathname.toLowerCase()
        .replace(/\/(?:figures\/\d+|fulltext|abstract|pdf)\/?$/, '').replace(/\/$/, '');
    } catch {
      return '';
    }
  }

  function figureNumbers(value) {
    return [...String(value || '').matchAll(/Fig(?:ure)?\.?\s*([sS]?[0-9]+[a-z]?)/gi)]
      .map(match => match[1].toLowerCase());
  }

  function atlasChoice() {
    const links = document.querySelectorAll('#exogenous-dose-evidence [data-ep-links] a');
    const identities = new Set([...links].map(a => paperIdentity(a.href)).filter(Boolean));
    const figures = new Set([...links].flatMap(a => figureNumbers(a.textContent)));
    if (!figures.size) return null;
    const matches = current.list.filter(entry => identities.has(paperIdentity(entry.url))
      && figureNumbers(entry.panel).some(fig => figures.has(fig)));
    const groups = new Map(matches.map(entry => [(entry.imageAsset || entry.id) + '\u0000' + entry.panel, entry]));
    return groups.size === 1 ? groups.values().next().value : null;
  }

  function atlasRecord() {
    const route = document.querySelector('#exogenous-dose-evidence [data-ep-path]')?.value;
    const index = document.querySelector('#exogenous-dose-evidence [data-ep-case]')?.value;
    const source = document.getElementById('ep-source-data');
    if (!route || !/^\d+$/.test(index || '') || !source) return null;
    const card = JSON.parse(source.textContent).find(item => item.route === route)?.cards[Number(index)];
    if (!card?.title || !figureNumbers(card.fig).length || !paperLink(card.url, '原文')) return null;
    return {
      id: 'atlas:' + route + ':' + (card.recordIndex ?? index), contextual: true, title: card.title, panel: card.fig,
      url: card.url, cellType: card.model, readoutType: card.readout,
      figureStatus: '当前研究 · 尚未与馆藏图版对应',
      axes: {dose: ['dose', 'series'].includes(card.curve), time: card.curve === 'time'}
    };
  }

  function placeholder(slot, label) {
    const option = node('option', label);
    option.value = '';
    option.disabled = true;
    slot.select.prepend(option);
    slot.select.value = '';
  }

  function removeAtlas() {
    if (current.atlas) current.byId.delete(current.atlas.id);
    current.atlas = null;
    slots[0].filter.querySelector('option[value="atlas"]')?.remove();
  }

  function showAtlas() {
    removeAtlas();
    contextual = true;
    const matched = atlasChoice();
    const record = matched || atlasRecord();
    if (record?.contextual) {
      current.atlas = record;
      current.byId.set(record.id, record);
      const filter = node('option', '当前研究');
      filter.value = 'atlas';
      slots[0].filter.prepend(filter);
      slots[0].filter.value = 'atlas';
    } else {
      slots[0].filter.value = record && !record.imageAsset ? 'missing' : 'available';
    }
    choices(slots[0], record?.id);
    if (!record) placeholder(slots[0], '请选择左图');
    slots[1].filter.value = 'time';
    choices(slots[1]);
    placeholder(slots[1], '请选择对照图');
    refresh();
  }

  function resetAtlas() {
    removeAtlas();
    contextual = false;
    slots[0].filter.value = 'dose';
    slots[1].filter.value = 'time';
    choices(slots[0]);
    choices(slots[1], null, current.byId.get(slots[0].select.value)?.imageAsset);
    refresh();
  }

  atlasLink?.addEventListener('click', () => { pendingAtlas = true; });

  function activate() {
    const hash = location.hash;
    if (hash !== '#quantitative' && !hash.startsWith('#quantitative/')) return;
    if (!prepare()) return;
    if (pendingAtlas) {
      pendingAtlas = false;
      showAtlas();
    } else if (contextual) {
      resetAtlas();
    }
    if (hash === '#quantitative/curve-compare') {
      window.WBViewMotion.queue(root,hash);
    }
  }
  window.addEventListener('hashchange', activate);
  activate();
})();

