(()=>{'use strict';
const files=JSON.parse(document.getElementById('embedded-review-files-data').textContent),host=document.getElementById('embedded-review-file-list');
const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
for(const file of files){
 const article=make('article',undefined,'embedded-review-file');article.dataset.fileKind=file.kind;
 article.append(make('h4',file.name),make('p',(file.size/1024).toFixed(1)+' KB · '+(file.kind==='checklist'?(file.preview.length-1)+' 条案例':'共 '+file.preview.length+' 次更新')+' · 完整内嵌','small muted'));
 const download=make('button','下载原文件','pill soft');download.type='button';download.addEventListener('click',()=>{const bytes=Uint8Array.from(atob(file.base64),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:file.mime})),a=make('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);});article.append(download);
 const detail=make('details');detail.append(make('summary',file.kind==='checklist'?'展开核查清单':'展开逐张更新记录'));
 const controls=make('div',undefined,'research-toolbar'),label=make('label','搜索 '),query=make('input');query.type='search';query.placeholder=file.kind==='checklist'?'细胞、模块、图号或 protocol…':'步骤、案例名称、图号或状态…';query.setAttribute('aria-label','搜索'+file.name);label.append(query);const count=make('span',undefined,'small muted');count.setAttribute('role','status');controls.append(label,count);detail.append(controls);
 let header,rows;
 if(file.kind==='checklist'){[header,...rows]=file.preview;}else{header=['更新步骤','案例 / 路线','Fig. 定位','图版状态','文献来源','保存时间（北京时间）'];rows=file.preview.map(r=>[String(r.step),r.title||'',r.figure||'',r.status||'',r.source||'',r.savedAt?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium'}).format(new Date(r.savedAt)):'未记录']);}
 const wrap=make('div',undefined,'table-wrap'),table=make('table'),thead=make('thead'),tr=make('tr');for(const title of header)tr.append(make('th',title));thead.append(tr);table.append(thead);const body=make('tbody'),items=[];
 for(const values of rows){const row=make('tr');for(const value of values){const cell=make('td');if(/^https:\/\/\S+$/.test(value)){const a=make('a','原文 ↗');a.href=value;a.target='_blank';a.rel='noopener noreferrer';cell.append(a);}else cell.textContent=value;row.append(cell);}body.append(row);items.push({row,text:values.join(' ').toLowerCase()});}table.append(body);wrap.append(table);detail.append(wrap);const empty=make('p','没有匹配记录。','small muted');detail.append(empty);
 function filter(){const words=query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);let shown=0;for(const item of items){item.row.hidden=!words.every(word=>item.text.includes(word));if(!item.row.hidden)shown++;}count.textContent=`显示 ${shown} / ${items.length} 条`;empty.hidden=shown>0;}
 query.addEventListener('input',filter);filter();article.append(detail);
 const raw=make('details');raw.append(make('summary',file.kind==='checklist'?'查看原始 CSV 内容':'查看完整原始 JSON'));const pre=make('pre');let loaded=false;raw.addEventListener('toggle',()=>{if(raw.open&&!loaded){pre.textContent=new TextDecoder().decode(Uint8Array.from(atob(file.base64),c=>c.charCodeAt(0)));loaded=true;}});raw.append(pre);article.append(raw);host.append(article);
}
function reveal(){if(location.hash==='#response-audit/embedded-files')window.WBViewMotion.queue(document.getElementById('embedded-review-files'));}
addEventListener('hashchange',reveal);reveal();
})();
