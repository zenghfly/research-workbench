
(() => {
  const endpoints = {
    survival:'存活', death:'死亡', proxy:'替代读数',
    context:'背景或机制', marker:'标志物'
  };

  function element(tag, text, className) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
  }

  function link(text, url, external = false) {
    const anchor = element('a', text);
    anchor.href = url;
    if (external) {
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    }
    return anchor;
  }

  window.ReviewReachabilityView = (a, b, aSet, bSet) => {
    const visual = element('figure', '', 'vr-reach');
    const nShared = Array.from(aSet).filter(id => bSet.has(id)).length;
    const groups = [
      ['A 独有', aSet.size - nShared],
      ['共同下游', nShared],
      ['B 独有', bSet.size - nShared]
    ];
    const count = aSet.size + bSet.size - nShared;
    visual.append(element('figcaption', '图内可达的下游节点 · ' + count + ' 个'));
    const bar = element('div', '', 'vr-reach-bar');
    bar.setAttribute('aria-hidden', 'true');
    const legend = element('ul', '', 'vr-reach-key');
    for (const [i, [title, n]] of groups.entries()) {
      if (n) {
        const segment = element('span');
        segment.dataset.class = String(i);
        segment.style.flexGrow = String(n);
        bar.append(segment);
      }
      const item = element('li');
      const swatch = element('i');
      swatch.dataset.class = String(i);
      item.append(swatch, document.createTextNode(title + ' ' + n));
      legend.append(item);
    }
    if (count) visual.append(bar);
    visual.append(legend);
    return visual;
  };

  function conditionTable(rows) {
    if (!rows.length) return element('p', '当前范围内没有同时关联两个节点的条件条目。');
    const table = element('table', '', 'vr-condition-table');
    const head = table.createTHead().insertRow();
    for (const name of ['原文与条件', 'A 索引', 'B 索引', '原文测量的终点']) {
      const header = element('th', name);
      header.scope = 'col';
      head.append(header);
    }
    const body = table.createTBody();
    for (const row of rows) {
      const {card} = row;
      const tr = body.insertRow();
      const subject = element('th');
      subject.scope = 'row';
      subject.append(link(card.title, row.link));
      subject.append(element('small', [card.model, card.condition].filter(Boolean).join(' · ')));
      if (card.fig) {
        const mark = element('small');
        mark.append(row.url ? link(card.fig, row.url, true) : document.createTextNode(card.fig));
        subject.append(mark);
      }
      tr.append(subject);
      for (const slot of ['a', 'b']) {
        const td = tr.insertCell();
        td.className = 'vr-index';
        const chip = element('span', row[slot] ? '●' : '—');
        chip.setAttribute('aria-hidden','true');
        td.append(chip, element('span', row[slot] ? '已关联' : '无索引', 'vr-accessible'));
      }
      const endpoint = tr.insertCell();
      endpoint.append(element('strong', endpoints[card.endpoint] || '见原文'),
        element('small', card.readout || '待核对'));
      const reference=WorkbenchDataAnalysis.evidenceLink({record_id:row.link,source_kind:'literature_panel',doi:card.doi,
        figure_panel:card.curve==='unverified'?'':card.fig,source_url:row.url});
      endpoint.append(element('small',reference.evidence_tier==='L3'?'L3 · 原文图版索引':'缺证 · DOI 或具体子图待核'));
    }
    const scroll = element('div', '', 'vr-table-scroll');
    scroll.tabIndex = 0;
    scroll.setAttribute('role','region');
    scroll.setAttribute('aria-label','实验条件对照表，可横向滚动');
    scroll.append(table);
    return scroll;
  }

  window.ReviewConditionMatrix = (a, b, getCoverage) => {
    const records = new Map();
    for (const [slot, node] of [['a',a], ['b',b]]) {
      for (const item of getCoverage(node).linked) {
        // Only exact workbench condition IDs can share a row. Even panels
        // of the same article may use different models or interventions.
        if (!records.has(item.link)) records.set(item.link, {...item, a:false, b:false});
        records.get(item.link)[slot] = true;
      }
    }
    const section = element('section', '', 'vr-matrix');
    section.setAttribute('aria-label','所选节点的实验条件覆盖');
    const top = element('header');
    top.append(element('h4','实验条件与原文终点'));
    const rows = Array.from(records.values());
    section.append(top,element('p','A '+a.id+' · B '+b.id+'。图内编号分别保留；跨图同名项仅作参照。'));
    const grading=element('details');
    grading.append(element('summary','证据分层与定量准入'),element('p','L1 同批四态齐全并登记独立复验；L2 单批实测；L3 文献原文图版；L4 有版本和不确定性说明的预测；L5 人工解释或模拟。表中圆点是资料索引。同一文献的不同子图可能使用不同终点，应核对各自的条件与读数。'));
    section.append(grading);
    if (!rows.length) {
      section.append(element('p','这两个节点尚未关联到具体实验条件条目。可在“原始证据覆盖”中查看节点的其他来源。'));
      return section;
    }
    const common = rows.filter(row => row.a && row.b);
    top.append(element('span',rows.length + ' 条条件记录', 'vr-count'));
    section.append(element('p', '● 表示该节点已关联这条记录，— 表示暂无索引。判断 A、B 是否同批实测，请核对原文图中的测量对象和样本。'));
    const filter = element('label', '', 'vr-filter');
    const checkbox = element('input');
    checkbox.type = 'checkbox';
    filter.append(checkbox, document.createTextNode('仅看 A、B 共同关联的条目（' + common.length + '）'));
    const region = element('div');
    region.append(conditionTable(rows));
    checkbox.addEventListener('change', () => {
      region.replaceChildren(conditionTable(checkbox.checked ? common : rows));
    });
    section.append(filter,region);
    return section;
  };
})();

