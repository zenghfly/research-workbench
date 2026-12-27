
(() => {
  'use strict';

  const context = document.getElementById('dv-pair-context');
  const result = document.getElementById('dv-pair-result');
  const svgNS = 'http://www.w3.org/2000/svg';
  const compareSeries = [{label:'简单基线', className:'reference'}, {label:'模型', className:'estimate'}];

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function svg(tag, attrs, text) {
    const node = document.createElementNS(svgNS, tag);
    for (const [key,value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function numeric(value) {
    if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function format(value) {
    return value == null ? '未评估' : Number(value.toPrecision(6)).toString();
  }

  function groups(rows, key) {
    const found = new Map();
    for (const row of rows) {
      const name = row[key];
      if (!found.has(name)) found.set(name, []);
      found.get(name).push(row);
    }
    return found;
  }

  const average = values => values.reduce((sum,value)=>sum + value / values.length, 0);

  function recordedUnit(rows) {
    const values = new Set(rows.map(row=>row.unit));
    return values.size === 1 && rows[0].unit ? rows[0].unit : '原表未声明单位';
  }

  function table(headers, rows) {
    const wrap = element('div', undefined, 'dv-chart-table');
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', '图表数据');
    const data = element('table');
    const head = data.createTHead().insertRow();
    for (const caption of headers) {
      const heading = element('th', caption);
      heading.scope = 'col';
      head.append(heading);
    }
    const body = data.createTBody();
    for (const cells of rows) {
      const line = body.insertRow();
      for (const cell of cells) line.append(element('td', cell));
    }
    wrap.append(data);
    return wrap;
  }

  function figure(title, note, chart) {
    const view = element('figure', undefined, 'dv-chart');
    view.append(element('h4', title), element('p', note, 'dv-chart-note'));
    const inside = element('div', undefined, 'dv-chart-canvas');
    inside.tabIndex = 0;
    inside.setAttribute('role', 'region');
    inside.setAttribute('aria-label', title + '图形，可横向滚动');
    inside.append(chart);
    view.append(inside);
    return view;
  }

  function plot(width, height, label) {
    const chart = svg('svg', {viewBox:`0 0 ${width} ${height}`, role:'img', 'aria-label':label});
    chart.append(svg('title', {}, label));
    return chart;
  }

  function detail(view, headers, rows) {
    const disclosure = element('details', undefined, 'dv-chart-detail');
    disclosure.append(element('summary', `查看图表数据（${rows.length} 行）`), table(headers, rows));
    view.append(disclosure);
  }

  function statePlot(kind, rows, simulated, gate) {
    const states = kind === 'four' ? ['00','10','01','11'] : ['00','10'];
    const batches = groups(rows, 'batch');
    const coordinates = new Map(states.map(state=>[state, []]));
    for (const [batch, items] of batches) {
      for (const [state, records] of groups(items, 'condition')) {
        if (!coordinates.has(state)) continue;
        const samples = groups(records, 'sample_id');
        const means = [...samples.values()].map(readings=>average(readings.map(row=>Number(row.value))));
        coordinates.get(state).push({batch, samples:samples.size, rows:records.length, mean:average(means)});
      }
    }
    const readings = [...coordinates.values()].flat().map(point=>point.mean);
    if (!readings.length || readings.some(value=>!Number.isFinite(value))) return null;
    if(gate?.taint_flags.some(flag=>flag==="MISSING_OR_MIXED_CONTEXT" && gate.missing_or_mixed_fields.some(key=>
        new Set(rows.map(r=>r[key]).filter(Boolean)).size>1))) {
      return element('p','同表包含不同实验口径。请按变体、节点、实验条件和读出拆表后绘图。','dv-chart-note');
    }
    const low = readings.reduce((a,b)=>Math.min(a,b)), high = readings.reduce((a,b)=>Math.max(a,b));
    const extent = Math.max(Math.abs(high), Math.abs(low), 1e-300);
    const bottom = 207, top = 27, left = 75, right = 604;
    const span = high/extent - low/extent;
    const y = value => !span ? (top+bottom)/2 : bottom - (bottom-top) * ((value/extent - low/extent) / span);
    const chart = plot(640, 263, '每个条件的批次均值和批次等权均值');
    const ticks = !span ? [low] : [low, low*.75+high*.25, low*.5+high*.5, low*.25+high*.75, high];
    for (const value of ticks) {
      chart.append(svg('line', {x1:left, x2:right, y1:y(value), y2:y(value), class:'dv-chart-grid'}),
        svg('text', {x:left-11, y:y(value)+4, 'text-anchor':'end', class:'dv-chart-tick'}, format(value)));
    }
    const summary = [], batchRows = [];
    for (const [state, points] of coordinates) {
      if (!points.length) continue;
      const x = left+(states.indexOf(state)+.5)*(right-left)/states.length;
      for (const [index, point] of points.entries()) {
        if (index < 160) {
          const dot = svg('circle', {cx:x+(index%13-6)*4, cy:y(point.mean), r:4, class:'dv-chart-batch'});
          dot.append(svg('title', {}, `${point.batch} · ${point.samples} 个样本 · ${format(point.mean)}`));
          chart.append(dot);
        }
        batchRows.push([state, point.batch, point.samples, point.rows, format(point.mean)]);
      }
      const estimate = average(points.map(point=>point.mean));
      const marker = svg('line', {x1:x-34, x2:x+34, y1:y(estimate), y2:y(estimate), class:'dv-chart-mean'});
      marker.append(svg('title', {}, `批次等权均值 ${format(estimate)}`));
      chart.append(marker, svg('text', {x, y:bottom+28, 'text-anchor':'middle', class:'dv-chart-label'}, state),
        svg('text', {x, y:bottom+47, 'text-anchor':'middle', class:'dv-chart-tick'}, `${points.length} 个批次`));
      summary.push([state, points.length, points.reduce((sum,p)=>sum+p.samples,0),
        points.reduce((sum,p)=>sum+p.rows,0), format(estimate)]);
    }
    const unit = recordedUnit(rows);
    if (kind === 'four') {
      for (const [state,batches,samples,,mean] of summary) {
        const cell = document.querySelector('[data-vr-state="' + state + '"] small');
        cell.textContent = (simulated ? '模拟 ' : gate && !gate.publishable_as_evidence ? '导入 ' : '实测 ') + mean + ' · ' + unit;
        cell.append(element('span', batches + ' 批次 · ' + samples + ' 样本'));
      }
    }
    const truncated = [...coordinates.values()].some(points=>points.length>160);
    const caption=simulated?'模拟数据':gate && !gate.publishable_as_evidence?'待核数据':'';
    if(caption) chart.append(svg('text',{x:310,y:120,transform:'rotate(-17 310 120)','text-anchor':'middle',fill:'#8a6650',opacity:0.55,'font-size':26,'pointer-events':'none'},caption));
    const view = figure((kind === 'four' ? '四态' : '单输入') + (simulated ? '模拟响应' : '导入响应'),
      `读数字段 value · ${unit}。圆点为批次均值，横线为批次等权均值。同一批次和条件内按样本编号聚合技术读数。${truncated?'每种条件最多绘制前 160 个点，均值与下方数据覆盖全部批次。':''}`, chart);
    view.append(table(['条件','批次','样本','读数行','等权均值'], summary));
    detail(view, ['条件','批次','样本','读数行','批次均值'], batchRows);
    if (kind === 'four') attachPairedReadings(view, rows);
    return view;
  }

  function attachPairedReadings(view, rows) {
    const fields = ['survival', 'function_a', 'function_b'];
    const countByState = new Map();
    const readings = [];
    function read(row, key) {
      const value = String(row[key + '_value'] ?? '').trim();
      const unit = String(row[key + '_unit'] ?? '').trim();
      if (!value) return {label:'未登记', complete:false};
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || numeric(value) === null)
        return {label:'非数值 · 待核',complete:false};
      return {label:value + ' ' + (unit || '（缺单位）'),complete:WorkbenchDataAnalysis.knownUnit(unit)};
    }
    for (const row of rows) {
      if (!fields.some(key => String(row[key + '_value'] ?? '').trim())) continue;
      const measures = fields.map(key => read(row,key));
      readings.push([row.condition,row.batch,row.sample_id,row.technical_id || '—',...measures.map(m=>m.label)]);
      if (measures.every(m=>m.complete)) {
        if (!countByState.has(row.condition)) countByState.set(row.condition,new Set());
        countByState.get(row.condition).add(JSON.stringify([row.batch,row.sample_id]));
      }
    }
    for (const cell of document.querySelectorAll('#dv-pair-view [data-vr-state] small')) {
      const count = countByState.get(cell.parentElement.dataset.vrState)?.size || 0;
      cell.append(element('span', '存活及 A/B 复核齐全：' + count + ' 个样本'));
    }
    if (readings.length) detail(view, ['状态','批次','样本','技术重复','存活','A 复核','B 复核'],readings);
  }

  function bars(title, note, series, entries, metric) {
    const visible = entries.filter(row=>row.values.some(value=>value!==null));
    if (!visible.length) return element('p', `${title}：本次报告没有可绘制的数值。`, 'dv-chart-note');
    const maximum = visible.reduce((max,row)=>Math.max(max,...row.values.filter(value=>value!==null)),0);
    const limit = 12;
    const displayed = visible.slice(0,limit);
    const width = 640, spacing = 54, left = 181, right = 550, top = 21;
    const height = top+displayed.length*spacing+32;
    const chart = plot(width, height, title);
    const scale = value => maximum ? (value/maximum)*(right-left) : 0;
    for (let index=0; index<=4; index++) {
      const x = left+(right-left)*index/4;
      if (maximum || index === 0) {
        chart.append(svg('line',{x1:x,x2:x,y1:top-4,y2:height-29,class:'dv-chart-grid'}),
          svg('text',{x,y:height-10,'text-anchor':'middle',class:'dv-chart-tick'},format(maximum*(index/4))));
      }
    }
    for (const [index, entry] of displayed.entries()) {
      const y = top+index*spacing;
      const name = Array.from(entry.label);
      const label = svg('text',{x:left-9,y:y+21,'text-anchor':'end',class:'dv-chart-label'},name.length>16?name.slice(0,15).join('')+'…':entry.label);
      label.append(svg('title',{},entry.label));
      chart.append(label);
      if (entry.count) chart.append(svg('text',{x:left-9,y:y+37,'text-anchor':'end',class:'dv-chart-tick'},entry.count));
      entry.values.forEach((value,seriesIndex)=>{
        if (value === null) return;
        const start = y+4+seriesIndex*19;
        const extent = scale(value);
        const className = `dv-chart-bar ${series[seriesIndex].className}`;
        const bar = value === 0 ? svg('circle',{cx:left,cy:start+5.5,r:2,class:className})
          : svg('rect',{x:left,y:start,width:extent,height:11,rx:3,class:className});
        bar.append(svg('title',{},`${series[seriesIndex].label} ${format(value)}`));
        chart.append(bar,svg('text',{x:left+extent+5,y:start+10,class:'dv-chart-tick'},format(value)));
      });
    }
    const omitted = visible.length - displayed.length;
    const view = figure(title, `${metric}。${note}${omitted?` 图显示前 ${limit} 项，其余可展开下表。`:''}`, chart);
    const legend = element('p', undefined, 'dv-chart-legend');
    for (const entry of series) legend.append(element('span',entry.label,entry.className));
    view.append(legend);
    detail(view,['范围','记录',...series.map(item=>item.label)], entries.map(entry=>[entry.label, entry.count || '—', ...entry.values.map(format)]));
    return view;
  }

  function reportTable(report, title) {
    return report.output.sections.find(section=>section.title === title)?.table?.rows || [];
  }

  function ranking(report, rows) {
    const overall = reportTable(report,'同预算排序').map(([label,coverage,passed])=>{
      const known = numeric(String(coverage).split('/')[0]);
      return {label, count:`已测 ${coverage}`, values:[numeric(passed), known===null?null:known-Number(passed)]};
    });
    const batch = reportTable(report,'按验证批次独立分配等额名额').map(([label,,baseline,model])=>{
      const parse = value => String(value).includes('/') ? String(value).split('/').map(numeric) : [null,null];
      const [basePass,baseMeasured] = parse(baseline), [modelPass,modelMeasured] = parse(model);
      const n = baseMeasured===null||modelMeasured===null ? '名额不足' : `已测 ${baseMeasured}/${modelMeasured}`;
      return {label,count:n,values:[basePass,modelPass]};
    });
    const registered = rows.filter(row=>row.validation_batch).length;
    return [bars('同预算已测结果','未测、失败或超时的结果没有计入已测达标或已测未达标。',
      [{label:'已测达标',className:'estimate'},{label:'已测未达标',className:'reference'}],overall,'单位：候选数'),
      bars('各验证批次达标数',`${registered} 行登记了验证批次。图列出的已测数顺序为简单基线、模型。缺测界见分析报告。`,compareSeries,batch,'单位：候选数')];
  }

  function generalization(report, rows) {
    const partitions = reportTable(report,'训练、验证与留出表现').map(([label,samples,groups,baseline,model])=>({
      label,count:`${samples} 行 · ${groups} 组`,values:[numeric(baseline),numeric(model)],
    }));
    const batches = [];
    const names = {train:'训练', validation:'验证', test:'留出测试'};
    for (const [partition, members] of groups(rows,'partition')) {
      for (const [batch, readings] of groups(members,'batch')) {
        const sourceGroups = [...groups(readings,'group').values()];
        const mae = key => average(sourceGroups.map(records=>average(records.map(row=>Math.abs(Number(row[key])-Number(row.observed))))));
        batches.push({label:`${names[partition]} · ${batch}`,count:`${readings.length} 行 · ${sourceGroups.length} 组`,
          values:[numeric(mae('baseline')),numeric(mae('predicted'))]});
      }
    }
    const unit = recordedUnit(rows);
    return [bars('训练、验证与留出误差','按报告的来源组等权汇总。分区缺少可评估数据时不出柱。',compareSeries,partitions,`MAE · ${unit}`),
      bars('各批次的误差','按批次内来源组等权汇总，供定位误差集中处。泛化判断沿用分析报告。',compareSeries,batches,`MAE · ${unit}`)];
  }

  function predictions(report, rows) {
    const entries = reportTable(report,'配对误差，来源组等权').map(([label,samples,baseline,model])=>({
      label,count:`${samples} 对`,values:[numeric(baseline),numeric(model)],
    }));
    const paired = rows.filter(row=>row.observed !== '').length;
    const missing = rows.length - paired;
    return [bars('各来源组的配对误差',`按 CSV 的 case 与 feature 识别实测配对。${paired} 对有效，${missing} 行缺实测。`,
      compareSeries,entries,`MAE · ${recordedUnit(rows)}`)];
  }

  function production(report) {
    const entries = reportTable(report,'产出与留出预测核查').map(([batch,split,,yieldValue,,prediction])=>({
      label:batch,count:split,values:[numeric(yieldValue),numeric(prediction)],
    }));
    return [bars('各批次产率','沿用分析报告的批次聚合值，只显示已登记的预测。',
      [{label:'实测产率',className:'reference'},{label:'导入预测',className:'estimate'}],entries,'产率 · g/g')];
  }

  function clear() {
    for (const label of document.querySelectorAll('#dv-pair-view [data-vr-state] small')) label.textContent = '待读数';
    result.replaceChildren(element('p','实测响应在 CSV 校验通过并生成报告后显示，沿用原表字段和单位。','dv-empty'));
  }

  function show(report, records) {
    clear();
    try {
      const rows = records.map(record=>record.values);
      const provenance = element('p', report.mode==='demo' ? '模拟数据示例 · 图中全部数值均为演示' : '用户导入 · 仅依据通过校验的 CSV',
        report.mode==='demo' ? 'dv-chart-provenance is-demo' : 'dv-chart-provenance');
      const factories = {ranking,generalization,predictions,production};
      const charts = ['four','single'].includes(report.kind) ? [statePlot(report.kind,rows,report.mode==='demo',report.quad_state_validation)].filter(Boolean)
        : Object.hasOwn(factories,report.kind) ? factories[report.kind](report,rows) : [];
      result.replaceChildren(provenance,...charts);
      if (!charts.length) result.append(element('p','当前报告可在下方查看。该类型没有适用的数值图。','dv-chart-note'));
    } catch {
      result.replaceChildren(element('p','图形暂未生成。下方的分析报告可继续查看。','dv-chart-note'));
    }
  }

  function label(value) {
    if (value && typeof value === 'object') value = value.label || value.title || value.name || value.id;
    return typeof value === 'string' ? value.trim().slice(0,110) : '';
  }

  function updateContext(event) {
    const detail = event.detail ?? {};
    const a = label(detail.a), b = label(detail.b);
    context.textContent = a || b ? `网络查阅上下文 · A ${a || '待选'} · B ${b || '待选'}。实测配对以 CSV 编号为准。`
      : '可从信号网络带入 A/B 查阅上下文。';
  }

  window.addEventListener('review-pair-change', updateContext);
  document.addEventListener('review-pair-change', updateContext);
  window.WorkbenchReportView = Object.freeze({show,clear});
})();

