
(() => {
function mount(){
/* react-magic-ui Lens, MIT, Copyright (c) 2025 tweeedlex.
 * Pinned upstream: https://github.com/tweeedlex/react-magic-ui/blob/2756ae5816e9bfa8965d121eb35babeb0e579b6f/src/core/lens.ts
 * Native workbench adaptation. Original notices are in react-magic-ui-LICENSE.txt. */
(() => {
"use strict";

/**
 * Rim lens: an SVG displacement filter plugged into `backdrop-filter`.
 *
 * Only the rim of a surface bends; the middle stays flat. The map is drawn
 * for a rounded rect, cut into 4 corners + 4 one-pixel edge strips, so a
 * resize only moves the pieces instead of redrawing the map.
 *
 * Chromium only — Firefox parses `url()` in backdrop-filter but draws
 * nothing, Safari ignores it. Everywhere else the CSS-only glass stays.
 */

const SVG_NS = "http://www.w3.org/2000/svg";

let supportCache                     ;

/** True when the browser actually draws `url()` inside `backdrop-filter`. */
function lensSupported()          {
  if (supportCache !== undefined) return supportCache;
  if (typeof window === "undefined" || typeof CSS === "undefined") return false;
  const nav = navigator                                                                    ;
  const brands = nav.userAgentData?.brands;
  const chromium = brands
    ? brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/.test(b.brand))
    : /Chrome\//.test(navigator.userAgent) && !/Firefox\//.test(navigator.userAgent);
  supportCache = chromium && CSS.supports("backdrop-filter", "url(#a)");
  return supportCache;
}







const tileCache = new Map                        ();

function buildTiles(r        , rim        )        {
  const K = Math.ceil(Math.max(r, rim));
  const S = 2 * K + 1;
  const half = S / 2;
  const maxOff = 1.1 * rim; // a point at the very edge looks 1.1 × rim inward
  const scale = 2 * maxOff;

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext("2d") ;
  const img = ctx.createImageData(S, S);
  const px = img.data;

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const cx = x + 0.5 - half;
      const cy = y + 0.5 - half;
      const ax = Math.abs(cx);
      const ay = Math.abs(cy);

      // distance to the rounded-rect boundary, positive inside
      const qx = ax - (half - r);
      const qy = ay - (half - r);
      const sdf =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
      const d = Math.max(0, -sdf);

      // outward normal from a corner of radius K, so the bend turns smoothly
      const kx = ax - (half - K);
      const ky = ay - (half - K);
      let nx        ;
      let ny        ;
      if (kx > 0 && ky > 0) {
        const l = Math.hypot(kx, ky) || 1;
        nx = kx / l;
        ny = ky / l;
      } else if (kx > ky) {
        nx = 1;
        ny = 0;
      } else {
        nx = 0;
        ny = 1;
      }
      nx *= Math.sign(cx) || 1;
      ny *= Math.sign(cy) || 1;

      // thick slab: hard at the edge, easing to nothing at the rim's inner edge
      const off = d < rim ? maxOff * Math.pow(1 - d / rim, 2.6) : 0;
      const i = (y * S + x) * 4;
      px[i] = clampByte(((-nx * off) / scale + 0.5) * 255);
      px[i + 1] = clampByte(((-ny * off) / scale + 0.5) * 255);
      px[i + 2] = 128;
      px[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const crop = (sx        , sy        , sw        , sh        ) => {
    const c = document.createElement("canvas");
    c.width = sw;
    c.height = sh;
    c.getContext("2d") .drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return c.toDataURL("image/png");
  };

  return {
    K,
    scale,
    urls: {
      tl: crop(0, 0, K, K),
      tr: crop(K + 1, 0, K, K),
      bl: crop(0, K + 1, K, K),
      br: crop(K + 1, K + 1, K, K),
      t: crop(K, 0, 1, K),
      b: crop(K, K + 1, 1, K),
      l: crop(0, K, K, 1),
      r: crop(K + 1, K, K, 1),
    },
  };
}

const clampByte = (v        ) => Math.max(0, Math.min(255, Math.round(v)));

/** Maps are built once per radius + rim and decoded before use. */
function getTiles(r        , rim        )                 {
  const key = `${r}|${rim}`;
  let p = tileCache.get(key);
  if (!p) {
    const tiles = buildTiles(r, rim);
    p = Promise.all(
      Object.values(tiles.urls).map((u) => {
        const im = new Image();
        im.src = u;
        return im.decode();
      }),
    ).then(() => tiles);
    tileCache.set(key, p);
  }
  return p;
}

let uid = 0;






class Lens {
          el             ;
          split        ;
          id = `wb-rmu-lens-${++uid}`;
          key                = null;
          svg               ;
          ro                ;
          destroyed = false;
          revision = 0;
          K = 0;
          filter                   ;
          flood             ;
          pieces                                                   = {};

  constructor(el             , { split = 0.15 }              = {}) {
    this.el = el;
    this.split = split;
    // every filter gets its own <svg>
    this.svg = document.createElementNS(SVG_NS, "svg");
    this.svg.setAttribute("width", "0");
    this.svg.setAttribute("height", "0");
    this.svg.setAttribute("aria-hidden", "true");
    this.svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
    document.body.append(this.svg);
    this.ro = new ResizeObserver(() => void this.update());
    this.ro.observe(el);
  }

  destroy() {
    this.destroyed = true;
    this.ro.disconnect();
    this.svg.remove();
    this.el.style.removeProperty("--rmu-lens");
    delete this.el.dataset.wbGlassLensState;
  }

          off() {
    this.el.style.removeProperty("--rmu-lens");
    this.el.dataset.wbGlassLensState = "off";
  }

  async update() {
    const revision = ++this.revision;
    const el = this.el;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const cs = getComputedStyle(el);
    // under 32px, or on its own compositing layer: Chrome may draw the map itself
    if (Math.min(w, h) < 32 || cs.willChange !== "auto") return this.off();

    const r = Math.round(Math.min(parseFloat(cs.borderTopLeftRadius) || 0, w / 2, h / 2) * 2) / 2;
    // thick rim on small controls, a thin one on big panels (like iOS)
    const rim = Math.round(Math.max(4, Math.min(20, Math.min(w, h) / 3.5)) * 2) / 2;
    const key = `${r}|${rim}`;

    if (key !== this.key) {
      try {
        const tiles = await getTiles(r, rim);
        if (this.destroyed || revision !== this.revision) return;
        this.build(tiles);
        this.key = key;
      } catch {
        if (!this.destroyed && revision === this.revision) this.off();
        return;
      }
    }
    this.place(w, h);
    el.style.setProperty("--rmu-lens", `url(#${this.id})`);
    el.dataset.wbGlassLensState = "on";
  }

          build({ urls, scale, K }       ) {
    this.K = K;
    const f = document.createElementNS(SVG_NS, "filter");
    f.setAttribute("id", this.id);
    f.setAttribute("filterUnits", "userSpaceOnUse");
    f.setAttribute("primitiveUnits", "userSpaceOnUse");
    f.setAttribute("color-interpolation-filters", "sRGB");

    const node = (tag        , attrs                        ) => {
      const n = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      f.append(n);
      return n;
    };

    this.flood = node("feFlood", { "flood-color": "rgb(128,128,128)", result: "mid" });
    this.pieces = {};
    for (const name of Object.keys(urls)                           ) {
      this.pieces[name] = node("feImage", {
        href: urls[name],
        preserveAspectRatio: "none",
        result: `m-${name}`,
      });
    }
    const merge = node("feMerge", { result: "map" });
    for (const res of ["mid", "m-t", "m-b", "m-l", "m-r", "m-tl", "m-tr", "m-bl", "m-br"]) {
      const mn = document.createElementNS(SVG_NS, "feMergeNode");
      mn.setAttribute("in", res);
      merge.append(mn);
    }

    const s = this.split;
    const channels                             = [
      ["R", 1 + s, "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"],
      ["G", 1, "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"],
      ["B", 1 - s, "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"],
    ];
    for (const [c, k, m] of channels) {
      node("feDisplacementMap", {
        in: "SourceGraphic",
        in2: "map",
        scale: (scale * k).toFixed(2),
        xChannelSelector: "R",
        yChannelSelector: "G",
        result: `d${c}`,
      });
      node("feColorMatrix", { in: `d${c}`, type: "matrix", values: m, result: `c${c}` });
    }
    node("feBlend", { in: "cR", in2: "cG", mode: "screen", result: "cRG" });
    node("feBlend", { in: "cRG", in2: "cB", mode: "screen" });

    this.svg.replaceChildren(f);
    this.filter = f;
  }

          place(w        , h        ) {
    const K = this.K;
    const set = (n                        , x        , y        , ww        , hh        ) => {
      if (!n) return;
      n.setAttribute("x", String(x));
      n.setAttribute("y", String(y));
      n.setAttribute("width", String(Math.max(0, ww)));
      n.setAttribute("height", String(Math.max(0, hh)));
    };
    const p = this.pieces;
    set(this.filter, 0, 0, w, h);
    set(this.flood, 0, 0, w, h);
    set(p.tl, 0, 0, K, K);
    set(p.tr, w - K, 0, K, K);
    set(p.bl, 0, h - K, K, K);
    set(p.br, w - K, h - K, K, K);
    set(p.t, K, 0, w - 2 * K, K);
    set(p.b, K, h - K, w - 2 * K, K);
    set(p.l, 0, K, K, h - 2 * K);
    set(p.r, w - K, K, K, h - 2 * K);
  }
}

const surfaceSelector = '.rmu-glass[data-wb-glass]';
const reducedTransparency = matchMedia('(prefers-reduced-transparency: reduce)');
const forcedColors = matchMedia('(forced-colors: active)');
const supportsLens = typeof ResizeObserver === 'function' && lensSupported();
const surfaces = new Map();

function reconcileSurface(surface) {
  const current = surfaces.get(surface);
  if (!surfaces.has(surface)) return;
  const lensPreference = surface.getAttribute('data-wb-glass-lens');
  const isFrosted = surface.getAttribute('data-glass-material') === 'frosted' ||
    surface.classList.contains('rmu-glass--frosted') ||
    surface.classList.contains('rmu-glass--dense');
  const hasOuterGlass = surface.parentElement?.closest(surfaceSelector);
  const canRender = supportsLens && !hasOuterGlass &&
    !reducedTransparency.matches && !forcedColors.matches &&
    (lensPreference === 'true' || (lensPreference !== 'false' && !isFrosted)) &&
    surface.offsetWidth >= 32 && surface.offsetHeight >= 32;

  if (!canRender) {
    current?.destroy();
    surfaces.set(surface, null);
    return;
  }
  if (!current) {
    const lens = new Lens(surface, {split:0.055});
    surfaces.set(surface, lens);
    void lens.update();
  }
}

const visibilityObserver = supportsLens
  ? new ResizeObserver(entries => {
      for (const entry of entries) reconcileSurface(entry.target);
    })
  : null;

function refresh() {
  const active = new Set(document.querySelectorAll(surfaceSelector));
  for (const [surface, lens] of surfaces) {
    if (!active.has(surface)) {
      visibilityObserver?.unobserve(surface);
      lens?.destroy();
      surfaces.delete(surface);
    }
  }
  for (const surface of active) {
    if (!surfaces.has(surface)) {
      surfaces.set(surface, null);
      visibilityObserver?.observe(surface);
    }
    reconcileSurface(surface);
  }
}

window.WorkbenchLiquidGlass = Object.freeze({ refresh });
reducedTransparency.addEventListener('change', refresh);
forcedColors.addEventListener('change', refresh);
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', refresh, { once: true });
} else {
  refresh();
}
})();

(() => {
  const root=document.documentElement;
  const preferences=[
    ['transparency','减少透明效果','data-wb-less-transparency','(prefers-reduced-transparency: reduce)'],
    ['motion','减少动态效果','data-wb-less-motion','(prefers-reduced-motion: reduce)']
  ];
  const bar=document.getElementById('compact-toolbar');
  function updateLens() {
    if (!bar) return;
    const disable=root.hasAttribute('data-wb-less-transparency') || matchMedia('(prefers-contrast: more)').matches;
    // Only top-level navigation and the native command palette refract.
    // The frosted read surfaces use the same material without a displacement map.
    for(const surface of [bar, document.getElementById('edition-search-dialog')]){
      if(!surface) continue;
      surface.classList.add('rmu-glass');
      surface.setAttribute('data-wb-glass','');
      surface.dataset.wbGlassLens=String(!disable);
    }
    window.WorkbenchLiquidGlass?.refresh();
  }
  const list=bar?.querySelector('.layout-options-list');
  if(list) {
    const group=document.createElement('div');
    group.className='wb-glass-prefs';
    group.setAttribute('role','group');
    group.setAttribute('aria-label','显示效果');
    for(const [key,title,attribute,query] of preferences) {
      const label=document.createElement('label');
      const checkbox=document.createElement('input');
      checkbox.type='checkbox';
      checkbox.id='wb-glass-'+key;
      const media=matchMedia(query);
      const sync=()=>{
        checkbox.checked=media.matches || root.hasAttribute(attribute);
        checkbox.disabled=media.matches;
        if(media.matches) label.title='已跟随系统设置开启';
        else label.removeAttribute('title');
      };
      sync();
      checkbox.addEventListener('change',()=>{
        root.toggleAttribute(attribute,checkbox.checked);
        try{ localStorage.setItem('wb-glass-'+key,checkbox.checked?'1':'0'); }catch{}
        if(key==='transparency') updateLens();
      });
      media.addEventListener('change',sync);
      label.append(checkbox,document.createTextNode(title));group.append(label);
    }
    list.append(group);
  }
  updateLens();
  matchMedia('(prefers-contrast: more)').addEventListener('change',updateLens);
  const nav=document.querySelector('#workbench-sidebar .edition-nav');
  if(!nav) return;
  const plate=document.createElement('span');
  plate.setAttribute('aria-hidden','true');plate.className='wb-selection-plate';plate.hidden=true;
  nav.prepend(plate);
  let previous=null,frame=0,animation=null;
  function align() {
    frame=0;
    const link=nav.querySelector('a[aria-current="page"]');
    if(!link || !link.getClientRects().length) {
      plate.hidden=true;delete nav.dataset.liquidSelection;previous=null;return;
    }
    const box=nav.getBoundingClientRect(), active=link.getBoundingClientRect();
    const next={x:active.left-box.left+nav.scrollLeft-nav.clientLeft,y:active.top-box.top+nav.scrollTop-nav.clientTop};
    const place=p=>'translate('+p.x+'px,'+p.y+'px)';
    const move=previous && previous.link!==link && Math.abs(next.y-previous.y)<Math.min(520,innerHeight*.7) &&
      !root.hasAttribute('data-wb-less-motion') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    plate.hidden=false;nav.dataset.liquidSelection='';
    plate.style.width=active.width+'px';plate.style.height=active.height+'px';plate.style.transform=place(next);
    if(move) {
      animation?.cancel();
      animation=plate.animate([{transform:place(previous)},{transform:place(next)}],{duration:180,easing:'cubic-bezier(.2,.76,.28,1)'});
    }
    previous={...next,link};
  }
  const schedule=()=>{if(!frame) frame=requestAnimationFrame(align);};
  new MutationObserver(records=>{
    if(records.some(record=>record.target!==plate)) schedule();
  }).observe(nav,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-current','open','hidden','class']});
  if(window.ResizeObserver) new ResizeObserver(schedule).observe(nav);
  document.fonts?.ready.then(schedule);
  schedule();
})();
(() => {
  'use strict';

  const dialog = document.getElementById('edition-search-dialog');
  const trigger = document.getElementById('edition-search-open');
  if (!dialog || !trigger || dialog.dataset.wbReadingSearch) return;
  dialog.dataset.wbReadingSearch = 'ready';

  const openControls = '#edition-search-open, #gp-home-search, [data-context-local], #sc-local, #sc-topic-context button';
  document.querySelectorAll(openControls).forEach(control => {
    control.setAttribute('aria-haspopup', 'dialog');
    control.setAttribute('aria-controls', dialog.id);
  });
  const stateKey = 'wbLiquidSearchReading';
  const refs = new Map();
  const session = Math.random().toString(36).slice(2);
  let serial = 0;
  let opener;
  let following = false;
  let contextDeparture = null;
  let explicitReturn = null;
  let frame = 0;

  function saveState(fields) {
    const previous = history.state;
    if (previous !== null && (typeof previous !== 'object' || Array.isArray(previous))) return;
    try {
      history.replaceState({...previous, [stateKey]: {...previous?.[stateKey], ...fields}}, '');
    } catch {
      // Browsers that restrict file history keep their native return behavior.
    }
  }

  function snapshot(control) {
    const ref = session + '-' + ++serial;
    if (control instanceof HTMLElement) {
      refs.set(ref, control);
      if (refs.size > 40) refs.delete(refs.keys().next().value);
    }
    return {hash: location.hash, x: window.scrollX, y: window.scrollY, ref};
  }

  function cancelRestore() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function restore(point, destination) {
    cancelRestore();
    if (!point || !Number.isFinite(point.y) || !Number.isFinite(point.x)) return;
    // The host resolves node routes and evidence rows on its second layout frame.
    let remaining = 3;
    const settle = () => {
      if (location.hash !== destination || dialog.open) return;
      if (--remaining) {
        frame = requestAnimationFrame(settle);
        return;
      }
      const origin = refs.get(point.ref);
      if (origin?.isConnected && origin.getClientRects().length) origin.focus({preventScroll:true});
      window.scrollTo({left:point.x, top:point.y, behavior:'instant'});
      frame = 0;
    };
    frame = requestAnimationFrame(settle);
  }

  function captureOpener(control) {
    if (dialog.open) return;
    opener = control instanceof HTMLElement && control !== document.body ? control : trigger;
    const drawer = opener.closest('#workbench-sidebar[aria-modal="true"]');
    const menu = opener.closest('#compact-toolbar details[open]');
    if (drawer) opener=document.querySelector('#compact-toolbar .ux-menu') || trigger;
    else if (menu) opener=menu.querySelector(':scope > summary') || trigger;
    following = false;
  }

  document.addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== 'k' || document.querySelector('dialog[open]')) return;
    captureOpener(document.activeElement);
  }, true);

  document.addEventListener('click', event => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const control = event.target instanceof Element && event.target.closest('a,button');
    if (!control) return;
    if (control.matches(openControls)) {
      // The online panel forwards a click to the global toolbar trigger.
      if (control !== trigger || event.isTrusted || !opener) captureOpener(control);
      return;
    }
    if (control.matches('[data-context-return]')) {
      const context = history.state?.[stateKey]?.context;
      if (context?.destination === location.hash && context.point.hash.split('/')[0] === control.hash.split('/')[0]) {
        explicitReturn = {point:context.point, destination:control.hash};
      }
      return;
    }
    const inSearch = dialog.contains(control) && control.matches('#edition-results a, #sc-from-global');
    const related = control.matches('.wb-context-box a[href^="#"]');
    if (!inSearch && !related) return;
    if (inSearch) following = true;
    if (control.tagName === 'A' && (control.hash === location.hash || control.target === '_blank')) return;
    const point = snapshot(inSearch ? opener : control);
    saveState({reading:point});
    contextDeparture = {point, destination:control.hash || control.dataset.contextHref || ''};
  }, true);

  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    if (!following && opener?.isConnected && !opener.closest('[inert]') && opener.getClientRects().length) {
      opener.focus({preventScroll:true});
    }
    opener = null;
    following = false;
  });

  window.addEventListener('popstate', event => {
    const point = event.state?.[stateKey]?.reading;
    if (point?.hash === location.hash) restore(point, location.hash);
  });
  window.addEventListener('hashchange', event => {
    const destination = location.hash;
    const source = new URL(event.oldURL).hash;
    if (contextDeparture && contextDeparture.point.hash === source && contextDeparture.destination === destination &&
        destination.startsWith('#skill-center/search/context/')) {
      saveState({context:contextDeparture});
    }
    contextDeparture = null;
    if (explicitReturn?.destination === destination) restore(explicitReturn.point, destination);
    explicitReturn = null;
  });
  for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
    window.addEventListener(event, cancelRestore, {capture:true, passive:true});
  }
})();
(() => {
  'use strict';
  // The ERK module is an isolated srcdoc. Its diagram colours and gate logic are owned by the module.
  const selector = '#erk iframe[data-module="erk"]';
  const styleId = 'wb-content-erk-controls';
  const css = `
    @media screen {
      .controls:has(input[name="erk-state"]) {
        display:flex;
        flex-wrap:wrap;
        align-items:end;
        gap:.65rem 1rem;
        padding:.7rem .85rem;
        border:1px solid #d6d6da;
        border-radius:15px;
        background:#f6f6f7;
      }
      .controls fieldset legend {color:#505157}
      .controls .segments {
        display:grid;
        grid-template-columns:repeat(2,minmax(0,1fr));
        gap:2px;
        border:1px solid #d9d9dd;
        border-radius:11px;
        padding:2px;
        background:#eaeaec;
      }
      .controls .segments .segment {min-width:0}
      .controls .segments .segment span,
      .controls .segments .segment :is(input:checked,input:focus-visible) + span {
        box-sizing:border-box;
        min-height:38px;
        min-width:3.5rem;
        padding:.35rem .65rem !important;
        font-family:inherit !important;
        font-size:.875rem !important;
        font-weight:600 !important;
        line-height:1.4 !important;
        letter-spacing:normal !important;
        border:1px solid transparent !important;
        border-radius:8px;
        color:#505157;
        transform:none !important;
        scale:none !important;
        transition:background-color 150ms ease,color 150ms ease,border-color 150ms ease;
      }
      .controls .segments .segment input:checked + span {
        background:#fff !important;
        border-color:#cacacf !important;
        color:#222326 !important;
        box-shadow:none !important;
      }
      .controls .segments .segment input:focus-visible + span {outline:2px solid #393a40;outline-offset:1px}
      .controls .status {align-self:center;color:#424349}
      .controls .status #gate-result {white-space:nowrap}
      .matrix,.scroll {background-color:#fff}
    }
    @media screen and (max-width:680px) {
      .controls .segments .segment span,
      .controls .segments .segment :is(input:checked,input:focus-visible) + span {min-height:44px}
    }
    @media (prefers-reduced-motion:reduce) {
      .controls .segments .segment span {transition:none}
    }
    :root[data-wb-less-motion] .controls .segments .segment span {transition:none !important}
    @media (forced-colors:active) {
      .controls .segments .segment input:checked + span {outline:1px solid Highlight;outline-offset:-3px}
    }
  `;

  function apply(frame) {
    if (!frame?.matches?.(selector)) return;
    const doc = frame.contentDocument;
    if (!doc?.head || !doc.querySelector('input[name="erk-state"]') || doc.getElementById(styleId)) return;
    doc.documentElement.toggleAttribute('data-wb-less-motion', document.documentElement.hasAttribute('data-wb-less-motion'));
    const style = doc.createElement('style');
    style.id = styleId;
    style.textContent = css;
    doc.head.append(style);
  }
  document.addEventListener('load', event => apply(event.target), true);
  apply(document.querySelector(selector));
  new MutationObserver(()=>{
    const root=document.querySelector(selector)?.contentDocument?.documentElement;
    root?.toggleAttribute('data-wb-less-motion',document.documentElement.hasAttribute('data-wb-less-motion'));
  }).observe(document.documentElement,{attributes:true,attributeFilter:['data-wb-less-motion']});
})();
}
if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",mount,{once:true}); else mount();
})();
