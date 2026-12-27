
(() => {
  "use strict";
  const panel = document.getElementById("data-validation");
  const fixtures = JSON.parse(document.getElementById("wb-data-validation-examples").textContent);
  const analysis = WorkbenchDataAnalysis;
  const get = id => panel.querySelector("#dv-"+id);
  const type = get("type"), picker = get("file"), status = get("status");
  const types = {single:"单输入",four:"双输入四态",ranking:"候选排序",predictions:"配对预测",production:"批次产率",evidence:"证据表",generalization:"泛化检验"};
  const encoder = new TextEncoder();
  let reading = 0;
  let activeFile = null, inspected = null, report = null;
  const archives = [];
  const demoParameters = new Set();
  let parameterTimer;

  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function number(id) {
    const value = get(id)?.value.trim();
    return value ? Number(value) : undefined;
  }
  function options() {
    return {effect:number("effect"),ceiling:number("ceiling"),topK:number("top-k"),
      neutralBand:number("neutral-band"),minimumGain:number("minimum-gain"),maeCap:number("mae-cap")};
  }
  function outputValue(value) {
    if (value === undefined || value === null || value === "") return "—";
    return String(value);
  }
  function table(headers, rows, label) {
    const wrap=node("div",undefined,"dv-table-wrap");
    wrap.tabIndex=0;
    wrap.setAttribute("role","region");
    wrap.setAttribute("aria-label",label);
    const element=node("table"), head=element.createTHead(), body=element.createTBody();
    const tr=head.insertRow();
    for (const title of headers) {
      const th=node("th",title);
      th.scope="col";tr.append(th);
    }
    for (const cells of rows) {
      const row=body.insertRow();
      for (const value of cells) row.append(node("td",outputValue(value)));
    }
    wrap.append(element);
    return wrap;
  }
  function renderIssues(issues) {
    const element=get("issues");
    element.replaceChildren();
    if (!issues.length) return;
    const list=node("ul");
    element.append(node("h3","校验结果"),list);
    for (const issue of issues) {
      const location=issue.line ? "第 "+issue.line+" 行 · " : "";
      const li=node("li",location+issue.message,issue.level==="error"?"dv-error":"dv-warning");
      li.dataset.level=issue.level;
      list.append(li);
    }
  }
  const schemaHelp=node("details");
  const helpTitle=node("summary"),helpBody=node("p");
  schemaHelp.append(helpTitle,helpBody);
  get("file-note").after(schemaHelp);
  function syncParameters() {
    schemaHelp.hidden=!["four","evidence"].includes(type.value);
    helpTitle.textContent=type.value==="evidence"?"怎样登记并核对两条证据？":"怎样填写双输入实测表？";
    helpBody.textContent=type.value==="evidence"
      ?"在模板的 compare_with 填本表另一条 record_id。文献图版填写 source_kind=literature_panel、doi、figure_panel 与来源链接。实测登记使用 measured、原件 artifact_sha256、sample_id、batch 和 unit。实体用 HGNC:编号 或 UniProt:登录号，登记 species、variant 与 ptm_state。细胞背景、处理、时间、检测方法、终点和单位须相同。相反方向可登记为 INCREASE / DECREASE；实测可补同一阈值与 95% 区间。"
      :"每行登记 batch、condition（00 / 10 / 01 / 11）、sample_id、value、unit。实测填 source_kind=measured；模拟填 simulated。variant_id 指样本变体，input_a_node 与 input_b_node 填通路/节点编号。cell_background_id、perturbation_protocol_id、timepoint_hours、readout_assay_type、endpoint_class 描述共同实验设计。仅在独立批次已经确认时填写 independent_batch_id。存活率与两种功能的复核读数可分别填入模板的附加列。";
    for (const group of panel.querySelectorAll("[data-dv-params]")) {
      group.hidden=!group.dataset.dvParams.split(/[\s,]+/).includes(type.value);
    }
  }
  function demoData(source, kind, snapshot) {
    return source.isDemo || analysis.matchesFixture(kind,snapshot.rows,fixtures[kind]) ||
      snapshot.rows.some(({values})=>[values.source_kind,values.data_origin].some(value=>/^(demo|simulated|synthetic_mock|synthetic|mock|simulated_data)$/i.test(value||"")) || /\bSIMULATED(?:_DATA)?\b/i.test(values.taint_flags||""));
  }
  function clearReport() {
    report=null;
    get("report").replaceChildren();
    window.WorkbenchReportView?.clear();
    get("download").disabled=true;
    if (get("download-html")) get("download-html").disabled=true;
    get("server-archive").disabled=true;
  }
  function preview() {
    clearTimeout(parameterTimer);
    clearReport();
    const host=get("preview");
    host.replaceChildren();
    get("issues").replaceChildren();
    const run=get("analyze");
    run.disabled=true;
    inspected=null;
    if (!activeFile) {
      status.textContent="先选择文件，或载入模拟示例。";
      return;
    }
    try {
      inspected=analysis.inspect(type.value,activeFile.raw,options());
    } catch(error) {
      status.textContent="未能读取 CSV。";
      renderIssues([{level:"error",message:error.message}]);
      return;
    }
    const {headers,rows,issues}=inspected;
    const params=options();
    if (!activeFile.isDemo) {
      if (["single","four"].includes(type.value) && (params.effect===undefined||params.ceiling===undefined)) {
        issues.push({level:"error",message:"真实报告读数需填写预先确定的最小有效差和背景上限。"});
      }
      if (type.value==="ranking" && params.topK===undefined) {
        issues.push({level:"error",message:"真实候选排序需填写两种方法共同采用的前 k 名。"});
      }
    }
    const errors=issues.filter(item=>item.level==="error").length;
    const warning=issues.length-errors;
    const mode=demoData(activeFile,type.value,inspected)?"模拟示例":"本地文件";
    status.textContent=mode+" · "+activeFile.name+" · "+rows.length+" 行 · "+errors+" 个错误 · "+warning+" 个提示。";
    if (headers.length) {
      const limit=100;
      const grid=rows.slice(0,limit).map(record=>[record.line,...headers.map(name=>record.values[name])]);
      host.append(node("h3","导入预览"),table(["原行号",...headers],grid,"CSV 数据预览"));
      if (rows.length>limit) host.append(node("p","显示前 "+limit+" 行。校验和分析覆盖全部 "+rows.length+" 行。"));
    }
    renderIssues(issues);
    run.disabled=!!errors || !rows.length;
  }
  function chooseDemo(next=type.value) {
    if (!fixtures[next]) return;
    reading++;
    type.value=next;
    picker.value="";
    syncParameters();
    activeFile={raw:fixtures[next],name:next+"_demo.csv",isDemo:true};
    for (const [id,value] of (["single","four"].includes(next) ? [["effect","0.4"],["ceiling","1.4"]]
        :next==="ranking"?[["top-k","5"]]:[])) {
      get(id).value=value;demoParameters.add(id);
    }
    preview();
  }
  async function openCSV() {
    const revision=++reading;
    const file=picker.files[0];
    activeFile=null;
    for (const id of demoParameters) get(id).value="";
    demoParameters.clear();
    preview();
    if (!file) return;
    status.textContent="正在读取 "+file.name+"。";
    try {
      const raw=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      if (revision!==reading)return;
      activeFile={raw,name:file.name,isDemo:false,original:file};
      preview();
    } catch {
      if (revision===reading) status.textContent="该文件无法读取。请核对文件，CSV 文本请保存为 UTF-8。";
    }
  }
  function renderReport(output) {
    const content=document.createDocumentFragment();
    content.append(node("h3","分析报告"),
      node("p",report.mode==="demo"?"模拟数据演示 · 用于核对分析流程":"用户导入记录 · 结论须核对原始数据与实验设计","dv-report-origin"));
    const gate=report.quad_state_validation;
    if(gate){
      content.append(node("h4","四态实测与批次覆盖"),
        node("p",report.publishable_as_evidence ? report.evidence_tier+" · 来源与口径字段齐全，可送科研复核。" : "仅供查阅 · 当前数据不进入正式实测证据。","dv-report-origin"));
      const stats=gate.batch_completeness;
      content.append(node("p","共 "+stats.total_batches+" 批，同批四态齐全 "+stats.same_batch_all_4_states_count+" 批，按登记的独立批次编号可复核 "+stats.independent_replicated_batches+" 批。"));
      content.append(table(["输入状态","独立样本数","有读数的批次数","单位"], Object.entries(gate.cells).map(([key,cell])=>[key,cell.n_samples,cell.n_batches,cell.unit==="UNDECLARED"?"未声明或不一致":cell.unit]),"四态覆盖"));
      if(gate.missing_or_mixed_fields.length) content.append(node("p","需要补齐或统一的字段 · "+gate.missing_or_mixed_fields.join("、"),"dv-warning"));
      if(gate.taint_flags.length) content.append(node("p","核验标记 · "+gate.taint_flags.map(value=>gateReasons[value]||value).join("；"),"dv-warning"));
    }
    for (const text of output.warnings||[]) content.append(node("p",text,"dv-warning"));
    for (const part of output.sections) {
      const section=node("section");
      section.append(node("h4",part.title));
      for (const item of part.metrics||[]) {
        const row=node("p",undefined,"dv-metric");
        row.append(node("strong",item.label+"　"),node("span",outputValue(item.value)));
        if (item.note) row.append(node("small",item.note));
        section.append(row);
      }
      if (part.table) section.append(table(part.table.headers,part.table.rows,part.title));
      content.append(section);
    }
    get("report").replaceChildren(content);
  }
  const gateReasons={SIMULATED_DATA:"含模拟记录",UNVERIFIED_ORIGIN:"缺少实测来源声明",MISSING_SOURCE_HASH:"缺少原文件指纹",
    UNDECLARED_OR_MIXED_UNIT:"单位未声明或不一致",INCOMPLETE_QUAD_STATE:"四态有缺格",NO_SAME_BATCH_QUAD:"没有同一批次覆盖四态",
    PARTIAL_BATCHES:"部分批次不完整",INDEPENDENCE_CONFLICT:"独立批次编号冲突",MISSING_OR_MIXED_CONTEXT:"上下文缺失或混杂",UNRESOLVED_GRAPH_NODES:"A/B 须为两个已登记的不同图节点",
    SOURCE_TAINT:"来源含待核或模拟标记",INVALID_MEASUREMENT:"样本或读数无效",PROXY_ENDPOINT_MISMATCH:"替代读数与直接生死终点不一致"};
  let knownNodeKeys;
  function networkKeys(){
    if(!knownNodeKeys) {
      const registry=JSON.parse(document.getElementById("wb-native-pathway-data")?.textContent || "{}");
      knownNodeKeys=new Set((registry.maps || []).flatMap(graph=>graph.nodes.map(n=>graph.id+"/"+n.id)));
    }
    return knownNodeKeys;
  }
  async function run(viewTarget) {
    if (!inspected || get("analyze").disabled) return;
    const source=activeFile;
    const kind=type.value;
    const params=options();
    const snapshot=inspected;
    try {

      const identity=await fingerprint(source.original ? await source.original.arrayBuffer() : encoder.encode(source.raw));
      const thresholds={effect:params.effect,ceiling:params.ceiling};
      const thresholdHash=kind==="four"?await fingerprint(encoder.encode(JSON.stringify(thresholds))):null;
      if (snapshot!==inspected || source!==activeFile || kind!==type.value) return;
      const demo=demoData(source,kind,snapshot);
      const output=analysis.analyze(kind,snapshot.rows,{...params,demo,sourceHash:identity,knownNodeKeys:kind==="four"?networkKeys():null});
      const gate=output.quad_state_validation;
      if(gate) Object.assign(gate,{thresholds,threshold_json:JSON.stringify(thresholds),threshold_sha256:thresholdHash});
      const taint_flags=gate?.taint_flags || (demo?["SIMULATED_DATA"]:["NOT_REVIEWED_FOR_EVIDENCE"]);
      report={schema:1,kind,label:types[kind],mode:demo?"demo":"user_import",taint_flags,
        publishable_as_evidence:gate?.publishable_as_evidence||false,evidence_tier:gate?.evidence_tier||(demo?"L5":null),
        ...(gate?{quad_state_validation:gate}:{}),
        source:{name:source.name,rows:snapshot.rows.length,sha256:identity},settings:params,
        sessionModelArchives:archives.map(item=>item.metadata),output};
      renderReport(output);
      window.WorkbenchReportView?.show(report,snapshot.rows);
      status.textContent=(demo?"模拟":"导入")+"报告已生成。";
      get("download").disabled=false;
      if (get("download-html")) get("download-html").disabled=false;
      get("server-archive").disabled=false;
      const destination = viewTarget?.id === "dv-pair-view" ? viewTarget : get("report");
      destination.focus({preventScroll:true});
      destination.scrollIntoView({block:"start"});
    } catch(error) {
      status.textContent="分析尚未生成。"+error.message;
    }
  }
  async function fingerprint(data) {
    if (!globalThis.crypto?.subtle) return null;
    try {
      const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256",data));
      return Array.from(bytes,value=>value.toString(16).padStart(2,"0")).join("");
    } catch { return null; }
  }
  function download(blob,name) {
    const url=URL.createObjectURL(blob), link=node("a");
    link.href=url;link.download=name;
    panel.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),5000);
  }
  function saveReport(asHTML) {
    if (!report) return;
    const name="数据验证_"+report.kind+(report.mode==="demo"?"_模拟":"");
    if (!asHTML) {
      download(new Blob([JSON.stringify(report,null,2)],{type:"application/json;charset=utf-8"}),name+".json");
      return;
    }
    const content=get("report").cloneNode(true);
    const meta=node("p","来源 "+report.source.name+" · "+report.source.rows+" 行 · SHA-256 "+(report.source.sha256||"当前浏览器无结果"));
    content.prepend(meta);
    if(!report.publishable_as_evidence) content.prepend(node("p",report.mode==="demo"?"模拟数据 · 仅作流程演示":"查阅报告 · 尚未通过实测准入","dv-export-mark"));
    const css="<style>body{max-width:960px;margin:20px auto;padding:0 16px;font:16px/1.6 system-ui,sans-serif;color:#1e303a}.dv-table-wrap{overflow:auto}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d3dfe4;text-align:left;padding:6px}th{background:#f0f5f7}.dv-warning{color:#784227}.dv-metric small{display:block;color:#53616a}</style>";
    const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>数据验证报告</title>'+css+'<style>.dv-export-mark{border-block:1px solid #998d7a;padding:.6em;color:#735622;font-weight:bold}</style>'+content.outerHTML+"</html>";
    download(new Blob([html],{type:"text/html;charset=utf-8"}),name+".html");
  }
  function downloadTemplate(kind=type.value,name=kind+"_模板.csv") {
    const {required,optional=[]}=analysis.schemas[kind];
    download(new Blob(["\uFEFF"+[...required,...optional].join(",")+"\r\n"],{type:"text/csv;charset=utf-8"}),name);
  }

  const crcTable=Array.from({length:256},(_,i)=>{
    let value=i;
    for(let bit=0;bit<8;bit++) value=(value&1)?(0xedb88320^(value>>>1)):(value>>>1);
    return value>>>0;
  });
  function checksum(bytes) {
    let value=0xffffffff;
    for (const byte of bytes) value=(value>>>8)^crcTable[(value^byte)&255];
    return (value^0xffffffff)>>>0;
  }
  function zip(entries) {
    // ZIP "store" preserves the uploaded byte stream and avoids runtime dependencies.
    let offset=0, directorySize=0;
    const buffers=[], directory=[];
    for(const [filename,data] of entries) {
      const name=encoder.encode(filename), crc=checksum(data), length=data.byteLength;
      if (length>0xffffffff || offset+length+30+name.length>0xffffffff) throw new Error("该文件超过单个 ZIP 可以保存的大小。");
      const local=new DataView(new ArrayBuffer(30)), header=new DataView(new ArrayBuffer(46));
      local.setUint32(0,0x04034b50,true);local.setUint16(4,20,true);local.setUint16(6,0x800,true);
      local.setUint16(12,33,true);local.setUint32(14,crc,true);local.setUint32(18,length,true);
      local.setUint32(22,length,true);local.setUint16(26,name.length,true);
      header.setUint32(0,0x02014b50,true);header.setUint16(4,20,true);header.setUint16(6,20,true);
      header.setUint16(8,0x800,true);header.setUint16(14,33,true);header.setUint32(16,crc,true);
      header.setUint32(20,length,true);header.setUint32(24,length,true);header.setUint16(28,name.length,true);
      header.setUint32(42,offset,true);
      buffers.push(local.buffer,name,data);directory.push(header.buffer,name);
      offset+=30+name.length+length;directorySize+=46+name.length;
    }
    const end=new DataView(new ArrayBuffer(22));
    end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.length,true);end.setUint16(10,entries.length,true);
    end.setUint32(12,directorySize,true);end.setUint32(16,offset,true);
    return new Blob([...buffers,...directory,end.buffer],{type:"application/zip"});
  }
  window.WorkbenchDataFiles=Object.freeze({fingerprint,download,zip});
  async function archiveResult() {
    const tool=get("archive-tool").value;
    const version=get("archive-version").value.trim(), unit=get("archive-unit").value.trim();
    const original=get("archive-file").files[0], note=get("archive-note").value.trim();
    const feedback=get("archive-status"), button=get("archive-save");
    if (!tool||!version||!unit||!original) {
      feedback.textContent="请选择工具、填写版本和输出量纲，并选取一个原始结果文件。";
      return;
    }
    button.disabled=true;
    feedback.textContent="正在生成本地归档。";
    try {
      const bytes=new Uint8Array(await original.arrayBuffer());
      const filename=original.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g,"_");
      const metadata={tool,version,unit,note,originalName:original.name,size:original.size,
        sha256:await fingerprint(bytes),date:new Date().toISOString(),use:"依据与原件；定量评价使用相同量纲的配对 CSV"};
      const archive=zip([
        ["模型结果登记.json",encoder.encode(JSON.stringify(metadata,null,2))],
        ["原件/"+filename,bytes]
      ]);
      const list=get("archive-list"), row=node(list.matches("ul,ol")?"li":"p");
      const action=node("button","再次下载");
      action.type="button";
      action.addEventListener("click",()=>download(archive,"模型结果归档.zip"));
      row.append(node("span",tool+" · "+version+" · "+unit+" · "+original.name+"　"),action);
      list.append(row);
      archives.push({metadata});
      if (report) report.sessionModelArchives=archives.map(item=>item.metadata);
      download(archive,"模型结果归档.zip");
      feedback.textContent="已生成归档 ZIP，包含原始附件与来源元数据。";
    }catch(error) {
      feedback.textContent="未生成归档。"+error.message;
    }finally {button.disabled=false;}
  }

  type.addEventListener("change",()=>{
    reading++;
    syncParameters();
    if (activeFile?.isDemo) {activeFile=null;picker.value="";}
    preview();
  });
  picker.addEventListener("change",openCSV);
  get("demo").addEventListener("click",()=>chooseDemo());
  get("template").addEventListener("click",()=>downloadTemplate());
  get("analyze").addEventListener("click",run);
  get("download").addEventListener("click",()=>saveReport(false));
  get("download-html")?.addEventListener("click",()=>saveReport(true));
  get("server-archive").addEventListener("click",async()=>{
    if (!report) return;
    const snapshot=report;
    const button=get("server-archive");
    button.disabled=true;
    try {
      const id=await window.WorkbenchLocalService.saveJson(snapshot,`数据验证_${snapshot.kind}.json`);
      if (report===snapshot) status.textContent=`已归档报告 · ${id.slice(0,12)}。`;
    } catch(error) { if (report===snapshot) status.textContent=`归档失败。${error.message}`; }
    finally { button.disabled=!report; }
  });
  get("archive-save").addEventListener("click",archiveResult);
  get("archive-form")?.addEventListener("submit",event=>event.preventDefault());
  for(const id of ["effect","ceiling","top-k","neutral-band","minimum-gain","mae-cap"]) {
    get(id)?.addEventListener("input",()=>{
      demoParameters.delete(id);
      if (!activeFile) return;
      inspected=null;
      get("analyze").disabled=true;
      if(report) clearReport();
      clearTimeout(parameterTimer);
      parameterTimer=setTimeout(preview,160);
    });
    get(id)?.addEventListener("change",preview);
  }
  for(const button of panel.querySelectorAll("[data-dv-demo]")) {
    button.addEventListener("click",()=>{
      chooseDemo(button.dataset.dvDemo||"single");
      const view = button.closest("#dv-pair-view");
      if (view) {run(view); return;}
      picker.focus({preventScroll:true});picker.scrollIntoView({block:"center"});
    });
  }
  for (const button of panel.querySelectorAll("[data-dv-prepare-type]")) {
    button.addEventListener("click",()=>{
      const target=button.dataset.dvPrepareType;
      if (!Object.hasOwn(types,target)) return;
      if (type.value!==target) {
        reading++;
        for (const id of demoParameters) get(id).value="";
        demoParameters.clear();
        activeFile=null;
        picker.value="";
        type.value=target;
        syncParameters();
        preview();
      }
      picker.scrollIntoView({block:"center"});
      picker.focus({preventScroll:true});
    });
  }
  for(const anchor of panel.querySelectorAll("[data-dv-walkthrough]")) {
    anchor.addEventListener("click",event=>{
      event.preventDefault();
      const walk=get("walkthrough");
      walk.open=true;
      walk.scrollIntoView({block:"start"});
      walk.querySelector("summary").focus({preventScroll:true});
    });
  }
  for(const anchor of panel.querySelectorAll("[data-dv-template]")) {
    anchor.addEventListener("click",()=>downloadTemplate(anchor.dataset.dvTemplate,anchor.dataset.dvFilename));
  }
  syncParameters();
  preview();
})();

