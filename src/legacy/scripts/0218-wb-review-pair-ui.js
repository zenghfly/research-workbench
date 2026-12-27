
(() => {
  "use strict";
  const byStatus = {"figure":"有原文图位", "source":"有来源待查图", "missing":"暂无节点资料"};
  const svgNS = "http://www.w3.org/2000/svg";

  function make(tag, text, attributes={}) {
    const element=document.createElement(tag);
    if(text) element.textContent=text;
    for(const [key,value] of Object.entries(attributes)) element.setAttribute(key,value);
    return element;
  }
  function button(text, callback) {
    const result=make("button",text,{type:"button"});
    result.addEventListener("click",callback);
    return result;
  }
  function href(text,address) {
    return make("a",text,{href:address});
  }
  function safeSource(value) {
    try {
      const result=new URL(value);
      return result.protocol==="https:" && !result.username && !result.password ? result.href : "";
    } catch { return ""; }
  }
  function figure(card) {
    return card?.curve!=="unverified" && !/未核|未能|未确认|待核|不适用|未见|无图|未定位/.test(card?.fig||"")
      && /(?:\bFig(?:ure)?\.?\s*|图\s*)[sS]?\d/.test(card?.fig||"");
  }
  function evidenceIndex() {
    const source=document.getElementById("ep-source-data");
    const index=new Map();
    for(const row of JSON.parse(source?.textContent||"[]")) {
      row.cards?.forEach((card,i)=>{
        const prefix="#atlas/exogenous-dose-evidence/"+row.route+"/";
        index.set(prefix+(card.recordIndex ?? i),card);
        if(card.id) index.set(prefix+card.id,card);
      });
    }
    return index;
  }
  function addDefinition(list,name,text) {
    if (text) list.append(make("dt",name),make("dd",text));
  }
  function addExternalLink(host,text,address) {
    if(address) host.append(make("a",text,{href:address,target:"_blank",rel:"noopener noreferrer"}));
  }
  function person(record) {
    return record ? record.n.label+" · "+record.path.title : "待选择";
  }

  window.ReviewSignalPair=Object.freeze({
    mount({host,records,downstream,navigate,resourcesForNode,redraw}) {
      const panel=make("section",null,{id:"sn-pair-view",class:"sn-review","aria-labelledby":"sn-review-title",tabindex:"-1"});
      const comparison=make("div",null,{id:"sn-review-comparison"});
      const slotCards=make("div",null,{class:"sn-review-slots"});
      const compareBody=make("div",null,{class:"sn-review-comparison-result"});
      const coverage=make("div",null,{id:"sn-review-coverage",hidden:""});
      const tabs=make("div",null,{class:"sn-review-tabs",role:"group","aria-label":"网络附加视图"});
      const status=make("p",null,{id:"sn-review-status",role:"status","aria-live":"polite"});
      const legend=make("p","● 有原文图位　○ 有来源待查图　× 暂无节点资料",{class:"sn-review-legend",id:"sn-review-coverage-legend",hidden:""});
      const pairLegend=make("p","A、B 为对照节点。虚线外环标出同一通路内的共同下游。",{class:"sn-review-legend",hidden:""});
      const pick=make("select",null,{id:"sn-review-filter"});
      const coverBody=make("div",null,{class:"sn-review-coverage-list",tabindex:"0","aria-label":"证据覆盖记录"});
      const coverSummary=make("p");
      const cases=evidenceIndex();
      const coverageCache=new Map();
      const slots={a:null,b:null};
      const slotControls=new Map();
      const sharedKeys=new Set();
      let mode="pair", currentPath=null;

      for(const slot of ["a","b"]) {
        const name=slot.toUpperCase(), id="sn-review-select-"+slot;
        const select=make("select",null,{id});
        const groupByPath=new Map();
        select.append(make("option","请选择节点",{value:""}));
        for(const record of records.values()) {
          let group=groupByPath.get(record.path.id);
          if(!group) {
            group=make("optgroup",null,{label:record.path.title});
            groupByPath.set(record.path.id,group);
            select.append(group);
          }
          group.append(make("option",record.n.label,{value:record.id}));
        }
        select.addEventListener("change",()=>{
          if(select.value) assign(slot,records.get(select.value));
          else clear(slot);
        });
        const locateButton=button("定位 "+name,()=>{if(slots[slot]) navigate(slots[slot]);});
        const clearButton=button("清除 "+name,()=>clear(slot));
        const row=make("div",null,{class:"sn-review-slot"});
        row.append(make("label","节点 "+name,{for:id}),select,locateButton,clearButton);
        slotCards.append(row);
        slotControls.set(slot,{select,locateButton,clearButton});
      }
      comparison.append(slotCards,compareBody);
      for(const [value,title] of Object.entries({all:"全部记录",...byStatus})) {
        const option=make("option",title,{value});
        pick.append(option);
      }
      coverage.append(
        make("p","按工作台既有节点索引统计。图号仅定位已登记的原文图位。每条记录保留原实验背景、条件和读出。"),
        make("label","覆盖类型",{for:pick.id}),pick,coverSummary,coverBody
      );
      panel.append(make("h3","节点对照与证据覆盖",{id:"sn-review-title"}),tabs,status,comparison,coverage);
      host.querySelector(".sn-layout").after(panel);
      host.querySelector(".sn-map .sn-legend").after(legend,pairLegend);
      const compareTab=button("双节点对照",()=>selectMode("pair"));
      const coverTab=button("原始证据覆盖",()=>selectMode("coverage"));
      compareTab.setAttribute("aria-controls",comparison.id);
      coverTab.setAttribute("aria-controls",coverage.id);
      tabs.append(compareTab,coverTab);
      for (const [tab,name] of [[compareTab,"pair"],[coverTab,"coverage"]])
        tab.setAttribute("aria-pressed",String(name===mode));

      function getCoverage(record) {
        if(coverageCache.has(record.id)) return coverageCache.get(record.id);
        const linked=resourcesForNode(record.path.id,record.n.id).flatMap(resource=>{
          const card=cases.get(resource.href);
          return card ? [{card,url:safeSource(card.url),link:resource.href}] : [];
        });
        const original=safeSource(record.n.source);
        const category=linked.some(item=>item.url && figure(item.card)) ? "figure"
          : linked.some(item=>item.url) || original ? "source" : "missing";
        const result={category,linked,original};
        coverageCache.set(record.id,result);
        return result;
      }

      function share() {
        document.dispatchEvent(new CustomEvent("review-pair-change",{detail:{
          a:slots.a?.n.label||"",b:slots.b?.n.label||""
        }}));
      }
      function assign(slot,record) {
        const other=slot==="a" ? "b" : "a";
        if(slots[other]?.id===record.id) {
          slotControls.get(slot).select.value=slots[slot]?.id||"";
          status.textContent="A 与 B 需要各选一个不同的节点记录。";
          return;
        }
        slots[slot]=record;
        status.textContent="已将 "+record.n.label+" 设为 "+slot.toUpperCase()+"。";
        share();
        renderPair();
        redraw();
      }
      function clear(slot) {
        slots[slot]=null;
        status.textContent="已清除 "+slot.toUpperCase()+"。";
        share();
        renderPair();
        redraw();
      }
      function locate(label,record) {
        return button(label,()=>navigate(record));
      }
      function compareList(label,ids,path,aDist,bDist) {
        const summary=make("summary",label+"（"+ids.length+"）");
        const section=make("details");
        section.append(summary);
        const list=make("ul");
        for(const id of ids) {
          const record=records.get(path.id+"/"+id);
          if(!record) continue;
          const item=make("li");
          const a=aDist.get(id), b=bDist.get(id);
          const depth=[a>0?"A 第 "+a+" 级":"",b>0?"B 第 "+b+" 级":""].filter(Boolean).join(" · ");
          item.append(locate(record.n.label,record),make("span",depth));
          list.append(item);
        }
        section.append(list);
        return section;
      }
      function renderPair() {
        for(const [slot,{select,locateButton,clearButton}] of slotControls) {
          select.value=slots[slot]?.id||"";
          locateButton.disabled=!slots[slot];
          clearButton.disabled=!slots[slot];
        }
        sharedKeys.clear();
        compareBody.replaceChildren();
        const {a,b}=slots;
        pairLegend.hidden=!a&&!b;
        if(!a || !b) {
          compareBody.append(make("p","可直接选择节点，也可从网络节点详情中设为 A 或 B。"));
          return;
        }
        const aDist=downstream(a), bDist=downstream(b);
        if(a.path.id!==b.path.id) {
          compareBody.append(make("p","两处节点属于不同通路记录。分别列出各自下游，跨图参照保留原有索引。"));
          for(const [key,record,distances] of [["A",a,aDist],["B",b,bDist]]) {
            const list=[...distances].filter(([,d])=>d>0).map(([id])=>id);
            compareBody.append(compareList(key+" 的图内下游",list,record.path,key==="A"?distances:new Map(),key==="B"?distances:new Map()));
          }
        } else {
          const aSet=new Set([...aDist].filter(([,d])=>d>0).map(([id])=>id));
          const bSet=new Set([...bDist].filter(([,d])=>d>0).map(([id])=>id));
          const shared=[...aSet].filter(id=>bSet.has(id)).sort((left,right)=>
            (aDist.get(left)+bDist.get(left))-(aDist.get(right)+bDist.get(right)));
          for(const id of shared) sharedKeys.add(a.path.id+"/"+id);
          const bridge=[];
          if(aDist.has(b.n.id)) bridge.push("A 至 B "+aDist.get(b.n.id)+" 级");
          if(bDist.has(a.n.id)) bridge.push("B 至 A "+bDist.get(a.n.id)+" 级");
          compareBody.append(make("p","共同下游 "+shared.length+" 个"+(bridge.length?" · "+bridge.join(" · "):"")));
          const reachability=window.ReviewReachabilityView?.(a,b,aSet,bSet);
          if(reachability) compareBody.append(reachability);
          for(const [label,list] of [["共同下游",shared],["仅从 A 可达",[...aSet].filter(id=>!bSet.has(id))],["仅从 B 可达",[...bSet].filter(id=>!aSet.has(id))]]) {
            if(list.length) {
              const group=compareList(label,list,a.path,aDist,bDist);
              group.open=label==="共同下游";
              compareBody.append(group);
            }
          }
        }
        compareBody.append(href("打开双输入四态验证","#data-validation/dv-pair-view"));
        const matrix=window.ReviewConditionMatrix?.(a,b,getCoverage);
        if(matrix) compareBody.append(matrix);
      }

      function renderCoverage() {
        const active=[...records.values()].filter(record=>!currentPath || record.path.id===currentPath.id);
        const entries=active.map(record=>({record,...getCoverage(record)}));
        const counts={figure:0,source:0,missing:0};
        entries.forEach(item=>counts[item.category]++);
        coverSummary.textContent=(currentPath?.title||"全网")+" · "+Object.keys(counts).map(key=>byStatus[key]+" "+counts[key]).join(" · ");
        coverBody.replaceChildren();
        for(const item of entries) {
          if(pick.value!=="all" && item.category!==pick.value) continue;
          const row=make("details");
          const head=make("summary",null);
          head.append(make("span",person(item.record)),make("b",byStatus[item.category],{"data-review-evidence":item.category}));
          row.append(head,locate("定位节点",item.record));
          if(item.original) addExternalLink(row,"节点登记来源",item.original);
          for(const {card,url,link} of item.linked) {
            const block=make("article",null,{class:"sn-review-case"});
            const definitions=make("dl");
            addDefinition(definitions,"图位",card.fig);
            addDefinition(definitions,"模型",card.model);
            addDefinition(definitions,"条件",card.condition);
            addDefinition(definitions,"读出",card.readout);
            block.append(make("h4",card.title),definitions,href("打开工作台条件记录",link));
            addExternalLink(block,"打开原文",url);
            row.append(block);
          }
          coverBody.append(row);
        }
        if(!coverBody.childElementCount) coverBody.append(make("p","当前视图没有符合筛选的节点。"));
      }

      function selectMode(value) {
        mode=value;
        const showing=mode==="coverage";
        coverage.hidden=!showing;
        legend.hidden=!showing;
        comparison.hidden=showing;
        compareTab.setAttribute("aria-pressed",String(!showing));
        coverTab.setAttribute("aria-pressed",String(showing));
        if(showing) renderCoverage();
        redraw();
      }
      function decorate(group,record,radius) {
        const marked=slots.a?.id===record.id?"A":slots.b?.id===record.id?"B":"";
        if(sharedKeys.has(record.id)) {
          const ring=document.createElementNS(svgNS,"circle");
          ring.setAttribute("class","sn-review-common");
          ring.setAttribute("r",String(radius+3));
          ring.setAttribute("aria-hidden","true");
          group.append(ring);
        }
        if(mode==="coverage") {
          const {category}=getCoverage(record);
          const dot=document.createElementNS(svgNS,"text");
          dot.setAttribute("class","sn-review-mark sn-review-"+category);
          dot.setAttribute("x",String(radius*.72));
          dot.setAttribute("y",String(-radius*.75));
          dot.setAttribute("aria-hidden","true");
          dot.textContent={figure:"●",source:"○",missing:"×"}[category];
          group.append(dot);
        }
        if(marked) {
          const pin=document.createElementNS(svgNS,"text");
          pin.setAttribute("class","sn-review-mark sn-review-pin");
          pin.setAttribute("x",String(-radius*.72));
          pin.setAttribute("y",String(-radius*.75));
          pin.setAttribute("aria-hidden","true");
          pin.textContent=marked;
          group.append(pin);
        }
      }
      document.addEventListener("review-pin-node",event=>{
        const {slot,graph,node}=event.detail||{};
        if(!["a","b"].includes(slot)) return;
        const record=records.get(graph+"/"+node);
        if(record) assign(slot,record);
        else status.textContent="没有匹配的通路节点记录。请先在通路图中选定节点。";
      });
      pick.addEventListener("change",renderCoverage);
      renderPair();
      return {
        actions:record=>["a","b"].map(slot=>button("设为 "+slot.toUpperCase(),()=>assign(slot,record))),
        decorate,
        setScope(path) {currentPath=path;if(mode==="coverage") renderCoverage();}
      };
    }
  });
})();

