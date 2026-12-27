
(() => {
  'use strict';
  const data=JSON.parse(document.getElementById('wb-native-pathway-data').textContent);
  const catalog=new Map(data.maps.map(path=>[path.id,path]));
  const SVG='http://www.w3.org/2000/svg';
  const signs={effect:' → ',inhibition:' ⊣ ',association:' — ',contextual:' ⇢ '};
  const compact=value=>String(value||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();

  function create(tag,value,cls) {
    const el=document.createElement(tag);
    if(value!==undefined)el.textContent=value;
    if(cls)el.className=cls;
    return el;
  }
  function drawing(tag,attributes={},value) {
    const el=document.createElementNS(SVG,tag);
    for(const [name,text] of Object.entries(attributes))el.setAttribute(name,text);
    if(value!==undefined)el.textContent=value;
    return el;
  }
  function reference(value,label) {
    try {
      const url=new URL(value);
      if(url.protocol!=='https:'||url.username||url.password)return null;
      const link=create('a',label);
      link.href=url.href;
      link.target='_blank';
      link.rel='noopener noreferrer';
      return link;
    } catch { return null; }
  }
  function zoneOf(node) {
    const place=node.compartment||'';
    if(/读出|报告/.test(place))return 'readout';
    if(/背景|结局|未注明|按原文/.test(place))return 'context';
    if(/^(跨区|胞内多区)/.test(place))return 'between';
    const found=new Set();
    if(/胞外|细胞外|邻细胞膜|基质/.test(place))found.add('outside');
    if(/质膜|(?<!邻)细胞膜|细胞表面/.test(place))found.add('membrane');
    if(/胞质|细胞质|细胞溶胶|胞浆/.test(place))found.add('cytosol');
    if(/溶酶体|内质网|高尔基|内体|线粒体|囊泡|自噬体|细胞器|纤毛/.test(place))found.add('organelle');
    if(/细胞核|核内|核质|核膜/.test(place))found.add('nucleus');
    if(found.size>1)return 'between';
    return [...found][0]||'context';
  }
  function typeOf(edge) {
    if(Object.hasOwn(signs,edge.notation))return edge.notation;
    const text=String(edge.relation||'').trim();
    if(edge.kind==='inhibit'||/^(抑制|负向调控|限制|结合时限制|去磷酸化并降低)/.test(text))return 'inhibition';
    if(/^(结合|配体结合|配体与受体结合|结合受体及共受体|关联 MYC 蛋白周转)$/.test(text))return 'association';
    if(['indirect','model','summary'].includes(edge.kind)||/^(经|间接|在.*背景|原研究证实|通路相关)/.test(text))return 'contextual';
    return 'effect';
  }
  function neighbors(edges,selected,depth) {
    const seen=new Set([selected]);
    for(let hop=0;hop<depth;hop++){
      const collected=new Set(seen);
      for(const {from,to} of edges){
        if(seen.has(from))collected.add(to);
        if(seen.has(to))collected.add(from);
      }
      if(collected.size===seen.size)break;
      for(const id of collected)seen.add(id);
    }
    return seen;
  }

  function buildRoutes(locations, edges, canvas) {
    const width = canvas.width;
    const height = canvas.height;
    const plans = [];
    const ports = new Map();
    const routed = new Map();
    const occupied = [];

    function anchor(node, side, offset = 0, distance = 0) {
      if (side === "left") return [node.x - distance, node.y + node.h / 2 + offset];
      if (side === "right") return [node.x + node.w + distance, node.y + node.h / 2 + offset];
      if (side === "top") return [node.x + node.w / 2 + offset, node.y - distance];
      return [node.x + node.w / 2 + offset, node.y + node.h + distance];
    }

    function registerPort(plan, endpoint, id, node, other, side) {
      const verticalSide = side === "left" || side === "right";
      const delta = verticalSide
        ? other.y + other.h / 2 - node.y - node.h / 2
        : other.x + other.w / 2 - node.x - node.w / 2;
      const key = id + "\u0000" + side;
      if (!ports.has(key)) ports.set(key, []);
      ports.get(key).push({ plan, endpoint, delta, span: verticalSide ? node.h : node.w });
    }

    for (const { edge, index } of edges) {
      const source = locations.get(edge.from);
      const target = locations.get(edge.to);
      if (!source || !target) continue;

      const sameNode = source === target;
      const sourceX = source.x + source.w / 2;
      const targetX = target.x + target.w / 2;
      const sourceY = source.y + source.h / 2;
      const targetY = target.y + target.h / 2;
      const stacked = source.col === target.col || Math.abs(sourceX - targetX) < 1;
      const feedback = sameNode || edge.kind === "feedback" || (!stacked && targetX < sourceX);
      let sourceSide = "right";
      let targetSide = "left";
      if (sameNode) {
        sourceSide = "right";
        targetSide = "top";
      } else if (feedback) {
        const useTop = Math.min(source.y, target.y) > 24
          || Math.max(source.y + source.h, target.y + target.h) > height - 24;
        sourceSide = targetSide = useTop ? "top" : "bottom";
      } else if (stacked) {
        sourceSide = sourceY < targetY ? "bottom" : "top";
        targetSide = sourceY < targetY ? "top" : "bottom";
      }

      const plan = {
        edge, index, source, target, sourceSide, targetSide, feedback,
        rank: feedback ? 3 : Math.abs(sourceY - targetY) < 1 || stacked ? 0 : 1
      };
      plans.push(plan);
      registerPort(plan, "sourceOffset", edge.from, source, target, sourceSide);
      registerPort(plan, "targetOffset", edge.to, target, source, targetSide);
    }

    for (const entries of ports.values()) {
      entries.sort((a, b) => a.delta - b.delta || a.plan.index - b.plan.index);
      // Keep a same-row or same-column connection on the center of the card.
      const aligned = entries.findIndex(entry => Math.abs(entry.delta) < 1);
      const center = aligned < 0 ? (entries.length - 1) / 2 : aligned;
      const spread = Math.max(center, entries.length - 1 - center, 1);
      const gap = Math.min(12, Math.max(0, entries[0].span / 2 - 8) / spread);
      entries.forEach((entry, index) => {
        entry.plan[entry.endpoint] = (index - center) * gap;
      });
    }

    const rectangles = [...locations.entries()].map(([id, node]) => ({
      id, left: node.x, top: node.y, right: node.x + node.w, bottom: node.y + node.h
    }));

    function inCanvas([x, y]) {
      return x >= 0 && x <= width && y >= 0 && y <= height;
    }

    function clear(first, last, obstacles, skip) {
      if (!inCanvas(first) || !inCanvas(last)) return false;
      const [x1, y1] = first;
      const [x2, y2] = last;
      if (x1 !== x2 && y1 !== y2) return false;
      return !obstacles.some(rect => {
        if (rect.id === skip) return false;
        if (y1 === y2) {
          return y1 > rect.top && y1 < rect.bottom
            && Math.min(x1, x2) < rect.right && Math.max(x1, x2) > rect.left;
        }
        return x1 > rect.left && x1 < rect.right
          && Math.min(y1, y2) < rect.bottom && Math.max(y1, y2) > rect.top;
      });
    }

    function shorten(points) {
      const clean = [];
      for (const point of points) {
        const previous = clean.at(-1);
        if (previous && previous[0] === point[0] && previous[1] === point[1]) continue;
        const earlier = clean.at(-2);
        if (earlier && previous) {
          const vertical = earlier[0] === previous[0] && previous[0] === point[0]
            && (previous[1] - earlier[1]) * (point[1] - previous[1]) > 0;
          const horizontal = earlier[1] === previous[1] && previous[1] === point[1]
            && (previous[0] - earlier[0]) * (point[0] - previous[0]) > 0;
          if (vertical || horizontal) clean.pop();
        }
        clean.push(point);
      }
      return clean;
    }

    function segment(a, b) {
      const horizontal = a[1] === b[1];
      const axis = horizontal ? 0 : 1;
      return { horizontal, fixed: a[1 - axis], lo: Math.min(a[axis], b[axis]), hi: Math.max(a[axis], b[axis]) };
    }

    function laneCost(a, b) {
      const next = segment(a, b);
      let cost = 0;
      for (const used of occupied) {
        if (next.horizontal === used.horizontal) {
          const gap = Math.abs(next.fixed - used.fixed);
          if (gap >= 8) continue;
          const overlap = Math.min(next.hi, used.hi) - Math.max(next.lo, used.lo);
          if (overlap > 0) cost += overlap * (8 - gap) / 12;
          continue;
        }
        if (next.lo < used.fixed && used.fixed < next.hi
          && used.lo < next.fixed && next.fixed < used.hi) cost += 34;
      }
      return cost;
    }

    function travelCost(a, b, feedback) {
      return Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1])
        + (feedback ? 0 : Math.max(0, a[0] - b[0]) / 3) + laneCost(a, b);
    }

    function pathCost(points, feedback) {
      let cost = Math.max(0, points.length - 2) * 14;
      for (let i = 1; i < points.length; i++) cost += travelCost(points[i - 1], points[i], feedback);
      return cost;
    }

    function validAxis(values, max) {
      return [...new Set(values.filter(value => value >= 0 && value <= max))].sort((a, b) => a - b);
    }

    function gridPath(start, end, obstacles, feedback) {
      const xs = validAxis([2, width - 2, start[0], end[0],
        ...obstacles.flatMap(rect => [rect.left, rect.right])], width);
      const ys = validAxis([2, height - 2, start[1], end[1],
        ...obstacles.flatMap(rect => [rect.top, rect.bottom])], height);
      const cols = xs.length;
      const pointAt = cell => [xs[cell % cols], ys[Math.floor(cell / cols)]];
      const cellAt = point => ys.indexOf(point[1]) * cols + xs.indexOf(point[0]);
      const first = cellAt(start);
      const last = cellAt(end);
      const states = cols * ys.length * 3;
      const costs = new Float64Array(states).fill(Infinity);
      const previous = new Int32Array(states).fill(-1);
      // A sorted frontier keeps ties stable and remains small for a diagram grid.
      const frontier = [{ state: first * 3, cost: 0, estimate: 0 }];
      costs[first * 3] = 0;

      while (frontier.length) {
        const current = frontier.shift();
        if (current.cost !== costs[current.state]) continue;
        const cell = Math.floor(current.state / 3);
        if (cell === last) {
          const path = [];
          let state = current.state;
          while (state >= 0) {
            path.push(pointAt(Math.floor(state / 3)));
            state = previous[state];
          }
          return path.reverse();
        }

        const col = cell % cols;
        const row = Math.floor(cell / cols);
        const point = pointAt(cell);
        const direction = current.state % 3;
        for (const [dx, dy] of [[1, 0], [0, 1], [0, -1], [-1, 0]]) {
          const x = col + dx;
          const y = row + dy;
          if (x < 0 || x >= cols || y < 0 || y >= ys.length) continue;
          const next = [xs[x], ys[y]];
          if (!clear(point, next, obstacles)) continue;
          const nextDirection = dx ? 1 : 2;
          const state = (y * cols + x) * 3 + nextDirection;
          const cost = current.cost + travelCost(point, next, feedback)
            + (direction && direction !== nextDirection ? 14 : 0);
          if (cost >= costs[state]) continue;
          costs[state] = cost;
          previous[state] = current.state;
          const estimate = cost + Math.abs(next[0] - end[0]) + Math.abs(next[1] - end[1]);
          let lo = 0;
          let hi = frontier.length;
          while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            if (frontier[mid].estimate <= estimate) lo = mid + 1;
            else hi = mid;
          }
          frontier.splice(lo, 0, { state, cost, estimate });
        }
      }
      return null;
    }

    function route(plan, obstacles, pad, sourceSide, targetSide, sourceOffset, targetOffset) {
      const { edge, source, target, feedback } = plan;
      const start = anchor(source, sourceSide, sourceOffset);
      const end = anchor(target, targetSide, targetOffset);
      const a = anchor(source, sourceSide, sourceOffset, pad + 3);
      const b = anchor(target, targetSide, targetOffset, pad + 3);
      if (!clear(start, a, obstacles, edge.from) || !clear(b, end, obstacles, edge.to)) return null;
      if (start[0] === end[0] && start[1] === end[1]) return null;

      const viaX = x => [a, [x, a[1]], [x, b[1]], b];
      const viaY = y => [a, [a[0], y], [b[0], y], b];
      const choose = candidates => {
        let best = null;
        let bestCost = Infinity;
        for (const candidate of candidates) {
          const middle = shorten(candidate);
          if (middle.some((point, index) => index > 0 && !clear(middle[index - 1], point, obstacles))) continue;
          const points = shorten([start, ...middle, end]);
          const cost = pathCost(points, feedback);
          if (cost < bestCost) {
            best = points;
            bestCost = cost;
          }
        }
        return best;
      };

      const outerTop = Math.min(...obstacles.map(rect => rect.top));
      const outerBottom = Math.max(...obstacles.map(rect => rect.bottom));
      if (feedback && sourceSide === targetSide) {
        const top = sourceSide === "top";
        const frontier = top ? Math.min(source.y, target.y) : Math.max(source.y + source.h, target.y + target.h);
        const boundary = top ? outerTop : outerBottom;
        const sign = top ? -1 : 1;
        const levels = [frontier + sign * (pad + 12), frontier + sign * (pad + 24),
          boundary + sign * 7, boundary + sign * 18, top ? 3 : height - 3];
        const outside = choose(validAxis(levels, height).map(viaY));
        if (outside) return outside;
      }

      const xs = validAxis([a[0], b[0], (a[0] + b[0]) / 2, 3, width - 3,
        ...obstacles.flatMap(rect => [rect.left, rect.right])], width);
      const ys = validAxis([a[1], b[1], (a[1] + b[1]) / 2, 3, height - 3,
        outerTop - 7, outerBottom + 7, ...obstacles.flatMap(rect => [rect.top, rect.bottom])], height);
      const direct = choose([[a, b], ...xs.map(viaX), ...ys.map(viaY)]);
      if (direct) return direct;
      const around = gridPath(a, b, obstacles, feedback);
      return around && shorten([start, ...around, end]);
    }

    const padded = [8, 4, 0].map(pad => ({ pad, obstacles: rectangles.map(rect => ({
      id: rect.id, left: rect.left - pad, right: rect.right + pad,
      top: rect.top - pad, bottom: rect.bottom + pad
    })) }));
    const sides = ["right", "left", "top", "bottom"];
    plans.sort((a, b) => a.rank - b.rank || a.index - b.index);
    for (const plan of plans) {
      let points = null;
      for (const { pad, obstacles } of padded) {
        points = route(plan, obstacles, pad, plan.sourceSide, plan.targetSide, plan.sourceOffset, plan.targetOffset);
        if (points) break;
      }
      if (!points) {
        // A tight gutter can make the preferred ports inaccessible. Try other
        // sides against the actual card bounds, keeping any path obstacle-free.
        const { obstacles } = padded.at(-1);
        for (const sourceSide of [plan.sourceSide, ...sides.filter(side => side !== plan.sourceSide)]) {
          for (const targetSide of [plan.targetSide, ...sides.filter(side => side !== plan.targetSide)]) {
            points = route(plan, obstacles, 0, sourceSide, targetSide, 0, 0);
            if (points) break;
          }
          if (points) break;
        }
      }
      if (!points) continue;
      routed.set(plan.index, points);
      for (let i = 1; i < points.length; i++) occupied.push(segment(points[i - 1], points[i]));
    }
    return routed;
  }

  const layoutData=JSON.parse(document.getElementById('wb-native-pathway-layout').textContent);
  const geometryCache=new Map();
  const regionTitles={nucleus:'细胞核',organelle:'细胞器与内膜',membrane:'质膜'};
  const exteriorZones=new Set(['outside','context','readout']);

  function plan(path,nodes,edges,trace) {
    const design=layoutData[path.id];
    const slots=nodes.map(node=>design.nodes[node.id]);
    const axis=i=>[...new Set(slots.map(slot=>slot[i]))].sort((a,b)=>a-b);
    const columns=axis(0),rows=axis(1);
    const stepX=columns.length>=7?154:columns.length===6?174:185;
    const tileWidth=columns.length>=8?117:columns.length>=7?122:columns.length===6?135:145;
    const tileHeight=61,rowStep=105,top=75,left=33;
    const width=2*left+(columns.length-1)*stepX+tileWidth;
    const height=top+(rows.length-1)*rowStep+tileHeight+39;
    const locations=new Map();
    nodes.forEach((node,index)=>{
      const [sourceCol,sourceRow]=slots[index];
      const col=columns.indexOf(sourceCol),row=rows.indexOf(sourceRow);
      locations.set(node.id,{x:left+col*stepX,y:top+row*rowStep,w:tileWidth,h:tileHeight,
        col,row,sourceCol,sourceRow,zone:zoneOf(node)});
    });
    const canvas={width,height};
    const routes=buildRoutes(locations,edges,canvas);
    return {locations,routes,width,height,design,branches:trace?[]:design.branches||[]};
  }

  function encloses(box,rect) {
    return box.x>=rect.left && box.y>=rect.top &&
      box.x+box.w<=rect.right && box.y+box.h<=rect.bottom;
  }
  function bounds(boxes) {
    return {
      left:Math.min(...boxes.map(box=>box.x)),
      right:Math.max(...boxes.map(box=>box.x+box.w)),
      top:Math.min(...boxes.map(box=>box.y)),
      bottom:Math.max(...boxes.map(box=>box.y+box.h)),
    };
  }
  function drawBackdrop(graph,defs,items,prefix,width,height,branches) {
    const cell=items.filter(box=>!exteriorZones.has(box.zone));
    if(cell.length){
      const {left,right,top,bottom}=bounds(cell);
      const x=left-18,y=top-50;
      const frame={x,y,width:right+18-x,height:bottom+23-y,rx:27,class:'cm-cell-outline'};
      const inside=items.filter(box=>exteriorZones.has(box.zone) &&
        encloses(box,{left:x,right:x+frame.width,top:y,bottom:y+frame.height}));
      if(inside.length){
        const id=prefix+'-cell-mask';
        const mask=drawing('mask',{id,maskUnits:'userSpaceOnUse',x:0,y:0,width,height});
        mask.append(drawing('rect',{x:0,y:0,width,height,fill:'#fff'}));
        for(const box of inside)mask.append(drawing('rect',{x:box.x-9,y:box.y-8,
          width:box.w+18,height:box.h+16,rx:18,fill:'#000'}));
        defs.append(mask);
        frame.mask='url(#'+id+')';
      }
      graph.append(drawing('rect',frame));
      graph.append(drawing('text',{x:x+15,y:y+14,class:'cm-cell-title'},'胞内'));
    }
    const firstOutside=items.find(box=>box.zone==='outside');
    if(firstOutside)graph.append(drawing('text',{x:firstOutside.x,y:firstOutside.y-22,class:'cm-cell-title cm-outside-title'},'胞外'));

    for(const [zone,label] of Object.entries(regionTitles)){
      const pool=items.filter(box=>box.zone===zone);
      const runs=[];
      for(const box of pool.sort((a,b)=>a.row-b.row||a.col-b.col)){
        const last=runs.at(-1);
        if(last&&last.at(-1).row===box.row&&last.at(-1).col+1===box.col)last.push(box);
        else runs.push([box]);
      }
      for(const run of runs){
        const {left,right,top,bottom}=bounds(run);
        graph.append(drawing('rect',{x:left-9,y:top-20,width:right-left+18,
          height:bottom-top+30,rx:17,class:'cm-zone cm-zone-'+zone,'data-zone':zone}));
        graph.append(drawing('text',{x:left+3,y:top-7,class:'cm-zone-title'},label));
      }
    }
    for(const {row,start,end,label} of branches){
      const branch=items.filter(box=>box.sourceRow===row&&box.sourceCol>=start&&box.sourceCol<=end);
      if(!branch.length)continue;
      const {left,right,top}=bounds(branch);
      const x=Math.max(left,firstOutside&&firstOutside.sourceRow===row&&firstOutside.x===left?left+54:left);
      const y=top-22;
      graph.append(drawing('text',{x,y,class:'cm-branch-title'},label));
      const lineStart=x+textWidth(label,11)+13;
      if(lineStart<right-12)graph.append(drawing('line',{x1:lineStart,x2:right,y1:y-4,y2:y-4,class:'cm-branch-rule'}));
    }
  }

  function textWidth(text,size) {
    return [...text].reduce((width,letter)=>{
      if(/[\u2e80-\u9fff\uac00-\ud7ff\u3000-\u303f\uff00-\uffef]/u.test(letter))return width+size;
      if(/[ MW@]/.test(letter))return width+size*(letter===' '?.33:.85);
      if(/[A-Z0-9]/.test(letter))return width+size*.69;
      return width+size*.61;
    },0);
  }
  function wrapLabel(value,width) {
    const text=value.trim();
    const room=width-18;
    if(textWidth(text,14)<=room*1.08)return [text];
    const han=/\p{Script=Han}/u;
    let wordBreak=0,hanBreak=0;
    for(let i=1;i<text.length;i++){
      const head=text.slice(0,i);
      if(textWidth(head,14)>room)break;
      const before=text[i-1],next=text[i];
      if(/[\s／/–]/.test(before)||/[（(]/.test(next)||(/[\s／/]/.test(next)&&!/[（(]/.test(before)))wordBreak=i;
      if(han.test(before)&&han.test(next))hanBreak=i;
    }
    if(wordBreak===0&&hanBreak===0)return [text];
    const middle=wordBreak||hanBreak;
    return [text.slice(0,middle).trim(),text.slice(middle).trim()].filter(Boolean);
  }
  function writeText(parent,value,x,y,width,size,cls) {
    const attrs={x,y,class:cls,'text-anchor':'middle'};
    if(textWidth(value,size)>width){
      attrs.textLength=width;
      attrs.lengthAdjust='spacingAndGlyphs';
    }
    parent.append(drawing('text',attrs,value));
  }
  function activate(target,action) {
    target.addEventListener('click',action);
    target.addEventListener('keydown',event=>{
      if(event.key==='Enter'||event.key===' '){
        event.preventDefault();
        action(event);
      }
    });
  }
  function nodeBox(graph,node,box,label,active,onChoose) {
    const {x,y,w,h,zone}=box;
    const kind=node.classification==='reporter'?' cm-gene-reporter':'';
    const name=drawing('g',{class:'cm-gene cm-gene-'+zone+kind,'data-node-id':node.id,
      'data-active':String(active),'aria-pressed':String(active),'aria-label':'查看 '+node.label,
      tabindex:'0',role:'button',transform:'translate('+x+' '+y+')'});
    name.append(drawing('title',{},node.label+' · '+node.compartment));
    name.append(drawing('rect',{x:0,y:0,width:w,height:h,rx:zone==='outside'?24:12,class:'cm-node-bg'}));
    const lines=wrapLabel(label,w);
    const firstBaseline=lines.length===1?26:20;
    for(const [i,line] of lines.entries()){
      writeText(name,line,w/2,firstBaseline+i*16,w-16,14,'cm-node-text');
    }
    writeText(name,node.compartment,w/2,lines.length===1?45:51,w-15,10.7,'cm-location');
    activate(name,()=>onChoose(node.id,true));
    graph.append(name);
  }
  function marker(id,kind) {
    const stop=kind==='inhibition';
    const mark=drawing('marker',{id,viewBox:'0 0 12 12',
      refX:stop?9:11,refY:6,markerWidth:11,markerHeight:11,
      orient:'auto',markerUnits:'userSpaceOnUse'});
    mark.append(drawing('path',{d:stop?'M 9 .5 V 11.5':'M .5 .7 L 11.5 6 L .5 11.3 Z',
      class:stop?'cm-marker-stop':'cm-marker-tip'}));
    return mark;
  }
  function rounded(points) {
    if(points.length<2)return '';
    let path='M '+points[0].join(' ');
    for(let i=1;i<points.length-1;i++){
      const [x,y]=points[i];
      const [a,b]=points[i-1],[c,d]=points[i+1];
      const size=Math.min(6,Math.hypot(x-a,y-b)/2,Math.hypot(c-x,d-y)/2);
      const start=[x-Math.sign(x-a)*size,y-Math.sign(y-b)*size];
      const end=[x+Math.sign(c-x)*size,y+Math.sign(d-y)*size];
      path+=' L '+start.join(' ')+' Q '+x+' '+y+' '+end.join(' ');
    }
    return path+' L '+points.at(-1).join(' ');
  }
  function candidateBadge(points,occupied,boxes,canvas) {
    const segments=points.slice(1).map(([x,y],index)=>{
      const [a,b]=points[index];
      return {x,y,a,b,length:Math.hypot(x-a,y-b)};
    }).sort((a,b)=>b.length-a.length);
    for(const radius of [10,8,6]){
      for(const {x,y,a,b,length} of segments){
        if(length<radius*2)continue;
        for(let i=0;i<=Math.floor(length/6);i++){
          const offset=i===0?0:Math.ceil(i/2)*(i%2?1:-1)*6;
          const ratio=.5+offset/length;
          if(ratio<.08||ratio>.92)continue;
          const px=a+(x-a)*ratio,py=b+(y-b)*ratio;
          if(px<radius||py<radius||px>canvas.width-radius||py>canvas.height-radius)continue;
          if(boxes.some(box=>px>box.x-radius&&px<box.x+box.w+radius&&py>box.y-radius&&py<box.y+box.h+radius))continue;
          if(occupied.some(badge=>Math.hypot(px-badge.x,py-badge.y)<radius+badge.r+3))continue;
          return {x:px,y:py,r:radius};
        }
      }
    }
    const longest=segments[0];
    return {x:(longest.a+longest.x)/2,y:(longest.b+longest.y)/2,r:6};
  }
  function draw(path,node,scope,prefix,nodes,key,onChoose,onStep) {
    const visible=new Set(nodes.map(item=>item.id));
    const edges=path.edges.map((edge,index)=>({edge,index})).filter(({edge})=>visible.has(edge.from)&&visible.has(edge.to));
    let layout=geometryCache.get(key);
    if(!layout){
      layout=plan(path,nodes,edges,scope==='trace');
      geometryCache.set(key,layout);
    }
    const {locations,routes,width,height,design,branches}=layout;
    const titleId=prefix+'-svg-title',descId=prefix+'-svg-desc';
    const heading=path.title+'细胞内机制图';
    const graph=drawing('svg',{viewBox:'0 0 '+width+' '+height,width,height,class:'cm-diagram',
      role:'group','aria-label':heading,'aria-labelledby':titleId,'aria-describedby':descId,
      'data-cm-layout':'flow'});
    graph.style.setProperty('--cm-width',width+'px');
    graph.append(drawing('title',{id:titleId},heading));
    graph.append(drawing('desc',{id:descId},(scope==='trace'?'节点追踪：':'整体机制：')+
      '节点按作用顺序排布，节点内标明位置，编号可打开关系详情。'));
    const defs=drawing('defs');
    defs.append(marker(prefix+'-head','effect'),marker(prefix+'-stop','inhibition'));
    graph.append(defs);
    const boxes=[...locations.values()];
    drawBackdrop(graph,defs,boxes,prefix,width,height,branches);
    for(const {edge,index} of edges){
      const points=routes.get(index);
      const kind=typeOf(edge);
      const selected=edge.from===node.id||edge.to===node.id;
      const line=drawing('path',{d:rounded(points),
        class:'cm-wire cm-'+kind+(selected?' cm-wire-selected':''),'data-cm-wire':index+1});
      if(kind!=='association')line.setAttribute('marker-end','url(#'+prefix+(kind==='inhibition'?'-stop':'-head')+')');
      line.append(drawing('title',{},edge.relation));
      graph.append(line);
    }
    for(const item of nodes)nodeBox(graph,item,locations.get(item.id),design.labels?.[item.id]||item.label,
      node.id===item.id,onChoose);
    const badges=[];
    for(const {edge,index} of edges){
      const position=candidateBadge(routes.get(index),badges,boxes,layout);
      badges.push(position);
      const {x,y,r}=position;
      const selected=edge.from===node.id||edge.to===node.id;
      const badge=drawing('g',{transform:'translate('+x+' '+y+')',class:'cm-step-token',
        role:'button',tabindex:'0','aria-pressed':'false','aria-label':'关系 '+(index+1)+' '+edge.relation,
        'data-nearby':String(selected),'data-cm-step':index+1,
        'aria-haspopup':'dialog','aria-controls':prefix+'-edge-evidence'});
      badge.append(drawing('title',{},edge.relation),drawing('circle',{r}),
        drawing('text',{y:r<8?2.8:3.4,'text-anchor':'middle',class:r<8?'cm-small-number':''},String(index+1)));
      activate(badge,event=>onStep(index,badge,event.type==='keydown'));
      graph.append(badge);
    }
    return {graph,locations,width,key};
  }

  function mount(id,paths) {
    const host=document.getElementById(id);
    if(!host||!paths.length)return null;
    const local=name=>host.querySelector('[data-nm-'+name+']');
    const modeButtons=[...host.querySelectorAll('[data-cm-mode]')];
    const pathSelect=local('path'),nodeSelect=local('node'),status=local('status'),view=local('view'),notes=local('notes');
    const next=local('next'),prev=local('prev');
    const overview=host.querySelector('[data-cm-summary]');
    const allDetails=host.querySelector('[data-cm-all]');
    const allSteps=host.querySelector('[data-cm-all-steps]');
    const inspector=host.querySelector('[data-cm-step-card]');
    const inspectorRows=inspector.querySelector('ol');
    const close=inspector.querySelector('[data-cm-dismiss]');
    const locate=host.querySelector('[data-cm-locate]');
    const scrollHint=host.querySelector('[data-cm-scroll-hint]');
    const detailsButton=host.querySelector('[data-cm-node-details]');
    const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
    const popup=typeof inspector.showPopover==='function';
    if(!popup)inspector.removeAttribute('popover');
    const known=new Map(paths.map(path=>[path.id,path]));
    let path=paths[0],node=path.nodes[0],scope='whole',geometry=null;
    let stepSource=null;
    pathSelect.replaceChildren(...paths.map(path=>new Option(path.title,path.id)));
    pathSelect.closest('label').hidden=paths.length===1;

    function linkToStep(item,index) {
      const row=create('li',undefined,'cm-evidence-row');
      row.dataset.step=String(index+1);
      const source=path.nodes.find(node=>node.id===item.from);
      const target=path.nodes.find(node=>node.id===item.to);
      const sign=signs[typeOf(item)];
      const title=create('strong',(index+1)+' · '+source.label+sign+target.label);
      row.append(title,create('span',item.relation,'cm-event'));
      if(item.detail)row.append(create('p',item.detail));
      if(item.condition)row.append(create('p',item.condition,'cm-condition'));
      if(item.evidence)row.append(create('p',item.evidence,'cm-condition'));
      const ref=reference(item.source||path.source,'查原始依据 ↗');
      if(ref)row.append(ref);
      return row;
    }
    function clearStep() {
      if(inspector.hidden)return;
      stepSource?.setAttribute('aria-pressed','false');
      view.querySelector('.cm-wire-current')?.classList.remove('cm-wire-current');
      inspector.hidden=true;
      inspectorRows.replaceChildren();
      stepSource=null;
    }
    function dismissStep(restoreFocus=false) {
      const source=stepSource;
      if(popup&&inspector.matches(':popover-open'))inspector.hidePopover();
      clearStep();
      if(restoreFocus&&source?.isConnected)source.focus({preventScroll:true});
    }
    function showStep(index,source,fromKeyboard) {
      const edge=path.edges[index];
      if(!edge)return;
      stepSource?.setAttribute('aria-pressed','false');
      view.querySelector('.cm-wire-current')?.classList.remove('cm-wire-current');
      stepSource=source;
      source.setAttribute('aria-pressed','true');
      view.querySelector('[data-cm-wire="'+(index+1)+'"]')?.classList.add('cm-wire-current');
      inspectorRows.replaceChildren(linkToStep(edge,index));
      inspector.hidden=false;
      inspector.scrollTop=0;
      if(popup&&!inspector.matches(':popover-open'))inspector.showPopover();
      if(fromKeyboard)close.focus({preventScroll:true});
    }
    function updateLocate() {
      const canPan=view.clientWidth>0&&view.scrollWidth>view.clientWidth+2;
      locate.hidden=!canPan;
      scrollHint.hidden=!canPan;
      return canPan;
    }
    function focusViewport(animate=false) {
      if(!updateLocate()||!geometry)return;
      const figure=geometry.graph.getBoundingClientRect();
      const viewport=view.getBoundingClientRect();
      const position=geometry.locations.get(node.id);
      const scale=figure.width/geometry.width;
      const start=figure.left-viewport.left+view.scrollLeft+position.x*scale;
      const end=start+position.w*scale;
      if(start>=view.scrollLeft+8&&end<=view.scrollLeft+view.clientWidth-8)return;
      const left=Math.max(0,Math.min(view.scrollWidth-view.clientWidth,(start+end)/2-view.clientWidth/2));
      view.scrollTo({left,behavior:animate&&!reducedMotion.matches?'smooth':'instant'});
    }
    function focusNode() {
      geometry.graph.querySelector('[data-node-id="'+CSS.escape(node.id)+'"]')?.focus({preventScroll:true});
    }
    function highlightNode() {
      for(const card of geometry.graph.querySelectorAll('[data-node-id]')){
        const active=String(card.dataset.nodeId===node.id);
        card.dataset.active=active;
        card.setAttribute('aria-pressed',active);
      }
      const sharesNode=edge=>edge.from===node.id||edge.to===node.id;
      for(const wire of geometry.graph.querySelectorAll('[data-cm-wire]')){
        wire.classList.toggle('cm-wire-selected',sharesNode(path.edges[Number(wire.dataset.cmWire)-1]));
      }
      for(const badge of geometry.graph.querySelectorAll('[data-cm-step]')){
        badge.dataset.nearby=String(sharesNode(path.edges[Number(badge.dataset.cmStep)-1]));
      }
    }
    function navigateDiagram(event) {
      if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
      if(event.target===view&&event.key==='Enter'){
        event.preventDefault();
        focusViewport();
        focusNode();
        return;
      }
      const directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
      const direction=directions[event.key];
      const from=event.target.closest?.('[data-node-id]')?.dataset.nodeId;
      if(!direction||!from)return;
      event.preventDefault();
      const [dx,dy]=direction;
      const start=geometry.locations.get(from);
      let target=null,best=Infinity;
      for(const [id,position] of geometry.locations){
        const x=position.x-start.x,y=position.y-start.y;
        const forward=x*dx+y*dy;
        if(forward<=0)continue;
        const score=forward+2*Math.abs(x*dy-y*dx);
        if(score<best){target=id;best=score;}
      }
      if(target)setNode(target,true);
    }
    function drawSummary() {
      overview.replaceChildren();
      if(path.summary)overview.append(create('p',path.summary));
      if(path.conditions)overview.append(create('p',path.conditions,'cm-condition'));
      const origin=reference(path.source,'通路资料 ↗');
      if(origin)overview.append(origin);
      if(path.researchUpdate){
        const link=create('a',path.researchUpdate.label+' ↗','de-map-link');
        link.href=path.researchUpdate.route;
        link.setAttribute('data-de-map-link','');
        overview.append(link);
      }
      allSteps.replaceChildren(...path.edges.map(linkToStep));
      allDetails.querySelector('summary').textContent='查看全图 '+path.edges.length+' 条机制关系和证据';
      allDetails.open=false;
    }
    function render() {
      dismissStep();
      const seen=scope==='trace'?neighbors(path.edges,node.id,2):null;
      const nodes=seen?path.nodes.filter(item=>seen.has(item.id)):path.nodes;
      const key=path.id+' '+(seen?nodes.map(item=>item.id).join(' '):'whole');
      if(geometry?.key===key)highlightNode();
      else{
        geometry=draw(path,node,scope,id,nodes,key,setNode,showStep);
        view.replaceChildren(geometry.graph);
      }
      focusViewport();
      const i=path.nodes.indexOf(node);
      status.textContent='节点 '+(i+1)+' / '+path.nodes.length+' · '+node.label;
      status.dataset.path=path.id;
      status.dataset.node=node.id;
      next.disabled=i===path.nodes.length-1;
      prev.disabled=i===0;
      const title=create('h4',node.label);
      const location=create('p',(node.classification==='reporter'?'读出位置 · ':'位置 · ')+node.compartment,'cm-condition');
      const cites=create('div',undefined,'cm-cites');
      const nodeRef=reference(node.source,'查看节点证据 ↗');
      if(nodeRef)cites.append(nodeRef);
      const rows=path.edges.map((item,index)=>({item,index})).filter(({item})=>item.from===node.id||item.to===node.id);
      const relations=create('ol',undefined,'cm-evidence-list');
      if(rows.length)relations.append(...rows.map(({item,index})=>linkToStep(item,index)));
      else relations.append(create('li','本图未登记该节点的相邻关系。','cm-condition'));
      notes.replaceChildren(title,location,create('p',node.mechanism||node.role),cites,relations);
      if(node.mechanism&&node.role&&node.role!==node.mechanism)location.after(create('p',node.role,'cm-function'));
    }
    function setNode(key,focus=false) {
      const found=path.nodes.find(item=>item.id===key);
      if(!found)return false;
      if (geometry && node===found) {
        dismissStep();
        if(focus)focusNode();
        return true;
      }
      node=found;
      nodeSelect.value=key;
      render();
      window.WBViewMotion?.enter(notes);
      if(focus)focusNode();
      return true;
    }
    function setPath(key,requestedNode) {
      const found=known.get(key);
      if(!found)return false;
      if(geometry && path===found) return requestedNode ? setNode(requestedNode) : true;
      path=found;
      pathSelect.value=key;
      nodeSelect.replaceChildren(...path.nodes.map(item=>new Option(item.label,item.id)));
      drawSummary();
      view.scrollLeft=0;
      return setNode(requestedNode || path.nodes[0].id);
    }
    function match(pathId,label) {
      const nextPath=known.get(pathId);
      if(!nextPath)return false;
      const name=compact(label);
      const found=name && (nextPath.nodes.find(item=>compact(item.label)===name) ||
        nextPath.nodes.find(item=>[item.atlasLabel,...(item.aliases||[])].some(alias=>compact(alias)===name)));
      return setPath(pathId,found?.id);
    }
    pathSelect.addEventListener('change',()=>setPath(pathSelect.value));
    nodeSelect.addEventListener('change',()=>setNode(nodeSelect.value));
    prev.addEventListener('click',()=>setNode(path.nodes[path.nodes.indexOf(node)-1]?.id));
    next.addEventListener('click',()=>setNode(path.nodes[path.nodes.indexOf(node)+1]?.id));
    view.addEventListener('keydown',navigateDiagram);
    close.addEventListener('click',()=>dismissStep(true));
    inspector.addEventListener('keydown',event=>{
      if(event.key==='Escape'){
        event.preventDefault();
        event.stopPropagation();
        dismissStep(true);
      }
    });
    if(popup)inspector.addEventListener('toggle',event=>{
      if(event.newState==='closed'&&!inspector.matches(':popover-open'))clearStep();
    });
    locate.addEventListener('click',()=>focusViewport(true));
    detailsButton.addEventListener('click',()=>{
      notes.focus({preventScroll:true});
      notes.scrollIntoView({block:'nearest',behavior:reducedMotion.matches?'instant':'smooth'});
    });
    new ResizeObserver(updateLocate).observe(view);
    for(const option of modeButtons)option.addEventListener('click',()=>{
      if(scope===option.dataset.cmMode)return;
      scope=option.dataset.cmMode;
      for(const toggle of modeButtons)toggle.setAttribute('aria-pressed',String(scope===toggle.dataset.cmMode));
      render();
      window.WBViewMotion?.enter(view);
    });
    setPath(path.id);
    return {match,focusViewport,dismissStep,panel:host.closest('[data-panel]')?.id};
  }

  const core=mount('atlas-node-maps',data.atlas.map(id=>catalog.get(id)));
  const widgets=[core,mount('erk-node-maps',[catalog.get('mapk')]),
    mount('oncology-node-maps',data.oncology.map(id=>catalog.get(id)))].filter(Boolean);
  const atlas=document.querySelector('iframe[data-module="atlas"]');
  if(atlas&&core){
    let bound=null;
    const chart=document.querySelector('#atlas-node-maps [data-nm-path]');
    const explicitPath=()=>{
      const [panel,section,slug]=location.hash.slice(1).split('/');
      return panel==='atlas' && section==='atlas-node-maps' && data.atlas.includes(slug) ? slug : '';
    };
    function pushToAtlas(slug) {
      const selector=bound?.getElementById('path-select');
      if (!selector || !slug || selector.value===slug || !Array.from(selector.options).some(o=>o.value===slug)) return;
      selector.value=slug;
      selector.dispatchEvent(new Event('change',{bubbles:true}));
    }
    chart?.addEventListener('change',()=>pushToAtlas(chart.value));
    const mirror=(label='')=>{
      const slug=atlas.contentDocument?.getElementById('path-select')?.value;
      // The lazy iframe emits its default selection before load. Keep explicit
      // graph links authoritative until the atlas has mounted and synchronized.
      if(atlas.contentDocument!==bound && explicitPath())return;
      if(slug)core.match(slug,label);
    };
    function bind() {
      const doc=atlas.contentDocument;
      if(!doc||doc===bound||!doc.getElementById('path-select'))return;
      bound=doc;
      const requested=explicitPath();
      if(requested) pushToAtlas(requested);
      mirror();
      if(requested) window.WBViewMotion?.queue(document.getElementById('atlas-node-maps'),location.hash);
      doc.addEventListener('click',event=>{
        const item=event.target.closest?.('#native-nodes button');
        if(item)mirror(item.textContent.trim());
      });
      const bar=doc.getElementById('native-nodes');
      if(bar){
        const shortcut=doc.createElement('button');
        shortcut.type='button';
        shortcut.textContent='查看当前节点示意图';
        shortcut.addEventListener('click',()=>{
          if(location.hash==='#atlas/atlas-node-maps')reveal();
          else location.hash='atlas/atlas-node-maps';
        });
        bar.after(shortcut);
      }
    }
    window.addEventListener('hashchange',()=>pushToAtlas(explicitPath()));
    const old=window.syncAtlasMechanism;
    if(typeof old==='function')window.syncAtlasMechanism=function(selection){
      old(selection);
      mirror();
    };
    atlas.addEventListener('load',bind);
    bind();
  }
  const targets=new Set(['atlas-node-maps','erk-node-maps','oncology-node-maps','tm-variants']);
  let revealFrame=0;
  function reveal(){
    cancelAnimationFrame(revealFrame);
    const route=location.hash;
    const [panel,key]=route.slice(1).split('/');
    const widget=widgets.find(item=>item.panel===panel);
    if(!widget && !targets.has(key))return;
    revealFrame=requestAnimationFrame(()=>{
      if(location.hash!==route)return;
      widget?.focusViewport();
      const target=targets.has(key)&&document.getElementById(key);
      if(target && target.closest('[data-panel]')?.id===panel)window.WBViewMotion?.locate(target,route);
    });
  }
  window.addEventListener('hashchange',()=>{
    for(const widget of widgets)widget.dismissStep();
    reveal();
  });
  for(const anchor of document.querySelectorAll('a[data-nm-go]')){
    anchor.addEventListener('click',()=>{if(anchor.hash===location.hash)reveal();});
  }
  reveal();
})();
