
(function () {
  "use strict";
  const panel=document.getElementById("xirang-reuse");
  if (!panel) return;

  const button=panel.querySelector("#xirang-reuse-download");
  const status=panel.querySelector("#xirang-reuse-status");
  const asset=document.getElementById("wb-data-validation-xirang-model-runner");
  const engine=globalThis.WorkbenchML;
  const files=globalThis.WorkbenchDataFiles;
  const version="demo-calibration-1";
  let script;

  function report(text,error=false) {
    status.textContent=text;
    status.dataset.kind=error?"error":"info";
  }

  try {
    script=JSON.parse(asset?.textContent || '""');
    if (typeof script!=="string" || !script.trim()) throw new Error("缺少已嵌入的模型推理脚本。");
    if (typeof engine?.demoCsv!=="function" || typeof engine?.train!=="function" ||
        typeof files?.download!=="function" || typeof files?.zip!=="function") {
      throw new Error("工作台的模型或归档组件不可用。");
    }
  } catch(error) {
    report(error instanceof SyntaxError ? "推理脚本无法读取。" : error.message,true);
    return;
  }

  function createDemo() {
    const source=engine.demoCsv();
    const result=engine.train(source.train);
    const payload={
      schema_version:1,
      report_type:"local_regression_iteration",
      report_id:version+"-train",
      model_version:version,
      provenance:{
        source_kind:"demo",
        source_file:"demo-train.csv",
        training_file:"demo-train.csv",
        training_kind:"demo",
        created_at:"2026-12-09T00:00:00Z",
        target_definition:"模拟仪器读数",
        target_unit:"a.u.",
        feature_units:"feature_reference 与 feature_drift 使用模拟相对量，按原始数值输入"
      },
      model:{
        ...result.model,
        feature_names:result.feature_names,
        baseline_median:result.baseline_median,
        engine_version:result.engine_version
      },
      training_manifest:{
        ids:result.training.ids,batches:result.training.batches,rows:result.training.rows
      },
      metrics:{training_fit:{candidate_mae:result.training.candidate_mae,baseline_mae:result.training.baseline_mae},training_cv:result.cv,holdout:null},
      verification:{status:"not_evaluated"}
    };

    return {model:payload,holdout:source.test};
  }

  window.WorkbenchNumericDemo=Object.freeze({create:createDemo});

  function packDemo() {
    const {model,holdout}=createDemo();
    const encoder=new TextEncoder();
    return files.zip([
      ["xirang-apply-model.py",encoder.encode(script)],
      ["demo-model.json",encoder.encode(JSON.stringify(model,null,2)+"\n")],
      ["demo-holdout.csv",encoder.encode(holdout)]
    ]);
  }

  button.addEventListener("click",()=>{
    try {
      files.download(packDemo(),"xirang-numeric-model-demo.zip");
      report("已发起模拟推理练习包下载。");
    } catch {
      report("生成练习包失败，请重新打开工作台后再试。",true);
    }
  });
  button.disabled=false;
})();

