/* Offline literature curve editor. */
(() => {
function mountCurveEditor() {
  'use strict';
  const root = document.getElementById('wb-curves');
  if (!root || root.dataset.ready || !window.WBResearch) return;
  root.dataset.ready = 'true';
  const api = window.WBResearch;
  const field = name => root.querySelector(`[data-c="${name}"]`);
  const storageKey = 'workbench.curve-editor.v1';
  const meta = ['title','xUnit','yUnit','cell','time','metric'];
  const origins = ['待标注','作者原始数据','从原图估读','原文表格转录'];
  const colors = ['#315678','#ad5733','#287b75','#83558a','#5e626a','#a67e29'];
  const shapes = ['circle','square','triangle','diamond'];
  const limits = {chars: 700000, rows: 5000, cols: 128, groups: 30};
  const ns = 'http://www.w3.org/2000/svg';
  const escape = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const safeId = () => api.uid();
  const freshChart = () => ({id:safeId(), title:'', xUnit:'', yUnit:'', cell:'', time:'', metric:'', raw:'', file:'', applied:null, originByGroup:[]});
  let readIssue = '';
  let collection;
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (stored && stored.version === 1 && Array.isArray(stored.charts) && stored.charts.length &&
        stored.charts.every(c=>c && typeof c.id==='string' && typeof c.raw==='string' && Array.isArray(c.originByGroup))) collection=stored;
  } catch (e) { readIssue = '本地草稿暂时无法读取。'; }
  if (!collection) {
    const chart=freshChart(); collection={version:1,active:chart.id,charts:[chart]};
  }
  let chart = collection.charts.find(c=>c.id===collection.active) || collection.charts[0];
  let table = null, lastSource = null, saveTimer = 0;
  let current = null;
  const sourceKey = () => 'curve/' + chart.id;
  const chartTitle = () => chart.title.trim() || '浓度–响应曲线';
  function save() {
    clearTimeout(saveTimer);saveTimer=0;
    const box=field('save');
    try {
      localStorage.setItem(storageKey, JSON.stringify(collection));
      box.textContent='已保存在本机'; box.dataset.error='false';
    } catch {
      box.textContent='本机存储空间不足或不可用，当前修改仅保留在此页。请导出数据和图。';
      box.dataset.error='true';
    }
  }
  function scheduleSave() { clearTimeout(saveTimer); field('save').textContent='正在保存…'; saveTimer=setTimeout(save,250); }
  function status(text, isError=false) {
    const el=field('message'); el.textContent=text; el.dataset.error=String(isError);
  }
  function makeOptions(select, entries, selected) {
    select.replaceChildren(...entries.map(([v,t])=>new Option(t,String(v))));
    if (selected!=null) select.value=String(selected);
  }
  function pickChartMenu() {
    makeOptions(field('charts'),collection.charts.map((c,i)=>[c.id,c.title.trim() || '未命名曲线图 '+(i+1)]),chart.id);
  }
  function delimiterFor(s) {
    let quoted=false;
    const counts = new Map([[',',0],['\t',0],[';',0]]);
    for(let i=0;i<s.length;i++) {
      const c=s[i];
      if(c==='"') {
        if(quoted && s[i+1]==='"') i++;
        else quoted=!quoted;
      } else if(!quoted) {
        if(c==='\r' || c==='\n') break;
        if(counts.has(c)) counts.set(c,counts.get(c)+1);
      }
    }
    return Array.from(counts).sort((a,b)=>b[1]-a[1])[0][0];
  }
  function parse(text) {
    if(!text || !text.trim()) throw new Error('请先粘贴数据或选择 UTF-8 CSV / TSV 文件。');
    if(text.length>limits.chars) throw new Error('数据过大，每张图最多接收 70 万字符。');
    const s=text.replace(/^\uFEFF/,'').replace(/^(?:[ \t]*\r?\n)+/,'');
    const delim=delimiterFor(s);
    const records=[]; let row=[], token='', quoted=false, closed=false;
    function commitCell(){ row.push(token.trim()); token=''; closed=false; if(row.length>limits.cols) throw new Error('最多支持 128 列。'); }
    function commitRow(){
      commitCell();
      if(row.length>1 || row[0]!=='') records.push(row);
      row=[];
      if(records.length>limits.rows+1) throw new Error('每图最多支持 5,000 个观测。');
    }
    for(let i=0;i<s.length;i++){
      const c=s[i];
      if(quoted){
        if(c==='"' && s[i+1]==='"'){ token+='"'; i++; }
        else if(c==='"'){ quoted=false; closed=true; }
        else token+=c;
      } else if(c===delim) commitCell();
      else if(c==='\n' || c==='\r'){
        if(c==='\r' && s[i+1]==='\n') i++;
        commitRow();
      } else if(c==='"' && token==='' && !closed) quoted=true;
      else if(c==='"' || (closed && !/\s/.test(c))) throw new Error('表格引号格式有误，请检查文本字段。');
      else token+=c;
    }
    if(quoted) throw new Error('表格中的引号未闭合。');
    commitRow();
    const head=records.shift();
    if(!head || head.length<2 || !records.length) throw new Error('至少需要两个列名和一行观测。');
    if(head.some(h=>!h)) throw new Error('首行存在空列名，请为每一列填写名称。');
    if(head.some(h=>h.length>160)) throw new Error('列名过长，每个列名最多 160 个字符。');
    const bad=records.findIndex(r=>r.length!==head.length);
    if(bad>=0) throw new Error(`第 ${bad+1} 条数据的列数与表头不同。`);
    return {head,rows:records};
  }
  const numeric=s=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s) && Number.isFinite(Number(s));
  function derive(parsed, axes){
    const {head,rows}=parsed,{x,y,series}=axes;
    if(!Number.isInteger(x) || !Number.isInteger(y) || x===y || !head[x] || !head[y]) throw new Error('横轴、纵轴请选择不同的有效列。');
    if(!Number.isInteger(series) || series < -1 || series>=head.length || series===x || series===y) throw new Error('分组列须与两个数值列不同。');
    const groups=new Map();
    rows.forEach((r,i)=>{
      if(!numeric(r[x]) || !numeric(r[y])) throw new Error(`第 ${i+1} 条数据的横轴或纵轴含空值或非数值，单位请填在单位栏。`);
      const name=series<0?'全部观测':r[series];
      if(!name) throw new Error(`第 ${i+1} 条数据缺少组名。`);
      if(name.length>160) throw new Error(`第 ${i+1} 条数据的组名过长，最多 160 个字符。`);
      if(!groups.has(name)){
        if(groups.size>=limits.groups) throw new Error('每张图最多支持 30 个分组，请按图版拆分。');
        groups.set(name,[]);
      }
      groups.get(name).push([Number(r[x]),Number(r[y])]);
    });
    const list=Array.from(groups,([name,points])=>{
      points.sort((a,b)=>a[0]-b[0]);
      return {name,points,repeat:points.some((p,i)=>i>0 && p[0]===points[i-1][0])};
    });
    // Keep numbers in a drawable range while preserving the imported precision in the CSV.
    const xs=list.flatMap(g=>g.points.map(p=>p[0])),ys=list.flatMap(g=>g.points.map(p=>p[1]));
    for(const values of [xs,ys]){
      const min=Math.min(...values), max=Math.max(...values);
      if(!Number.isFinite(max-min) || Math.max(Math.abs(min),Math.abs(max))>1e290) throw new Error('数值超出可绘制的坐标范围，请转换单位后再导入。');
    }
    return {xLabel:head[x], yLabel:head[y], list, count:rows.length};
  }
  function sourceText(){return api.formatBinding?.(sourceKey()) || '';}
  const sourceDisplay=()=>api.getBinding(sourceKey())?sourceText():'来源待关联';
  function origin(name) {
    const v=chart.originByGroup.find(p=>Array.isArray(p)&&p[0]===name)?.[1];
    return origins.includes(v)?v:origins[0];
  }
  function caption(includeSource=true){
    if(!current) return '';
    const portions=[chart.cell.trim() && '样本 '+chart.cell.trim(),chart.time.trim() && '观测时间 '+chart.time.trim(),chart.metric.trim() && '指标 '+chart.metric.trim(),chart.applied.file && '数据文件 '+chart.applied.file].filter(Boolean);
    portions.push(current.count+' 个观测，'+current.list.length+' 组');
    if(current.list.some(g=>g.repeat)) portions.push('同组出现重复横轴值时逐点显示');
    if(includeSource) portions.push(sourceDisplay());
    return portions.join(' · ');
  }
  function fmt(n){ if(Object.is(n,-0)||n===0) return '0'; return String(Number(n.toPrecision(5))); }
  function clipped(s,max){const a=Array.from(s);return a.length>max?a.slice(0,max-1).join('')+'…':s;}
  function lines(s,max) {
    const result=[];let width=0,line='';
    for(const c of Array.from(s)) {
      const w=/[\u0020-\u007e]/.test(c)?1:2;
      if(width+w>max || c==='\n'){result.push(line);line='';width=0;}
      if(c!=='\n'){line+=c;width+=w;}
    }
    if(line)result.push(line);
    return result;
  }
  function marker(x,y,i,r=4) {
    x=Number(x.toFixed(2));y=Number(y.toFixed(2));
    const shape=shapes[Math.floor(i/colors.length)%shapes.length];
    if(shape==='square') return `<rect x="${x-r}" y="${y-r}" width="${r*2}" height="${r*2}"/>`;
    if(shape==='triangle') return `<path d="M ${x} ${y-r-1} l ${r+1} ${2*r+1} h ${-2*r-2} z"/>`;
    if(shape==='diamond') return `<path d="M ${x} ${y-r-1} l ${r+1} ${r+1} ${-r-1} ${r+1} ${-r-1} ${-r-1} z"/>`;
    return `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  }
  function svg(includeSource=true){
    if(!current) return '';
    const {list,xLabel,yLabel}=current;
    const xs=list.flatMap(g=>g.points.map(p=>p[0])),ys=list.flatMap(g=>g.points.map(p=>p[1]));
    function scale(vals,a,b){
      const min=Math.min(...vals), max=Math.max(...vals);
      const at=n=>max===min?(a+b)/2:a+(n-min)/(max-min)*(b-a);
      const ticks=max===min?[min]:Array.from({length:5},(_,j)=>min+(max-min)*(j/4));
      return {at,ticks};
    }
    const font='system-ui, sans-serif';
    const text=(x,y,t,extra='')=>`<text x="${x}" y="${y}" ${extra}>${escape(t)}</text>`;
    const fullTitle=chartTitle(), titleLines=lines(fullTitle,70);
    const xName=xLabel+(chart.xUnit?' ('+chart.xUnit+')':''), yName=yLabel+(chart.yUnit?' ('+chart.yUnit+')':'');
    const yLines=lines(yName,86), xLines=lines(xName,68);
    const top=60+titleLines.length*24+yLines.length*17,bottom=top+256,left=100,right=692;
    const X=scale(xs,left+7,right-7),Y=scale(ys,bottom-7,top+7);
    const out=[`<title>${escape(fullTitle)}</title>`,`<desc>${escape(caption(includeSource))}</desc>`];
    out.push(`<g fill="#312d2b" font-family="${font}">`);
    titleLines.forEach((s,i)=>out.push(text(28,36+i*24,s,'font-size="20" font-weight="650"')));
    yLines.forEach((s,i)=>out.push(text(left,top-13-17*(yLines.length-i-1),s,'font-size="13"')));
    Y.ticks.forEach(n=>{const y=Y.at(n);out.push(`<path d="M${left} ${y}H${right}" stroke="#e7e1d9" fill="none"/>`,text(left-9,y+4,fmt(n),'text-anchor="end" font-size="12"'));});
    X.ticks.forEach(n=>{const x=X.at(n);out.push(`<path d="M${x} ${bottom}v5" stroke="#73675d" fill="none"/>`,text(x,bottom+20,fmt(n),'text-anchor="middle" font-size="12"'));});
    out.push(`<path d="M${left} ${top}V${bottom}H${right}" fill="none" stroke="#73675d"/>`);
    xLines.forEach((s,i)=>out.push(text((left+right)/2,bottom+41+i*17,s,'text-anchor="middle" font-size="13"')));
    let ly = bottom + 66 + (xLines.length-1)*17;
    list.forEach((g,i)=>{
      const color=colors[i%colors.length];
      const pts=g.points.map(p=>[X.at(p[0]),Y.at(p[1])]);
      if(!g.repeat && pts.length>1) out.push(`<polyline points="${pts.map(p=>p.map(v=>v.toFixed(2)).join(',')).join(' ')}" stroke="${color}" stroke-width="2" fill="none"/>`);
      out.push(`<g fill="${color}" stroke="white" stroke-width=".65">`,...pts.map(p=>marker(p[0],p[1],i,3.6)),'</g>');
      out.push(`<g fill="${color}">${marker(39,ly-4,i,4.5)}</g>`);
      const nameLines=lines(g.name+' · '+origin(g.name),85);
      nameLines.forEach((s,j)=>out.push(text(51,ly+j*17,s,'font-size="13"')));
      ly+=nameLines.length*17+4;
    });
    const captionLines=lines(caption(includeSource),93);ly+=7;
    captionLines.forEach((s,i)=>out.push(text(28,ly+i*17,s,'fill="#605750" font-size="12"')));
    const height=ly+captionLines.length*17+14;
    return `<svg xmlns="${ns}" viewBox="0 0 730 ${height}" width="730" height="${height}" role="img" aria-label="${escape(fullTitle)}"><rect width="730" height="${height}" fill="white"/>${out.join('')}</g></svg>`;
  }
  function renderImage(){
    const exported=svg(),box=field('preview');
    if(exported) box.innerHTML=exported;
    else { const el=document.createElement('p'); el.className='wbc-empty'; el.textContent='读取表头，选择数据列并应用后，图将在这里显示。'; box.replaceChildren(el);}
    field('caption').textContent=caption(); field('svg').disabled=!current;field('csv').disabled=!current;
  }
  function renderOrigins(){
    const box=field('origins');box.replaceChildren();
    if(!current) return;
    for(const g of current.list){
      const row=document.createElement('label');row.className='wbc-origin';
      const span=document.createElement('span');span.textContent=g.name+' · 取值来源';
      const choice=document.createElement('select');makeOptions(choice,origins.map(v=>[v,v]),origin(g.name));
      choice.addEventListener('change',()=>{
        chart.originByGroup=chart.originByGroup.filter(p=>p[0]!==g.name);chart.originByGroup.push([g.name,choice.value]);save();renderImage();
      });
      row.append(span,choice);box.append(row);
    }
  }
  function populateTable(axes=null){
    const opts=table ? table.head.map((v,i)=>[i,clipped(v,65)]) : [];
    const numericCols=table ? opts.filter(([i])=>table.rows.slice(0,40).every(r=>numeric(r[i]))).map(o=>o[0]) : [];
    const x=axes?.x ?? numericCols[0] ?? 0, y=axes?.y ?? numericCols[1] ?? (x===0?1:0);
    const nonnumeric=opts.filter(([i])=>i!==x && i!==y && !numericCols.includes(i));
    const groupDefault=nonnumeric.length===1 && /^(group|series|condition|组|组别|分组|条件)$/i.test(table.head[nonnumeric[0][0]]) ? nonnumeric[0][0] : -1;
    makeOptions(field('x'),opts,x);makeOptions(field('y'),opts,y);
    makeOptions(field('series'),[[-1,'无分组'],...opts],axes?.series ?? groupDefault);
    ['x','y','series','plot'].forEach(n=>field(n).disabled=!table);
  }
  function readTable(){
    try {
      table=parse(chart.raw);lastSource=chart.raw;
      populateTable(chart.applied?.raw===chart.raw ? chart.applied : null);
      status(`已读取 ${table.head.length} 列、${table.rows.length} 行。选择列后应用。`);
    } catch (e) {
      table=null;lastSource=null;populateTable();status(e.message,true);
    }
  }
  function applyData(){
    if(!table || lastSource!==chart.raw){status('数据文本已变更，请先读取表头。',true);return;}
    const axes={x:Number(field('x').value),y:Number(field('y').value),series:Number(field('series').value)};
    try{
      const result=derive(table,axes);
      current=result;chart.applied={raw:chart.raw,file:chart.file,...axes};
      save();renderOrigins();renderImage();status(`已绘制 ${result.count} 个观测、${result.list.length} 组。`);
    } catch(e){status(e.message+' 预览保留上次已应用的数据。',true);}
  }
  function show(){
    collection.active=chart.id;
    pickChartMenu();
    for(const k of meta) field(k).value=chart[k]||'';
    field('raw').value=chart.raw;field('file').value='';
    current=null;table=null;lastSource=null;let message='',error=false;
    try {
      if(chart.applied) current=derive(parse(chart.applied.raw),chart.applied);
      if(chart.raw) {table=parse(chart.raw);lastSource=chart.raw;}
      if(current) message=chart.raw===chart.applied.raw? '已恢复上次绘图。':'数据文本有尚未应用的修改。';
    } catch(e){message=e.message;error=true;}
    populateTable(chart.applied?.raw===chart.raw?chart.applied:null);
    status(message,error);renderOrigins();renderImage();
    field('binding').replaceChildren();api.pickBinding(field('binding'),sourceKey());
  }
  function blobDownload(data,type,ext) {
    const url=URL.createObjectURL(new Blob([data],{type}));
    const a=document.createElement('a');
    a.href=url;a.download=(chartTitle().replace(/[\\/:*?"<>|]/g,'_').slice(0,80) || '曲线图')+'.'+ext;
    document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  function csv(){
    if(!current)return '';
    const parsed=parse(chart.applied.raw);
    const q=value=>{
      const raw=String(value??'');
      const literal=!numeric(raw) && /^[\s]*[=+@-]/.test(raw) ? "'"+raw : raw;
      return '"'+literal.replace(/"/g,'""')+'"';
    };
    const {x,y,series}=chart.applied;
    const rows=[['分组',parsed.head[x],parsed.head[y],'取值来源','横轴单位','纵轴单位','细胞类型 / 样本','观测时间','测量指标','引文及核查状态']];
    for(const r of parsed.rows){const name=series<0?'全部观测':r[series];rows.push([name,r[x],r[y],origin(name),chart.xUnit,chart.yUnit,chart.cell,chart.time,chart.metric,sourceDisplay()]);}
    return '\uFEFF'+rows.map(r=>r.map(q).join(',')).join('\r\n');
  }
  for(const key of meta) field(key).addEventListener('input',()=>{
    chart[key]=field(key).value;if(key==='title')pickChartMenu();scheduleSave();renderImage();
  });
  field('raw').addEventListener('input',()=>{
    chart.raw=field('raw').value;chart.file='';table=null;lastSource=null;populateTable();scheduleSave();status('修改已暂存，请重新读取表头并应用。');
  });
  field('file').addEventListener('change',async e=>{
    const f=e.target.files[0], original=chart; if(!f)return;
    try {
      if(f.size>limits.chars*4) throw new Error('文件过大，请按图版拆分后导入。');
      const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
      if(original!==chart) return;
      if(text.length>limits.chars)throw new Error('数据过大，每张图最多接收 70 万字符。');
      chart.raw=text;chart.file=f.name;field('raw').value=text;save();readTable();
    } catch(e){if(original===chart)status(e instanceof TypeError?'无法读取 UTF-8 文件，请转换编码后再导入。':e.message,true);}
    finally{if(original===chart)field('file').value='';}
  });
  field('read').addEventListener('click',readTable); field('plot').addEventListener('click',applyData);
  field('svg').addEventListener('click',()=>current && blobDownload(svg(),'image/svg+xml;charset=utf-8','svg'));
  field('csv').addEventListener('click',()=>current && blobDownload(csv(),'text/csv;charset=utf-8','csv'));
  field('new').addEventListener('click',()=>{chart=freshChart();collection.charts.push(chart);show();save();field('title').focus();});
  field('charts').addEventListener('change',()=>{ chart=collection.charts.find(c=>c.id===field('charts').value) || chart; show();save(); });
  window.addEventListener('pagehide',()=>{if(saveTimer)save();});
  window.addEventListener('wb-evidence-changed',renderImage);
  show();if(readIssue)field('save').textContent=readIssue;
  api.registerPanel({id:'curve',title:'浓度–响应曲线',svg:()=>svg(false),caption:()=>caption(false),sourceKeys:()=>current?[sourceKey()]:[]});
}
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',mountCurveEditor,{once:true});
else mountCurveEditor();
})();