try{for(const k of ["transparency","motion"]) if(localStorage.getItem("wb-glass-"+k)==="1") document.documentElement.setAttribute("data-wb-less-"+k,"");}catch{}

// Policy for first-party public search adapters. Same-origin project APIs and the asset loader have their own transports.
(() => {
  const key="wb-public-search-session/v1";
  let remote=false;
  try {remote=sessionStorage.getItem(key)==="public";} catch { /* Volatile session. */ }
  let lifetime=new AbortController();
  function setPublic(enabled) {
    enabled=enabled===true;
    if(remote===enabled) return;
    remote=enabled;
    try {if(enabled) sessionStorage.setItem(key,"public");else sessionStorage.removeItem(key);} catch {}
    lifetime.abort();
    lifetime=new AbortController();
    window.dispatchEvent(new Event("wb-search-privacy-change"));
    document.querySelectorAll(".wb-search-privacy").forEach(box=>box.dispatchEvent(new Event("wb-search-privacy-sync")));
  }
  function requirePublic(){
    if(!remote) throw new Error("当前仅检索本地资料。若检索词可以公开，请先开启公开检索。");
  }
  async function read(input, options={}){
    requirePublic();
    const caller=options.signal, session=lifetime.signal;
    if(!caller) return window.fetch(input,{...options,signal:session});
    if(typeof AbortSignal.any==="function") return window.fetch(input,{...options,signal:AbortSignal.any([caller,session])});
    const joined=new AbortController();
    const cancel=()=>joined.abort();
    if(caller.aborted || session.aborted) cancel();
    caller.addEventListener("abort",cancel,{once:true});
    session.addEventListener("abort",cancel,{once:true});
    try {return await window.fetch(input,{...options,signal:joined.signal});}
    finally {caller.removeEventListener("abort",cancel);session.removeEventListener("abort",cancel);}
  }
  function controls(){
    const box=document.createElement("details");
    box.className="wb-search-privacy";
    const title=document.createElement("summary");
    const text=document.createElement("p");
    text.textContent="公开检索会向所选数据库发送检索词。内部资料和未公开内容请选仅本地。此设置覆盖工作台内置检索请求，外部网页及嵌入工具独立运行。";
    const action=document.createElement("button");
    action.type="button";
    action.dataset.wbPrivacyToggle="";
    const refresh=()=>{
      title.textContent="检索范围 · "+(remote?"允许公开联网":"仅本地");
      action.textContent=remote?"改为仅本地":"允许本标签页发送公开检索词";
      action.setAttribute("aria-pressed",String(remote));
    };
    refresh();
    action.addEventListener("click",()=>setPublic(!remote));
    box.addEventListener("toggle",refresh);
    box.addEventListener("wb-search-privacy-sync",refresh);
    box.append(title,text,action);
    return box;
  }
  window.WBSearchPrivacy=Object.freeze({get isPublic(){return remote;},setPublic,requirePublic,fetch:read,controls});
  document.addEventListener('DOMContentLoaded',()=>{
    for(const id of ['ppi-design-engine','protein-viewer']){
      const form=document.getElementById(id)?.querySelector('form');
      if(form) form.before(controls());
    }
  },{once:true});
})();

