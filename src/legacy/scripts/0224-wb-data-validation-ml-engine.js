
/* Local numerical calibration. A run contains ridge parameters and the exact
 * training identities, to audit disjoint evaluation of two frozen runs. */
window.WorkbenchML = (() => {
  "use strict";
  const ENGINE_VERSION = "calibration-ridge-1";
  const MAX_ROWS = 4000;
  const MAX_FEATURES = 16;
  const MAX_ABS_VALUE = 1e9;
  const MIN_TRAIN_ROWS = 6;
  const MIN_BATCHES = 3;
  const LAMBDAS = Object.freeze([3, 1, .3, .1, .03, .01, .003, .001, .0001]);
  const FEATURE = /^feature_[A-Za-z0-9][A-Za-z0-9_]{0,47}$/;
  const ID = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,63}$/u;
  const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

  function fields(line, number) {
    const output = [];
    let cursor=0;
    while (cursor<=line.length) {
      if (line[cursor]==='"') {
        let value="", closed=false;
        cursor++;
        while (cursor<line.length) {
          const char=line[cursor++];
          if (char!=='"') value+=char;
          else if (line[cursor]==='"') { value+='"'; cursor++; }
          else { closed=true; break; }
        }
        if (!closed || (cursor<line.length && line[cursor]!==",")) {
          throw new Error("第 "+number+" 行的 CSV 引号无效。数值和编号每行必须完整。");
        }
        output.push(value.trim());
      } else {
        const comma=line.indexOf(",",cursor);
        const end=comma<0 ? line.length : comma;
        const value=line.slice(cursor,end).trim();
        if (value.includes('"')) throw new Error("第 "+number+" 行的 CSV 引号无效。");
        output.push(value);
        cursor=end;
      }
      if (cursor===line.length) break;
      cursor++;
    }
    return output;
  }

  function parse(raw) {
    if (typeof raw!=="string" || !raw.trim()) throw new Error("请提供 UTF-8 CSV。");
    if (raw.length>2_000_000) throw new Error("本地回归演示支持不超过 2,000,000 字符的 CSV。");
    const lines=raw.replace(/^\uFEFF/,"").split(/\r\n|[\r\n]/);
    const marked=lines.map((line,i)=>({line,number:i+1})).filter(x=>x.line.trim()!=="");
    const head=marked.shift();
    if (!head) throw new Error("CSV 缺少表头。");
    const headers=fields(head.line,head.number);
    const features=headers.slice(3);
    if (headers.slice(0,3).join(",")!=="id,batch,target" ||
        !features.length || features.length>MAX_FEATURES ||
        !features.every(name=>FEATURE.test(name)) || new Set(features).size!==features.length) {
      throw new Error("表头须依次为 id,batch,target，再加 1–"+MAX_FEATURES+" 个唯一的 feature_* 数值列。");
    }
    if (!marked.length || marked.length>MAX_ROWS) throw new Error("数据须为 1–"+MAX_ROWS+" 行。");
    const ids=new Set();
    const rows=marked.map(({line,number})=>{
      const [id,batch,...record]=fields(line,number);
      if (record.length!==1+features.length) throw new Error("第 "+number+" 行的字段数与表头不一致。");
      if (!ID.test(id) || !ID.test(batch)) throw new Error("第 "+number+" 行的 id 或 batch 无效，请用字母、数字、点、短线和下划线。");
      if (ids.has(id)) throw new Error("第 "+number+" 行重复出现 id "+id+"。");
      ids.add(id);
      const [target,...x]=record.map((value,index)=>{
        const numeric=Number(value);
        if (!NUMBER.test(value) || !Number.isFinite(numeric) || Math.abs(numeric)>MAX_ABS_VALUE) {
          throw new Error("第 "+number+" 行 "+headers[index+2]+" 需要绝对值不超过 1e9 的有限数字。");
        }
        return numeric;
      });
      return {id,batch,target,x};
    });
    return {features,rows};
  }

  function byBatch(rows) {
    const grouped=new Map();
    for (const row of rows) {
      if (!grouped.has(row.batch)) grouped.set(row.batch,[]);
      grouped.get(row.batch).push(row);
    }
    return grouped;
  }

  const mean=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
  function percentile(values,p) {
    const sorted=values.slice().sort((a,b)=>a-b);
    const index=(sorted.length-1)*p;
    const lo=Math.floor(index), weight=index-lo;
    return sorted[lo]+weight*(sorted[Math.ceil(index)]-sorted[lo]);
  }
  const median=values=>percentile(values,.5);

  function prepare(rows,width) {
    const columns=Array.from({length:width},(_,j)=>rows.map(row=>row.x[j]));
    const centers=columns.map(mean);
    const scales=columns.map((values,j)=>Math.sqrt(mean(values.map(value=>(value-centers[j])**2)))||1);
    const minimum=columns.map(values=>Math.min(...values));
    const maximum=columns.map(values=>Math.max(...values));
    const intercept=mean(rows.map(row=>row.target));
    const gram=Array.from({length:width},()=>Array(width).fill(0));
    const right=Array(width).fill(0);
    for (const row of rows) {
      const x=row.x.map((value,j)=>(value-centers[j])/scales[j]);
      const y=row.target-intercept;
      for (let i=0; i<width; i++) {
        right[i]+=x[i]*y/rows.length;
        for (let j=0; j<=i; j++) gram[i][j]+=x[i]*x[j]/rows.length;
      }
    }
    return {centers,scales,minimum,maximum,intercept,gram,right};
  }

  // Solve the regularized normal equations by Cholesky, using the Gram matrix
  // already computed for this training fold.
  function fit(prepared,lambda) {
    const {gram,right,centers,scales,minimum,maximum,intercept}=prepared;
    const width=right.length;
    const lower=Array.from({length:width},()=>Array(width).fill(0));
    for(let i=0; i<width; i++) for(let j=0; j<=i; j++) {
      let value=gram[i][j]+(i===j?lambda:0);
      for(let k=0; k<j; k++) value-=lower[i][k]*lower[j][k];
      lower[i][j]=i===j?Math.sqrt(value):value/lower[j][j];
    }
    const intermediate=Array(width).fill(0), coefficients=Array(width).fill(0);
    for(let i=0; i<width; i++) {
      let v=right[i];
      for(let j=0; j<i; j++) v-=lower[i][j]*intermediate[j];
      intermediate[i]=v/lower[i][i];
    }
    for(let i=width-1; i>=0; i--) {
      let v=intermediate[i];
      for(let j=i+1; j<width; j++) v-=lower[j][i]*coefficients[j];
      coefficients[i]=v/lower[i][i];
    }
    if (!coefficients.every(Number.isFinite)) throw new Error("拟合数值不稳定，请核查特征尺度。");
    return {lambda,centers,scales,minimum,maximum,intercept,coefficients};
  }

  function predict(model,x) {
    const sum=x.reduce((running,value,j)=>running+((value-model.centers[j])/model.scales[j])*model.coefficients[j],model.intercept);
    if (!Number.isFinite(sum)) throw new Error("预测超出有限数值范围，请检查模型记录与数据。");
    return sum;
  }

  function batchMae(groups,estimator) {
    return mean(Array.from(groups.values(),rows=>mean(rows.map(row=>Math.abs(row.target-estimator(row.x))))));
  }

  function foldsFor(groups) {
    const ids=[...groups.keys()].sort();
    const folds=Array.from({length:Math.min(5,ids.length)},()=>[]);
    ids.forEach((batch,index)=>folds[index%folds.length].push(batch));
    return folds;
  }

  function train(raw) {
    const {features,rows}=parse(raw);
    const groups=byBatch(rows);
    if (rows.length<MIN_TRAIN_ROWS || groups.size<MIN_BATCHES) {
      throw new Error("训练至少需要 "+MIN_TRAIN_ROWS+" 行及 "+MIN_BATCHES+" 个批次。");
    }
    const folds=foldsFor(groups);
    const allScores=LAMBDAS.map(lambda=>({lambda,errors:[]}));
    const baselineErrors=[];
    for (const heldBatches of folds) {
      const held=new Set(heldBatches);
      const learning=rows.filter(row=>!held.has(row.batch));
      const prepared=prepare(learning,features.length);
      const reference=median(learning.map(row=>row.target));
      const holdout=new Map(heldBatches.map(key=>[key,groups.get(key)]));
      for (const rowsForBatch of holdout.values()) {
        baselineErrors.push(mean(rowsForBatch.map(row=>Math.abs(row.target-reference))));
      }
      for (const entry of allScores) {
        const model=fit(prepared,entry.lambda);
        for (const rowsForBatch of holdout.values()) {
          entry.errors.push(mean(rowsForBatch.map(row=>Math.abs(row.target-predict(model,row.x)))));
        }
      }
    }
    const grid=allScores.map(entry=>({lambda:entry.lambda,mae:mean(entry.errors)}));
    const best=grid.reduce((best,entry)=>entry.mae<best.mae-1e-12?entry:best);
    const model=fit(prepare(rows,features.length),best.lambda);
    const baseline=median(rows.map(row=>row.target));
    return {
      feature_names:features,
      training:{ids:rows.map(row=>row.id),batches:[...groups.keys()].sort(),rows:rows.length,
        candidate_mae:batchMae(groups,x=>predict(model,x)),baseline_mae:batchMae(groups,()=>baseline)},
      cv:{method:"按批次分组，最多五折；标准化与中位数基线逐折重算；批次等权 MAE",
        fold_count:folds.length, baseline_mae:mean(baselineErrors),candidate_mae:best.mae,grid},
      model,
      baseline_median:baseline,
      engine_version:ENGINE_VERSION,
    };
  }

  function checkedRun(run,features,name) {
    if (!run || run.engine_version!==ENGINE_VERSION || !Array.isArray(run.feature_names) ||
        features.length!==run.feature_names.length || features.some((key,i)=>key!==run.feature_names[i])) {
      throw new Error(name+"的模型版本或有序特征列与评估表不匹配。");
    }
    const model=run.model ?? {};
    const training=run.training ?? {};
    const vector=(name,test=()=>true)=>Array.isArray(model[name]) && model[name].length===features.length &&
      model[name].every(value=>Number.isFinite(value) && test(value));
    if (!Number.isFinite(run.baseline_median) || !Number.isFinite(model.intercept) ||
        !Number.isFinite(model.lambda) || model.lambda<=0 || !vector("centers") ||
        !vector("scales",value=>value>0) || !vector("coefficients") ||
        !vector("minimum") || !vector("maximum") ||
        model.minimum.some((value,j)=>value>model.maximum[j]) ||
        !Array.isArray(training.ids) || training.ids.length<MIN_TRAIN_ROWS || training.ids.length>MAX_ROWS ||
        !Array.isArray(training.batches) || training.batches.length<MIN_BATCHES || training.batches.length>MAX_ROWS ||
        !training.ids.every(id=>typeof id==="string" && ID.test(id)) ||
        !training.batches.every(id=>typeof id==="string" && ID.test(id)) ||
        new Set(training.ids).size!==training.ids.length || training.rows!==training.ids.length ||
        new Set(training.batches).size!==training.batches.length || training.batches.length>training.rows) {
      throw new Error(name+"的模型参数或训练编号记录无效。");
    }
    return {ids:new Set(training.ids),batches:new Set(training.batches)};
  }

  function validateReference(run) {
    const features=run?.feature_names;
    if (!Array.isArray(features) || !features.length || features.length>MAX_FEATURES ||
        !features.every(key=>typeof key==="string" && FEATURE.test(key)) ||
        new Set(features).size!==features.length) {
      throw new Error("参考版须保留符合格式的有序特征列。");
    }
    checkedRun(run,features,"参考版");
    return true;
  }

  function criterion(value,name) {
    if (value===null || value===undefined || value==="") return null;
    const limit=typeof value==="string" && !NUMBER.test(value.trim())?NaN:Number(value);
    if ((typeof value!=="number" && typeof value!=="string") || !Number.isFinite(limit) || limit<0) {
      throw new Error(name+"须是有限的非负数。");
    }
    return limit;
  }

  function gainInterval(differences) {
    if(differences.length<MIN_BATCHES) return null;
    let state=314159;
    const samples=Array.from({length:2000},()=>{
      let total=0;
      for (let i=0;i<differences.length;i++) {
        state=(Math.imul(state,1664525)+1013904223)>>>0;
        total+=differences[Math.floor(state/2**32*differences.length)];
      }
      return total/differences.length;
    });
    return {lower:percentile(samples,.025),upper:percentile(samples,.975),replicates:2000};
  }

  function evaluate(raw,run,options={}) {
    const {features,rows}=parse(raw);
    const test=byBatch(rows);
    const candidateTraining=checkedRun(run,features,"候选");
    const prior=options.prior ?? null;
    const priorTraining=prior?checkedRun(prior,features,"上一版"):null;
    for (const [name,training] of [["候选",candidateTraining],["上一版",priorTraining]]) {
      if (!training) continue;
      const overlap=rows.find(row=>training.ids.has(row.id) || training.batches.has(row.batch));
      if (overlap) {
        throw new Error("留出集与"+name+"训练记录存在重叠，编号或批次出现 "+overlap.id+" / "+overlap.batch+"。");
      }
    }
    const minGain=criterion(options.minGain,"最小 MAE 改善量");
    const maxMae=criterion(options.maxMae,"最大可接受 MAE");
    const baseline=()=>run.baseline_median;
    const candidate=x=>predict(run.model,x);
    const previous=prior?x=>predict(prior.model,x):null;
    const by_batch=Array.from(test,([batch,within])=>({
      batch,rows:within.length,
      candidate_mae:mean(within.map(row=>Math.abs(row.target-candidate(row.x)))),
      baseline_mae:mean(within.map(row=>Math.abs(row.target-baseline()))),
      prior_mae:previous?mean(within.map(row=>Math.abs(row.target-previous(row.x)))):null,
    }));
    const candidateMAE=batchMae(test,candidate), baselineMAE=batchMae(test,baseline);
    const priorMAE=previous?batchMae(test,previous):null;
    const outside=rows.filter(row=>row.x.some((value,i)=>value<run.model.minimum[i] || value>run.model.maximum[i])).length;
    const baselineInterval=gainInterval(by_batch.map(batch=>batch.baseline_mae-batch.candidate_mae));
    const priorInterval=prior?gainInterval(by_batch.map(batch=>batch.prior_mae-batch.candidate_mae)):null;
    const warnings=[
      "训练的交叉验证仅用来选择超参数。留出集用于冻结模型后的比较；重复看留出结果再调参会影响独立性。",
      "批次等权。编号不重合只检查登记层面的重叠；真实独立性、量纲和来源须依原始记录核对。",
    ];
    if (outside) warnings.push(outside+" 条留出记录至少有一个特征超出候选训练范围，需检查适用域。");
    if (test.size<5) warnings.push("留出批次数较少，重采样区间仅供探索。");
    let status="eligible";
    if (test.size<MIN_BATCHES) status="insufficient";
    else if (minGain===null || maxMae===null) status="exploratory";
    else if (outside || candidateMAE>maxMae || baselineInterval.lower<=minGain ||
             (priorInterval && priorInterval.lower<=minGain)) status="not_met";
    return {
      status,
      summary:{rows:rows.length,batches:test.size,candidate_mae:candidateMAE,baseline_mae:baselineMAE,prior_mae:priorMAE,
        gain_vs_baseline:baselineMAE-candidateMAE,gain_vs_prior:priorMAE===null?null:priorMAE-candidateMAE,
        outside_training_range_rows:outside},
      intervals:{gain_vs_baseline:baselineInterval,gain_vs_prior:priorInterval},
      by_batch,criteria:{min_gain:minGain,max_mae:maxMae},warnings,
    };
  }

  function demoCsv() {
    // Purely numerical instrument calibration. Input axes are generic
    // measurements; no cells, targets, or experimental treatments are modeled.
    const header="id,batch,target,feature_reference,feature_drift";
    const make=(split,batches)=>{
      const data=[header];
      for (let i=0;i<batches;i++) for(let j=0;j<6;j++) {
        const train=split==="train";
        const reference=.5+j*.48+(train?(i%3-1)*.025:0);
        const drift=((j*3+i*(train?3:5)+5)%11-5)*(train?.13:.11);
        const residual=(((i+1)*(j+5)*(train?7:11))%13-6)*.005;
        const target=.38+reference*1.14+drift*.28+residual;
        data.push([split+"-"+(i+1)+"-"+(j+1),split+"-batch-"+(i+1),target.toFixed(5),reference.toFixed(5),drift.toFixed(5)].join(","));
      }
      return data.join("\n")+"\n";
    };
    return {train:make("train",8),test:make("test",5)};
  }

  return Object.freeze({demoCsv,train,evaluate,validateReference});
})();

