
(() => {
  'use strict';
  const root=document.getElementById('target-evidence'), by=id=>document.getElementById('te-'+id);
  const form=by('form')||by('query').closest('form'), panel=by('paths'), overlap=by('overlap');
  const make=(tag,value,cls)=>{
    const n=document.createElement(tag);
    if(value!==undefined)n.textContent=String(value);
    if(cls)n.className=cls;
    return n;
  };
  const asArray=value=>Array.isArray(value)?value:[];
  function localLink(value,label){
    try{
      const url=new URL(value);
      if(!['https:','http:'].includes(url.protocol))return make('span',label);
      const a=make('a',label);
      a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';return a;
    }catch{return make('span',label);}
  }
  function table(head,rows,title){
    const box=make('div',undefined,'te-table-wrap'),grid=make('table',undefined,'te-table');
    box.tabIndex=0;box.setAttribute('role','region');box.setAttribute('aria-label',title);
    const tr=grid.createTHead().insertRow();
    for(const v of head){const th=make('th',v);th.scope='col';tr.append(th);}
    const body=grid.createTBody();
    for(const fields of rows){
      const row=body.insertRow();
      for(const val of fields){const td=row.insertCell();if(val instanceof Node)td.append(val);else td.textContent=String(val);}
    }
    box.append(grid);return box;
  }
  const tip=(message,level='')=>{const n=by('status');n.textContent=message;n.dataset.tone=level;};
  let payload=null,current=null;
  function analyze(pathways){
    const cross=new Map(),groups=new Map(),pairs=new Map();
    for(const [index,p] of pathways.entries()){
      for(const n of asArray(p.nodes)){
        if(!n.id||n.comparable===false)continue;
        if(!cross.has(n.id))cross.set(n.id,{node:n,in:new Set()});
        cross.get(n.id).in.add(index);
      }
    }
    for(const x of cross.values()){
      const ids=[...x.in];
      if(ids.length<2)continue;
      const key=ids.join(',');
      if(!groups.has(key))groups.set(key,{ids,nodes:[]});
      groups.get(key).nodes.push(x.node);
      for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
        const k=ids[i]+','+ids[j];
        if(!pairs.has(k))pairs.set(k,{a:ids[i],b:ids[j],nodes:[]});
        pairs.get(k).nodes.push(x.node);
      }
    }
    return {cross,groups:[...groups.values()],pairs:[...pairs.values()]};
  }
  function pathLabel(p){return p.name||p.id||'未命名通路';}
  function nodeLabel(n){return [n.name,n.id].filter(Boolean).join(' · ');}
  function nodeSummary(list){
    const n=make('details'),summary=make('summary',list.length+' 个共享节点');
    n.append(summary);
    const out=make('ul');
    for(const item of list){
      const li=make('li');li.append(localLink(item.url,nodeLabel(item)));out.append(li);
    }
    n.append(out);return n;
  }
  function show(r){
    const {target,pathways}=r;
    by('results').hidden=false;
    by('target').replaceChildren(localLink(target.url,[target.gene,target.name,target.id,target.species,target.matchedBy].filter(Boolean).join(' · ')));
    function literature(term, label, pathLabel, identity) {
      const action=make('button','查课题证据');
      action.type='button';action.setAttribute('aria-label','查 '+label+' 的课题证据');
      action.addEventListener('click',()=>window.workbenchOpenEvidenceFor({query:term,label,pathLabel,identity}));
      return action;
    }
    by('target').append(literature(target.gene||target.name||target.id,target.name||target.gene||target.id,'靶点关联检索',target.id));
    by('origin').textContent=r.origin||'';
    by('limits').replaceChildren(...asArray(r.limits).map(v=>make('li',v)));
    panel.replaceChildren();overlap.replaceChildren();
    const cross=analyze(pathways),selector=by('path-select'),body=by('nodes');
    selector.replaceChildren(...pathways.map((p,i)=>new Option(pathLabel(p),i)));
    selector.disabled=!pathways.length;
    function showPath(i){
      const p=pathways[i];body.replaceChildren();
      if(!p)return;
      const nodes=asArray(p.nodes);
      if(!nodes.length){
        const row=body.insertRow(),td=row.insertCell();td.colSpan=5;
        td.textContent=p.status||(p.nodeStatus==='ok'?'已取得成员清单，符合本页范围的参考实体为 0 项。':'通路成员尚未取得。');return;
      }
      for(const n of nodes){
        const row=body.insertRow();
        const readout=[n.kind||'未注明',n.readout||'读出待查原文'].join(' · ');
        const related=n.comparable!==false&&cross.cross.get(n.id)?.in;
        const others=related&&[...related].filter(j=>j!==i);
        const relation=make('div',n.direction==='成员'||!n.direction?'成员 · 方向待核':n.direction);
        if(others?.length){
          const details=make('details'),list=make('ul');
          details.append(make('summary','还见 '+others.length+' 条已读通路'),list);
          for(const j of others){
            const item=make('li'),other=pathways[j];
            item.append(localLink(other.url,pathLabel(other)));list.append(item);
          }
          relation.append(details);
        }
        const resources=make('div',undefined,'sc-node-links');
        resources.append(localLink(n.url,n.evidence||'数据库条目'));
        if(n.name||n.id)resources.append(literature(n.name||n.id,n.name||n.id,pathLabel(p),n.id||'原始条目未列编号'));
        for(const value of [n.name||n.id,n.id||'未注明',readout,relation,resources]){
          const td=row.insertCell();if(value instanceof Node)td.append(value);else td.textContent=value;
        }
      }
    }
    selector.onchange=()=>showPath(Number(selector.value));showPath(0);
    if(!pathways.length){
      const note=r.mappingStatus==='error'?'Reactome 通路检索未完成。'+r.mappingIssue:'Reactome 已返回，符合当前筛选范围的通路为 0 条。';
      panel.append(make('p',note));return;
    }
    for(const [i,p] of pathways.entries()){
      const d=make('div',undefined,'te-path-card');
      const nodes=asArray(p.nodes);
      const select=make('button',pathLabel(p));select.type='button';select.onclick=()=>{
        selector.value=String(i);showPath(i);selector.focus();
      };
      d.append(select,make('p',p.nodeStatus==='ok'||nodes.length?nodes.length+' 个已读取实体':'成员清单待取得'));
      d.append(localLink(p.url,'查公开通路记录 ↗'));
      if(p.status)d.append(make('p',p.status));
      panel.append(d);
    }
    const otherPaths=asArray(r.otherPathways);
    if(otherPaths.length){
      const details=make('details',undefined,'te-path-index'),list=make('ul');
      details.append(make('summary','其余 '+otherPaths.length+' 条通路的来源索引'),list);
      for(const p of otherPaths){
        const item=make('li');item.append(localLink(p.url,pathLabel(p)+' · '+p.id));list.append(item);
      }
      panel.append(details);
    }
    const unavailable=pathways.filter(p=>p.nodeUnavailable);
    if(unavailable.length) overlap.append(make('p','成员检索未完成的通路有 '+unavailable.map(pathLabel).join('、')+'。交集仅覆盖已取得的成员。'));
    if(pathways.length-unavailable.length<2){
      overlap.append(make('p','至少需要两条已取得成员清单的通路才能比较交集。'));return;
    }
    if(!cross.groups.length){
      overlap.append(make('p','在本次取得且可比对的实体中没有检出跨通路共享标识。'));
      return;
    }
    overlap.append(make('h4','共享节点的通路集合'),
      table(['准确出现的通路集合','节点'],cross.groups.map(g=>[
        g.ids.map(i=>pathLabel(pathways[i])).join(' ／ '),nodeSummary(g.nodes)
      ]),'共享节点集合'));
    const d=make('details');
    d.append(make('summary','查看所有非空的两两交集 · '+cross.pairs.length+' 对'),
      table(['通路一','通路二','共同节点'],cross.pairs.map(g=>[
        pathLabel(pathways[g.a]),pathLabel(pathways[g.b]),nodeSummary(g.nodes)
      ]),'通路两两交集'));
    overlap.append(d);
  }
  const retry=by('retry'), stop=by('cancel');
  let retryBasis=null;
  const normalized=query=>String(query||'').trim().toUpperCase();
  const displayed=()=>payload ? ' 当前显示并可导出 '+(payload.target.gene||payload.target.id)+' 的结果。' : '';
  function findAgain() {find(by('query').value,{retryPrevious:true});}
  retry.addEventListener('click',findAgain);
  function cancelLookup() {
    current?.abort();current=null;
    by('submit').disabled=false;stop.hidden=true;
  }
  by('query').addEventListener('input',()=>{
    cancelLookup();retry.hidden=true;retryBasis=null;tip('点击查询通路检索当前输入。'+displayed());
  });
  stop.addEventListener('click',()=>{
    cancelLookup();retry.hidden=false;tip('本次检索已取消。'+displayed());
  });
  async function find(query,{online=true,retryPrevious=false}={}){
    cancelLookup();
    const request=new AbortController();current=request;
    by('submit').disabled=true;stop.hidden=false;retry.hidden=true;
    tip('正在查询 '+(normalized(query)||'靶点')+'。'+displayed());
    const previous=retryPrevious && retryBasis?.query===normalized(query) ? retryBasis : null;
    if (!retryPrevious) retryBasis=null;
    try{
      const r=await window.WBTargetData.lookup(query,{signal:request.signal,online,previous});
      if(current!==request)return;
      retryBasis=online ? r : null;
      const keepEarlier=r.mappingStatus==='error' && payload?.query===r.query && payload.mappingStatus==='ok';
      if(!keepEarlier){show(r);payload=r;}
      by('export').disabled=false;
      const missing=r.pathways.filter(p=>p.nodeUnavailable);
      if(!online) tip('已加载离线示例 '+(r.target.gene||r.target.id)+'。');
      else if(r.mappingStatus==='error') {
        retry.hidden=false;
        tip('UniProtKB 已取得 '+r.target.id+'。Reactome 通路检索未完成。'+r.mappingIssue+
          (keepEarlier?' 下方保留 '+new Date(payload.mappingRetrievedAt).toLocaleString('zh-CN')+' 取得的通路结果。':''),'error');
        const manual=new URL('https://reactome.org/content/query');manual.searchParams.set('q',r.target.id);
        by('status').append(' ',localLink(manual.href,'在 Reactome 官网查询 ↗'));
      } else {
        retry.hidden=!missing.length;
        tip('UniProtKB 已取得 '+r.target.id+'。Reactome 返回 '+(r.pathways.length+r.otherPathways.length)+
          ' 条符合范围的通路。'+(r.pathways.length?'已取得 '+(r.pathways.length-missing.length)+' / '+r.pathways.length+' 条所选通路的成员清单。':'')+
          (missing.length?'其余成员检索未完成，可重试。':''),missing.length?'error':'');
      }
    }catch(err){
      if(current!==request)return;
      retry.hidden=Boolean(err.resolvedEmpty || err.ambiguousState) || !normalized(query);
      tip((err.resolvedEmpty?'':'靶点检索未完成。')+(err.message||'请重试。')+displayed(),'error');
      const term=normalized(query);
      if (!err.ambiguousState && /^[A-Z0-9][A-Z0-9.-]{0,23}$/.test(term)){
        const manual=new URL('https://www.uniprot.org/uniprotkb');
        manual.searchParams.set('query',term+' AND organism_id:9606 AND reviewed:true');
        by('status').append(' ',localLink(manual.href,'在 UniProt 官网查询 ↗'));
      }
    }finally{if(current===request){current=null;stop.hidden=true;by('submit').disabled=false;}}
  }
  window.addEventListener('hashchange',()=>{
    if(current && location.hash.split('/')[0]!=='#target-evidence'){
      cancelLookup();retry.hidden=false;tip('已离开靶点查询，本次检索已取消。'+displayed());
    }
  });
  form.addEventListener('submit',e=>{e.preventDefault();find(by('query').value);});
  by('demo').addEventListener('click',()=>{
    const demo=window.WBTargetData.demoQuery||by('demo').dataset.query||'MAPK1';
    by('query').value=demo;find(demo,{online:false});
  });
  by('export').onclick=()=>{
    if(!payload)return;
    const {groups,pairs}=analyze(payload.pathways);
    const pathwayId=i=>payload.pathways[i].id;
    const body=JSON.stringify({...payload,overlap:{
      groups:groups.map(g=>({pathwayIds:g.ids.map(pathwayId),nodes:g.nodes})),
      pairs:pairs.map(g=>({pathwayIds:[pathwayId(g.a),pathwayId(g.b)],nodes:g.nodes}))
    }},null,2);
    const url=URL.createObjectURL(new Blob([body],{type:'application/json;charset=utf-8'}));
    const a=make('a');a.href=url;a.download='靶点通路证据_'+String(payload.target.gene||payload.target.id||'记录').replace(/[^\w-]/g,'_')+'.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),5000);
  };

  // Logic exercise operates on reader-entered observations only.
  function mountLogic(host){
    if(!host)return;
    const count=make('select');count.setAttribute('aria-label','条件数量');
    for(let n=2;n<=6;n++)count.add(new Option(n+' 个条件',n));count.value='3';
    const label=make('label','条件数量 ');label.append(count);
    const fields=make('div',undefined,'te-logic-fields');
    const outcome=make('p');outcome.setAttribute('role','status');
    host.append(label,fields,outcome);
    const predict=()=>{
      const states=[...fields.querySelectorAll('select')].map(e=>e.value);
      const value=states.includes('0')?'假':states.every(x=>x==='1')?'真':'未知';
      outcome.textContent='AND 判定 '+value+'。此处输出表示输入的观察条件是否全部满足。';
      outcome.dataset.result=value;
    };
    function reset(){
      const old=[...fields.querySelectorAll('select')].map(x=>x.value);
      fields.replaceChildren(...Array.from({length:Number(count.value)},(_,i)=>{
        const text=make('label','条件 '+String.fromCharCode(65+i));
        const select=make('select');
        for(const [name,key] of [['未知','?'],['满足','1'],['不满足','0']])select.add(new Option(name,key));
        select.value=old[i]||'?';select.addEventListener('change',predict);text.append(select);return text;
      }));
      predict();
    }
    count.addEventListener('change',reset);reset();
  }
  mountLogic(root.querySelector('[data-te-logic]'));
  const locate=()=>{
    const id={'#target-evidence/target-protein':'target-protein','#target-evidence/te-logic':'te-logic'}[location.hash];
    const anchor=id&&document.getElementById(id);
    if(anchor)window.WBViewMotion.queue(anchor);
  };
  root.addEventListener('click',e=>{if(e.target.closest('a')?.hash===location.hash)locate();});
  window.addEventListener('hashchange',locate);locate();
})();
