/* Offline references between source records. Reading this module does not parse the datasets. */
(() => {
  'use strict';

  const text=value=>typeof value==='string' ? value.trim() : '';
  const array=value=>Array.isArray(value) ? value : [];
  const fold=value=>text(value).normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
  const distinct=values=>[...new Set(values.filter(Boolean))];
  const routePart=value=>encodeURIComponent(String(value));
  const gapLabels=Object.freeze({
    'missing-source':'文献标识待核','conflicting-identity':'文献标识存在冲突','conflicting-audit':'原记录与可信度备注不一致',
    'archive-mismatch':'归档核查表与当前记录字段不一致',
    'missing-panel':'缺少图号','uncertain-panel':'原图定位待核','compound-panel':'多个位置待分别核对',
    'figure-only':'仅定位到整幅图','missing-asset':'响应索引未附原图','missing-condition':'原记录未单列外加条件',
    'missing-model':'缺少实验对象','missing-readout':'缺少实测读出','recorded-gap':'原记录列有适用边界或缺项',
    'indirect-readout':'原卡标为代理、标志或背景读出'
  });

  function publicURL(raw) {
    try {
      const u=new URL(raw);
      return ['https:','http:'].includes(u.protocol) && !u.username && !u.password ? u.href : '';
    } catch {return '';}
  }
  function articleURL(raw) {
    const safe=publicURL(raw);
    if (!safe) return '';
    const url=new URL(safe);
    if (!url.pathname.replace(/\//g,'')) return '';
    url.hash='';
    return url.href;
  }
  function identifiers(row) {
    const out=[];
    function add(kind,value) {
      let id=text(value);
      if (kind==='doi') {
        id=id.replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i,'').toLowerCase();
        if (!/^10\.\d{4,9}\/[-._;()/:a-z0-9%+]+$/i.test(id)) return;
      } else if (kind==='pmid') {
        if (!/^[1-9]\d{0,8}$/.test(id)) return;
      } else {
        id=id.toUpperCase();
        if (!/^PMC[1-9]\d*$/.test(id)) return;
      }
      out.push(kind+':'+id);
    }
    for (const key of ['doi','pmid','pmcid']) if (row[key]!=null) add(key,String(row[key]));
    const safe=articleURL(row.url);
    if (safe) {
      const u=new URL(safe),host=u.hostname.toLowerCase(),p=u.pathname;
      if (['doi.org','dx.doi.org'].includes(host)) {
        try {add('doi',decodeURIComponent(p.slice(1)));} catch { /* malformed URI, no identity */ }
      }
      if (host==='pubmed.ncbi.nlm.nih.gov') add('pmid',p.match(/^\/(\d+)\/?$/)?.[1]);
      if (host==='pmc.ncbi.nlm.nih.gov' || host==='www.ncbi.nlm.nih.gov') add('pmcid',p.match(/\/(?:articles)\/(PMC\d+)(?:\/|$)/i)?.[1]);
      if (host==='europepmc.org') {
        const m=p.match(/^\/articles?\/(MED|PMC)\/(\w+)\/?$/i);
        if (m) add(m[1].toUpperCase()==='MED'?'pmid':'pmcid',m[2]);
      }
    }
    return distinct(out);
  }

  function queryIdentifiers(token) {
    const tagged=token.match(/^(doi|pmid|pmcid):(.+)$/);
    if(tagged) return identifiers({[tagged[1]]:tagged[2]});
    if(/^https?:\/\//.test(token)) return identifiers({url:token});
    if(/^10\.\d+\//.test(token)) return identifiers({doi:token});
    if(/^pmc\d+$/.test(token)) return identifiers({pmcid:token});
    if(/^\d{6,9}$/.test(token)) return identifiers({pmid:token});
    return [];
  }

  // Multiple stable IDs may denote the same publication. Any contradictory ID namespace
  // makes the entire connected identity ambiguous instead of choosing an arbitrary DOI.
  function bibliographies(rows) {
    const parents=new Map(),links=new Map();
    function root(k) {
      let n=k;
      while (parents.get(n)!==n) n=parents.get(n);
      return n;
    }
    for (const row of rows) {
      const ids=identifiers(row);
      if (!ids.length) continue;
      for (const id of ids) if (!parents.has(id)) parents.set(id,id);
      for (const id of ids.slice(1)) parents.set(root(id),root(ids[0]));
      const url=articleURL(row.url);
      if (url) {
        if (!links.has(url)) links.set(url,new Set());
        links.get(url).add(ids[0]);
      }
    }
    const clusters=new Map();
    for (const key of parents.keys()) {
      const anchor=root(key);
      if (!clusters.has(anchor)) clusters.set(anchor,{doi:[],pmid:[],pmcid:[]});
      const i=key.indexOf(':');
      clusters.get(anchor)[key.slice(0,i)].push(key.slice(i+1));
    }
    return row=>{
      const ids=distinct([...identifiers(row),...(links.get(articleURL(row.url)) || [])]);
      const anchors=distinct(ids.filter(id=>parents.has(id)).map(root));
      if (!anchors.length) return {workId:''};
      const cluster=clusters.get(anchors[0]);
      if (anchors.length!==1 || Object.values(cluster).some(values=>values.length>1)) return {workId:'',conflict:true};
      // A figure catalog may supply an ID that is absent from the source tables.
      // An explicit mismatch with a known ID must not be discarded during lookup.
      if (ids.some(id=>{
        const split=id.indexOf(':'),known=cluster[id.slice(0,split)];
        return known?.length && !known.includes(id.slice(split+1));
      })) return {workId:'',conflict:true};
      const doi=cluster.doi[0] || '',pmid=cluster.pmid[0] || '',pmcid=cluster.pmcid[0] || '';
      return {workId:doi?'doi:'+doi:pmid?'pmid:'+pmid:'pmcid:'+pmcid,doi,pmid,pmcid};
    };
  }

  function panelLocation(value,status='') {
    const label=text(value).normalize('NFKC').trim();
    if (/待核|尚未|未能核|未核实|未搜索到|未定位|未能定位|来稿|^参考|no figure/i.test(label) || /未搜索到.*(?:组合|所述)/.test(status)) return {kind:'uncertain'};
    const match=label.match(/^(?:(Suppl(?:ement(?:ary|al)?)?\.?|Extended\s+Data)\s*)?(?:Fig(?:ure)?\.?)\s*(S?)(\d+)\s*([A-Z])?(.*)$/i);
    if (!match) return {kind:label && /\bfig(?:ure)?s?\.?\s*\d|图\s*\d/i.test(label)?'compound':'missing'};
    const tail=match[5].trim();
    if (tail && !/^(?:\([^()]*\)|左图|右图|上图|下图)$/.test(tail)) return {kind:'compound'};
    if (/\bFig(?:ure)?s?\.?\s*\d|图\s*\d|(?:并见|另见|参见|含|及|和|见|and\b|see\b|[,&+/])\s*(?:panel\s+)?(?:S?\d+\s*)?[A-Z](?=\b|[)）])|\b[A-Z]\s*[-–—]\s*[A-Z]\b|\b\d+\s*[A-Z]\s*[-–—]/i.test(tail)) return {kind:'compound'};
    if (!match[4]) return {kind:'figure'};
    const scope=/^extended/i.test(match[1] || '')?'extended':match[1] || match[2]?'supp':'main';
    const panel=match[3]+match[4].toUpperCase();
    const display=(scope==='extended'?'Extended Data Fig. ':scope==='supp'?'Suppl. Fig. ':'Fig. ')+(match[2]?'S':'')+panel;
    return {kind:'panel',key:scope+'/'+(match[2]?'s':'')+panel.toLowerCase(),label:display};
  }

  function createIndex(input={}) {
    const dose=input.dose || {},audit=input.audit || {},figures=array(input.figures);
    const sourceRows=array(audit.sources),sourceById=new Map(sourceRows.map(s=>[s.id,s]));
    const casesByToken=new Map();
    for(const c of array(audit.cases)) {
      if(!casesByToken.has(c.token)) casesByToken.set(c.token,[]);
      casesByToken.get(c.token).push(c);
    }
    const mechanisms=array(input.mechanisms).map(m=>({id:m.id,title:m.title,href:'#mechanisms/'+routePart(m.id)}));
    const mechanismById=new Map(mechanisms.map(m=>[m.id,m]));
    const rows=[],responseKeys=new Map(),auditMatches=new Map(),externalMap=new Map();
    // Permanent within each table/group. Give new items a fresh number, never
    // renumber a sort or reuse a deleted number. Legacy inputs used array slots.
    const assigned=new Set();
    function recordNumber(group,item,slot) {
      const index=item.recordIndex ?? slot, id=group+':'+index;
      if(!Number.isSafeInteger(index) || index<0 || assigned.has(id)) throw new Error('Invalid or duplicate evidence ID: '+id);
      assigned.add(id);
      return index;
    }
    const rowKey=(group,title,panel,url)=>JSON.stringify([group,text(title),text(panel),publicURL(url)]);
    function noteResponse(key,row) {
      if(!responseKeys.has(key)) responseKeys.set(key,[]);
      responseKeys.get(key).push(row);
    }

    for (const [key,items] of Object.entries(dose)) array(items).forEach((item,slot)=>{
      const i=recordNumber('response:'+key,item,slot);
      const token=key+':'+i;
      const auditRows=casesByToken.get(token) || [];
      const check=auditRows.length===1 ? auditRows[0] : null;
      const checked=check && check.key===key && check.index===i && check.title===item.title && check.figure===item.panel &&
        (check.figureStatus==null || check.figureStatus===item.figureStatus) &&
        (check.imageEmbedded==null || check.imageEmbedded===Boolean(item.imageAsset)) &&
        publicURL(item.url) && publicURL(check.sourceUrl)===publicURL(item.url) ? check : null;
      const src=sourceById.get(checked?.sourceId || item.credibility?.sourceId);
      const sameSource=src && articleURL(src.url) && articleURL(src.url)===articleURL(item.url);
      const row={id:'response:'+token,kind:'response',group:key,title:text(item.title),panel:text(item.panel),url:publicURL(item.url),
        doi:sameSource ? src.doi : '',pmid:sameSource ? src.pmid : '',pmcid:sameSource ? src.pmcid : '',
        condition:text(item.condition),sourceDescription:text(item.model),model:text(item.cellType),readout:text(item.readoutType)||text(item.endpoint),
        time:text(item.time),genotype:text(item.genotype),status:text(item.figureStatus),
        grade:auditRows.length && !checked ? '' : text(checked?.grade || item.credibility?.noteGrade),
        auditReview:checked ? {grade:text(checked.grade),note:text(checked.note)} : null,
        auditConflict:Boolean(auditRows.length && !checked),
        asset:text(item.imageAsset),note:text(item.auditFinding || item.reviewNote),
        mechanisms:distinct([item.targetId,...array(item.appliesTo)]).map(id=>mechanismById.get(id)).filter(Boolean),
        comparisonStatus:text(item.comparisonStatus)||'本索引未登记同批比较关系',href:'#quantitative',index:i};
      rows.push(row);
      noteResponse(rowKey(key,row.title,row.panel,row.url),{row,original:item});
    });
    array(input.responseAudit?.rows).forEach((cells,index)=>{
      if (!Array.isArray(cells)) return;
      const [raw,group,cell,observation,status,figure,url,method]=cells,full=text(raw);
      const suffix=full.match(/ · ((?:route|sys|ref|vec)-[\w-]+)$/);
      const title=suffix ? full.slice(0,suffix.index) : full;
      if(!title || !text(group) || !text(figure) || !publicURL(url)) return;
      const matches=responseKeys.get(rowKey(group,title,figure,url)) || [];
      if (matches.length!==1) return;
      const {row,original}=matches[0];
      const observationText=original.model || original.endpoint ? text(original.model)+' / 终点：'+text(original.endpoint) : '';
      const archiveText=original.auditFinding ? observationText+' · 本轮核查：'+text(original.auditFinding) : observationText;
      const methods=original.protocol;
      const methodText=methods ? [text(methods.status)+' · '+text(methods.summary),...array(methods.links).map(l=>text(l?.url))].join('\n') : '';
      if (text(cell)!==row.model || text(status)!==row.status || text(observation)!==archiveText || text(method)!==methodText) {
        row.archiveMismatch=true;
        return;
      }
      auditMatches.set(index,row);
      row.href='#response-audit/audit-response-table/'+routePart(row.id);
      const mechanism=suffix && mechanismById.get(suffix[1]);
      if (mechanism && !row.mechanisms.some(m=>m.id===mechanism.id)) row.mechanisms.push(mechanism);
    });
    const responseCount=rows.length;

    for (const group of array(input.external)) array(group.cards).forEach((item,slot)=>{
      const index=recordNumber('external:'+group.route,item,slot);
      const declaredGaps=Array.isArray(item.gaps) ? item.gaps.map(text).filter(Boolean) : [text(item.gaps)].filter(Boolean);
      const row={id:'external:'+group.route+':'+index,kind:'external',group:group.route,groupTitle:text(group.title),title:text(item.title),panel:text(item.fig),
        condition:text(item.condition),inputDetail:text(item.inputDetail),inputLabel:text(item.inputLabel),model:text(item.model),readout:text(item.readout),
        genotype:text(item.genotype),time:text(item.time),endpoint:text(item.endpoint),sourceDescription:text(item.finding),
        doi:text(item.doi),pmid:String(item.pmid || ''),pmcid:text(item.pmcid),url:publicURL(item.url),
        status:text(item.figureStatus) || '原卡未登记图像获取状态',evidence:text(item.evidence),grade:text(item.grade),asset:'',
        note:declaredGaps.join('；'),declaredGaps,comparisonStatus:text(item.comparisonStatus)||'本索引未登记同批比较关系',mechanisms:[],
        href:'#atlas/exogenous-dose-evidence/'+routePart(group.route)+'/'+index,index};
      rows.push(row);
      externalMap.set(group.route+':'+index,row);
      if (item.id && String(item.id)!==String(index)) {
        const alias=group.route+':'+item.id;
        if(/^\d+$/.test(item.id) || externalMap.has(alias)) throw new Error('Ambiguous evidence alias: '+alias);
        externalMap.set(alias,row);
      }
    });

    const refs=bibliographies([...sourceRows,...rows]);
    const paperTitles=new Map();
    for(const src of sourceRows) {
      const id=refs(src).workId;
      if(id && src.title && !paperTitles.has(id)) paperTitles.set(id,text(src.title));
    }
    const figureLinks=new Map();
    for (const figure of figures) {
      const id=refs(figure).workId,location=panelLocation(figure.figure);
      if(!id || location.kind!=='panel') continue;
      const group=id+'|'+location.key;
      if(!figureLinks.has(group)) figureLinks.set(group,[]);
      figureLinks.get(group).push(figure);
    }
    const worksById=new Map(),recordsById=new Map();
    const gapMap={uncertain:'uncertain-panel',compound:'compound-panel',figure:'figure-only',missing:'missing-panel'};
    for(const row of rows) {
      const identity=refs(row),loc=panelLocation(row.panel,row.status);
      Object.assign(row,{workId:identity.workId,doi:identity.doi || row.doi || '',pmid:identity.pmid || row.pmid || '',
        pmcid:identity.pmcid || row.pmcid || '',locator:loc.kind,panelId:identity.workId && loc.key ? identity.workId+'|'+loc.key : ''});
      const codes=[];
      if(!row.workId) codes.push(identity.conflict?'conflicting-identity':'missing-source');
      if(row.auditConflict) codes.push('conflicting-audit');
      if(row.archiveMismatch) codes.push('archive-mismatch');
      if(gapMap[loc.kind]) codes.push(gapMap[loc.kind]);
      if(row.kind==='response' && !row.asset) codes.push('missing-asset');
      for(const [field,code] of [['condition','missing-condition'],['model','missing-model'],['readout','missing-readout']])
        if(!row[field] || /^(?:未知|待核实|未报告|未提供|未记录)[。.]?$/.test(row[field])) codes.push(code);
      if(row.kind==='external' && row.note) codes.push('recorded-gap');
      if(row.kind==='external' && ['proxy','marker','context'].includes(row.endpoint)) codes.push('indirect-readout');
      row.gaps=codes.map(code=>({code,label:gapLabels[code]}));
      const sourceURL=articleURL(row.url);
      const exactAssets=row.asset && !identity.conflict ? figures.filter(f=>{
        if (f.asset!==row.asset || text(f.figure)!==row.panel) return false;
        const figureSource=refs(f);
        return !figureSource.conflict && ((sourceURL && sourceURL===articleURL(f.url)) || (row.workId && figureSource.workId===row.workId));
      }) : [];
      const relatedFigures=[...exactAssets,...(figureLinks.get(row.panelId)||[])];
      row.figures=[...new Map(relatedFigures.map(f=>[JSON.stringify([f.asset,f.figure]),{asset:f.asset,title:text(f.title),figure:text(f.figure),url:publicURL(f.url)}])).values()];
      recordsById.set(row.id,row);
      if(!row.workId) continue;
      let study=worksById.get(row.workId);
      if(!study) {
        const {workId,doi,pmid,pmcid}=row;
        const fallback=doi?'DOI '+doi:pmid?'PMID '+pmid:pmcid;
        const url=doi?'https://doi.org/'+doi:pmid?'https://pubmed.ncbi.nlm.nih.gov/'+pmid+'/':'https://pmc.ncbi.nlm.nih.gov/articles/'+pmcid+'/';
        study={id:workId,title:paperTitles.get(workId) || fallback,doi,pmid,pmcid,url,records:[],panels:[]};
        worksById.set(workId,study);
      }
      study.records.push(row);
      if(row.panelId) {
        let panel=study.panels.find(p=>p.id===row.panelId);
        if(!panel) {panel={id:row.panelId,label:loc.label,records:[]};study.panels.push(panel);}
        panel.records.push(row);
      }
    }
    const works=[...worksById.values()];
    const stats={records:rows.length,works:works.length,panels:works.reduce((n,w)=>n+w.panels.length,0),
      responses:responseCount,external:rows.length-responseCount,withGaps:rows.filter(r=>r.gaps.length).length,mechanisms:mechanisms.length};
    function query({text:keyword='',kind,gap,workId}={}) {
      const normalized=fold(keyword).replace(/\b(doi|pmid|pmcid)\s*:?\s*(?=(?:pmc)?\d)/g,'$1:');
      const ids=[],terms=[];
      for (const token of normalized.split(/\s+/).filter(Boolean)) {
        const key=queryIdentifiers(token);
        if(key.length) ids.push(...key);else terms.push(token);
      }
      return rows.filter(r=>(!kind || r.kind===kind) && (!workId || r.workId===workId) &&
        (!gap || (gap==='any' ? r.gaps.length : r.gaps.some(g=>g.code===gap))) &&
        (!ids.length || ids.every(id=>identifiers(r).includes(id))) &&
        (!terms.length || terms.every(t=>fold([r.id,r.workId,r.title,r.group,r.groupTitle,r.panel,r.condition,r.inputDetail,r.sourceDescription,
          r.model,r.readout,r.genotype,r.doi,r.pmid,r.pmcid,r.url,worksById.get(r.workId)?.title,...r.mechanisms.flatMap(m=>[m.id,m.title])].join(' ')).includes(t))));
    }
    function related(id) {
      const row=recordsById.get(id),study=worksById.get(row?.workId);
      const result={samePanel:[],otherPanel:[],sameWorkUnresolved:[],explicitMechanisms:row?.mechanisms || []};
      for(const other of study?.records || []) {
        if(other===row) continue;
        if(!other.panelId || !row.panelId) result.sameWorkUnresolved.push(other);
        else if(other.panelId===row.panelId) result.samePanel.push(other);
        else result.otherPanel.push(other);
      }
      return result;
    }
    return {records:rows,works,mechanisms,stats,getRecord:id=>recordsById.get(id)||null,query,related,
      forMechanism:id=>rows.filter(r=>r.mechanisms.some(m=>m.id===id)),
      responseForAudit:index=>auditMatches.get(index)||null,externalFor:(route,key)=>externalMap.get(route+':'+key)||null};
  }

  let cached;
  function get() {
    if (!cached) {
      const fields={dose:'dose-response-data',external:'ep-source-data',figures:'wb-source-index',mechanisms:'mechanism-data',
        audit:'credibility-audit-data',responseAudit:'response-audit-data'};
      const input={};
      for(const [key,id] of Object.entries(fields)) {
        const block=document.getElementById(id);
        if(block) input[key]=JSON.parse(block.textContent);
      }
      const index=createIndex(input);
      if (Object.keys(input).length!==Object.keys(fields).length) return index;
      cached=index;
    }
    return cached;
  }
  const api=Object.freeze({get,createIndex,panelLocation,gapLabels});
  if(typeof window!=='undefined') window.WBEvidenceCrosswalk=api;
  if(typeof module!=='undefined' && module.exports) module.exports=api;
})();
