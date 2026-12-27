(()=>{'use strict';const $=s=>document.querySelector(s),main=$('.edition-shell>main'),nav=$('.edition-nav');if(!main||!nav)return;const create=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;};
const groups=[["研究入口",["home","research","protein-interactions","target-evidence","atlas","signal-network","data-validation","tp53-myc","multifactor"]],["机制与材料",["mechanisms","systems","coupling","erk","abcb","protein-viewer","sequence","addgene"]],["实验数据与文献",["response-audit","quantitative","figures","source-studio","new-evidence","credibility-audit","audit","library"]],["编辑工具与项目资料",["vector-editor","figure-composer","skill-center","evidence-resources","biopharm","workbook","coverage"]]];const anchors=[...nav.querySelectorAll('a[href^="#"]')],names=new Map(anchors.map(a=>[a.hash.slice(1),a.textContent.trim()]));nav.replaceChildren();const navSearch=create('input',null,'ux-nav-search');navSearch.type='search';navSearch.placeholder='筛选目录…';navSearch.setAttribute('aria-label','筛选左侧目录');nav.before(navSearch);for(const [title,ids]of groups){const group=create('div',null,'ux-group');group.append(create('p',title,'side-title'));ids.forEach(id=>{const a=anchors.find(a=>a.hash==='#'+id);if(a)group.append(a);});nav.append(group);}const empty=create('p','没有匹配的目录','ux-nav-empty');empty.hidden=true;nav.append(empty);navSearch.oninput=()=>{let count=0;nav.querySelectorAll('.ux-group').forEach(g=>{let shown=0;g.querySelectorAll('a').forEach(a=>{const hit=(a.textContent+' '+a.dataset.index).toLowerCase().includes(navSearch.value.trim().toLowerCase());a.style.setProperty('display',hit?'flex':'none','important');if(hit)shown++;});g.hidden=!shown;count+=shown;});empty.hidden=!!count;};
const menu=create('button','☰ 目录','ux-menu');menu.type='button';menu.setAttribute('aria-expanded','false');$('.edition-top-inner').prepend(menu);const shade=create('div',null,'ux-shade');document.body.append(shade);function close(){if(document.documentElement.classList.contains('compact-ui'))return;document.body.classList.remove('ux-menu-open');menu.setAttribute('aria-expanded','false');}menu.onclick=()=>{const on=document.body.classList.toggle('ux-menu-open');menu.setAttribute('aria-expanded',String(on));};shade.onclick=close;document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing&&e.keyCode!==229&&!e.defaultPrevented)close();});nav.addEventListener('click',e=>{if(e.target.closest('a'))close();});
const bar=create('div',null,'ux-toolbar'),title=create('strong','总览与科学目标'),toc=create('select');toc.setAttribute('aria-label','跳转本页内容');const density=create('button','紧凑排版'),focus=create('button','专注阅读'),fold=create('button','收起详情');for(const b of[density,focus,fold])b.type='button';density.dataset.wbDisplay='density';focus.dataset.wbDisplay='focus';fold.dataset.wbDisplay='fold';density.setAttribute('aria-pressed','false');focus.setAttribute('aria-pressed','false');bar.append(title,toc,fold,density,focus);main.prepend(bar);let active, observer, indexFrame = 0;
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const headingSelector = 'h2,h3';
function wantsIndex() {
  return toc.isConnected || document.getElementById('wb-page-outline')?.open;
}
function rebuildIndex() {
    if (!active || active.hidden || !wantsIndex()) return;
    const entries = [];
    for (const heading of active.querySelectorAll(headingSelector)) {
      if (heading.textContent.trim() && !heading.closest('details:not([open])') && heading.getClientRects().length) {
        entries.push({heading});
        if (entries.length===100) break;
      }
    }
    const frame = active.querySelector('iframe[data-module]:not([data-module-loading])');
    const inner = frame?.contentDocument?.querySelector('main');
    if (inner) {
      for (const heading of inner.querySelectorAll('h1,h2,h3')) {
        if (entries.length >= 100) break;
        if (heading.textContent.trim() && !heading.closest('details:not([open])') && heading.getClientRects().length) {
          entries.push({heading,frame});
        }
      }
    }
    toc.replaceChildren(new Option('本页内容', ''), ...entries.map(({heading},index) =>
      new Option(heading.textContent.trim().replace(/\s+/g,' ').slice(0, 90), String(index))));
    toc.onchange = () => {
      if (toc.value === '') return;
      const entry = entries[Number(toc.value)];
      if (!entry?.heading.isConnected) return;
      const {heading, frame} = entry;
      const behavior = motion.matches || document.documentElement.hasAttribute('data-wb-less-motion') ? 'instant' : 'smooth';
      heading.tabIndex = -1;
      if (frame) {
        const head = document.getElementById('compact-toolbar');
        const top = frame.getBoundingClientRect().top + heading.getBoundingClientRect().top + scrollY - (head?.offsetHeight || 56) - 14;
        window.scrollTo({top:Math.max(0,top),behavior});
      } else {
        heading.classList.add('wb-jump-target');
        heading.scrollIntoView({behavior,block:'start'});
      }
      heading.focus({preventScroll:true});
    };
}
function updateIndex() {
  if (!wantsIndex() || indexFrame) return;
  indexFrame=requestAnimationFrame(()=>{indexFrame=0;rebuildIndex();});
}
toc.addEventListener('wb-outline-request',()=>{
  cancelAnimationFrame(indexFrame);
  indexFrame=0;
  rebuildIndex();
});
function hasHeading(nodes) {
  return [...nodes].some(node => node.nodeType === 1 && (node.matches(headingSelector) || node.querySelector(headingSelector)));
}
function route() {
  const id = location.hash.slice(1).split('/')[0] || 'home';
  const next = document.getElementById(id) || document.getElementById('home');
  if (active !== next) {
    title.textContent = names.get(id) || '研究工作台';
    observer?.disconnect();
    active = next;
    observer = new MutationObserver(records => {
      if (wantsIndex() && records.some(record => hasHeading(record.addedNodes) || hasHeading(record.removedNodes))) updateIndex();
    });
    observer.observe(active, {childList:true,subtree:true});
    updateIndex();
  }
  close();
}
window.addEventListener('hashchange',route);
window.addEventListener('ppi:chapterchange', () => {
  if (active?.id === 'protein-interactions') updateIndex();
});
document.addEventListener('toggle', event => {
  if (event.target.tagName === 'DETAILS' && active?.contains(event.target)) updateIndex();
},true);
main.addEventListener('load', event => {
  if (event.target.matches?.('iframe[data-module]') && active?.contains(event.target)) updateIndex();
}, true);
window.addEventListener('resize', updateIndex, {passive:true});
fold.onclick=()=>active?.querySelectorAll('details[open]').forEach(e=>e.open=false);density.onclick=()=>{const v=document.body.classList.toggle('ux-compact');density.textContent=v?'舒适排版':'紧凑排版';density.setAttribute('aria-pressed',String(v));};focus.onclick=()=>{const v=document.body.classList.toggle('ux-focus');focus.textContent=v?'退出专注':'专注阅读';focus.setAttribute('aria-pressed',String(v));};
const hero=create('div',null,'ux-hero');hero.innerHTML='<small>01 / RESEARCH WORKSPACE</small><h1>从外源控制，走向可追溯证据。</h1><p>围绕输入、通路条件、逻辑判定与细胞结局组织研究。先找相关体系，再核对原文、读出对象和适用边界。</p>';const paths=create('div',null,'ux-paths');for(const [id,t,d]of[['research','01 选择研究主题','路线、机制与来源连续查看'],['atlas','02 浏览核心通路','查看条件与关联机制'],['multifactor','03 检查多输入逻辑','区分示意与实验验证'],['response-audit','04 回到原始证据','核对图号、模型和获取状态']]){const a=create('a');a.href='#'+id;a.append(create('b',t),create('span',d));paths.append(a);}hero.append(paths);/* Home overview is compiled statically in the complete edition. */
const back=create('button','↑','ux-backtop');back.type='button';back.title='回到页面顶部';back.setAttribute('aria-label','回到页面顶部');back.onclick=()=>window.scrollTo({top:0,behavior:motion.matches?'instant':'smooth'});document.body.append(back);
const tableScrollRegion = ':is(.ux-table-wrap,.tc-table-scroll,.ep-table-scroll)';
function wrapTable(table) {
  if (!table.isConnected || table.closest(tableScrollRegion)) return;
  const parent = table.parentElement;
  if (getComputedStyle(parent).overflowX === 'auto' && parent.scrollWidth > parent.clientWidth) return;
  const wrap = create('div', null, 'ux-table-wrap');
  wrap.tabIndex = 0;
  wrap.setAttribute('role', 'region');
  wrap.setAttribute('aria-label', '可横向滚动的数据表');
  table.before(wrap);
  wrap.append(table);
}
main.querySelectorAll('table').forEach(wrapTable);
const pendingTables = new Set();
let tableFrame = 0;
new MutationObserver(records => {
  for (const record of records) {
    if (record.target.closest?.(tableScrollRegion)) continue;
    for (const node of record.addedNodes) {
      if (node.nodeType !== 1) continue;
      if (node.matches('table')) pendingTables.add(node);
      else if (node.childElementCount) node.querySelectorAll('table').forEach(table=>pendingTables.add(table));
    }
  }
  if (!pendingTables.size || tableFrame) return;
  tableFrame = requestAnimationFrame(() => {
    tableFrame = 0;
    pendingTables.forEach(wrapTable);
    pendingTables.clear();
  });
}).observe(main,{childList:true,subtree:true});
// Style same-origin embedded modules without changing their data or handlers.
route();window.__redesignReady=true;
})();
