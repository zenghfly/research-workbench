
(() => {
  'use strict';
  const body = document.body;
  const sidebar = document.querySelector('.edition-side');
  const toolbar = document.querySelector('.ux-toolbar');
  const nav = document.querySelector('.edition-nav');
  const query = document.querySelector('.ux-nav-search');
  const menu = document.querySelector('.ux-menu');
  const search = document.getElementById('edition-search-open');
  const brand = document.querySelector('.edition-brand');
  const options = document.querySelector('.layout-options');
  const headingJump = toolbar?.querySelector('select');
  const oldHeader = document.querySelector('.edition-top');
  if (![sidebar, toolbar, nav, query, menu, search, brand, options, headingJump, oldHeader].every(Boolean)) return;

  toolbar.id = 'compact-toolbar';
  sidebar.prepend(brand);
  toolbar.prepend(menu);
  toolbar.insertBefore(search, options);
  search.setAttribute('aria-label', '搜索工作台');
  const searchLabel = [...search.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
  if (searchLabel) {
    const label = document.createElement('span');
    label.className = 'compact-search-label';
    label.textContent = '搜索';
    searchLabel.replaceWith(label);
  }
  const crumb = toolbar.querySelector('.edition-crumb');
  const currentLabel = document.getElementById('edition-current');
  const outline = document.createElement('details');
  outline.id = 'wb-page-outline';
  outline.className = 'wb-page-outline';
  const trigger = document.createElement('summary');
  trigger.className = 'wb-page-trigger';
  trigger.title = '打开本页目录';
  trigger.append(currentLabel);
  const popover = document.createElement('div');
  popover.className = 'wb-outline-panel';
  const caption = document.createElement('p');
  caption.className = 'wb-outline-caption';
  caption.textContent = '本页目录';
  const headingList = document.createElement('div');
  headingList.id = 'wb-page-outline-list';
  headingList.className = 'wb-outline-list';
  const filter = document.createElement('input');
  filter.id = 'wb-outline-filter';
  filter.type = 'search';
  filter.placeholder = '查找本页章节';
  filter.autocomplete = 'off';
  filter.setAttribute('aria-label', filter.placeholder);
  filter.setAttribute('aria-controls', headingList.id);
  caption.setAttribute('aria-live','polite');
  popover.append(caption, filter, headingList);
  outline.append(trigger, popover);
  crumb.replaceChildren(outline);
  headingJump.remove();
  const optionsList = options.querySelector('.layout-options-list');
  options.addEventListener('keydown',event=>{
    if(event.defaultPrevented || event.isComposing || event.keyCode===229 ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        event.target.matches('input[type="range"]')) return;
    if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
    if(!options.open && !event.key.startsWith('Arrow')) return;
    event.preventDefault();
    options.open=true;
    const items=[...optionsList.querySelectorAll('button:enabled,input:enabled')].filter(el=>el.getClientRects().length);
    if(!items.length) return;
    const pos=items.indexOf(event.target);
    const next=event.key==='Home'?0:event.key==='End'?items.length-1:
      event.key==='ArrowDown'?(pos+1)%items.length:(pos<=0?items.length-1:pos-1);
    items[next].focus({preventScroll:true});
    items[next].scrollIntoView({block:'nearest',behavior:'instant'});
  });
  // A Tab out of page settings should not leave a menu floating over the reader.
  document.addEventListener('focusin',event=>{
    if(options.open && !options.contains(event.target)) options.open=false;
  });

  function renderOutline() {
    if (!outline.open) return;
    const previous = document.activeElement?.dataset.headingIndex;
    const all = [...headingJump.options].filter(option => option.value !== '');
    const normalize = str => str.normalize('NFKC').toLowerCase().replace(/[\s–—_/·-]/g, '');
    const terms = filter.value.split(/\s+/).map(normalize).filter(Boolean);
    const rows = all.filter(option => terms.every(t => normalize(option.text).includes(t))).map(option => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'wb-outline-row';
      row.textContent = option.text;
      row.dataset.headingIndex = option.value;
      return row;
    });
    caption.textContent = '本页目录 · ' + (terms.length ? rows.length + ' / ' : '') + all.length;
    filter.hidden = all.length < 5 && !filter.value;
    if (rows.length) headingList.replaceChildren(...rows);
    else {
      const empty = document.createElement('p');
      empty.className = 'wb-outline-caption';
      empty.textContent = all.length ? '未找到匹配章节，试试更短的关键词。' : '本页暂无分节标题';
      headingList.replaceChildren(empty);
    }
    if (previous) {
      const next = rows.find(row => row.dataset.headingIndex === previous);
      (next || trigger).focus({preventScroll:true});
    }
  }
  new MutationObserver(renderOutline).observe(headingJump, {childList:true});
  outline.addEventListener('toggle', () => {
    if (!outline.open) return;
    options.open = false;
    filter.value = '';
    headingList.scrollTop = 0;
    headingJump.dispatchEvent(new Event('wb-outline-request'));
    renderOutline();
  });
  options.addEventListener('toggle', () => { if (options.open) outline.open = false; });
  headingList.addEventListener('click', event => {
    const row = event.target.closest('[data-heading-index]');
    if (!row) return;
    outline.open = false;
    headingJump.value = row.dataset.headingIndex;
    headingJump.dispatchEvent(new Event('change'));
  });
  document.addEventListener('click', event => {
    if (outline.open && !outline.contains(event.target)) outline.open = false;
  });
  filter.addEventListener('input', () => {
    renderOutline();
    headingList.scrollTop = 0;
  });
  outline.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (!outline.open) return;
    if (event.key === 'Enter' && event.target === filter) {
      event.preventDefault();
      headingList.querySelector('button')?.click();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const rows = [...headingList.querySelectorAll('button')];
      if (!rows.length) return;
      event.preventDefault();
      const i = rows.indexOf(event.target), down = event.key === 'ArrowDown';
      const next = !down && i === 0 && !filter.hidden ? filter :
        rows[i < 0 ? (down ? 0 : rows.length-1) : (i + (down ? 1 : -1) + rows.length) % rows.length];
      next.focus({preventScroll:true});
      next.scrollIntoView({block:'nearest',behavior:'instant'});
      return;
    }
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (filter.value) {
      event.stopPropagation();
      filter.value = '';
      filter.focus({preventScroll:true});
      renderOutline();
      return;
    }
    event.stopPropagation();
    outline.open = false;
    trigger.focus({preventScroll:true});
  });
  const back = document.querySelector('.ux-backtop');
  if (back) {
    back.textContent = '回到顶部';
    optionsList.append(back);
  }
  const music = document.getElementById('workbench-music-controls');
  if (music) {
    optionsList.append(music);
    music.addEventListener('click', event => event.stopPropagation());
  }

  const groups = [...nav.querySelectorAll('.ux-group')].map((container, index) => {
    const group = document.createElement('details');
    group.className = 'ux-group compact-group';
    group.open = index === 0;
    const summary = document.createElement('summary');
    const title = container.querySelector(':scope > .side-title');
    summary.textContent = title.textContent;
    group.append(summary, ...container.querySelectorAll(':scope > a'));
    container.replaceWith(group);
    return group;
  });
  let savedOpen = null;
  query.addEventListener('input', () => {
    if (query.value.trim()) {
      if (!savedOpen) savedOpen = groups.map(group => group.open);
      for (const group of groups) group.open = !group.hidden;
    } else if (savedOpen) {
      groups.forEach((group, index) => { group.open = savedOpen[index]; });
      savedOpen = null;
      revealSelected();
    }
  });

  for (const row of document.querySelectorAll('main > [data-panel] > .result-page-head > .result-related')) {
    if (!row.querySelector('a')) continue;
    const disclosure = document.createElement('details');
    disclosure.className = 'compact-related';
    const summary = document.createElement('summary');
    summary.textContent = '相关页面';
    row.replaceWith(disclosure);
    disclosure.append(summary, row);
  }
  const homeTopics = document.querySelector('#home .u-home');
  if (homeTopics && !homeTopics.closest('details')) {
    const topics = document.createElement('details');
    topics.className = 'compact-topics';
    const label = document.createElement('summary');
    label.textContent = '按主题浏览';
    homeTopics.replaceWith(topics);
    topics.append(label, homeTopics);
  }

  // Confine keyboard navigation to rendered rows. The search input remains
  // the only editor here, so ordinary keystrokes and composition stay native.
  nav.id ||= 'wb-side-list';
  query.setAttribute('aria-controls',nav.id);
  query.setAttribute('aria-keyshortcuts','ArrowDown ArrowUp');
  const emptyMessage = nav.querySelector('.ux-nav-empty');
  emptyMessage?.setAttribute('role','status');
  function navigateSidebar(event) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
        event.shiftKey || event.isComposing || event.keyCode===229) return;
    const inField=event.target===query;
    if (!inField && !nav.contains(event.target)) return;
    if (inField && event.key==='Escape' && query.value) {
      event.preventDefault();
      query.value='';
      query.dispatchEvent(new Event('input',{bubbles:true}));
      return;
    }
    if (!['ArrowDown','ArrowUp','Home','End','Enter'].includes(event.key)) return;
    if (inField && (event.key==='Home'||event.key==='End')) return;
    if (event.key==='Enter' && (!inField || !query.value.trim())) return;
    const linksOnly=!!query.value.trim();
    const items=[...nav.querySelectorAll(linksOnly?'a[href]':'summary,a[href]')]
      .filter(el=>!el.closest('[hidden],details:not([open]) > :not(summary)') && el.getClientRects().length);
    if (!items.length) return;
    event.preventDefault();
    if (event.key==='Enter' && items.length===1) {items[0].click();return;}
    const index=items.indexOf(event.target);
    if ((index===0 && event.key==='ArrowUp') || (index===items.length-1 && event.key==='ArrowDown')) {
      query.focus({preventScroll:true});
      return;
    }
    const target=event.key==='Home'?items[0]:event.key==='End'?items.at(-1):
      event.key==='ArrowUp'?items[index<0?items.length-1:index-1]:items[index+1];
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'nearest',behavior:'instant'});
  }
  sidebar.addEventListener('keydown',navigateSidebar);
  // The subtle fade only marks edges with more content. Avoid dimming
  // the first or last row when there is nothing beyond the scrollport.
  let edgeFrame=0;
  function refreshEdges() {
    if (edgeFrame) return;
    edgeFrame=requestAnimationFrame(()=>{
      edgeFrame=0;
      const y=nav.scrollTop, rest=nav.scrollHeight-nav.clientHeight-y;
      nav.toggleAttribute('data-wb-above', y>1);
      nav.toggleAttribute('data-wb-below', rest>1);
    });
  }
  nav.addEventListener('scroll',refreshEdges,{passive:true});
  if (window.ResizeObserver) {
    const monitor=new ResizeObserver(refreshEdges);
    monitor.observe(nav);
    groups.forEach(item=>monitor.observe(item));
  }
  refreshEdges();

  const phone = matchMedia('(max-width: 760px)');
  const content = toolbar.closest('main');
  const dismiss = document.createElement('button');
  dismiss.className = 'wb-drawer-dismiss';
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', '关闭工作台目录');
  sidebar.insertBefore(dismiss, sidebar.firstChild);

  function syncMenu() {
    const mobileOpen = phone.matches && body.classList.contains('ux-menu-open');
    const open = phone.matches ? mobileOpen :
      !body.classList.contains('compact-sidebar-hidden') && !body.classList.contains('ux-focus');
    menu.setAttribute('aria-expanded', String(open));
    menu.setAttribute('aria-label', open ? '收起工作台目录' : '打开工作台目录');
    menu.title = open ? '收起目录' : '打开目录';
    content.inert = mobileOpen;
    sidebar.inert = !open;
    if (mobileOpen) {
      sidebar.setAttribute('role', 'dialog');
      sidebar.setAttribute('aria-label', '工作台目录');
      sidebar.setAttribute('aria-modal', 'true');
    } else {
      sidebar.removeAttribute('role');
      sidebar.removeAttribute('aria-label');
      sidebar.removeAttribute('aria-modal');
    }
  }
  function closeDrawer(restoreFocus = false) {
    body.classList.remove('ux-menu-open');
    syncMenu();
    if (restoreFocus) menu.focus({preventScroll:true});
  }
  document.addEventListener('wb-search-will-open', () => {
    if (outline.open) outline.open = false;
    if (options.open) options.open = false;
    if (phone.matches && body.classList.contains('ux-menu-open')) closeDrawer(true);
  });
  menu.textContent = '目录';
  menu.onclick = () => {
    outline.open = false;
    options.open = false;
    if (phone.matches) {
      if (body.classList.contains('ux-menu-open')) closeDrawer(true);
      else {
        body.classList.add('ux-menu-open');
        syncMenu();
        revealSelected();
        dismiss.focus({preventScroll:true});
      }
    } else if (body.classList.contains('ux-focus')) {
      const focus = options.querySelector('[data-wb-display="focus"]');
      body.classList.remove('compact-sidebar-hidden');
      focus?.click();
      menu.focus({preventScroll:true});
      revealSelected();
    } else {
      body.classList.toggle('compact-sidebar-hidden');
      if (!body.classList.contains('compact-sidebar-hidden')) revealSelected();
    }
    syncMenu();
  };
  dismiss.addEventListener('click', () => closeDrawer(true));
  phone.addEventListener('change', () => {
    const restore = (phone.matches && sidebar.contains(document.activeElement)) || document.activeElement === dismiss;
    closeDrawer(restore);
    if(!phone.matches) revealSelected();
  });
  document.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.defaultPrevented || !phone.matches || !body.classList.contains('ux-menu-open')) return;
    if (event.target===query && query.value && event.key==='Escape') return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeDrawer(true);
    }
    if (event.key !== 'Tab') return;
    const stops = [...sidebar.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), summary')]
      .filter(node => node.tabIndex >= 0 && !node.closest('[inert],[hidden],details:not([open]) > :not(summary)') &&
        (node.checkVisibility ? node.checkVisibility({visibilityProperty:true}) : node.getClientRects().length && getComputedStyle(node).visibility === 'visible'));
    const index = stops.indexOf(document.activeElement);
    if (index === -1 || (event.shiftKey ? index === 0 : index === stops.length - 1)) {
      event.preventDefault();
      (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
    }
  }, true);
  options.addEventListener('click', () => syncMenu());
  document.querySelector('.ux-shade')?.addEventListener('click', () => closeDrawer(true));

  function revealSelected() {
    const selected = nav.querySelector('[aria-current="page"]');
    if (!selected) return;
    const group = selected.closest('.compact-group');
    if (group && !group.hidden) group.open = true;
    if (!nav.clientHeight || !selected.getClientRects().length) return;
    const frame = nav.getBoundingClientRect();
    const row = selected.getBoundingClientRect();
    if (row.top < frame.top + 6) nav.scrollTop -= frame.top - row.top + 6;
    else if (row.bottom > frame.bottom - 6) nav.scrollTop += row.bottom - frame.bottom + 6;
  }
  let previousPanel = null;
  function reflectRoute() {
    outline.open = false;
    closeDrawer();
    const panel = location.hash.slice(1).split('/')[0] || 'home';
    if (panel !== previousPanel) revealSelected();
    previousPanel = panel;
  }
  window.addEventListener('hashchange', reflectRoute);
  nav.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (!phone.matches) return;
    closeDrawer();
    const section = document.getElementById(link.hash.slice(1));
    const title = section?.querySelector('.result-page-head h2');
    if (!title) return;
    requestAnimationFrame(() => {
      if (section.hidden) return;
      title.tabIndex = -1;
      title.focus({preventScroll:true});
    });
  });
  oldHeader.hidden = true;
  document.documentElement.classList.add('compact-ui');
  body.classList.add('compact-workspace');
  reflectRoute();
})();
