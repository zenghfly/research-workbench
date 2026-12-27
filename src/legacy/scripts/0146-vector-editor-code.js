
(() => {
  'use strict';
  const ns = 'http://www.w3.org/2000/svg';
  const font = 'Microsoft YaHei, Noto Sans SC, SimHei, sans-serif';
  const neutral = '#363b3c';
  const shapeNames = {
    line:'线形骨架', ring:'环形骨架', start:'起始标记', arrow:'方向区段', end:'终止标记',
    region:'矩形区段', site:'位置标记', protein:'蛋白图形', chemical:'小分子图形',
    module:'模块边界', text:'文本注释', ellipsis:'省略标记'
  };
  const edgeNames = {
    line:'连线', stimulate:'促进', inhibit:'抑制', control:'调控', produce:'产生', maps:'映射'
  };
  const paper = color => /^(#(?:[0-9a-f]{3}|[0-9a-f]{6})|transparent|none)$/i.test(color) ? color : '';
  const clamp = (value,min,max) => Math.min(max,Math.max(min,value));
  const degrees = radians => radians * 180 / Math.PI;
  const radians = angle => angle * Math.PI / 180;
  const point = (x,y) => ({x,y});
  const plus = (p,q) => point(p.x+q.x,p.y+q.y);
  const minus = (p,q) => point(p.x-q.x,p.y-q.y);
  const scale = (p,k) => point(p.x*k,p.y*k);
  const cross = (p,q) => p.x*q.y-p.y*q.x;
  const coord = p => p.x.toFixed(3)+' '+p.y.toFixed(3);
  const normal = p => {
    const len = Math.hypot(p.x,p.y)||1;
    return point(-p.y/len,p.x/len);
  };
  let measure;

  function tag(container,name,attrs={},value) {
    const child = document.createElementNS(ns,name);
    for (const [key,content] of Object.entries(attrs)) child.setAttribute(key,content);
    if (value !== undefined) child.textContent = value;
    if (container) container.append(child);
    return child;
  }
  function polyline(container,d,attrs={}) {
    return tag(container,'path',{d,fill:'none',...attrs});
  }
  function wrap(value,width,size) {
    measure ||= document.createElement('canvas').getContext('2d');
    measure.font = size+'px '+font;
    return String(value||'').split(/\r?\n/).flatMap(line=>{
      const rows=[];
      let row='';
      for (const char of line) {
        if (row && measure.measureText(row+char).width>width) {
          rows.push(row.trimEnd());
          row='';
        }
        row += char;
      }
      return [...rows,row.trimEnd()];
    });
  }
  function text(container,lines,x,y,options={}) {
    const {anchor='start',size=15,gap=size*1.3,color='#000',weight='normal'}=options;
    const glyph=tag(container,'text',{x,y,'text-anchor':anchor,'font-size':size,fill:color,
      stroke:'none','font-weight':weight});
    lines.forEach((line,i)=>tag(glyph,'tspan',{x,dy:i?gap:0},line));
    return glyph;
  }
  function rect(container,x,y,width,height,attrs={}) {
    return tag(container,'rect',{x,y,width,height,...attrs});
  }
  function elliptical({type}) {
    return ['ring','chemical','protein'].includes(type);
  }
  function backbone({type}) {
    return type==='ring'||type==='line';
  }
  const nucleicTypes=new Set(['line','ring','start','arrow','end','region','site']);
  const strandOf=node=>!nucleicTypes.has(node.type)?null:
    ['forward','reverse','none'].includes(node.strand)?node.strand:'unknown';
  const known=strand=>strand==='forward'||strand==='reverse';
  // All measurements are in viewBox units so that a detached export gets the same layout.
  function textWidth(rows,size,bold=false) {
    measure ||= document.createElement('canvas').getContext('2d');
    measure.font=(bold?'600 ':'')+size+'px '+font;
    return Math.max(0,...rows.map(row=>measure.measureText(row).width));
  }
  function diagramLabels(scene) {
    const cells=new Map(), cell=72;
    const project=(n,x,y,w,h)=>{
      const a=radians(n.angle||0),c=Math.cos(a),s=Math.sin(a);
      const X=n.x+x*c-y*s,Y=n.y+x*s+y*c;
      const rx=(Math.abs(c)*w+Math.abs(s)*h)/2,ry=(Math.abs(s)*w+Math.abs(c)*h)/2;
      return {l:X-rx,r:X+rx,t:Y-ry,b:Y+ry};
    };
    const visit=(box,fn)=>{
      for(let i=Math.floor(box.l/cell);i<=Math.floor(box.r/cell);i++)
        for(let j=Math.floor(box.t/cell);j<=Math.floor(box.b/cell);j++)fn(i+','+j);
    };
    const reserve=(box,owner)=>{
      box.owner=owner;
      visit(box,key=>{if(!cells.has(key))cells.set(key,[]);cells.get(key).push(box);});
    };
    const overlap=(box,ignore)=>{
      let area=0;const seen=new Set();
      visit(box,key=>{for(const b of cells.get(key)||[]){
        if((ignore&&b.owner===ignore)||seen.has(b))continue;
        seen.add(b);
        area+=Math.max(0,Math.min(box.r,b.r)-Math.max(box.l,b.l))*Math.max(0,Math.min(box.b,b.b)-Math.max(box.t,b.t));
      }});
      return area;
    };
    for(const n of scene.nodes){
      if(n.type==='ring'){
        // Keep the interior available for labels and reserve only the elliptical stroke.
        for(let j=0;j<32;j++){
          const a=j*Math.PI/16,b=(j+1)*Math.PI/16;
          const x1=n.w*Math.cos(a)/2,y1=n.h*Math.sin(a)/2,x2=n.w*Math.cos(b)/2,y2=n.h*Math.sin(b)/2;
          reserve(project(n,(x1+x2)/2,(y1+y2)/2,Math.abs(x2-x1)+4,Math.abs(y2-y1)+4),n.id);
        }
      }else if(n.type==='module'){
        for(const side of [-1,1]){
          reserve(project(n,0,side*n.h/2,n.w,3),n.id);
          reserve(project(n,side*n.w/2,0,3,n.h),n.id);
        }
      }else{
        reserve(project(n,0,0,n.w+4,n.type==='line'?4:n.h+6),n.id);
        if(n.type==='line'&&scene.showComplement)reserve(project(n,0,12,n.w,3),n.id);
      }
    }
    function place(n,x,y,w,h,direction,opposite){
      const frame=project(n,x,y,w+5,h+4),a=radians(n.angle||0),c=Math.cos(a),s=Math.sin(a);
      const offsets=[[0,0]];
      for(let row=1;row<=5;row++)offsets.push([0,direction*row*(h+6)]);
      if(opposite)for(let row=0;row<3;row++)offsets.push([0,opposite-direction*row*(h+6)]);
      for(const side of [-1,1])for(let row=1;row<4;row++)offsets.push([side*Math.min(90,w/2+12),direction*row*(h+6)]);
      let best=null,score=Infinity;
      for(const [dx,dy] of offsets){
        let X=dx*c-dy*s,Y=dx*s+dy*c;
        X=clamp(X,4-frame.l,scene.width-4-frame.r);Y=clamp(Y,4-frame.t,scene.height-4-frame.b);
        const b={l:frame.l+X,r:frame.r+X,t:frame.t+Y,b:frame.b+Y};
        const loss=overlap(b)*100+Math.hypot(X,Y);
        if(loss<score){score=loss;best={dx:X*c+Y*s,dy:-X*s+Y*c,b};}
        if(loss===0)break;
      }
      reserve(best.b);
      return best;
    }
    function arrowPosition(n,y){
      for(const k of [0,-.22,.22,-.37,.37]){
        const x=n.w*k;
        if(overlap(project(n,x,y,16,12),n.id)===0)return x;
      }
      return 0;
    }
    function ringAngle(n){
      for(const fraction of [-.5,-.25,-.75,0,1,.25,.75,.5]){
        const a=Math.PI*fraction;
        if(overlap(project(n,n.w*Math.cos(a)/2,n.h*Math.sin(a)/2,30,25),n.id)===0)return a;
      }
      return -Math.PI/2;
    }
    return {place,arrowPosition,ringAngle,reserve};
  }
  function leader(parent,x1,y1,x2,y2,background){
    const d='M '+x1+' '+y1+' L '+x2+' '+y2;
    const g=tag(parent,'g',{'data-label-leader':'','pointer-events':'none','stroke-dasharray':'none'});
    polyline(g,d,{stroke:background,'stroke-width':2.4});
    polyline(g,d,{stroke:'#92918b','stroke-width':.8});
    return g;
  }
  function attach(node,towards) {
    const a=radians(node.angle||0);
    const cos=Math.cos(a), sin=Math.sin(a);
    const v=minus(towards,node);
    if (Math.hypot(v.x,v.y)<.0001) return point(node.x,node.y);
    const x=cos*v.x+sin*v.y, y=cos*v.y-sin*v.x;
    const halfW=Math.max(3,node.w/2);
    const halfH=node.type==='line'?2:Math.max(3,node.h/2);
    const factor=elliptical(node)?
      1/Math.hypot(x/halfW,y/halfH):
      1/Math.max(Math.abs(x)/halfW, Math.abs(y)/halfH);
    return point(node.x+(x*cos-y*sin)*factor,node.y+(x*sin+y*cos)*factor);
  }
  function geometry(edge,source,target) {
    const initial=(edge.bend||0);
    const pivot=plus(scale(plus(source,target),.5),scale(normal(minus(target,source)),initial*2));
    const p=attach(source,pivot), q=attach(target,pivot);
    const v=minus(q,p);
    const n=normal(v);
    const midpoint=scale(plus(p,q),.5);
    const control=plus(midpoint,scale(n,2*initial));
    const middle=plus(midpoint,scale(n,initial));
    return {edge,p,q,v,n,control,middle,initial,length:Math.hypot(v.x,v.y)};
  }
  function intersections(g,earlier) {
    if (g.initial || g.length<30) return [];
    const cuts=[];
    for (const h of earlier) {
      if (h.initial || h.length<20) continue;
      const denominator=cross(g.v,h.v);
      if (Math.abs(denominator)<.08*g.length*h.length) continue;
      const between=minus(h.p,g.p);
      const t=cross(between,h.v)/denominator;
      const u=cross(between,g.v)/denominator;
      if (t*g.length<12 || (1-t)*g.length<12 || u<.08 || u>.92) continue;
      cuts.push(t*g.length);
    }
    const disjoint=[];
    for (const cut of cuts.sort((a,b)=>a-b)) if (!disjoint.length||cut-disjoint.at(-1)>15) disjoint.push(cut);
    return disjoint;
  }
  function pathWithBridges(g,earlier) {
    const start='M '+coord(g.p);
    if (g.initial) return {d:start+' Q '+coord(g.control)+' '+coord(g.q),bridges:[]};
    const unit=scale(g.v,1/(g.length||1));
    const bridgeSegments=intersections(g,earlier).map(cut=>{
      const at=plus(g.p,scale(unit,cut));
      const left=plus(at,scale(unit,-7));
      const right=plus(at,scale(unit,7));
      return {left,arc:' Q '+coord(plus(at,scale(g.n,13)))+' '+coord(right)};
    });
    return {
      d:start+bridgeSegments.map(({left,arc})=>' L '+coord(left)+arc).join('')+' L '+coord(g.q),
      bridges:bridgeSegments.map(({left,arc})=>'M '+coord(left)+arc)
    };
  }
  function interactivity(group,{interactive},className,id,selected,title) {
    if (!interactive) return;
    group.dataset[className]=id;
    group.setAttribute('tabindex','0');
    group.setAttribute('role','button');
    group.setAttribute('aria-pressed',String(selected));
    group.setAttribute('aria-label',title);
    group.setAttribute('cursor','pointer');
    tag(group,'title',{},title);
  }
  function handle(group,kind,position) {
    rect(group,position.x-5,position.y-5,10,10,{'data-handle':kind,rx:2,
      fill:'#fffdfa',stroke:'#286a61','stroke-width':2,cursor:kind==='resize'?'nwse-resize':'move'});
  }
  function renderEdge(container,g,earlier,options,background) {
    const {edge,p,q,control,middle,n}=g;
    const group=tag(container,'g');
    const selected=options.interactive&&edge.id===options.selected;
    const pending=edge.evidence==='pending';
    const stroke=paper(edge.stroke)||'#496563';
    interactivity(group,options,'edge',edge.id,selected,[edgeNames[edge.kind]||'连线',edge.label].filter(Boolean).join(' · '));
    const {d,bridges}=pathWithBridges(g,earlier);
    const attrs={stroke,'stroke-width':2,'stroke-linecap':'round','stroke-linejoin':'round'};
    if (pending||edge.kind==='maps') attrs['stroke-dasharray']=pending?'5 4':'2 5';
    if (selected) polyline(group,d,{stroke:'#9ac5bc','stroke-width':8,opacity:.46});
    for (const bridge of bridges) polyline(group,bridge,{stroke:background,'stroke-width':8});
    polyline(group,d,attrs);
    if (options.interactive) polyline(group,d,{stroke:'transparent','stroke-width':16,'pointer-events':'stroke'});
    const forward=minus(q,g.initial?control:p);
    const end=tag(group,'g',{transform:'translate('+coord(q)+') rotate('+degrees(Math.atan2(forward.y,forward.x))+')',
      stroke,'stroke-width':1.7,'stroke-linejoin':'round','pointer-events':'none'});
    if (edge.kind==='stimulate') polyline(end,'M -11 -6 L 0 0 L -11 6 Z',{fill:background});
    if (edge.kind==='inhibit') polyline(end,'M 0 -8 L 0 8');
    if (edge.kind==='control') polyline(end,'M 0 0 L -8 -5 L -16 0 L -8 5 Z',{fill:background});
    if (edge.kind==='produce') polyline(end,'M 0 0 L -12 -6 L -12 6 Z',{fill:stroke});
    const label=[edge.label,pending?'待核':''].filter(Boolean).join(' · ');
    if (label) {
      const rows=wrap(label,228,13);
      const offset=n.y>0?scale(n,-13):scale(n,13);
      const at=plus(middle,offset);
      const width=textWidth(rows,13);
      options.labels?.reserve({l:at.x-width/2-2,r:at.x+width/2+2,t:at.y-18,b:at.y+rows.length*17-15});
      const ink=text(group,rows,at.x,at.y-4,{anchor:'middle',size:13,gap:17});
      ink.setAttribute('style','paint-order:stroke fill;stroke-width:4px;stroke-linejoin:round;stroke:'+background);
    }
    if (selected) handle(group,'bend',middle);
  }

  function renderSymbol(parent,node,background) {
    const {type,w,h,reverse}=node;
    const x=w/2,y=h/2;
    const s=Math.min(x,y);
    const strand=strandOf(node);
    const transform=known(strand)?(strand==='reverse'?'rotate(180)':'scale(1)'):(reverse?'scale(-1 1)':'scale(1)');
    const g=tag(parent,'g',{transform,'data-symbol-transform':transform});
    if (type==='line') return polyline(g,'M '+(-x)+' 0 H '+x);
    if (type==='ring') return tag(g,'ellipse',{rx:x,ry:y,fill:'none'});
    if (type==='start') {
      polyline(g,`M ${-x} 0 V ${-y} H ${x-3}`);
      return polyline(g,`M ${x-Math.min(14,x)} ${-y-6} L ${x} ${-y} L ${x-Math.min(14,x)} ${-y+6}`);
    }
    if (type==='arrow') {
      const head=x-Math.min(23,x*.58);
      return polyline(g,`M ${-x} ${-y*.57} H ${head} V ${-y} L ${x} 0 L ${head} ${y} V ${y*.57} H ${-x} Z`,{fill:'inherit'});
    }
    if (type==='end') return polyline(g,`M 0 0 V ${-y} M ${-x} ${-y} H ${x}`);
    if (type==='site') {
      const r=clamp(s*.34,3,10);
      polyline(g,`M 0 0 V ${-y+r*2}`);
      return tag(g,'circle',{cx:0,cy:-y+r,r});
    }
    if (type==='protein') return rect(g,-x,-y,w,h,{rx:Math.min(y,x)});
    if (type==='chemical') return tag(g,'ellipse',{rx:x,ry:y});
    if (type==='module') return rect(g,-x,-y,w,h,{rx:5,fill:'none'});
    if (type==='ellipsis') {
      rect(g,-x,-7,w,14,{fill:background,stroke:'none'});
      for (const position of [-w/4,0,w/4]) tag(g,'circle',{cx:position,cy:0,r:2.4,fill:'currentColor',stroke:'none'});
      return;
    }
    if (type!=='text') return rect(g,-x,-y,w,h,{rx:1.5});
  }
  function polarityMark(parent,node,options,background) {
    const strand=strandOf(node);
    if (!strand) return;
    const line=node.type==='line',ring=node.type==='ring';
    const mark=tag(parent,'g',{'data-polarity':strand,'data-geometry':line?'linear':ring?'circular':'feature',
      'pointer-events':'none',fill:'none',stroke:'none','stroke-dasharray':'none'});
    const x=node.w/2, y=node.h/2, sign=strand==='reverse'?-1:1;
    const cool='#294e6e',warm='#695746';
    const upright=(node.angle%360+360)%360;
    const layout=options.labels;
    const ringAngle=ring?layout.ringAngle(node):0;
    function label(g,value,px,py,color) {
      const e=text(g,[value],px,py,{size:11,anchor:'middle',color,weight:'600'});
      e.setAttribute('style','paint-order:stroke fill;stroke:'+background+';stroke-width:2.8px;stroke-linejoin:round');
      if (upright>90 && upright<270) e.setAttribute('transform','rotate(180 '+px+' '+(py-3.5)+')');
      return e;
    }
    function placedLabel(g,value,px,py,color,side) {
      const {dx,dy}=layout.place(node,px,py-4,textWidth([value],11,true),14,side);
      if(Math.hypot(dx,dy)>7)leader(g,px,py-4,px+dx,py+dy-4,background);
      return label(g,value,px+dx,py+dy,color);
    }
    function track(name){return tag(mark,'g',{'data-strand-track':name});}
    function arrow(g,tip,cy,dir,color,size) {
      polyline(g,`M ${tip-dir*size} ${cy-size*.64} L ${tip} ${cy} L ${tip-dir*size} ${cy+size*.64}`,
        {stroke:color,'stroke-width':1.8});
    }
    function ends(g,dir,color,atY,feature) {
      const side=feature&&node.w>=86?'侧':'';
      const dx=Math.max(15,x-(side?13:7));
      for(const [p,prime] of [[-dx,dir===1?'5':'3'],[dx,dir===1?'3':'5']]){
        const el=feature?label(g,prime+'′'+side,p,atY,color):
          placedLabel(g,prime+'′',p,atY,color,atY<0?-1:1);
        el.setAttribute('data-prime',prime);
      }
    }
    function ringTrack(g,rx,ry,dir,color){
      const t=ringAngle,tx=-rx*Math.sin(t),ty=ry*Math.cos(t);
      const before=t-dir*Math.min(.55,20/Math.hypot(tx,ty));
      const tipX=rx*Math.cos(t),tipY=ry*Math.sin(t);
      polyline(g,'M '+rx*Math.cos(before)+' '+ry*Math.sin(before)+' A '+rx+' '+ry+' 0 0 '+(dir>0?1:0)+' '+tipX+' '+tipY,{stroke:color,'stroke-width':2});
      const tip=tag(g,'g',{transform:'translate('+tipX+' '+tipY+') rotate('+degrees(Math.atan2(ty,tx))+')'});
      arrow(tip,0,0,dir,color,Math.min(7,rx*.36,ry*.6));
      g.setAttribute('data-winding',dir>0?'clockwise':'counterclockwise');
    }
    const reference=track('reference');
    const complement=options.showComplement&&(line||ring)?track('complement'):null;
    if(!line&&!ring){
      const base=-y-(known(strand)?14:12);
      const width=known(strand)?Math.max(42,node.w):textWidth([strand==='none'?'未指定单链':'方向待核'],11,true);
      const {dx,dy}=layout.place(node,0,base-4,width,15,-1,2*(y+17));
      if(Math.hypot(dx,dy)>1){
        const destY=base-4+dy;
        const path=leader(parent,0,destY<0?-y-1:y+1,dx,destY+(destY<0?8:-8),background);
        parent.insertBefore(path,mark);
        mark.setAttribute('transform','translate('+dx+' '+dy+')');
      }
    }
    if(complement){
      if(ring){
        const inset=Math.min(9,x*.22,y*.22);
        tag(complement,'ellipse',{rx:x-inset,ry:y-inset,fill:'none',stroke:warm,'stroke-width':1.3});
        if(known(strand)) ringTrack(complement,x-inset,y-inset,-sign,warm);
      }else{
        polyline(complement,`M ${-x} 12 H ${x}`,{stroke:warm,'stroke-width':1.3});
        if(known(strand)){
          arrow(complement,layout.arrowPosition(node,12),12,-sign,warm,Math.min(6,x*.35));
          ends(complement,-sign,warm,26,false);
        }
      }
    }
    if(!known(strand)){
      const word=strand==='none'?'未指定单链':(ring?'环向待核':'方向待核');
      if(line||ring)placedLabel(reference,word,0,line?-7:-y-12,'#665d52',-1);
      else label(reference,word,0,-y-12,'#665d52');
      tag(mark,'title',{},word);
      return;
    }
    if(ring){
      ringTrack(reference,x,y,sign,cool);
      const winding=sign>0?'顺时针':'逆时针';
      const side=Math.sin(ringAngle)<=0?-1:1;
      placedLabel(reference,winding,(x+15)*Math.cos(ringAngle),(y+12)*Math.sin(ringAngle)+2,cool,side);
      tag(mark,'title',{},'参考链按 5′→3′ '+winding+'读图，闭环无自由端');
      return;
    }
    if(line){
      ends(reference,sign,cool,-8,false);
      arrow(reference,layout.arrowPosition(node,0),0,sign,cool,Math.min(6,x*.35));
    }else{
      const baseline=-y-14;
      ends(reference,sign,cool,baseline,true);
      const half=Math.min(15,Math.max(3,x-23));
      polyline(reference,`M ${-sign*half} ${baseline-4} H ${sign*half}`,{stroke:cool,'stroke-width':1.2});
      arrow(reference,sign*half,baseline-4,sign,cool,Math.min(4,half));
    }
    tag(mark,'title',{},line?'线形参考链的局部读序':'元件所选链的局部 5′侧和 3′侧');
  }
  function renderNode(container,node,options,background) {
    const {type,x,y,w,h,angle=0,note}=node;
    const group=tag(container,'g',{transform:`translate(${x} ${y})`});
    const selected=options.interactive&&node.id===options.selected;
    const label=String(node.label||'');
    const pending=node.evidence==='pending';
    const stroke=paper(node.stroke)||neutral;
    const fill=paper(node.fill)||'#e2eeea';
    const name=shapeNames[type]||'区段';
    interactivity(group,options,'node',node.id,selected,[name,label,pending?'待核':'',note].filter(Boolean).join(' · '));
    const shape=tag(group,'g',{transform:'rotate('+angle+')',color:stroke,
      stroke,fill,'stroke-width':node.lineWidth||2,'stroke-linecap':'round','stroke-linejoin':'round'});
    if (type==='module'||pending) shape.setAttribute('stroke-dasharray',pending?'6 4':'8 4');
    if (selected) rect(shape,-w/2-5,-h/2-5,w+10,h+10,{rx:6,fill:'none',stroke:'#76a99b',
      'stroke-width':1.4,'stroke-dasharray':'4 3','pointer-events':'none'});
    if (options.interactive && !backbone(node) && type!=='module') {
      rect(shape,-w/2,-h/2,w,h,{fill:'transparent',stroke:'none','pointer-events':'all'});
    }
    const symbol=renderSymbol(shape,node,background);
    if (options.interactive&&(backbone(node)||type==='module')) {
      const hit=symbol.cloneNode();
      for (const [key,value] of Object.entries({stroke:'transparent','stroke-width':14,'pointer-events':'stroke'})) {
        hit.setAttribute(key,value);
      }
      symbol.parentNode.append(hit);
    }
    if(options.showPolarity)polarityMark(shape,node,options,background);
    if (type==='text') {
      const size=clamp(Math.round(h*.4),10,50);
      const gap=size*1.25;
      const rows=wrap(label,Math.max(55,w-8),size);
      text(shape,rows,0,-(rows.length-1)*gap/2+size/3,{anchor:'middle',size,gap,color:stroke});
    } else if (label||pending) {
      const rows=wrap([label,pending?'待核':''].filter(Boolean).join(' · '),Math.max(70,w+54),14);
      const a=radians(angle);
      const visiblePolarity=options.showPolarity&&strandOf(node);
      const rotatedHeight=Math.abs(Math.sin(a))*w/2+Math.abs(Math.cos(a))*h/2;
      const bottom=visiblePolarity?Math.max(h/2,rotatedHeight+
        ((Math.cos(a)<0 || type==='line'&&options.showComplement)?26:0)):h/2;
      const at=type==='module'?-h/2-9:bottom+20;
      if(options.showPolarity){
        const labelH=rows.length*16;
        const cy=at-5+(rows.length-1)*8;
        const {dx,dy}=options.labels.place({...node,angle:0},0,cy,textWidth(rows,14),labelH,
          type==='module'?-1:1,type==='module'?h+30:-2*bottom-labelH-25);
        if(Math.hypot(dx,dy)>5){
          const above=cy+dy<0;
          leader(group,0,(above?-1:1)*rotatedHeight,dx,cy+dy+(above?1:-1)*(labelH/2+1),background);
        }
        const name=text(group,rows,dx,at+dy,{anchor:'middle',size:14,gap:16});
        name.setAttribute('data-object-caption','');
        name.setAttribute('style','paint-order:stroke fill;stroke:'+background+';stroke-width:2.8px;stroke-linejoin:round');
      }else text(group,rows,0,at,{anchor:'middle',size:14,gap:16});
    }
    if (selected) handle(shape,'resize',point(w/2,h/2));
  }

  window.workbenchEdgeMidpoint=(edge,source,target)=>geometry(edge,source,target).middle;
  window.workbenchVectorRender=(scene,options={})=>{
    const {width,height,nodes,edges,title,source,note}=scene;
    const background=paper(scene.background)||'#fffdfa';
    const sourceLines=source?wrap('来源与图号  '+source,Math.max(130,width-64),14):[];
    const noteLines=note?wrap('图注  '+note,Math.max(130,width-64),14):[];
    const captionLines=[...sourceLines,...noteLines];
    const footer=captionLines.length?44+captionLines.length*20:0;
    const fullHeight=height+footer;
    const svg=tag(null,'svg',{xmlns:ns,width,height:fullHeight,viewBox:`0 0 ${width} ${fullHeight}`,
      'font-family':font,role:options.interactive?'group':'img','aria-label':title||'载体示意图'});
    rect(svg,0,0,width,fullHeight,{fill:background});
    if (options.interactive&&options.grid) {
      const grid=tag(svg,'g',{stroke:'#778c83','stroke-width':.7,opacity:.25,'pointer-events':'none'});
      for (let x=20;x<width;x+=20) polyline(grid,`M ${x} 0 V ${height}`);
      for (let y=20;y<height;y+=20) polyline(grid,`M 0 ${y} H ${width}`);
    }
    const showPolarity=scene.showPolarity!==false;
    const labels=showPolarity?diagramLabels(scene):null;
    if (title){
      const rows=wrap(title,Math.max(140,width-64),25);
      text(svg,rows,32,42,{size:25,weight:'600',gap:28});
      labels?.reserve({l:29,t:17,r:35+textWidth(rows,25,true),b:48+(rows.length-1)*28});
    }
    const byId=new Map(nodes.map(node=>[node.id,node]));
    const geometries=[];
    for (const edge of edges) {
      if (!byId.has(edge.from)||!byId.has(edge.to)||edge.from===edge.to) continue;
      const g=geometry(edge,byId.get(edge.from),byId.get(edge.to));
      renderEdge(svg,g,geometries,{...options,labels},background);
      geometries.push(g);
    }
    const nodeOptions={...options,labels,showPolarity,showComplement:!!scene.showComplement};
    for (const node of nodes) renderNode(svg,node,nodeOptions,background);
    if (captionLines.length) {
      polyline(svg,`M 32 ${height+12} H ${width-32}`,{stroke:'#cfc7bd'});
      text(svg,captionLines,32,height+38,{size:14,gap:20,color:'#64615e'});
    }
    return svg;
  };
})();
(() => {
  'use strict';
  const root = document.getElementById('vector-editor');
  const get = name => document.getElementById('vc-' + name);
  const canvas = get('canvas');
  const research=window.WBResearch;
  const newKey=()=> 'vector:'+research.uid();
  const refKey=v=>typeof v==='string' && /^vector:[a-zA-Z0-9_-]{1,96}$/.test(v)?v:newKey();
  const storageKey = 'workbench.vector-diagram.v2';
  const oldStorageKey = 'workbench.vector-diagram.v1';
  const names = {
    line:'直线骨架',ring:'环形骨架',start:'起始符号',arrow:'编码区箭头',end:'终止符号',
    region:'区段',site:'位点',protein:'分子胶囊',chemical:'小分子',module:'模块边界',text:'文字',ellipsis:'省略标记'
  };
  const featureTypes=new Set(['start','arrow','end','region','site']);
  const backbone=type=>type==='line'||type==='ring';
  const roles=[
    ['调控与转录',[
      ['promoter','启动子','start'],['enhancer','增强子','region'],['operator','调控蛋白结合位点','site'],
      ['insulator','绝缘子','region'],['terminator','转录终止子','end']]],
    ['转录本与编码区',[
      ['utr5','5′ UTR','region'],['utr3','3′ UTR','region'],['cds','编码区（CDS）','arrow'],
      ['exon','外显子','region'],['intron','内含子','region'],['ncrna','非编码 RNA 区','region'],
      ['translation','翻译起始相关区域','start'],['polya','poly(A) 信号 / 位点','site']]],
    ['骨架特征与其他区段',[
      ['origin','复制起点','site'],['marker','筛选标记区','region'],['reporter','报告基因区','arrow'],
      ['binding','结合位点','site'],['spacer','间隔区','region'],['custom','自定义元件','region']]]
  ];
  const roleMap=new Map(roles.flatMap(([,items])=>items.map(([id,name,type])=>[id,{name,type}])));
  function setRoles(input,unspecified){
    input.replaceChildren(new Option(unspecified,''));
    for(const [group,items] of roles){
      const groupEl=document.createElement('optgroup');groupEl.label=group;
      for(const [id,name] of items)groupEl.append(new Option(name,id));
      input.append(groupEl);
    }
  }
  setRoles(get('role'),'通用核酸特征');
  setRoles(get('role-add'),'选择元件类别…');
  function cleanStrand(type,strand){
    if(!backbone(type)&&!featureTypes.has(type))return 'none';
    if(strand==='forward'||strand==='reverse'||(strand==='none'&&featureTypes.has(type)))return strand;
    return 'unknown';
  }
  function roleName(n){
    return n.role==='custom'?(n.customRole||'自定义元件'):roleMap.get(n.role)?.name||
      (featureTypes.has(n.type)?'核酸特征':names[n.type]);
  }
  function orientationText(n){
    if(!featureTypes.has(n.type)&&!backbone(n.type))return n.type==='protein'?'蛋白质 · N/C 端命名':'不适用';
    if(n.strand==='none')return '未指定单一链';
    if(n.strand==='unknown')return '方向待核实';
    if(n.type==='ring')return n.strand==='forward'?'顺时针 5′→3′':'逆时针 5′→3′';
    if(n.type==='line')return n.strand==='forward'?'局部轴正向 5′→3′':'局部轴反向 5′→3′';
    if(n.backboneId){
      const ref=getNode(n.backboneId);
      const relation=n.strand==='forward'?'与参考链同向':'与参考链反向';
      if(ref?.strand==='unknown')return relation+' · 参考方向待核实';
      if(ref?.type==='ring'&&referenceAngle(n,ref)===null)return relation+' · 环心处切向未定';
      return relation;
    }
    return n.strand==='forward'?'局部轴正向 5′→3′':'局部轴反向 5′→3′';
  }
  function referenceAngle(n,ref){
    const base=ref.angle*Math.PI/180, sign=ref.strand==='reverse'?180:0;
    if(ref.type==='line')return ref.angle+sign;
    const dx=n.x-ref.x,dy=n.y-ref.y;
    if(Math.hypot(dx,dy)<1)return null;
    const cx=Math.cos(base),sx=Math.sin(base);
    const phase=Math.atan2((-dx*sx+dy*cx)/ref.h,(dx*cx+dy*sx)/ref.w);
    const tangent=Math.atan2(ref.h*Math.cos(phase),-ref.w*Math.sin(phase));
    return ref.angle+tangent*180/Math.PI+sign;
  }
  function presentedNode(n){
    const ref=n.backboneId&&getNode(n.backboneId);
    if(!ref||!backbone(ref.type))return n;
    const tangent=referenceAngle(n,ref);
    const hasStrand=n.strand==='forward'||n.strand==='reverse';
    return {...n,angle:tangent??n.angle,strand:hasStrand&&(ref.strand==='unknown'||tangent===null)?'unknown':n.strand};
  }
  function detachReference(n){
    const shown=presentedNode(n);
    n.angle=((Math.round(shown.angle)%360)+360)%360;n.strand=shown.strand;n.backboneId='';
  }
  function detachChildren(id){
    for(const n of scene.nodes)if(n.backboneId===id)detachReference(n);
  }
  function updateKind(n,before){
    const wasFeature=featureTypes.has(before),isFeature=featureTypes.has(n.type);
    if(backbone(before)&&!backbone(n.type)){
      const type=n.type;n.type=before;detachChildren(n.id);n.type=type;
    }
    if(!isFeature){
      n.role='';n.customRole='';n.backboneId='';
    }else if(!wasFeature){n.strand='unknown';}
    if(backbone(n.type)&&!backbone(before))n.strand='unknown';
    n.strand=cleanStrand(n.type,n.strand);
  }
  function updateStrandInspector(n){
    if(!n)return;
    const isFeature=featureTypes.has(n.type),isBackbone=backbone(n.type);
    get('strand-fields').hidden=!isFeature&&!isBackbone;
    get('role-wrap').hidden=!isFeature;
    get('custom-role-wrap').hidden=!isFeature||n.role!=='custom';
    get('parent-wrap').hidden=!isFeature;
    get('reverse').closest('label').hidden=(n.strand==='forward'||n.strand==='reverse')&&(isFeature||isBackbone);
    get('strand').querySelector('[value="none"]').disabled=isBackbone;
    const ring=n.type==='ring',hasRef=!!n.backboneId;
    get('strand').options[1].textContent=ring?'顺时针读 5′→3′':hasRef?'与参考链同向':'沿局部轴读 5′→3′';
    get('strand').options[2].textContent=ring?'逆时针读 5′→3′':hasRef?'与参考链反向':'逆局部轴读 5′→3′';
    get('strand').value=n.strand;
    if(isFeature){
      const refOptions=scene.nodes.filter(v=>backbone(v.type)).map(v=>new Option((v.label||names[v.type])+' · '+v.id,v.id));
      get('parent').replaceChildren(new Option('独立排版（使用元件局部轴）',''),...refOptions);
      get('parent').value=n.backboneId;
    }
    get('angle').disabled=hasRef;
    if(hasRef)get('angle').value=Math.round(presentedNode(n).angle);
    const ref=n.backboneId&&getNode(n.backboneId);
    get('strand-note').textContent=ref?.strand==='unknown'?'参考骨架方向待核实，画布暂不标出此元件的 5′/3′ 朝向。':
      ref?.type==='ring'&&referenceAngle(n,ref)===null?'请把元件移离圆心，以确定环上的切线方向。':
      ring?'闭合环沿周向读序。图上的弧箭头标出选定参考方向。':
      hasRef?'元件随参考骨架取向。拖动元件可改变位置。':
      '局部轴随图元旋转。元件内部的 5′/3′ 表示读序方向。';
  }
  // The filters live outside the table so typing keeps focus during a redraw.
  let auditCandidates=[],auditFingerprint='';
  const auditText=(tag,value,style='')=>{
    const el=document.createElement(tag);
    el.textContent=value;
    if(style)el.className=style;
    return el;
  };
  const auditGroups={backbone:'骨架',feature:'核酸元件',other:'其他对象'};
  function publicationLink(binding) {
    const record=binding?.record;
    if(!record)return '';
    const doi=String(record.doi||'').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'');
    if(/^10\.\d{4,9}\/[A-Z0-9_.;()/:-]+$/i.test(doi)&&!doi.split('/').some(p=>p==='.'||p==='..')){
      return 'https://doi.org/'+doi.split('/').map(encodeURIComponent).join('/');
    }
    try {
      const url=new URL(record.url);
      if(url.username||url.password)return '';
      if(url.hostname==='pubmed.ncbi.nlm.nih.gov'&&/^\/\d{4,10}\/?$/.test(url.pathname))return 'https://'+url.hostname+url.pathname;
      if(url.hostname==='pmc.ncbi.nlm.nih.gov'&&/^\/articles\/PMC\d+\/?$/i.test(url.pathname))return 'https://'+url.hostname+url.pathname;
    } catch {}
    return '';
  }
  function auditInfo(item) {
    const kind=backbone(item.type)?'backbone':featureTypes.has(item.type)?'feature':'other';
    const category=item.type?roleName(item):'关系连线';
    const isNucleic=kind!=='other';
    const parent=item.backboneId&&getNode(item.backboneId);
    const reference=parent?'参考骨架　'+label(parent)+' · '+parent.id:
      !item.type?label(getNode(item.from))+' → '+label(getNode(item.to)):'';
    const objectRef=research.getBinding(item.referenceKey);
    const strandRef=isNucleic?research.getBinding(strandEvidenceKey(item)):null;
    function citation(ref) {
      if(!ref)return '';
      return [ref.record?.title,ref.record?.figure,ref.annotation?.figure,ref.annotation?.label].filter(Boolean).join(' · ');
    }
    return {id:item.id,name:label(item),kind,category,isNucleic,reference,
      direction:item.type?orientationText(item):'不适用',unknown:isNucleic&&presentedNode(item).strand==='unknown',
      objectStatus:objectRef?.status||'',strandStatus:strandRef?.status||'',
      objectSource:citation(objectRef),strandSource:citation(strandRef),
      objectLink:publicationLink(objectRef),strandLink:publicationLink(strandRef)};
  }
  function auditRow(info) {
    const row=document.createElement('tr');
    row.dataset.selected=String(info.id===selected);
    const nameCell=document.createElement('td'),button=auditText('button',info.name);
    button.type='button';button.dataset.inspect=info.id;
    if(info.id===selected)button.setAttribute('aria-current','true');
    const nameLine=auditText('div','','vc-audit-name');
    nameLine.append(button);
    if(info.id===selected)nameLine.append(auditText('span','当前','vc-audit-current'));
    const meta=[auditGroups[info.kind],info.category,info.id].filter((x,i,a)=>a.indexOf(x)===i).join(' · ');
    nameCell.append(nameLine,auditText('small',meta));
    const direction=document.createElement('td');direction.dataset.label='链向与参考';
    direction.append(auditText('span',info.direction,info.unknown?'vc-audit-pending':''));
    if(info.reference)direction.append(auditText('small',info.reference));
    const sources=document.createElement('td');sources.dataset.label='文献依据';
    const line=(name,value,source,entry)=>{
      const p=auditText('span','','vc-audit-citation');
      const summary=auditText('span',value||'未关联');
      if(source)summary.title=source;
      if(entry){
        const link=auditText('a','公开原文 ↗');
        link.href=entry;link.target='_blank';link.rel='noopener noreferrer';
        summary.append(' · ',link);
      }
      p.append(auditText('span',name+'依据'),summary);
      return p;
    };
    sources.append(line('对象',info.objectStatus,info.objectSource,info.objectLink));
    if(info.isNucleic)sources.append(line('链向',info.strandStatus,info.strandSource,info.strandLink));
    row.append(nameCell,direction,sources);
    return row;
  }
  function updateInventory(){
    const audit=get('strand-audit'),summary=get('strand-summary');
    const nucleic=scene.nodes.filter(n=>backbone(n.type)||featureTypes.has(n.type));
    const pending=nucleic.filter(n=>presentedNode(n).strand==='unknown').length;
    const heading='元件与链向清单　'+nucleic.length+' 个核酸对象 · '+pending+' 个方向待核实';
    if(summary.textContent!==heading)summary.textContent=heading;
    if(!audit.open)return;
    const kind=get('audit-kind').value,scope=get('audit-scope').value;
    const query=window.WBCatalogMatch.compile(get('audit-query').value);
    const total=scene.nodes.length+scene.edges.length;
    const matching=[...scene.nodes,...scene.edges].map(auditInfo).filter(info=>{
      if(kind!=='all'&&kind!==info.kind)return false;
      const text=window.WBCatalogMatch.normalize([info.name,info.id,info.category,auditGroups[info.kind]].join(' '));
      return query.matches(text);
    });
    const list=matching.filter(i=>scope==='unknown'?i.unknown:scope==='uncited'?i.isNucleic&&!i.strandStatus:true);
    auditCandidates=list.filter(i=>scope==='uncited'?i.isNucleic&&!i.strandStatus:i.unknown).map(i=>i.id);
    const count='显示 '+list.length+' / '+total+' 个对象';
    if(get('audit-count').textContent!==count)get('audit-count').textContent=count;
    for(const [id,side] of [['audit-prev','上一'],['audit-next','下一']]){
      const b=get(id);
      const wording=side+(scope==='uncited'?'未引证项':'待核项');
      if(b.textContent!==wording)b.textContent=wording;
      b.disabled=!auditCandidates.length||(auditCandidates.length===1&&auditCandidates[0]===selected);
      b.title=scope==='uncited'?'在筛选结果中定位缺少链向依据的对象':'在筛选结果中定位方向待核的对象';
    }
    get('audit-empty').hidden=!!list.length;get('audit-table').hidden=!list.length;
    get('audit-reset').hidden=!total;
    const message=!total?'画布中还没有对象。添加对象后即可核查。':
      !matching.length?'没有符合当前名称和类型的对象。':
      scope==='unknown'?'当前范围没有方向待核的对象。':'当前范围没有缺少链向依据的核酸对象。';
    if(!list.length)get('audit-message').textContent=message;
    // Dragging changes geometry often, while most table content stays the same.
    const signature=JSON.stringify([selected,list]);
    if(auditFingerprint===signature)return;
    auditFingerprint=signature;
    const tbody=get('strand-rows');
    const focused=tbody.contains(document.activeElement)?document.activeElement.dataset.inspect:null;
    tbody.replaceChildren(...list.map(auditRow));
    if(focused){
      const back=[...tbody.querySelectorAll('button[data-inspect]')].find(b=>b.dataset.inspect===focused);
      back?.focus({preventScroll:true});
    }
  }
  function auditStep(delta){
    const ids=[...scene.nodes,...scene.edges].map(g=>g.id);
    const start=ids.indexOf(selected);
    const candidates=new Set(auditCandidates);
    for(let i=1;i<=ids.length;i++){
      const origin=start<0&&delta<0?0:start;
      const target=ids[(origin+delta*i+ids.length)%ids.length];
      if(!candidates.has(target))continue;
      pick(target);
      const row=get('strand-rows').querySelector('button[aria-current="true"]');
      row?.focus({preventScroll:true});
      row?.scrollIntoView({block:'nearest',inline:'nearest'});
      return;
    }
  }
  get('audit-query').addEventListener('input',updateInventory);
  for(const id of ['audit-kind','audit-scope'])get(id).addEventListener('change',updateInventory);
  get('audit-prev').addEventListener('click',()=>auditStep(-1));
  get('audit-next').addEventListener('click',()=>auditStep(1));
  get('audit-reset').addEventListener('click',()=>{
    get('audit-query').value='';get('audit-kind').value='all';get('audit-scope').value='all';
    updateInventory();get('audit-query').focus();
  });
  window.addEventListener('wb-evidence-changed',updateInventory);
  const edgeNames = {line:'无方向线',stimulate:'促进',inhibit:'抑制',control:'调控',produce:'过程',maps:'对应关系'};
  // Sampled from the rendered swatches on the second PDF page.
  const tones = [
    ['中性灰','#e6e6ed','#47556c'],
    ['暖石色','#f7f5ee','#605d48'],
    ['强调蓝','#c8e7fb','#004d90'],
    ['强调黄','#f6dc89','#6a540b'],
    ['强调红','#facfcd','#9b2422'],
    ['扩展紫','#ebd6e9','#792873'],
    ['扩展青','#cce6ee','#006779']
  ];
  const nodeFields = {
    'select-type':'type',role:'role','custom-role':'customRole',strand:'strand',label:'label',x:'x',y:'y',w:'w',h:'h',angle:'angle',reverse:'reverse',
    fill:'fill',stroke:'stroke','line-width':'lineWidth',evidence:'evidence','node-note':'note'
  };
  const edgeFields = {
    'edge-kind':'kind','edge-from':'from','edge-to':'to','edge-label':'label',
    'edge-bend':'bend','edge-stroke':'stroke','edge-evidence':'evidence'
  };
  const pageFields = {title:'title',source:'source',note:'note',background:'background',width:'width',height:'height',grid:'grid',snap:'snap','show-polarity':'showPolarity','show-complement':'showComplement'};
  const bounds = {
    x:[0,'width'],y:[0,'height'],w:[16,'width'],h:[12,'height'],
    width:[480,2400],height:[320,1700],angle:[-360,360],bend:[-560,560],lineWidth:[0.5,14]
  };
  const sizes = {
    line:[760,22],ring:[360,320],start:[82,54],arrow:[120,40],end:[74,50],region:[120,44],
    site:[48,48],protein:[112,48],chemical:[56,52],module:[280,174],text:[178,44],ellipsis:[70,38]
  };
  const formatName = 'workbench-vector-diagram';
  const history = [];
  const future = [];
  const encode = JSON.stringify;
  const clamp = (value,min,max) => Math.min(max,Math.max(min,value));
  const number = (value,min,max,fallback) =>
    clamp(value !== '' && value!=null && Number.isFinite(Number(value)) ? Number(value) : fallback,min,max);
  const color = (value,fallback) => /^#[\da-f]{6}$/i.test(value) ? value : fallback;
  const words = (value,limit) => typeof value==='string' ?
    Array.from(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'')).slice(0,limit).join('') : '';
  const states = value => ['illustrative','documented','pending'].includes(value)?value:'illustrative';
  const blank = () => ({
    format:formatName,version:2,draftId:research.uid(),proof:{title:'',caption:'',ids:null},title:'载体示意图',source:'',note:'',background:'#fffdfa',
    width:1100,height:580,grid:true,snap:true,showPolarity:true,showComplement:false,nodes:[],edges:[]
  });

  function node(type,id,x,y,values={}) {
    const [w,h]=sizes[type];
    const accent=['arrow','protein'].includes(type);
    return {id,referenceKey:newKey(),type,x,y,w,h,angle:0,reverse:false,role:'',customRole:'',backboneId:'',strand:backbone(type)?'forward':cleanStrand(type),label:'',note:'',evidence:'illustrative',
      fill:accent?tones[2][1]:tones[0][1],stroke:accent?tones[2][2]:tones[0][2],lineWidth:2,...values};
  }
  function starter(layout) {
    const draft=blank();
    if (layout==='circular') draft.nodes=[node('ring','n1',550,300)];
    if (layout==='linear') draft.nodes=[node('line','n1',550,290)];
    return draft;
  }
  function convert(old) {
    if (!Array.isArray(old.parts)) throw new Error('无法识别这个旧版工程。');
    const draft=starter(old.layout==='circular'?'circular':'linear');
    draft.nodes.forEach(n=>{n.strand='unknown';});
    Object.assign(draft,{title:old.title,source:old.source,note:old.note});
    const types={box:'region',arrow:'arrow',start:'start',end:'end',note:'site'};
    const oldColors={teal:['#dcece6','#286a61'],blue:['#e5edf6','#435e7b'],gold:['#f7ebd3','#7c591e'],
      rose:['#f3e3e9','#8b4960'],neutral:['#eeebe6','#655e59']};
    const count=old.parts.length;
    if (count>8 && old.layout!=='circular') {
      draft.width=Math.max(draft.width, count*116+140);
      Object.assign(draft.nodes[0],{x:draft.width/2,w:draft.width-240});
    }
    old.parts.forEach((p,i)=>{
      const type=types[p?.type]||'region';
      const [w,h]=sizes[type];
      const swatch=oldColors[p?.color]||oldColors.neutral;
      const theta=i/count*2*Math.PI-Math.PI/2;
      const ring=old.layout==='circular';
      const x=ring?550+180*Math.cos(theta):120+(draft.width-240)*(i+.5)/count;
      const y=ring?300+160*Math.sin(theta):290;
      draft.nodes.push(node(type,'n'+(i+2),x,y,{
        w:ring?Math.min(w,62):w,h:ring?Math.min(h,38):h,
        angle:ring?theta*180/Math.PI+90:0,reverse:p?.direction==='reverse',label:p?.label,note:p?.note,
        evidence:p?.evidence,fill:swatch[0],stroke:swatch[1]
      }));
    });
    return draft;
  }
  function normalize(data) {
    if (!data || data.format!==formatName) throw new Error('请选择工作台保存的示意图 JSON 工程。');
    if (data.version===1) data=convert(data);
    if (data.version!==2 || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
      throw new Error('工程格式或版本无法识别。');
    }
    if (data.nodes.length>200 || data.edges.length>300) throw new Error('工程超出画布容量。');
    const scene=blank();
    if(typeof data.draftId==='string'&&/^[\w-]{1,96}$/.test(data.draftId))scene.draftId=data.draftId;
    scene.width=number(data.width,480,2400,1100);
    scene.height=number(data.height,320,1700,580);
    scene.title=words(data.title,120);
    scene.source=words(data.source,220);
    scene.note=words(data.note,600);
    scene.background=color(data.background,'#fffdfa');
    scene.grid=data.grid!==false;
    scene.snap=data.snap!==false;
    scene.showPolarity=data.showPolarity!==false;
    scene.showComplement=data.showComplement===true;
    const ids=new Set();
    function id(value) {
      if (typeof value!=='string' || !/^[A-Za-z0-9_-]{1,32}$/.test(value) || ids.has(value)) throw new Error('工程中有重复或无效编号。');
      ids.add(value);
      return value;
    }
    scene.nodes=data.nodes.map(p=>{
      if (!p || !Object.hasOwn(names,p.type)) throw new Error('工程包含无法识别的符号。');
      return node(p.type,id(p.id),number(p.x,0,scene.width,550),number(p.y,0,scene.height,290),{
        role:featureTypes.has(p.type)&&roleMap.has(p.role)?p.role:'',
        customRole:featureTypes.has(p.type)&&p.role==='custom'?words(p.customRole,80):'',
        strand:cleanStrand(p.type,p.strand),backboneId:featureTypes.has(p.type)?words(p.backboneId,32):'',
        referenceKey:refKey(p.referenceKey),w:number(p.w,16,scene.width,sizes[p.type][0]),h:number(p.h,12,scene.height,sizes[p.type][1]),
        angle:number(p.angle,-360,360,0),reverse:!!p.reverse,label:words(p.label,140),note:words(p.note,280),
        evidence:states(p.evidence),fill:color(p.fill,tones[0][1]),stroke:color(p.stroke,tones[0][2]),
        lineWidth:number(p.lineWidth,0.5,14,2)
      });
    });
    const backbones=new Set(scene.nodes.filter(n=>backbone(n.type)).map(n=>n.id));
    for(const n of scene.nodes)if(n.backboneId&&!backbones.has(n.backboneId)){
      n.backboneId='';if(n.strand!=='none')n.strand='unknown';
    }
    const nodeIds=new Set(ids);
    scene.edges=data.edges.map(e=>{
      if (!e || !nodeIds.has(e.from) || !nodeIds.has(e.to) || e.from===e.to || !Object.hasOwn(edgeNames,e.kind)) {
        throw new Error('工程中存在无法连接的端点或未知线型。');
      }
      return {id:id(e.id),referenceKey:refKey(e.referenceKey),from:e.from,to:e.to,kind:e.kind,bend:number(e.bend,-560,560,0),
        label:words(e.label,120),stroke:color(e.stroke,tones[0][2]),evidence:states(e.evidence)};
    });
    scene.proof=cleanProof(data.proof,ids);
    return scene;
  }

  let initial=starter('linear');
  initial.nodes.push(node('region','n2',480,290,{label:'区段 A'}),node('text','n3',480,196,{label:'示例注释'}));
  let migrated=false;
  let scene=initial;
  try {
    const saved=localStorage.getItem(storageKey);
    const old=saved?null:localStorage.getItem(oldStorageKey);
    if (saved || old) {
      scene=normalize(JSON.parse(saved||old));
      migrated=!!old;
    }
  } catch {}
  let selected='';
  let tool='select';
  let connectionStart='';
  let zoomed=false;
  let editSession=null;
  let drag=null;
  let nextId=1;
  const getNode=id=>scene.nodes.find(n=>n.id===id);
  const getEdge=id=>scene.edges.find(e=>e.id===id);
  const selectedNode=()=>getNode(selected);
  const selectedEdge=()=>getEdge(selected);
  const label = item => item.label.trim() || (item.type?names[item.type]:edgeNames[item.kind]);

  function allocate(prefix) {
    let id;
    do {id=prefix+nextId++;} while (getNode(id)||getEdge(id));
    return id;
  }
  function status(text, level='info') {
    get('status').textContent=text;
    get('status').dataset.kind=level;
  }
  function saveDraft(message='草稿已保存在当前浏览器。') {
    try {
      localStorage.setItem(storageKey,encode(scene));
      status(message);
    } catch {
      status('浏览器暂时无法保存草稿。请用「保存工程」留存。','warning');
    }
  }
  const record=()=>({data:encode(scene),selected});
  function checkpoint() {
    history.push(record());
    if (history.length>80) history.shift();
    future.length=0;
  }
  function commit(change,message) {
    editSession=null;
    checkpoint();
    change();
    render();
    saveDraft(message);
  }
  function restore(from,to) {
    const prior=from.pop();
    if (!prior) return;
    to.push(record());
    scene=JSON.parse(prior.data);
    selected=prior.selected;
    editSession=null;
    connectionStart='';
    render();
    saveDraft();
  }

  function board() {
    const svg=window.workbenchVectorRender(displayScene(),{
      interactive:true,selected,grid:scene.grid
    });
    const box=svg.viewBox.baseVal;
    svg.style.minWidth=zoomed?box.width+'px':'0';
    canvas.replaceChildren(svg);
    notifyVectorView();
  }
  function setValue(input,value,skip) {
    if (input===skip) return;
    const next=value ?? '';
    if (input.type==='checkbox') input.checked=Boolean(next);
    else input.value=next;
  }
  function render(skip=null) {
    const n=selectedNode();
    const e=selectedEdge();
    mountBinding(n||e);
    selectionBar(n||e);
    get('node').hidden=!n;
    get('edge').hidden=!e;
    get('none').hidden=!!(n||e);
    for (const [dom,key] of Object.entries(pageFields)) setValue(get(dom),scene[key],skip);
    if (n) for (const [dom,key] of Object.entries(nodeFields)) setValue(get(dom),n[key],skip);
    if (e) {
      for (const side of ['from','to']) {
        const el=get('edge-'+side);
        if (el!==skip) el.replaceChildren(...scene.nodes.filter(n=>n.id!==e[side==='from'?'to':'from']).map(n=>new Option(label(n),n.id)));
      }
      for (const [dom,key] of Object.entries(edgeFields)) setValue(get(dom),e[key],skip);
    }
    updateStrandInspector(n);
    get('show-complement').disabled=!scene.showPolarity;
    updateInventory();
    const index=n?scene.nodes.indexOf(n):-1;
    get('forward').disabled=index<0 || index===scene.nodes.length-1;
    get('backward').disabled=index<1;
    get('copy').disabled=!n && !e;
    get('delete').disabled=!n && !e;
    get('undo').disabled=!history.length;
    get('redo').disabled=!future.length;
    const list=get('objects');
    const row=(item,title)=>{
      const b=document.createElement('button');
      b.type='button';
      b.textContent=title;
      b.dataset.pick=item.id;
      b.setAttribute('aria-pressed',String(item.id===selected));
      return b;
    };
    list.replaceChildren(...scene.nodes.map(n=>row(n,label(n))),
      ...scene.edges.map(e=>row(e,label(e)+' · '+label(getNode(e.from))+' → '+label(getNode(e.to)))));
    board();
  }
  function moveTo(el,focus){
    el.scrollIntoView({block:'start',behavior:'instant'});
    (focus||el).focus({preventScroll:true});
  }
  function centerSelection(){
    if(!zoomed)return;
    const target=selected&&canvas.querySelector('[data-node="'+selected+'"],[data-edge="'+selected+'"]');
    if(!target){canvas.scrollLeft=(canvas.scrollWidth-canvas.clientWidth)/2;canvas.scrollTop=(canvas.scrollHeight-canvas.clientHeight)/2;return;}
    const frame=canvas.getBoundingClientRect(),box=target.getBoundingClientRect();
    canvas.scrollLeft+=(box.left+box.right-frame.left-frame.right)/2;
    canvas.scrollTop+=(box.top+box.bottom-frame.top-frame.bottom)/2;
  }
  function returnToDrawing(){
    moveTo(get('drawing'),canvas);
    centerSelection();
  }
  function editSelection(){
    if(!selected)return;
    const panel=root.querySelector('.vc-inspector');
    panel.scrollTop=0;
    moveTo(get('inspector-head'),get('object-title'));
  }
  function jumpToAudit(){
    get('strand-audit').open=true;
    updateInventory();
    moveTo(get('strand-audit'),get('strand-summary'));
  }
  function selectionBar(item){
    const name=item?label(item):'未选择对象';
    const summary=item?name+' · '+item.id:name;
    for(const key of ['active-object','inspector-selection']){
      const field=get(key);
      if(field.textContent!==summary)field.textContent=summary;
    }
    get('edit-active').disabled=!item;
  }
  get('edit-active').onclick=editSelection;
  get('back-canvas').onclick=returnToDrawing;
  get('open-audit').onclick=jumpToAudit;
  function pick(id) {
    selected=id;
    editSession=null;
    render();
  }
  function setTool(name) {
    tool=name;
    connectionStart='';
    get('tool-select').setAttribute('aria-pressed',String(name==='select'));
    get('tool-link').setAttribute('aria-pressed',String(name==='link'));
    canvas.dataset.tool=name;
    status(name==='link'?'依次选择连线的起点和终点。':'可拖动图形，选中后编辑属性。');
  }
  function pickForConnection(id) {
    if (!getNode(id)) return;
    pick(id);
    if (!connectionStart || connectionStart===id) {
      connectionStart=id;
      status('已选择起点。请选择另一个对象作为终点。');
      return;
    }
    if (scene.edges.length>=300) {
      status('已达到连线容量。','warning');
      return;
    }
    commit(()=>{
      const e={id:allocate('e'),referenceKey:newKey(),from:connectionStart,to:id,kind:'line',bend:0,label:'',stroke:'#47556c',evidence:'illustrative'};
      scene.edges.push(e);
      selected=e.id;
      setTool('select');
    },'已添加连线。可修改箭头、端点或弯曲程度。');
  }
  function freePlacement(type,width,height,newLabel='') {
    const gap=7;
    function rectangle(cx,cy,halfW,halfH){
      return {left:cx-halfW,right:cx+halfW,top:cy-halfH,bottom:cy+halfH};
    }
    // Subdivide thin backbones so a diagonal line or an open ring leaves usable interior space.
    function footprint(n) {
      const angle=(n.angle||0)*Math.PI/180, c=Math.cos(angle), s=Math.sin(angle);
      const rx=n.w/2,ry=n.h/2;
      const extentX=Math.abs(c)*rx+Math.abs(s)*ry,extentY=Math.abs(s)*rx+Math.abs(c)*ry;
      const ink=[];
      function trace(count,point,thickness){
        let previous=point(0);
        for(let i=1;i<=count;i++){
          const next=point(i/count);
          ink.push(rectangle(n.x+(previous.x+next.x)/2,n.y+(previous.y+next.y)/2,
            Math.abs(next.x-previous.x)/2+thickness,Math.abs(next.y-previous.y)/2+thickness));
          previous=next;
        }
      }
      function rotate(x,y){return {x:x*c-y*s,y:x*s+y*c};}
      if(n.type==='ring'){
        trace(20,t=>rotate(rx*Math.cos(t*2*Math.PI),ry*Math.sin(t*2*Math.PI)),scene.showComplement?10:5);
        if(scene.showPolarity){
          const mark=rotate(0,-ry-13);
          ink.push(rectangle(n.x+mark.x,n.y+mark.y,24*Math.abs(c)+8*Math.abs(s),24*Math.abs(s)+8*Math.abs(c)));
        }
      }else if(n.type==='line'){
        trace(Math.max(1,Math.ceil(n.w/65)),t=>rotate((t-.5)*n.w,0),scene.showPolarity?16:4);
      }else{
        const polarity=scene.showPolarity&&featureTypes.has(n.type)?16:0;
        const shift=rotate(0,-polarity/2);
        ink.push(rectangle(n.x+shift.x,n.y+shift.y,extentX+Math.abs(s)*polarity/2+gap,extentY+Math.abs(c)*polarity/2+gap));
      }
      if(n.label&&n.type!=='text'){
        const maxWidth=Math.max(70,n.w+54),labelWidth=Array.from(n.label).length*14;
        const rows=Math.max(1,Math.ceil(labelWidth/maxWidth)),capWidth=Math.min(labelWidth,maxWidth);
        const baseline=n.type==='module'?-ry-9:Math.max(ry,extentY)+20;
        ink.push(rectangle(n.x,n.y+baseline-5+(rows-1)*8,capWidth/2+3,rows*8+2));
      }
      return ink;
    }
    const obstacles=scene.nodes.flatMap(n=>footprint(presentedNode(n)));
    const w=Math.min(width,scene.width),h=Math.min(height,scene.height);
    const ox=w/2,oy=h/2;
    // Reserve space for the new item's directional mark and caption, plus the drawing title.
    function range(size,half,leading,trailing){
      const first=half+leading,last=size-half-trailing;
      return first<=last?[first,last]:[size/2,size/2];
    }
    const [left,right]=range(scene.width,ox,16,16);
    const [top,bottom]=range(scene.height,oy,(scene.title?58:12)+(scene.showPolarity?18:4),26);
    function positions(first,last,step){
      const count=Math.max(1,Math.ceil((last-first)/step));
      if(first===last)return [first];
      return Array.from({length:count+1},(_,i)=>first+(last-first)*i/count);
    }
    const xs=positions(left,right,Math.max(20,scene.width/36)),ys=positions(top,bottom,Math.max(16,scene.height/30));
    const label=newLabel||(['line','ring','ellipsis','text'].includes(type)?'':'新元件');
    const candidateInk=footprint({type,x:0,y:0,w,h,angle:0,label});
    const centerX=(left+right)/2,centerY=(top+bottom)/2;
    if(backbone(type)&&!obstacles.length)return {x:Math.round(centerX),y:Math.round(centerY)};
    let best=null,minimum=Infinity;
    // Row-major tie-breaking keeps repeated clicks in reading order.
    for(const cy of ys){
      for(const cx of xs){
        const p={x:Math.round(cx),y:Math.round(cy)};
        let area=0;
        for(const ink of candidateInk){
          const l=p.x+ink.left,r=p.x+ink.right,t=p.y+ink.top,b=p.y+ink.bottom;
          for(const obstacle of obstacles){
            const dx=Math.min(r,obstacle.right)-Math.max(l,obstacle.left);
            if(dx<=0)continue;
            const dy=Math.min(b,obstacle.bottom)-Math.max(t,obstacle.top);
            if(dy>0)area+=dx*dy;
            if(area>=minimum)break;
          }
          if(area>=minimum)break;
        }
        if(area===0)return p;
        if(area<minimum){best=p;minimum=area;}
      }
    }
    return best;
  }
  function add(type,point,role='') {
    if (!Object.hasOwn(names,type) || scene.nodes.length>=200) return;
    setTool('select');
    commit(()=>{
      const location=point || freePlacement(type,...sizes[type],roleMap.get(role)?.name||names[type]);
      const n=node(type,allocate('n'),clamp(location.x,0,scene.width),clamp(location.y,0,scene.height),{
        role,label:roleMap.get(role)?.name||(['line','ring','ellipsis'].includes(type)?'':names[type])
      });
      n.w=Math.min(n.w,scene.width);
      n.h=Math.min(n.h,scene.height);
      scene.nodes.push(n);
      selected=n.id;
    });
  }

  function bind(fields,item) {
    for (const [dom,key] of Object.entries(fields)) {
      const input=get(dom);
      const event=['SELECT','INPUT'].includes(input.tagName) && ['select-one','number','checkbox','color'].includes(input.type)?'change':'input';
      input.addEventListener(event,()=>{
        const obj=item();
        if (!obj) return;
        if (editSession!==input || event==='change') checkpoint();
        editSession=input;
        const before=obj.type;
        if(key==='type'&&obj.backboneId&&!featureTypes.has(input.value))detachReference(obj);
        if (input.type==='checkbox') obj[key]=input.checked;
        else if (input.type==='number') {
          const [min,limit]=bounds[key];
          const max=typeof limit==='string'?scene[limit]:limit;
          obj[key]=number(input.value,min,max,obj[key]);
        } else obj[key]=input.value;
        if(key==='type')updateKind(obj,before);
        if(key==='role'&&obj.role!=='custom')obj.customRole='';
        if(key==='strand'&&['forward','reverse'].includes(obj.strand))obj.reverse=obj.strand==='reverse';
        if (key==='width' || key==='height') {
          for (const n of scene.nodes) {
            n.x=Math.min(n.x,scene.width);
            n.y=Math.min(n.y,scene.height);
            n.w=Math.min(n.w,scene.width);
            n.h=Math.min(n.h,scene.height);
          }
        }
        render(event==='input'?input:null);
        saveDraft();
      });
      input.addEventListener('blur',()=>{editSession=null;});
    }
  }
  bind(pageFields,()=>scene);
  bind(nodeFields,selectedNode);
  bind(edgeFields,selectedEdge);

  get('parent').onchange=()=>{
    const n=selectedNode(),id=get('parent').value;
    if(!n||!featureTypes.has(n.type))return;
    commit(()=>{if(id)n.backboneId=id;else detachReference(n);});
  };
  get('add-role').onclick=()=>{
    const role=get('role-add').value,entry=roleMap.get(role);
    if(entry){add(entry.type,null,role);if(role==='custom')get('custom-role').focus();}
    else{get('role-add').focus();status('请先选择要添加的元件类别。');}
  };
  get('strand-audit').addEventListener('toggle',updateInventory);
  get('strand-rows').onclick=event=>{
    const b=event.target.closest('button[data-inspect]');
    if(b){pick(b.dataset.inspect);editSelection();}
  };
  function boardPoint(event) {
    const svg=canvas.querySelector('svg');
    const matrix=svg.getScreenCTM();
    if (!matrix) return {x:0,y:0};
    return new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
  }
  const snapped=value=>scene.snap?Math.round(value/10)*10:Math.round(value);
  function hit(event) {
    return event.target.closest('[data-node],[data-edge]');
  }
  canvas.addEventListener('pointerdown',event=>{
    if (event.button!==0) return;
    const target=hit(event);
    const id=target?.dataset.node||target?.dataset.edge;
    if (tool==='link') {
      if (id) {event.preventDefault();pickForConnection(id);}
      return;
    }
    if (!id) {if (selected) pick('');return;}
    const handle=event.target.closest('[data-handle]')?.dataset.handle;
    const item=getNode(id)||getEdge(id);
    const pt=boardPoint(event);
    event.preventDefault();
    canvas.focus({preventScroll:true});
    pick(id);
    if (!target.dataset.node && handle!=='bend') return;
    canvas.setPointerCapture(event.pointerId);
    drag={pointer:event.pointerId,handle,start:pt,item,base:{...item},before:record(),changed:false};
  });
  canvas.addEventListener('pointermove',event=>{
    if (!drag || drag.pointer!==event.pointerId) return;
    const pt=boardPoint(event);
    const {item,base,handle,start}=drag;
    const dx=pt.x-start.x,dy=pt.y-start.y;
    if (!drag.changed && Math.hypot(dx,dy)<2) return;
    event.preventDefault();
    if (!drag.changed) {
      history.push(drag.before);
      if (history.length>80) history.shift();
      future.length=0;
      drag.changed=true;
    }
    if (handle==='resize') {
      const angle=presentedNode(base).angle*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
      item.w=clamp(snapped(base.w+(cos*dx+sin*dy)*2),16,scene.width);
      item.h=clamp(snapped(base.h+(-sin*dx+cos*dy)*2),12,scene.height);
    } else if (handle==='bend') {
      const a=getNode(item.from),b=getNode(item.to);
      const lx=b.x-a.x,ly=b.y-a.y,len=Math.hypot(lx,ly)||1;
      item.bend=clamp(snapped(base.bend+(-ly*dx+lx*dy)/len),-560,560);
    } else {
      item.x=clamp(snapped(base.x+dx),0,scene.width);
      item.y=clamp(snapped(base.y+dy),0,scene.height);
    }
    render();
  });
  function finishDrag(event) {
    if (!drag || drag.pointer!==event.pointerId) return;
    if (drag.changed) saveDraft();
    drag=null;
  }
  canvas.addEventListener('pointerup',finishDrag);
  canvas.addEventListener('pointercancel',finishDrag);
  canvas.addEventListener('lostpointercapture',finishDrag);
  get('objects').addEventListener('click',e=>{
    const btn=e.target.closest('[data-pick]');
    if (!btn) return;
    if (tool==='link') pickForConnection(btn.dataset.pick);
    else pick(btn.dataset.pick);
    const replaced=Array.from(get('objects').children).find(button=>button.dataset.pick===btn.dataset.pick);
    replaced?.focus({preventScroll:true});
  });
  get('palette').addEventListener('click',e=>{
    const btn=e.target.closest('[data-add]');
    if (btn) add(btn.dataset.add);
  });
  for (const tile of get('palette').querySelectorAll('[data-add]')) tile.draggable=true;
  get('palette').addEventListener('dragstart',e=>{
    const tile=e.target.closest('[data-add]');
    if (!tile) return;
    e.dataTransfer.setData('application/x-workbench-vector-symbol',tile.dataset.add);
    e.dataTransfer.effectAllowed='copy';
  });
  canvas.addEventListener('dragover',e=>{
    if (!e.dataTransfer.types.includes('application/x-workbench-vector-symbol')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect='copy';
  });
  canvas.addEventListener('drop',e=>{
    const type=e.dataTransfer.getData('application/x-workbench-vector-symbol');
    if (!Object.hasOwn(names,type)) return;
    e.preventDefault();
    add(type,boardPoint(e));
  });

  const layer=delta=>{
    const index=scene.nodes.indexOf(selectedNode());
    const to=index+delta;
    if (index<0 || to<0 || to>=scene.nodes.length) return;
    commit(()=>scene.nodes.splice(to,0,scene.nodes.splice(index,1)[0]));
  };
  get('forward').onclick=()=>layer(1);
  get('backward').onclick=()=>layer(-1);
  get('tool-select').onclick=()=>setTool('select');
  get('tool-link').onclick=()=>setTool('link');
  get('copy').onclick=()=>{
    const n=selectedNode();
    const e=selectedEdge();
    if (n && scene.nodes.length<200) commit(()=>{
      const copy={...n,id:allocate('n'),referenceKey:newKey(),x:Math.min(scene.width,n.x+20),y:Math.min(scene.height,n.y+20)};
      scene.nodes.push(copy);
      selected=copy.id;
    });
    else if (e && scene.edges.length<300) commit(()=>{
      const copy={...e,id:allocate('e'),referenceKey:newKey(),bend:clamp(e.bend+36,-560,560)};
      scene.edges.push(copy);
      selected=copy.id;
    });
  };
  get('delete').onclick=()=>{
    if (!selected) return;
    commit(()=>{
      detachChildren(selected);
      scene.nodes=scene.nodes.filter(n=>n.id!==selected);
      scene.edges=scene.edges.filter(e=>![e.id,e.from,e.to].includes(selected));
      selected='';
    },'已删除所选对象，可撤销。');
  };
  get('new').onclick=()=>commit(()=>{
    scene=starter(get('layout').value);
    selected='';
    setTool('select');
  },'已新建画布，可撤销。');
  get('undo').onclick=()=>restore(history,future);
  get('redo').onclick=()=>restore(future,history);
  get('zoom').onclick=()=>{
    zoomed=!zoomed;
    get('zoom').textContent=zoomed?'适应宽度':'原图大小';
    get('zoom').setAttribute('aria-pressed',String(zoomed));
    board();
    canvas.dataset.zoomed=String(zoomed);
    if(zoomed)centerSelection();else{canvas.scrollLeft=0;canvas.scrollTop=0;}
  };
  root.addEventListener('keydown',event=>{
    if (event.target.closest('input,textarea,select')) return;
    const shortcut=event.ctrlKey||event.metaKey;
    if (shortcut && event.key.toLowerCase()==='z') {event.preventDefault();restore(event.shiftKey?future:history,event.shiftKey?history:future);return;}
    if (shortcut && event.key.toLowerCase()==='y') {event.preventDefault();restore(future,history);return;}
    if (event.key==='Escape') {setTool('select');return;}
    if (!canvas.contains(event.target)) return;
    if (['Enter',' '].includes(event.key) && hit(event)) {
      event.preventDefault();
      const id=hit(event).dataset.node||hit(event).dataset.edge;
      if (tool==='link') pickForConnection(id); else pick(id);
      canvas.focus({preventScroll:true});
      return;
    }
    if (event.key==='Delete') {event.preventDefault();get('delete').click();return;}
    const offsets={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    const n=selectedNode();
    if (!n || !Object.hasOwn(offsets,event.key)) return;
    event.preventDefault();
    const [dx,dy]=offsets[event.key];
    const step=event.shiftKey?1:10;
    commit(()=>{n.x=clamp(n.x+dx*step,0,scene.width);n.y=clamp(n.y+dy*step,0,scene.height);});
  });

  for (const [name,fill,stroke] of tones) {
    const b=document.createElement('button');
    b.type='button';
    b.textContent=name;
    b.style.setProperty('--vc-swatch',fill);
    b.style.setProperty('--vc-chip',fill);
    b.style.setProperty('--vc-chip-line',stroke);
    b.onclick=()=>{
      const n=selectedNode(),e=selectedEdge();
      if (!n&&!e) {status('请选择要应用配色的对象。');return;}
      commit(()=>{
        if (n) n.fill=fill;
        (n||e).stroke=stroke;
      });
    };
    get('swatches').append(b);
  }
  get('load').onclick=()=>get('file').click();
  get('file').addEventListener('change',async event=>{
    const file=event.target.files[0];
    event.target.value='';
    if (!file) return;
    try {
      if (file.size>32000000) throw new Error('工程文件需小于 32 MB。');
      const raw=JSON.parse(await file.text());
      const incoming=normalize(raw);
      if(raw.references){const refs=research.clean(raw.references);research.merge(refs);}
      commit(()=>{scene=incoming;selected='';setTool('select');},'工程已打开。');
    } catch(error) {
      status(error instanceof SyntaxError?'无法解析 JSON 工程，已保留当前画布。':error.message,'warning');
    }
  });
  function download(blob,extension) {
    const filename=(scene.title.trim()||'载体示意图').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_');
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;
    link.download=filename+'.'+extension;
    root.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  function svgBlob() {
    const markup=exportScene();
    return new Blob([markup],{type:'image/svg+xml;charset=utf-8'});
  }
  get('save').onclick=()=>download(new Blob([JSON.stringify(portableScene(),null,2)],{type:'application/json;charset=utf-8'}),'json');
  get('svg').onclick=()=>download(svgBlob(),'svg');
  get('png').onclick=async ()=>{
    const url=URL.createObjectURL(svgBlob());
    try {
      const image=new Image();
      image.src=url;
      await image.decode();
      const out=document.createElement('canvas');
      out.width=image.naturalWidth*2;
      out.height=image.naturalHeight*2;
      out.getContext('2d').drawImage(image,0,0,out.width,out.height);
      const blob=await new Promise(resolve=>out.toBlob(resolve,'image/png'));
      if (!blob) throw new Error('PNG');
      download(blob,'png');
    } catch {
      status('无法转换 PNG，可使用 SVG。','warning');
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  function strandEvidenceKey(n){
    if(!n||(!backbone(n.type)&&!featureTypes.has(n.type)))return '';
    const geometry=backbone(n.type)?n.type:'feature';
    const parent=n.backboneId&&getNode(n.backboneId);
    const frame=parent?parent.type+':'+parent.referenceKey:'local';
    return n.referenceKey+':strand:'+geometry+':'+n.strand+':'+frame;
  }
  function sourceEntries(){
    const entries=[];
    for(const item of [...scene.nodes,...scene.edges]){
      const name=item.type?label(item):[label(getNode(item.from))+' → '+label(getNode(item.to)),item.label].filter(Boolean).join(' · ');
      entries.push([item.referenceKey,'对象 '+name]);
      const key=strandEvidenceKey(item);
      if(key){
        const frame=item.backboneId&&getNode(item.backboneId);
        const description=orientationText(item).split(' · ')[0]+(frame?'（'+label(frame)+'）':'');
        entries.push([key,'链向 '+name+' · '+description]);
      }
    }
    return entries;
  }
  function bindingKeys(){return sourceEntries().map(([key])=>key);}
  function evidenceLines(){
    return sourceEntries().flatMap(([key,claim])=>{
      const reference=research.formatBinding(key);
      return reference?[claim+'　'+reference]:[];
    });
  }
  function mountStrandBinding(item){
    const host=get('strand-ref');
    const key=strandEvidenceKey(item);
    host.parentElement.hidden=!key;
    if(!key){host.removeAttribute('data-wb-ref');host.replaceChildren();return;}
    if(host.dataset.wbRef!==key)research.pickBinding(host,key);
  }
  function cleanProof(raw,ids){
    const s=raw&&typeof raw==='object'?raw:{};
    return {
      title:words(s.title,120),caption:words(s.caption,600),
      ids:Array.isArray(s.ids)?[...new Set(s.ids.filter(v=>typeof v==='string'&&ids.has(v)))].slice(0,500):null
    };
  }
  function proofSettings(){
    return cleanProof(scene.proof,new Set([...scene.nodes,...scene.edges].map(v=>v.id)));
  }
  function notifyVectorView(){
    window.dispatchEvent(new CustomEvent('wb-vector-updated',{detail:{selected}}));
  }
  const entries=()=>[...scene.nodes,...scene.edges].map(item=>{
    const src=item.from&&getNode(item.from),dst=item.to&&getNode(item.to);
    const angle=(item.angle||0)*Math.PI/180;
    const pos=src&&dst?window.workbenchEdgeMidpoint(item,presentedNode(src),presentedNode(dst)):
      item.type==='ring'?{x:item.x+Math.sin(angle)*item.h/2,y:item.y-Math.cos(angle)*item.h/2}:item;
    const key=strandEvidenceKey(item);
    return {id:item.id,label:label(item),kind:item.type?roleName(item):edgeNames[item.kind],
      direction:key?orientationText(item):'不适用',objectRef:research.formatBinding(item.referenceKey),
      strandRef:key?research.formatBinding(key):'',x:pos.x,y:pos.y};
  });
  window.WBVectorView={
    draftId:()=>scene.draftId,
    getScene:()=>JSON.parse(encode(displayScene())),
    getProof:proofSettings,
    setProof(raw,control){
      const next=cleanProof(raw,new Set([...scene.nodes,...scene.edges].map(v=>v.id)));
      if(encode(next)===encode(proofSettings()))return;
      if(!control||editSession!==control)checkpoint();
      editSession=control||null;
      scene.proof=next;
      get('undo').disabled=!history.length;get('redo').disabled=!future.length;
      saveDraft('图版校样已保存在当前浏览器。');
      notifyVectorView();
    },
    svg(){
      const s=displayScene(true);
      return new XMLSerializer().serializeToString(window.workbenchVectorRender({...s,title:'',note:'',source:''}));
    },
    entries,select(id){if(getNode(id)||getEdge(id))pick(id);},
    getSelected:()=>selected
  };
  function portableScene(){
    const refs=research.collection(bindingKeys());
    const project={...scene,proof:proofSettings()};
    return refs.records.length?{...project,references:refs}:project;
  }
  function composedVector() {
    return new XMLSerializer().serializeToString(window.workbenchVectorRender(displayScene(true)));
  }
  function displayScene(forComposition=false){
    const map=item=>{
      const ref=research.getBinding(item.referenceKey);
      if(!ref)return item;
      const value=forComposition?'illustrative':({'原文明示':'documented','据图推断':'illustrative','待核实':'pending'})[ref.status];
      return {...item,evidence:value};
    };
    return {...scene,nodes:scene.nodes.map(n=>map(presentedNode(n))),edges:scene.edges.map(map)};
  }
  function exportScene() {
    const lines=evidenceLines();
    const paper=displayScene();
    if(lines.length)paper.note=[scene.note,...lines].filter(Boolean).join('\n');
    return new XMLSerializer().serializeToString(window.workbenchVectorRender(paper));
  }
  function mountBinding(item){
    mountStrandBinding(item);
    get('object-ref-field').hidden=!item;
    const host=get('ref');
    const connected=!!(item&&research.getBinding(item.referenceKey));
    for(const id of ['evidence','edge-evidence'])get(id).closest('label').hidden=connected;
    if(!item){
      host.hidden=true;host.removeAttribute('data-wb-ref');host.replaceChildren();return;
    }
    host.hidden=false;
    if(host.dataset.wbRef!==item.referenceKey)research.pickBinding(host,item.referenceKey);
  }
  window.addEventListener('wb-evidence-changed',()=>{
    mountBinding(selectedNode()||selectedEdge());board();
    if(bindingKeys().some(k=>research.getBinding(k)))saveDraft();
  });
  research.registerPanel({id:'vector',title:'载体示意图',svg:composedVector,
    caption:()=>[scene.title,scene.note,scene.source].filter(Boolean).join(' · '),sourceKeys:bindingKeys,sourceLabels:()=>Object.fromEntries(sourceEntries())});
  render();
  if (migrated) saveDraft('已将旧版草稿转换为可自由编辑的画布。');
  else status('点击或拖入符号，选中后可移动或改文字。');
})();
