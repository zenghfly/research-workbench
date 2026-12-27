(() => {
  'use strict';
  const root = document.getElementById('mechanism-root');
  const data = document.getElementById('mechanism-data');
  if (!root || !data) return;

  const records = JSON.parse(data.textContent);
  const byId = new Map(records.map(record => [record.id, record]));
  const kindLabels = {route:'通路路线', system:'死亡系统', vector:'存档载体', reference:'交叉参考'};
  const toneLabels = {input:'输入', sensor:'感应元件', control:'调控元件', drug:'外部许可',
    effector:'执行端', report:'输出与报告', unknown:'待核对'};
  const modeLabels = {
    mechanism:['作用顺序', '箭头表示机制中的作用方向。'],
    layout:['构建布局', '按已登记的相对位置排列。图宽为示意，各核酸元件的所在链待核实。'],
    inventory:['已知元件', '按功能列出组成，位置、排列和核酸链向均需查原图谱。'],
  };
  const directory = {query:'', kind:'', group:''};
  let current = null;

  function el(tag, cls, content) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (content) node.textContent = content;
    return node;
  }

  function link(label, href, cls) {
    if (typeof href !== 'string' || !/^https:\/\/[^\s]+$|^#[\w/-]+$/.test(href)) return null;
    const node = el('a', cls, label);
    node.href = href;
    if (href.startsWith('https://')) {
      node.target = '_blank';
      node.rel = 'noopener noreferrer';
    }
    return node;
  }

  const detailHash = id => '#mechanisms/' + encodeURIComponent(id);
  const idLabel = id => id.replace(/^(sys-|route-)/, '').replace(/^vec-/, 'Addgene #');
  const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().trim();
  const searchIndex = new Map(records.map(record => [record.id, normalize([
    idLabel(record.id), record.id, kindLabels[record.kind], record.group, record.title,
    record.description, record.evidence, ...record.parts.map(part => part.label),
  ].join(' '))]));

  function option(value, label) {
    const item = el('option', '', label);
    item.value = value;
    return item;
  }

  function directoryPage() {
    const head = el('header', 'md-heading');
    head.append(el('p', 'md-eyebrow', '研究图谱 / 逐项详解'),
      el('h2', 'md-title', '载体与机制子页'),
      el('p', 'md-lead', '按类型或关键词找到一条路线、一个系统或一个存档载体。打开子页后可点选元件查看作用、位置与出处。'));

    const controls = el('div', 'md-panel md-filters');
    const searchLabel = el('label', '', '关键词');
    const search = el('input', 'md-search');
    search.type = 'search';
    search.placeholder = '例如 ERK、DCK*、246914';
    search.value = directory.query;
    searchLabel.append(search);

    const kindLabel = el('label', '', '类型');
    const kind = el('select');
    kind.append(option('', '全部类型'));
    for (const [key, value] of Object.entries(kindLabels)) {
      if (records.some(record => record.kind === key)) kind.append(option(key, value));
    }
    kind.value = directory.kind;
    kindLabel.append(kind);

    const groupLabel = el('label', '', '分组');
    const group = el('select');
    groupLabel.append(group);
    function updateGroups() {
      const names = [...new Set(records.filter(record => !kind.value || record.kind === kind.value)
        .map(record => record.group).filter(Boolean))];
      group.replaceChildren(option('', '全部分组'), ...names.map(name => option(name, name)));
      group.value = names.includes(directory.group) ? directory.group : '';
      directory.group = group.value;
    }
    updateGroups();
    controls.append(searchLabel, kindLabel, groupLabel);

    const count = el('p', 'md-count');
    count.setAttribute('role', 'status');
    const results = el('div', 'md-results');
    const cards = records.map(record => {
      const card = link('', detailHash(record.id), 'md-result');
      card.append(el('span', 'md-result-meta', [kindLabels[record.kind], record.group].filter(Boolean).join(' · ')),
        el('strong', '', record.title), el('span', 'md-result-evidence', record.evidence),
        el('span', 'md-result-arrow', '›'));
      card.lastChild.setAttribute('aria-hidden', 'true');
      return [record, card];
    });
    const empty = el('p', 'md-empty', '没有找到符合条件的子页。');
    results.append(...cards.map(([, card]) => card), empty);
    root.replaceChildren(head, controls, count, results);

    function filter() {
      directory.query = search.value;
      directory.kind = kind.value;
      directory.group = group.value;
      const terms = normalize(search.value).split(/\s+/).filter(Boolean);
      let matches = 0;
      for (const [record, card] of cards) {
        const visible = (!kind.value || kind.value === record.kind)
          && (!group.value || group.value === record.group)
          && terms.every(term => searchIndex.get(record.id).includes(term));
        card.hidden = !visible;
        if (visible) matches++;
      }
      empty.hidden = matches !== 0;
      count.textContent = `显示 ${matches} / ${records.length} 个子页`;
    }
    search.addEventListener('input', filter);
    kind.addEventListener('change', () => { updateGroups(); filter(); });
    group.addEventListener('change', filter);
    filter();
  }

  function titledPanel(number, title) {
    const panel = el('section', 'md-panel');
    const heading = el('div', 'md-panel-head');
    const headingText = el('h3', '', title);
    heading.append(el('span', 'md-section-index', number), headingText);
    panel.append(heading);
    return panel;
  }

  function mechanismPanel(record) {
    const panel = titledPanel('01', '点选元件查看作用');
    const parts = new Map(record.parts.map(part => [part.id, part]));
    const lanes = record.lanes?.length ? record.lanes : [
      {label:'元件清单', mode:'inventory', nodes:record.parts.map(part => part.id)},
    ];
    const stage = el('div', 'md-stage');
    const map = el('div', 'md-lanes');
    const inspector = el('aside', 'md-inspector');
    inspector.setAttribute('aria-label', '元件详情');
    inspector.setAttribute('aria-live', 'polite');
    const allButtons = [];

    function inspect(id) {
      const part = parts.get(id);
      if (!part) return;
      for (const [button, key] of allButtons) button.setAttribute('aria-pressed', String(key === id));
      const tone = toneLabels[part.tone] || '元件';
      const summary = [tone, part.role].filter(Boolean).join(' · ');
      inspector.replaceChildren(el('p', 'md-inspector-kicker', '元件详情'),
        el('h4', '', part.label), el('p', 'md-inspector-role', summary),
        el('p', 'md-inspector-detail', part.detail));
      const source = link('查看元件出处 ↗', part.source, 'md-text-link');
      if (source) inspector.append(source);
      if (part.sequenceId) {
        const actions = el('div','md-related');
        actions.append(link('查看元件序列记录 ↗',
          '#sequence/'+record.routeId+'/primary/'+part.sequenceId,'md-text-link'));
        inspector.append(actions);
      }
    }

    for (const lane of lanes) {
      const mode = Object.hasOwn(modeLabels, lane.mode) ? lane.mode : 'inventory';
      const [modeText, note] = modeLabels[mode];
      const region = el('section', 'md-lane md-lane-' + mode);
      const laneHead = el('div', 'md-lane-heading');
      laneHead.append(el('h4', '', lane.label), el('span', 'md-lane-type', modeText));
      const list = el(mode === 'inventory' ? 'ul' : 'ol', 'md-node-list');
      for (const id of lane.nodes) {
        const part = parts.get(id);
        if (!part) continue;
        const tone = Object.hasOwn(toneLabels, part.tone) ? part.tone : 'unknown';
        const item = el('li', 'md-node-item');
        const button = el('button', 'md-node md-tone-' + tone);
        button.type = 'button';
        button.dataset.part = id;
        button.setAttribute('aria-pressed', 'false');
        button.append(el('span', 'md-node-label', part.label), el('small', '', part.role || toneLabels[tone]));
        button.addEventListener('click', () => inspect(id));
        allButtons.push([button, id]);
        item.append(button);
        list.append(item);
      }
      if (!list.children.length) continue;
      region.append(laneHead, list, el('p', 'md-lane-note', note));
      if (mode !== 'inventory' && list.children.length > 3) {
        region.append(el('p', 'md-scroll-tip', '窄屏可横向滑动查看后续元件 ›'));
      }
      map.append(region);
    }
    if (allButtons.length) inspect(allButtons[0][1]);
    else inspector.append(el('p', '', '当前资料未列出可独立定位的元件。'));
    stage.append(map, inspector);
    panel.append(stage);
    return panel;
  }

  function downloadDoseCsv(entry, recordId, evidence, position) {
    const rows = [['路线或系统 ID', '曲线', '系列', '横轴', '横轴值', '终点', '读数',
      '误差值', '误差说明', '数据来源类型', '原文定位', '模型与数据说明', '原文链接', '作者数据表']];
    const errorNote = entry.fitSummary ? '原文报告误差' : entry.errors ? '样本 SD' : '';
    for (const [j, value] of entry.x.entries()) {
      for (const [i, [label, values]] of entry.series.entries()) {
        rows.push([recordId, entry.title, label, entry.xLabel, value, entry.endpoint, values[j],
          entry.errors?.[i]?.[j] ?? '', errorNote, evidence, entry.panel, entry.model, entry.url, entry.dataUrl ?? '']);
      }
    }

    const csv = rows.map(row => row.map(value => '"' + String(value).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF', csv], {type: 'text/csv;charset=utf-8'});
    const href = URL.createObjectURL(blob);
    const download = document.createElement('a');
    download.href = href;
    download.download = '101-' + recordId + '-dose-' + position + '.csv';
    document.body.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60000);
  }

  function doseResponsePanel(record, number) {
    const data = JSON.parse(document.getElementById('dose-response-data').textContent);
    const modules = {"sys-T01": "icasp", "sys-T02": "iripk3", "sys-T03": "unfetched_models", "sys-T04": "gcv", "sys-T05": "5fc", "sys-T06": "ntr", "sys-T07": "icasp", "sys-T08": "skper1", "sys-T09": "skper1", "sys-T10": "dnv", "sys-T11": "unfetched_models", "sys-T12": "gcv", "sys-T13": "dck", "sys-T14": "dck_koduri", "sys-E01": "dck", "sys-E02": "pudtk", "sys-E03": "ifas", "sys-E04": "icasp", "sys-E05": "prsim", "sys-E06": "dnv", "sys-E07": "ntr", "sys-E08": "ntr", "sys-E09": "pnp", "sys-E10": "opto", "sys-E11": "opto", "sys-E12": "opto", "sys-E13": "gcv", "sys-E14": "gcv", "sys-E15": "raspase", "sys-E16": "abcb", "sys-E17": "synpoptosis", "sys-E18": "mirna_bax", "sys-E19": "ab_depletion", "sys-E20": "synnotch_car", "sys-W03": "icasp", "sys-W05": "chomp", "sys-W06": "unfetched_models", "sys-W09": "unfetched_models", "sys-W11": "unfetched_models", "sys-L01": "ntr", "sys-L02": "5fc", "sys-L03": "icasp", "sys-L04": "mtmpk", "sys-L05": "stapl", "sys-L06": "ab_depletion", "sys-L07": "cas12a2", "ref-abcb": "abcb", "vec-246914": "dck", "vec-176289": "dck", "vec-176291": "dck", "vec-176297": "dck", "vec-260713": "dck", "vec-260714": "dck", "vec-22053": "gcv", "vec-35104": "5fc", "vec-20672": "gcv", "vec-226225": "synpoptosis", "vec-226226": "synpoptosis", "vec-226227": "synpoptosis", "vec-226228": "synpoptosis", "vec-226230": "synpoptosis", "vec-226231": "synpoptosis", "vec-226232": "synpoptosis", "vec-226233": "synpoptosis", "vec-226234": "synpoptosis", "vec-226235": "synpoptosis"};
    const key = modules[record.id] || record.effectorDrug;
    const available = data[key] || [];
    const context = JSON.parse(document.getElementById('route-review-data').textContent)[record.id];
    const panel = titledPanel(number, '外加输入 · 浓度与响应');
    panel.id = 'route-dose-response';
    const status = context ? context.status : '按各图的原研究细胞模型、实验终点及 protocol 解读；模块先例不自动等同当前载体或系统的整线实测。';
    panel.append(el('p','md-design-note',status));
    if (context) {
      const scope=el('div','md-scope');
      scope.append(el('p','','当前路线细胞 / 模型 · '+context.cellType),
        el('p','','当前路线图位置 · '+context.figure),el('p','','整线 protocol · '+context.protocol),el('p','',context.note));
      const source=link('查看本路线原始来源 ↗',context.source,'md-text-link');if(source)scope.append(source);
      panel.append(scope);
    }
    if (!available.length) {
      panel.append(el('p','md-scope','未搜索到当前条目的直接浓度–生死文献图。细胞类型、Fig. 面板与整线 protocol 尚未核实；可用来源如下，不将来源中的报告图当作死亡图。'));
      for(const source of record.sources || []) {const a=link(source.label+' ↗',source.url,'md-text-link');if(a)panel.append(a,document.createTextNode(' '));}
    }
    const specificIndices = {
      'route-erk_fire':[0,1,2,3], 'route-erk_fire_ycd':[0,1], 'route-beta_cat_6':[4], 'route-p65_3':[4,6],
      'sys-T04':[0,1,2], 'sys-T12':[3], 'sys-E13':[4], 'sys-E14':[5], 'sys-T05':[0,1], 'sys-L02':[2],
      'sys-T13':[0,1,2], 'sys-E01':[0,1,2], 'sys-E10':[0], 'sys-E11':[1], 'sys-E12':[2],
      'sys-E19':[0], 'sys-L06':[1], 'sys-T01':[0,4], 'sys-T08':[0,1]
    };

    for (const [slot, entry] of available.entries()) {
      const index = entry.recordIndex ?? slot;
      if (entry.appliesTo && !entry.appliesTo.includes(record.id)) continue;
      if (specificIndices[record.id] && !specificIndices[record.id].includes(index)) continue;
      if(record.kind==='route' && !specificIndices[record.id] && key==='gcv' && ![0,2,6].includes(index)) continue;
      const card = el('article','md-dose-card');
      card.dataset.doseIndex=String(index);
      card.dataset.auditCase=key+':'+index;
      const evidence = entry.review ? entry.figureStatus : entry.supplied ? '粘贴资料 · 待核对' : entry.fitSummary ? '原文拟合参数'
        : entry.approx ? '原图近似读数'
        : entry.series ? '作者公开数据表'
        : entry.image ? '原论文图版' : '原文摘录';
      card.append(el('h4','',entry.title),
        el('p','md-design-note','数据来源 · ' + evidence),
        el('p','md-design-note',entry.model));
      if (entry.credibility) card.append(el('p','credibility-note','备注可信度 · '+entry.credibility.noteGrade+'。来源身份核对 · '+entry.credibility.sourceGrade+'。'+entry.credibility.note));
      if (entry.review) {
        card.append(el('p','md-design-note','细胞 / 模型 · ' + entry.cellType),
          el('p','md-design-note','文献图位置 · ' + entry.panel),
          el('p','md-design-note','读数类型 · ' + entry.readoutType),
          el('p','md-scope',entry.reviewNote));
        card.append(window.workbenchEvidenceReview.measurement(entry));
          const methods = el('details','dose-protocol');
        methods.append(el('summary','','实验 protocol / Methods · ' + entry.protocol.status),
          el('p','md-design-note',entry.protocol.summary));
        for (const source of entry.protocol.links || []) {
          const a = link(source.label+' ↗',source.url,'md-text-link');
          if (a) methods.append(a,document.createTextNode(' '));
        }
        card.append(methods);
        const sourceImage = entry.imageAsset && window.WBEmbeddedAsset.get('review-figure-assets', entry.imageAsset);
        if (sourceImage) {
          const figure = el('figure','review-original-figure');
          const image = el('img','md-dose-img');
          image.src=sourceImage.data;image.alt=entry.panel+' · '+entry.title;image.loading='lazy';
          const full = el('a','md-text-link','下载原文图版（完整图，多面板）');
          full.href=sourceImage.data;full.download=entry.imageAsset+'.'+sourceImage.extension;
          figure.append(image,el('figcaption','md-design-note','原文完整图版 · '+entry.panel+'。本条使用的面板见上方定位；完整图中其他面板不合并成同一终点。'),full);
          card.append(figure);
        }
      }

      if (entry.x) {
        const wrap = el('div','md-dose-scroll');
        const ns='http://www.w3.org/2000/svg';
        const node=(name,attrs,content)=>{
          const e=document.createElementNS(ns,name);
          for(const [key,val] of Object.entries(attrs)) e.setAttribute(key,val);
          if(content!==undefined) e.textContent=content;
          return e;
        };
        const svg=node('svg',{viewBox:'0 0 760 330',role:'img','aria-label':entry.title+'；'+entry.endpoint});
        const minY=entry.minY ?? 0;
        const transformY = entry.logY ? Math.log10 : v => v;
        const range=transformY(entry.maxY)-transformY(minY);
        const x=i=>92+595*(entry.logX
          ? Math.log(entry.x[i]/entry.x[0])/Math.log(entry.x.at(-1)/entry.x[0])
          : entry.linear
          ? (entry.x[i]-entry.x[0])/(entry.x.at(-1)-entry.x[0])
          : i/(entry.x.length-1));
        const y=v=>255-(transformY(v)-transformY(minY))*205/range;
        for(let tick=0;tick<=5;tick++){
          if(entry.logY && tick>3) break;
          const value=entry.logY ? minY*10**tick : minY+range*tick/5, yy=y(value);
          svg.append(node('line',{x1:77,x2:705,y1:yy,y2:yy,class:'md-dose-gridline'}),
            node('text',{x:66,y:yy+4,'text-anchor':'end'},Number(value.toFixed(3))));
        }
        svg.append(node('text',{x:79,y:29},entry.endpoint));
        if (entry.linear) {
          for(let i=0;i<=4;i++) svg.append(node('text',{x:92+595*i/4,y:277,'text-anchor':'middle'},
            Number((entry.x[0]+(entry.x.at(-1)-entry.x[0])*i/4).toFixed(2))));
        } else for(const [index,value] of entry.x.entries()){
          if(entry.x.length<=7 || index%2===0 || index===entry.x.length-1)
            svg.append(node('text',{x:x(index),y:277,'text-anchor':'middle'},value));
        }
        svg.append(node('text',{x:392,y:305,'text-anchor':'middle'},entry.xLabel+(entry.logX?' · 对数刻度':entry.linear?'':' · 按实测档位排列')));
        const legend=el('ul','md-dose-legend');
        for(const [i,[label,values]] of entry.series.entries()){
          const color=['#245c9f','#9a4058','#087e70','#99651f','#65449a'][i%5];
          svg.append(node('polyline',{points:values.map((v,j)=>x(j)+','+y(v)).join(' '),
            stroke:color,fill:'none','stroke-width':2.7}));
          for(const [j,value] of values.entries()){
            const error=entry.errors?.[i]?.[j];
            if(error!==undefined){
              const top=y(Math.min(value+error,entry.maxY));
              const bottom=y(Math.max(value-error,minY));
              const xp=x(j);
              svg.append(node('path',{d:`M${xp-3} ${top}h6 M${xp} ${top}V${bottom} M${xp-3} ${bottom}h6`,
                stroke:color,fill:'none','stroke-width':1}));
            }
            const point=node('circle',{cx:x(j),cy:y(value),r:4.5,fill:color});
            point.append(node('title',{},label+' · '+entry.x[j]+' · '+value));
            svg.append(point);
          }
          const tag=el('li','',label);
          tag.style.setProperty('--series',color);
          legend.append(tag);
        }
        wrap.append(svg);
        card.append(wrap,legend);
        const points=el('details');
        const pointLabel = entry.fitSummary ? '查看拟合参数' : entry.approx ? '查看近似读图值' : '查看数据点';
        const exportButton = el('button','md-text-link md-dose-export','下载本表 CSV');
        exportButton.type = 'button';
        exportButton.addEventListener('click', () => downloadDoseCsv(entry, record.id, evidence, index + 1));
        points.append(el('summary','',pointLabel + '（' + entry.x.length + ' 档）'), exportButton);
        const t=el('table','md-dose-table');
        const tr=el('tr');
        for(const label of [entry.xLabel,...entry.series.map(series=>series[0])]) tr.append(el('th','',label));
        t.append(tr);
        entry.x.forEach((v,j)=>{
          const row=el('tr');
          for(const value of [v,...entry.series.map((series,i)=>entry.errors ? series[1][j]+' ± '+entry.errors[i][j] : series[1][j])]) row.append(el('td','',String(value)));
          t.append(row);
        });
        const tableWrap = el('div','md-dose-scroll');
        tableWrap.append(t);
        points.append(tableWrap);
        card.append(points,el('p','md-design-note',entry.supplied ? '粘贴资料所附数值的展示；未核对原图或 Source Data，连接线仅用于阅读。' : entry.approx
          ? '从原图读取均值并近似复绘；连接线只用于阅读趋势。原图保留误差线。'
          : entry.fitSummary ? '按原文拟合参数绘制，点之间仅作比较。' : '按作者公开数据表复绘。连接线只用于阅读趋势。'));
      }
      if (entry.image) {
        const frame = el('div','md-dose-scroll');
        const fig = el('img','md-dose-img');
        fig.src = entry.image;
        fig.alt = entry.title+' 原论文图';
        frame.append(fig);
        card.append(frame,el('p','md-design-note','原论文图版，数值和误差线以图中标注为准。'));
      }
      if (entry.observations) {
        const list=el('ul','md-alt-components');
        for(const item of entry.observations) list.append(el('li','',item));
        card.append(list);
      }
      const crosswalk = el('a', 'md-text-link', '核对这条响应的资料关联');
      crosswalk.href = '#credibility-audit/evidence-crosswalk/record/' + encodeURIComponent('response:' + key + ':' + index);
      card.append(crosswalk, document.createTextNode(' · '), link(entry.panel+' ↗',entry.url,'md-text-link'));
      if(entry.dataUrl) card.append(document.createTextNode(' · '),link('作者 Source Data ↗',entry.dataUrl,'md-text-link'));
      panel.append(card);
    }
    return panel;
  }


  function conditionMechanism(record, row) {
    const truth = record.truth;
    const sheet = record.designSheet;
    const abcb = record.id === 'ref-abcb';
    const value = key => row.values[truth.inputs.findIndex(input => input.id === key)];
    const drugKey = abcb ? 'digoxin' : record.effectorDrug;
    const constructed = abcb || value('construct');
    const drugAdded = value(drugKey);
    const signalPass = abcb ? row.enabled : truth.rows.some(candidate => candidate.enabled &&
      truth.inputs.every((input,i) => input.id === drugKey || input.id === 'construct' || row.values[i] === candidate.values[i]));
    const layer = abcb ? 'response' : record.designLayer;
    const compartmentLabel = {
      fire:'蛋白稳定性',rna:'RNA 剪接',response:'转录调控',
      translation:'翻译调控',protein:'蛋白级读出',dual:'多输入合并',unknown:'接口待定',
    }[layer] || '功能关系';
    const frame = el('figure','md-state-figure');
    const scroller = el('div','md-state-scroll');
    const svgNS = 'http://www.w3.org/2000/svg';
    const element = (name, attrs, content) => {
      const node = document.createElementNS(svgNS,name);
      for (const [key,val] of Object.entries(attrs)) node.setAttribute(key,val);
      if (content) node.textContent=content;
      return node;
    };
    const svg = element('svg',{viewBox:'0 0 900 425',class:'md-state-svg',role:'img',
      'aria-label':record.title+' · '+(row.enabled ? '输出许可开启' : '输出许可关闭')});
    const path = (d, kind) => svg.append(element('path',{d,class:kind}));
    const text = (x,y,words,kind='ms-label') => svg.append(element('text',{x,y,class:kind},words));
    const wrapped = (x,y,words,limit=17) => {
      const value=Array.from(words);
      for(let i=0;i<value.length;i+=limit) text(x,y+16*i/limit,value.slice(i,i+limit).join(''));
    };
    const box = (x,y,width,height,kind) => svg.append(element('rect',{x,y,width,height,rx:12,class:kind}));
    const arrow = (d,x,y,angle,kind) => {
      path(d,kind);
      const head=element('path',{d:'M-8 -5 L0 0 L-8 5 Z',transform:'translate('+x+' '+y+') rotate('+angle+')',
        class:kind+' ms-head'});
      svg.append(head);
    };
    box(12,12,876,401,'ms-paper');
    for(let x=48;x<551;x+=36) {
      path('M'+x+' 357 q9 -18 18 0t18 0m-36 0q9 18 18 0t18 0','ms-helix');
      path('M'+(x+9)+' 350v14m18 -14v14','ms-helix');
    }
    text(91,390,'DNA');
    box(132,338,145,38,'ms-promoter');
    box(277,338,233,38,constructed?'ms-gene':'ms-idle');
    text(205,362,abcb?'4×Gal4BS–E1b':sheet.features.find(([kind])=>kind==='promoter')[1]);
    wrapped(394,362,abcb?'EGFP':sheet.drug==='gcv'?'HSV‑TK 表达区':sheet.drug==='5fc'?'yCD 表达区':'工程执行盒示意');
    text(527,390,'局部示意','ms-muted');
    arrow('M394 335V276',394,276,-90,'ms-wire');
    text(430,308,'转录','ms-muted');
    path('M316 255 Q340 242 365 254 T413 254 T462 253','ms-rna');
    text(483,257,'mRNA','ms-muted');
    arrow('M394 240V184',394,184,-90,'ms-wire');
    text(431,215,'翻译','ms-muted');
    svg.append(element('circle',{cx:394,cy:128,r:51,class:constructed?'ms-protein':'ms-idle'}));
    wrapped(394,123,abcb?'EGFP':sheet.drug==='gcv'?'HSV‑TK':sheet.drug==='5fc'?'yCD':'工程蛋白',12);
    text(394,146,'蛋白产物','ms-muted');
    box(37,46,206,100,signalPass?'ms-sensor':'ms-idle');
    text(140,69,compartmentLabel);
    wrapped(140,95,abcb?'地高辛 / ABCB1 / Gal4 / VP16':sheet.condition,16);
    text(140,132,signalPass?'状态条件满足':'状态条件未满足','ms-muted');
    const trace = signalPass?'ms-couple':'ms-couple ms-off';
    if (layer==='response') arrow('M140 148 Q120 254 204 333',204,333,48,trace);
    else if (layer==='rna') arrow('M240 132 Q263 227 316 250',316,250,26,trace);
    else if (layer==='translation') arrow('M243 113 Q285 183 388 202',388,202,10,trace);
    else if (layer==='fire' || layer==='protein') arrow('M244 96 Q290 82 343 116',343,116,29,trace);
    else arrow('M244 78 Q414 30 582 173',582,173,34,trace);
    box(610,46,227,66,drugAdded?'ms-drug':'ms-idle');
    wrapped(723,70,abcb?'外加地高辛':sheet.trigger,22);
    text(723,99,drugAdded?'已加入':'未加入','ms-muted');
    if (!abcb) {
      arrow('M445 127 Q520 120 592 177',592,177,35,'ms-wire');
      arrow('M723 113V161',723,161,90,drugAdded?'ms-couple':'ms-couple ms-off');
    }
    box(583,164,278,103,row.enabled?'ms-result':'ms-idle');
    text(722,188,abcb?'转录报告模型':'工程输出条件','ms-muted');
    text(722,216,row.enabled?'输出许可开启':'输出许可关闭','ms-result-text');
    text(722,244,abcb?'报告参照：EGFP':constructed?'功能性构建：有效':'功能性构建：无效','ms-muted');
    if (!abcb) {
      wrapped(722,310,sheet.execution,22);
      text(722,356,'状态、药物与构建共同判定','ms-muted');
    } else {
      wrapped(722,312,'四个输入按真值表判定',22);
    }
    scroller.append(svg);
    const inputs = el('div','md-state-inputs');
    truth.inputs.forEach((input,index) =>
      inputs.append(el('span',row.values[index]?'ms-on':'ms-off',input.label+' · '+Number(row.values[index]))));
    frame.append(inputs,scroller,el('figcaption','md-design-note',
      '图中箭头表示表达层级和功能关系。核酸元件相对参考链的方向需另查序列注释。图上状态来自真值表，蛋白丰度和实测死亡率需另查实验。'));
    return frame;
  }

  function truthPanel(record, number) {
    const truth = record.truth;
    const panel = titledPanel(number, '逻辑开关与真值表');
    const controls = el('div', 'md-controls');
    const inputState = truth.inputs.map(input => Boolean(input.initial));
    const label = truth.label || '工程输出许可';
    const output = el('output', 'md-output');
    output.setAttribute('aria-live', 'polite');
    const rows = [];
    const showMechanism = Boolean(record.designSheet || record.id === 'ref-abcb');
    const currentFigure = el('div','md-state-current');
    const caseList = el('div','md-state-cases');
    const details = el('details', 'md-truth');
    const tableWrap = el('div', 'md-table-wrap');
    const table = el('table');
    const head = el('thead');
    const headRow = el('tr');
    const body = el('tbody');
    for (const name of [...truth.inputs.map(input => input.label), label]) {
      const cell = el('th', '', name);
      cell.scope = 'col';
      headRow.append(cell);
    }
    head.append(headRow);
    for (const row of truth.rows) {
      const tr = el('tr');
      for (const value of row.values) tr.append(el('td', '', value ? '1' : '0'));
      tr.append(el('td', '', row.enabled ? '开启' : '关闭'));
      rows.push([row, tr]);
      body.append(tr);
      if (showMechanism) {
        const state = el('details','md-state-case');
        const values = row.values.map(Number).join(' · ');
        state.append(el('summary','',values+'  ／  '+(row.enabled ? '许可开启' : '许可关闭')));
        state.addEventListener('toggle',() => {
          if (state.open && state.childElementCount === 1) state.append(conditionMechanism(record,row));
        });
        caseList.append(state);
      }
    }
    table.append(head, body);
    tableWrap.append(table);
    details.append(el('summary', '', '展开真值表'), tableWrap);

    function update() {
      const match = truth.rows.find(row => row.values.every((value, index) => Boolean(value) === inputState[index]));
      const enabled = Boolean(match?.enabled);
      output.dataset.enabled = String(enabled);
      output.textContent = `${label} · ${match ? (enabled ? '开启' : '关闭') : '未定义'}`;
      if (showMechanism && match) currentFigure.replaceChildren(
        el('h4','','当前组合 · 分子机制示意图'),conditionMechanism(record,match));
      for (const [row, tr] of rows) {
        if (row === match) tr.setAttribute('aria-current', 'true');
        else tr.removeAttribute('aria-current');
      }
    }

    truth.inputs.forEach((input, index) => {
      const field = el('fieldset');
      const segmented = el('div', 'md-segments');
      field.append(el('legend', '', input.label), segmented);
      for (const [value, text] of [[false, '0 · 关闭'], [true, '1 · 开启']]) {
        const choice = el('label');
        const radio = el('input');
        radio.type = 'radio';
        radio.name = 'md-input-' + index;
        radio.checked = value === inputState[index];
        radio.addEventListener('change', () => { inputState[index] = value; update(); });
        choice.append(radio, el('span', '', text));
        segmented.append(choice);
      }
      controls.append(field);
    });
    update();
    panel.append(controls, output);
    if (truth.formula) panel.append(el('p', 'md-formula', truth.formula));
    panel.append(el('p', 'md-lane-note', '开关展示所列真值关系，实验终点与适用范围见下方依据。'));
    if (showMechanism) {
      panel.append(currentFigure);
      details.append(el('h4','','每种输入组合的机制示意图'),
        el('p','md-lane-note','顺序与上方真值表的输入列一致。展开任一组合可查看该状态。'),caseList);
    }
    panel.append(details);
    return panel;
  }

  function evidencePanel(record, number) {
    const panel = titledPanel(number, '依据与适用范围');
    panel.append(el('div', 'md-scope', record.scope));
    const sourceList = el('ul', 'md-source-list');
    for (const source of record.sources || []) {
      const sourceLink = link(source.label, source.url);
      if (!sourceLink) continue;
      const item = el('li');
      item.append(sourceLink);
      sourceList.append(item);
    }
    if (sourceList.children.length) panel.append(sourceList);
    if (record.related?.length) {
      const relatedList = el('div', 'md-related');
      for (const related of record.related) {
        if (!byId.has(related.id)) continue;
        const relatedLink = link(related.label, detailHash(related.id), 'md-button');
        if (relatedLink) relatedList.append(relatedLink);
      }
      if (relatedList.children.length) panel.append(el('h4', '', '关联子页'), relatedList);
    }
    return panel;
  }

  function alternativesPanel(record, number) {
    const options = record.alternatives;
    const panel = titledPanel(number, '替代执行端与候选接法');
    panel.id = 'route-alternatives';
    panel.append(el('p', 'md-alt-intro',
      '原路线采用上方真值表。下列卡片分别列出通路读出、耦联方式、执行端元件和证据。'));
    const filterLabel = el('label', 'md-alt-filter', '按执行方式');
    const filter = el('select');
    filter.append(option('', '全部方式'));
    for (const family of new Set(options.map(item => item.family))) {
      filter.append(option(family, family));
    }
    filterLabel.append(filter);
    const count = el('p', 'md-count');
    count.setAttribute('role', 'status');
    const grid = el('div', 'md-alt-grid');
    const cards = options.map(item => {
      const card = el('article', 'md-alt-card');
      const existing = Boolean(item.pairedRoute);
      card.dataset.status = existing ? 'prototype' : 'candidate';
      const badges = el('div', 'md-alt-tags');
      badges.append(el('span','md-alt-family',item.family),el('span','md-alt-status',item.status));
      const details = el('details');
      const sensor = record.parts.find(part => part.id === 'sensor');
      const components = el('ul','md-alt-components');
      for (const [role, name, key] of item.components) {
        const part = el('li');
        const sequence = '#sequence/'+record.routeId+'/alternative/'+key;
        part.append(el('span','',role+' · '),link(name+' ↗',sequence,'md-text-link'));
        components.append(part);
      }
      details.append(el('summary','','查看接入条件、元件与序列'),
        el('p','md-alt-requirement','通路读出 · '+sensor.label),
        el('p','md-alt-requirement','耦联接口 · '+item.interface),
        el('p','md-alt-requirement',item.requirement),components);
      const sources = el('div','md-related');
      sources.append(link('查看模块证据 ↗',detailHash(item.precedent),'md-text-link'));
      if (existing) sources.append(link('打开已有原型路线 ↗',detailHash(item.pairedRoute),'md-text-link'));
      else sources.append(link('候选载体与接头状态 ↗',
        '#sequence/'+record.routeId+'/alternative/candidate_junction','md-text-link'));
      details.append(sources);
      card.append(badges,el('h4','',item.title),
        el('p','md-alt-outcome','外部条件 · '+item.trigger),el('p','md-alt-outcome',item.outcome),details);
      grid.append(card);
      return [item,card];
    });
    function update() {
      let shown = 0;
      for (const [item,card] of cards) {
        card.hidden = Boolean(filter.value && filter.value !== item.family);
        if (!card.hidden) shown++;
      }
      count.textContent = '显示 '+shown+' / '+options.length+' 项';
    }
    filter.addEventListener('change', update);
    panel.append(filterLabel,count,grid);
    update();
    return panel;
  }

  function cellPanel(record, number) {
    const sheet = record.designSheet;
    const panel = titledPanel(number, '细胞内机制示意图');
    const figure = el('figure','md-cell');
    figure.setAttribute('aria-label','天然信号、工程接口、外加药物和输出的关系');
    const inspector = el('p','md-cell-inspector','点击工程节点可查看原路线中的具体作用。');
    inspector.setAttribute('aria-live','polite');
    const zone = (name, label, tone = '', partId) => {
      const box = el(partId ? 'button' : 'div','md-cell-zone '+tone);
      if (partId) {
        box.type = 'button';
        box.addEventListener('click', () => {
          const part = record.parts.find(item => item.id === partId);
          inspector.textContent = part.label+' · '+part.detail;
        });
      }
      box.append(el('strong','',name),el('span','',label));
      return box;
    };
    const track = (name, rows) => {
      const block = el('div','md-cell-track');
      block.append(el('h4','',name));
      const list = el('div','md-cell-flow');
      for (const [i, node] of rows.entries()) {
        if (i) {
          const edge = el('span','md-cell-edge',node[3] || '→');
          edge.setAttribute('aria-hidden','true');
          list.append(edge);
        }
        list.append(zone(...node.slice(0,3),node[4]));
      }
      block.append(list);
      return block;
    };
    const compartments = [['胞外 / 膜',sheet.membrane],['胞内信号层',sheet.cytoplasm],['细胞核',sheet.nucleus]]
      .filter(([,label]) => label);
    const cell = el('div','md-cell-interior');
    cell.append(el('span','md-cell-boundary','细胞膜边界'),track('天然信号背景',compartments));
    cell.append(track('工程读出与耦联',[
      ['感应',sheet.sensor,'sensor',null,'sensor'],
      [sheet.stage,sheet.interface,'sensor','⇢'],
      ['状态判定',sheet.condition,'control','⇢','logic'],
    ]));
    figure.append(zone('胞外加入 · 独立许可',sheet.trigger,'drug','drug'),cell);
    cell.append(track('状态条件与药物许可共同满足后',[
      ['胞内执行',sheet.execution,'effector',null,'exec'],
      ['输出',sheet.outcome,'outcome','⇢','out'],
    ]));
    figure.append(inspector);
    figure.append(el('figcaption','md-design-note',
      '→ 为天然信号的功能方向；⇢ 为工程功能关系。工程线的证据范围以本路线标签为准。'));
    panel.append(figure);
    return panel;
  }

  function geneticGlyph(type) {
    const namespace = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(namespace,'svg');
    svg.setAttribute('viewBox','0 0 76 38');
    svg.setAttribute('aria-hidden','true');
    const shape = document.createElementNS(namespace,'path');
    const paths = {
      promoter:'M19 37V12h34m-7-7 7 7-7 7',
      cds:'M7 15h45l15 11-15 11H7z',
      terminator:'M38 37V10M24 10h28',
      region:'M20 22h36v15H20z',
    };
    shape.setAttribute('d',paths[type]);
    shape.setAttribute('class','glyph-'+type);
    svg.append(shape);
    return svg;
  }

  function geneticTrack(features, label) {
    const row = el('ol','md-dna-track');
    row.setAttribute('aria-label',label);
    for (const [type,name] of features) {
      const item = el('li','md-dna-part');
      item.append(geneticGlyph(type),el('span','',name));
      row.append(item);
    }
    return row;
  }

  function assemblyPanel(record, number) {
    const sheet = record.designSheet;
    const panel = titledPanel(number,'载体结构与序列完整性');
    panel.append(el('p','md-design-note',sheet.knownLayout ?
      '按论文可追溯的相对位置绘制。图中区段按示意长度呈现，各核酸元件所在链待核实。' :
      '候选表达槽位。图示仅用于核对元件类别；顺序、方向、接头、骨架和终止需按实际构建定型。'));
    panel.append(geneticTrack(sheet.features,'候选或原型 DNA 功能槽位'));
    const note = sheet.drug === 'dnv' ?
      '公开 PG1 是工程执行表达盒。药物感知的 pB1 / pB2、内源感应器及其连接需分别核对。' :
      '成品序列需确认骨架、启动子、表达区、接头及 3′ 边界。各来源的片段按独立记录展示。';
    panel.append(el('p','md-design-note',note));
    panel.append(el('p','md-design-note','本路线成品整质粒 · 尚无可核对的完整记录。'));
    const actions = el('div','md-related');
    for (const ref of sheet.full) {
      const sequence = el('details','md-termination');
      sequence.append(el('summary','',ref.label+' · '+ref.name+' · '+ref.sequence.length+' nt'),
        el('pre','md-full-sequence',ref.sequence.match(/.{1,70}/g).join('\n')),
        link('在序列索引查看出处 ↗','#sequence/'+record.routeId+'/primary/'+ref.id,'md-text-link'));
      panel.append(sequence);
    }
    actions.append(link('核对该路线的元件序列 ↗','#sequence/'+record.routeId,'md-button'));
    panel.append(actions);
    const coverage = el('details','md-termination');
    coverage.append(el('summary','','逐元件核对 · '+sheet.coverage.length+' 条记录'));
    const categories = {published:'作者公开',reference:'参考',motif:'基序',source:'来源入口',tbd:'待定'};
    const list = el('ul','md-alt-components');
    for (const part of sheet.coverage) {
      const row = el('li');
      row.append(link(part.name+' ↗','#sequence/'+record.routeId+'/primary/'+part.id,'md-text-link'),
        document.createTextNode(' · '+categories[part.status]));
      list.append(row);
    }
    coverage.append(list);
    panel.append(coverage);
    const termination = el('details','md-termination');
    termination.append(el('summary','','U6 / Pol III 与蛋白表达盒的终止区别'));
    termination.append(geneticTrack([['promoter','U6'],['region','小 RNA 编码区'],['terminator','T6']], 'U6 小 RNA 表达盒的方向示意'));
    const text = el('p','md-design-note','示例中，6 个 T 位于小 RNA 编码区之后，按非模板 DNA 链 5′→3′ 标注为 ');
    text.append(el('code','','TTTTTT'),document.createTextNode('。仅适用于采用 Pol III 的小 RNA 支路。蛋白表达盒按各自 Pol II 架构标出 3′ 加工或 LTR。'));
    termination.append(text);
    termination.append(el('p','md-design-note',
      'Pol II 蛋白盒还需区分 CDS 的翻译终止、RNA 的切割与加尾信号，以及载体特有的 3′ LTR。AAUAAA 是常见的 RNA 加尾信号基序，完整 3′ 元件以实际载体为准。'));
    const sources = el('div','md-related');
    sources.append(link('T6 序列 ↗','#sequence/audit/lookup/pol3_t6','md-text-link'),
      link('U6 全长参考载体入口 ↗','#sequence/audit/lookup/px330_reference','md-text-link'),
      link('Pol II 3′ 加工依据 ↗','https://pmc.ncbi.nlm.nih.gov/articles/PMC307082/','md-text-link'),
      link('SBOL Visual 2 制图来源 ↗','https://doi.org/10.1021/acssynbio.9b00139','md-text-link'));
    termination.append(sources);
    panel.append(termination);
    return window.WBStructureReview.mount(panel,record);
  }

  function detailPage(record, target = root) {
    const top = el('header', 'md-heading');
    const meta = el('div', 'md-meta');
    const back = link('‹ 返回子页目录', '#mechanisms', 'md-back');
    meta.append(back, el('span', 'md-eyebrow', [kindLabels[record.kind], record.group,
      idLabel(record.id)].filter(Boolean).join(' · ')));
    const title = el('h2', 'md-title', record.title);
    title.tabIndex = -1;
    top.append(meta, title, el('p', 'md-lead', record.description));
    const status = el('div', 'md-status');
    status.append(el('span', 'md-evidence', record.evidence));
    const map = link('查看原始质粒图谱 ↗', record.map, 'md-button');
    const original = record.original && link(record.original.label, record.original.href, 'md-button');
    if (map) status.append(map);
    if (original) status.append(original);
    if (record.routeId) status.append(link('原路线元件与序列 ↗','#sequence/'+record.routeId,'md-button'));
    const crosswalk = el('a','md-button','查看该机制的证据关联');
    crosswalk.href = '#credibility-audit/evidence-crosswalk/mechanism/' + encodeURIComponent(record.id);
    status.append(crosswalk);
    if (record.auditId) status.append(link('查看关联核查 ↗','#audit/audit-'+record.auditId,'md-button'));
    if (record.alternatives?.length) {
      const jump = el('button','md-button','查看 '+record.alternatives.length+' 项替代接法 ↓');
      jump.type = 'button';
      jump.addEventListener('click', () => target.querySelector('#route-alternatives').scrollIntoView());
      status.append(jump);
    }
    top.append(status);
    if(record.credibility) top.append(el('p','credibility-note','备注可信度 · '+record.credibility.noteGrade+'。'+record.credibility.note));
    const blocks = [top, mechanismPanel(record)];
    if (record.designSheet) blocks.push(cellPanel(record,'02'),assemblyPanel(record,'03'));
    const hasTruth = record.truth?.inputs?.length && record.truth?.rows?.length;
    if (hasTruth) blocks.push(truthPanel(record,String(blocks.length).padStart(2,'0')));
    const dose = doseResponsePanel(record,String(blocks.length).padStart(2,'0'));
    if (dose) {
      blocks.push(dose);
      const jump = el('button','md-button','查看浓度与响应 ↓');
      jump.type = 'button';
      jump.addEventListener('click',()=>dose.scrollIntoView());
      status.append(jump);
    }
    if (record.alternatives?.length) blocks.push(alternativesPanel(record, String(blocks.length).padStart(2,'0')));
    blocks.push(evidencePanel(record, String(blocks.length).padStart(2,'0')));
    const structure=blocks.find(b=>b.dataset.vdRecord===record.id);
    if(structure){
      const jump=el('button','md-button','载体结构与序列完整性 ↓');jump.type='button';
      jump.addEventListener('click',()=>{structure.scrollIntoView({block:'start'});structure.querySelector('[aria-selected="true"]')?.focus({preventScroll:true});});
      status.append(jump);
    }
    target.replaceChildren(...blocks);
    return title;
  }

  window.renderMechanismInto = function(target, recordId) {
    const record = byId.get(recordId);
    if (!record) { target.replaceChildren(el('p','md-scope','当前路线暂无对应机制记录。')); return; }
    detailPage(record, target);
    target.querySelector('.md-back')?.remove();
  };

  window.renderMechanisms = function renderMechanisms(recordId) {
    const key = recordId || '';
    if (current === key) return;
    const previous = current;
    current = key;
    const record = byId.get(key);
    if (record) {
      const title = detailPage(record);
      if (previous !== null && !root.closest('[hidden]')) title.focus({preventScroll:true});
    } else {
      directoryPage();
      if (key) root.prepend(el('p', 'md-scope', '当前地址未找到对应子页，可从下方目录选择。'));
    }
  };
})();
