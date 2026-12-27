
(() => {
const byId = id => document.getElementById(id);
const items = JSON.parse(byId('offline-library-data').textContent);
const list = byId('ol-list'), view = byId('ol-view'), query = byId('ol-query'), group = byId('ol-group');
let mediaURL, selected, pending;
const names = {sequences:'序列与图谱',papers:'论文与说明',tables:'表格',source:'源码与路线资料'};
const make = (tag, text) => {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  return el;
};
function table(rows) {
  const wrap = make('div');
  wrap.className = 'ol-table';
  const body = make('tbody');
  for (const row of rows) {
    const tr = make('tr');
    tr.append(...row.map(value => make('td',value)));
    body.append(tr);
  }
  const t = make('table');
  t.append(body);
  wrap.append(t);
  return wrap;
}
async function show(item) {
  if (item?.key === selected && view.childElementCount) return;
  pending?.abort();
  const request = pending = new AbortController();
  selected = item?.key;
  if (mediaURL) URL.revokeObjectURL(mediaURL);
  mediaURL = undefined;
  if (!item) {view.replaceChildren(make('p','选择左侧资料以查看内容。'));return;}
  const file = window.WBEmbeddedAsset.get('attachment-data', item.key);
  if (!file) { view.replaceChildren(make('p','当前离线文件未收录这项附件。')); return; }
  view.replaceChildren(make('h4',item.name));
  if (item.suffix === '.xlsx') {
    for (const [title,rows] of item.preview) {
      const sheet = make('details');
      sheet.append(make('summary',title+' · '+rows.length+' 行'));
      sheet.addEventListener('toggle',()=>{if(sheet.open && sheet.children.length===1) sheet.append(table(rows));});
      view.append(sheet);
    }
    view.querySelector('details')?.setAttribute('open','');
  } else if (item.suffix === '.docx') {
    for (const text of item.preview.paragraphs) view.append(make('p',text));
    for (const rows of item.preview.tables) view.append(table(rows));
  } else if (item.suffix === '.pdf' || item.suffix === '.png') {
    const blob = await load();
    if (!blob) return;
    mediaURL = URL.createObjectURL(blob);
    const media = make(item.suffix === '.pdf' ? 'iframe' : 'img');
    media.title = file.name;
    media.src = mediaURL;
    view.append(media);
    if (item.suffix === '.pdf') {
      const open = make('a','在 Chrome 新标签查看此 PDF ↗');
      open.href = mediaURL;
      open.target = '_blank';
      open.rel = 'noopener';
      view.append(open);
    }
  } else {
    const blob = await load();
    if (!blob) return;
    const text = await blob.text();
    if (!request.signal.aborted) view.append(make('pre',text));
  }

  async function load() {
    try {
      const blob = await window.WBEmbeddedAsset.readBlob(file, request.signal);
      return request.signal.aborted ? null : blob;
    } catch (error) {
      if (!request.signal.aborted) {
        const retry = make('button','重新加载');
        retry.addEventListener('click', () => { selected = undefined; show(item); }, {once:true});
        view.append(make('p', error.message || '未能加载附件。'), retry);
      }
      return null;
    }
  }
}
function fileMatches(entry, request) {
  return request.matches(window.WBCatalogMatch.normalize([entry.name,entry.key,names[entry.group],entry.suffix].join(' ')));
}
function render(item) {
  const request = window.WBCatalogMatch.compile(query.value);
  const matches = items.filter(entry => (!group.value || entry.group===group.value)
    && fileMatches(entry, request));
  byId('ol-count').textContent = matches.length+' / '+items.length+' 份内嵌资料';
  list.replaceChildren(...matches.map(entry=>{
    const a = make('a',entry.name);
    a.href = '#library/file-'+entry.key;
    a.title = names[entry.group];
    if (entry.key===item?.key) a.setAttribute('aria-current','true');
    return a;
  }));
  show(matches.includes(item) ? item : undefined);
}
function sync() {
  const [section, target] = location.hash.slice(1).split('/');
  if (section!=='library') { if (selected !== undefined) show(); return; }
  if (target?.startsWith('file-')) {
    const item = items.find(entry => entry.key===target.slice(5));
    if (item && ((group.value && group.value!==item.group) || (query.value && !fileMatches(item, window.WBCatalogMatch.compile(query.value))))) {
      query.value = '';
      group.value = item.group;
    }
    render(item);
    if (item) view.scrollIntoView({block:'nearest'});
  } else {
    group.value = Object.hasOwn(names,target) ? target : '';
    query.value = '';
    render();
  }
}
query.addEventListener('input',()=>render(items.find(x=>x.key===selected)));
group.addEventListener('change',()=>render());
window.addEventListener('hashchange',sync);
sync();
})();
