
/* Decorative projection of the existing layout. Depth encodes layout only. */
const signalProjection = (() => {
  const DEFAULT_CAMERA = Object.freeze({yaw:-0.22, pitch:0.19});
  const clamp = (value, minimum, maximum) => Math.max(minimum,Math.min(maximum,value));
  const nodeKey = (path,node) => path.id+'/'+node.id;
  function depthMap() {
    const result = new Map();
    result.hubs = new Map();
    result.zones = new Map();
    return result;
  }
  function overview(maps, layout) {
    const result = depthMap();
    const mapById = new Map(maps.map(path=>[path.id,path]));
    const zoneDepth = {core:-34,topics:37,oncology:15};
    for (const zone of layout.groups || []) result.zones.set(zone.id,zoneDepth[zone.id] || 0);
    for (const hub of layout.hubs || []) {
      const path = mapById.get(hub.id);
      if (!path) continue;
      const group = path.id.startsWith('tpmyc-')?'oncology':path.id==='adcy7'?'topics':'core';
      const drift = 78*(hub.y/layout.height-.5);
      const depth = zoneDepth[group]+drift;
      result.hubs.set(hub.id,depth);
      for (const node of path.nodes) {
        const key = nodeKey(path,node);
        const point = layout.points.get(key);
        if (!point) continue;
        const bearing = Math.atan2(point.y-hub.y,point.x-hub.x);
        result.set(key,depth+26*Math.sin(bearing+.64));
      }
    }
    return result;
  }
  function focus(path, layout) {
    const result = depthMap();
    for (const [index,node] of path.nodes.entries()) {
      const key = nodeKey(path,node);
      const point = layout.points.get(key);
      if (!point) continue;
      const offset = (point.y/layout.height-.5)*118;
      const stagger = [0,22,-21,8,-13,18,-8][index%7];
      result.set(key,offset+stagger);
    }
    return result;
  }
  function project(point, depth, camera=DEFAULT_CAMERA, width, height) {
    if (camera.flat) return {x:point.x,y:point.y,scale:1,z:0};
    const {yaw=0,pitch=0} = camera;
    const centerX=width/2, centerY=height/2;
    const x=point.x-centerX, y=point.y-centerY, z=Number.isFinite(depth)?depth:0;
    const cosYaw=Math.cos(yaw), sinYaw=Math.sin(yaw);
    const cosPitch=Math.cos(pitch), sinPitch=Math.sin(pitch);
    const rotatedX=x*cosYaw+z*sinYaw;
    const yawDepth=z*cosYaw-x*sinYaw;
    const rotatedY=y*cosPitch-yawDepth*sinPitch;
    const distance=Math.hypot(width,height)*1.24;
    const viewDepth=y*sinPitch+yawDepth*cosPitch;
    const scale=(distance*.94)/(distance-clamp(viewDepth,-distance*.64,distance*.47));
    return {x:centerX+rotatedX*scale,y:centerY+rotatedY*scale,scale,z:viewDepth};
  }
  return {DEFAULT_CAMERA,overview,focus,project};
})();
;
const signalResources = (() => {
  function read(id) {
    const script = document.getElementById(id);
    return script ? JSON.parse(script.textContent) : null;
  }

  const registry = read('wb-native-pathway-data') || {atlas:[], oncology:[], maps:[]};
  const atlas = new Set(registry.atlas);
  const paths = new Map(registry.maps.map(path => [path.id,path]));
  const evidence = new Map((read('ep-source-data') || []).map(row => [row.route,row]));
  const adcyNodes = new Map([
    ['pge2',new Set(['cd4-pge2','d439e-pge2'])],
    ['camp',new Set(['cd4-pge2','d439e-pge2','hif-camp'])]
  ]);
  const endpoint = {
    death:'死亡或膜完整性读出', survival:'存活或活细胞测量', marker:'凋亡相关标志',
    proxy:'活力、增殖或其他代理读出', context:'机制或关联证据'
  };
  const figureType = {
    dose:'剂量–响应图', series:'多浓度比较图', time:'时间过程图', point:'固定条件读出',
    none:'未找到相匹配曲线', unverified:'曲线未核实'
  };

  function publicUrl(href) {
    try {
      const url = new URL(href);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch {
      return '';
    }
  }

  function mechanismHref(pathId,nodeId) {
    if (pathId === 'adcy7') return '#target-evidence/adcy7-evidence';
    const base = atlas.has(pathId) ? '#atlas/atlas-node-maps/' : '#tp53-myc/oncology-node-maps/';
    return base+pathId+(nodeId ? '/'+nodeId : '');
  }

  function caseLinks(pathId,nodeId) {
    const row = evidence.get(pathId);
    if (!row) return [];
    // The ADCY7 evidence index uses "ac7" while the network uses "adcy7".
    const mappedNode = pathId === 'adcy7' && nodeId === 'adcy7' ? 'ac7' : nodeId;
    const identified = pathId === 'adcy7' ? adcyNodes.get(nodeId) : null;
    if (nodeId && mappedNode !== row.node && !identified) return [];
    return row.cards.flatMap((card,index) => {
      if (identified && !identified.has(card.id)) return [];
      const key = card.id || String(card.recordIndex ?? index);
      if (!/^[\w-]+$/.test(key)) return [];
      return [{
        title:card.title,
        href:'#atlas/exogenous-dose-evidence/'+pathId+'/'+key,
        url:publicUrl(card.url),
        context:[card.model,card.fig].filter(Boolean).join(' · '),
        note:[endpoint[card.endpoint],figureType[card.curve] || figureType.unverified].filter(Boolean).join(' · ')
      }];
    });
  }

  function literature(pathId,nodeId) {
    if (pathId === 'adcy7' && nodeId !== 'adcy7') return null;
    const topic = window.WBResearchTopics?.list?.().find(item =>
      item.pathId === pathId && (pathId === 'adcy7' ? !item.nodeId : item.nodeId === nodeId)
    );
    return topic?.route ? {title:'按此节点查公开文献',href:topic.route,context:topic.query} : null;
  }

  function forPath(pathId) {
    const path = paths.get(pathId);
    if (!path && pathId !== 'adcy7') return [];
    const result = [{
      title:pathId === 'adcy7' ? 'ADCY7 证据专题' : '原通路逐节点机制',
      href:mechanismHref(pathId),
      url:publicUrl(path?.source)
    }];
    if (pathId === 'mapk') result.push({title:'ERK 专题的 MAPK 机制图',href:'#erk/erk-node-maps/mapk'});
    if (pathId === 'tpmyc-p53-response') result.push({title:'p53mut 专题',href:'#tp53-myc/tc-p53'});
    if (pathId === 'tpmyc-max') result.push({title:'MYC 专题',href:'#tp53-myc/tc-myc'});
    return result.concat(caseLinks(pathId));
  }

  function forNode(pathId,nodeId) {
    const node = paths.get(pathId)?.nodes.find(item => item.id === nodeId);
    if (!node && !(pathId === 'adcy7' && ['pge2','gs','adcy7','camp'].includes(nodeId))) return [];
    const result = [{
      title:pathId === 'adcy7' ? 'ADCY7 证据专题' : '原图中的'+node.label,
      href:mechanismHref(pathId,nodeId),
      url:publicUrl(node?.source),
      context:node?.compartment
    }];
    if (pathId === 'mapk' && nodeId === 'erk') {
      result.push({title:'ERK 专题中的该节点',href:'#erk/erk-node-maps/mapk/erk'});
    }
    const search = literature(pathId,nodeId);
    if (search) result.push(search);
    return result.concat(caseLinks(pathId,nodeId));
  }

  return Object.freeze({forPath,forNode});
})();
;
(() => {
  const host = document.getElementById('signal-network');
  const source = document.getElementById('wb-native-pathway-data');
  if (!host || !source) return;

  const {atlas, oncology, maps} = JSON.parse(source.textContent);
  const adcyPaper = 'https://pmc.ncbi.nlm.nih.gov/articles/PMC11920793/';
  const adcyFrame = '活化的人原代 CD4⁺ T 细胞 · Fig. 3A–B';
  maps.push({
    id:'adcy7', title:'ADCY7 / cAMP', source:adcyPaper,
    nodes:[
      {id:'pge2',label:'PGE₂',aliases:['PGE2','前列腺素 E₂'],compartment:'胞外',role:'研究以外加 PGE₂ 刺激活化的人原代 CD4⁺ T 细胞，观察 cAMP 响应。',source:adcyPaper},
      {id:'gs',label:'EP 受体 / Gαs',aliases:['EP receptor','GNAS','Gαs'],compartment:'质膜与膜内侧',role:'工作台专题将 PGE₂ 与 cAMP 的联系概括为受体与 Gαs 信号。原图测量的是整体响应。',source:adcyPaper},
      {id:'adcy7',label:'ADCY7',aliases:['AC7','腺苷酸环化酶 7'],compartment:'质膜',role:'人原代 CD4⁺ T 细胞中，ADCY7 敲低组的 PGE₂ 诱导 cAMP 响应减弱。',source:adcyPaper},
      {id:'camp',label:'cAMP',aliases:['环磷酸腺苷','cyclic AMP'],compartment:'胞内',role:'Fig. 3B 的实验读出是细胞 cAMP 响应。',source:adcyPaper}
    ],
    edges:[
      {from:'pge2',to:'gs',relation:'启动受体相关信号',kind:'summary',condition:adcyFrame,detail:'这条边标示专题中的近端信号概括。Fig. 3B 记录 PGE₂ 后的 cAMP 响应。',source:adcyPaper},
      {from:'gs',to:'adcy7',relation:'Gαs 相关调节',kind:'summary',condition:adcyFrame,detail:'这条边是通路解释。Fig. 3A–B 分别支持敲低核查和 cAMP 响应变化。',source:adcyPaper},
      {from:'adcy7',to:'camp',relation:'参与 cAMP 生成',kind:'direct',condition:adcyFrame,detail:'腺苷酸环化酶催化生成 cAMP。Fig. 3B 给出 ADCY7 敲低对完整细胞响应的证据。',source:adcyPaper}
    ]
  });

  const byId = new Map(maps.map(map => [map.id,map]));
  const refPaths = new Set(oncology);
  const colors = [
    ['#416d83','#c5dbe6'],['#475f86','#ccd8ed'],['#765982','#e2d2e9'],['#805a70','#eed7e2'],
    ['#916251','#efdace'],['#856939','#f1e0b4'],['#386e69','#cce5df'],['#5d7451','#d7e6cc'],
    ['#6a6550','#e5e0c9']
  ];
  const shortTitles = {
    mapk:'MAPK',pi3k_akt_mtor:'PI3K–AKT–mTOR',tgfb_smad:'TGF-β / SMAD',wnt_beta_catenin:'Wnt / β-catenin',
    hippo_yap_taz:'Hippo–YAP/TAZ',nlrp3:'NLRP3','tpmyc-wnt':'WNT–MYC','tpmyc-ras':'RAS–MYC',
    'tpmyc-arf':'ARF–p53','tpmyc-uri':'URI–p53','tpmyc-p53-response':'p53 应答','tpmyc-max':'MYC–MAX'
  };
  const get = id => host.querySelector('#sn-'+id);
  const plot = get('plot'), viewport = get('viewport'), pathPicker = get('path'), cross = get('cross');
  const query = get('query'), detail = get('detail'), status = get('status');
  const SVG = 'http://www.w3.org/2000/svg';
  const catalog = window.WBCatalogMatch;
  const nodeKey = (path,id) => path.id+'/'+id;
  const topicAliases = new Map();
  for (const topic of window.WBResearchTopics?.list?.() || []) {
    if (!topic.pathId || !topic.nodeId) continue;
    topicAliases.set(topic.pathId+'/'+topic.nodeId,[topic.query,...(topic.alternatives || [])].filter(Boolean));
  }
  const records = new Map();
  const shared = new Map();
  const crossLinks = [];
  const groups = [
    ['核心通路',atlas.map(id=>byId.get(id)).filter(Boolean)],
    ['ADCY7 专题',[byId.get('adcy7')]],
    ['TP53 / MYC',maps.filter(path=>refPaths.has(path.id))]
  ];
  for (const [group, members] of groups) {
    const options = html('optgroup');
    options.label = group;
    for (const path of members) {
      const option = html('option',path.title);
      option.value=path.id; options.append(option);
    }
    pathPicker.append(options);
  }
  for (const [index,path] of maps.entries()) {
    const [color,tint]=colors[index%colors.length];
    for (const n of path.nodes) {
      const id=nodeKey(path,n.id);
      const record={id,path,n,color,tint,aliases:[...(n.aliases||[]),n.atlasLabel,...(topicAliases.get(id)||[])].filter(Boolean)};
      records.set(id,record);
      const label=n.label.normalize('NFKC').trim();
      const same=shared.get(label) || [];
      same.push(record);shared.set(label,same);
    }
  }
  function addCross(a,b,reason) {
    const left=records.get(a),right=records.get(b);
    if(!left||!right||left.path===right.path)return;
    if(crossLinks.some(x=>x.a===a && x.b===b || x.a===b && x.b===a))return;
    crossLinks.push({a,b,reason});
  }
  for(const set of shared.values()) {
    for(const [index,a] of set.entries()) for(const b of set.slice(index+1)) addCross(a.id,b.id,'同名节点');
  }
  for (const [a,b,note] of [
    ['mapk/mek','tpmyc-ras/mek','两图均记录 MEK1/2'],
    ['mapk/erk','tpmyc-ras/erk','ERK1/2 与专题中的 ERK 支路'],
    ['pi3k_akt_mtor/pi3k','tpmyc-ras/pi3k','I 类 PI3K 与专题中的 PI3K 支路'],
    ['wnt_beta_catenin/fzd_lrp','tpmyc-wnt/fzd','两图均记录 FZD 与 LRP5/6'],
    ['wnt_beta_catenin/bcat_cyt','tpmyc-wnt/cytosol-bcat','胞质 β-catenin 的对应节点'],
    ['tpmyc-wnt/myc','tpmyc-ras/myc','同一基因的转录与蛋白层级']
  ]) addCross(a,b,note);

  const overview=networkLayout.overview(maps);
  let path=null, selection=null, selectedEdge=null, layer=null, geometry=overview, searchTerm='';
  let transform={x:0,y:0,k:1}, pointerState=null, dragged=false;
  let camera={...signalProjection.DEFAULT_CAMERA}, spatial=true, updateProjection=()=>{}, rotationFrame=0;
  const pointers=new Map();
  function html(tag,value,className) {
    const el=document.createElement(tag);
    if(value!==undefined) el.textContent=value;
    if(className) el.className=className;
    return el;
  }
  function svg(tag,attributes={},value) {
    const el=document.createElementNS(SVG,tag);
    for(const [key,val] of Object.entries(attributes)) el.setAttribute(key,String(val));
    if(value!==undefined) el.textContent=value;
    return el;
  }
  function action(text, run) {
    const button=html('button',text);
    button.type='button';button.addEventListener('click',run);return button;
  }
  function link(href,label) {
    const anchor=html('a',label);
    if(!href)return null;
    if(href.startsWith('#')) anchor.href=href;
    else {
      try {
        const url=new URL(href);
        if(url.protocol!=='https:'||url.username||url.password)return null;
        anchor.href=url.href;anchor.target='_blank';anchor.rel='noopener noreferrer';
      }catch{return null;}
    }
    return anchor;
  }
  function addLink(parent,href,label) {
    const anchor=link(href,label);
    if(anchor) parent.append(anchor);
  }
  function targetHref(record) {
    const {path:parent,n}=record;
    if(parent.id==='adcy7') return '#target-evidence/adcy7-evidence';
    const section=refPaths.has(parent.id)?'tp53-myc/oncology-node-maps':'atlas/atlas-node-maps';
    return '#'+section+'/'+parent.id+'/'+n.id;
  }
  function addMarker(defs,id,color,inhibit) {
    const marker=svg('marker',{id,viewBox:'0 0 8 10',refX:7,refY:5,markerWidth:6,markerHeight:8,orient:'auto',markerUnits:'userSpaceOnUse'});
    marker.append(svg('path',inhibit?{d:'M7 0v10',stroke:color,'stroke-width':2}:{d:'M0 1l8 4-8 4Z',fill:color}));defs.append(marker);
  }
  function graphButton(group,name,fn,overviewItem=false) {
    group.setAttribute('role','button');group.setAttribute('tabindex',overviewItem?'-1':'0');group.setAttribute('aria-label',name);
    group.addEventListener('click',()=>{if(!dragged)fn();});
    group.addEventListener('keydown',event=>{
      if(event.key!=='Enter'&&event.key!==' ')return;
      event.preventDefault();event.stopPropagation();fn();
    });
  }
  function label(text,x,y,max=19) {
    const name=String(text);
    const clean=name.length>max?name.slice(0,max-1)+'…':name;
    return svg('text',{x,y,class:'sn-graph-label'},clean);
  }
  function curve(a,b,bend,offset=0) {
    const dx=b.x-a.x,dy=b.y-a.y,distance=Math.max(1,Math.hypot(dx,dy)),ux=dx/distance,uy=dy/distance;
    const x1=a.x+ux*(a.r+offset),y1=a.y+uy*(a.r+offset);
    const x2=b.x-ux*(b.r+offset+1),y2=b.y-uy*(b.r+offset+1);
    return 'M'+x1+' '+y1+' Q'+((x1+x2)/2-uy*bend)+' '+((y1+y2)/2+ux*bend)+' '+x2+' '+y2;
  }
  function edgeStyle(item) {
    const inhibit=item.kind==='inhibit'||/^抑制(?:[、，：\s]|$)/.test(item.relation);
    const qualified=['summary','indirect','model','feedback'].includes(item.kind);
    return {kind:inhibit?'is-inhibit':qualified?'is-qualified':'',marker:inhibit?'sn-bar':'sn-arrow'};
  }
  function downstream(record) {
    const distances=new Map([[record.n.id,0]]);
    const nodes=[record.n];
    for(let index=0;index<nodes.length;index++) {
      const id=nodes[index].id;
      for(const edge of record.path.edges) {
        if(edge.from!==id||distances.has(edge.to))continue;
        distances.set(edge.to,distances.get(id)+1);
        nodes.push(records.get(nodeKey(record.path,edge.to)).n);
      }
    }
    return distances;
  }
  function projectedGrid(addShape) {
    const x=24,y=36,width=geometry.width-48,height=geometry.height-72;
    addShape(svg('polygon',{class:'sn-zone-floor'}),[
      {x,y},{x:x+width,y},{x:x+width,y:y+height},{x,y:y+height}
    ],-78);
    for(let i=1;i<8;i++) {
      const gx=x+width*i/8;
      addShape(svg('polyline',{class:'sn-floor-grid'}),[{x:gx,y},{x:gx,y:y+height}],-78);
    }
    for(let i=1;i<5;i++) {
      const gy=y+height*i/5;
      addShape(svg('polyline',{class:'sn-floor-grid'}),[{x,y:gy},{x:x+width,y:gy}],-78);
    }
  }
  let pairing;
  function drawGraph(reset=false) {
    geometry=path?networkLayout.focus(path):overview;
    plot.setAttribute('viewBox','0 0 '+geometry.width+' '+geometry.height);
    const defs=svg('defs');
    addMarker(defs,'sn-arrow','#687a82',false);addMarker(defs,'sn-bar','#9b5144',true);
    if(spatial) {
      const shine=svg('radialGradient',{id:'sn-sphere-light',cx:'34%',cy:'26%',r:'74%'});
      shine.append(svg('stop',{offset:'0%','stop-color':'white','stop-opacity':'.88'}),
        svg('stop',{offset:'53%','stop-color':'white','stop-opacity':'.12'}),
        svg('stop',{offset:'100%','stop-color':'#536d81','stop-opacity':'.20'}));
      defs.append(shine);
    }
    layer=svg('g');
    plot.replaceChildren(defs,layer);
    viewport.dataset.view=spatial?'space':'flat';
    const depth=path?signalProjection.focus(path,geometry):signalProjection.overview(maps,geometry);
    const project=(point,z)=>signalProjection.project(point,z,spatial?camera:{flat:true},geometry.width,geometry.height);
    const operations=[],visualNodes=[];
    const next=selection?downstream(selection):null;
    const addShape=(shape,points,z)=>{
      layer.append(shape);
      operations.push(()=>shape.setAttribute('points',points.map(p=>{const q=project(p,z);return q.x+','+q.y;}).join(' ')));
    };
    const projectPoint=id=>{
      const p=geometry.points.get(id), pos=project(p,depth.get(id)||0);
      return {...pos,r:p.r*pos.scale};
    };
    const addLine=(elements,from,to,bend,offset)=>{
      operations.push(()=>{
        const d=curve(projectPoint(from),projectPoint(to),bend,offset);
        for(const element of elements) element.setAttribute('d',d);
      });
    };
    if(spatial)projectedGrid(addShape);
    const current=path?[path]:maps;
    const ncount=current.reduce((sum,p)=>sum+p.nodes.length,0), ecount=current.reduce((sum,p)=>sum+p.edges.length,0);
    get('view-title').textContent=path?path.title:'全网总览';
    get('count').textContent=(path?'':maps.length+' 组通路 · ')+ncount+' 个节点记录 · '+ecount+' 条方向关系';
    if (!path) {
      const zoneNames={core:'核心通路',topics:'独立专题',oncology:'TP53 / MYC'};
      for(const zone of geometry.groups||[]) {
        if(spatial) {
          const {x,y,width,height}=zone, z=depth.zones.get(zone.id)||0;
          addShape(svg('polygon',{class:'sn-zone is-spatial'}),[{x,y},{x:x+width,y},{x:x+width,y:y+height},{x,y:y+height}],z);
          const title=svg('text',{class:'sn-zone-title'},zoneNames[zone.id]);
          layer.append(title);
          operations.push(()=>{const t=project({x:x+13,y:y+24},z+5);title.setAttribute('x',t.x);title.setAttribute('y',t.y);});
        } else {
          layer.append(svg('rect',{x:zone.x,y:zone.y,width:zone.width,height:zone.height,rx:13,class:'sn-zone'}),
            svg('text',{x:zone.x+15,y:zone.y+25,class:'sn-zone-title'},zoneNames[zone.id]));
        }
      }
      if(cross.checked) for(const {a,b,reason} of crossLinks) {
        const drew=svg('path',{class:'sn-arrow is-cross'});
        drew.append(svg('title',{},records.get(a).n.label+' / '+records.get(b).n.label+' · '+reason));layer.append(drew);
        addLine([drew],a,b,32,0);
      }
    }
    for (const p of current) for (const [index,edge] of p.edges.entries()) {
      const from=nodeKey(p,edge.from), to=nodeKey(p,edge.to);
      const a=geometry.points.get(from),b=geometry.points.get(to);
      if(!a||!b)continue;
      const {kind,marker}=edgeStyle(edge);
      const selected=selectedEdge?.path===p && selectedEdge.index===index;
      const depthFrom=selection?.path===p?next.get(edge.from):undefined;
      const depthTo=selection?.path===p?next.get(edge.to):undefined;
      const accent=selected?' is-active':!selection?'':depthFrom===0?' is-downstream':
        depthFrom!==undefined && depthTo===depthFrom+1?' is-deeper':' is-muted';
      const group=svg('g',{class:'sn-edge-choice','data-edge-index':index});
      const title=records.get(from).n.label+' → '+records.get(to).n.label+' · '+edge.relation;
      const hit=svg('path',{'stroke-width':12,stroke:'transparent',fill:'none',class:'sn-edge-hit'});
      const line=svg('path',{class:'sn-arrow '+kind+accent,'marker-end':'url(#'+marker+')'});
      group.append(svg('title',{},title),line);
      if(path) {
        graphButton(group,title,()=>showEdge(p,index));group.append(hit);
      }
      layer.append(group);
      addLine(path?[line,hit]:[line],from,to,path?((index%3)-1)*14:((index%3)-1)*8,path?3:0);
    }
    const nodeLayer=svg('g',{class:'sn-node-layer'});
    layer.append(nodeLayer);
    const locate=(group,point,z)=>{
      nodeLayer.append(group);
      const item={group,z:0};
      visualNodes.push(item);
      operations.push(()=>{
        const q=project(point,z);
        item.z=q.z;group.setAttribute('transform','translate('+q.x+' '+q.y+') scale('+q.scale+')');
      });
    };
    if (!path) for (const h of geometry.hubs) {
      const p=byId.get(h.id);
      const group=svg('g',{class:'sn-hub'});
      const r=records.get(nodeKey(p,p.nodes[0].id));
      group.style.setProperty('--sn-node-color',r.color);group.style.setProperty('--sn-node-tint',r.tint);
      const lo=shortTitles[p.id]||p.title;
      group.append(svg('title',{},p.title),svg('circle',{r:h.r}));
      if(spatial)group.append(svg('circle',{r:h.r-1,class:'sn-sphere-shine'}));
      else group.append(svg('circle',{r:4,fill:r.color,stroke:'none'}));
      const y=spatial?63:72;
      group.append(label(lo,0,y,20),svg('rect',{x:-63,y:y-17,width:126,height:22,fill:'transparent'}));
      graphButton(group,'打开 '+p.title,()=>changePath(p.id));locate(group,h,depth.hubs.get(h.id)||0);
    }
    for (const [id,point] of geometry.points) {
      const record=records.get(id);
      const {path:parent,n,color,tint}=record;
      const active=selection?.id===id;
      const isDown=selection?.path===parent && next.has(n.id) && !active;
      const group=svg('g',{class:'sn-node'+(isDown?' is-downstream':''),'data-sn-node':id,'aria-pressed':active});
      group.style.setProperty('--sn-node-color',color);group.style.setProperty('--sn-node-tint',tint);
      group.append(svg('title',{},n.label+' · '+parent.title),svg('circle',{r:point.r}));
      if(spatial) {
        group.append(svg('circle',{r:point.r-1,class:'sn-sphere-shine'}));
        if(path) {
          const guide=svg('line',{class:'sn-guide-depth'});
          layer.insertBefore(guide,nodeLayer);
          operations.push(()=>{
            const floor=project(point,-78), top=projectPoint(id);
            for(const [key,value] of Object.entries({x1:floor.x,y1:floor.y,x2:top.x,y2:top.y})) guide.setAttribute(key,value);
          });
        }
      }
      if(path||active) group.append(label(n.label,0,point.r+16,path?19:22));
      if(!path) group.append(svg('rect',{x:-10,y:-10,width:20,height:20,fill:'transparent'}));
      pairing?.decorate(group,record,point.r);
      graphButton(group,n.label+' · '+parent.title,()=>showNode(id),!path);locate(group,point,depth.get(id)||0);
    }
    let order=[];
    updateProjection=()=>{
      for(const apply of operations)apply();
      if(!spatial)return;
      const nextOrder=visualNodes.slice().sort((a,b)=>a.z-b.z);
      if(nextOrder.some((entry,index)=>entry!==order[index])) {
        for(const item of nextOrder)nodeLayer.append(item.group);
        order=nextOrder;
      }
    };
    updateProjection();
    if(reset) resetView(); else applyView();
  }
  function renderOverview() {
    const block=html('div');
    block.append(html('h3','按通路浏览'),html('p','点通路簇查看资料。点小节点，可以沿图中箭头查看下游。','sn-meta'));
    for(const [name,paths] of groups) {
      block.append(html('h4',name));
      const list=html('ul');
      for(const p of paths) {
        const item=html('li');item.append(action(p.title,()=>changePath(p.id)));list.append(item);
      }
      block.append(list);
    }
    detail.replaceChildren(block);
  }
  function disclosure(label) {
    const box=html('details');
    box.append(html('summary',label));
    return box;
  }
  function resources(parent,items,title,visible=3) {
    if(!items.length)return;
    parent.append(html('h4',title));
    const list=entries=>{
      const ul=html('ul');
      for(const item of entries) {
        const li=html('li',undefined,'sn-resource-entry');
        li.append(html('strong',item.title));
        if(item.context)li.append(html('p',item.context,'sn-meta'));
        if(item.note)li.append(html('p',item.note));
        addLink(li,item.href,'打开资料');
        if(item.url && item.url!==item.href)addLink(li,item.url,'查看原文');
        ul.append(li);
      }
      return ul;
    };
    parent.append(list(items.slice(0,visible)));
    if(items.length>visible) {
      const more=disclosure('展开其余 '+(items.length-visible)+' 项资料');
      more.append(list(items.slice(visible)));parent.append(more);
    }
  }
  function relationRow(parent,index) {
    const edge=parent.edges[index];
    const to=records.get(nodeKey(parent,edge.to));
    const item=html('li',undefined,'sn-hop');
    item.append(action(to.n.label,()=>showNode(to.id)));
    item.append(html('span',edge.relation,'sn-relation-name'));
    if(edge.condition)item.append(html('p',edge.condition,'sn-meta'));
    addLink(item,edge.source||parent.source,'关系来源');
    const details=action('关系详情',()=>showEdge(parent,index));
    details.className='sn-relation-button';
    item.append(details);
    const found=signalResources.forNode(parent.id,to.n.id);
    if(found.length) {
      const panel=disclosure('展开下游节点的 '+found.length+' 项资料');
      resources(panel,found,'已收录资料',2);
      item.append(panel);
    }
    return item;
  }
  function renderPath() {
    const block=html('div');
    block.append(html('h3',path.title),html('p','点选节点，查看从该节点出发的下游关系与资料。','sn-meta'));
    addLink(block,path.source,'查看通路来源');
    resources(block,signalResources.forPath(path.id),'通路资料');
    const list=html('ul');
    for(const n of path.nodes) {
      const entry=html('li');entry.append(action(n.label,()=>showNode(nodeKey(path,n.id))));list.append(entry);
    }
    const nodes=disclosure('浏览本图 '+path.nodes.length+' 个节点');
    nodes.open=true;nodes.append(list);block.append(nodes);detail.replaceChildren(block);
  }
  function renderNode() {
    const {path:parent,n}=selection;
    const block=html('div');
    block.append(html('p',parent.title,'sn-meta'),html('h3',n.label),html('p',n.compartment,'sn-meta'));
    const actions=html('div',undefined,'sn-actions');
    addLink(actions,targetHref(selection),'打开原专题节点');
    if(pairing) actions.append(...pairing.actions(selection));
    addLink(actions,n.source||parent.source,'节点来源');
    if(!path) actions.append(action('聚焦本通路',()=>changePath(parent.id,selection.id)));
    if(searchTerm) actions.append(action('返回搜索结果',renderSearch));
    block.append(actions);
    const distances=downstream(selection);
    const direction=html('div',undefined,'sn-trail-sort');
    direction.append(html('h4','下游节点与资料'),html('span',(distances.size-1)+' 个图内节点','sn-meta'));
    block.append(direction);
    const outgoing=parent.edges.map((edge,index)=>({edge,index})).filter(row=>row.edge.from===n.id);
    if(outgoing.length) {
      const next=html('ul');
      for(const {index} of outgoing) next.append(relationRow(parent,index));
      block.append(next);
    } else {
      block.append(html('p','本图未登记从此节点发出的关系。','sn-meta'));
    }
    const farther=[...distances].filter(([,distance])=>distance>1);
    if(farther.length) {
      const extra=disclosure('展开更下游的 '+farther.length+' 个节点');
      extra.append(html('p','级数按当前图中最短的有向路径计算。每条关系的作用及适用条件见来源。','sn-meta'));
      const list=html('ul');
      for(const [id,distance] of farther) {
        const key=nodeKey(parent,id), item=html('li');
        const record=records.get(key);
        item.append(action(record.n.label,()=>showNode(key)),html('p','第 '+distance+' 级','sn-meta'));
        addLink(item,record.n.source||parent.source,'节点来源');list.append(item);
      }
      extra.append(list);block.append(extra);
    }
    resources(block,signalResources.forNode(parent.id,n.id),'本节点的已收录资料');
    const metadata=disclosure('节点机制');
    metadata.append(html('p',n.role));
    if(n.mechanism && n.mechanism!==n.role) metadata.append(html('p',n.mechanism));
    block.append(metadata);
    const upstream=parent.edges.map((edge,index)=>({edge,index})).filter(row=>row.edge.to===n.id);
    if(upstream.length) {
      const incoming=disclosure('查看 '+upstream.length+' 条上游关系'), list=html('ul');
      for(const {edge,index} of upstream) {
        const rec=records.get(nodeKey(parent,edge.from)), item=html('li');
        item.append(action(rec.n.label,()=>showNode(rec.id)),html('span',edge.relation,'sn-relation-name'));
        addLink(item,edge.source||parent.source,'关系来源');
        item.append(action('关系详情',()=>showEdge(parent,index)));list.append(item);
      }
      incoming.append(list);block.append(incoming);
    }
    const related=crossLinks.filter(x=>x.a===selection.id||x.b===selection.id);
    if(related.length) {
      const list=html('ul');
      for(const x of related) {
        const r=records.get(x.a===selection.id?x.b:x.a), item=html('li');
        item.append(action(r.n.label+' · '+r.path.title,()=>changePath(r.path.id,r.id)),html('p',x.reason,'sn-find-note'));
        list.append(item);
      }
      block.append(html('h4','其他图中的相关节点'),html('p','跨图参照无方向。各图的细胞背景与状态见原记录。','sn-meta'),list);
    }
    detail.replaceChildren(block);
  }
  function renderEdge() {
    const {path:parent,index}=selectedEdge;
    const e=parent.edges[index], from=records.get(nodeKey(parent,e.from)), to=records.get(nodeKey(parent,e.to));
    const block=html('div');
    block.append(html('p',parent.title,'sn-meta'),html('h3',e.relation),html('p',from.n.label+' → '+to.n.label));
    if(e.detail)block.append(html('p',e.detail));
    if(e.condition)block.append(html('p',e.condition,'sn-meta'));
    if(e.evidence)block.append(html('p',e.evidence,'sn-meta'));
    addLink(block,e.source||parent.source,'查阅关系来源');
    const actions=html('div',undefined,'sn-actions');
    for (const record of [from,to]) actions.append(action(record.n.label,()=>showNode(record.id)));
    block.append(actions);
    resources(block,signalResources.forNode(parent.id,to.n.id),'目标节点已收录资料',2);
    detail.replaceChildren(block);
  }
  function renderSearch() {
    const request=catalog.compile(searchTerm);
    const block=html('div');block.append(html('h3','搜索结果'));
    const paths=maps.filter(p=>request.matches(catalog.normalize(p.title+' '+p.id)));
    const hits=[...records.values()].filter(({n:node,aliases,path})=>{
      const identity=catalog.normalize([node.label,node.id,...aliases].join(' '));
      // Allow a pathway qualifier but require at least one word on the node itself.
      return request.terms.some(match=>match(identity)) &&
        request.matches(identity+' '+catalog.normalize(path.id+' '+path.title));
    });
    const priority=r=>[r.n.label,r.n.id].some(v=>catalog.normalize(v)===request.phrase)?2:
      Number(r.aliases.some(v=>catalog.normalize(v)===request.phrase));
    hits.sort((a,b)=>priority(b)-priority(a));
    status.textContent=paths.length+' 条通路、'+hits.length+' 个节点匹配';
    block.append(html('p',status.textContent,'sn-meta'));
    if(!paths.length&&!hits.length) block.append(html('p','可以换用通路名称、基因符号或常用别名。'));
    const list=html('ul');
    for(const p of paths) {const li=html('li');li.append(action(p.title,()=>changePath(p.id)));list.append(li);}
    for(const r of hits) {
      const li=html('li');li.append(action(r.n.label,()=>changePath(r.path.id,r.id)),html('p',r.path.title,'sn-find-note'));list.append(li);
    }
    block.append(list);detail.replaceChildren(block);
  }
  function changePath(id,select=null) {
    path=byId.get(id)||null;pathPicker.value=id;
    pairing?.setScope(path);
    selection=records.get(select)||null;selectedEdge=null;cross.disabled=!!path;
    drawGraph(true);
    if(selection) renderNode(); else if(path) renderPath(); else renderOverview();
    status.textContent=selection?selection.n.label:path?.title||'全网总览';
    if (selection && viewport.clientWidth<=640) showDetailInView();
  }
  function showDetailInView() {
    if (window.ReviewNetworkSheet?.open(detail)) return;
    detail.scrollIntoView({block:'nearest',behavior:'instant'});
  }
  function showNode(id) {
    const record=records.get(id);
    if(!record)return;
    selection=record;selectedEdge=null;drawGraph();renderNode();status.textContent=record.n.label;
    const selected=[...plot.querySelectorAll('[data-sn-node]')].find(n=>n.dataset.snNode===id);
    selected?.focus({preventScroll:true});
    if(viewport.clientWidth<=640)showDetailInView();
  }
  function showEdge(parent,index) {
    selectedEdge={path:parent,index};
    selection=null;
    drawGraph();renderEdge();status.textContent=parent.edges[index].relation;
    if(viewport.clientWidth<=640)showDetailInView();
  }
  function resetView() {
    transform={x:0,y:0,k:1};
    if (path && viewport.clientWidth>0 && viewport.clientWidth<=640 && path.nodes.length>=6) {
      transform.k=Math.min(2.45,geometry.width / 400);
      transform.y=geometry.height*(1-transform.k)/2;
      let selected=selection && geometry.points.get(selection.id);
      if(selected) {
        const depths=signalProjection.focus(path,geometry);
        selected=signalProjection.project(selected,depths.get(selection.id)||0,spatial?camera:{flat:true},geometry.width,geometry.height);
        transform.x=geometry.width/2-selected.x*transform.k;
        transform.y=geometry.height/2-selected.y*transform.k;
      }
    }
    applyView();
  }
  function rotate(dx,dy) {
    camera.yaw=Math.max(-.80,Math.min(.80,camera.yaw+dx));
    camera.pitch=Math.max(-.62,Math.min(.72,camera.pitch+dy));
    if(!rotationFrame)rotationFrame=requestAnimationFrame(()=>{rotationFrame=0;updateProjection();});
  }
  function resetCamera() {
    camera={...signalProjection.DEFAULT_CAMERA};
    updateProjection();resetView();
  }
  const compact=matchMedia('(max-width:640px), (pointer:coarse)');
  function updateGesture() {
    get('gesture').textContent=spatial?
      (compact.matches?'拖动旋转 · 双指平移或缩放':'拖动旋转 · Shift 拖动平移'):
      (compact.matches?'拖动平移 · 双指缩放':'拖动平移 · Ctrl 滚轮缩放');
  }
  compact.addEventListener('change',updateGesture);
  updateGesture();
  function applyView() {
    const {width,height}=geometry,k=transform.k,pad=.22;
    transform.x=Math.min(width*pad,Math.max(width*(1-k-pad),transform.x));
    transform.y=Math.min(height*pad,Math.max(height*(1-k-pad),transform.y));
    layer?.setAttribute('transform','translate('+transform.x+' '+transform.y+') scale('+k+')');
  }
  function zoom(factor,x=geometry.width/2,y=geometry.height/2) {
    const k=Math.max(1,Math.min(6,transform.k*factor)),scale=k/transform.k;
    transform={x:x-(x-transform.x)*scale,y:y-(y-transform.y)*scale,k};applyView();
  }
  function point(event) {
    const matrix=plot.getScreenCTM();
    return matrix?new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse()):new DOMPoint();
  }
  function fingers() {
    const [a,b]=pointers.values();
    return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(b.x-a.x,b.y-a.y)}:{x:a.x,y:a.y,d:0};
  }
  viewport.addEventListener('pointerdown',event=>{
    if(event.button!==0||event.target.closest('button'))return;
    if (!pointers.size) dragged=false;
    pointers.set(event.pointerId,point(event));pointerState=fingers();
  });
  viewport.addEventListener('pointermove',event=>{
    if(!pointers.has(event.pointerId))return;
    pointers.set(event.pointerId,point(event));
    const state=fingers(),dx=state.x-pointerState.x,dy=state.y-pointerState.y;
    if(!dragged&&state.d===0&&Math.hypot(dx,dy)<5)return;
    dragged=true;
    if(!viewport.hasPointerCapture(event.pointerId)) viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('is-panning');
    if(pointerState.d && state.d) zoom(state.d/pointerState.d,pointerState.x,pointerState.y);
    if(spatial && pointers.size===1 && !event.shiftKey) rotate(dx*.004,dy*.004);
    else {transform.x+=dx;transform.y+=dy;applyView();}
    pointerState=state;
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture','pointerleave']) viewport.addEventListener(type,event=>{
    if(type==='pointerleave'&&viewport.hasPointerCapture(event.pointerId))return;
    pointers.delete(event.pointerId);pointerState=pointers.size?fingers():null;
    if(!pointers.size)viewport.classList.remove('is-panning');
  });
  viewport.addEventListener('wheel',event=>{
    if(!event.ctrlKey&&!event.metaKey)return;
    event.preventDefault();const p=point(event);zoom(Math.exp(-event.deltaY*.003),p.x,p.y);
  },{passive:false});
  viewport.addEventListener('keydown',event=>{
    const offsets={ArrowLeft:[50,0],ArrowRight:[-50,0],ArrowUp:[0,50],ArrowDown:[0,-50]};
    if(offsets[event.key]) {
      const [x,y]=offsets[event.key];
      if(spatial&&!event.shiftKey) rotate(-x*.002,-y*.002);
      else {transform.x+=x;transform.y+=y;applyView();}
    }
    else if(event.key==='+'||event.key==='=')zoom(1.28);
    else if(event.key==='-')zoom(1/1.28);
    else if(event.key==='Home')resetCamera();
    else return;
    event.preventDefault();
  });
  for(const btn of viewport.querySelectorAll('[data-sn-zoom]')) btn.addEventListener('click',()=>{
    const op=btn.dataset.snZoom;
    if(op==='reset')resetCamera();
    else zoom(op==='in'?1.35:1/1.35);
  });
  for(const btn of host.querySelectorAll('[data-sn-view]')) btn.addEventListener('click',()=>{
    const next=btn.dataset.snView==='space';
    if(next===spatial)return;
    spatial=next;
    for(const item of host.querySelectorAll('[data-sn-view]')) item.setAttribute('aria-pressed',String(item===btn));
    updateGesture();
    get('depth-note').hidden=!spatial;
    drawGraph(true);
  });
  pathPicker.addEventListener('change',()=>{searchTerm='';query.value='';changePath(pathPicker.value);});
  cross.addEventListener('change',()=>drawGraph());
  query.form.addEventListener('submit',event=>{
    event.preventDefault();searchTerm=query.value.trim();
    if(searchTerm) {renderSearch();if(viewport.clientWidth<=640)showDetailInView();}
    else if(path) renderPath(); else renderOverview();
  });
  query.addEventListener('search',()=>{if(!query.value) {searchTerm='';if(path)renderPath();else renderOverview();}});
  const io=new IntersectionObserver(entries=>{
    if(!entries.some(entry=>entry.isIntersecting))return;
    io.disconnect();changePath('');
  });
  pairing=window.ReviewSignalPair?.mount({host,records,downstream,
    navigate:record=>changePath(record.path.id,record.id),
    resourcesForNode:signalResources.forNode,
    redraw:()=>{if(plot.childElementCount)drawGraph();}
  });
  io.observe(host.querySelector('.sn-toolbar'));
})();
