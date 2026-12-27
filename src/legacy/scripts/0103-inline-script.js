
'use strict';
const read = id => JSON.parse(document.getElementById(id).textContent);
let moduleData;
const moduleNames = read('module-names');
const mapLinks = read('map-links');
const navigation = [...document.querySelectorAll('nav a')];
const panels = [...document.querySelectorAll('[data-panel]')];
const frames = [...document.querySelectorAll('iframe[data-module]')];
const fitted = new WeakMap();
const readingPositions = new Map();
let current;
let currentPanel;
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
let sequenceSelection;
function fit(frame) {
  const content = frame.contentDocument?.querySelector('main');
  if (!content || frame.closest('[hidden]')) return;
  const height = Math.ceil(content.getBoundingClientRect().bottom + 3);
  if (height > 20 && frame.style.height !== height+'px') frame.style.height = height+'px';
}
function setSequenceRoute(frame) {
  if (!sequenceSelection || frame.dataset.module !== 'sequence') return;
  const selectSequence = frame.contentWindow?.selectSequence;
  if (!selectSequence) return;
  const {routeId, recordId, scope} = sequenceSelection;
  sequenceSelection = undefined;
  const row = selectSequence(routeId, recordId, scope);
  if (!row) return;
  requestAnimationFrame(() => {
    if (frame.closest('[hidden]') || !row.isConnected) return;
    fit(frame);
    row.focus({preventScroll:true});
    row.scrollIntoView({block:'center'});
  });
}
function navigate(target) {
  if (location.hash === '#'+target) showPanel();
  else location.hash = target;
}
function showPanel(event) {
  if (event?.newURL && new URL(event.newURL).hash!==location.hash) return;
  const requested = location.hash.slice(1);
  const [section, detailId, sequenceScope, sequenceId] = requested.split('/');
  const panel = panels.find(item => item.id === section) || panels[0];
  const activeView = ['mechanisms','workbook','sequence','audit'].includes(panel.id) ? requested : panel.id;
  const pageChanged=currentPanel!==panel;
  if (pageChanged) {
    if (currentPanel) {
      readingPositions.set(currentPanel.id,window.scrollY);
      window.WBViewMotion.leave(currentPanel);
      currentPanel.hidden=true;
      panel.hidden=false;
    } else {
      for (const item of panels) item.hidden=item!==panel;
    }
    for (const link of navigation) {
      if (link.hash==='#'+panel.id) {
        if (link.getAttribute('aria-current')!=='page') link.setAttribute('aria-current','page');
      } else if (link.hasAttribute('aria-current')) link.removeAttribute('aria-current');
    }
  }
  const frame = panel.querySelector('iframe[data-module]');
  if (panel.id === 'mechanisms') window.renderMechanisms(detailId);
  if (panel.id === 'sequence' && detailId) {
    sequenceSelection = {routeId:detailId, recordId:sequenceId, scope:sequenceScope};
  }
  if (frame) {
    if (!frame.hasAttribute('srcdoc')) {
      frame.setAttribute('data-module-loading','');
      frame.srcdoc = window.workbenchPrepareModule((moduleData ??= read('module-data'))[frame.dataset.module]);
    }
    else {
      setSequenceRoute(frame);
      requestAnimationFrame(() => fit(frame));
    }
  }
  if (current !== activeView) {
    const anchor=detailId && document.getElementById(detailId);
    if (anchor && panel.contains(anchor)) {
      for (let parent=anchor.parentElement;parent && parent!==panel;parent=parent.parentElement) {
        if (parent.tagName==='DETAILS' && !parent.open) parent.open=true;
      }
      window.WBViewMotion.locate(anchor);
    } else if (detailId) {
      // Semantic routes may create their destination in another module in this same navigation.
      const hash=location.hash;
      const initialY=scrollY;
      requestAnimationFrame(()=>{
        if (location.hash===hash && scrollY===initialY && !window.WBViewMotion.hasLanding(hash) && scrollY) {
          window.scrollTo({top:0,behavior:'instant'});
        }
      });
    } else {
      const y=readingPositions.get(panel.id) || 0;
      if (Math.abs(scrollY-y)>=1) window.scrollTo({top:y,behavior:'instant'});
    }
  }
  if (panel.id === 'workbook' && detailId) {
    const row = docWorkbookRow(detailId);
    if (row) {
      row.open = true;
      window.WBViewMotion.locate(row);
    }
  }
  if (panel.id === 'audit' && detailId?.startsWith('audit-')) {
    panel.querySelectorAll('.audit-item').forEach(row => {
      if (row.id === detailId) row.scrollIntoView({block:'center'});
    });
  }
  if (currentPanel && pageChanged) {
    window.workbenchMotion.enter(panel);
  }
  current = activeView;
  currentPanel = panel;
}
function docWorkbookRow(id) {
  return /^workbook-\d{2}$/.test(id) ? document.getElementById(id) : null;
}
function addMapRow(target, ids) {
  const doc = target.ownerDocument;
  const row = doc.createElement('div');
  row.className = 'map-jumps';
  for (const id of new Set(ids)) {
    const map = mapLinks.byId[id];
    if (!map) continue;
    const link = doc.createElement('a');
    link.href = map.url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.title = map.name;
    link.textContent = map.label+' #'+id+' ↗';
    row.append(link);
  }
  if (row.childElementCount) target.append(row);
}
function connectMaps(frame, doc) {
  if (frame.dataset.module === 'systems') {
    for (const [record, ids] of Object.entries(mapLinks.systems)) {
      const card = doc.getElementById(record);
      if (card) addMapRow(card, ids);
    }
  }
  if (frame.dataset.module === 'erk') {
    const header = doc.querySelector('main header');
    if (header) addMapRow(header, mapLinks.erk);
  }
  if (frame.dataset.module === 'sequence') {
    const parts = doc.getElementById('parts');
    const update = () => {
      for (const part of parts.querySelectorAll('article:not(:has(.map-jumps))')) {
        const sources = [...part.querySelectorAll('a[href]')];
        const ids = sources.map(link => link.href.match(/^https:\/\/www\.addgene\.org\/(\d+)\//)?.[1]).filter(Boolean);
        addMapRow(part, ids);
      }
    };
    new MutationObserver(update).observe(parts, {childList:true});
    update();
  }
}
function connectMechanismLinks(frame, doc) {
  const makeLink = (target, id, label) => {
    const link = doc.createElement('a');
    link.className = 'mechanism-jump';
    link.href = '#mechanisms/'+id;
    link.textContent = label+' ↗';
    target.append(link);
    return link;
  };
  const module = frame.dataset.module;
  if (module === 'systems') {
    for (const card of doc.querySelectorAll('#records article[id]')) {
      makeLink(card, 'sys-'+card.id, '打开机制子页');
    }
  }
  if (module === 'atlas' || module === 'sequence') {
    const atlas = module === 'atlas';
    const select = doc.getElementById(atlas ? 'route-select' : 'route');
    const target = atlas ? doc.getElementById('sequence-index').parentElement : doc.getElementById('result');
    const link = makeLink(target, 'route-'+select.value, '打开细胞内机制与载体结构');
    if (!atlas) target.after(link);
    const update = () => { link.href = '#mechanisms/route-'+select.value; };
    select.addEventListener('change',update);
    new MutationObserver(update).observe(select,{childList:true});
  }
  if (module === 'erk') {
    makeLink(doc.querySelector('main > header'),'route-erk_fire','查看同格式的 ERK 机制子页');
  }
}
for (const frame of frames) {
  frame.addEventListener('load', () => {
    if (!frame.hasAttribute('srcdoc')) return;
    const doc = frame.contentDocument;
    const content = doc?.querySelector('main');
    if (!content) return;
    const style = doc.createElement('style');
    style.textContent = 'html{color-scheme:light} main{max-width:none!important;padding:clamp(12px,2vw,24px)!important} h1{letter-spacing:-.032em!important} .map-jumps{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.6rem} .map-jumps a{display:inline-block;padding:.3rem .64rem;background:#eaf2ff;color:#005bb7;border-radius:999px;font-size:.82rem;font-weight:650;text-decoration:none} .map-jumps a:hover{text-decoration:underline}';
    doc.head.append(style);
    const mechanismStyle = doc.createElement('style');
    mechanismStyle.textContent = '.mechanism-jump{display:inline-block;margin:.48rem .5rem .15rem 0;padding:.3rem .68rem;border:1px solid #cdd9e8;border-radius:999px;color:#005bb7;background:#fff;font-size:.82rem;font-weight:650;text-decoration:none}.mechanism-jump:hover{text-decoration:underline} #sequence-index+.mechanism-jump{margin-left:.55rem}';
    doc.head.append(mechanismStyle);
    connectMaps(frame, doc);
    connectMechanismLinks(frame, doc);
    doc.addEventListener('click', event => {
      const link = event.target.closest?.('a[href]');
      if (!link) return;
      const address = link.getAttribute('href');
      if (address.startsWith('#mechanisms/') || address === '#workbook') {
        event.preventDefault();
        navigate(address.slice(1));
        return;
      }
      const next = moduleNames[address.split('#')[0].split('/').pop()];
      if (next) {
        event.preventDefault();
        if (next === 'sequence' && frame.dataset.module === 'atlas') {
          navigate('sequence/'+doc.getElementById('route-select').value);
          return;
        }
        navigate(next);
      } else if (/^https?:/i.test(address)) {
        link.target = '_blank';
        link.rel = 'noopener';
      }
    },true);
    fitted.get(frame)?.disconnect();
    const observer = new ResizeObserver(() => fit(frame));
    observer.observe(content);
    fitted.set(frame,observer);
    setSequenceRoute(frame);
    fit(frame);
  });
}
addEventListener('hashchange',showPanel);
showPanel();

const truth = read('truth-data');
const inputs = ['digoxin','efflux_high','gal4_dbd','vp16'];
const fields = inputs.map(id => document.getElementById(id));
const body = document.getElementById('truth-body');
const truthRows = truth.map(row => {
  const tr = document.createElement('tr');
  for (const key of [...inputs,'signal_gate','output_enabled']) {
    const td = document.createElement('td');
    td.textContent = row[key];
    tr.append(td);
  }
  return tr;
});
body.replaceChildren(...truthRows);
function updateGate() {
  const index = truth.findIndex(row => fields.every(field => row[field.id] === String(+field.checked)));
  const row = truth[index];
  document.getElementById('gate-result').dataset.on = String(row.output_enabled === '1');
  document.getElementById('gate-output').textContent = '候选转录许可 · '+(row.output_enabled === '1'?'开启':'关闭');
  document.getElementById('ligand-result').textContent = '配体支路 · '+(row.signal_gate === '1'?'通过':'关闭');
  truthRows.forEach((tr,i) => tr.setAttribute('aria-current',String(i === index)));
}
fields.forEach(field => field.addEventListener('change',updateGate));
updateGate();
const geneQuery = document.getElementById('gene-query');
const geneGroup = document.getElementById('gene-group');
const geneCards = [...document.querySelectorAll('.gene-card')];
function filterGenes() {
  const request = window.WBCatalogMatch.compile(geneQuery.value);
  let count = 0;
  for (const card of geneCards) {
    const matches = (!geneGroup.value || card.dataset.geneGroup === geneGroup.value)
      && request.matches(window.WBCatalogMatch.normalize(card.textContent));
    card.hidden = !matches;
    if (matches) count++;
  }
  document.getElementById('gene-result').textContent = '显示 '+count+' / '+geneCards.length+' 个载体';
}
geneQuery.addEventListener('input',filterGenes);
geneGroup.addEventListener('input',filterGenes);
filterGenes();
