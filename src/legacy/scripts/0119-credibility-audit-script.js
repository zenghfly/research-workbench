(() => {
 'use strict';
 const data=JSON.parse(document.getElementById('credibility-audit-data').textContent);
 const host=document.getElementById('credibility-audit');
 const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const link=(text,url)=>{const a=make('a',text);a.href=url;if(/^https?:/.test(url)){a.target='_blank';a.rel='noopener noreferrer';}return a;};
 const badge=(grade,label='')=>{const b=make('span',(label?label+' · ':'')+grade,'credibility-badge');b.dataset.grade=grade;return b;};
 const stats=host.querySelector('.credibility-stats');
 for(const [n,label]of [[data.summary.sourceUrls,'来源链接'],[data.summary.distinctBibliographicWorks,'已核对书目作品'],[data.summary.mechanismRecords,'机制 / 系统 / 载体条目'],[data.summary.sequenceRecords,'序列备注'],[data.summary.responseCases,'响应案例'],[data.summary.correctionWorks,'有关联勘误的论文']]){const card=make('div');card.append(make('strong',String(n)),make('span',label));stats.append(card);}
 const limits=host.querySelector('.credibility-limits');for(const text of data.limits)limits.append(make('li',text));
 const corrections=host.querySelector('.credibility-corrections'),seen=new Set();
 for(const row of data.sources){if(!row.corrections?.length||seen.has(row.doi))continue;seen.add(row.doi);const item=make('li');item.append(link(row.title,row.url),make('p','有关联勘误；勘误不等于撤稿，引用应结合更正后的正文 / 补充材料。'));
 for(const c of row.corrections){const href=c.id?'https://pubmed.ncbi.nlm.nih.gov/'+c.id+'/':'https://pubmed.ncbi.nlm.nih.gov/?term='+encodeURIComponent(c.reference);item.append(link('更正记录 ↗',href),make('small',' '+(c.reference||c.type)));}corrections.append(item);}
 const changes=host.querySelector('.credibility-changes');for(const row of data.changes){const item=make('li');item.append(make('strong',row.item),make('p',row.reason),make('p','更正后：'+row.after,'small'));changes.append(item);}
 const q=host.querySelector('[data-audit-query]'),category=host.querySelector('[data-audit-category]'),grade=host.querySelector('[data-audit-grade]'),thead=host.querySelector('thead'),body=host.querySelector('tbody'),count=host.querySelector('[data-audit-count]');
 const categoryNames={sources:'文献与资源来源',records:'机制 / 系统 / 载体备注',cases:'外加输入响应备注',sequences:'元件序列备注'};
 const sourceMap=new Map(data.sources.map(r=>[r.id,r]));
 function sourceCell(row){const box=make('div');box.append(make('strong',row.title||row.url));box.append(make('p',row.type||'','small'));box.append(link('来源 ↗',row.url));if(row.verificationUrl)box.append(document.createTextNode(' · '),link('官方书目 ↗',row.verificationUrl));if(row.pmid||row.doi)box.append(make('p',[row.pmid?'PMID '+row.pmid:'',row.doi?'DOI '+row.doi:''].filter(Boolean).join(' / '),'small'));return box;}
 function render(){const key=category.value,request=window.WBCatalogMatch.compile(q.value);const rows=data[key].filter(r=>(!grade.value||r.grade===grade.value)&&request.matches(window.WBCatalogMatch.normalize(window.WBCatalogMatch.valueText(r))));thead.replaceChildren();body.replaceChildren();const header=make('tr');for(const name of key==='sources'?['来源 / 官方书目','来源身份核对等级','发表 / 勘误状态','支持范围与核查依据']:['条目','备注可信度','支持范围 / 未完成核查','关联来源'])header.append(make('th',name));thead.append(header);
 for(const row of rows){const tr=make('tr'),cells=Array.from({length:4},()=>make('td'));
 if(key==='sources'){cells[0].append(sourceCell(row));cells[1].append(badge(row.grade),make('p',row.identityConfidence,'small'));cells[2].append(make('p',row.publicationStatus),make('p',row.corrections?.length?'有勘误，需并读':'','small'),make('p',row.retractionStatus||'不适用 / 未完成撤稿状态核查','small'));cells[3].append(make('p',row.evidenceScope),make('p',row.verification,'small'));}
 else{cells[0].append(make('strong',row.title),make('p',row.id||row.token,'small'));if(key==='records')cells[0].append(link('打开详情 →','#mechanisms/'+row.id));cells[1].append(badge(row.grade));cells[2].append(make('p',row.note));if(key==='cases')cells[2].append(make('p',row.figureStatus+' · '+row.figure,'small'));for(const id of row.sourceIds||[row.sourceId]){const s=sourceMap.get(id);if(s)cells[3].append(link(s.title||s.url,s.url),make('p',s.publicationStatus,'small'));}}
 tr.append(...cells);body.append(tr);}
 count.textContent=categoryNames[key]+'：显示 '+rows.length+' / '+data[key].length+' 条';
 }
 for(const el of [q,category,grade])el.addEventListener(el===q?'input':'change',render);render();
 host.querySelector('[data-audit-reset]').onclick=()=>{q.value=grade.value='';category.value='sources';render();};
 host.querySelector('[data-audit-download]').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'})),a=link('','');a.href=url;a.download='全内容可信度审核_2026-11-08.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);};
 // A source record can confirm provenance; it does not confer a grade on adjacent claims.
 const urls=new Map(data.sources.map(r=>[r.url,r]));
 function annotate(doc){
  for(const a of doc.querySelectorAll('a[href^="http"]:not([data-source-audited])')){
   a.setAttribute('data-source-audited','');const row=urls.get(a.href.split('#')[0]);if(!row)continue;
   a.title=(a.title?a.title+'\n':'')+'来源身份核对等级　'+row.grade+'；'+row.evidenceScope+(row.corrections?.length?' 有关联勘误，需并读。':'');
   a.dataset.sourceConfidence=row.grade;
  }
 }
 annotate(document);
 for(const target of [document.getElementById('mechanism-root'),document.getElementById('atlas-mechanism-root')])if(target)new MutationObserver(()=>annotate(target)).observe(target,{childList:true,subtree:true});
 const table=document.getElementById('audit-response-table');
 if (table) table.tHead.rows[0].append(make('th','备注可信度 / 支持范围'));
 // Use the same verified source match for the visible note and its CSV export.
 function auditFor(position) {
   return window.WBEvidenceCrosswalk?.get().responseForAudit(position)?.auditReview || null;
 }
 let notesLoaded=false;
 function fillAuditNotes() {
   if(notesLoaded || !table || location.hash.split('/')[0]!=='#response-audit' || !window.WBEvidenceCrosswalk) return;
   for(const row of table.tBodies[0].rows) {
     const info=auditFor(Number(row.dataset.auditIndex)), cell=make('td');
     if(info) cell.append(badge(info.grade),make('p',info.note));
     else cell.textContent='未匹配到本行的可信度备注';
     row.append(cell);
   }
   notesLoaded=true;
 }
 addEventListener('hashchange',fillAuditNotes);
 if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',fillAuditNotes,{once:true});
 else fillAuditNotes();
 const exportButton=document.getElementById('audit-response-export');
 if(exportButton) exportButton.onclick=()=>{
   const original=JSON.parse(document.getElementById('response-audit-data').textContent).rows;
   const rows=[['案例 / 系统 / 路线','模块键','细胞 / 模型','实验与读数','图版状态','Fig. 定位','文献链接','protocol / Methods','备注可信度 / 支持范围']];
   for(const row of table.tBodies[0].rows) {
     if(row.hidden) continue;
     const position=Number(row.dataset.auditIndex), note=auditFor(position);
     rows.push([...original[position],note ? note.grade+' · '+note.note : '未匹配到本行的可信度备注']);
   }
   const text=rows.map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\r\n');
   const url=URL.createObjectURL(new Blob(['\ufeff',text],{type:'text/csv;charset=utf-8'})),a=link('','');
   a.href=url;a.download='外加输入_含可信度核查清单.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
 };
 const archived=document.getElementById('embedded-review-files');if(archived)archived.prepend(make('p','以下 CSV / JSON 保留历史原文；当前可信度与引用更正见「可信度审核」。','credibility-note'));
 const context=document.createElement('style');context.textContent='.credibility-module-note{margin:0 0 18px;padding:12px 16px;border:1px solid #d9d1c9;border-left:3px solid #947440;background:#fffaf0;color:#514b3e;font:13px/1.7 "Microsoft YaHei","Segoe UI",sans-serif}.credibility-module-note a{color:#000}';
 function frameAudit(frame){const doc=frame.contentDocument;if(!doc?.querySelector('main')||!frame.hasAttribute('srcdoc'))return;if(!doc.getElementById('credibility-module-note')){doc.head.append(context.cloneNode(true));const note=make('aside',undefined,'credibility-module-note');note.id='credibility-module-note';note.append(make('strong','备注可信度 · 有限支持 / 待核实'),make('p',frame.dataset.module==='sequence'?'序列资源身份与成品功能分开判断。本轮未独立逐碱基重比对；全部 106 条备注的限制已单列。':'部件论文、模型真值表与整线实证分开判断。候选接口与工程推断不因来源真实而成为已验证结论。'),link('查看逐条可信度审核 ↗','#credibility-audit'));note.querySelector('a').addEventListener('click',e=>{e.preventDefault();location.hash='#credibility-audit';});doc.querySelector('main').prepend(note);new MutationObserver(()=>annotate(doc)).observe(doc.querySelector('main'),{childList:true,subtree:true});}annotate(doc);}
 for(const frame of document.querySelectorAll('iframe[data-module]')){frame.addEventListener('load',()=>frameAudit(frame));frameAudit(frame);}
})();
