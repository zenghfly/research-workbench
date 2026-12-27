(() => {
  'use strict';
  function start() {
    const host = document.getElementById('figure-composer');
    const api = window.WBResearch;
    if (!host || !api || host.dataset.fcReady) return;
    host.dataset.fcReady = '1';
    const by = name => host.querySelector('#fc-' + name);
    const stage = by('stage');
    const ns = 'http://www.w3.org/2000/svg';
    const storeKey = 'workbench.figure-composer.v1';
    const textCanvas = document.createElement('canvas').getContext('2d');
    const fontFamily = () => state.font === 'serif' ? 'Georgia, "Songti SC", SimSun, serif' : 'Arial, "Microsoft YaHei", sans-serif';
    const initial = () => ({version:1, name:'科研组图', width:1120, height:580, font:'sans', size:15, legend:'', panels:[], selected:''});
    const text = value => String(value ?? '');
    const clamp = (v,min,max) => Math.max(min, Math.min(max, Math.round(Number(v) || 0)));
    const cleanLabels = values => [...new Set((Array.isArray(values) ? values : []).filter(v => typeof v === 'string' && v))];
    const status = message => { by('status').textContent = message; };
    const active = () => state.panels.find(p => p.id === state.selected);
    const cache = new WeakMap();
    const undo = [];
    let state = initial(), drag = null, saveFailure = false;
    let hasDraft = false;
    const svgElement = (tag, attrs = {}, content) => {
      const el = document.createElementNS(ns, tag);
      for (const [key,value] of Object.entries(attrs)) el.setAttribute(key, value);
      if (content !== undefined) el.textContent = content;
      return el;
    };

    // Restrict stored graphics to local drawing primitives and local fragment references.
    const elements = new Set('svg g defs path rect circle ellipse line polyline polygon text tspan title desc marker clipPath mask pattern linearGradient radialGradient stop symbol use'.split(' '));
    const attrs = new Set('id viewBox preserveAspectRatio transform x y dx dy x1 y1 x2 y2 cx cy r rx ry width height points d fill fill-opacity opacity stroke stroke-width stroke-opacity stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit fill-rule clip-rule vector-effect font-family font-size font-weight font-style text-anchor dominant-baseline alignment-baseline letter-spacing textLength lengthAdjust marker-start marker-mid marker-end markerWidth markerHeight markerUnits orient refX refY clip-path clipPathUnits mask maskUnits maskContentUnits color patternUnits patternContentUnits patternTransform gradientUnits gradientTransform offset stop-color stop-opacity spreadMethod href'.split(' '));
    function graphic(value, prefix) {
      const raw = typeof value === 'string' ? value : value?.localName === 'svg' ? new XMLSerializer().serializeToString(value) : '';
      if (!raw.trim()) throw new Error('该编辑器还没有可用图稿。');
      const root = new DOMParser().parseFromString(raw, 'image/svg+xml').documentElement;
      if (root.localName !== 'svg' || root.querySelector('parsererror')) throw new Error('源图稿无法解析。');
      const ids = new Map();
      for (const el of [root, ...root.querySelectorAll('[id]')]) if (el.id && !ids.has(el.id)) ids.set(el.id, prefix + '-g' + ids.size);
      function copy(src) {
        if (!elements.has(src.localName)) return null;
        const dest = svgElement(src.localName);
        for (const a of Array.from(src.attributes)) {
          const k = a.localName;
          if (!attrs.has(k)) continue;
          let v = a.value;
          if (k === 'id') v = ids.get(v);
          else if (k === 'href') { if (!v.startsWith('#') || !ids.has(v.slice(1))) continue; v = '#' + ids.get(v.slice(1)); }
          else if (/url\s*\(/i.test(v)) {
            const local = /^url\(\s*['"]?#([^\s)'"]+)['"]?\s*\)$/i.exec(v);
            if (!local || !ids.has(local[1])) continue;
            v = 'url(#' + ids.get(local[1]) + ')';
          }
          if (v !== undefined) dest.setAttribute(k,v);
        }
        for (const child of src.childNodes) {
          if (child.nodeType === 3 || child.nodeType === 4) dest.appendChild(document.createTextNode(child.nodeValue));
          else if (child.nodeType === 1) {
            const part = copy(child);
            if (part) dest.append(part);
          }
        }
        return dest;
      }
      const result = copy(root);
      const vb = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
      if (!vb || vb.length !== 4 || !vb.every(Number.isFinite) || vb[2] <= 0 || vb[3] <= 0) {
        const w = parseFloat(root.getAttribute('width')), h = parseFloat(root.getAttribute('height'));
        if (!(w > 0 && h > 0)) throw new Error('源图稿缺少有效的画布尺寸。');
        result.setAttribute('viewBox','0 0 ' + w + ' ' + h);
      }
      result.setAttribute('preserveAspectRatio','xMidYMid meet');
      return result;
    }
    function fit(p) {
      p.w = clamp(p.w,70,state.width);
      p.h = clamp(p.h,60,state.height);
      p.x = clamp(p.x,0,state.width - p.w);
      p.y = clamp(p.y,0,state.height - p.h);
    }
    function citationLines(p) {
      const values = p.keys.map(k => {
        if (!api.getBinding(k)) return '';
        if (api.formatBinding) {
          const citation=api.formatBinding(k),claim=p.claims?.[k];
          return claim && typeof claim==='string' ? claim+'　'+citation : citation;
        }
        const {record,annotation,status:level} = api.getBinding(k);
        return [record?.title,annotation?.figure || record?.figure,annotation?.label,record?.doi || record?.url,level].filter(Boolean).join(' · ');
      });
      return [...new Set(values.filter(Boolean))];
    }
    function save() {
      hasDraft = true;
      try {localStorage.setItem(storeKey,JSON.stringify(state));saveFailure = false;}
      catch {saveFailure = true;status('当前浏览器无法保存这份草稿，请在离开前导出组图。');}
      window.dispatchEvent(new Event('wb-draft-edited'));
    }
    function tell(message) {status(message + (saveFailure ? ' 当前草稿仅在此页保留，请及时导出。' : ''));}
    function checkpoint() {
      undo.push(JSON.stringify(state)); if (undo.length > 12) undo.shift();
      by('undo').disabled = false;
    }
    function capture(provider) {
      const id = api.uid();
      const svg = graphic(provider.svg(), 'fc' + id);
      return {svg:new XMLSerializer().serializeToString(svg), baseCaption:text(provider.caption?.()), keys:cleanLabels(provider.sourceKeys?.()), claims:provider.sourceLabels?.() || {}};
    }
    function letterOf(index) {
      let value = index + 1, label = '';
      while (value) {value--;label = String.fromCharCode(65 + value % 26) + label; value = Math.floor(value / 26);}
      return label;
    }
    function nextLetter() {
      const used = new Set(state.panels.map(p=>p.letter));
      let n=0; while (used.has(letterOf(n))) n++;
      return letterOf(n);
    }
    function safeLoad() {
      const s = JSON.parse(localStorage.getItem(storeKey) || 'null');
      if (!s || s.version !== 1 || !Array.isArray(s.panels)) return;
      hasDraft = true;
      state = {version:1,name:text(s.name),width:clamp(s.width,360,2400),height:clamp(s.height,220,2400),font:s.font==='serif'?'serif':'sans',size:clamp(s.size,11,30),legend:text(s.legend),panels:[],selected:text(s.selected)};
      for (const p of s.panels) {
        if (!p || typeof p.id !== 'string' || typeof p.svg !== 'string') continue;
        const normalized = {id:p.id,source:text(p.source),kind:text(p.kind),letter:text(p.letter),svg:p.svg,keys:cleanLabels(p.keys),claims:p.claims && typeof p.claims==='object'?p.claims:{},baseCaption:text(p.baseCaption),caption:text(p.caption),x:p.x,y:p.y,w:p.w,h:p.h};
        fit(normalized);
        state.panels.push(normalized);
      }
      if (!active()) state.selected = state.panels[0]?.id || '';
    }
    try {safeLoad();} catch {status('本地组图草稿无法读取。');}

    function wrap(value, maxWidth, fontSize, weight=400) {
      textCanvas.font = weight + ' ' + fontSize + 'px ' + fontFamily();
      const rows = [];
      for (const block of text(value).split(/\r?\n/)) {
        let line = '', width = 0;
        for (const ch of block) {
          const cw = textCanvas.measureText(ch).width;
          if (line && width + cw > maxWidth) {rows.push(line); line=''; width=0;}
          line += ch; width += cw;
        }
        rows.push(line);
      }
      return rows;
    }
    function draw(withControls) {
      const {width,height,size} = state;
      const pad = 20;
      const root = svgElement('svg',{xmlns:ns,width,'font-family':fontFamily(),role:'img','aria-label':state.name || '科研组图'});
      const titleSize = Math.round(size * 1.6), titleGap = Math.ceil(titleSize * 1.35);
      let top = state.name.trim() ? 12 : 0;
      if (top) {
        for (const row of wrap(state.name,width - pad*2,titleSize,700)) {
          root.append(svgElement('text',{x:pad,y:top+titleSize,fill:'#25323b','font-size':titleSize,'font-weight':700},row));
          top += titleGap;
        }
        top += 8;
      }
      const board = svgElement('g',{transform:'translate(0 ' + top + ')'});
      root.append(board);
      for (const p of state.panels) {
        const group = svgElement('g',{transform:'translate(' + p.x + ' ' + p.y + ')'});
        if (withControls) {
          group.dataset.fcId = p.id;
          group.append(svgElement('rect',{width:p.w,height:p.h,fill:'transparent',stroke:'none'}));
        }
        const letterSize = Math.max(17,Math.round(size*1.53));
        const band = letterSize + 8;
        let template = cache.get(p);
        if (!template) {
          try {template = graphic(p.svg,'fc-panel-' + p.id);}
          catch {template = svgElement('svg',{viewBox:'0 0 120 40'});template.append(svgElement('text',{x:5,y:24,'font-size':12},'图稿无法读取'));}
          cache.set(p,template);
        }
        const art = template.cloneNode(true);
        art.setAttribute('x',4);art.setAttribute('y',band);art.setAttribute('width',p.w-8);art.setAttribute('height',Math.max(1,p.h-band-4));
        art.setAttribute('pointer-events','none');
        group.append(art, svgElement('text',{x:5,y:letterSize,fill:'#1b2e3b','font-size':letterSize,'font-weight':700},p.letter));
        if (withControls && p.id === state.selected) {
          group.append(svgElement('rect',{x:.8,y:.8,width:p.w-1.6,height:p.h-1.6,fill:'none',stroke:'#216995','stroke-dasharray':'6 4','vector-effect':'non-scaling-stroke','pointer-events':'none'}));
          group.append(svgElement('rect',{'data-fc-handle':'resize',x:p.w-14,y:p.h-14,width:14,height:14,rx:2,fill:'#216995'}));
        }
        board.append(group);
      }
      let y = top + height + 12;
      const rows = (value, color, weight=400) => {
        for (const row of wrap(value,width-2*pad,size,weight)) {
          y += Math.ceil(size*1.5);
          root.append(svgElement('text',{x:pad,y,fill:color,'font-size':size,'font-weight':weight},row));
        }
      };
      if (state.legend || state.panels.length) {
        root.append(svgElement('line',{x1:pad,y1:y,x2:width-pad,y2:y,stroke:'#cfc8c0'}));
        if (state.legend) {rows('图例　' + state.legend,'#41494c');y+=6;}
        for (const p of state.panels) {
          rows([p.letter, p.caption || p.kind].filter(Boolean).join('　'),'#28383e',600);
          const sources = citationLines(p);
          if (!sources.length) rows('来源　未关联文献','#586067');
          else for (const src of sources) rows('来源　' + src,'#586067');
          y+=6;
        }
      }
      const total = Math.ceil(y+12);
      root.setAttribute('height',total);root.setAttribute('viewBox','0 0 ' + width + ' ' + total);
      root.prepend(svgElement('rect',{width,height:total,fill:'#ffffff'}));
      return root;
    }
    function canvas() {
      stage.replaceChildren(draw(true));
      by('empty').hidden = !!state.panels.length;
      by('count').textContent = state.panels.length + ' 个面板';
      for (const name of ['tile','svg','png']) by(name).disabled = !state.panels.length;
    }
    function inspector() {
      const p = active();
      by('selected').replaceChildren(...state.panels.map(item=>new Option(item.letter + ' · ' + item.kind,item.id)));
      by('inspect').disabled = !p;
      for (const key of ['letter','kind','x','y','w','h','caption']) by(key).value = p?.[key] ?? '';
      by('citations').replaceChildren();
      if (p) {
        by('selected').value = p.id;
        const list = citationLines(p);
        for (const cite of list.length ? list : ['未关联文献']) {
          const node = document.createElement('div');node.textContent=cite;by('citations').append(node);
        }
      }
      by('refresh').disabled = !p || !api.panels.has(p.source);
    }
    function providers() {
      const value = by('source').value;
      by('source').replaceChildren(...Array.from(api.panels.values(), v=>new Option(v.title,v.id)));
      if (api.panels.has(value)) by('source').value=value;
      by('add').disabled=!api.panels.size;
    }
    function all() {
      for (const key of ['width','height','font','size','legend']) by(key).value=state[key];
      by('name').value=state.name;canvas();inspector();
    }
    function arrange() {
      const n = state.panels.length;
      const cols = Math.min(n, Math.max(1,Math.ceil(Math.sqrt(n * state.width / state.height / 1.65))));
      const rows = Math.ceil(n / cols);
      const cellW = state.width/cols, cellH = state.height/rows;
      const gap = Math.min(12,Math.floor(Math.min(cellW,cellH)/8));
      state.panels.forEach((p,i) => {
        p.x=Math.round(i%cols*cellW+gap);p.y=Math.round(Math.floor(i/cols)*cellH+gap);
        p.w=Math.floor(cellW-2*gap);p.h=Math.floor(cellH-2*gap);fit(p);
      });
    }
    by('add').onclick = () => {
      const source = api.panels.get(by('source').value);if (!source) return;
      try {
        const image = capture(source), letter=nextLetter();
        const cellW = state.width/2, cellH=state.height/2;
        let slot = 0;
        for (;slot<4;slot++) {
          const cx=cellW*(slot%2+.5),cy=cellH*(Math.floor(slot/2)+.5);
          if (!state.panels.some(p=>cx>=p.x&&cx<=p.x+p.w&&cy>=p.y&&cy<=p.y+p.h)) break;
        }
        const p = {...image,id:api.uid(),source:source.id,kind:source.title,letter,caption:image.baseCaption,
          x:slot<4?cellW*(slot%2)+10:20,y:slot<4?cellH*Math.floor(slot/2)+10:20,w:cellW-20,h:cellH-20};
        fit(p);checkpoint();state.panels.push(p);state.selected=p.id;all();save();tell('面板 ' + p.letter + ' 已加入。');
      } catch (e) {tell(e.message || '无法加入该图稿。');}
    };
    by('tile').onclick = () => {checkpoint();arrange();all();save();tell('已按网格重新排列所有面板。');};
    by('undo').onclick = () => {if (!undo.length) return;state=JSON.parse(undo.pop());by('undo').disabled=!undo.length;all();save();tell('已撤销上一次修改。');};
    by('remove').onclick = () => {
      const p=active();if (!p) return;checkpoint();state.panels=state.panels.filter(item=>item!==p);state.selected=state.panels.at(-1)?.id || '';all();save();tell('已移除面板 ' + p.letter + '。');
    };
    by('refresh').onclick = () => {
      const p=active(),provider=api.panels.get(p?.source);if (!provider) return;
      try {
        const image=capture(provider);checkpoint();if (p.caption===p.baseCaption) p.caption=image.baseCaption;
        Object.assign(p,image);cache.delete(p);all();save();tell('面板 ' + p.letter + ' 已从编辑器更新。');
      } catch (e) {tell(e.message || '无法更新图稿。');}
    };
    by('selected').onchange = () => {state.selected=by('selected').value;canvas();inspector();save();};
    for (const btn of host.querySelectorAll('[data-fc-align]')) btn.onclick = () => {
      const p=active();if (!p) return;checkpoint();
      const mode=btn.dataset.fcAlign;
      if (mode === 'top') p.y=0;else p.x=mode==='center'?Math.round((state.width-p.w)/2):0;
      canvas();inspector();save();
    };
    for (const key of ['name','legend','letter','caption']) {
      const personal=key==='letter'||key==='caption',input=by(key);
      let edited=false;
      input.addEventListener('focus',()=>{edited=false;});
      input.addEventListener('input',()=>{
        const obj=personal?active():state;if (!obj) return;
        if (!edited) {checkpoint();edited=true;}
        obj[key]=input.value;canvas();save();
        if(key==='letter') by('selected').selectedOptions[0].textContent=obj.letter+' · '+obj.kind;
      });
    }
    for (const key of ['width','height','size','font','x','y','w','h']) by(key).onchange = () => {
      const input=by(key);
      if (key!=='font' && !Number.isFinite(input.valueAsNumber)) {all();return;}
      checkpoint();
      if (['x','y','w','h'].includes(key)) {const p=active();if (p){p[key]=input.valueAsNumber;fit(p);}}
      else if (key==='font') state.font=input.value;
      else {state[key]=clamp(input.valueAsNumber,Number(input.min),Number(input.max));if(key!=='size') state.panels.forEach(fit);}
      all();save();
    };
    const xy = event => {
      const svg=stage.firstElementChild, m=svg.getScreenCTM();
      return new DOMPoint(event.clientX,event.clientY).matrixTransform(m.inverse());
    };
    stage.onpointerdown = e => {
      const hit=e.target.closest('[data-fc-id]');if (!hit || e.button!==0 || drag) return;
      const p=state.panels.find(it=>it.id===hit.dataset.fcId);if (!p) return;
      const point=xy(e);
      state.selected=p.id;
      drag={id:e.pointerId,point,ox:p.x,oy:p.y,w:p.w,h:p.h,resize:e.target.hasAttribute('data-fc-handle'),dirty:false};
      stage.setPointerCapture(e.pointerId);stage.focus({preventScroll:true});canvas();inspector();e.preventDefault();
    };
    stage.onpointermove = e => {
      const p=active();if (!p||!drag||drag.id!==e.pointerId) return;
      const pt=xy(e),dx=pt.x-drag.point.x,dy=pt.y-drag.point.y;
      if (!drag.dirty && Math.abs(dx)+Math.abs(dy)<2) return;
      if (!drag.dirty) {checkpoint();drag.dirty=true;}
      if (drag.resize) {p.w=Math.min(drag.w+dx,state.width-p.x);p.h=Math.min(drag.h+dy,state.height-p.y);}
      else {p.x=drag.ox+dx;p.y=drag.oy+dy;}
      fit(p);canvas();
      for (const k of ['x','y','w','h']) by(k).value=p[k];
    };
    stage.onpointerup = stage.onpointercancel = stage.onlostpointercapture = e => {
      if (!drag||drag.id!==e.pointerId) return;drag=null;save();
    };
    stage.onkeydown = e => {
      const p=active(),pairs={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
      if (!p||!pairs[e.key]) return;
      e.preventDefault();checkpoint();const [dx,dy]=pairs[e.key],step=e.shiftKey?10:1;
      p.x+=step*dx;p.y+=step*dy;fit(p);canvas();inspector();save();
    };
    function download(blob,ext) {
      const url=URL.createObjectURL(blob), a=document.createElement('a');
      a.download=(state.name.trim() || '科研组图').replace(/[\\/:*?"<>|]/g,'_') + '.' + ext;a.href=url;a.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
    async function output(ext) {
      if (!state.panels.length) return;
      const svg=draw(false), blob=new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml;charset=utf-8'});
      try {
        if (ext==='svg') download(blob,ext);
        else {
          const href=URL.createObjectURL(blob);
          try {
            const img=new Image();img.src=href;await img.decode();
            const width=Number(svg.getAttribute('width')),height=Number(svg.getAttribute('height'));
            const scale=Math.min(2,8192/width,8192/height,Math.sqrt(24000000/(width*height)));
            const out=document.createElement('canvas');out.width=Math.max(1,Math.round(width*scale));out.height=Math.max(1,Math.round(height*scale));
            out.getContext('2d').drawImage(img,0,0,out.width,out.height);
            const png=await new Promise(resolve=>out.toBlob(resolve,'image/png'));
            if (!png) throw new Error();download(png,ext);
          } finally {URL.revokeObjectURL(href);}
        }
        tell(ext.toUpperCase()+' 已导出，包含当前图例、图注和来源。');
      } catch {tell('导出未完成，请重试或选择 SVG 格式。');}
    }
    by('svg').onclick=()=>output('svg');by('png').onclick=()=>output('png');
    window.addEventListener('wb-panels-changed',()=>{providers();inspector();});
    window.addEventListener('wb-evidence-changed',()=>{canvas();inspector();});
    api.composerDraft = {
      read:()=>hasDraft ? state : null,
      restored:()=>{safeLoad();undo.length=0;by('undo').disabled=true;all();}
    };
    providers();all();
  }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
})();
