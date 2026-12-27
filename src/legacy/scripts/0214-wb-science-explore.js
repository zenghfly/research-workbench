
(() => {
  'use strict';
  const section = document.getElementById('science-explore');
  if (!section) return;
  const topicControl = document.getElementById('se-topic');
  const detail = document.getElementById('se-detail');
  const heading = document.getElementById('se-heading');
  const description = document.getElementById('se-description');
  const linkGroup = document.getElementById('se-links');
  const steps = Array.from(section.querySelectorAll('[data-se-step]'));

  const topics = {
    joint: {
      query:'多通路联合筛选',
      stages:[
        {
          title:'给药后的存活能筛出什么？',
          text:'在同一正常细胞背景下，研究对象是小肽变体。要回答的是，同一个变体能否同时满足多个通路条件，以及给药后的存活能否用于初筛。',
          links:[['查看项目科学目标','#home/scientific-goals']],
        },
        {
          title:'多个通路条件怎样共同决定模型输出？',
          text:'从 pERK 和另一条通路两项条件开始。打开逻辑图，比较全部达标、部分达标和信息缺失时的给药后模型预期。',
          links:[['试用联合筛选逻辑图','#multifactor/joint-pressure']],
        },
        {
          title:'哪些观察能验证联合筛选的假设？',
          text:'把给药后的实际存活与同一变体的各项通路读出分别记录。回查每条证据的模型、比较组和观察终点。',
          links:[['查看证据核查','#credibility-audit'],['查看定量读出','#quantitative']],
        },
      ],
    },
    erk: {
      query:'ERK',
      stages:[
        {
          title:'pERK 在 ERK 通路中代表什么读出？',
          text:'从 ERK 节点图查看上游、节点状态和下游关系。先确认工作台示意图里哪些箭头有对应的文献依据。',
          links:[['追踪 ERK 节点','#erk/erk-node-maps/mapk/erk']],
        },
        {
          title:'怎样把 pERK 放进多通路模型？',
          text:'pERK 信号下降是联合模型的一项示例条件。切换其他条件，可以看到同一项达标在不同组合中的作用。',
          links:[['打开联合筛选模型','#multifactor/joint-pressure']],
        },
        {
          title:'这条证据测量的是通路状态还是细胞结局？',
          text:'核对论文的模型、比较组与实际读出。分别记录 pERK、细胞存活和其他终点，并回到原文核对图号。',
          links:[['查看核心通路的证据页','#atlas/exogenous-dose-evidence'],['查看来源核查','#credibility-audit']],
        },
      ],
    },
    p53myc: {
      query:'p53mut',
      stages:[
        {
          title:'p53mut 与 MYC 记录能回答哪些问题？',
          text:'先选择专题中的一个节点，查看相关机制说明与作者使用的细胞背景。比较两项结论之前，确认它们讨论的是同一种终点。',
          links:[['打开 p53mut 与 MYC 专题','#tp53-myc']],
        },
        {
          title:'比较不同记录时，哪些背景要一致？',
          text:'逐条对照模型、变异分类与实测终点，留意每条记录的适用范围。专题提供不同类型的来源与观察。',
          links:[['查变异与观察记录','#tp53-myc/tm-variants']],
        },
        {
          title:'来源和证据等级从哪里核对？',
          text:'记录原文身份、发表状态及对应图版，再判断某个结论得到的是直接测量、背景资料还是待核实的线索。',
          links:[['查看来源与可信度核查','#credibility-audit']],
        },
      ],
    },
    adcy7: {
      query:'ADCY7',
      stages:[
        {
          title:'ADCY7 专题里的研究各自测量了什么？',
          text:'先读专题的研究对象与观察背景，定位作者报告的通路读出和细胞表型。',
          links:[['打开 ADCY7 专题','#target-evidence/adcy7-evidence']],
        },
        {
          title:'能否在相同背景下比较这些观察？',
          text:'按细胞模型、处理组和终点对照记录。遇到不同类型的读出时，分别查看各自的证据来源。',
          links:[['查看 ADCY7 的观察证据','#atlas/exogenous-dose-evidence/adcy7']],
        },
        {
          title:'哪些 ADCY7 条目还需要补证？',
          text:'查阅原文、图版和资料可获取状态。把原文未给出、工作台未取得和已经核实的内容分别理解。',
          links:[['查看证据核查','#credibility-audit'],['返回专题记录','#target-evidence/adcy7-evidence']],
        },
      ],
    },
  };
  let activeStep = 0;

  function render(animate) {
    const stage = topics[topicControl.value].stages[activeStep];
    heading.textContent = stage.title;
    description.textContent = stage.text;
    linkGroup.replaceChildren(...stage.links.map(([label,href]) => {
      const link = document.createElement('a');
      const arrow = document.createElement('span');
      arrow.textContent = '↗';
      arrow.setAttribute('aria-hidden','true');
      link.href = href;
      link.append(label,arrow);
      return link;
    }));
    for (const [index,button] of steps.entries()) {
      button.setAttribute('aria-pressed',String(index === activeStep));
    }
    if (animate) window.workbenchMotion?.enter(detail);
  }

  topicControl.addEventListener('change',() => {
    activeStep = 0;
    render(true);
  });
  for (const [index,button] of steps.entries()) {
    button.addEventListener('click',() => {
      if (activeStep === index) return;
      activeStep = index;
      render(true);
    });
  }
  document.getElementById('se-search').addEventListener('click',() => {
    const {query,stages} = topics[topicControl.value];
    window.workbenchOpenContextSearch({
      title:topicControl.selectedOptions[0].textContent,
      query,
      paths:stages.flatMap(stage => stage.links.map(([,href]) => href)),
      group:'chapters',
      online:'#skill-center/search',
    });
  });
  render(false);
})();
