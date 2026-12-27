(() => {
 'use strict';
 const records=JSON.parse(document.getElementById('mechanism-data').textContent);
 const ns='http://www.w3.org/2000/svg';
 const colors={drug:'#9a6028',input:'#376c8b',sensor:'#28746a',control:'#5e6479',effector:'#a04456',report:'#4c667d',unknown:'#756149'};
 const html=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
 const svgNode=(tag,attrs={},text)=>{const e=document.createElementNS(ns,tag);for(const [k,v]of Object.entries(attrs))e.setAttribute(k,v);if(text!==undefined)e.textContent=text;return e;};
 function lines(value,max=14){
  const result=[];let current='',size=0;
  for(const char of value){const n=char.charCodeAt(0)>255?1:.55;if(size+n>max){result.push(current);current='';size=0;}current+=char;size+=n;}
  if(current)result.push(current);return result;
 }
 function icon(tone,x,y,color){
  const g=svgNode('g',{transform:'translate('+x+' '+y+')',stroke:color,'stroke-width':1.8,fill:'none'});
  if(tone==='drug')g.append(svgNode('path',{d:'M0 -10L9 -5V5L0 10L-9 5V-5Z'}),svgNode('circle',{cx:0,cy:0,r:2}));
  else if(tone==='control')g.append(svgNode('path',{d:'M-9 -12C13 -6 -13 6 9 12M9 -12C-13 -6 13 6 -9 12M-7 -8H7M-5 0H5M-7 8H7'}));
  else if(tone==='report')g.append(svgNode('path',{d:'M-11 -10V10H12M-7 5L-2 0L3 3L10 -7'}));
  else if(tone==='input')g.append(svgNode('path',{d:'M-12 1H-7L-3 -8L1 9L6 -3L9 1H13'}));
  else g.append(svgNode('path',{d:'M-11 -2C-15 -12 -2 -14 2 -8C13 -12 17 -1 9 4C12 15 -2 15 -5 8C-14 10 -16 2 -11 -2Z'}));
  return g;
 }
 let serial=0;
 function makeFigure(record,lane,position,inspector){
  const parts=lane.nodes.map(id=>record.parts.find(p=>p.id===id)).filter(Boolean);
  const slug='sci-'+record.id+'-'+position+'-'+serial++;
  const width=Math.max(720,parts.length*256+48);
  const maxLines=Math.max(...parts.map(p=>lines(p.label).length),1);
  const height=Math.max(240,176+maxLines*22);
  const svg=svgNode('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-labelledby':slug+'-title '+slug+'-desc'});
  svg.append(svgNode('title',{id:slug+'-title'},record.title+' · '+lane.label),
   svgNode('desc',{id:slug+'-desc'},lane.mode==='mechanism'?'按台账列出的作用顺序展示各元件，证据范围见图下注释。':(lane.mode==='layout'?'展示已登记的相对排列。各核酸元件的实际链向待核实。':'按功能列出组成。核酸元件的顺序、坐标及链向待核实。')));
  svg.style.minWidth=width+'px';
  const defs=svgNode('defs'),marker=svgNode('marker',{id:slug+'-arrow',viewBox:'0 0 8 8',refX:7,refY:4,markerWidth:6,markerHeight:6,orient:'auto'});
  marker.append(svgNode('path',{d:'M0 0L8 4L0 8Z',fill:'#596b79'}));defs.append(marker);svg.append(defs);
  svg.append(svgNode('rect',{x:0,y:0,width,height,fill:'#fafcfc'}));
  const candidate=parts.some(p=>p.tone==='unknown')||/候选|待验证/.test(lane.label);
  if(lane.mode==='mechanism'){
   for(let i=0;i<parts.length-1;i++){
    svg.append(svgNode('path',{d:'M'+(248+i*256)+' 116H'+(280+i*256),stroke:'#596b79','stroke-width':1.8,fill:'none','marker-end':'url(#'+slug+'-arrow)','stroke-dasharray':candidate?'5 4':'none'}));
   }
  }
  parts.forEach((p,i)=>{
   const x=32+i*256,color=colors[p.tone]||colors.control;
   const g=svgNode('g',{role:'button',tabindex:0,'aria-label':p.label+'。'+p.role,'data-scientific-part':p.id,class:'scientific-node'});
   g.append(svgNode('rect',{x,y:64,width:216,height:height-112,rx:8,fill:'#fff',stroke:color,'stroke-width':1.3}));
   g.append(icon(p.tone,x+24,88,color));
   g.append(svgNode('text',{x:x+45,y:93,'font-size':12,fill:p.tone==='sensor'?'#000':color},p.role));
   lines(p.label).forEach((line,j)=>g.append(svgNode('text',{x:x+16,y:127+j*22,'font-size':16,'font-weight':600,fill:'#202c3b'},line)));
   const activate=()=>{inspector.replaceChildren(html('strong','',p.label+' · '+p.role),html('p','',p.detail));if(p.source){const link=html('a','','元件来源 ↗');link.href=p.source;link.target='_blank';link.rel='noopener';inspector.append(link);}};
   g.addEventListener('click',activate);g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate();}});
   svg.append(g);
  });
  svg.append(svgNode('text',{x:32,y:30,'font-size':14,'font-weight':600,fill:'#334c5c'},lane.label));
  const foot=lane.mode==='mechanism'?(candidate?'虚线 · 候选功能关系':'箭头 · 作用顺序'):(lane.mode==='layout'?'元件相对顺序 · 核酸链向待核实':'元件按功能列出 · 位置及核酸链向待核实');
  svg.append(svgNode('text',{x:32,y:height-16,'font-size':12,fill:'#536275'},foot));
  const wrap=html('div','scientific-scroll');wrap.append(svg);return wrap;
 }
 function figurePanel(record){
  const panel=html('section','md-panel scientific-panel');
  panel.append(html('h3','','科研机制图'),html('p','md-design-note',record.evidence+' · '+record.scope));
  const inspector=html('div','scientific-inspector','点击图中的元件，查看具体作用与来源。');
  const used=new Set(record.lanes.flatMap(l=>l.nodes));
  const extra=record.parts.filter(p=>!used.has(p.id));
  const lanes=[...record.lanes];
  if(extra.length)lanes.push({label:'其他已登记元件',mode:'inventory',nodes:extra.map(p=>p.id)});
  lanes.forEach((lane,i)=>panel.append(makeFigure(record,lane,i,inspector)));
  panel.append(inspector);
  const sourceList=html('div','research-link-list');
  for(const source of record.sources||[]){const a=html('a','',source.label+' ↗');a.href=source.url;a.target='_blank';a.rel='noopener';sourceList.append(a);}
  panel.append(sourceList);
  return panel;
 }
 const original=window.renderMechanisms;
 window.renderMechanisms=function(id){
  const result=original.apply(this,arguments);
  const record=records.find(r=>r.id===id),root=document.getElementById('mechanism-root');
  if(record&&!root.querySelector('.scientific-panel')){
   const figure=figurePanel(record);
   const anchor=root.querySelector('.research-connections')||root.querySelector('.md-heading');
   anchor?.after(figure);
  }
  return result;
 };
 const gallery=document.getElementById('scientific-gallery');
 for(const record of records){
  const card=html('details','card scientific-gallery-card');
  card.dataset.kind=record.kind;card.dataset.search=window.WBCatalogMatch.normalize([record.id,record.title,record.group].join(' '));
  card.append(html('summary','',record.title),html('p','small muted',record.kind+' · '+record.evidence));
  const a=html('a','','打开完整机制与载体元件 →');a.href='#mechanisms/'+record.id+'/figure';card.append(a);
  card.addEventListener('toggle',()=>{if(card.open&&!card.querySelector('.scientific-panel'))card.append(figurePanel(record));});
  gallery.append(card);
 }
 const query=document.getElementById('scientific-query'),kind=document.getElementById('scientific-kind');
 function filter(){
  const request=window.WBCatalogMatch.compile(query.value);
  for(const card of gallery.children)card.hidden=(kind.value&&card.dataset.kind!==kind.value)||!request.matches(card.dataset.search);
  document.getElementById('scientific-count').textContent=[...gallery.children].filter(c=>!c.hidden).length+' / '+records.length+' 项';
 }
 query.addEventListener('input',filter);kind.addEventListener('change',filter);filter();
 for(const [i,card]of [...document.querySelectorAll('.coupling-card')].entries()){
  const flow=[...card.querySelectorAll('.coupling-flow li')].map(n=>n.textContent);
  if(!flow.length)continue;
  const record={id:'coupling-C'+(i+1),title:card.querySelector('h3').textContent,parts:flow.map((label,j)=>({id:'stage'+j,label,role:'机制步骤',tone:j===0?'input':j===flow.length-1?'report':'sensor',detail:card.querySelector('p')?.textContent||''}))};
  const inspector=html('p','scientific-inspector','机制范围和证据见本条目原研究说明。');
  card.append(inspector);
  card.querySelector('.coupling-flow').replaceWith(makeFigure(record,{label:'扩展接口 · 原研究机制',mode:'mechanism',nodes:record.parts.map(p=>p.id)},0,inspector));
 }
 function sync(){
  const [section,id,view]=location.hash.slice(1).split('/');
  if(section==='mechanisms'&&id){
   if(!document.querySelector('.scientific-panel'))window.renderMechanisms(id);
   if(view==='figure')window.WBViewMotion.queue(document.querySelector('.scientific-panel'));
  }
 }
 addEventListener('hashchange',sync);sync();
})();
