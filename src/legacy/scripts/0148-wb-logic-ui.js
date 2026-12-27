(() => {
  "use strict";
  function evaluate(left, op, right) {
    if(op === "AND") return [left,right].includes("0") ? "0" : left === "1" && right === "1" ? "1" : "?";
    return [left,right].includes("1") ? "1" : left === "0" && right === "0" ? "0" : "?";
  }
  function startJointPressure() {
    const panel = document.getElementById("joint-pressure");
    if (!panel) return;
    const get = id => panel.querySelector("#jp-" + id);
    const count = get("count");
    const drug = get("drug");
    const factors = ["a","b","c"].map(get);
    const output = get("output");
    const rows = get("rows");
    const applyAnd = states => states.reduce((left,right)=>evaluate(left,"AND",right));
    const expected = {
      "1":["预期存活","所有已选通路条件均达标。"],
      "0":["预期死亡","至少一项通路条件明确未达标。"],
      "?":["结果未定","没有明确未达标项，且至少一项条件未判定。"],
      "off":["未施加筛选压力","基线存活需单独观察。"]
    };

    function renderTable() {
      const size = Number(count.value);
      panel.querySelectorAll("[data-jp-third]").forEach(control => {control.hidden = size !== 3;});
      factors[2].disabled = size !== 3;
      get("formula").textContent = size === 3 ? "A ∧ B ∧ C" : "A ∧ B";
      rows.replaceChildren();
      for (let i = 2 ** size - 1; i >= 0; i--) {
        const key = i.toString(2).padStart(size,"0");
        const row = rows.insertRow();
        row.dataset.jpKey = key;
        for (const bit of key) row.insertCell().textContent = bit === "1" ? "达标" : "未达标";
        row.insertCell().textContent = expected[applyAnd([...key])][0];
      }
    }

    function updatePrediction() {
      const states = factors.slice(0,Number(count.value)).map(control=>control.value);
      const result = drug.value === "on" ? applyAnd(states) : "off";
      const [title,detail] = expected[result];
      output.dataset.result = result;
      get("result").textContent = title;
      get("result-detail").textContent = detail;
      const combination = drug.value === "on" ? states.join("") : "";
      Array.from(rows.rows).forEach(row => {
        if (row.dataset.jpKey === combination) row.setAttribute("aria-current","true");
        else row.removeAttribute("aria-current");
      });
    }

    panel.addEventListener("change",event => {
      if (event.target === count) renderTable();
      updatePrediction();
    });
    renderTable();
    updatePrediction();
  }
  function start() {
    startJointPressure();
    const root = document.getElementById("wbl-editor");
    const research = window.WBResearch;
    if (!root || !research || root.dataset.ready) return;
    root.dataset.ready = "true";
    const el = name => root.querySelector("#wbl-" + name);
    const storageKey = "workbench.evidence.logic.v1";
    const roles = ["外源输入", "背景状态"];
    const measured = ["观察到存活", "观察到死亡", "仅测报告信号", "混合结局", "其他实测结果"];
    const outcomes = ["尚无记录", ...measured, "原文未报告此组", "原文明示未测", "记录待核实"];
    const gates = ["AND", "OR"];
    const letters = ["A", "B", "C"];
    const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[char]));
    const clean = (value, max) => typeof value === "string" ? value.slice(0, max) : "";
    const option = (value, label, selected) => '<option value="' + esc(value) + '"' + (selected ? " selected" : "") + '>' + esc(label) + '</option>';
    const letter = index => letters[index];
    function newSheet(count) {
      return {id:research.uid(), name:"双条件工作表", context:"", factors:letters.slice(0,count).map((c,i)=>({name:"条件 " + c,role:roles[i === 1 ? 1 : 0]})), gates:Array(count-1).fill("AND"), rows:{}, preview:Array(count).fill("0")};
    }
    function restoreSheet(raw) {
      if (!raw || typeof raw.id !== "string" || !/^[\w-]{1,100}$/.test(raw.id) || ![2,3].includes(raw.factors?.length)) return null;
      const n = raw.factors.length;
      const model = newSheet(n);
      model.id = raw.id;
      model.name = clean(raw.name,70) || "未命名工作表";
      model.context = clean(raw.context,200);
      model.factors = model.factors.map((factor,i)=>({name:clean(raw.factors[i]?.name,36), role:roles.includes(raw.factors[i]?.role) ? raw.factors[i].role : factor.role}));
      model.gates = model.gates.map((gate,i)=>gates.includes(raw.gates?.[i]) ? raw.gates[i] : gate);
      model.preview = model.preview.map((bit,i)=>["0","1","?"].includes(raw.preview?.[i]) ? raw.preview[i] : bit);
      for (const [key,row] of Object.entries(raw.rows || {})) {
        if (key.length === n && /^[01]+$/.test(key) && row) model.rows[key] = {outcome:outcomes.includes(row.outcome)?row.outcome:outcomes[0],note:clean(row.note,320)};
      }
      return model;
    }
    let sheets = [], activeId, storageProblem = "";
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (saved?.version === 1 && Array.isArray(saved.sheets)) {
        sheets = saved.sheets.map(restoreSheet).filter(Boolean);
        activeId = saved.active;
      }
    } catch {storageProblem = "无法读取本地草稿";}
    const firstSheet = !sheets.length;
    if (firstSheet) sheets.push(newSheet(2));
    let sheet = sheets.find(s=>s.id === activeId) || sheets[0];
    let target = "row";
    function save() {
      try {
        localStorage.setItem(storageKey,JSON.stringify({version:1, active:sheet.id, sheets}));
        storageProblem = "";
        el("save").textContent = "已保存到本浏览器";
      } catch {
        storageProblem = "本地存储不可用，本次修改仅保留在当前页面";
        el("save").textContent = storageProblem;
      }
    }
    function currentRow(bits = sheet.preview) {
      const key = bits.join("");
      return key.includes("?") ? null : key;
    }
    function observation(key) {
      return (key && sheet.rows[key]) || {outcome:outcomes[0],note:""};
    }
    function prediction(bits) {
      return bits.slice(1).reduce((left,bit,i)=>evaluate(left,sheet.gates[i],bit),bits[0]);
    }
    function formula() {
      const pair = "A " + sheet.gates[0] + " B";
      return sheet.factors.length === 2 ? pair : "(" + pair + ") " + sheet.gates[1] + " C";
    }
    function keys() {
      return Array.from({length:2 ** sheet.factors.length},(_,i)=>i.toString(2).padStart(sheet.factors.length,"0"));
    }
    function scope(key) {return "logic:" + sheet.id + ":" + key;}
    function edgeKey(id) {
      const gateIndex = id === "A" || id === "B" ? 0 : 1;
      return scope("edge:" + id + ":" + sheet.gates.slice(0,gateIndex+1).join("-"));
    }
    function edgeOptions() {
      const options = [["A","A → " + sheet.gates[0]],["B","B → " + sheet.gates[0]]];
      if(sheet.factors.length === 3) options.push(["AB","A、B 的组合 → " + sheet.gates[1]],["C","C → " + sheet.gates[1]]);
      return options;
    }
    function sourceKeys() {
      const row = currentRow();
      return [...edgeOptions().map(([id])=>edgeKey(id)), ...(row ? [scope("row:" + row)] : [])];
    }
    function caption() {
      const key = currentRow(), data = observation(key);
      const readings = key ? data.outcome + (data.note ? "，" + data.note : "") : "条件未定，未对应到单一观察组";
      const definitions = sheet.factors.map((f,i)=>letter(i) + " = " + (f.name || letter(i)) + "（" + f.role + "）").join("，");
      return (sheet.name || "未命名工作表") + "。" + definitions + "。模型 " + formula() + "，当前组合 " + sheet.preview.join(" / ") + "，预测 " + display(prediction(sheet.preview)) + "。实际观察为" + readings + "。" + (sheet.context ? "观察背景与时间窗为" + sheet.context + "。" : "");
    }
    const display = value => value === "?" ? "未定" : value;
    const short = (value, n) => {const s = Array.from(value); return s.length > n ? s.slice(0,n-1).join("")+"…" : value;};
    function svg() {
      const n = sheet.factors.length, triple = n === 3, width = 480, height = triple ? 284 : 225;
      const xy = triple ? [85,240,395] : [124,356];
      const gateX = triple ? (xy[0]+xy[1])/2 : width/2;
      const dark = "#293b45", muted = "#4b5b64";
      const text = (x,y,s,size=15,weight=500,color=dark) => '<text x="'+x+'" y="'+y+'" font-size="'+size+'" font-weight="'+weight+'" fill="'+color+'" text-anchor="middle">'+esc(s)+'</text>';
      const box = (x,y,w,h,fill,stroke,rx=8) => '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+rx+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="1.6"/>';
      const out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+width+' '+height+'" width="'+width+'" height="'+height+'" role="img" aria-label="'+esc(formula()+" 逻辑示意")+'" font-family="system-ui, Microsoft YaHei, sans-serif"><title>'+esc(caption())+'</title>'];
      const line = (id,d) => '<g data-wbl-edge="'+id+'" style="cursor:pointer"><title>查看这条关系的来源</title><path d="'+d+'" fill="none" stroke="transparent" stroke-width="15"/><path d="'+d+'" fill="none" stroke="#5d7888" stroke-width="2" stroke-linejoin="round"/></g>';
      const gate = (x,y,i) => box(x-47,y,94,36,"#e6edf2","#53748a",17)+text(x,y+24,sheet.gates[i],17,750);
      const half = triple ? 68 : 90;
      sheet.factors.forEach((f,i)=>{
        const x=xy[i], v=display(sheet.preview[i]), bg = f.role === roles[1];
        out.push('<g><title>'+esc(letter(i)+" · "+(f.name||letter(i))+" · "+f.role+" · "+v)+'</title>'+box(x-half,4,half*2,59,bg?"#f4eee7":"#e7f1f7",bg?"#96754d":"#577e98")+text(x,26,letter(i)+" · "+short(f.name || letter(i),triple?6:9),15,700)+text(x,49,f.role+" · "+v,14,500,muted)+'</g>');
      });
      out.push(line("A","M"+xy[0]+" 63 V84 H"+(gateX-30)+" V98"),line("B","M"+xy[1]+" 63 V84 H"+(gateX+30)+" V98"),gate(gateX,98,0));
      let x=gateX,y=134;
      if(triple) {
        x=260;out.push(line("AB","M"+gateX+" 134 V149 H230 V162"),line("C","M"+xy[2]+" 63 V149 H290 V162"),gate(x,162,1));y=198;
      }
      const predicted = display(prediction(sheet.preview));
      out.push('<path d="M'+x+' '+y+' v14" stroke="#5d7888" stroke-width="2"/>',box(x-87,y+14,174,31,"#fffaf1","#a88d55"),text(x,y+35,"模型输出 · "+predicted,16,700));
      out.push(text(width/2,height-7,"实际观察 · "+(currentRow() ? observation(currentRow()).outcome : "输入组合未确定"),15,550),'</svg>');
      return out.join("");
    }
    function renderSheets() {
      el("sheets").innerHTML = sheets.map(s=>option(s.id,s.name || "未命名工作表",s.id === sheet.id)).join("");
    }
    function renderBinding() {
      const row = currentRow();
      const targets = [...(row ? [["row","实测组合 " + row]] : []),...edgeOptions()];
      if(!targets.some(([id])=>id === target)) target=targets[0][0];
      el("binding-target").innerHTML=targets.map(([id,label])=>option(id,label,id===target)).join("");
      const host = document.createElement("div");
      el("binding").replaceChildren(host);
      research.pickBinding(host,target === "row" ? scope("row:"+row) : edgeKey(target));
    }
    function renderReading() {
      const row=currentRow();
      const tableKeys = keys();
      const obs=observation(row);
      el("graph").innerHTML=svg();
      el("formula").textContent=formula();
      el("table").innerHTML='<table aria-label="模型预测与实验观察"><thead><tr><th scope="col">选组</th>'+sheet.factors.map((_,i)=>'<th scope="col">'+letter(i)+'</th>').join("")+'<th scope="col">预测</th><th scope="col">实际观察</th></tr></thead><tbody>'+tableKeys.map(k=>'<tr class="'+(k===row?"wbl-active":"")+'"><td><button type="button" data-wbl-row="'+k+'" aria-label="选择组合 '+k+'" aria-pressed="'+(k===row)+'">'+k+'</button></td>'+[...k].map(v=>'<td>'+v+'</td>').join("")+'<td>'+display(prediction([...k]))+'</td><td>'+esc(observation(k).outcome)+'</td></tr>').join("")+'</tbody></table>';
      el("coverage").textContent="已记录实测结果 " + tableKeys.filter(k=>measured.includes(observation(k).outcome)).length+" / "+tableKeys.length+" 组";
      el("observe").hidden=!row;
      el("row-title").textContent=row ? "组合 "+row+" 的实测记录" : "";
      el("outcome").value=obs.outcome;
      el("note").value=obs.note;
      renderBinding();
    }
    function renderPreview() {
      el("simulator").innerHTML = sheet.factors.map((f,i)=>'<label>预览 '+letter(i)+'<select data-wbl-preview="'+i+'">'+["0","1","?"].map(v=>option(v,v === "?" ? "不详" : v,v===sheet.preview[i])).join("")+'</select></label>').join("");
      renderReading();
    }
    function renderAll() {
      renderSheets();
      el("name").value = sheet.name;
      el("context").value = sheet.context;
      el("factors").innerHTML = sheet.factors.map((f,i)=>'<div class="wbl-factor"><label>'+letter(i)+' 的定义<input maxlength="36" data-wbl-name="'+i+'" value="'+esc(f.name)+'"></label><label>'+letter(i)+' 的类别<select data-wbl-role="'+i+'">'+roles.map(r=>option(r,r,r===f.role)).join("")+'</select></label></div>').join("");
      el("operators").innerHTML=sheet.gates.map((g,i)=>'<label>'+(i===0?"A 与 B 的关系":"前一组合与 C 的关系")+'<select data-wbl-gate="'+i+'">'+gates.map(gate=>option(gate,gate==="AND"?"AND · 同时满足":"OR · 任一满足",g===gate)).join("")+'</select></label>').join("");
      renderPreview();
    }
    function selectNew(n) {
      sheet=newSheet(n);
      sheet.name=(n===2 ? "双条件" : "三条件")+"工作表 "+(sheets.length+1);
      sheets.push(sheet);
      target="row";
      save();renderAll();
      el("name").focus();el("name").select();
    }
    function storeObservation(changes) {
      const key=currentRow();
      if(key) sheet.rows[key]={...observation(key),...changes};
    }
    function focusBinding() {
      renderBinding();
      el("binding").querySelector("button, a, select")?.focus();
    }
    el("outcome").innerHTML=outcomes.map(s=>option(s,s,false)).join("");
    el("new2").addEventListener("click",()=>selectNew(2));
    el("new3").addEventListener("click",()=>selectNew(3));
    el("sheets").addEventListener("change",e=>{
      sheet=sheets.find(s=>s.id===e.target.value) || sheet;
      target="row";save();renderAll();
    });
    el("name").addEventListener("input",e=>{
      sheet.name=e.target.value;renderSheets();el("graph").innerHTML=svg();save();
    });
    el("context").addEventListener("input",e=>{sheet.context=e.target.value;el("graph").innerHTML=svg();save();});
    el("factors").addEventListener("input",e=>{
      const i=e.target.dataset.wblName;
      if(i===undefined) return;
      sheet.factors[i].name=e.target.value;el("graph").innerHTML=svg();save();
    });
    el("factors").addEventListener("change",e=>{
      const i=e.target.dataset.wblRole;
      if(i===undefined || !roles.includes(e.target.value)) return;
      sheet.factors[i].role=e.target.value;el("graph").innerHTML=svg();save();
    });
    el("operators").addEventListener("change",e=>{
      const i=e.target.dataset.wblGate;
      if(i===undefined || !gates.includes(e.target.value)) return;
      sheet.gates[i]=e.target.value;renderReading();save();
    });
    el("simulator").addEventListener("change",e=>{
      const i=e.target.dataset.wblPreview;
      if(i===undefined || !["1","0","?"].includes(e.target.value)) return;
      sheet.preview[i]=e.target.value;target="row";renderReading();save();
    });
    el("table").addEventListener("click",e=>{
      const key=e.target.closest("[data-wbl-row]")?.dataset.wblRow;
      if(!key) return;
      sheet.preview=[...key];target="row";renderPreview();save();
      el("table").querySelector('[data-wbl-row="'+key+'"]')?.focus({preventScroll:true});
    });
    el("outcome").addEventListener("change",e=>{storeObservation({outcome:e.target.value});renderReading();save();});
    el("note").addEventListener("input",e=>{storeObservation({note:e.target.value});el("graph").innerHTML=svg();save();});
    el("binding-target").addEventListener("change",e=>{target=e.target.value;renderBinding();});
    el("graph").addEventListener("click",e=>{
      const id=e.target.closest("[data-wbl-edge]")?.dataset.wblEdge;
      if(id){target=id;focusBinding();}
    });
    window.addEventListener("wb-evidence-changed",renderBinding);
    renderAll();
    if(firstSheet && !storageProblem) save();
    if(storageProblem) el("save").textContent=storageProblem;
    research.registerPanel({id:"logic",title:"逻辑示意与实测记录",svg,caption,sourceKeys});
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",start,{once:true});
  else start();
})();