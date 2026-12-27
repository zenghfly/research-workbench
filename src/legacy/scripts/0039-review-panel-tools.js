(() => {
  'use strict';

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function labelledValues(entries) {
    const list = node('dl', '', 'review-fields');
    for (const [key, value] of entries) {
      const group = node('div');
      group.append(node('dt', key), node('dd', value));
      list.append(group);
    }
    return list;
  }

  const sourceIndex = JSON.parse(document.getElementById('review-measurements').textContent);
  function measurement(entry) {
    const fields = sourceIndex[entry.url + ' ' + entry.panel];
    const details = node('details', '', 'review-readout');
    details.append(node('summary', '读图依据 · 对象、分母、时间与对照'));
    if (!fields) {
      details.append(node('p', '该记录的测量信息待核。'));
      return details;
    }
    details.append(labelledValues([
      ['观测对象', entry.cellType || entry.model],
      ['纵轴终点', entry.readoutType || entry.endpoint],
      ['分母或计量基准', fields[2]],
      ['时间', fields[0]],
      ['比较组', fields[1]],
    ]));
    return details;
  }

  function grid(caption, labels, rows) {
    const table = node('table');
    table.append(node('caption', caption));
    const heading = table.createTHead().insertRow();
    for (const label of labels) {
      const th = node('th', label);
      th.scope = 'col';
      heading.append(th);
    }
    const body = table.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      for (const value of row) tr.append(node('td', value));
    }
    return table;
  }

  const binaryModels = new Map([
    ['mfxA:LM1', 'AND'], ['mfxB:mfx-M1', 'AND'], ['mfxB:mfx-M2', 'OR'],
  ]);
  function modelEvidence(record) {
    const details = node('details', '', 'review-model');
    details.append(node('summary', '对照模型预测与观测证据'));
    const pair = node('div', '', 'review-pair');
    const gate = binaryModels.get(record.id);
    if (gate) {
      const combinations = ['均无', '仅 A', '仅 B', 'A+B'];
      const outputs = gate === 'AND' ? ['0','0','0','1'] : ['0','1','1','1'];
      pair.append(
        grid('模型预测 · ' + gate, ['条件','形式输出'], combinations.map((v,i) => [v,outputs[i]])),
        grid('原记录中的实验对照', ['条件','同一终点的逐组实测'], combinations.map(v => [v,'逐组图号与读数待核']))
      );
    } else {
      pair.append(
        labelledValues([['原模型定义', record.content.formula || record.title]]),
        labelledValues([['观测证据', '现有条目保留模型和文献线索。各输入组合、测量时点与对应面板尚待逐项配对。']])
      );
    }
    details.append(pair, node('p', 'A、B 的含义以本条公式为准。“待核”表示当前记录缺少可用于该格的核验结果。'));
    return details;
  }

  window.workbenchEvidenceReview = { measurement, modelEvidence };
})();
