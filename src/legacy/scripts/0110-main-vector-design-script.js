(() => {
 'use strict';
 const records=JSON.parse(document.getElementById('mechanism-data').textContent);
 const ns='http://www.w3.org/2000/svg';
 let serial=0;
 const node=(tag,attrs={},value)=>{const e=document.createElementNS(ns,tag);for(const[k,v]of Object.entries(attrs))e.setAttribute(k,v);if(value!==undefined)e.textContent=value;return e;};
 const el=(tag,cls,value)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(value!==undefined)e.textContent=value;return e;};
 function label(svg,x,y,text,size=14,color='#000',anchor='start'){
  svg.append(node('text',{x,y,'font-size':size+2,fill:color,'text-anchor':anchor},text));
 }
 function block(svg,x,y,w,title,color,unknown=false,kind='region'){
  const group=node('g',{class:'main-vector-feature',tabindex:0,role:'button','aria-label':title});
  const attrs={fill:color,stroke:unknown?'#9d8e7d':'#70867b','stroke-width':1.2,'stroke-dasharray':unknown?'5 3':'none'};
  if(kind==='cds')group.append(node('rect',{...attrs,x,y,width:w,height:44,rx:2}));
  else group.append(node('rect',{...attrs,x,y,width:w,height:44,rx:kind==='domain'?0:3}));
  const text=node('text',{x:x+w/2,y:y+27,'font-size':w<65?12:16,'text-anchor':'middle',fill:'#000','font-style':kind==='cds'||kind==='domain'?'italic':'normal'},title);
  if(w<65){text.setAttribute('textLength',Math.max(25,w-8));text.setAttribute('lengthAdjust','spacingAndGlyphs');}
  group.append(text);
  group.append(node('title',{},title+(unknown?' · 待核验':'')));
  svg.append(group);return group;
 }
 function promoter(svg,x,y,name,unknown){
  svg.append(node('path',{d:`M${x} ${y}V${y-52}`,fill:'none',stroke:'#426b58','stroke-width':2,'stroke-dasharray':unknown?'5 3':'none'}));
  label(svg,x-10,y-67,name,13);
 }
 function terminator(svg,x,y,name,unknown){
  svg.append(node('path',{d:`M${x} ${y}V${y-44}M${x-15} ${y-44}H${x+15}`,stroke:'#56615a','stroke-width':2,fill:'none','stroke-dasharray':unknown?'4 3':'none'}));
  label(svg,x,y+37,name,12,'#586259','middle');
 }
 function cassette(record){
  const layer=record.designLayer,sheet=record.designSheet;
  if(record.routeId==='erk_fire')return [{name:'原型表达区',prom:'5′ LTR 内启动子',ltr:true,domains:[['NLS','tag'],['HSV-tk','domain'],['FRA1 PEST','domain']],report:true,term:'3′ LTR 内 pA',known:true}];
  if(record.routeId==='erk_fire_ycd')return [{name:'原型表达区',prom:'5′ LTR 内启动子',ltr:true,domains:[['yCD','domain'],['FRA1 PEST','domain']],term:'3′ LTR 内 pA',known:true}];
  if(sheet.drug==='dnv')return [
   {name:'候选执行单元 · 参考 PG1',prom:'hCMV · PG1 参考',domains:[['nGSDME','domain'],['TEV 切点','cut'],['cGSDME','domain']],term:'pA · 版本待核验',unknown:true},
   {name:'药物感知支路 A · 拓扑待核验',prom:'启动子待核验',domains:[['感知模块 / N-TEVp','domain']],term:'pA 待核验',unknown:true},
   {name:'药物感知支路 B · 拓扑待核验',prom:'启动子待核验',domains:[['感知模块 / C-TEVp','domain']],term:'pA 待核验',unknown:true}
  ];
  if(layer==='dual')return [
   {name:'候选输入单元 A',cis:'输入 A 的 RE · 拷贝数待定',prom:'核心启动子待定',domains:[['信号转换 A · 待定','domain']],term:'pA 待定',unknown:true},
   {name:'候选输入单元 B',cis:'输入 B 的 RE · 拷贝数待定',prom:'核心启动子待定',domains:[['信号转换 B · 待定','domain']],term:'pA 待定',unknown:true},
   {name:'候选输出单元 · 合并接口待定',prom:'输出启动子待定',domains:[['HSV-tk','domain']],term:'pA 待定',unknown:true}
  ];
  return [{name:'候选表达单元',cis:layer==='response'?'通路 RE · 拷贝数待核验':null,prom:layer==='rna'?'转录启动子待核验':'核心启动子待定',
   pre:layer==='rna'?'蛋白响应剪接区':layer==='translation'?'5′ TOP / UTR':null,
   domains:[['HSV-tk','domain']],term:'pA · 类型待核验',unknown:true}];
 }
 function mainFigure(record){
  const units=cassette(record);
  const slug='main-vector-'+record.id+'-'+serial++;
  const height=250+units.length*210;
  const svg=node('svg',{viewBox:'0 0 1440 '+height,role:'img','aria-labelledby':slug+'-title '+slug+'-desc'});
  svg.dataset.arrow=slug+'-arrow';
  svg.append(node('title',{id:slug+'-title'},record.title+' · 线性载体设计主图'),
   node('desc',{id:slug+'-desc'},'局部线性展开图。上方箭头约定参考链的阅读方向，各核酸元件的实际链向待核实。'));
  const defs=node('defs'),mark=node('marker',{id:svg.dataset.arrow,viewBox:'0 0 8 8',refX:7,refY:4,markerWidth:6,markerHeight:6,orient:'auto'});
  mark.append(node('path',{d:'M0 0L8 4L0 8Z',fill:'#527763'}));defs.append(mark);svg.append(defs);
  svg.append(node('rect',{x:0,y:0,width:1440,height,fill:'#fffdfa'}));
  label(svg,32,32,'参考链阅读方向  5′ → 3′（图示约定）',13);
  label(svg,1408,32,record.evidence,12,'#6b655e','end');
  label(svg,32,58,record.routeId==='erk_fire' ? 'Day 图 3A 显示 HSVtk 与 FRA1 PEST 融合。交界处是否含额外连接肽尚未核实。' : '图中线条表示排列或功能关系。候选构建的实物证据须按具体来源核实。',12,'#6b655e');
  units.forEach((unit,i)=>{
   const y=180+i*210;
   label(svg,32,y-85,unit.name,14);
   svg.append(node('path',{d:`M28 ${y+10}L39 ${y-10}M39 ${y+10}L50 ${y-10}M1390 ${y+10}L1401 ${y-10}M1401 ${y+10}L1412 ${y-10}`,stroke:'#6b7d70','stroke-width':1.7}));
   svg.append(node('line',{x1:52,x2:1390,y1:y,y2:y,stroke:'#6d7f73','stroke-width':2}));
   label(svg,53,y+62,'局部视图',12,'#6b655e');label(svg,1380,y+62,'元件链向待核实',12,'#6b655e','end');
   if(unit.ltr){
    block(svg,68,y-22,104,'5′ LTR','#e9e4dc');
    block(svg,1260,y-22,110,'3′ LTR','#e9e4dc');
   }else{
    label(svg,70,y+38,'边界待定',12,'#85735b');
    label(svg,1270,y+38,'边界待定',12,'#85735b');
   }
   if(unit.cis){
    for(let n=0;n<3;n++)block(svg,190+n*21,y-12,16,'','#e3ece5',true);
    label(svg,188,y+43,unit.cis,12);
   }
   promoter(svg,unit.ltr?120:unit.cis?306:235,y,unit.prom,Boolean(unit.unknown));
   let x=405;
   if(unit.pre){block(svg,x,y-22,170,unit.pre,'#e5e8f1',true);x+=188;}
   const domainWidth=unit.domains.length>3?130:unit.domains.length>1?190:310;
   const cdsStart=x;
   unit.domains.forEach(([name,type],j)=>{
    const narrow=type==='link'?54:type==='cut'?78:type==='tag'?66:domainWidth;
    block(svg,x,y-22,narrow,name,type==='link'?'#dedbd5':type==='cut'?'#ead9d2':j%2?'#dce9e0':'#e2e9f1',
     Boolean(unit.unknown)||type==='link',j===unit.domains.length-1?'cds':'domain');
    if(type==='cut')svg.append(node('path',{d:`M${x+narrow/2} ${y-38}V${y+32}`,stroke:'#a76052','stroke-width':1.6,'stroke-dasharray':'4 3'}));
    x+=narrow;
   });
   label(svg,cdsStart,y-37,unit.domains.length>1?'融合蛋白结构域 · N → C':'CDS',12);
   label(svg,x-8,y+60,'STOP · 密码子待核验',12,'#786e61','end');
   if(unit.report){
    block(svg,x+18,y-22,75,'IRES','#eee6d8',false);x+=103;
    block(svg,x,y-22,118,'EGFP','#dce9e0',false,'cds');
   }
   terminator(svg,unit.ltr?1315:1200,y,unit.term,Boolean(unit.unknown));
   if(i<units.length-1){
    svg.append(node('rect',{x:680,y:y+85,width:220,height:38,fill:'#f2ece3',stroke:'#9b8c76','stroke-dasharray':'5 3'}));
    svg.append(node('rect',{x:685,y:y+90,width:210,height:28,fill:'none',stroke:'#9b8c76','stroke-dasharray':'5 3'}));
    label(svg,790,y+110,'表达单元间的关系待核',13,'#74654f','middle');
   }
  });
  const base=units.length*210+60;
  label(svg,32,base+12,'动态调控与输出许可',14);
  const trigger=record.designSheet.trigger;
  svg.append(node('path',{d:`M40 ${base+47}L49 ${base+41}L58 ${base+47}V${base+59}L49 ${base+65}L40 ${base+59}Z`,fill:'#f0d8c8',stroke:'#9c7157'}));
  label(svg,76,base+58,trigger,13);
  svg.append(node('path',{d:`M330 ${base+52}H380`,stroke:'#527763','stroke-width':1.5,'marker-end':'url(#'+svg.dataset.arrow+')'}));
  block(svg,392,base+30,240,record.designSheet.drug==='dnv'?'TEVp → GSDME 切割':'执行端／前药转化','#e4ece4',record.evidence.includes('E1')||record.evidence.includes('E0'));
  label(svg,32,base+112,record.designSheet.condition+' ∧ 外部许可 ∧ 构建 C → '+record.truth.label,13);
  label(svg,32,base+139,'极性、输入组合和完整真值表见本条目逻辑区。U6/T6 参考支路见下方展开区。',12,'#6b655e');
  const tableX=900,ty=base+8;
  svg.append(node('rect',{x:880,y:ty-22,width:490,height:142,fill:'none',stroke:'#c9cec4'}));
  ['状态许可','外部输入','工程输出 C=1'].forEach((title,i)=>label(svg,900+i*145,ty,title,13));
  [['0','0','OFF'],['0','1','OFF'],['1','0','OFF'],['1','1','ON']].forEach((row,i)=>{
   row.forEach((value,j)=>label(svg,900+j*145,ty+26+i*23,value,13));
  });
  return svg;
 }
 function upgrade(record){
  if(!record?.designSheet)return;
  const panel=[...document.querySelectorAll('#mechanism-root .md-panel')].find(p=>p.querySelector('h3')?.textContent.includes('载体结构与序列完整性'));
  if(!panel||panel.dataset.mainFigure)return;
  panel.dataset.mainFigure='true';
  const old=panel.querySelector('.md-dna-track');
  const wrap=el('div','main-vector-scroll');wrap.append(mainFigure(record));old?.replaceWith(wrap);panel.dispatchEvent(new Event('wb-record-figure-ready'));
  const note=el('p','md-design-note','此图汇总元件的功能关系。来源未提供的交界序列、元件边界及不同表达单元之间的结构关系均待核实。');
  if(record.routeId==='erk_fire'){
   note.textContent='Day 等在图 1、图 3A 和补表 S1 中报告了 HSVtk 与 FRA1 PEST 的融合。原图未单列连接肽，成品交界处的具体序列尚未核实。';
   const source=document.createElement('a');
   source.href='https://pmc.ncbi.nlm.nih.gov/articles/PMC8058433/#fig3';
   source.textContent='原文图 3A';
   source.target='_blank';source.rel='noopener noreferrer';
   note.append(' ',source);
  }
  note.append(document.createTextNode(' 核酸元件的链向须按同一版本原图或序列注释逐项核对。闭合环状分子没有自由末端，图中左右边界表示局部视图范围。蛋白质方向用 N／C 端表示。'));wrap.after(note);
  // Full reference sequences and bacterial propagation annotations belong to Supplementary.
  for(const details of panel.querySelectorAll('.vd-supplement > details.md-termination')){
   const summary=details.querySelector('summary');
   if(summary&&!summary.textContent.startsWith('Supplementary'))summary.prepend('Supplementary · ');
  }
  const inspector=el('p','main-vector-inspector','点选图中区段可查看标注。当前台账未逐项登记链向。');
  wrap.after(inspector);
  for(const feature of wrap.querySelectorAll('.main-vector-feature')){
   const show=()=>{inspector.textContent=feature.getAttribute('aria-label')+'。请在原图或同版本记录核对该标注；核酸区段需另查所在链，蛋白结构域按 N／C 端阅读。';};
   feature.addEventListener('click',show);feature.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();show();}});
  }
 }
 const original=window.renderMechanisms;
 window.renderMechanisms=function(id){const out=original.apply(this,arguments);upgrade(records.find(r=>r.id===id));return out;};
 const id=location.hash.match(/^#mechanisms\/([^/]+)/)?.[1];if(id)upgrade(records.find(r=>r.id===id));
})();
