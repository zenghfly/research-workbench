(()=>{
  'use strict';
  const details=document.getElementById('vc-proof');
  if(!details)return;
  const pane=document.getElementById('vector-editor');
  const g=id=>document.getElementById('vp-'+id);
  const ns='http://www.w3.org/2000/svg';
  const font='Arial, Microsoft YaHei, sans-serif';
  function el(tag,attrs={},value){
    const node=document.createElementNS(ns,tag);
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));
    if(value!==undefined)node.textContent=value;
    return node;
  }
  const tref=v=>String(v??'').trim();
  const cm=document.createElement('canvas').getContext('2d');
  const clip=(v,a,b)=>Math.max(a,Math.min(v,b));
  function lines(value,width,size,bold=false){
    cm.font=(bold?'600 ':'')+size+'px '+font;
    const out=[];
    for(const para of String(value).split('\n')){
      let line='',measure=0;
      for(const word of para.match(/[\p{Script=Latin}\p{N}]+|[ \t]+|[^\n]/gu)||[]){
        const w=cm.measureText(word).width;
        if(measure+w>width&&line.trim()){out.push(line.trimEnd());line='';measure=0;}
        if(!line&&/^\s+$/.test(word))continue;
        if(w<=width){line+=word;measure+=w;continue;}
        for(const c of word){
          const cw=cm.measureText(c).width;
          if(measure+cw>width&&line){out.push(line);line='';measure=0;}
          line+=c;measure+=cw;
        }
      }
      out.push(line.trimEnd());
    }
    return out;
  }
  function paragraph(parent,value,x,y,width,size,bold=false,ink='#352f2c'){
    for(const part of lines(value,width,size,bold)){
      parent.append(el('text',{x,y,'font-size':size,'font-weight':bold?'600':'400',fill:ink},part));
      y+=Math.ceil(size*1.48);
    }
    return y;
  }
  function circleNumber(group,num,x,y){
    const r=num>99?15:12;
    group.append(el('circle',{cx:x,cy:y,r,fill:'#f6fbff',stroke:'#315d7d','stroke-width':1.6}),
      el('text',{x,y:y+4.2,'font-size':12,'text-anchor':'middle',fill:'#163e5a','font-weight':'700'},num));
  }
  function stored(){
    const p=window.WBVectorView.getProof()||{};
    return {title:tref(p.title),caption:tref(p.caption),ids:Array.isArray(p.ids)?p.ids:null};
  }
  let paper=null,lastGraphic='',graphicKey='',optionsKey='',chosenKey='',sheetKey='',active='',frame=0,draft='';
  let entries=[],chosen=[],byId=new Map();
  function take(){
    const api=window.WBVectorView;
    const sc=api.getScene(),settings=stored();
    entries=api.entries();byId=new Map(entries.map(v=>[v.id,v]));
    const ids=settings.ids===null?entries.slice(0,6).map(v=>v.id):settings.ids;
    chosen=[...new Set(ids)].filter(id=>byId.has(id));
    return {sc,settings};
  }
  function appendPaper(scene,p,rawSvg){
    const width=960,margin=32,inner=width-margin*2;
    const drawing=new DOMParser().parseFromString(rawSvg,'image/svg+xml').documentElement;
    if(drawing.localName!=='svg'||drawing.querySelector('parsererror'))throw Error('画布图稿无法读取。');
    const v=(drawing.getAttribute('viewBox')||'').trim().split(/[\s,]+/).map(Number);
    if(v.length!==4||!v.every(Number.isFinite)||v[2]<=0||v[3]<=0)throw Error('图稿尺寸无效。');
    const title=p.title||scene.title||'载体示意图';
    const root=el('svg',{xmlns:ns,width,'font-family':font,role:'img','aria-label':title,class:'vp-paper'});
    root.append(el('title',{},title));
    const bg=el('rect',{x:0,y:0,width,fill:'#fffdfa'});root.append(bg);
    let y=paragraph(root,title,margin,44,inner,24,true)+4;
    root.append(el('path',{d:'M '+margin+' '+y+' H '+(width-margin),stroke:'#c8bfb2'}));
    y+=14;
    const scale=inner/v[2],drawH=scale*v[3],drawY=y;
    const layer=document.importNode(drawing,true);
    layer.setAttribute('x',margin);layer.setAttribute('y',y);layer.setAttribute('width',inner);layer.setAttribute('height',drawH);
    root.append(layer);
    const anchors=chosen.map((id,i)=>{
      const e=byId.get(id),x=margin+(Number(e.x)-v[0])*scale,py=y+(Number(e.y)-v[1])*scale;
      return {id,i,x:Number.isFinite(x)?clip(x,margin,margin+inner):margin,
        y:Number.isFinite(py)?clip(py,y,y+drawH):y};
    });
    const used=new Map(),bucket=35;
    function cell(x,y){return Math.floor(x/bucket)+','+Math.floor(y/bucket);}
    function separation(x,y){
      let distance=Infinity;
      for(let ix=-1;ix<=1;ix++)for(let iy=-1;iy<=1;iy++)
        for(const pt of used.get(cell(x+ix*bucket,y+iy*bucket))||[])
          distance=Math.min(distance,Math.hypot(x-pt[0],y-pt[1]));
      return distance;
    }
    for(const a of anchors){
      let best=null;
      for(const r of [23,40,60,84,112,142]){for(const [cx,cy] of [[.7,-.7],[-.7,-.7],[.7,.7],[-.7,.7],[1,0],[-1,0],[0,-1],[0,1]]){
        const x=clip(a.x+r*cx,margin+16,margin+inner-16),py=clip(a.y+r*cy,drawY+14,drawY+Math.max(14,drawH-14));
        const d=separation(x,py);if(!best||d>best.d)best={x,y:py,d};if(d>=34)break;
      }if(best.d>=34)break;}
      const key=cell(best.x,best.y);if(!used.has(key))used.set(key,[]);used.get(key).push([best.x,best.y]);
      const mark=el('g',{'data-vp-id':a.id});
      mark.append(el('title',{},String(a.i+1)+' · '+byId.get(a.id).label),
        el('line',{x1:a.x,y1:a.y,x2:best.x,y2:best.y,stroke:'#315d7d','stroke-width':1.3}),
        el('circle',{cx:a.x,cy:a.y,r:2.4,fill:'#315d7d'}));
      circleNumber(mark,a.i+1,best.x,best.y);root.append(mark);
    }
    y+=drawH+26;
    const caption=p.caption||scene.note;
    if(caption)y=paragraph(root,'图注　'+caption,margin,y,inner,15)+5;
    if(scene.source)y=paragraph(root,'整图来源　'+scene.source,margin,y,inner,13,false,'#5d564e')+4;
    if(chosen.length){
      y=paragraph(root,'编号与证据索引',margin,y+8,inner,17,true)+6;
      chosen.forEach((id,i)=>{
        const e=byId.get(id),row=el('g',{'data-vp-id':id});
        row.append(el('line',{class:'vp-rule',x1:margin,y1:y-12,x2:width-margin,y2:y-12,stroke:'#dfd8ce'}));
        root.append(row);circleNumber(row,i+1,margin+16,y+9);
        const x=margin+44,w=inner-44;
        const entity=tref(e.label)||e.id;
        const heading=[entity,e.kind,e.direction].filter(Boolean).join('　·　');
        y=paragraph(row,heading,x,y+13,w,15,true);
        y=paragraph(row,'对象依据　'+(e.objectRef||'未关联'),x,y,w,13,false,'#514c46');
        if(e.strandRef||e.direction&&!/不适用|N\/C|N、C|N端|N 端/.test(e.direction))
          y=paragraph(row,'链向依据　'+(e.strandRef||'未关联'),x,y,w,13,false,'#514c46');
        y+=10;
      });
    }
    const h=Math.ceil(y+18);bg.setAttribute('height',h);root.setAttribute('height',h);root.setAttribute('viewBox','0 0 '+width+' '+h);
    return root;
  }
  function selected(id,send=false){
    active=id||'';
    if(send&&active&&window.WBVectorView.getSelected()!==active)window.WBVectorView.select(active);
    g('chosen').value=active;
    const i=chosen.indexOf(active);
    g('up').disabled=i<1;g('down').disabled=i<0||i>=chosen.length-1;g('remove').disabled=i<0;
    g('locate').disabled=!active||!byId.has(active);
    for(const m of paper?.querySelectorAll('[data-vp-id]')||[])m.classList.toggle('vp-picked',m.getAttribute('data-vp-id')===active);
  }
  function refresh(){
    frame=0;
    if(!details.open||pane.hidden||!window.WBVectorView)return;
    const api=window.WBVectorView;
    const key=api.draftId();
    if(draft!==key){draft=key;active='';}
    const {sc,settings}=take();
    if(document.activeElement!==g('title'))g('title').value=settings.title;
    if(document.activeElement!==g('caption'))g('caption').value=settings.caption;
    const objKey=JSON.stringify(entries.map(e=>[e.id,e.label,e.kind]));
    if(objKey!==optionsKey){
      const previous=g('add-select').value;
      g('add-select').replaceChildren(...entries.map(e=>new Option((e.label||e.id)+' · '+e.kind+' · '+e.id,e.id)));
      if(byId.has(previous))g('add-select').value=previous;
      optionsKey=objKey;
    }
    const listKey=JSON.stringify(chosen.map(id=>[id,byId.get(id).label]));
    if(listKey!==chosenKey){g('chosen').replaceChildren(...chosen.map((id,i)=>new Option((i+1)+'　'+(byId.get(id).label||id),id)));chosenKey=listKey;}
    g('count').textContent=chosen.length+' / '+entries.length+' 个对象进入索引。'+(settings.ids===null&&entries.length>6?'当前自动列出前 6 个，可按需增减。':'');
    const model={...sc};delete model.proof;
    const ck=JSON.stringify(model);
    if(ck!==graphicKey){lastGraphic=api.svg();graphicKey=ck;}
    const pk=JSON.stringify([settings.title,settings.caption,chosen.map(id=>byId.get(id))]);
    if(!paper||paper.dataset.draft!==key||ck!==lastPaint||pk!==sheetKey){
      paper=appendPaper(sc,settings,lastGraphic);paper.dataset.draft=key;
      g('page').replaceChildren(paper);sheetKey=pk;lastPaint=ck;
    }
    const current=api.getSelected();
    selected(byId.has(current)?current:(chosen.includes(active)?active:chosen[0]));
    g('add-current').disabled=!current||chosen.includes(current);
    g('add').disabled=!g('add-select').value||chosen.includes(g('add-select').value);
  }
  let lastPaint='';
  function schedule(){if(!frame&&details.open&&!pane.hidden)frame=requestAnimationFrame(refresh);}
  function openProof(){
    details.open=true;
    requestAnimationFrame(()=>{
      refresh();details.scrollIntoView({block:'start',behavior:'instant'});
      details.querySelector('summary').focus({preventScroll:true});
    });
  }
  function route(){if(location.hash==='#vector-editor/proof')openProof();}
  function save(patch,control){
    const current=stored(),next={...current,...patch};
    window.WBVectorView.setProof(next,control);
    schedule();
  }
  for(const id of ['title','caption']){
    const input=g(id);input.addEventListener('input',()=>save({[id]:input.value},input));
  }
  function add(id){
    if(!id||!byId.has(id)||chosen.includes(id))return;
    save({ids:[...chosen,id]});selected(id,true);refresh();
  }
  g('add-select').onchange=()=>{g('add').disabled=!g('add-select').value||chosen.includes(g('add-select').value);};
  g('add').onclick=()=>add(g('add-select').value);g('add-current').onclick=()=>add(window.WBVectorView.getSelected());
  g('chosen').onchange=()=>selected(g('chosen').value,true);
  function move(delta){const ids=[...chosen],i=ids.indexOf(active);if(i<0||i+delta<0||i+delta>=ids.length)return;[ids[i],ids[i+delta]]=[ids[i+delta],ids[i]];save({ids});refresh();}
  g('up').onclick=()=>move(-1);g('down').onclick=()=>move(1);
  g('remove').onclick=()=>{
    const i=chosen.indexOf(active);if(i<0)return;const ids=chosen.filter(id=>id!==active);save({ids});
    const next=ids[Math.min(i,ids.length-1)];if(next)selected(next,true);refresh();
  };
  g('page').onclick=e=>{const id=e.target.closest('[data-vp-id]')?.getAttribute('data-vp-id');if(id)selected(id,true);};
  g('locate').onclick=()=>{
    if(!active||!byId.has(active))return;
    window.WBVectorView.select(active);details.open=false;
    document.getElementById('vc-edit-active')?.click();
  };
  g('zoom').onclick=()=>{
    const on=g('zoom').getAttribute('aria-pressed')!=='true';g('zoom').setAttribute('aria-pressed',String(on));
    g('zoom').textContent=on?'适应宽度':'原尺寸查看';g('page').dataset.wide=String(on);
  };
  function exportSvg(){
    refresh();if(!paper)throw Error('请先打开校样。');
    const copy=paper.cloneNode(true);
    copy.removeAttribute('data-draft');copy.removeAttribute('class');
    for(const item of copy.querySelectorAll('[data-vp-id]')){item.removeAttribute('data-vp-id');item.classList.remove('vp-picked');}
    return new Blob([new XMLSerializer().serializeToString(copy)],{type:'image/svg+xml;charset=utf-8'});
  }
  function download(blob,suffix){
    const a=document.createElement('a'),url=URL.createObjectURL(blob);
    a.href=url;a.download=(paper.getAttribute('aria-label')||'图版').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_')+'_校样.'+suffix;
    a.click();setTimeout(()=>URL.revokeObjectURL(url),4000);
  }
  g('svg').onclick=()=>{try{download(exportSvg(),'svg');g('status').textContent='SVG 校样已导出。';}catch(e){g('status').textContent=e.message;}};
  g('png').onclick=async()=>{
    const b=g('png');b.disabled=true;let url='';
    try{
      const svg=exportSvg(),w=960,h=Number(paper.getAttribute('height'));
      const scale=Math.min(2,16000/Math.max(w,h),Math.sqrt(16000000/(w*h)));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
      const img=new Image();url=URL.createObjectURL(svg);img.src=url;await img.decode();
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('PNG 无法生成，可导出 SVG。');
      download(blob,'png');g('status').textContent='PNG 校样已导出，'+canvas.width+' × '+canvas.height+' 像素。';
    }catch(e){g('status').textContent=e.message;}finally{b.disabled=false;if(url)URL.revokeObjectURL(url);}
  };
  details.addEventListener('toggle',schedule);
  window.addEventListener('wb-open-proof',openProof);
  window.addEventListener('hashchange',route);
  window.addEventListener('wb-vector-updated',schedule);
  window.addEventListener('wb-evidence-changed',()=>{graphicKey='';lastPaint='';schedule();});
  new MutationObserver(schedule).observe(pane,{attributes:true,attributeFilter:['hidden']});
  route();schedule();
})();