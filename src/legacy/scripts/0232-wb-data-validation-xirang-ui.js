
(function () {
  "use strict";
  const panel=document.getElementById("xirang-code");
  if (!panel) return;

  const get=id=>panel.querySelector("#xirang-"+id);
  const picker=get("template-picker");
  const preview=get("template-preview");
  const code=preview.querySelector("code");
  const copy=get("code-copy");
  const single=get("code-download");
  const archive=get("code-zip");
  const status=get("code-status");
  const assets=document.getElementById("wb-data-validation-xirang-templates");
  const downloads=globalThis.WorkbenchDataFiles;
  const names=Array.from(picker.options,option=>option.value);
  let templates;

  function report(text,error=false) {
    status.textContent=text;
    status.dataset.kind=error?"error":"info";
  }

  try {
    const contents=JSON.parse(assets?.textContent || "{}");
    if (names.some(name=>typeof contents?.[name]!=="string" || !contents[name].trim())) {
      throw new Error("作业模板未完整嵌入，请核对工作台版本。");
    }
    templates=new Map(names.map(name=>[name,contents[name]]));
  } catch (error) {
    report(error instanceof SyntaxError ? "作业模板无法读取，请核对工作台版本。" : error.message,true);
    return;
  }

  function show() {
    code.textContent=templates.get(picker.value);
    preview.scrollTo(0,0);
    preview.setAttribute("aria-label",picker.value+" 代码预览");
    report("");
  }

  function selectPreview() {
    const range=document.createRange();
    range.selectNodeContents(code);
    preview.focus();
    const selection=window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  async function copyCode() {
    const name=picker.value, text=templates.get(name);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const box=document.createElement("textarea");
      box.value=text;
      box.setAttribute("readonly","");
      Object.assign(box.style,{position:"fixed",inset:"0 auto auto 0",opacity:"0",pointerEvents:"none"});
      panel.append(box);
      box.select();
      let saved=false;
      try { saved=document.execCommand("copy"); } catch {}
      box.remove();
      if (!saved) {
        selectPreview();
        report("自动复制不可用。已选中代码，可以使用系统复制快捷键。");
        return;
      }
      copy.focus();
    }
    report("已复制 "+name+"。");
  }

  function downloadOne() {
    const name=picker.value;
    try {
      downloads.download(new Blob([templates.get(name)],{type:"text/plain;charset=utf-8"}),name);
      report("已发起 "+name+" 下载。");
    } catch {
      report("当前文件下载失败。仍可复制代码。",true);
    }
  }

  function downloadAll() {
    try {
      const encoder=new TextEncoder();
      const files=names.map(name=>[name,encoder.encode(templates.get(name))]);
      downloads.download(downloads.zip(files),"xirang-job-templates.zip");
      report("已发起三个模板的 ZIP 下载。");
    } catch {
      report("ZIP 下载失败。可以分别保存各文件。",true);
    }
  }

  picker.disabled=false;
  copy.disabled=false;
  single.disabled=typeof downloads?.download!=="function";
  archive.disabled=single.disabled || typeof downloads?.zip!=="function";
  picker.addEventListener("change",show);
  copy.addEventListener("click",copyCode);
  single.addEventListener("click",downloadOne);
  archive.addEventListener("click",downloadAll);
  show();
})();

