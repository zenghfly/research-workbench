
(() => {
  "use strict";
  const root = document.documentElement;
  root.setAttribute("data-ui-loading","");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  async function waitForFonts() {
    if (!document.fonts || document.hidden || document.fonts.status === "loaded") return;
    let timeout;
    try {
      await Promise.race([document.fonts.ready,new Promise(resolve => {timeout = setTimeout(resolve,280);})]);
    } finally {
      clearTimeout(timeout);
    }
  }

  function nextFrame() {
    if (document.hidden) return Promise.resolve();
    return new Promise(resolve => {
      const frame = requestAnimationFrame(() => {
        clearTimeout(timeout);
        resolve();
      });
      const timeout = setTimeout(() => {
        cancelAnimationFrame(frame);
        resolve();
      },100);
    });
  }

  function dismissStartup() {
    const overlay = document.getElementById("workbench-startup");
    if (!overlay) return;
    const dispose = () => {
      const video = overlay.querySelector("video");
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
      overlay.remove();
      root.removeAttribute("data-ui-leaving");
    };

    const painted = performance.getEntriesByName("first-contentful-paint","paint").length > 0;
    if (painted && !reducedMotion.matches && !document.hidden) {
      overlay.inert = true;
      overlay.setAttribute("aria-hidden","true");
      root.setAttribute("data-ui-leaving","");
      const fallback = setTimeout(dispose,420);
      overlay.addEventListener("animationend",event => {
        if (event.target !== overlay || event.animationName !== "wb-startup-exit") return;
        clearTimeout(fallback);
        dispose();
      });
    } else {
      dispose();
    }
  }

  function release() {
    root.removeAttribute("data-ui-loading");
    root.setAttribute("data-ui-ready","");
    if (!root.hasAttribute("data-ui-locked")) dismissStartup();
    performance.mark("workbench-ui-ready");
    dispatchEvent(new Event("workbench:ready"));
  }

  document.addEventListener("workbench:unlock",dismissStartup,{once:true});

  document.addEventListener("DOMContentLoaded",async () => {
    try {
      await waitForFonts();
      await nextFrame();
      await nextFrame();
    } finally {
      release();
    }
  },{once:true});
})();
