
(() => {
  const get = id => document.getElementById('ppi-' + id);
  const target = get('target');
  const goal = get('goal');
  const place = get('place');
  const output = get('prompt');
  const message = get('msg');
  const goals = {
    recognition: '希望获得能识别目标的示踪探针。请比较已有识别蛋白与新候选，列出直接结合、相似对象交叉识别和荧光背景三项可分别判断的结果。',
    state: '希望区分同一对象的两种状态。请明确状态的分子定义、两种状态丰度可比时的差异读出，以及如何识别总蛋白量改变造成的假象。',
    dual: '希望研究同一候选对两个对象的识别。分别列出对每个对象的独立结合证据，以及两者能否被同一候选同时占据的证据。请说明哪些结果也可由互斥占位解释。',
    release: '希望观察一次释放事件。请区分共价连接区被切开、仍相连时界面暴露、非共价伙伴解离。给出各解释预期的连接完整性和时间读出，并标注实际触发物。'
  };
  const places = {
    solution: '无细胞体系。注明测量用的分子形式及游离或固定状态，区分平衡亲和力、解离速率和报告信号；说明哪些问题仍须回到完整细胞检验。',
    outside: '细胞外或膜外侧。区分游离蛋白与完整细胞表面可接近的区域，记录受体拓扑、天然修饰、背景结合，以及胞外事件和下游信号分别由何种证据支持。',
    inside: '胞质或细胞核。请注明具体区室、目标状态和观察时段，区分同区室、邻近及直接结合，并讨论候选停留于细胞表面或内体的替代解释。'
  };
  function generate() {
    const label = target.value.trim();
    if (!label) {
      target.setAttribute('aria-invalid', 'true');
      message.textContent = '请先填写互作对象或希望识别的状态。';
      target.focus();
      return;
    }
    target.removeAttribute('aria-invalid');
    output.value = [
      '我的研究对象是「' + label + '」。请基于可追溯的原始研究，评估下列互作功能的可行性。',
      '期望功能｜' + goals[goal.value],
      '观察位置｜' + places[place.value],
      '模型选择｜按我已有的信息列出适合的模型、所需输入、预测输出及其不确定性。指出一个值得比较的已发表基线，并把模型预测与实测结果分列。',
      '输出格式｜每个候选解释列出触发条件、直接读出、对照、支持到哪一步及仍缺的证据。附论文链接、图号、版本和样本类型。原文未测的项目请标为“未测”。'
    ].join('\n\n');
    message.textContent = '已按当前条件生成，可在下方编辑。';
  }
  for (const field of [target, goal, place]) {
    field.addEventListener(field === target ? 'input' : 'change', () => {
      target.removeAttribute('aria-invalid');
      message.textContent = '条件已修改，点击生成可更新下方任务单。';
    });
  }
  get('generate').addEventListener('click', generate);
  get('copy').addEventListener('click', async () => {
    if (!output.value.trim()) {
      message.textContent = '任务单为空，请先生成或填写内容。';
      return;
    }
    try {
      await navigator.clipboard.writeText(output.value);
      message.textContent = '已复制当前任务单。';
    } catch {
      output.focus();
      output.select();
      message.textContent = '已选中任务单，可使用系统复制命令。';
    }
  });
  generate();
  message.textContent = '';
})();

