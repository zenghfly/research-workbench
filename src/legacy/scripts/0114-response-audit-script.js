(()=>{'use strict';
const data=JSON.parse(document.getElementById('response-audit-data').textContent),records=JSON.parse(document.getElementById('mechanism-data').textContent),ids=new Set(records.map(r=>r.id));
const make=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const q=document.getElementById('audit-response-query'),mod=document.getElementById('audit-response-module'),status=document.getElementById('audit-response-status'),body=document.querySelector('#audit-response-table tbody');
const linked=new Set();
function recordIds(text){return [...new Set(text.match(/(?:route|sys|vec|ref)-[\w-]+/g)||[])].filter(id=>ids.has(id));}
const items=data.rows.map((cells,position)=>{const tr=make('tr');tr.dataset.auditIndex=String(position);const related=recordIds(cells[0]);related.forEach(id=>linked.add(id));cells.forEach((v,i)=>{const td=make('td');if(i===0){td.append(make('p',v));for(const id of related){const a=make('a',id+' →');a.href='#mechanisms/'+id;td.append(a);}}else if(i===6){const a=make('a','原文 / 图版 ↗');a.href=v;a.target='_blank';a.rel='noopener noreferrer';td.append(a);}else if(i===7){const lines=v.split('\n');td.append(make('p',lines[0]));for(const url of lines.slice(1)){if(!/^https:\/\/\S+$|^#[\w/-]+$/.test(url))continue;const a=make('a','查看 Methods / protocol ↗');a.href=url;if(url.startsWith('https')){a.target='_blank';a.rel='noopener noreferrer';}td.append(a);}}else td.textContent=v;tr.append(td);});body.append(tr);return {tr,cells,text:window.WBCatalogMatch.normalize(cells.join(' ')),missing:/未能|未获取|未搜索|缺失/.test(cells[4])};});
document.getElementById('audit-linked-count').textContent=linked.size;
const metrics=document.querySelectorAll('#response-audit .metric b');metrics[0].textContent=data.rows.length;metrics[1].textContent=new Set(data.rows.map(r=>r[1])).size;
for(const key of [...new Set(data.rows.map(r=>r[1]))].sort()){const o=make('option',key);o.value=key;mod.append(o);}
let located = null;
const countLabel = document.getElementById('audit-response-count');
function update() {
  const request=window.WBCatalogMatch.compile(q.value);
  let count=0;
  for (const item of items) {
    const matches=request.matches(item.text) && (!mod.value || item.cells[1]===mod.value) &&
      (!status.value || (status.value==='missing' ? item.missing : !item.missing));
    item.tr.hidden = located ? item !== located : !matches;
    if (!item.tr.hidden) count++;
  }
  countLabel.textContent = '显示 '+count+' / '+items.length+' 条';
  if (located) {
    const restore = make('a','返回原筛选结果');
    restore.href='#response-audit';
    countLabel.append(document.createTextNode(' · 已定位原记录 · '), restore);
  }
  document.getElementById('audit-response-empty').hidden=count!==0;
}
function filterChanged() {
  if (located) {
    history.replaceState(history.state,'','#response-audit');
    located=null;
  }
  update();
}
q.addEventListener('input',filterChanged);
mod.addEventListener('change',filterChanged);
status.addEventListener('change',filterChanged);
document.getElementById('audit-response-clear').onclick=()=>{q.value=mod.value=status.value='';filterChanged();};
function download(text,name,type){const url=URL.createObjectURL(new Blob(['\ufeff',text],{type})),a=make('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);}
document.getElementById('audit-response-export').onclick=()=>{const rows=[['案例 / 系统 / 路线','模块键','细胞 / 模型','实验与读数','本轮图版状态','Fig. 定位','文献链接','protocol / Methods'],...items.filter(i=>!i.tr.hidden).map(i=>i.cells)];download(rows.map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\r\n'),'外加输入_文献核查清单.csv','text/csv;charset=utf-8');};
for(const file of data.files){const row=make('div');row.className='file-row';const text=make('div');text.append(make('strong',file.names.join(' / ')),make('p',file.names.length>1?'内容相同，合并存档':'原来稿档案 · 本轮核查以当前案例为准'));const b=make('button','下载来源');b.className='pill soft';b.onclick=()=>download(file.content,file.names[0],'text/plain;charset=utf-8');row.append(text,b);document.getElementById('audit-source-files').append(row);}
// Match by registered identity before linking a table row to its response record.
let linkedToCrosswalk = false;
const recordsById = new Map();
function attachEvidenceLinks() {
  if (linkedToCrosswalk) return;
  const index = window.WBEvidenceCrosswalk?.get();
  if (!index) return;
  for (const [position, item] of items.entries()) {
    const record = index.responseForAudit(position);
    if (!record) continue;
    const anchor = make('a', '核对资料关联');
    anchor.href = '#credibility-audit/evidence-crosswalk/record/' + encodeURIComponent(record.id);
    item.tr.cells[0].append(anchor);
    recordsById.set(record.id,item);
  }
  linkedToCrosswalk = true;
}
function visitTable() {
  if (location.hash.split('/')[0] !== '#response-audit') return;
  attachEvidenceLinks();
  const parts = location.hash.slice(1).split('/');
  let id = '';
  if (parts[1] === 'audit-response-table' && parts[2]) {
    try { id = decodeURIComponent(parts[2]); } catch { id = parts[2]; }
  }
  located = recordsById.get(id) || null;
  update();
  if (located) window.WBViewMotion.queue(located.tr, location.hash);
  else if (id) countLabel.append(document.createTextNode(' · 本版未能定位该记录，可按图号或题名查找。'));
}
addEventListener('hashchange', visitTable);
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', visitTable, {once: true});
} else {
  visitTable();
}
update();
})();
