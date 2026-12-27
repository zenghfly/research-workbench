
(() => {
  'use strict';

  function run() {
    const root = document.documentElement;
    if (!root.hasAttribute('data-study-glass') || document.getElementById('study-glass-hint')) return;

    const search = '搜索通路、元件和文献';
    const command = /Mac|iPhone|iPad/u.test(navigator.platform) ? '⌘ K' : 'Ctrl + K';
    const hints = [
      ['#compact-toolbar .edition-search, #gp-home-search', search, command],
      ['#compact-toolbar .ux-menu', '浏览工作台栏目'],
      ['#compact-toolbar .wb-page-trigger', '查看当前页面的小节'],
      ['#compact-toolbar .layout-options > summary', '调整工作台的页面显示'],
    ];
    const clickable = hints.map(([selector]) => selector).join(', ');
    const hoverable = matchMedia('(hover: hover) and (pointer: fine)');
    const tip = document.createElement('div');
    tip.id = 'study-glass-hint';
    tip.dataset.liquidGlass='frost';
    tip.setAttribute('role', 'tooltip');
    tip.hidden = true;
    const text = document.createElement('span');
    const key = document.createElement('kbd');
    tip.append(text, key);
    document.body.append(tip);

    let active = null;
    let mode = '';
    let schedule = 0;
    let frame = 0;
    let nativeTitle = null;

    function targetFrom(node) {
      const target = node instanceof Element ? node.closest(clickable) : null;
      return target && !target.matches(':disabled,[aria-disabled="true"]') ? target : null;
    }

    function contains(container, node) {
      return node instanceof Node && container.contains(node);
    }

    function hide() {
      clearTimeout(schedule);
      tip.hidden = true;
      if (!active) return;
      const before = (active.getAttribute('aria-describedby') || '').split(/\s+/u).filter(Boolean);
      const without = before.filter(id => id !== tip.id).join(' ');
      if (without) active.setAttribute('aria-describedby', without);
      else active.removeAttribute('aria-describedby');
      if (nativeTitle !== null && !active.hasAttribute('title')) active.setAttribute('title', nativeTitle);
      active = null;
      mode = '';
      nativeTitle = null;
    }

    function relocate() {
      frame = 0;
      if (!active) return;
      if (!active.isConnected || !active.getClientRects().length) {
        hide();
        return;
      }
      const viewport = window.visualViewport;
      const leftEdge = viewport?.offsetLeft ?? 0;
      const topEdge = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? document.documentElement.clientWidth;
      const height = viewport?.height ?? window.innerHeight;
      const inset = 8;
      tip.style.maxInlineSize = Math.max(0, width - 2 * inset) + 'px';
      const anchor = active.getBoundingClientRect();
      const tooltip = tip.getBoundingClientRect();
      const x = Math.max(leftEdge + inset, Math.min(leftEdge + width - tooltip.width - inset,
        anchor.left + (anchor.width - tooltip.width) / 2));
      const spaceBelow = topEdge + height - anchor.bottom - inset;
      const wantedY = spaceBelow >= tooltip.height + inset ? anchor.bottom + inset : anchor.top - tooltip.height - inset;
      const y = Math.max(topEdge + inset, Math.min(topEdge + height - tooltip.height - inset, wantedY));
      tip.style.left = x + 'px';
      tip.style.top = y + 'px';
    }

    function queuePosition() {
      if (active && !frame) frame = requestAnimationFrame(relocate);
    }

    function show(target, trigger) {
      if (!target.isConnected || root.matches('[data-ui-locked],[data-ui-loading]') ||
          target.closest('details[open]') || document.querySelector('dialog[open],#compact-toolbar details[open]') ||
          (trigger==='pointer' && (innerWidth<=760 || !target.matches(':hover')))) return;
      const item = hints.find(([selector]) => target.matches(selector));
      if (!item) return;
      hide();
      active = target;
      mode = trigger;
      nativeTitle = target.getAttribute('title');
      if (nativeTitle !== null) target.removeAttribute('title');
      const existing = nativeTitle?.trim();
      text.textContent = !item[2] && existing && existing !== target.textContent.trim() ? existing : item[1];
      key.textContent = item[2] ?? '';
      key.hidden = !item[2];
      const describedBy = target.getAttribute('aria-describedby');
      target.setAttribute('aria-describedby', [describedBy, tip.id].filter(Boolean).join(' '));
      tip.hidden = false;
      relocate();
    }

    function queueShow(target, trigger) {
      clearTimeout(schedule);
      if (target === active) return;
      hide();
      schedule = setTimeout(() => show(target, trigger), trigger === 'pointer' ? 440 : 60);
    }

    function queueHide() {
      clearTimeout(schedule);
      schedule = setTimeout(hide, 125);
    }

    document.addEventListener('pointerover', event => {
      if (!hoverable.matches || event.pointerType !== 'mouse') return;
      const target = targetFrom(event.target);
      if (target && !contains(target, event.relatedTarget)) queueShow(target, 'pointer');
    });
    document.addEventListener('pointerout', event => {
      const target = targetFrom(event.target);
      if (target && !contains(target, event.relatedTarget) && mode !== 'focus') queueHide();
    });
    document.addEventListener('focusin', event => {
      const target = targetFrom(event.target);
      if (target?.matches(':focus-visible')) queueShow(target, 'focus');
      else hide();
    });
    document.addEventListener('focusout', event => {
      if (targetFrom(event.target)) hide();
    });
    document.addEventListener('pointerdown', hide);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') hide();
    });
    tip.addEventListener('pointerenter', () => clearTimeout(schedule));
    tip.addEventListener('pointerleave', event => {
      if (mode === 'pointer' && active && !contains(active, event.relatedTarget)) queueHide();
    });
    function onViewChange() {
      if (mode==='pointer' || innerWidth<=760) hide();
      else queuePosition();
    }
    window.addEventListener('resize', onViewChange, {passive: true});
    window.addEventListener('scroll', onViewChange, {capture:true,passive:true});
    window.addEventListener('blur',hide);
    window.addEventListener('hashchange',hide);
    document.addEventListener('wb-search-will-open',hide);
    window.visualViewport?.addEventListener('resize', queuePosition, {passive: true});
    window.visualViewport?.addEventListener('scroll', queuePosition, {passive: true});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, {once: true});
  else run();
})();

