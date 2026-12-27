
(() => {
  'use strict';
  const panel=document.getElementById('sc-target-tools');
  const path=document.getElementById('sc-target-path');
  const node=document.getElementById('sc-target-node');
  const useNode=document.getElementById('sc-target-open');
  const search=document.getElementById('sc-query');
  const name=document.getElementById('sc-gene-name');
  const check=document.getElementById('sc-gene-check');
  const result=document.getElementById('sc-gene-result');
  const message=document.getElementById('sc-gene-status');
  let topics=[], pending=null;
  const ranges=document.getElementById('sc-node-range');
  const rangeLabel=document.getElementById('sc-node-range-label');
  let selectedIdentity=null;
  let importedTopic=null;
  window.workbenchResetLookupOrigin=()=>{selectedIdentity=null;importedTopic=null;};
  window.workbenchOpenEvidenceFor=record=>{
    if(!record.query)return;
    location.hash='#skill-center/search';
    window.workbenchPrefillTopicLiterature(record.query);
    importedTopic=record;
    search.focus();
  };
  function updateRange() {
    const item=topics.find(t=>t.route===node.value);
    const terms=item?[item.query,...(item.alternatives||[])]:[];
    ranges.replaceChildren(...terms.map(term=>new Option(term,term)));
    rangeLabel.hidden=terms.length<=1;
    useNode.disabled=!item;
    document.getElementById('sc-target-add').disabled=!item;
  }
  const catalog = () => window.WBResearchTopics?.list() || [];
  const combineAdd=document.getElementById('sc-target-add');
  const combineUse=document.getElementById('sc-combined-use');
  const combineList=document.getElementById('sc-combined-items');
  const combineStatus=document.getElementById('sc-combined-status');
  let members=[];
  function groupAlternatives(value) {
    return value.replace(/\(?\s*([\p{L}\p{N}_.-]+(?:\s+OR\s+[\p{L}\p{N}_.-]+)+)\s*\)?/gu, (_,terms)=>' ('+terms+') ').replace(/\s+/g,' ').trim();
  }
  function queryClauses(query) {
    const normalized=window.WBProjectSearch?.sourceQuery(query) || query;
    return (groupAlternatives(normalized).match(/\([^()]+\)|[^\s()]+/g) || [])
      .map(clause=>clause.replace(/[()]/g,'').split(/\s+OR\s+/).map(term=>term.toLowerCase()));
  }
  function canDistinguish(rows) {
    const clauses=rows.map(row=>queryClauses(row.query));
    return clauses.every((nodeClauses,index)=>{
      const other=clauses.filter((_,i)=>i!==index).flat();
      return nodeClauses.some(clause=>!other.some(candidate=>candidate.every(term=>clause.includes(term))));
    });
  }
  const joinedQuery=rows=>rows.map(row=>groupAlternatives(row.query)).join(' ');
  function renderMembers() {
    combineList.replaceChildren(...members.map((member,index)=>{
      const li=document.createElement('li');
      const caption=document.createElement('span');
      caption.textContent=member.pathLabel+'／'+member.label+' · '+member.query;
      const remove=document.createElement('button');
      remove.type='button';remove.textContent='移除';
      remove.setAttribute('aria-label','移除 '+member.pathLabel+'／'+member.label);
      remove.addEventListener('click',()=>{
        members.splice(index,1);renderMembers();
        combineStatus.textContent=members.length<2?'已移除。至少选择两个检索条件不同的节点。':'已移除，当前选有 '+members.length+' 个节点。';
        const next=combineList.querySelectorAll('button');
        (next[Math.min(index,next.length-1)] || (combineAdd.disabled?path:combineAdd)).focus();
      });
      li.append(caption,remove);return li;
    }));
    combineUse.disabled=members.length<2;
  }
  combineAdd.addEventListener('click',()=>{
    const item=topics.find(topic=>topic.route===node.value);
    if(!item)return;
    const member={pathLabel:item.pathLabel,label:item.label,route:item.route,query:ranges.value || item.query};
    if(members.some(row=>row.route===member.route)){
      combineStatus.textContent='已选中这个节点。如需改变其检索范围，请先移除再添加。';return;
    }
    const next=[...members,member];
    if(!canDistinguish(next)){
      combineStatus.textContent='该条件与已选节点相同，或其中一个条件已包含在其他条件中。请选择独立的检索范围。';return;
    }
    const combined=joinedQuery(next);
    if(combined.length>search.maxLength){
      combineStatus.textContent='合并后为 '+combined.length+' 个字符，超过检索框的 '+search.maxLength+' 字符上限。可移除节点或缩小其检索范围。';return;
    }
    members=next;renderMembers();
    combineStatus.textContent='已选 '+members.length+' 个节点。'+(members.length<2?'请再选择一个节点。':'可带入检索框。');
  });
  combineUse.addEventListener('click',()=>{
    if(members.length<2)return;
    window.workbenchOpenEvidenceFor({query:joinedQuery(members),members:members.map(member=>({...member}))});
    combineStatus.textContent='联合条件已带入。点击搜索可查询同篇文献。';
  });

  function nodesForPath() {
    node.replaceChildren(new Option('选择节点',''));
    for(const record of topics.filter(item=>item.pathId===path.value)) node.add(new Option(record.label,record.route));
    node.disabled=!path.value;
    updateRange();
  }
  function prepareCatalog() {
    if (topics.length) return;
    topics=catalog();
    if(!topics.length)return;
    const routes=new Map(topics.map(item=>[item.pathId,item.pathLabel]));
    for(const [id,label] of routes) path.add(new Option(label,id));
  }
  function syncPicker() {
    if(!panel.open)return;
    prepareCatalog();
    const current=window.WBResearchTopics?.current();
    if(current?.pathId && topics.some(topic=>topic.pathId===current.pathId)){
      path.value=current.pathId;
      nodesForPath();
      const matched=topics.find(t=>t.pathId===current.pathId && t.nodeId===current.nodeId);
      if(matched)node.value=matched.route;
      updateRange();
      if(matched && [matched.query,...matched.alternatives].includes(current.query))ranges.value=current.query;
    }
  }
  panel.addEventListener('toggle',()=>{
    if(!panel.open)return;
    syncPicker();
    const input=search.value.trim();
    if(!name.value && /^[A-Za-z][A-Za-z0-9-]{0,29}$/.test(input) && !/^p-?[A-Z]{2}/.test(input))name.value=input;
  });
  window.addEventListener('hashchange',()=>requestAnimationFrame(syncPicker));
  path.addEventListener('change',nodesForPath);
  node.addEventListener('change',updateRange);
  useNode.addEventListener('click',()=>{
    const item=topics.find(t=>t.route===node.value);
    if(!item)return;
    selectedIdentity=null;
    const query=ranges.value || item.query;
    const apply=()=>{if(location.hash===item.route){window.workbenchPrefillTopicLiterature(query);syncPicker();search.focus();}};
    if(location.hash===item.route)apply();
    else {window.addEventListener('hashchange',apply,{once:true});location.hash=item.route;}
  });
  search.addEventListener('input',window.workbenchResetLookupOrigin);
  window.workbenchQueryDescription = subject => {
    const item=window.WBResearchTopics?.current();
    const same = value => String(value??'').trim().normalize('NFKC')===subject.trim().normalize('NFKC');
    if(subject && same(search.value) && selectedIdentity && same(selectedIdentity.symbol))
      return '本次通过 HGNC 选定的人类基因是 '+selectedIdentity.symbol+'（'+selectedIdentity.id+'），官方名称为 '+selectedIdentity.name+'。';
    if(importedTopic?.members && subject && same(search.value) && same(importedTopic.query))
      return '本次联合检索的工作台条目为 ' + importedTopic.members.map(member=>member.pathLabel+'／'+member.label+'（'+member.query+'）').join('、') + '。请核对同篇原文是否在同一个模型、外加条件和终点上分别测量这些对象，并注明只能分别支持的条目。';
    if(importedTopic && subject && same(search.value) && same(importedTopic.query))
      return '来自工作台的'+importedTopic.pathLabel+'。当前条目为 '+importedTopic.label+'，其标识为 '+importedTopic.identity+'。该条目用于确认研究对象。';
    if(!item || !subject || !same(search.value) || !same(item.query))return '';
    return '工作台所选通路为 '+item.pathLabel+'，当前条目为 '+item.label+'。请按所查对象的层级核对同义名、家族成员和实测状态。';
  };
  function resetLookup() {
    pending?.abort();
    pending=null;
    check.disabled=false;
    result.replaceChildren();message.textContent='';
  }
  name.addEventListener('input',resetLookup);
  async function fetchField(field,term,signal) {
    const url='https://rest.genenames.org/fetch/'+field+'/'+encodeURIComponent(term);
    const response=await window.WBSearchPrivacy.fetch(url,{signal,headers:{Accept:'application/json'},credentials:'omit',referrerPolicy:'no-referrer'});
    if(!response.ok)throw new Error('HGNC '+response.status);
    const body=await response.json();
    if(!Array.isArray(body?.response?.docs))throw new Error('HGNC 格式');
    return body.response.docs.filter(record=>{
      const values=[record[field]].flat();
      return record.status==='Approved' && /^HGNC:\d+$/.test(record.hgnc_id) && values.some(v=>typeof v==='string'&&v.toUpperCase()===term);
    }).map(record=>({id:record.hgnc_id,symbol:record.symbol,name:record.name, field}));
  }
  const fieldNames={symbol:'官方符号',alias_symbol:'别名',prev_symbol:'历史符号'};
  function showGene(gene) {
    const li=document.createElement('li');
    const ref=document.createElement('a');
    ref.href='https://www.genenames.org/data/gene-symbol-report/#!/hgnc_id/'+encodeURIComponent(gene.id);
    ref.target='_blank';ref.rel='noopener noreferrer';ref.textContent=gene.symbol+' · '+gene.id+' ↗';
    const label=document.createElement('span');label.textContent=gene.name+' · '+fieldNames[gene.field];
    const use=document.createElement('button');use.type='button';use.textContent='用此符号检索';
    use.addEventListener('click',()=>{
      location.hash='#skill-center/search';
      window.workbenchPrefillTopicLiterature(gene.symbol);
      selectedIdentity=gene;
      document.getElementById('sc-search').requestSubmit();search.focus();
    });
    li.append(ref,label,use);return li;
  }
  let lastLookup=null;
  check.addEventListener('click',async()=>{
    resetLookup();
    const entered=name.value.trim().normalize('NFKC');
    if(/^p-?[A-Z]{2}/.test(entered)){
      message.textContent='这个写法可能指磷酸化状态。可在上方按原状态查文献，或在这里输入基因的官方符号。';return;
    }
    const term=entered.toUpperCase();
    if(!/^[A-Z][A-Z0-9-]{0,35}$/.test(term)){message.textContent='请输入单个人类基因符号或别名。';return;}
    const all=Object.keys(fieldNames);
    const retained=lastLookup?.term===term && lastLookup.success.size<all.length ? lastLookup.success : [];
    const success=new Map(retained), failures=new Map();
    const todo=all.filter(field=>!success.has(field));
    const pendingFields=new Set(todo);
    const request=new AbortController();pending=request;check.disabled=true;
    lastLookup={term,success};
    function showProgress() {
      const genes=new Map();
      for(const field of all)for(const item of success.get(field)||[])if(!genes.has(item.id))genes.set(item.id,item);
      result.replaceChildren(...[...genes.values()].map(showGene));
      const parts=[];
      if(genes.size) parts.push('找到 '+genes.size+' 条名称记录，请按全名选择。');
      else if(success.size && !pendingFields.size) parts.push('已取得的字段中未找到精确匹配。');
      if(pendingFields.size)parts.push('正在查询'+[...pendingFields].map(f=>fieldNames[f]).join('、')+'。');
      if(failures.size)parts.push('未完成'+[...failures].map(([f,msg])=>fieldNames[f]+'（'+msg+'）').join('、')+'。可再次查询这些字段，或按原词查文献。');
      message.textContent=parts.join('');
    }
    showProgress();
    const timer=setTimeout(()=>request.abort(),18_000);
    try{
      await Promise.all(todo.map(async field=>{
        try{
          const items=await fetchField(field,term,request.signal);
          if(pending===request)success.set(field,items);
        }catch(error){
          if(pending!==request)return;
          const reason=request.signal.aborted?'18 秒超时':error.name==='TypeError'?'连接失败':error.name==='SyntaxError'?'返回格式异常':error.message;
          failures.set(field,reason);
        }finally{
          pendingFields.delete(field);
          if(pending===request)showProgress();
        }
      }));
    }finally{
      clearTimeout(timer);if(pending===request){pending=null;check.disabled=false;}
    }
  });
})();

