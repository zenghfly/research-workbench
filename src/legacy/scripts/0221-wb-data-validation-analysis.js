
const WorkbenchDataAnalysis = (() => {
  "use strict";
  const schema = (required,optional="") => Object.freeze({required:Object.freeze(required.split(" ")),optional:Object.freeze(optional ? optional.split(" ") : [])});
  const schemas = Object.freeze({
    single:schema("batch condition sample_id value","unit technical_id"),
    four:schema("batch condition sample_id value","unit technical_id source_kind data_origin taint_flags variant_id input_a_node input_b_node cell_background_id perturbation_protocol_id timepoint_hours readout_assay_type endpoint_class independent_batch_id survival_value survival_unit function_a_value function_a_unit function_b_value function_b_unit"),
    ranking:schema("candidate_id baseline_score model_score status measured_pass","validation_batch baseline_minutes model_minutes baseline_wall_minutes model_wall_minutes baseline_cost model_cost cost_unit"),
    predictions:schema("case source_group feature version observed baseline predicted","unit observed_unit baseline_unit predicted_unit source_kind measurement_kind outside_training_range assessment_status"),
    production:schema("product scope batch split product_g volume_l input_g hours predicted_yield","process record_id product_unit volume_unit input_unit hours_unit yield_unit"),
    evidence:schema("record_id subject scope status source_url note","compare_with source_kind data_origin taint_flags doi figure_panel artifact_sha256 sample_id batch model_version uncertainty entity_id species variant ptm_state cell_background_id perturbation_protocol_id timepoint_hours readout_assay_type endpoint_class unit direction_claim ci95_low ci95_high decision_threshold"),
    generalization:schema("candidate partition group batch observed predicted baseline unit","model_version"),
  });
  const evidenceLevels = {
    curated:"数据库审核",host_observed:"指定体系已有实测",product_quantified:"同体系产物已有定量",
    inferred:"推断",gap:"待查",
  };
  const evidenceKeys = Object.keys(evidenceLevels);
  const statuses = ["measured","failed","timeout","pending"];
  const partitionKeys = ["train","validation","test"];
  const partitionNames = {train:"训练",validation:"验证",test:"留出测试"};
  const conditions = {single:["00","10"],four:["00","10","01","11"]};

  function parseCSV(raw) {
    const records=[], text=String(raw).replace(/^\uFEFF/,"");
    let line=1, start=1, field="", cells=[], state="plain";
    const pushField=()=>{ cells.push(field.trim()); field=""; state="plain"; };
    for(let i=0; i<text.length; i++) {
      const char=text[i];
      if(state==="quoted" && char==='"') {
        if(text[i+1]==='"') { field+='"'; i++; }
        else state="closed";
      } else if(char==="\n" || char==="\r") {
        if(char==="\r" && text[i+1]==="\n") i++;
        line++;
        if(state==="quoted") field+="\n";
        else {
          pushField();
          if(cells.length>1 || cells[0]) records.push({line:start,cells});
          cells=[]; start=line;
        }
      } else if(state==="quoted") field+=char;
      else if(char===",") pushField();
      else if(state==="closed") {
        if(char!==" " && char!=="\t") return {records,error:{line,level:"error",message:"引号结束后须使用逗号或换行。"}};
      } else if(char==='"') {
        if(field) return {records,error:{line,level:"error",message:"含引号的字段须使用成对的 CSV 引号。"}};
        state="quoted";
      } else field+=char;
    }
    if(state==="quoted") return {records,error:{line:start,level:"error",message:"字段的 CSV 引号未闭合。"}};
    if(field || cells.length || state==="closed") {
      pushField();
      if(cells.length>1 || cells[0]) records.push({line:start,cells});
    }
    return {records};
  }

  function inspect(type,raw,options={}) {
    const {records,error}=parseCSV(raw);
    const issues=error?[error]:[];
    const flag=(line,message,level="error")=>issues.push({line,level,message});
    if(!Object.hasOwn(schemas,type)) return {headers:[],rows:[],issues:[{line:1,level:"error",message:"无法识别表类型。"}]};
    if(!records.length) {
      flag(1,"没有表头。");
      return {headers:[],rows:[],issues};
    }
    const head=records.shift(),headers=head.cells;
    if(headers.includes("")) flag(head.line,"表头存在空列名。");
    if(new Set(headers).size!==headers.length) flag(head.line,"表头存在重复列名。");
    const missing=schemas[type].required.filter(key=>!headers.includes(key));
    if(missing.length) flag(head.line,"缺少列："+missing.join("、")+"。");
    if(!records.length) flag(head.line,"表头后没有数据。");
    const rows=[];
    for(const record of records) {
      if(record.cells.length!==headers.length) flag(record.line,"本行的字段数与表头不同。");
      const values=Object.fromEntries(headers.map((h,i)=>[h,record.cells[i] ?? ""]));
      rows.push({line:record.line,values});
    }
    if(missing.length) return {headers,rows,issues};

    const seen=new Map(), refs=new Map(), splits=new Map(), grouped=new Map(), units=new Map();
    const number=(raw,line,key,{optional=false,min=null,positive=false}={})=>{
      if(!raw && optional) return;
      if(!raw || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw) || !Number.isFinite(Number(raw))) {
        flag(line,key+" 须是有限数字。");
      } else if((min!==null && Number(raw)<min) || (positive && Number(raw)<=0)) {
        flag(line,key+(positive?" 须大于零。":" 须大于或等于 "+min+"。"));
      }
    };
    const required=(row,line,keys)=>{
      for(const key of keys) if(!row[key]) flag(line,key+" 不能为空。");
    };
    const allowed=(key,value,choices,line)=>{
      if(!choices.includes(value)) flag(line,key+" 允许："+choices.join("、")+"。");
    };
    const unique=(key,line,label,level="error")=>{
      if(seen.has(key)) flag(line,label+" 重复。首次出现于第 "+seen.get(key)+" 行。",level);
      else seen.set(key,line);
    };
    const consistent=(key,value,line,label,map=refs,level="error")=>{
      if(!map.has(key)) map.set(key,{value,line});
      else if(map.get(key).value!==value) flag(line,label+" 与第 "+map.get(key).line+" 行冲突。",level);
    };
    const group=(key,value)=>{
      if(!grouped.has(key)) grouped.set(key,new Set());
      grouped.get(key).add(value);
    };
    const numericFields=(row,line,keys)=>keys.forEach(key=>number(row[key],line,key));
    for(const {line,values:r} of rows) {
      if(["single","four","predictions","generalization"].includes(type) && headers.includes("unit")) {
        required(r,line,["unit"]);
        consistent("unit",r.unit,line,"单位 unit",units);
      }
      if(type==="single" || type==="four") {
        required(r,line,["batch","sample_id"]);
        allowed("condition",r.condition,conditions[type],line);
        number(r.value,line,"value");
        group(r.batch,r.condition);
        const sample=JSON.stringify([r.batch,r.condition,r.sample_id]);
        if(r.technical_id) unique(sample+"/"+r.technical_id,line,"一次技术记录");
        else unique(sample,line,"同批同条件样本，按技术重复求均值","warning");
      } else if(type==="ranking") {
        required(r,line,["candidate_id"]);
        unique(r.candidate_id,line,"候选编号");
        numericFields(r,line,["baseline_score","model_score"]);
        allowed("status",r.status,statuses,line);
        if(r.status==="measured") allowed("measured_pass",r.measured_pass,["0","1"],line);
        else if(r.measured_pass) flag(line,"状态未实测时 measured_pass 应留空。");
        for(const key of ["baseline_minutes","model_minutes","baseline_cost","model_cost"]) number(r[key],line,key,{optional:true,min:0});
        for(const key of ["baseline_wall_minutes","model_wall_minutes"]) if(r[key]) {
          number(r[key],line,key,{min:0});
          consistent(key,Number(r[key]),line,key+" 是同次比较的实测总耗时");
        }
        if(r.baseline_cost || r.model_cost) {
          required(r,line,["cost_unit"]);
          consistent("cost_unit",r.cost_unit,line,"成本单位",units);
        }
      } else if(type==="predictions") {
        required(r,line,["case","source_group","feature","version"]);
        unique(JSON.stringify([r.case,r.feature]),line,"case 和 feature 配对");
        consistent("version",r.version,line,"模型版本");
        consistent(r.case,r.source_group,line,"同一 case 的来源组",splits);
        number(r.observed,line,"observed",{optional:true});
        numericFields(r,line,["baseline","predicted"]);
        const allowedLabels={source_kind:["local","demo"],measurement_kind:["absolute","change"],outside_training_range:["0","1"],
          assessment_status:["descriptive","reused_holdout","insufficient_batches","outside_training_range"]};
        for (const [key,choices] of Object.entries(allowedLabels)) {
          if (r[key]) allowed(key,r[key],choices,line);
          if (key!=="outside_training_range" && headers.includes(key)) consistent(key,r[key],line,key);
        }
        for(const key of ["observed_unit","baseline_unit","predicted_unit"]) if(headers.includes(key)) {
          required(r,line,[key]);
          consistent("unit",r[key],line,key,units);
        }
      } else if(type==="production") {
        required(r,line,["product","scope","batch"]);
        if(headers.includes("process")) required(r,line,["process"]);
        consistent("process",JSON.stringify([r.product,r.scope,r.process]),line,"产品、体系或过程");
        allowed("split",r.split,["train","test"],line);
        consistent(r.batch,r.split,line,"同一批次的分区",splits);
        group(r.split,r.batch);
        if(r.record_id) unique(r.record_id,line,"产出记录编号");
        else unique(JSON.stringify(r),line,"完全相同的产出记录");
        number(r.product_g,line,"product_g",{min:0});
        for(const key of ["volume_l","input_g","hours"]) number(r[key],line,key,{positive:true});
        number(r.predicted_yield,line,"predicted_yield",{optional:r.split!=="test",min:0});
        for(const [key,unit] of Object.entries({product_unit:"g",input_unit:"g",volume_unit:"L",hours_unit:"h",yield_unit:"g/g"})) {
          if(headers.includes(key) && r[key]!==unit) flag(line,key+" 应为 "+unit+"。请先转换。");
        }
      } else if(type==="evidence") {
        required(r,line,["record_id","subject","scope","note"]);
        unique(r.record_id,line,"证据编号");
        allowed("status",r.status,evidenceKeys,line);
        if(r.source_url) {
          try {
            const address=new URL(r.source_url);
            if(address.protocol!=="https:" || !address.hostname || address.username || address.password) throw new Error();
          } catch { flag(line,"source_url 须为无凭据的 HTTPS 链接。"); }
        } else if(r.status!=="gap") flag(line,"缺少来源链接。待查可用 gap 并留空。");
      } else if(type==="generalization") {
        required(r,line,["candidate","group","batch"]);
        numericFields(r,line,["observed","predicted","baseline"]);
        allowed("partition",r.partition,partitionKeys,line);
        unique(JSON.stringify([r.candidate,r.group,r.batch]),line,"候选、来源组和批次组合");
        consistent("group/"+r.group,r.partition,line,"来源组 "+r.group+" 的分区",splits);
        consistent("batch/"+r.batch,r.partition,line,"批次 "+r.batch+" 的分区",splits);
        consistent("candidate/"+r.candidate,r.partition,line,"候选 "+r.candidate+" 跨分区，存在身份泄漏风险",splits);
        if(r.model_version) consistent("model_version",r.model_version,line,"模型版本");
        group(r.partition,r.group);
      }
    }
    if(type==="single" || type==="four") {
      for(const [batch,present] of grouped) {
        const absent=conditions[type].filter(key=>!present.has(key));
        if(absent.length) flag(rows.find(row=>row.values.batch===batch).line,"批次 "+batch+" 缺少条件 "+absent.join("、")+"。",type==="four"?"warning":"error");
      }
      if(grouped.size<2 && rows.length) flag(rows[0].line,"仅有一个批次，不能估计批间差异。",type==="four"?"warning":"error");
      if(!headers.includes("unit")) flag(head.line,"表中未声明 unit，须人工核对同一尺度。","warning");
    }
    if(type==="predictions" && !rows.some(row=>row.values.observed)) flag(head.line,"没有带实测值的配对项。");
    if(type==="predictions" && units.size===0) flag(head.line,"表中未声明单位，须人工核对预测与实测为同一尺度。","warning");
    if(type==="production" && !["train","test"].every(key=>grouped.has(key))) flag(head.line,"缺少训练或留出测试批次，可汇总产出，无法比对模型。","warning");
    if(type==="generalization" && !partitionKeys.every(key=>grouped.has(key))) flag(head.line,"没有完整的训练、验证和留出测试分区，无法判断泛化。","warning");
    if(type==="ranking" && !rows.some(row=>row.values.validation_batch)) flag(head.line,"未声明 validation_batch，无法用独立批次核对收益。","warning");
    return {headers,rows,issues};
  }

  const mean=values=>values.reduce((sum,value)=>sum+value/values.length,0);
  function format(value) {
    if(value===null || value===undefined) return "未评估";
    if(!Number.isFinite(value)) throw new Error("结果超出数值范围，请检查量纲或异常值。");
    return Number(value.toPrecision(6)).toString();
  }
  const rate=value=>value==null?"未评估":format(value*100)+"%";
  const metric=(label,value,note)=>({label,value,...(note?{note}:{})});
  const table=(headers,rows)=>({headers,rows});
  function groups(rows,key) {
    const output=new Map();
    for(const row of rows) {
      const value=key(row);
      if(!output.has(value)) output.set(value,[]);
      output.get(value).push(row);
    }
    return output;
  }
  function quantile(values,p) {
    const sorted=values.slice().sort((a,b)=>a-b);
    const i=p*(sorted.length-1), lo=Math.floor(i), hi=Math.ceil(i);
    return sorted[lo]*(hi-i)+(hi===lo?sorted[hi]:sorted[hi]*(i-lo));
  }
  function randomWithSeed(seed) {
    let state=seed>>>0;
    return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/2**32;};
  }
  function draws(values,count,fn,seed=42) {
    const rand=randomWithSeed(seed);
    return Array.from({length:count},()=>fn(Array.from({length:values.length},()=>values[Math.floor(rand()*values.length)])));
  }
  function valueOption(options,key,initial,lower=null) {
    const raw=options[key];
    const value=raw===undefined || raw===null || raw===""?initial:Number(raw);
    if(!Number.isFinite(value) || (lower!==null && value<lower)) throw new Error(key+" 的设定值无效。");
    return value;
  }
  function analyzeReporter(type,rows,options) {
    const design=conditions[type], n=design.length, controls=design.slice(0,-1);
    const complete=Array.from(groups(rows,r=>r.batch).values()).filter(batch=>design.every(condition=>batch.some(row=>row.condition===condition))).map(batch=>design.map(condition=>{
      const samples=groups(batch.filter(r=>r.condition===condition),r=>r.sample_id);
      return mean(Array.from(samples.values(),readings=>mean(readings.map(r=>Number(r.value)))));
    }));
    if(options.descriptiveOnly || complete.length<2) {
      return {sections:[],warnings:["当前报告展示批次覆盖与原始读数。缺少合格的独立批次、来源或可比口径时，不做合并验收。"]};
    }
    const estimate=Array.from({length:n},(_,i)=>mean(complete.map(row=>row[i])));
    const repeats=draws(complete,4000,sample=>Array.from({length:n},(_,i)=>mean(sample.map(x=>x[i]))));
    const effect=valueOption(options,"effect",0.4,0), ceiling=valueOption(options,"ceiling",1.4);
    const tail=.05/(2*controls.length);
    const checks=controls.map((condition,i)=>{
      const difference=estimate[n-1]-estimate[i];
      const lo=quantile(repeats.map(row=>row[n-1]-row[i]),tail);
      const hi=quantile(repeats.map(row=>row[i]),1-tail);
      return {condition,difference,lo,hi,passed:lo>effect && hi<=ceiling};
    });
    return {
      sections:[
        {title:"功能读出验收",metrics:[
          metric("批次数",complete.length),metric("读数",rows.length),metric("检查结果",checks.every(row=>row.passed)?"达到设定判据":"未达到全部判据"),
          metric("预设最小效应",effect),metric("背景上限",ceiling),
        ],table:table(["背景状态","相对激活状态的差","效应下限","背景上限估计","通过"],checks.map(r=>[r.condition,format(r.difference),format(r.lo),format(r.hi),r.passed?"是":"否"]))},
        {title:"各状态批次等权均值",table:table(["条件","均值"],design.map(( c,i )=>[c,format(estimate[i])] ))},
      ],warnings:["同一样本的技术读数先聚合，完整批次成对重采样。网页以固定随机种子做 4,000 次重采样并对单侧区间作 Bonferroni 调整。","门槛判断以独立批次定义可靠为前提。批次数少时区间只作探索；模拟案例只说明计算。"],
    };
  }

  function rankingStats(pool,which,k) {
    const selected=pool.slice().sort((a,b)=>Number(b[which+"_score"])-Number(a[which+"_score"]) ||
      (a.candidate_id<b.candidate_id?-1:a.candidate_id>b.candidate_id?1:0)).slice(0,k);
    const known=selected.filter(r=>r.status==="measured");
    const passed=known.filter(r=>r.measured_pass==="1").length;
    const missing=selected.length-known.length;
    return {selected,known:known.length,passed,missing,k:selected.length};
  }
  function rankingResources(stats,method,key) {
    const values=stats.selected.map(row=>row[method+"_"+key]).filter(value=>value!==undefined && value!=="").map(Number);
    return {observed:values.length,total:values.reduce((a,b)=>a+b,0)};
  }
  function analyzeRanking(rows,options) {
    const k=valueOption(options,"topK",Math.min(5,rows.length),1);
    if(!Number.isInteger(k) || k>rows.length) throw new Error("前 k 名须为不大于候选池大小的正整数。");
    const baseline=rankingStats(rows,"baseline",k), model=rankingStats(rows,"model",k);
    const modelIDs=new Set(model.selected.map(r=>r.candidate_id));
    const common=new Set(baseline.selected.map(r=>r.candidate_id).filter(id=>modelIDs.has(id)));
    const uniqueSelected=stats=>stats.selected.filter(r=>!common.has(r.candidate_id));
    const count=(list,match)=>list.filter(match).length;
    const uniquePass=stats=>count(uniqueSelected(stats),r=>r.measured_pass==="1");
    const uniqueMissing=stats=>count(uniqueSelected(stats),r=>r.status!=="measured");
    const delta=uniquePass(model)-uniquePass(baseline), lo=delta-uniqueMissing(baseline), hi=delta+uniqueMissing(model);
    const budget=(stats,method)=>{
      const hours=rankingResources(stats,method,"minutes"), costs=rankingResources(stats,method,"cost");
      const unit=rows.find(r=>r.cost_unit)?.cost_unit || "";
      const wall=rows.find(r=>r[method+"_wall_minutes"])?.[method+"_wall_minutes"];
      return [
        stats.known+"/"+k, stats.passed, rate(stats.known?stats.passed/stats.known:null),count(stats.selected,r=>r.status==="pending"),
        count(stats.selected,r=>r.status==="failed"),count(stats.selected,r=>r.status==="timeout"),
        rate(stats.passed/k)+" 至 "+rate((stats.passed+stats.missing)/k),
        wall?format(Number(wall))+" min":"未登记",
        hours.observed===k?format(hours.total)+" min":"未齐（"+hours.observed+"/"+k+"）",
        costs.observed===k?format(costs.total)+" "+unit:"未齐（"+costs.observed+"/"+k+"）",
        costs.observed===k && stats.missing===0 && stats.passed>0?format(costs.total/stats.passed)+" "+unit:"未评估",
      ];
    };
    const validation=Array.from(groups(rows.filter(r=>r.validation_batch),r=>r.validation_batch));
    const resultsByBatch=validation.map(([id,group])=>{
      if(group.length<k) return [id,group.length,"名额不足","名额不足","未评估"];
      const b=rankingStats(group,"baseline",k),m=rankingStats(group,"model",k);
      const bIDs=new Set(b.selected.map(r=>r.candidate_id)), mIDs=new Set(m.selected.map(r=>r.candidate_id));
      const bOnly=b.selected.filter(r=>!mIDs.has(r.candidate_id)), mOnly=m.selected.filter(r=>!bIDs.has(r.candidate_id));
      const difference=count(mOnly,r=>r.measured_pass==="1")-count(bOnly,r=>r.measured_pass==="1");
      const lo=difference-count(bOnly,r=>r.status!=="measured"), hi=difference+count(mOnly,r=>r.status!=="measured");
      return [id,group.length,b.passed+"/"+b.known,m.passed+"/"+m.known,rate(lo/k)+" 至 "+rate(hi/k)];
    });
    const comparable=validation.filter(([,pool])=>pool.length>=k).length;
    return {
      sections:[
        {title:"同预算排序",metrics:[metric("共同候选池",rows.length),metric("每种方法名额",k),metric("共同入选",common.size),metric("模型达标率增量的缺测界",rate(lo/k)+" 至 "+rate(hi/k))],
          table:table(["方法","已测/名额","达标数","已测达标率","待测","失败","超时","全名额达标率界","流程实测总耗时","累计记录耗时","总记录成本","每个达标成本"],[
            ["简单规则",...budget(baseline,"baseline")],["模型",...budget(model,"model")],
          ])},
        {title:"按验证批次独立分配等额名额",table:table(["批次","候选数","简单规则 达标/已测","模型 达标/已测","模型达标率增量的缺测界"],resultsByBatch)},
      ],warnings:[
        "上下界反映缺测结果可能改变的范围。共同候选在两方法差值中抵消。",
        "累计耗时为前 k 项记录分钟数；流程总耗时采用已填墙钟数据。成本缺失时不估算，当已测数不足或没有达标时不推算单个达标成本。",
        comparable<2?"可比较的验证批次少于两个，尚无法核证独立批次收益。":"每个验证批次用同样的 k 独立排序，留出是否真实独立需按原始记录核对。",
      ],
    };
  }

  const absError=(r,key)=>Math.abs(Number(r[key])-Number(r.observed));
  function analyzePredictions(rows,options) {
    const pairs=rows.filter(r=>r.observed!=="");
    const measureDirections=rows[0].measurement_kind!=="absolute";
    const band=measureDirections?valueOption(options,"neutralBand",0,0):0;
    const sign=x=>Number(x)>band?1:Number(x)<-band?-1:0;
    const summaries=Array.from(groups(pairs,r=>r.source_group),([group,list])=>({
      group,n:list.length,baseline:mean(list.map(r=>absError(r,"baseline"))),model:mean(list.map(r=>absError(r,"predicted"))),
      baseDirection:mean(list.map(r=>+(sign(r.baseline)===sign(r.observed)))),
      modelDirection:mean(list.map(r=>+(sign(r.predicted)===sign(r.observed)))),
    }));
    const outOfRange=pairs.filter(record=>record.outside_training_range==="1").length;
    const warnings=["预测、简单基线和实测必须是同一量纲。组间是否独立或与训练重叠由来源明细核证。"];
    if (!measureDirections) warnings.push("当前记录为绝对值，按误差评价，并保留各来源组的实测配对数量。");
    if (outOfRange) warnings.push(`${outOfRange} 条配对位于至少一个训练特征的范围之外，误差属于探索性结果。`);
    if (rows[0].assessment_status==="reused_holdout") warnings.push("此次输入与已记录的留出文件或留出批次重合，误差仅供复查。");
    if (rows[0].assessment_status==="insufficient_batches") warnings.push("留出批次不足，误差仅用于探索。");
    return {sections:[{title:"配对误差，来源组等权",metrics:[
      metric("模型版本",rows[0].version),metric("有效配对",pairs.length),metric("缺实测",rows.length-pairs.length),metric("来源组数",summaries.length),
      metric("简单基线 MAE",format(mean(summaries.map(g=>g.baseline)))),metric("模型 MAE",format(mean(summaries.map(g=>g.model)))),
    ],table:table(["来源组","有效配对","基线 MAE","模型 MAE",...(measureDirections?["基线方向命中","模型方向命中"]:[])],summaries.map(g=>[
      g.group,g.n,format(g.baseline),format(g.model),...(measureDirections?[rate(g.baseDirection),rate(g.modelDirection)]:[]),
    ]))}],warnings};
  }
  function analyzeProduction(rows) {
    const batches=Array.from(groups(rows,r=>r.batch),([name,measurements])=>{
      const sum=key=>measurements.reduce((a,b)=>a+Number(b[key]),0);
      const produced=sum("product_g"), input=sum("input_g"), volume=sum("volume_l");
      const volumeHours=measurements.reduce((sum,r)=>sum+Number(r.volume_l)*Number(r.hours),0);
      const split=measurements[0].split;
      return {name,split,titer:produced/volume,yield:produced/input,intensity:produced/volumeHours,
        prediction:split==="test"?measurements.reduce((a,r)=>a+Number(r.predicted_yield)*(Number(r.input_g)/input),0):null};
    });
    const train=batches.filter(row=>row.split==="train"), test=batches.filter(row=>row.split==="test");
    const median=train.length?quantile(train.map(r=>r.yield),.5):null;
    const baselineMAE=train.length && test.length?mean(test.map(r=>Math.abs(r.yield-median))):null;
    const modelMAE=train.length && test.length?mean(test.map(r=>Math.abs(r.yield-r.prediction))):null;
    return {sections:[{title:"产出与留出预测核查",metrics:[
      metric("产品",rows[0].product),metric("适用体系",[rows[0].scope,rows[0].process].filter(Boolean).join(" · ")),
      metric("训练批次",train.length),metric("留出测试批次",test.length),metric("历史中位产率 g/g",format(median)),
      metric("历史中位数基线 MAE g/g",format(baselineMAE)),metric("给定预测 MAE g/g",format(modelMAE)),
    ],table:table(["批次","分区","滴度 g/L","产率 g/g","体积生产强度 g/(L·h)","导入预测 g/g"],batches.map(r=>[
      r.name,partitionNames[r.split],format(r.titer),format(r.yield),format(r.intensity),format(r.prediction),
    ]))}],warnings:["同一记录口径下的训练批次计算历史中位数。留出测试批次等权，批内预报按投入加权。",
      test.length<3?"少于三个独立留出批次，结果只作描述性比较。":"适用范围仍限于导入的产品、宿主体系和过程。需独立核查训练来源与测量口径。"]};
  }
  const comparisonFields=["cell_background_id","perturbation_protocol_id","timepoint_hours","readout_assay_type","endpoint_class","unit"];
  const quadFields=["variant_id","input_a_node","input_b_node",...comparisonFields];
  const absentValue=/^(?:undeclared|unknown|unspecified|unitless\?|n\/a|na|null|none|未声明|未填写|未知|不详|待核|—|-)$/i;
  function declared(value) { return typeof value==="string" && value.trim()!=="" && !absentValue.test(value.trim()); }
  function knownUnit(value) { return declared(value); }
  function synthetic(kind) { return /^(?:demo|synthetic_mock|synthetic|simulated|simulated_data|mock)$/i.test(kind||""); }
  function declaredTaint(row){
    return Boolean(row.taint_flags && !/^\s*\[\s*\]\s*$/.test(row.taint_flags)) || synthetic(row.data_origin);
  }
  function proxyMismatch(row){
    return /^(?:survival|death)$/i.test(row.endpoint_class||"") && /(?:\bMTT\b|\bMTS\b|celltiter[-_\s]*glo|metabolic|transcriptional[_ -]*reporter)/i.test(row.readout_assay_type||"");
  }
  function sameContext(rows,key) {
    const first=rows[0]?.[key];
    if(!declared(first)) return false;
    if(key==="timepoint_hours" && (!Number.isFinite(Number(first)) || Number(first)<0)) return false;
    return rows.every(row=>row[key]===first);
  }

  // Compare the measured columns, so renaming a fixture, adding metadata or changing row order preserves its origin.
  function matchesFixture(type, records, rawFixture) {
    if(!rawFixture || !schemas[type]) return false;
    const reference=parseCSV(rawFixture).records;
    const header=reference.shift()?.cells||[];
    if(records.length!==reference.length) return false;
    const keys=schemas[type].required;
    const indices=keys.map(key=>header.indexOf(key));
    if(indices.includes(-1)) return false;
    const counts=new Map();
    const signature=values=>JSON.stringify(values.map((v,i)=>
      (type==="four" || type==="single") && keys[i]==="value" && v && Number.isFinite(Number(v)) ? Number(v):v));
    for(const row of reference) {
      const key=signature(indices.map(index=>row.cells[index]));
      counts.set(key,(counts.get(key)||0)+1);
    }
    return records.every(({values})=>{
      const key=signature(keys.map(name=>values[name]));
      const n=counts.get(key)||0;
      if(!n) return false;
      counts.set(key,n-1);
      return true;
    });
  }

  function quadReport(rows, {demo=false,sourceHash=null,knownNodeKeys}={}) {
    const flags=new Set();
    const batches=groups(rows,r=>r.batch);
    const design=conditions.four;
    const independent=new Set(), complete=[];
    const cells=Object.fromEntries(design.map(state=>{
      const group=rows.filter(r=>r.condition===state);
      const samples=new Set(group.map(r=>JSON.stringify([r.batch,r.sample_id])));
      return [state,{n_samples:samples.size,n_batches:new Set(group.map(r=>r.batch)).size,
        unit:sameContext(group,"unit")?group[0].unit:"UNDECLARED"}];
    }));
    let duplicateIndependent=false, inconsistentIndependent=false;
    for(const [batch,items] of batches){
      if(!design.every(state=>items.some(r=>r.condition===state))) continue;
      complete.push(batch);
      if(items.some(r=>declared(r.independent_batch_id)) && !sameContext(items,"independent_batch_id")) inconsistentIndependent=true;
      if(sameContext(items,"independent_batch_id")){
        if(independent.has(items[0].independent_batch_id)) duplicateIndependent=true;
        independent.add(items[0].independent_batch_id);
      }
    }
    if(rows.some(declaredTaint)) flags.add("SOURCE_TAINT");
    if(rows.some(proxyMismatch)) flags.add("PROXY_ENDPOINT_MISMATCH");
    if(rows.some(r=>![r.batch,r.sample_id].every(declared) || !design.includes(r.condition) ||
        !declared(r.value) || !Number.isFinite(Number(r.value)))) flags.add("INVALID_MEASUREMENT");
    if(demo || rows.some(r=>synthetic(r.source_kind) || synthetic(r.data_origin))) flags.add("SIMULATED_DATA");
    else if(!rows.every(r=>r.source_kind==="measured")) flags.add("UNVERIFIED_ORIGIN");
    if(!/^[a-f\d]{64}$/i.test(sourceHash||"")) flags.add("MISSING_SOURCE_HASH");
    if(!sameContext(rows,"unit")) flags.add("UNDECLARED_OR_MIXED_UNIT");
    if(design.some(state=>!cells[state].n_samples)) flags.add("INCOMPLETE_QUAD_STATE");
    if(!complete.length) flags.add("NO_SAME_BATCH_QUAD");
    if(complete.length<batches.size) flags.add("PARTIAL_BATCHES");
    if(duplicateIndependent || inconsistentIndependent) flags.add("INDEPENDENCE_CONFLICT");
    const missing=quadFields.filter(key=>!sameContext(rows,key));
    if(missing.some(key=>key!=="unit")) flags.add("MISSING_OR_MIXED_CONTEXT");
    if(!knownNodeKeys || rows.some(r=>r.input_a_node===r.input_b_node || !knownNodeKeys.has(r.input_a_node) || !knownNodeKeys.has(r.input_b_node))) flags.add("UNRESOLVED_GRAPH_NODES");
    const publishable=rows.length>0 && !flags.size;
    const reps=duplicateIndependent || inconsistentIndependent ? 0 : Math.max(0,independent.size-1);
    return {schema:"workbench.quad-state-validation/v1",cells,batch_completeness:{total_batches:batches.size,
      same_batch_all_4_states_count:complete.length,independent_replicated_batches:reps},
      source_sha256:sourceHash,context:Object.fromEntries(quadFields.filter(key=>sameContext(rows,key)).map(key=>[key,rows[0][key]])),
      missing_or_mixed_fields:missing,taint_flags:[...flags],publishable_as_evidence:publishable,
      evidence_tier:publishable?(reps>0?"L1":"L2"):flags.has("SIMULATED_DATA")?"L5":null};
  }

  function evidenceLink(row) {
    const rawKind=row.status==="gap"?"":row.status==="inferred" && row.source_kind!=="prediction"?"interpretation":(row.source_kind || "");
    let tier=null;
    const taint=[];
    const validPanel=/\bFig(?:ure)?\.?\s*S?\d+\s*[a-z]\b|图\s*S?\d+\s*[A-Za-z]\b/i.test(row.figure_panel||"") &&
      !/待核|未核|未定位|unverified/i.test(row.figure_panel||"");
    if(declaredTaint(row) || proxyMismatch(row)){
      taint.push(declaredTaint(row)?"SOURCE_TAINT":"PROXY_ENDPOINT_MISMATCH");
    } else if(synthetic(rawKind) || rawKind==="interpretation"){
      tier="L5";taint.push(synthetic(rawKind)?"SIMULATED_DATA":"INTERPRETATION");
    } else if(rawKind==="prediction" && declared(row.model_version) && declared(row.uncertainty)) tier="L4";
    else if(rawKind==="literature_panel" && validPanel && /^10\.\d{4,9}\/\S+$/i.test(row.doi||"") && /^https:\/\//.test(row.source_url||"")) tier="L3";
    else if(rawKind==="measured" && /^[a-f\d]{64}$/i.test(row.artifact_sha256||"") && [row.sample_id,row.batch,row.unit].every(declared)) tier="L2";
    return {schema:"workbench.evidence-link/v1",link_id:row.record_id,source_kind:rawKind,evidence_tier:tier,taint_flags:taint,
      figure_panel:row.figure_panel||null,doi:row.doi||null,source_url:row.source_url||null,source_sha256:row.artifact_sha256||null,
      canonical_entity:Object.fromEntries(["entity_id","species","variant","ptm_state"].map(key=>[key,row[key]||""])),
      comparability_key:Object.fromEntries(comparisonFields.map(key=>[key,row[key]||""])),direction_claim:row.direction_claim||null,
      interval:["ci95_low","ci95_high","decision_threshold"].every(k=>declared(row[k])&&Number.isFinite(Number(row[k]))) &&
        Number(row.ci95_low)<=Number(row.ci95_high) ? {lo:Number(row.ci95_low),hi:Number(row.ci95_high),threshold:Number(row.decision_threshold)}:null,
      conflict_partner_ids:[]};
  }

  function compareLinks(a,b) {
    const comparableTier=link=>["L1","L2","L3"].includes(link.evidence_tier);
    if(!a?.evidence_tier || !b?.evidence_tier) return {verdict:"MISSING",reason:"至少一项缺少可分级的来源"};
    if(!comparableTier(a)||!comparableTier(b)) return {verdict:"SIDE_BY_SIDE_ONLY",reason:"含预测、解释或模拟条目"};
    const same=(left,right,fields)=>fields.every(key=>declared(left[key]) && left[key]===right[key]);
    if(!same(a.canonical_entity,b.canonical_entity,["entity_id","species","variant","ptm_state"]) ||
        !/^(?:HGNC:\d+|UniProt(?:KB)?:[A-Z0-9]+(?:-\d+)?)$/i.test(a.canonical_entity.entity_id))
      return {verdict:"SIDE_BY_SIDE_ONLY",reason:"实体标识、物种、变体或修饰状态未对齐"};
    if(!same(a.comparability_key,b.comparability_key,comparisonFields) ||
       !Number.isFinite(Number(a.comparability_key.timepoint_hours)) || Number(a.comparability_key.timepoint_hours)<0)
      return {verdict:"SIDE_BY_SIDE_ONLY",reason:"细胞、外加条件、时间、测量方法、终点或单位未对齐"};
    const directions=new Set([a.direction_claim,b.direction_claim]);
    if(directions.has("INCREASE") && directions.has("DECREASE")) return {verdict:"CONFLICT",reason:"同一实体和测量口径下，登记方向相反"};
    if(a.evidence_tier==="L3" || b.evidence_tier==="L3") return {verdict:"SIDE_BY_SIDE_ONLY",reason:"原文图版可作同口径对读，合并定量需对应实测表"};
    const first=a.interval,second=b.interval;
    if(first && second && first.threshold===second.threshold &&
       ((first.hi<first.threshold && second.lo>first.threshold)||(second.hi<first.threshold && first.lo>first.threshold)))
      return {verdict:"CONFLICT",reason:"两个实测 95% 区间落在同一预设阈值的两侧"};
    return {verdict:"COMPARABLE",reason:"实测来源与比较口径齐全，可进入人工复核"};
  }

  function analyzeEvidence(rows) {
    const links=rows.map(evidenceLink);
    const byId=new Map(links.map(link=>[link.link_id,link]));
    const comparisons=[], seen=new Set();
    for(const row of rows) {
      if(!row.compare_with) continue;
      const key=JSON.stringify([row.record_id,row.compare_with].sort());
      if(seen.has(key)) continue;
      seen.add(key);
      const left=byId.get(row.record_id),right=byId.get(row.compare_with);
      const decision=row.record_id===row.compare_with || !right ? {verdict:"MISSING",reason:"请指定本表中另一条有效记录"} : compareLinks(left,right);
      if(decision.verdict==="CONFLICT"){
        left.conflict_partner_ids.push(right.link_id);
        right.conflict_partner_ids.push(left.link_id);
      }
      comparisons.push({left:row.record_id,right:row.compare_with,...decision});
    }
    const labels={COMPARABLE:"可比",CONFLICT:"冲突",MISSING:"缺证",SIDE_BY_SIDE_ONLY:"仅并排阅读"};
    return {evidence_links:links,comparisons,sections:[{title:"证据与来源登记",metrics:[
      metric("总记录",rows.length),metric("待查和推断记录",rows.filter(r=>["gap","inferred"].includes(r.status)).length),
    ],table:table(["编号","主张","范围","登记状态","来源层级","来源","说明"],rows.map((r,i)=>[r.record_id,r.subject,r.scope,evidenceLevels[r.status],links[i].evidence_tier||"待补来源",r.source_url||"待核",r.note]))},
      ...(comparisons.length?[{title:"指定记录的口径核对",table:table(["记录 A","记录 B","判定","依据"],comparisons.map(pair=>[pair.left,pair.right,labels[pair.verdict],pair.reason]))}]:[])],
    warnings:["报告核查字段与链接格式。文献的可达性、主张是否成立及适用范围需要依原文复核。"]};
  }
  function analyzeGeneralization(rows,options) {
    const gain=options.minimumGain===undefined?null:valueOption(options,"minimumGain",0,0);
    const cap=options.maeCap===undefined?null:valueOption(options,"maeCap",0,0);
    const partitions=partitionKeys.map(key=>{
      const examples=rows.filter(r=>r.partition===key);
      const scores=Array.from(groups(examples,r=>r.group),([name,items])=>({
        name, baseline:mean(items.map(r=>absError(r,"baseline"))), model:mean(items.map(r=>absError(r,"predicted"))),
      }));
      return {key,scores,n:examples.length, baseline:scores.length?mean(scores.map(g=>g.baseline)):null, model:scores.length?mean(scores.map(g=>g.model)):null};
    });
    const [train,validation,test]=partitions;
    const complete=partitions.every(part=>part.scores.length>=3);
    const differences=test.scores.map(g=>g.baseline-g.model);
    const interval=complete?draws(differences,4000,mean):[];
    const lower=interval.length?quantile(interval,.025):null,upper=interval.length?quantile(interval,.975):null;
    const trainGain=train.baseline==null?null:train.baseline-train.model;
    const targetGain=test.baseline==null?null:test.baseline-test.model;
    let pattern="证据不足，保留描述性结果";
    if(complete && gain===null) {
      pattern="探索性比较，尚未登记最小改善量";
    } else if(complete) {
      if(trainGain>gain && upper<=gain) pattern="训练集有收益，留出未达门槛";
      else if(partitions.every(p=>p.baseline-p.model<=gain)) pattern="三分区的收益均未超过门槛";
      else if(lower>gain) pattern="留出测试超出预设收益门槛";
      else pattern="留出结果不确定";
    }
    return {
      sections:[{title:"训练、验证与留出表现",metrics:[
        metric("数据单位",rows[0].unit),metric("最小 MAE 减少量",gain===null?"未预设":gain),metric("当前判断",pattern),
        metric("可接受的模型 MAE 上限",cap===null?"未预设":cap),
        metric("留出 MAE 改善值",format(targetGain)),metric("留出组重采样近似 95% 区间",lower===null?"证据不足":format(lower)+" 至 "+format(upper)),
        metric("测试－训练的模型 MAE",test.model===null||train.model===null?"未评估":format(test.model-train.model)),
      ],table:table(["分区","行数","来源组数","简单基线 MAE","模型 MAE","基线－模型","与误差上限比较"],partitions.map(p=>[
        partitionNames[p.key],p.n,p.scores.length,format(p.baseline),format(p.model),p.baseline===null?"未评估":format(p.baseline-p.model),
        cap===null || p.model===null?"未评估":p.model<=cap?"达预设上限要求":"高于预设上限",
      ]))}],warnings:[
        "每个来源组等权；至少三个来源组／分区才给探索性区间，三组不等于统计把握充足。模型与基线在同一组内配对重采样。",
        "训练强、外部弱可能来自过拟合、数据分布变化或泄漏。三分区均弱可能来自欠拟合、标签噪声、信号不足或基线过强。需要再核查。",
        "开发时用训练拟合、验证选模型，留出测试用于冻结决策后的最终核验。重复使用留出测试调参会失去其独立性。",
      ],
    };
  }

  function analyze(type,rows,options={}) {
    if(!rows.length) throw new Error("没有可分析的行。");
    const data=rows.map(row=>row.values);
    const analyses={ranking:analyzeRanking,predictions:analyzePredictions,production:analyzeProduction,
      evidence:analyzeEvidence,generalization:analyzeGeneralization};
    if(type==="four"){
      const audit=quadReport(data,options);
      const descriptiveOnly=!audit.publishable_as_evidence || !audit.batch_completeness.independent_replicated_batches;
      return {...analyzeReporter(type,data,{...options,descriptiveOnly}),quad_state_validation:audit};
    }
    const output=type==="single"?analyzeReporter(type,data,options):analyses[type](data,options);
    return output;
  }
  return Object.freeze({schemas,inspect,analyze,quadReport,evidenceLink,compareLinks,matchesFixture,knownUnit});
})();

