
(() => {
  const pairRoute = '#signal-network/sn-pair-view';
  const fourStateRoute = '#data-validation/dv-pair-view';

  function routeLink(title, url) {
    const link = document.createElement('a');
    link.href = url;
    link.className = 'vr-route';
    link.textContent = title;
    return link;
  }

  function addViewLink(panel, title, url) {
    const header = document.querySelector(panel + ' > .result-page-head');
    const intro = header?.querySelector(':scope > p');
    if (!intro) return;
    const links = document.createElement('div');
    links.className = 'vr-entry';
    links.append(routeLink(title, url));
    intro.after(links);
  }

  addViewLink('#atlas', '打开双节点对照', pairRoute);
  addViewLink('#multifactor', '查看双输入四态读数', fourStateRoute);

  const mobile = matchMedia('(max-width:740px)');
  const detail = document.getElementById('sn-detail');
  if (detail && typeof HTMLDialogElement !== 'undefined') {
    const sheet = document.createElement('dialog');
    sheet.id = 'vr-network-sheet';
    sheet.setAttribute('aria-labelledby', 'vr-sheet-title');
    const header = document.createElement('header');
    const title = document.createElement('strong');
    title.id = 'vr-sheet-title';
    title.textContent = '节点与关系';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '收起';
    header.append(title, close);
    sheet.append(header);
    detail.after(sheet);
    close.addEventListener('click', () => sheet.close());
    sheet.addEventListener('click', e => {
      if (e.target === sheet && e.clientY < sheet.getBoundingClientRect().top) sheet.close();
    });
    const settle = () => {
      if (!sheet.open && detail.parentNode === sheet) sheet.before(detail);
    };
    sheet.addEventListener('close', settle);
    function closeSheet() {
      if (sheet.open) sheet.close();
      settle();
    }
    window.addEventListener('hashchange', closeSheet);
    mobile.addEventListener('change', () => {if (!mobile.matches) closeSheet();});
    document.addEventListener('review-pair-change', () => {
      if (!sheet.open) return;
      closeSheet();
      const panel = document.getElementById('sn-pair-view');
      panel?.focus({preventScroll:true});
      panel?.scrollIntoView({block:'start'});
    });
    window.ReviewNetworkSheet = {
      open(content) {
        if (content !== detail || !mobile.matches || !detail.closest('#signal-network')?.getClientRects().length) return false;
        if (!sheet.open) {
          sheet.append(detail);
          sheet.showModal();
        }
        sheet.scrollTop = 0;
        close.focus({preventScroll:true});
        return true;
      }
    };
  }

  // Use the same graph and node IDs as each mechanism widget. Display names
  // alone cannot distinguish same-named records in different pathway maps.
  for (const widgetId of ['atlas-node-maps', 'erk-node-maps', 'oncology-node-maps']) {
    const widget = document.getElementById(widgetId);
    const controls = widget?.querySelector('.nm-controls');
    const graph = controls?.querySelector('[data-nm-path]');
    const node = controls?.querySelector('[data-nm-node]');
    if (!graph || !node) continue;
    const group = document.createElement('div');
    group.className = 'vr-pin-controls';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', '将当前节点放入对照视图');
    const label = document.createElement('span');
    label.textContent = '对照当前节点';
    group.append(label);
    for (const slot of ['a', 'b']) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = '设为 ' + slot.toUpperCase();
      button.addEventListener('click', () => {
        if (!graph.value || !node.value) return;
        document.dispatchEvent(new CustomEvent('review-pin-node', {detail: {
          graph: graph.value, node: node.value, slot,
          label: node.selectedOptions[0]?.textContent || node.value
        }}));
        location.hash = pairRoute;
      });
      group.append(button);
    }
    controls.after(group);
  }
})();

