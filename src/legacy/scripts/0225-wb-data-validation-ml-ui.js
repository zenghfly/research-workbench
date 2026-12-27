
(function () {
  "use strict";
  const panel = document.getElementById("ml-iteration");
  const engine = globalThis.WorkbenchML;
  if (!panel || !engine) return;

  const get = id => panel.querySelector("#ml-"+id);
  const caption = display => display === "demo" ? "模拟数据" : "本地文件";
  const number = new Intl.NumberFormat("zh-CN", {maximumSignificantDigits:5});
  const show = value => typeof value === "number" && Number.isFinite(value) ? number.format(value) : value ?? "—";
  const statusNames = {
    eligible:"本轮符合预设验收条件",
    not_met:"本轮未达到预设验收条件",
    insufficient:"独立数据不足",
    exploratory:"探索结果",
    not_evaluated:"尚未做留出评价",
  };
  let trainInput = null, testInput = null, current = null, prior = null, assessment = null;
  let trainEpoch = 0, testEpoch = 0, referenceEpoch = 0, serial = 0, busyTrain = false, busyTest = false;
  const demoFields = new Set();
  const assessedBatches = new Set();
  const assessedFiles = new Set();

  function element(tag,text,className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function tell(section,text,isError=false) {
    const line = get(section+"-status");
    line.textContent = text;
    line.dataset.kind = isError ? "error" : "info";
  }
  function errorText(error) {
    return error instanceof Error ? error.message : String(error);
  }
  function describe(file,empty) {
    return file ? caption(file.kind)+" · "+file.name : empty;
  }
  function versionLabel(item) {
    return item.version+" · "+item.source.name+" · "+new Date(item.createdAt).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"});
  }
  function controls() {
    get("train").disabled = !trainInput || busyTrain;
    get("evaluate").disabled = !testInput || !current || busyTrain || busyTest;
    get("register").disabled = !current || current.version === prior?.version || busyTrain || busyTest;
    get("export").disabled = !current || busyTrain || busyTest;
    get("server-archive").disabled = !current || busyTrain || busyTest;
    get("compare").disabled = !prior || !current || prior.version === current.version;
    get("train-source").textContent = describe(trainInput,"未选训练文件");
    get("test-source").textContent = describe(testInput,"未选测试文件");
    get("current-version").textContent = "当前版本："+(current ? versionLabel(current)+" · "+current.measurement.unit : "待训练");
    get("prior-version").textContent = "参考版本："+(prior ? versionLabel(prior) : "尚未登记");
  }
  function placeholder(id,text) {
    get(id).replaceChildren(element("p",text,"ml-empty"));
  }
  function clearAssessment() {
    assessment=null;
    placeholder("test-result","留出评估结果将在这里显示。");
  }
  function prepareTrain(input) {
    trainInput=input;
    current=null;
    busyTrain=false;
    busyTest=false;
    clearAssessment();
    placeholder("train-result","训练结果将在这里显示。");
    tell("train",input?"请运行训练与交叉验证。":"选择训练 CSV，或载入模拟仪器数据。");
    tell("test","先训练，再检查留出误差。");
    controls();
  }
  function prepareTest(input) {
    testInput=input;
    busyTest=false;
    clearAssessment();
    tell("test",input?"核对批次与预设阈值后评估。":"请选择未参与训练的测试 CSV。");
    controls();
  }
  async function fingerprint(buffer) {
    if (!globalThis.crypto?.subtle) return null;
    try {
      const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
      return Array.from(bytes,value=>value.toString(16).padStart(2,"0")).join("");
    } catch {
      return null;
    }
  }
  async function localFile(file) {
    const raw = await file.arrayBuffer();
    const text = new TextDecoder("utf-8",{fatal:true}).decode(raw);
    return {text,name:file.name,kind:"local",sha256:await fingerprint(raw)};
  }
  async function loadFile(side) {
    const file=get(side+"-file").files[0];
    const epoch=side==="train" ? ++trainEpoch : ++testEpoch;
    const apply=side==="train" ? prepareTrain : prepareTest;
    const isCurrent=()=>epoch===(side==="train" ? trainEpoch : testEpoch);
    for(const id of demoFields) {
      if (side==="train" || id==="min-gain" || id==="max-mae") {
        get(id).value="";
        demoFields.delete(id);
      }
    }
    get("matched-scales").checked=false;
    apply(null);
    if (!file) return;
    tell(side,"正在读取 "+file.name+"。");
    try {
      const input=await localFile(file);
      if (isCurrent()) apply(input);
    } catch {
      if (isCurrent()) tell(side,"文件读取失败，请另存为 UTF-8 CSV 再选择。",true);
    }
  }
  async function loadDemo() {
    const epochTrain=++trainEpoch, epochTest=++testEpoch;
    get("train-file").value="";
    get("test-file").value="";
    for(const [id,value] of [
      ["target-name","仪器合成读数"],["target-unit","模拟单位"],
      ["feature-units","feature_reference 与 feature_drift 均为模拟相对量，导入原始数值"],
      ["min-gain","0.05"],["max-mae","0.10"]
    ]) {
      get(id).value=value;
      demoFields.add(id);
    }
    get("matched-scales").checked=true;
    try {
      const demo=engine.demoCsv();
      const encoder=new TextEncoder();
      prepareTrain({text:demo.train,name:"仪器模拟训练.csv",kind:"demo",sha256:null});
      prepareTest({text:demo.test,name:"仪器模拟留出.csv",kind:"demo",sha256:null});
      tell("test","演示用预设门槛为最低改善 0.05、最高 MAE 0.10 模拟单位。");
      const [a,b]=await Promise.all([fingerprint(encoder.encode(demo.train)),fingerprint(encoder.encode(demo.test))]);
      if (trainEpoch===epochTrain) trainInput.sha256=a;
      if (testEpoch===epochTest) testInput.sha256=b;
    } catch(error) {
      tell("train",errorText(error),true);
    }
  }
  function metrics(entries) {
    const dl=element("dl");
    for (const [label,value] of entries) dl.append(element("dt",label),element("dd",show(value)));
    return dl;
  }
  function table(label,headers,rows) {
    const content=element("div",undefined,"ml-table");
    content.tabIndex=0;
    content.setAttribute("role","region");
    content.setAttribute("aria-label",label);
    const grid=element("table"), head=grid.createTHead().insertRow();
    for (const name of headers) {
      const cell=element("th",name);
      cell.scope="col";
      head.append(cell);
    }
    const body=grid.createTBody();
    for (const row of rows) {
      const tr=body.insertRow();
      for (const value of row) tr.append(element("td",show(value)));
    }
    content.append(grid);
    return content;
  }
  function renderTraining(record) {
    const {data,source}=record,c=data.cv,t=data.training;
    const area=get("train-result");
    area.replaceChildren(
      element("h4","交叉验证"),
      element("p",caption(source.kind)+" · 只用训练资料比较。","ml-status-display"),
      metrics([
        ["记录行数",t.rows],["独立训练批次",Array.isArray(t.batches) ? t.batches.length : t.batches],
        ["验证折数",c.fold_count],["训练拟合 MAE",t.candidate_mae],
        ["折外中位数基线 MAE",c.baseline_mae],["候选折外 MAE",c.candidate_mae],
        ["岭回归惩罚 λ",data.model.lambda]
      ])
    );
    if (c.grid?.length) {
      const d=element("details");
      d.append(element("summary","查看训练内参数比较"),table("交叉验证参数",["λ","MAE"],c.grid.map(row=>[row.lambda,row.mae])));
      area.append(d);
    }
  }
  async function train() {
    if (!trainInput || busyTrain) return;
    const source=trainInput, epoch=trainEpoch;
    const measurement={definition:get("target-name").value.trim(),unit:get("target-unit").value.trim(),
      features:get("feature-units").value.trim()};
    if (Object.values(measurement).some(value=>!value)) {
      tell("train","请填写目标测量定义、目标单位和特征口径。",true);
      return;
    }
    busyTrain=true;
    tell("train","正在按独立批次训练。");
    controls();
    await new Promise(resolve=>setTimeout(resolve,0));
    if (epoch!==trainEpoch) return;
    try {
      const data=engine.train(source.text);
      current={data,source,measurement,createdAt:new Date().toISOString(),version:"本地-"+Date.now().toString(36)+"-"+ ++serial};
      clearAssessment();
      renderTraining(current);
      tell("train","已训练并生成交叉验证结果。");
      tell("test","可用匹配列的独立批次验收。");
    } catch(error) {
      tell("train",errorText(error),true);
    } finally {
      busyTrain=false;
      controls();
    }
  }
  function numeric(id) {
    const field=get(id);
    if (field.validity?.badInput) throw new Error("请使用与目标同量纲的数值阈值。");
    if (!field.value.trim()) return undefined;
    const value=Number(field.value);
    if (!Number.isFinite(value)||value<0) throw new Error("验收阈值必须为非负有限数。");
    return value;
  }
  async function evaluate() {
    if (!testInput || !current || busyTrain || busyTest) return;
    const file=testInput, model=current, epoch=testEpoch;
    const comparison=get("compare").checked && prior && prior.version!==model.version ? prior : null;
    if (!get("matched-scales").checked) {
      tell("test","请先核对测试数据的目标、特征尺度及预处理，并勾选确认。",true);
      return;
    }
    if (comparison && ["definition","unit","features"].some(key=>comparison.measurement[key]!==model.measurement[key])) {
      tell("test","参考版本的测量口径与当前版不一致。请核对记录或关闭参考版比较后重新评估。",true);
      return;
    }
    let criteria;
    try {
      criteria={minGain:numeric("min-gain"),maxMae:numeric("max-mae")};
    } catch(error) {
      tell("test",errorText(error),true);
      return;
    }
    busyTest=true;
    tell("test","正在检查留出批次并计算误差。");
    controls();
    await new Promise(resolve=>setTimeout(resolve,0));
    if (epoch!==testEpoch || model!==current) {busyTest=false;controls();return;}
    try {
      const result=engine.evaluate(file.text,model.data,{...criteria,prior:comparison?.data});
      const keys=result.by_batch.map(row=>row.batch);
      const reused=keys.filter(key=>assessedBatches.has(key));
      const repeated=reused.length>0 || (!!file.sha256 && assessedFiles.has(file.sha256));
      keys.forEach(key=>assessedBatches.add(key));
      if (file.sha256) assessedFiles.add(file.sha256);
      const status=repeated ? "exploratory" : result.status;
      assessment={result,status,file,repeated,reused,criteria,comparison,createdAt:new Date().toISOString()};
      renderHoldout(assessment);
      tell("test",statusNames[status] || "已完成留出评价。");
    } catch(error) {
      tell("test",errorText(error),true);
    } finally {
      busyTest=false;
      controls();
    }
  }
  function renderHoldout(release) {
    const area=get("test-result"), {result,status,comparison}=release, stats=result.summary;
    area.replaceChildren(
      element("h4","留出批次"),
      element("p",statusNames[status]||status,"ml-status-display"),
      metrics([
        ["记录行数",stats.rows],["独立测试批次",stats.batches],["训练中位数基线 MAE",stats.baseline_mae],
        ["当前版 MAE",stats.candidate_mae],["当前版较基线改善",stats.gain_vs_baseline],
        ...(comparison ? [["参考版 MAE",stats.prior_mae],["当前版较参考版改善",stats.gain_vs_prior]] : [])
      ])
    );
    const comparisons=[];
    for (const [label, interval] of [
      ["较基线改善区间",result.intervals?.gain_vs_baseline],
      ["较参考版改善区间",result.intervals?.gain_vs_prior]
    ]) if (interval) comparisons.push([label,show(interval.lower)+" 到 "+show(interval.upper)]);
    if (comparisons.length) area.append(metrics(comparisons));
    const warnings=[...(result.warnings||[])];
    if (release.repeated) warnings.unshift("已用过的留出批次只能支持探索性复评。");
    if (release.file.kind==="demo" || current.source.kind==="demo") warnings.unshift("含模拟数据，仅演示流程。");
    if (warnings.length) {
      const ul=element("ul");
      for (const note of warnings) ul.append(element("li",note));
      area.append(ul);
    }
    if (result.by_batch.length) {
      const d=element("details");
      d.append(element("summary","查看各测试批次 MAE"),table("留出批次误差",
        ["批次","行数","基线","当前版",...(comparison?["参考版"]:[])],
        result.by_batch.map(row=>[row.batch,row.rows,row.baseline_mae,row.candidate_mae,...(comparison?[row.prior_mae]:[])])));
      area.append(d);
    }
  }
  function register() {
    if (!current || current.version===prior?.version) return;
    prior=current;
    tell("version","已将 "+prior.version+" 登记为比较参考，测试状态保持现状。");
    controls();
  }
  function requiredText(value,label,max) {
    if (typeof value!=="string" || !value.trim() || value.length>max) throw new Error("参考版本缺少有效的"+label+"。");
    return value.trim();
  }
  function referenceFromReport(report) {
    if (report?.schema_version!==1 || report.report_type!=="local_regression_iteration")
      throw new Error("请使用本工作台生成的本地回归版本 JSON。");
    const meta=report.provenance??{}, model=report.model??{};
    const version=requiredText(report.model_version,"模型版本号",140);
    const sourceName=requiredText(meta.training_file,"训练文件名",255);
    if (typeof meta.created_at!=="string" || !Number.isFinite(Date.parse(meta.created_at))) throw new Error("参考版本缺少可读取的训练时间。");
    if (!["demo","local"].includes(meta.training_kind)) throw new Error("参考版本缺少训练资料类型。");
    const measurement={
      definition:requiredText(meta.target_definition,"测量定义",140),
      unit:requiredText(meta.target_unit,"目标单位",100),
      features:requiredText(meta.feature_units,"特征口径",1500)
    };
    const run={
      feature_names:model.feature_names,training:report.training_manifest,baseline_median:model.baseline_median,
      engine_version:model.engine_version,
      model:{lambda:model.lambda,centers:model.centers,scales:model.scales,minimum:model.minimum,maximum:model.maximum,
        coefficients:model.coefficients,intercept:model.intercept}
    };
    engine.validateReference(run);
    const previous=report.metrics?.holdout?.by_batch;
    if (Array.isArray(previous) && previous.length<=4000) {
      for(const row of previous) if (typeof row?.batch==="string" && /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,63}$/u.test(row.batch)) assessedBatches.add(row.batch);
    }
    if (typeof meta.holdout_sha256==="string" && /^[0-9a-f]{64}$/i.test(meta.holdout_sha256)) assessedFiles.add(meta.holdout_sha256);
    return {
      data:run,version,measurement,createdAt:meta.created_at,
      source:{name:sourceName,kind:meta.training_kind,sha256:meta.training_sha256}
    };
  }
  async function restoreReference() {
    const epoch=++referenceEpoch, input=get("reference-file"), file=input.files[0];
    if (!file) return;
    try {
      if (file.size>2*1024*1024) throw new Error("参考版本文件大小异常。");
      const text=await file.text();
      if (epoch!==referenceEpoch) return;
      const candidate=referenceFromReport(JSON.parse(text));
      prior=candidate;
      tell("version","已导入 "+prior.version+" 为比较参考。");
      controls();
    } catch(error) {
      if (epoch===referenceEpoch) tell("version","导入失败。"+errorText(error),true);
    } finally {
      if (epoch===referenceEpoch) input.value="";
    }
  }
  function reset() {
    trainEpoch++; testEpoch++;
    get("train-file").value="";
    get("test-file").value="";
    get("min-gain").value="";
    get("max-mae").value="";
    for(const id of ["target-name","target-unit","feature-units"]) get(id).value="";
    get("matched-scales").checked=false;
    demoFields.clear();
    prepareTrain(null);
    prepareTest(null);
    tell("version",prior?"当前任务已清空，参考版本仍可用于下轮。":"当前任务已清空。");
  }
  function report() {
    const {data,source,version,createdAt,measurement}=current;
    const test=assessment?.file;
    const comparison=assessment?.comparison;
    return {
      schema_version:1,report_type:"local_regression_iteration",report_id:version+(assessment?"-holdout":"-train"),model_version:version,
      provenance:{
        source_kind:(source.kind==="demo" || test?.kind==="demo") ? "demo" : "local",
        source_file:source.name,training_file:source.name,training_sha256:source.sha256,
        training_kind:source.kind,holdout_file:test?.name??null,holdout_sha256:test?.sha256??null,
        holdout_kind:test?.kind??null,created_at:createdAt,evaluated_at:assessment?.createdAt??null,
        holdout_reused:assessment?.repeated??null,reference_version:comparison?.version??null,
        target_definition:measurement.definition,target_unit:measurement.unit,feature_units:measurement.features,
      },
      model:{feature_names:data.feature_names,baseline_median:data.baseline_median,engine_version:data.engine_version,...data.model},
      training_manifest:{ids:data.training.ids,batches:data.training.batches,rows:data.training.rows},
      metrics:{
        training_fit:{candidate_mae:data.training.candidate_mae,baseline_mae:data.training.baseline_mae},
        training_cv:data.cv,
        holdout:assessment ? {...assessment.result.summary, by_batch:assessment.result.by_batch,intervals:assessment.result.intervals} : null,
      },
      verification:{
        status:assessment?.status??"not_evaluated",
        engine_status:assessment?.result.status??null,criteria:assessment?.result.criteria??null,
        warnings:assessment?.result.warnings??[],reused_batches:assessment?.reused??[],
      },
    };
  }
  function save() {
    if (!current) return;
    const blob=new Blob([JSON.stringify(report(),null,2)+"\n"],{type:"application/json"});
    const url=URL.createObjectURL(blob);
    const link=element("a");
    link.href=url;
    link.download=current.version+".json";
    panel.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),5000);
  }

  get("demo").addEventListener("click",loadDemo);
  get("train-file").addEventListener("change",()=>loadFile("train"));
  get("test-file").addEventListener("change",()=>loadFile("test"));
  get("train").addEventListener("click",train);
  get("evaluate").addEventListener("click",evaluate);
  get("register").addEventListener("click",register);
  get("reference-file").addEventListener("change",restoreReference);
  get("reset").addEventListener("click",reset);
  get("export").addEventListener("click",save);
  get("server-archive").addEventListener("click",async()=>{
    if (!current) return;
    const record=report();
    const button=get("server-archive");
    button.disabled=true;
    try {
      const id=await window.WorkbenchLocalService.saveJson(record,`${record.model_version}.json`);
      tell("version",`已归档模型 · ${id.slice(0,12)}。`);
    } catch(error) { tell("version",`归档失败。${error.message}`,true); }
    finally { controls(); }
  });
  for(const id of ["target-name","target-unit","feature-units","min-gain","max-mae"]) {
    get(id).addEventListener("input",()=>demoFields.delete(id));
    if (!["min-gain","max-mae"].includes(id)) get(id).addEventListener("change",()=>{
      if (!current) return;
      prepareTrain(trainInput);
      get("matched-scales").checked=false;
      tell("train","训练记录口径已更改，请重新训练。");
    });
  }
  controls();
})();

