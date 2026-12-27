
(() => {
const plannerResources = {
  pdb: {name:'RCSB PDB · 实验结构库', reason:'先看目标或同一组合是否已有实测结构。', input:'蛋白名称、物种或 UniProt 编号；有 PDB 编号时直接按编号查找。', output:'实验方法、实际收录的链、结构覆盖和生物学组装。', url:'https://www.rcsb.org/'},
  uni: {name:'UniProt · 序列与注释', reason:'确定具体蛋白、物种、亚型以及编号版本。', input:'基因名或蛋白名与物种。', output:'条目编号、参考序列、区室注释及结构交叉引用。', url:'https://www.uniprot.org/'},
  afdb: {name:'AlphaFold DB · 已有预测结构', reason:'实验结构覆盖不足时，查看已有单链预测及其不确定性。', input:'UniProt 编号或蛋白与物种。', output:'模型坐标、残基置信度；记录缺失或低置信区域。', url:'https://alphafold.ebi.ac.uk/'},
  af3: {name:'AlphaFold 3 · 复合物预测', reason:'评估指定组分是否存在合理的结合姿态。', input:'分别提供每种蛋白链的序列及拷贝数，明确是否有额外组分。', output:'复合物坐标与置信度。检查链对 ipTM 和链间 PAE，并记录姿态之间的差异。', url:'https://alphafoldserver.com/'},
  boltz: {name:'Boltz-2 · 复合物预测备选', reason:'需要在自己的计算环境评估复合物时可选。', input:'按官方说明列出链标识、序列和化学计量。', output:'结构和置信指标。蛋白与蛋白的亲和力不能用它的小分子亲和力模块读取。', url:'https://github.com/jwohlwend/boltz/blob/main/docs/prediction.md'},
  bind: {name:'BindCraft · 结合蛋白候选生成', reason:'只有已知靶标，希望获得新的识别蛋白时使用。', input:'可用的靶蛋白 PDB 坐标和目标链；另记哪些表面在观察环境中可接近。', output:'候选序列、候选与靶标的预测结构和评分表。输出是候选，直接结合和特异性仍须验证。', url:'https://github.com/martinpacesa/BindCraft/wiki/De-novo-binder-design-with-BindCraft'},
  mpnn: {name:'ProteinMPNN · 固定骨架逆折叠', reason:'三维骨架已经给定，目标是在此几何条件下寻找相容序列。', input:'骨架坐标、需设计的链和希望保留的位置说明。', output:'候选 FASTA 与条件序列评分。评分描述与骨架的相容性。', url:'https://github.com/dauparas/ProteinMPNN'},
  gym: {name:'ProteinGym · 变体实验与模型基准', reason:'先找与目标蛋白、参考序列和表型匹配的公开实验。', input:'蛋白、实验 ID、完整变体背景与要比较的表型。', output:'匹配实验中的定量得分和数据说明；没有对应记录时保留缺项。', url:'https://proteingym.org/'}
};
const plannerPages = {
  oridtp:{title:'腾讯 ORIDTP · 双靶点肽项目说明',url:'https://github.com/TencentAI4S/ori/tree/master/projects/oridtp'},
  ekar:{title:'EKAR · ERK 底物报告器原始研究',url:'https://doi.org/10.1073/pnas.0804598105'},
  ktr:{title:'KTR · 激酶活性与核质分布的实验依据',url:'https://doi.org/10.1016/j.cell.2014.04.039'},
  structure:{title:'工作台 · 靶点与结构检索',url:'#protein-viewer/pv-target-finder'},
  models:{title:'工作台 · 蛋白模型与提示词',url:'#skill-center/models'},
  pair:{title:'AlphaFold 3 输出字段与置信度',url:'https://github.com/google-deepmind/alphafold3/blob/main/docs/output.md'},
  terms:{title:'AlphaFold 3 官方文档及使用条款',url:'https://github.com/google-deepmind/alphafold3'},
  known:{title:'实测参照 · GFP 与纳米抗体，PDB 3OGO',url:'https://www.rcsb.org/structure/3OGO'},
  bindPaper:{title:'BindCraft 的实验验证与计算评分',url:'https://www.nature.com/articles/s41586-025-09429-6'},
  mpnnPaper:{title:'ProteinMPNN 原始研究',url:'https://doi.org/10.1126/science.add2187'},
  gymData:{title:'ProteinGym 数据表与字段定义',url:'https://github.com/OATML-Markslab/ProteinGym'},
  gfp:{title:'avGFP 变体的荧光实验',url:'https://www.nature.com/articles/nature17995'},
  fold:{title:'sfGFP 的折叠和稳定性实验',url:'https://www.nature.com/articles/nbt1172'},
  papers:{title:'PubMed · 查原始研究',url:'https://pubmed.ncbi.nlm.nih.gov/'},
  signals:{title:'工作台 · 细胞区室与状态读出',url:'#protein-interactions/ppi-location'},
  logic:{title:'工作台 · 分子互作到细胞信号',url:'#protein-interactions/ppi-design-logic'},
  dual:{title:'工作台 · 双靶点与同时占位证据',url:'#protein-interactions/ppi-tencent'},
  release:{title:'工作台 · 变构及正反向解离',url:'#protein-interactions/ppi-case-dissociation'},
  timings:{title:'工作台 · 受体与细胞信号时程',url:'#protein-interactions/ppi-case-receptor'}
};
const plannerTasks = {
  functionSpec:{label:'把新功能写成可测的设计目标',why:'先将期望行为表示为具体输入、可测输出和参照条件，再决定需要查证、建模还是生成候选。',needs:[],tools:[],refs:['models','logic','papers'],steps:['写出触发条件及对照条件、希望输出的量和可接受的背景。用同一尺度描述有输入与无输入的表现。','查是否已有能完成相近功能的天然蛋白或报告器，记录它在哪个区室、对什么输入有效，以及源论文实际测了什么。','如果已有明确骨架，可以转到固定骨架路线；如果已有两个互作伙伴，可以转到界面路线。先用已有基线检验输出是否真正反映目标功能。'],checks:['折叠模型返回的结构和序列模型的分数都不能直接替代荧光、活性、稳定性或响应时间。']},
  structure:{label:'查找已有结构', why:'先确定目标身份、结构覆盖与实测依据。', needs:[], tools:['uni','pdb','afdb'], refs:['structure'], steps:['用 UniProt 核对物种、亚型和编号，并沿结构交叉引用查询。','在 PDB 查看生物学组装与实际解析的区段，记录链、实验方法和缺失区。','缺少实测覆盖时，比较 AlphaFold DB 预测并单列局部置信度。'], checks:['带回条目编号、结构出处、覆盖范围和用途。低置信或缺失区应在图中标出。']},
  interface:{label:'预测已有伙伴的互作界面',why:'评估给定伙伴的结合姿态，优先与已有实测复合物对照。',needs:['pair'],tools:['af3','boltz'],refs:['pair','terms','structure'],steps:['先在结构库查同一物种、亚型和组分是否已有实验复合物，保留独立参照。','在 AlphaFold Server 中将伙伴分别建为不同的蛋白实体，按问题填写拷贝数。需要本地运行时改用 Boltz-2。','取回坐标和置信度文件，比较不同输出的一致性，核对界面附近的链间 PAE 和链对评分。'],checks:['预测界面是一个结构假设。直接结合、共定位和细胞内功能需要不同证据。','置信分数不能换算成实测 Kᴅ 或解离速率。研究服务器的准入与用途以官方条款为准。']},
  binder:{label:'为靶点提出识别蛋白候选',why:'已有靶标，目标是得到新的识别伙伴，并验证识别会不会扰动目标。',needs:['targetStructure'],tools:['bind'],refs:['bindPaper','structure'],steps:['先找已发表的识别伙伴作基线，同时记录要区分的近似对象和观察区室。','在 BindCraft 官方示例中确认目标链对应自己的结构，记录输入版本与候选标识。该工具在单独的计算环境运行。','把候选序列、预测复合物和评分作为一组带回，逐项比较可接近性、背景识别和目标功能扰动。'],checks:['将计算排序、直接结合与特异性分为三栏；没有实测的栏位留空。']},
  backbone:{label:'为固定三维骨架选择序列',why:'输入是希望保持的骨架几何，输出是与骨架相容的候选序列。',needs:['backbone'],tools:['mpnn'],refs:['mpnnPaper','models'],steps:['确认骨架文件中有哪些链，并区分需要保持的部分和要研究的部分。','按照 ProteinMPNN 官方固定骨架示例准备坐标及链说明，获取候选序列和对应分数。','保留原骨架作为参照。将候选的独立结构预测与原几何对齐，再按研究目标单独评价功能。'],checks:['高模型评分不能单独证明正确折叠、稳定性、荧光或结合能力。']},
  variants:{label:'比较变体的实测表型',why:'按实验参考序列和测量终点查证变体差异。',needs:['variants'],tools:['gym'],refs:['gymData','papers'],steps:['先定义要比较的指标，如亮度、折叠稳定性或结合。记录实验的参考序列和完整变体背景。','在 ProteinGym 或原论文中定位对应 assay，查变体、分数方向及原始测量说明。','按同一实验和同一终点比较。缺失行、其它蛋白背景和模型估计分别标注。'],checks:['未收录的变体不填零；亮度得分不能换算成熔解温度。']},
  state:{label:'区分状态与报告读出',why:'要区分目标的两种状态，先决定报告器应测量哪一个物理量。',needs:[],tools:[],refs:['signals','logic','papers'],steps:['分别写出两种状态和观察区室。识别修饰位点、读取催化活性和观察蛋白总量是不同任务。','查原始研究中状态阳性和对照状态的读出、归一化和时程，用同一尺度比较。','明确哪个现有报告量回答问题，并写出可能产生同一信号的替代解释。若目标是成像，同时比较引入探针对原信号的扰动。'],checks:['静态复合物模型不能独立预测由一种状态到另一种状态的响应。先确定状态证据，再决定是否需要预测姿态。']},
  dual:{label:'评估双对象识别与共占位',why:'判断分别识别两个对象，与同一分子同时占据两者，需要分别立证。',needs:[],tools:[],refs:['dual','pair','papers'],steps:['写明 A、B 和候选伙伴的身份，区分分别结合、互斥结合与同时占位三种解释。','先找各自的直接结合证据，再检索同一体系内的化学计量或三元复合物证据。','组分及拷贝数明确后，结构模型可辅助检查空间相容性；把它与三元占位的实验结论分开记录。'],checks:['两条独立的浓度响应或两个二元结构不能直接推出三元共占位。']},
  release:{label:'解释释放、解离与动力学',why:'从原始读出区分连接区切割、同一分子改变构象和非共价伙伴解离。',needs:[],tools:[],refs:['release','logic'],steps:['写明实际加入的效应物以及起始复合物，确认原伙伴是否通过共价键相连。','对照原始图的横纵轴、时间单位和基线。分别登记连接完整性、构象读出与解离曲线。','记录加速的是哪个方向的伙伴离开。把速率变化、平衡亲和力和荧光幅度作为独立指标。'],checks:['结合姿态预测没有时间维度。一次发光或 FRET 变化不足以说明链已切开或细胞结局已改变。']},
  evidence:{label:'核查信号与细胞结局的证据',why:'把问题拆为外加输入、蛋白状态、细胞信号和细胞结局，逐层核对实测证据。',needs:[],tools:[],refs:['logic','timings','papers'],steps:['写清外加条件、目标细胞和原图实际检测的蛋白或信号。','分别记录体外互作、细胞内信号与存活读出的图号、时间和对照。','把同一实验支持的因果关系写在一起。跨体系推断和没有测量的结局另列。'],checks:['受体解离、STAT 磷酸化与存活率的量纲不同，不能相互替代。']}
};

const proteinPlanner = (() => {
  const assets = [
    {id:'single',label:'一条参考序列'},
    {id:'pair',label:'两个伙伴的序列'},
    {id:'targetStructure',label:'靶标的三维坐标'},
    {id:'backbone',label:'要保持的骨架坐标'},
    {id:'variants',label:'带参考背景的变体清单'},
    {id:'measurements',label:'已有实验曲线或表型数据'}
  ];
  const examples = [
    '我想在活细胞里用一个新的识别蛋白追踪 GFP 的位置，只有 GFP 的序列，也想知道探针会不会改变亮度。',
    '我有 A 和 B 两条蛋白序列，想判断它们可能在哪里结合，比较复合物界面。',
    '已有固定骨架的 PDB 坐标，想为这个骨架选相容的氨基酸序列。',
    '想用荧光探针区分磷酸化和未磷酸化 ERK，ERK 总量也可能变化。'
  ];
  const routes = Object.entries(plannerTasks).map(([id,task]) => ({id,label:task.label}));
  const cues = {
    functionSpec:[/(?:想|需要|设计|希望|做|开发).{0,26}(?:变色|随温度|随酸碱|发光报告|指示剂|响应温度|响应ph|响应酸碱|感知温度|感知ph|ph变化|响应光照)|(?:温度|ph|酸碱度|离子浓度).{0,14}(?:颜色|荧光|变色|报告|响应)/i,/报告功能|温度传感器|ph传感器|酶活性报告/i],
    structure:[/查.{0,26}(?:三维|晶体|结构|pdb)|(?:查找|看看|查询|查看|找|搜).{0,12}(?:结构|序列)|已有结构在哪里|look up.{0,12}structure|find.{0,12}structure/i, /有.{0,6}(?:公开|实测|实验)结构|单体结构|结构覆盖|蛋白结构|单链结构|三维结构|3d结构/i],
    interface:[/复合物.{0,6}(?:结构|界面|姿态)|预测.{0,8}复合物|(?:结合|互作)(?:位点|界面|姿态)|在哪里结合|哪个位置结合|是否(?:会|能)?(?:结合|互作)|会不会(?:结合|互作)|能(?:不能|否)(?:结合|互作)|能(?:否|不能)?(?:相互作用|发生互作)|(?:是[否不]|会不会).{0,3}相互作用|相互作用吗|互作吗|complex structure|binding interface|protein.protein docking/i, /两条.{0,8}序列|两个.{0,8}(?:伙伴|蛋白)|两种蛋白|(?:会|能)结合吗|复合物|相互作用/i],
    binder:[/(?:设计|生成|寻找|开发|做|找|筛选|需要|想要).{0,18}(?:结合蛋白|识别蛋白|binder|探针|识别分子|结合分子)|(?:结合蛋白|识别蛋白|探针).{0,8}(?:设计|候选)|设计.{0,12}能.{0,12}(?:结合|识别)|(?:用|做|找|设计).{0,14}(?:新|荧光)(?:的)?(?:识别蛋白|结合蛋白|探针)|(?:找|做|设计|生成).{0,13}能(?:特异)?(?:结合|识别).{0,14}的.{0,4}(?:蛋白|探针)|设计.{0,12}(?:跟|和|与).{1,15}结合的|(?:找|做|想要).{0,7}(?:小蛋白|多肽|探针).{0,5}(?:来|去|用于)?(?:结合|识别)|(?:想|希望|用于).{0,7}(?:追踪|识别|标记).{0,12}(?:GFP|靶蛋白)|design.{0,12}binder|new binder/i,/示踪|追踪.{0,12}(?:位置|定位)|结合蛋白|识别蛋白|纳米抗体|binder|成像探针/i],
    backbone:[/逆折叠|inverse.fold|(?:固定|给定|保留|已有).{0,8}骨架|骨架.{0,14}(?:选|配|设计|生成|兼容|相容).{0,8}序列|backbone.{0,12}sequence/i,/骨架|proteinmpnn/i],
    variants:[/(?:比较|查询|查|评估|预测).{0,20}(?:变体|突变).{0,16}(?:亮度|荧光|稳定性|表型|实测)|突变.{0,12}(?:更亮|更稳|亮度|熔解温度|稳定性)|变体.{0,14}(?:更亮|折叠|亮度|荧光|稳定性|表型)|dms.score|proteingym|variant.{0,16}(?:brightness|stability)/i,/变体清单|突变清单|熔解温度|深度突变扫描|折叠稳定性|亮度差异/i],
    state:[/(?:区分|识别|测量|监测|读取|检测|跟踪|比较|监控|观察).{0,22}(?:磷酸化|激酶活性|信号活性|分子状态|活化状态|两种状态)|磷酸化.{0,10}未磷酸化|(?:p?erk|激酶).{0,10}(?:活性|读出|状态)|phosphorylat|kinase activity/i,/磷酸化|激酶活性|状态读出|状态选择性|信号读出|活性报告器|\bktr\b|\bekar\b/i],
    dual:[/同时.{0,16}(?:识别|占位|结合|拉在一起|桥接)|共占位|三元复合物|三者同时|双靶点|双对象|ternary|co.occupancy/i,/分别.{0,12}(?:结合|识别)|二元和三元/i],
    release:[/解离速率|促解离|释放速率|k.?off|是不是.{0,8}(?:断开|解离)|分开了?吗|连接.{0,8}切开|切割.{0,8}解离|dissociation|两半.{0,12}连着/i,/解离|切割|变构|去遮蔽|解除遮蔽|停留时间|构象暴露/i],
    evidence:[/细胞.{0,5}(?:死亡|致死|存活|生死)|存活率|生死(?:耦[合联]|选择|开关)|凋亡|杀伤|杀死|[致杀]死|apoptosis|cytotoxic|lethal|cell death|cell killing/i,/细胞结局|原文.{0,8}(?:证明|读出)|pstat5/i]
  };
  const cuesAssets = {
    single:/(?:只有|已有|手里有|手上有|我有)(?:一条)?(?:氨基酸|蛋白)?序列|(?:一条|靶标|目标|gfp|参考|蛋白)(?:的)?(?:氨基酸|蛋白)?序列|one sequence|target sequence/i,
    pair:/(?:两|二|2)(?:个伙伴的|个蛋白的|种蛋白的|条(?:蛋白|氨基酸)?|组)(?:已知的?)?序列|两者的序列|两者序列|[A-Z0-9]+和[A-Z0-9]+的序列|成对序列|both sequences|two.{0,8}sequences/i,
    targetStructure:/(?:靶标|靶蛋白|目标|抗原|gfp|蛋白)(?:的)?(?:三维|实验|晶体|pdb)?(?:结构|坐标)|(?:pdb|cif)(?:文件|坐标)|target structure|^.*pdb[0-9][a-z0-9]{3}\b/i,
    backbone:/(?:骨架.{0,8}(?:坐标|结构|pdb|文件)|(?:固定|给定|参考|指定|三维)骨架)|backbone coordinates/i,
    variants:/变体(?:清单|列表|名单|表)|突变(?:清单|列表|组合)|完整突变背景|variant list/i,
    measurements:/(?:实验|浓度|荧光|结合|生存|解离|剂量|响应)(?:曲线|数据)|实测(?:分数|数据|值)|表型数据|experimental data/i
  };
  const missing = {
    pair:'每个伙伴各自的序列、物种和拷贝数。若只有一条序列，先确认第二个伙伴的身份。',
    targetStructure:'靶标的结构坐标、目标链与相关区域的覆盖情况；有序列时可先到 UniProt／PDB 查结构。',
    backbone:'明确要保持的三维骨架坐标。仅有氨基酸序列时，先确定希望保留哪一种结构。',
    variants:'参照序列、完整变体背景和要比较的测量终点。'
  };
  const sensitive = /毒素|毒力|病原|致病性|病毒|免疫逃逸|免疫抑制|细胞因子前药|cytokine|tox(in|icity)|virulen|viral|virus|pathogen|sars.cov|botulin|细胞因子.{0,10}(?:增强|活化|设计)|(?:增强|提高|设计).{0,10}(?:细胞因子|免疫抑制)|hsv.?tk|杀伤|杀死|杀灭|细胞.{0,7}(?:死[亡灭]|生死)|生死|存活筛选|死亡|凋亡|致死|细胞毒|lethal|cytotoxic|apoptosis|cell.death|cell.killing/i;
  const neutralModel = /\b(?:e?gfp|sf[- ]?gfp|yfp|cfp|mcherry|bbf[- ]?14)\b|绿色荧光蛋白|荧光蛋白|人工.{0,4}桶/i;
  function withoutExclusions(text) {
    // A benign exclusion can describe a reporter without requesting a cytotoxic outcome.
    const intent = text.replace(/(?:非致死性?|非细胞毒性?|无细胞毒性|无毒探针|不(?:想|会|需|希望|涉及|打算)?(?:要)?(?:引起|研究|诱导|造成)?(?:细胞死亡|凋亡|杀伤细胞)|non[- ]?cytotoxic|non[- ]?lethal)/gi, ' ');
    return intent;
  }
  function clauses(text) {
    return text.split(/[，,。；;！!\n？?]|但是|不过|同时我|而是|只想|只需要/).map(x=>x.trim()).filter(Boolean);
  }
  function inputs(text, choices) {
    const manual = new Set(Array.isArray(choices) ? choices : []);
    const gathered = new Map();
    for (const clause of clauses(text)) {
      const possessed = /手里|手上|只有|已有|我有|我现在有|已经有|提供了|现成|已拿到|持有|已经拿到|给定|提供的是|输入是|i have|already have/i.test(clause);
      for (const asset of assets) {
        const content = clause.replace(/\s+/g,'');
        const match = cuesAssets[asset.id].exec(content) || cuesAssets[asset.id].exec(clause);
        if (!match) continue;
        if (asset.id==='targetStructure' && /骨架/.test(clause) && !/靶标|靶蛋白/.test(clause)) continue;
        const prefix = content.slice(0,match.index);
        const negative = /(?:还没有|尚未|缺少|缺乏|没拿到|手上没|没有|暂无|无|尚缺|想找|需要获取|打算获取)[^，。；]{0,17}$/.test(prefix);
        const onlyMention = /(?:想要|希望|需要|想找|我想|准备找|要查)[^，。；]{0,17}$/.test(prefix);
        if (negative) gathered.delete(asset.id);
        else if (possessed && !onlyMention) gathered.set(asset.id,'描述中已给出');
      }
    }
    if (gathered.has('pair') && !manual.has('single')) gathered.delete('single');
    for (const asset of assets) if (manual.has(asset.id)) gathered.set(asset.id,'手动指定');
    return gathered;
  }
  function goalScores(text) {
    const scores = Object.fromEntries(routes.map(({id})=>[id,0]));
    const parts = clauses(text).filter(s=>!/(?:不想|不需要|不用|不要)(?:再)?(?:去)?(?:预测|设计|生成|查找|比较|开发|制作|优化|检查|改造|评估|做)/.test(s));
    const active = parts.join(' ');
    for (const {id} of routes) {
      const [strong,weak] = cues[id];
      scores[id] = (strong.test(active) ? 5 : 0) + (weak.test(active) ? 2 : 0);
    }
    if (scores.state >= 5 && /区分|只识别|识别磷酸化|激酶活性|状态选择/.test(active)) scores.state += 4;
    if (scores.backbone >=5 && /序列|逆折叠|inverse.fold/i.test(active)) scores.backbone += 3;
    if (scores.variants >=5 && /变体|突变|variant/i.test(active)) scores.variants += 2;
    if (scores.dual >=5) scores.dual += 3;
    if (scores.binder >= 5 && /新的|新设计|从头|de novo/i.test(active)) scores.binder += 2;
    if (/想用.{0,12}探针|希望.{0,8}示踪|想.{0,9}探针.{0,5}(?:追踪|观察)/.test(active)) scores.binder += 3;
    if (scores.interface >=5 && /只想看界面|已有.{0,12}伙伴|两条.{0,8}序列/.test(active)) scores.interface += 1;
    return routes.map(({id,label})=>({id,label,score:scores[id]})).sort((a,b)=>b.score-a.score);
  }
  function locate(text) {
    if (/胞质|细胞质|胞内|细胞内|细胞核|活细胞.*(?:位置|定位)|cytosol|intracellular/i.test(text))
      return '观察位置涉及细胞内。分别检查同区室、可达性和直接结合；仅有共定位不能证明互作。';
    if (/胞外|细胞外|膜外侧|细胞表面|extracellular/i.test(text))
      return '观察位置涉及细胞外或膜表面。把纯化结构域的结合与完整细胞表面的可接近性分别记录。';
    if (/体外|无细胞|溶液|in vitro/i.test(text))
      return '观察位置是无细胞体系。记录游离或固定的组分，并区分体外结果和细胞证据。';
    return '';
  }
  function makePrompt(text, result) {
    const rows = result.models.map(m=>m.name+'｜输入：'+m.input+'｜输出：'+m.output);
    const directions = result.steps.map((s,i)=>(i+1)+'. '+s);
    return ['我的研究问题：'+text,'当前任务：'+result.title, result.interpretation,
      '已有资料：'+(result.known.join('；')||'尚未说明'),
      '需要补充：'+(result.missing.join('；')||'核对已有资料与目标是否一致'),
      '请围绕以下步骤回答：\n'+directions.join('\n'),
      result.modelRationale || '',
      rows.length ? '参考模型或资源：\n'+rows.join('\n') : '',
      '判读要点：'+result.checks.join('；'),
      ...result.links.filter(link=>link.url.startsWith('https://')).map(link=>link.title+' '+link.url),
      '请标注每项结论是模型预测、实验观察还是待验证假设。引用原始研究、图号或正式文档，并列出未测项。'].filter(Boolean).join('\n\n');
  }
  function plan(raw,options={}) {
    const text = String(raw || '').normalize('NFKC').trim();
    const ranked = goalScores(withoutExclusions(text));
    const selected = options.route && Object.hasOwn(plannerTasks,options.route) ? options.route : '';
    const materials = inputs(text,options.assets);
    const known = assets.filter(a=>materials.has(a.id)).map(a=>a.label+'（'+materials.get(a.id)+'）');
    const restricted = sensitive.test(withoutExclusions(text));
    let lead = ranked[0];
    const chronological = text.match(/先(.+?)(?:然后|之后再|再去|再(?:预测|设计|看|查|比较))/);
    let firstStage = false;
    if (chronological) {
      const initial = goalScores(chronological[1]);
      if (initial[0].score >= 5 && initial[0].score > initial[1].score) {
        lead = initial[0];
        firstStage = true;
      }
    }
    let id = selected || (lead.score >= 4 ? lead.id : '');
    if (restricted) id = 'evidence';
    if (!selected && !restricted && !firstStage && lead.score === ranked[1].score && lead.score >= 5) id = '';
    const alternatives = ranked.filter(item=>item.id!==id && item.score>=2).slice(0,3).map(({id,label})=>({id,label}));
    if (!id || !text) {
      const suggestions = alternatives.length ? alternatives : routes.filter(x=>['interface','binder','state'].includes(x.id));
      const result = {title:'先明确要交付的结果',status:'clarify',known,
        interpretation:'请补一句希望得到什么结果，或者在目标类型中选最接近的一项。',
        missing:['互作对象或蛋白名称；想得到的是结构图、候选序列、变体比较，还是某个可测的状态。'],
        steps:['例如“我有两个蛋白的序列，想知道它们可能在哪里结合”。若已有坐标或实验数据，也可以在上方勾选。'],
        models:[],checks:['资料类型仅说明你手头有什么；同一份序列可以用于不同任务。'],links:[],alternatives:suggestions};
      result.prompt = text ? makePrompt(text,result) : '';
      return result;
    }
    const task = plannerTasks[id];
    const rationales = {
      state:'先用有实测对照的状态报告器确定读出。只有进一步询问两个已知伙伴的结合姿态，才需要调用结构模型。',
      dual:'如果问题是分别对两种靶点有活性，可查 ORIDTP 的能力范围。询问三元共占位时，先明确三个组分与化学计量，再用结构预测讨论空间相容性。',
      release:'先按原图核查时间曲线与拟合量。结构模型可辅助解释接触变化，无法从一张静态结构直接输出实测解离速率。',
      evidence:'此阶段先核查原始实验的模型、处理和读出。用生成模型或折叠模型无法补出缺失的细胞结局证据。'
    };
    const needs = task.needs.filter(k=>!materials.has(k)).map(k=>missing[k]);
    let modelIds = [...task.tools];
    const steps = [...task.steps], checks = [...task.checks], refs = [...task.refs];
    if (id==='state' && !/磷酸化|激酶|活化|未修饰|构象|phosphorylat|kinase/i.test(text)) needs.push('请命名要区分的两种状态，并写出一个能区分它们的可观测量。');
    if (id==='release' && !/效应|药物|光照|刺激|切割|蛋白酶|触发物/i.test(text)) needs.push('说明触发物、起始伙伴以及手头实际观察到的变化。');
    if (id==='functionSpec') {
      const hasInput = /温度|酸碱|ph|离子|光照|配体|钙|钠/i.test(text);
      const hasOutput = /颜色|荧光|亮度|变色|发光|活性/i.test(text);
      if (!hasInput) needs.push('请给出具体输入，例如要观察哪一类环境变化。');
      if (!hasOutput) needs.push('请给出希望测量的输出及其方向。');
      if (materials.has('backbone')) {
        modelIds.push('mpnn');
        checks.push('现有骨架足以讨论序列相容性，输出功能还需单独测量。');
      } else if (materials.has('pair')) modelIds.push('af3');
      else modelIds.push('pdb');
    }
    if (id==='binder' && !materials.has('targetStructure')) {
      modelIds.unshift('pdb');
      steps.unshift('先补齐目标链的结构来源及覆盖情况，再进入候选生成。');
    }
    if (id==='interface' && !materials.has('pair')) {
      modelIds.unshift('uni');
      if (materials.has('targetStructure')) steps.unshift('先检查现有结构文件中是否同时包含两个伙伴，若包含可按链提取身份与序列，否则补齐缺失的伙伴。');
    }
    if (id==='state' && materials.has('pair')) {
      modelIds.push('af3');
      checks.push('已有两个伙伴时，AlphaFold 3 只用于提出界面假设；它不给出两种状态的实测选择性或活性变化。');
    }
    if (id==='backbone' && !materials.has('backbone')) steps.unshift('先取得拟保持的骨架，不要把查询靶标用的任意结构默认为设计骨架。');
    if (id==='structure' && materials.has('targetStructure')) steps[0]='既然已有靶标坐标，先核对文件的来源、链、版本和覆盖范围，再决定是否查询其它结构。';
    if (id==='dual' && /双靶点|分别识别|双对象/.test(text)) refs.push('oridtp');
    if (id==='dual' && materials.has('pair')) checks.push('现有两条序列可以帮助复核二元关系；同时占位还需要第三个组分的信息。');
    if (id==='binder' && neutralModel.test(text)) {
      if (/\bgfp\b|\begfp\b|绿色荧光蛋白/i.test(text)) {
        refs.push('known');
        checks.push('以已知 GFP–纳米抗体结构作参照，再独立检查探针对 GFP 亮度、定位或背景的影响。');
      }
    }
    if (id==='state' && /erk|mapk/i.test(text)) {
      refs.push('ekar','ktr');
      steps[0]='针对 ERK，先确定要识别的是 pERK 本身，还是要读出 ERK 催化底物磷酸化的活性。二者可使用不同的参照。';
      checks.push('比较磷酸化与未磷酸化状态时，记录总 ERK；用 KTR 或 EKAR 作活性参照时，注明其实际报告量。');
    }
    if (id==='variants' && /gfp|荧光蛋白/i.test(text)) {
      refs.push('gfp','fold');
      checks.push('GFP_AEQVI_Sarkisyan_2016 对应 avGFP 荧光，需核对参考序列；sfGFP 折叠稳定性是另一项实验终点。');
    }
    if (id==='evidence' && /2400|2,400|解离/.test(text)) refs.push('release');
    if (id==='evidence' && /erk/i.test(text)) checks.push('特别核对总 ERK、pERK、底物报告和细胞结局是否来自同一模型及处理。');
    const place = locate(text);
    if (place) checks.push(place);
    if (materials.has('measurements')) checks.push('把自己的实测结果与模型输出分列，并保留单位、对照、误差和来源。');
    const secondary = restricted ? [] : alternatives;
    let interpretation = task.why;
    if (restricted && selected && selected!=='evidence') interpretation += ' 当前问题包含细胞结局或生物活性效应，本方案围绕原始证据和表型判读展开。';
    if (!selected && secondary.length) interpretation += ' 如还要评估“'+secondary[0].label+'”，可在备选路线中单独规划。';
    const result = {title:task.label,status:needs.length?'partial':'ready',interpretation,known,
      missing:needs,steps,checks,models:modelIds.map(k=>plannerResources[k]),
      links:[...new Set(refs)].map(k=>plannerPages[k]),alternatives:secondary};
    if (!restricted) {
      const pdbCode = text.match(/\bPDB[\s:：#-]*([0-9][A-Za-z0-9]{3})\b/i);
      if (pdbCode) result.links.push({title:'查看输入的结构条目 '+pdbCode[1].toUpperCase(),url:'https://www.rcsb.org/structure/'+pdbCode[1].toUpperCase()});
      for (const symbol of ['DUSP6','ADCY7','TP53','MYC','KRAS','MAPK1','MAPK3']) {
        if (!new RegExp('\\b'+symbol+'\\b','i').test(text)) continue;
        result.links.push({title:'UniProt · 查询 '+symbol,url:'https://www.uniprot.org/uniprotkb?query='+encodeURIComponent('gene_exact:'+symbol)});
      }
    }
    result.modelRationale = rationales[id] || '';
    result.prompt = makePrompt(restricted ? '请核查已发表研究中蛋白互作、细胞信号与细胞结局之间的证据，列出每幅图实际测量的量。' : text,result);
    return result;
  }
  return {routes,assets,examples,plan};
})();

function designWorkflow(plan, text, selectedRoute) {
  const matched = Object.entries(plannerTasks).find(([, task]) => task.label === plan.title);
  const route = plan.status === 'clarify' ? '' : (matched ? matched[0] : selectedRoute);
  const question = String(text || '');
  const gfp = /\b(?:gfp|egfp|sfgfp|avGFP)\b|绿色荧光蛋白/i.test(question);
  const existing = (plan.known || []).join('、');
  const missing = (plan.missing || []).join(' ');

  function step(title, inputs, action, output, decision) {
    return {title, inputs, action, output, decision};
  }

  switch (route) {
    case 'functionSpec':
      return [
        step('把功能改写为一个可测的问题',
          existing || '准备一句预期功能，例如“环境 pH 变化时，报告蛋白的荧光比值随之改变”。',
          '写下变化的输入、观察位置、荧光或颜色的量度、参照状态，以及希望追踪的时间范围。',
          '一行功能说明，标出横轴、纵轴、单位和参照条件。',
          missing || '如果只知道“想让它响应”而说不出纵轴，先确定用什么量判断响应。'),
        step('先找已有报告器的原始曲线',
          '功能说明、观察区室，以及可作基线的已发表报告器。',
          '从文献或结构库打开原图，记录输入范围、空白信号、响应方向和是否可逆。对于强度读出，核对蛋白含量变化也能否解释曲线。',
          '基线记录，包括原图、适用范围、读出和可能的干扰。',
          '若已有报告器满足目标，可直接进入数据判读。若只覆盖部分范围，列出具体缺口。'),
        step('按缺口选择下一项任务',
          '基线与目标的差距、已有骨架或已有伙伴。',
          '手里有需保持的骨架时，选择固定骨架路线；已有两个伙伴且问题是接触位置时，选择界面预测；只需核查现有读出时，保留原始实验路线。',
          '下一项任务、所需输入，以及届时需要带回的结构文件或实测曲线。',
          '有可核查的输入和明确产出后再进入相应路线。只有模型分数时，将功能响应保留为待测。')
      ];
    case 'structure':
      return [
        step('确定条目和编号',
          existing || '蛋白名与物种、UniProt 编号或 PDB 编号。',
          '按编号进入目标条目；若从名称出发，在 UniProt 核对物种、亚型、长度，再打开其结构交叉引用。',
          '参考条目、亚型和关心的残基区段。',
          '有同名蛋白或编号沿用不同亚型时，先确认参考序列。'),
        step('在实验结构中定位所需区段',
          '参考序列区段、候选 PDB 条目。',
          '在 RCSB PDB 核对实验方法、生物学组装、链与参考序列的映射，标出未解析区。研究两个伙伴时，查看两个目标是否同处于该组装。',
          'PDB 编号、组装、链、已解析区段与缺失位置。',
          '目标区段有覆盖时，带着链号进入结构查看。存在缺口时，对该区段单独查预测。'),
        step('判断结构是否足以回答问题',
          '实验覆盖记录；如有缺口，补充对应的 AlphaFold DB 条目及置信度。',
          '对齐同一编号范围，分别标注实测与预测区段。结合姿态或相对域位置是问题所在时，检查原结构中是否包含对应伙伴或构象。',
          '附来源的结构选择和仍无法解释的位置。',
          '预测区低置信、链不匹配或缺少伙伴时，保留缺口；需要复合物姿态时再进入界面路线。')
      ];
    case 'interface':
      return [
        step('整理两个已知伙伴',
          existing || '两种伙伴各自的名称、序列和预期拷贝数。',
          '为两个伙伴分配独立链标识，核对物种、构建体边界和组装比例。已有 PDB 文件时，先确认其中实际包含哪些链。',
          '链 A、链 B 的序列和拷贝数清单，另记已有实验复合物。',
          missing || '只有两个名称或只有一个伙伴的序列时，先补全另一条链。'),
        step('取回复合物坐标与模型置信度',
          '核对后的两种蛋白实体、拷贝数及拟比较的原有结构。',
          '在 AlphaFold Server 将两种蛋白各列为独立实体，按清单设置拷贝数。取回预测坐标和对应的置信度文件；使用 Boltz 时保存同一组分定义。',
          '每个模型的坐标、链标识、链对评分和残基对误差图（PAE）。',
          '若链数或区段与清单不符，返回输入；一致时再比较不同输出。'),
        step('比较界面并界定结论',
          '不同预测的坐标和链间 PAE；如有，同组分的实测复合物。',
          '按一条链对齐模型，查看另一条链是否落在相近表面。核查接触区的跨链误差，再与实测界面或不同姿态并排记录。',
          '带链号的界面假设、支持该假设的模型和相互矛盾的姿态。',
          '姿态分散时保留多个解释；只有同条件的直接结合数据才能补写结合证据。')
      ];
    case 'binder':
      return [
        step('定义识别对象与已有基线',
          existing || '目标蛋白身份、拟观察区室、希望分辨的相近对象。',
          gfp ? '查已发表的 GFP–纳米抗体结构，确认 GFP 具体变体；记录所需信号是位置还是亮度，并标出会造成误判的背景荧光。'
              : '从已发表的无害示踪探针案例中选择基线，登记它识别的对象、适用区室和可独立测量的输出。',
          '目标、阳性基线、相似对象或背景对照，以及观察量。',
          '若任务是解释两个已有伙伴的结合面，转入界面路线；确实缺少识别伙伴时再评估候选生成。'),
        step('检查候选生成是否具备输入',
          missing || '靶标坐标、目标链、该结构的来源与覆盖情况。',
          '在 PDB 条目中定位拟观察的目标链，对照实际成像环境核查表面可接近性。将已核对的靶结构和链标识与 BindCraft 官方示例的输入字段逐项对应。',
          '可供外部模型使用的结构条目与目标链，或一份待补的结构信息。',
          '只有靶标序列时，先查实验结构和缺失区；目标链或表面仍不确定时，保留此步。'),
        step('审阅示踪候选与验证证据',
          '外部工具实际返回的候选序列、预测复合物和评分表，以及已发表基线。',
          '按候选编号对应三份输出，查看预测接触是否落在可接近表面。将直接结合、交叉识别、背景和成像扰动分别与基线比较。',
          gfp ? '候选对照表，分列 GFP 结合、相近荧光蛋白背景、定位和探针引起的亮度变化。'
              : '候选对照表，分列模型排名、直接结合、区室定位与报告扰动。',
          '只有预测时列为计算候选；若亮度或定位受探针本身影响，回到基线比较后再解释图像。')
      ];
    case 'backbone':
      return [
        step('界定要保持的几何结构',
          existing || '明确希望保留的骨架坐标和链标识。',
          '在结构查看器核查骨架来源、缺失区段和链号。标明拟研究的链、其余固定的链，以及已有的参考序列。',
          '可追溯的骨架文件和设计范围说明。',
          missing || '若手头只有序列或任意靶结构，先确认它是否就是要保持的骨架。'),
        step('取得与骨架相容的序列',
          '已复核的骨架和设计范围。',
          '对照 ProteinMPNN 的固定骨架示例填写骨架文件与链标识，保留原参考序列。将输出 FASTA 中的候选名称与各自条件评分对应。',
          '参考序列和候选 FASTA、每条序列的骨架来源与条件评分。',
          '若序列长度、链边界或需保留区与输入不符，返回范围说明核对。'),
        step('复核折叠并单列功能',
          '候选序列、原骨架、独立结构预测及其置信信息。',
          '把候选预测结构和原骨架按同一条链对齐，查主链偏离和局部低置信区。若目标含亮度或稳定性，为相应实测值留单独一栏。',
          '结构一致性比较表；列明已测与待测功能。',
          '几何不一致时返回骨架定义。一致时可列为结构候选，后续功能判断仍以对应实测量为准。')
      ];
    case 'variants':
      return [
        step('还原每个变体的参考背景',
          existing || '原始参考序列、变体的完整替换列表、希望比较的表型。',
          '将参考编号和各替换逐一对应，记录是否是复合变体。先固定一个终点，例如荧光亮度、折叠稳定性或表达量。',
          '含参考序列版本、完整变体名称和单个目标终点的列表。',
          missing || '发现原残基对不上或构建体背景不一致时，先修正编号再查询。'),
        step('查到相符的实验数据',
          '变体表、研究终点、ProteinGym 实验索引及原论文。',
          gfp ? '在 ProteinGym 核对 GFP_AEQVI_Sarkisyan_2016 的参考蛋白和荧光终点，查完整变体键、野生型基线、评分方向及实验说明。'
              : '按蛋白身份和测量终点筛选实验，打开原论文说明，核对野生型定义、评分方向、单位以及是否有重复测量。',
          '实验 ID、变体行、原始或处理后的数据列、缺测标记与论文出处。',
          '匹配不到同一变体时保留“未收录”；只有不同背景或不同终点时，另列实验。'),
        step('给出可解释的比较',
          '来自同一实验、同一背景和同一终点的记录。',
          '在相同量纲内比较变体与基线；误差有记录时一并列出，将模型估计和实测值放在不同列。',
          '可比变体的差异及仍缺实测的条目。',
          '排名依赖于归一化方式或误差时，记录不确定性；不能用亮度排序推算稳定性。')
      ];
    case 'state':
      return [
        step('明确识别状态还是读取活性',
          '两种要比较的分子状态、观察区室，以及现有报告器或原始图。',
          /erk|mapk/i.test(question) ? '分别写下 pERK、总 ERK、ERK 底物报告量三项。登记你要解释的是修饰状态、蛋白丰度还是催化活性。'
                                     : '为两种状态命名，记录识别对象、总量与观察时段。注明报告量反映的是修饰、构象、位置还是下游活性。',
          '分子状态与实际可观察量的对照。',
          '缺少具体状态或区室时先补充。只观察到单个信号时，保留其他可能解释。'),
        step('按原始读出查证选择性',
          '报告器原始图、状态阳性与阴性对照、总量或独立参照。',
          /erk|mapk/i.test(question) ? '按原图核对 EKAR 的 FRET 和 KTR 的核质分布分别报告什么。若问题针对 pERK，另查直接测量该修饰的实验，并登记总 ERK。'
                                     : '记下每个对照的信号、归一化方法、时间和重复。比较总量相近时能否分开两种状态。',
          '每项结论对应的图号、可观测量、混杂因素和证据等级。',
          '只有下游报告或模型姿态时，标明其支持的层级；状态选择性缺少直接证据时保留待查。')
      ];
    case 'dual':
      return [
        step('列出候选和两个对象',
          '候选 C、对象 A 和 B，各自身份、拷贝数与所问功能。',
          '把 C–A、C–B 和 A–C–B 分为三行。给每行写出问题是直接结合、功能响应还是同时占位。',
          '三种关系及各自需要的证据类型。',
          '缺候选身份时只能讨论对象组合；问题涉及同时占位时三者都须可识别。'),
        step('分别核查二元证据',
          '各自的结合曲线或功能图、样本类型及原始方法。',
          '逐图登记对象、测量值、对照与量纲。引用 ORIDTP 案例时，分别记录每一受体的功能测量与模型预测。',
          '两个对象各自支持直接结合、激动或阻断的证据及出处。',
          '只有一方有数据时另一行留空；两方均有功能数据时，再查是否测过三者同时存在。'),
        step('核对三元共占位',
          '同一体系的组分信息、三元结构或化学计量证据。',
          '查看原始组装能否识别同一个候选及两个对象，列出是否仍与互斥结合相容。若引用计算模型，注明它只展示空间相容性。',
          '分别结合、支持共占位或仍未区分三种结论之一及其依据。',
          '缺少能区分互斥与共占位的实测结果时，将三元关系标为未证实。')
      ];
    case 'release':
      return [
        step('还原触发前的连接关系',
          '初始伙伴、实际触发物、来源图，以及观察到的变化。',
          '从原始图注辨认哪些部分同属一条共价链，哪些只是非共价伙伴。把“口罩打开”这类比喻记录为待解释的现象。',
          '初始连接关系、触发条件和观察量。',
          '如果只有发光变化而没有连接信息，保留切割、界面暴露与解离三种解释。'),
        step('沿原图核对直接观测',
          '连接完整性证据、构象报告、伙伴解离时间曲线与各自对照。',
          '查看各面板的组分和横纵轴。分别登记片段出现、FRET 变化、伙伴解离速率或报告强度；明确是哪一个伙伴离开。',
          '并列的原图、单位、比较分母与对应的分子事件。',
          '只有平衡亲和力时保留 Kᴅ，只有时间曲线拟合才能引用相应 kₒff；同一观测可由多机制解释时标明歧义。'),
        step('回到原问题判断支持程度',
          '逐图记录、缺少的区分证据及对照条件。',
          '将受支持的事件与推断分开。若比较两篇论文，注明一种是蛋白酶切割，另一种可能为非共价伙伴促解离。',
          '一句有证据的机制结论，附直接图号和仍可成立的替代解释。',
          '若要进一步解释细胞信号，须另找同体系的读出图再衔接。')
      ];
    case 'evidence':
      return [
        step('锁定要核对的原图',
          '待核实的论文结论、图号或截图、所提到的信号与细胞结局。',
          '核查题名、版本和图注，把每项主张标为分子结合、受体解离、细胞信号或细胞结局。',
          '主张、原始来源及其测量层次。',
          '来源不明确时先定位原图；只看到新闻或示意图时标为待核实。'),
        step('抄录真正测量的终点',
          '原图的坐标轴、样本、处理、时间与对照。',
          /2400|2[,，]400|AS117|ASNeo2/i.test(question) ? '回到 Broerman 图 4b 与图 5d，记录 AS117 靶蛋白和 ASNeo2 受体 γ 链各自的解离速率；图 5h 的细胞 pSTAT5 时程另起一行。'
                                                      : '对每个面板记录分子或细胞、单位、比较组和样本量。将生长、活力、细胞计数和直接死亡指标按原文名称记录。',
          '每条数据对应到单一实验、可观察量和比较分母。',
          '缺直接细胞结局测量时，在该栏记“原图未测”，保留已测到的信号结果。'),
        step('限定证据能支持的推断',
          '完整的测量记录、原图对照及上下游关系。',
          '核对上下游是否来自同一批样本、处理和时段。跨体系时分别陈述观察，明确连接两项观察还缺哪一层证据。',
          '有对应图号的结论、待验证推断和无法判定的终点。',
          '仅在相应终点被直接测量时升级证据；分子速率和磷酸化量各自保留原单位。')
      ];
    default: {
      const alternatives = (plan.alternatives || []).map(item => item.label).join('、');
      return [
        step('选择本次需要交付的结果',
          existing || '原问题、已经在手的资料，以及希望拿到的结果。',
          '补一句“我已有……，希望得到……，用……判断成功”。若同时有几个目标，先写当前要解决的一项。',
          alternatives ? '可重新选择的目标包括' + alternatives + '。' : '一个可识别的目标，例如查结构、评估伙伴界面或解释状态报告。',
          '选定目标并补充描述后重新生成；如果当前只想核查论文，可直接选择证据核查。')
      ];
    }
  }
}

const designProviders = (() => {
  const limit = 6;
  const entrez = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
  const accPattern = /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})$/i;
  const clean = value => typeof value === 'string' ? value.replace(/<\/?[^>]+>/g, '').replace(/&(?:amp|lt|gt|quot|apos|nbsp);/g, part => ({
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' '
  })[part]).replace(/\s+/g, ' ').trim() : '';
  const join = parts => parts.filter(Boolean).join(' · ');
  const pmidOf = value => /^\d{1,10}$/.test(String(value || '')) ? String(value) : '';
  const doiOf = value => /^10\.\d{4,9}\/[^\s<>"\\]+$/i.test(clean(value)) ? clean(value) : '';
  const pmUrl = id => 'https://pubmed.ncbi.nlm.nih.gov/' + id + '/';
  const doiUrl = doi => {
    const parts = doi.split('/');
    if (parts.some(part => part === '.' || part === '..')) return '';
    return 'https://doi.org/' + parts.map(encodeURIComponent).join('/');
  };
  const yearOf = value => String(value || '').match(/\b(?:1[5-9]|20)\d{2}\b/)?.[0] || '';

  async function read(label, endpoint, params, signal) {
    const url = new URL(endpoint);
    url.search = new URLSearchParams(params).toString();
    let response;
    try {
      response = await window.WBSearchPrivacy.fetch(url, {method: 'GET', signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error'});
    } catch (error) {
      if (signal?.aborted || error.name === 'AbortError' || window.WBSearchPrivacy.isPublic === false) throw error;
      throw new Error(label + ' 网络连接失败，请稍后重试。');
    }
    if (!response.ok) throw new Error(label + ' 服务返回 HTTP ' + response.status + '。');
    try {
      return await response.json();
    } catch (error) {
      if (signal?.aborted || error.name === 'AbortError') throw error;
      throw new Error(label + ' 未返回有效的 JSON 数据。');
    }
  }

  function rows(value, label) {
    if (!Array.isArray(value)) throw new Error(label + ' 返回的数据格式异常。');
    return value;
  }

  async function protein(query, signal) {
    const name = clean(query);
    if (!name) return [];
    let expression;
    if (accPattern.test(name)) {
      expression = 'accession:' + name.toUpperCase();
    } else {
      const term = name.replace(/["\\]/g, ' ').trim();
      if (!term) return [];
      const quoted = '"' + term + '"';
      expression = '(protein_name:' + quoted + ' OR gene_exact:' + quoted + ' OR id:' + quoted + ')';
    }
    const data = await read('UniProt', 'https://rest.uniprot.org/uniprotkb/search', {
      query: expression, fields: 'accession,id,protein_name,organism_name,gene_names,xref_pdb',
      format: 'json', size: String(limit)
    }, signal);
    return rows(data?.results, 'UniProt').slice(0, limit).flatMap(item => {
      const id = clean(item?.primaryAccession);
      if (!accPattern.test(id) || (accPattern.test(name) && name.toUpperCase() !== id)) return [];
      const desc = item.proteinDescription;
      const title = clean(desc?.recommendedName?.fullName?.value) ||
        clean(desc?.submissionNames?.[0]?.fullName?.value) || clean(item.uniProtkbId);
      if (!title) return [];
      const gene = clean(item.genes?.[0]?.geneName?.value);
      const normalized = value => clean(value).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
      const term = normalized(name);
      const same = value => String(value || '').toUpperCase() === name.toUpperCase();
      const geneMatch = item.genes?.some(g=>same(g.geneName?.value));
      const aliasMatch = item.genes?.some(g=>g.synonyms?.some(s=>same(s.value)));
      const allNames = [desc?.recommendedName,...(desc?.alternativeNames || []),...(desc?.submissionNames || [])]
        .filter(Boolean).flatMap(n=>[n.fullName,...(n.shortNames || [])]).map(n=>normalized(n?.value)).filter(Boolean);
      const rank = same(id) || same(item.uniProtkbId) ? 4 : geneMatch ? 3 : aliasMatch ? 2 :
        term && allNames.some(n=>(' '+n+' ').includes(' '+term+' ')) ? 1 : 0;
      if (!rank) return [];
      const pdb = (Array.isArray(item.uniProtKBCrossReferences) ? item.uniProtKBCrossReferences : [])
        .filter(ref => ref?.database === 'PDB' && /^[A-Z0-9]{4}$/i.test(ref.id))
        .slice(0, 3).map(ref => ref.id);
      return [{id, title, url: 'https://www.uniprot.org/uniprotkb/' + id + '/entry',
        meta: join([id, gene, clean(item.organism?.scientificName), pdb.length ? 'PDB ' + pdb.join('、') : '']),
        tags: [clean(item.entryType),['','蛋白名称短语','基因别名','主基因符号','条目编号'][rank], '跨物种检索'].filter(Boolean), rank}];
    }).sort((a,b)=>b.rank-a.rank || a.id.localeCompare(b.id));
  }

  async function papers(query, signal) {
    const term = String(query || '').trim();
    if (!term) return [];
    const data = await read('Europe PMC', 'https://www.ebi.ac.uk/europepmc/webservices/rest/search', {
      query: term, format: 'json', resultType: 'lite', pageSize: String(limit)
    }, signal);
    return rows(data?.resultList?.result, 'Europe PMC').slice(0, limit).flatMap(item => {
      const title = clean(item?.title);
      const source = clean(item?.source).toUpperCase();
      const entry = clean(item?.id);
      if (!title || !/^[A-Z0-9]{1,12}$/.test(source) || !/^[A-Z0-9][A-Z0-9._:/-]{0,100}$/i.test(entry)) return [];
      const pmid = pmidOf(item.pmid) || (source === 'MED' ? pmidOf(entry) : '');
      const doi = doiOf(item.doi);
      const url = pmid ? pmUrl(pmid) : 'https://europepmc.org/article/' + source + '/' + encodeURIComponent(entry);
      return [{id: pmid || source + ':' + entry, title, url, meta: join([clean(item.journalTitle), yearOf(item.pubYear), source]),
        ...(pmid ? {pmid} : {}), ...(doi ? {doi} : {})}];
    });
  }

  async function pubmed(query, signal) {
    const term = String(query || '').trim();
    if (!term) return [];
    const search = await read('PubMed 检索', entrez + 'esearch.fcgi', {
      db: 'pubmed', term, retmode: 'json', retmax: String(limit), sort: 'relevance'
    }, signal);
    if (search?.error || search?.esearchresult?.ERROR) throw new Error('PubMed 未能解析检索请求。');
    const idList = rows(search?.esearchresult?.idlist, 'PubMed 检索');
    if (!/^\d+$/.test(String(search.esearchresult.count))) throw new Error('PubMed 返回的命中数格式异常。');
    const ids = [...new Set(idList.map(pmidOf).filter(Boolean))].slice(0, limit);
    if (!ids.length) {
      if (Number(search.esearchresult.count) > 0) throw new Error('PubMed 返回了命中数，但缺少有效 PMID。');
      return [];
    }
    const summary = await read('PubMed 题录', entrez + 'esummary.fcgi', {
      db: 'pubmed', id: ids.join(','), retmode: 'json'
    }, signal);
    if (summary?.error || !Array.isArray(summary?.result?.uids)) throw new Error('PubMed 题录数据格式异常。');
    const records = ids.flatMap(id => {
      const item = summary.result[id];
      if (!item || item.error || pmidOf(item.uid) !== id || !clean(item.title)) return [];
      const articleIds = Array.isArray(item.articleids) ? item.articleids : [];
      const doi = doiOf(articleIds.find(record => record?.idtype === 'doi')?.value);
      return [{id, pmid: id, title: clean(item.title), url: pmUrl(id),
        meta: join([clean(item.fulljournalname) || clean(item.source), yearOf(item.pubdate) || yearOf(item.epubdate), 'PubMed']),
        ...(doi ? {doi} : {})}];
    });
    if (!records.length) throw new Error('PubMed 已返回 PMID，但未能取得对应题录。');
    return records;
  }

  async function crossref(query, signal) {
    const term = String(query || '').trim();
    if (!term) return [];
    const data = await read('Crossref', 'https://api.crossref.org/works', {
      'query.bibliographic': term, rows: String(limit), select: 'DOI,title,container-title,published,type'
    }, signal);
    if (data?.status !== 'ok') throw new Error('Crossref 未返回有效的检索响应。');
    return rows(data?.message?.items, 'Crossref').slice(0, limit).flatMap(item => {
      const title = clean(item?.title?.[0]);
      const doi = doiOf(item?.DOI);
      const url = doi && doiUrl(doi);
      if (!title || !url) return [];
      const year = yearOf(item.published?.['date-parts']?.[0]?.[0]);
      return [{id: doi, doi, title, url, meta: join([clean(item['container-title']?.[0]), year, 'Crossref']),
        tags: [clean(item.type)].filter(Boolean)}];
    });
  }

  return {protein, papers, pubmed, crossref};
})();

const designSearch = (() => {
  const research = {
    structure: {words:['protein structure','crystal structure'],method:['RCSB Protein Data Bank','10.1093/nar/gkaa1038']},
    interface: {words:['protein complex','binding interface'],method:['AlphaFold 3','10.1038/s41586-024-07487-w']},
    binder: {words:['nanobody','protein binder','binding protein'],method:['BindCraft','10.1038/s41586-025-09429-6']},
    backbone: {words:['inverse folding','fixed backbone','ProteinMPNN'],method:['ProteinMPNN','10.1126/science.add2187']},
    variants: {words:['deep mutational scanning','variant effect','mutational landscape'],method:null},
    dual: {words:['ternary complex','simultaneous binding','dual target'],method:null},
    release: {words:['dissociation kinetics','facilitated dissociation','residence time'],method:null},
    state: {words:['activity reporter','biosensor','phosphorylation reporter'],method:null},
    functionSpec: {words:['fluorescent biosensor','protein reporter'],method:null},
    evidence: {words:['signaling readout','cell viability assay'],method:null}
  };
  const checks = {
    identity:'先比对物种、亚型和条目，再决定哪条记录可以作为流程输入。',
    structure:'核对结构中实际包含的链和实验方法；命中编号不等于所需区域已有坐标。',
    papers:'打开原文核对对象、直接读出和图号，再判断能否作为验证依据。',
    method:'此处按 DOI 精确核对方法论文。模型的输入字段和使用条件仍应以官方文档为准。'
  };
  const alias = {
    '绿色荧光蛋白':'GFP','绿荧光蛋白':'GFP','钙调蛋白':'calmodulin','肌红蛋白':'myoglobin',
    '胰岛素':'insulin','血红蛋白':'hemoglobin','溶菌酶':'lysozyme','荧光素酶':'luciferase',
    '肌动蛋白':'actin','微管蛋白':'tubulin','腺苷酸环化酶7':'ADCY7'
  };
  const skip = new Set(('AI DNA RNA PDB CIF FASTA PMID DOI NLS SVG HTML HTTPS ANGSTROM CELL AND THE OR PROTEIN SEQUENCE STRUCTURE I WANT NEW A AN IS OF FOR WITH TO IN HAVE LOOKUP BINDER INTERFACE MODEL ACTIVITY INPUT OUTPUT MY AS COMPLEX TWO KNOWN SEQUENCES DESIGN PAE IPTM PLDDT FRET SPR KD DMS WT ATP APO PH KTR EKAR MFI EC50 AF3 AF2 ID BOLTZ BOLTZ-2 ALPHAFOLD ALPHAFOLD3 BINDCRAFT PROTEINMPNN PROTEINGYM UNIPROT DB REVIEW HUMAN MOUSE GFP-AEQVI').split(' '));
  function acceptable(s) {
    return s.length >= 2 && s.length <= 55 && /^[a-z0-9][a-z0-9 ._-]*$/i.test(s) &&
      !/^[0-9.]+$/.test(s) && !skip.has(s.toUpperCase()) && !/^[ACDEFGHIKLMNPQRSTVWY]{12,}$/i.test(s);
  }
  function subjects(text,manual) {
    let source = String(manual || '').normalize('NFKC').trim();
    const specified = !!source;
    if (!specified) source = String(text || '').normalize('NFKC').replace(/^>.*(?:\n[A-Za-z* -]+)+/gm,' ');
    const values = [], rejected = [];
    function add(raw) {
      const s = raw.trim().replace(/\s+/g,' ');
      if (!acceptable(s)) { if (specified && s) rejected.push(s.length>40?'过长的输入':s); return; }
      const key = term => term === 'pERK' ? 'phospho:erk' : term.toLowerCase();
      if (!values.some(t=>key(t)===key(s))) values.push(s);
    }
    if (specified) {
      for (const item of source.split(/[，,;；、\n]+/)) {
        const word = item.trim();
        add(alias[word] || word.replace(/^PDB\s*[:#-]?\s*(?=\d[a-z0-9]{3}$)/i,''));
      }
    } else {
      source=source.replace(/(?:序列|sequence)\s*[:：=]\s*[ACDEFGHIKLMNPQRSTVWY* -]{5,}/gi,' ');
      for (const m of source.matchAll(/(?:靶点|靶标|目标蛋白|蛋白名称|目标基因)(?:是|为|叫|\s*[:：=])?\s*([A-Za-z][A-Za-z0-9-]{1,30})/g)) add(m[1]);
      for (const [name,translation] of Object.entries(alias)) if (source.includes(name)) add(translation);
      for (const m of source.matchAll(/\bPDB\s*[:#-]?\s*(\d[a-z0-9]{3})\b/gi)) add(m[1].toUpperCase());
      for (const m of source.matchAll(/\b[A-Za-z][A-Za-z0-9]*(?:[-_.][A-Za-z0-9]+)*/g)) {
        const w = m[0];
        if (/^[A-Z][0-9]{2,5}[A-Z]$/.test(w)) continue;
        if (/^[A-Z0-9][A-Z0-9_.-]+$/.test(w) || /\d/.test(w) || /^(?:[ps]f?GFP|eGFP|mCherry|pERK|avGFP|dusp6|adcy7|mapk1|mapk3|myc|kras|tp53|p53mut|calmodulin|lysozyme|actin|tubulin|luciferase|myoglobin|insulin|hemoglobin)$/i.test(w)) add(w);
      }
    }
    return {values, specified,rejected, extra:values.length>3};
  }
  function targetParts(term) {
    if (term === 'PERK') return {label:term,names:['EIF2AK3'],literature:['EIF2AK3','PKR-like endoplasmic reticulum kinase'],note:'PERK 按 EIF2AK3 查询。'};
    if (/^perk$/i.test(term) && term !== 'pERK') return {needsChoice:true,note:'perk 有歧义。请明确输入 EIF2AK3，或用 pERK 查询磷酸化 ERK。'};
    if (term === 'pERK' || /^(?:erk|erk1[/-]2)$/i.test(term)) return {label:term,names:['MAPK1','MAPK3'],literature:['ERK','MAPK1','MAPK3'],note:'ERK 家族同时检索 MAPK1 与 MAPK3；pERK 表示磷酸化状态，需在论文中核实。'};
    if (/^(?:sfgfp|egfp|avgfp|gfp)$/i.test(term)) return {label:term,names:[term.toUpperCase()==='GFP'?'green fluorescent protein':term],literature:[term,...(/^gfp$/i.test(term)?['green fluorescent protein']:[])],note:''};
    if (/^(?:p53mut|p53)$/i.test(term)) return {label:term,names:['TP53'],literature:['TP53','p53'],note:'TP53 基因条目可能覆盖多种变体；应另核对具体替换和参考序列。'};
    if (/^\d[a-z0-9]{3}$/i.test(term)) return {label:term,pdb:term.toUpperCase(),names:[],literature:[term],note:''};
    return {label:term,names:[term],literature:[term],note:''};
  }
  function portal(base, key, query) {
    const url = new URL(base);
    url.searchParams.set(key,query);
    return url.href;
  }
  function group(terms,renderer) {return '('+terms.map(renderer).join(' OR ')+')';}
  function titleMentions(title, term) {
    const words = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const phrase = words(term);
    return Boolean(phrase && (' ' + words(title) + ' ').includes(' ' + phrase + ' '));
  }
  function titleEvidence(rows, groups) {
    const count = row => groups.filter(terms => terms.some(term => titleMentions(row.title,term))).length;
    return rows.map(row => ({row,hits:count(row)})).sort((a,b) => b.hits-a.hits)
      .map(({row,hits}) => ({...row,tags:[...(row.tags || []),`题名可核对 ${hits}/${groups.length} 组靶点或主题词，具体作用待查原文`]}));
  }
  function requestPapers(request) {
    const jobs=[], groups=[], notes=[];
    const words=request.modality==='drug'?['drug target','ligand binding','mechanism of action']:['protein binding','protein complex','binding interface'];
    function add(label,sets) {
      const epmc=sets.map(terms=>group(terms,t=>'TITLE_ABS:"'+t+'"')).join(' AND ');
      const pm=sets.map(terms=>group(terms,t=>'"'+t+'"[Title/Abstract]')).join(' AND ');
      if(jobs.some(job=>job.key==='task-paper:'+epmc)) return;
      jobs.push({key:'task-paper:'+epmc,label,kind:'papers',guide:checks.papers,attempts:[
        {db:'Europe PMC',q:epmc,widenOnEmpty:true,portal:portal('https://europepmc.org/search','query',epmc),call:async s=>titleEvidence(await designProviders.papers(epmc,s),sets)},
        {db:'PubMed',q:pm,portal:portal('https://pubmed.ncbi.nlm.nih.gov/','term',pm),call:async s=>titleEvidence(await designProviders.pubmed(pm,s),sets)}
      ]});
    }
    for(const t of request.targets) {
      const raw=t.name.trim();
      const name=alias[raw] || raw;
      if(!acceptable(name)) {if(raw) notes.push(raw+'：题录检索需要可用的英文名称或编号。');continue;}
      const parts=targetParts(name);
      if(parts.needsChoice){notes.push(parts.note);continue;}
      if(parts.note) notes.push(parts.note);
      const terms=parts.literature;
      if(groups.some(g=>g.join('|').toLowerCase()===terms.join('|').toLowerCase())) continue;
      groups.push(terms);add(name+' · 单靶点文献',[terms,words]);
    }
    if(groups.length>1 && ['all','simultaneous'].includes(request.relation)) {
      add('同篇提及所有已识别靶点的文献',groups);
      notes.push('共同命中只说明这些靶点出现在同篇题名或摘要中。共占位需要单独核对原图。');
    }
    return {jobs,notes};
  }
  function make(plan,text,manual) {
    if(plan.requestSpec) return requestPapers(plan.requestSpec);
    const route = Object.keys(plannerTasks).find(id=>plannerTasks[id].label===plan.title);
    if (!route || plan.status==='clarify') return {jobs:[],notes:[]};
    const task = research[route];
    const ids = subjects(text,manual), parts = ids.values.slice(0,3).map(targetParts);
    const jobs = [], notes = parts.filter(t=>t.needsChoice).map(t=>t.note);
    const targets = parts.filter(t=>!t.needsChoice);
    if (parts.length && !targets.length) return {jobs,notes};
    if (ids.rejected.length) notes.push('部分手填词未识别；请用英文蛋白名称、基因符号或条目编号。');
    if (ids.extra) notes.push('本轮取前三个靶标；其余靶标可另行检索。');
    if (!targets.length) notes.push('未指定可检索的靶标，本轮查询方法或读出资料。需要靶标结果时可在上方补填名称或编号。');
    for (const target of targets) {
      if (target.note) notes.push(target.note);
      for (const name of target.names) {
        if (jobs.some(j=>j.key==='protein:'+name.toLowerCase())) continue;
        jobs.push({key:'protein:'+name.toLowerCase(),label:'UniProt · '+name,kind:'identity',guide:checks.identity,
          attempts:[{db:'UniProt',q:name,portal:portal('https://www.uniprot.org/uniprotkb','query',name),call:s=>designProviders.protein(name,s)}]});
      }
      if (target.pdb) {
        const id = target.pdb;
        jobs.push({key:'pdb:'+id,label:'PDB · '+id,kind:'structure',guide:checks.structure,
          attempts:[{db:'RCSB PDB',q:id,portal:'https://www.rcsb.org/structure/'+id,call:s=>pdbEntry(id,s)}]});
      }
    }
    let words = [...task.words];
    if (route==='state' && targets.some(t=>t.names.some(n => /^(?:ERK|MAPK[13])$/i.test(n)))) words=['ERK activity reporter','kinase translocation reporter','phosphorylation biosensor','EKAR'];
    if (route==='variants' && /gfp/i.test(ids.values.join(' '))) words=['fluorescence','mutational landscape','brightness'];
    if (route==='functionSpec' && /酸碱|pH/i.test(text)) words=['fluorescent pH sensor','pH indicator'];
    if (route==='functionSpec' && /温度/.test(text)) words=['fluorescent thermometer','temperature biosensor'];
    const namedGroups = targets.filter(x=>!x.pdb).map(x=>x.literature);
    const groups = [...namedGroups,words];
    const general = groups.map(g=>group(g,w=>'TITLE_ABS:"'+w+'"')).join(' AND ');
    const epmc = namedGroups.length ? general+' AND '+group(namedGroups.flat(),w=>'TITLE:"'+w+'"') : general;
    const pubmed = groups.map(g=>group(g,w=>'"'+w+'"[Title/Abstract]')).join(' AND ');
    const loose = [...namedGroups.map(g=>g[0]),words[0]].join(' ');
    const papersTitle = (namedGroups.length? '靶标与本次任务的文献':'本次任务的方法文献');
    jobs.push({key:'papers:'+epmc,label:papersTitle,kind:'papers',guide:checks.papers,attempts:[
      {db:'Europe PMC',q:epmc,widenOnEmpty:!!namedGroups.length,portal:portal('https://europepmc.org/search','query',epmc),call:async s=>titleEvidence(await designProviders.papers(epmc,s),groups)},
      {db:'PubMed',q:pubmed,portal:portal('https://pubmed.ncbi.nlm.nih.gov/','term',pubmed),call:async s=>{
        const rows=await designProviders.pubmed(pubmed,s);
        return titleEvidence(rows,groups);
      }},
      {db:'Crossref',q:loose,portal:portal('https://search.crossref.org/','q',loose),call:async s=>(await designProviders.crossref(loose,s)).filter(row=>{
        return groups.every(terms => terms.some(term => titleMentions(row.title,term)));
      })}
    ]});
    if (task.method) {
      const [name,doi] = task.method;
      jobs.push({key:'doi:'+doi,label:name+' · 方法原文',kind:'method',guide:checks.method,
        attempts:[{db:'Crossref',q:doi,portal:'https://doi.org/'+doi,call:s=>exactMethod(doi,s)}]});
    }
    return {jobs,notes};
  }
  async function exactMethod(doi,signal) {
    const response = await window.WBSkillSources.search(doi,{source:'crossref',signal});
    const report = response.reports?.[0];
    if (!report || !['ok','empty'].includes(report.status)) throw new Error(report?.message || 'Crossref 题录查询失败。');
    return (response.records || []).filter(r=>r.doi?.toLowerCase()===doi.toLowerCase()).map(r=>({id:r.doi,title:r.title,url:r.url,meta:[r.journal,r.year].filter(Boolean).join(' · '),doi:r.doi}));
  }
  async function pdbEntry(id,signal) {
    const url='https://data.rcsb.org/graphql';
    const query='{entry(entry_id:"'+id+'"){rcsb_id struct{title} exptl{method}}}';
    const res=await window.WBSearchPrivacy.fetch(portal(url,'query',query),{signal,credentials:'omit',referrerPolicy:'no-referrer'});
    if (!res.ok) throw new Error('RCSB PDB 返回 HTTP '+res.status+'。');
    const response=await res.json();
    if (response.errors || !response.data || !Object.hasOwn(response.data,'entry')) throw new Error('RCSB 返回的条目格式异常。');
    const rec=response.data.entry;
    if (!rec) return [];
    if (rec.rcsb_id!==id || !rec.struct?.title) throw new Error('RCSB 条目编号或题名不匹配。');
    return [{id,title:rec.struct.title,meta:(rec.exptl||[]).map(e=>e.method).filter(Boolean).join('、'),url:'https://www.rcsb.org/structure/'+id}];
  }
  return {make,subjects};
})();

function createEngineOnlineView({host,statusChanged}) {
  const cache = new Map();
  const ttl = 10 * 60 * 1000;
  let version = 0, run = null, states = [], notes = [], mode = 'clear', route = '';
  let summary, cards, aggregate, preview, retry;
  const node = (tag, text) => {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    return el;
  };
  function link(text,url) {
    let parsed;
    try {parsed=new URL(url);} catch {return node('span',text);}
    if (parsed.protocol!=='https:') return node('span',text);
    const a=node('a',text); a.href=parsed.href; a.target='_blank'; a.rel='noopener noreferrer'; return a;
  }
  const statusName = {idle:'等待查询',loading:'正在查询',ok:'已返回',empty:'未检出',error:'未能获取'};
  function notify() {if (typeof statusChanged==='function') statusChanged();}
  function clear() {
    version++;
    if (run) run.abort();
    run=null; states=[]; notes=[]; mode='clear'; host.replaceChildren(); host.hidden=true;
    notify();
  }
  function off() {
    clear(); mode='off'; host.hidden=false;
    host.append(node('p','当前为离线方案。打开「联网核查公开资料」可获取本次任务的公开记录。'));
    notify();
  }
  function citation(row) {
    return [row.meta, ...(row.tags || []),row.pmid?'PMID '+row.pmid:'',row.doi?'DOI '+row.doi:''].filter(Boolean).join(' · ');
  }
  function feedback(state) {
    if (state.status==='loading' || state.status==='idle') return '可先阅读下方流程，数据库响应后此处会更新。';
    if (state.status==='error') return '本轮未取得可用结果。可重试此来源，或直接在官方入口核查。';
    if (state.status==='empty') return '本次检索条件未命中。请核对名称或缩短检索词，保留证据缺口。';
    const picked=state.rows.filter(row=>state.picked.has(row.url));
    if (!picked.length) return state.job.guide;
    const label=picked.map(row=>row.id).join('、');
    switch(state.job.kind) {
      case 'identity':return '已选 '+label+'。将该条目的物种与亚型带入起始资料；若要用坐标，继续核对结构链及覆盖。';
      case 'structure':return '已选 '+label+'。到结构条目核对生物学组装及链映射，再决定是否用作模型输入。';
      case 'method':return '已选方法题录 '+label+'。将论文章节与官方工具的输入、输出逐项对照。';
      default:return '已选 '+label+'。在原文登记实验模型、对照、终点和 Fig. 编号后，再作为本方案的实验证据。';
    }
  }
  function line(state) {
    const count = state.status==='ok'?' '+state.rows.length+' 条':'';
    const source = state.attempt?.db || state.job.attempts[0].db;
    return state.job.label+' · '+source+' · '+statusName[state.status]+count+(state.cached?'（本次会话缓存）':'');
  }
  function updateHeader() {
    const pending=states.filter(item=>item.status==='loading'||item.status==='idle').length;
    const problems=states.filter(item=>item.status==='error').length;
    aggregate.textContent = pending?'正在查询，已完成 '+(states.length-pending)+' / '+states.length+' 项。':
      '本轮查询完成，'+states.filter(s=>s.status==='ok').length+' 项有记录，'+states.filter(s=>s.status==='empty').length+' 项未检出，'+problems+' 项未能获取。';
    retry.hidden=!problems || !!pending;
    preview.replaceChildren();
    for (const state of states.filter(s=>s.status==='ok')) {
      const row=state.rows.find(r=>state.picked.has(r.url)) || state.rows[0];
      if (!row) continue;
      const p=node('p');
      p.append(document.createTextNode((state.picked.has(row.url)?'已选参考':'候选记录')+' · '),link(row.title,row.url));
      preview.append(p);
    }
  }
  function draw(state) {
    const card=state.el;
    const detailsOpen=card.querySelector('details')?.open;
    card.replaceChildren();
    card.append(node('h6',line(state)),node('p',feedback(state)));
    if (state.at) card.append(node('small','检索时间 '+new Date(state.at).toLocaleString()));
    if (state.rows.length) {
      const list=node('ul'); list.className='engine-source-records';
      for (const row of state.rows) {
        const li=node('li'), title=link(row.title,row.url), meta=node('small',citation(row));
        const choice=node('button',state.picked.has(row.url)?'已加入方案':'加入方案');
        choice.type='button'; choice.setAttribute('aria-pressed',String(state.picked.has(row.url)));
        choice.setAttribute('aria-label',choice.textContent+' · '+row.title);
        choice.addEventListener('click',()=>{
          const on=!state.picked.has(row.url);
          if (on) state.picked.add(row.url); else state.picked.delete(row.url);
          choice.textContent=on?'已加入方案':'加入方案';
          choice.setAttribute('aria-pressed',String(on)); choice.setAttribute('aria-label',choice.textContent+' · '+row.title);
          card.querySelector('p').textContent=feedback(state);
          updateHeader();notify();
        });
        li.append(title,meta,choice); list.append(li);
      }
      card.append(list);
    }
    const details=node('details'), head=node('summary','检索词、来源与访问记录');
    details.open=!!detailsOpen; details.append(head);
    for (const attempt of state.job.attempts) {
      const log=state.history.find(item=>item.db===attempt.db);
      const text=log ? log.message : (state.attempt?.db===attempt.db && state.status==='loading'?'查询中':'尚未请求');
      const p=node('p');
      p.append(link(attempt.db,attempt.portal),document.createTextNode(' · '+text));
      const q=node('small',attempt.q); q.className='engine-query'; p.append(q); details.append(p);
    }
    card.append(details); updateHeader(); notify();
  }
  async function attemptRequest(attempt,parent) {
    const controller=new AbortController();
    const abort=()=>controller.abort();
    if (parent.aborted) abort();
    else parent.addEventListener('abort',abort,{once:true});
    let timedOut=false;
    const timer=setTimeout(()=>{timedOut=true;controller.abort();},attempt.db==='PubMed'?14000:10000);
    try {return await attempt.call(controller.signal);}
    catch (error) {
      if (timedOut && !parent.aborted) throw new Error('查询超时。');
      throw error;
    } finally {clearTimeout(timer);parent.removeEventListener('abort',abort);}
  }
  async function execute(state,stamp,parent) {
    state.status='loading'; state.history=[]; state.at=0; state.cached=false;
    const saved=cache.get(state.job.key);
    if (saved && Date.now()-saved.at<ttl) {
      Object.assign(state,saved,{cached:true}); draw(state);return;
    }
    for (const attempt of state.job.attempts) {
      if (stamp!==version || parent.aborted) return;
      state.attempt=attempt; draw(state);
      try {
        const rows=await attemptRequest(attempt,parent);
        if (stamp!==version || parent.aborted) return;
        if (!rows.length && attempt.widenOnEmpty) {
          state.history.push({db:attempt.db,message:'题名条件未检出，继续查询 PubMed 题名与摘要。'});
          continue;
        }
        const seen=new Set();
        state.rows=rows.filter(r=>r.title && r.url && !seen.has(r.url) && seen.add(r.url));
        state.at=Date.now(); state.status=state.rows.length?'ok':'empty';
        state.history.push({db:attempt.db,message:state.rows.length?'取得 '+state.rows.length+' 条题录或条目。':'查询完成，未检出。'});
        if (cache.size>=40) cache.delete(cache.keys().next().value);
        cache.set(state.job.key,{rows:state.rows,history:state.history.slice(),at:state.at,attempt,status:state.status});
        draw(state);return;
      } catch (error) {
        if (stamp!==version || parent.aborted) return;
        state.history.push({db:attempt.db,message:error?.message || '服务未返回可用数据。'});
      }
    }
    state.status='error';state.at=Date.now();draw(state);
  }
  function search(plan,text,manual) {
    clear();
    const spec=designSearch.make(plan,text,manual);
    if (!spec.jobs.length) return;
    mode='online';host.hidden=false;run=new AbortController();
    route=Object.keys(plannerTasks).find(id=>plannerTasks[id].label===plan.title);
    summary=node('h5','本次联网核查');aggregate=node('p');
    aggregate.setAttribute('role','status'); aggregate.setAttribute('aria-live','polite');
    notes=spec.notes;
    host.append(summary,aggregate);
    for (const note of notes) host.append(node('p',note));
    preview=node('div');preview.className='engine-online-preview';host.append(preview);
    const details=node('details');
    details.append(node('summary','查看并选择公开记录'));
    cards=node('div');details.append(cards);host.append(details);
    retry=node('button','重试未能获取的来源');retry.type='button';retry.hidden=true;host.append(retry);
    states=spec.jobs.map(job=>{
      const el=node('section');el.className='engine-source-card';cards.append(el);
      return {job,el,status:'idle',attempt:null,rows:[],picked:new Set(),history:[],cached:false,at:0};
    });
    async function batch(items) {
      const stamp=version,signal=run.signal;
      let position=0;
      async function worker() {
        while(!signal.aborted && position<items.length) await execute(items[position++],stamp,signal);
      }
      await Promise.all(Array.from({length:Math.min(3,items.length)},worker));
    }
    retry.addEventListener('click',()=>{
      const failed=states.filter(s=>s.status==='error');
      void batch(failed);
    });
    void batch(states);
  }
  function phaseOf(kind) {
    if (kind==='identity') return 0;
    if (kind==='structure') return route==='structure'?1:0;
    if (kind==='method') return 1;
    return ['functionSpec','variants','release','state','dual','evidence'].includes(route)?1:2;
  }
  function stageRecords() {
    const records=[];
    for (const state of states.filter(s=>s.status==='ok')) {
      const selected=state.rows.filter(r=>state.picked.has(r.url));
      const items=selected.length?selected:state.rows.slice(0,1);
      for (const row of items) records.push({phase:phaseOf(state.job.kind),title:row.title,url:row.url,
        label:(selected.length?'已选参考':'待核查')+' · '+state.attempt.db, hint:state.job.guide});
    }
    return records;
  }
  function exportText() {
    if (mode==='off') return '联网核查：本方案使用离线模式。';
    if (mode!=='online') return '';
    const out=['联网核查（题录与条目，原文证据需另行核对）',...notes];
    for(const s of states) {
      out.push('流程第 '+(phaseOf(s.job.kind)+1)+' 步｜'+line(s)+(s.at?' · '+new Date(s.at).toLocaleString():''),feedback(s));
      for (const event of s.history) out.push(event.db+'：'+event.message);
      const chosen=s.rows.filter(r=>s.picked.has(r.url));
      const show=chosen.length?chosen:s.rows.slice(0,2);
      for (const row of show) out.push((chosen.length?'已选参考':'待核查记录')+'｜'+row.title+'｜'+citation(row)+'｜'+row.url);
      if (s.attempt) out.push('检索：'+s.attempt.q);
    }
    return out.join('\n');
  }
  return {search,off,clear,exportText,stageRecords};
}

// Public, position-specific annotations only. No sequences are requested.
const lookupOneTargetLocation = (() => {
  const api = 'https://rest.uniprot.org/uniprotkb/';
  const website = 'https://www.uniprot.org/uniprotkb/';
  const acc = /^([OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})(-[1-9]\d*)?$/i;
  const fields = 'accession,id,reviewed,organism_name,organism_id,protein_name,gene_names,sequence_version,cc_subcellular_location,ft_topo_dom,ft_transmem,ft_intramem,ft_domain,xref_pdb';
  const taxa = new Map([
    ['人','9606'], ['人类','9606'], ['人源','9606'], ['human','9606'], ['homo sapiens','9606'],
    ['小鼠','10090'], ['mouse','10090'], ['mus musculus','10090'],
    ['大鼠','10116'], ['rat','10116'], ['rattus norvegicus','10116']
  ]);
  const clean = value => String(value ?? '').trim();
  const norm = value => clean(value).toLowerCase();
  const labels = {resolved:'条目已核对', partial:'位置注释不完整', ambiguous:'条目有歧义',
    needs_taxon:'请补充物种', not_found:'未匹配到条目', error:'查询未完成', aborted:'查询已取消'};
  const result = (status, note, data = {}) => ({
    status, label:labels[status], note, accession:'', url:'', compartments:[], features:[], structures:[], structureTotal:0, ...data
  });
  const quoted = term => '"' + term.replace(/["\\]/g, '\\$&') + '"';
  const list = v => Array.isArray(v) ? v : [];
  const uniq = v => Array.from(new Set(v.filter(Boolean)));

  function sameOrganism(entry, taxon) {
    if (!taxon) return true;
    const organism = entry.organism || {};
    return [organism.taxonId, organism.scientificName, organism.commonName, ...list(organism.synonyms)].some(v => norm(v) === taxon);
  }
  function sameName(entry, name) {
    const description = entry.proteinDescription || {};
    const names = [entry.uniProtkbId];
    for (const gene of list(entry.genes)) {
      names.push(gene.geneName?.value, ...list(gene.synonyms).map(s => s.value));
    }
    for (const n of [description.recommendedName, ...list(description.alternativeNames)]) {
      names.push(n?.fullName?.value, ...list(n?.shortNames).map(s => s.value));
    }
    return names.some(s => norm(s) === norm(name));
  }
  function evidence(items) {
    const refs = uniq(list(items).map(e => [e.evidenceCode, [e.source, e.id].filter(Boolean).join(':')].filter(Boolean).join(' ')));
    return refs.length ? '〔' + refs.join('，') + '〕' : '';
  }
  function boundary(point) {
    if (!Number.isInteger(point?.value) || point.value < 1) return '?';
    const modifiers = {EXACT:'', UNSURE:'约 ', OUTSIDE:'界外 '};
    const modifier = point.modifier;
    if (modifier === 'UNKNOWN') return '?';
    return (modifier ? modifiers[modifier] ?? (modifier + ' ') : '') + point.value;
  }
  const types = {'Topological domain':'膜拓扑区段', 'Transmembrane':'跨膜区段', 'Intramembrane':'膜内区段', 'Domain':'结构域'};
  const places = {'Cell membrane':'细胞膜','Plasma membrane':'质膜','Nucleus':'细胞核',
    'Cytoplasm':'细胞质','Cytosol':'细胞质基质','Secreted':'分泌','Mitochondrion':'线粒体',
    'Endoplasmic reticulum':'内质网','Golgi apparatus':'高尔基体','Endosome':'内体',
    'Late endosome':'晚期内体','Lysosome':'溶酶体','Extracellular':'胞外侧','Cytoplasmic':'胞质侧'};
  const termLabel = v => Object.hasOwn(places,v) ? places[v] + ' (' + v + ')' : v;
  function annotate(entry, iso) {
    const accession = entry.primaryAccession;
    const raw = list(entry.comments);
    const variants = raw.filter(c => c.commentType === 'ALTERNATIVE PRODUCTS').flatMap(c => list(c.isoforms));
    const variant = iso && variants.find(v => list(v.isoformIds).includes(iso));
    const url = website + accession + '/entry';
    if (iso && !variant) return result('not_found', '主条目的亚型列表没有 ' + iso + '。请核对编号。', {url});
    const names = new Set([iso, ...list(variant?.isoformIds), variant?.name?.value, ...list(variant?.synonyms).map(s => s.value)]
      .filter(Boolean).map(norm));
    const locations = [];
    for (const c of raw.filter(c => c.commentType === 'SUBCELLULAR LOCATION')) {
      const molecule = clean(c.molecule);
      if (iso && !names.has(norm(molecule).replace(/^isoform\s+/, ''))) continue;
      for (const l of list(c.subcellularLocations)) {
        const parts = [l.location, l.topology, l.orientation].filter(x => x?.value);
        if (parts.length) locations.push((molecule ? molecule + ' · ' : '') +
          parts.map(p => termLabel(p.value) + evidence(p.evidences)).join(' / '));
      }
    }
    const features = [];
    const sv = entry.entryAudit?.sequenceVersion;
    for (const f of list(entry.features)) {
      const l = f.location;
      if (!l || !types[f.type]) continue;
      const sequenceId = l.sequence || f.featureIsoform || '';
      if (iso && (sequenceId ? sequenceId !== iso : variant.isoformSequenceStatus !== 'Displayed')) continue;
      const basis = sequenceId || accession + (sv ? ' SV' + sv : '') + ' 主序列';
      features.push(types[f.type] + ' · ' + (f.description ? termLabel(f.description) + ' · ' : '') +
        basis + ' aa ' + boundary(l.start) + '–' + boundary(l.end) + evidence(f.evidences));
    }
    const reviewed = entry.entryType === 'UniProtKB reviewed (Swiss-Prot)' ? '人工审阅条目' : '未经人工审阅的条目';
    const structures = [];
    const structureIds = new Set();
    if (!iso || variant.isoformSequenceStatus === 'Displayed') {
      for (const ref of list(entry.uniProtKBCrossReferences)) {
        const id = clean(ref?.id).toUpperCase();
        if (ref?.database !== 'PDB' || !/^(?:[0-9][A-Z0-9]{3}|PDB_[A-Z0-9]{8})$/.test(id) || structureIds.has(id)) continue;
        structureIds.add(id);
        if (structures.length === 5) continue;
        const prop = label => clean(list(ref.properties).find(p => p.key === label)?.value);
        structures.push({id,chains:prop('Chains'),method:prop('Method')});
      }
    }
    const notes = [entry.genes?.[0]?.geneName?.value || entry.uniProtkbId, entry.organism?.scientificName,
      (iso || accession), reviewed, '区段按注明的参考序列从 1 起算，含首尾'];
    if (iso) notes.push('仅列适用于所选亚型的注释');
    if (!locations.length) notes.push('未获得适用的亚细胞位置注释');
    if (!features.length) notes.push('未获得适用的膜拓扑或结构域区间');
    if (structureIds.size) notes.push('UniProt 交叉引用 ' + structureIds.size + ' 项 PDB 结构，按条目顺序列出 ' +
      structures.length + ' 项；链区间按 UniProt 主序列编号');
    return result(locations.length && features.length ? 'resolved' : 'partial', notes.filter(Boolean).join(' · '),
      {accession:iso || accession, url, compartments:uniq(locations), features:uniq(features), structures, structureTotal:structureIds.size});
  }

  return async function lookupOneTargetLocation({name, organism} = {}, signal) {
    name = clean(name);
    const taxon = taxa.get(norm(organism)) || norm(organism);
    const direct = acc.exec(name.toUpperCase());
    if (!name || name.length > 160 || taxon.length > 100) return result('not_found','请填写单个靶标的名称或 UniProt 编号。');
    if (signal?.aborted) return result('aborted','已取消本次位置查询。');
    if (!direct && !taxon) return result('needs_taxon','名称检索需要物种、NCBI TaxID 或者明确的 UniProt 编号。');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal?.addEventListener('abort', cancel, {once:true});
    const timer = setTimeout(cancel, 15000);
    async function read(url) {
      const response = await window.WBSearchPrivacy.fetch(url, {signal:controller.signal, credentials:'omit', referrerPolicy:'no-referrer'});
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return {json:await response.json(), total:response.headers.get('x-total-results'), next:response.headers.get('link')};
    }
    try {
      if (direct) {
        const url = new URL(api + direct[1] + '.json');
        url.searchParams.set('fields', fields + (direct[2] ? ',cc_alternative_products' : ''));
        const record = (await read(url))?.json;
        if (!record) return result('not_found','UniProt 未返回该编号。');
        if (record.primaryAccession !== direct[1]) return result('ambiguous','返回的主编号与输入不同，请核对是否为历史编号。');
        if (!sameOrganism(record,taxon)) return result('not_found','编号的物种与输入物种不符，请分别核对。');
        return annotate(record, direct[2] ? direct[0] : '');
      }
      const species = /^\d+$/.test(taxon) ? 'organism_id:' + taxon : 'organism_name:' + quoted(taxon);
      const q = quoted(name);
      for (const term of ['(gene_exact:' + q + ' OR id:' + q + ')', 'protein_name:' + q]) {
        const expression = term + ' AND reviewed:true AND ' + species;
        const url = new URL(api + 'search');
        url.search = new URLSearchParams({query:expression, fields, size:'25', format:'json'}).toString();
        const records = await read(url);
        if (!Array.isArray(records?.json?.results)) throw new Error('UniProt 响应格式异常');
        const rows = records.json.results;
        const candidates = rows.filter(e => e.entryType === 'UniProtKB reviewed (Swiss-Prot)' &&
          acc.test(clean(e.primaryAccession)) && sameName(e,name) && sameOrganism(e,taxon));
        const more = Number(records.total) > rows.length || /rel="next"/.test(records.next || '');
        if (candidates.length > 1 || more) {
          return result('ambiguous','无法唯一确定条目，请从 UniProt 核对并输入主编号。', {url:website + '?query=' + encodeURIComponent(expression)});
        }
        if (candidates.length === 1) return annotate(candidates[0], '');
      }
      return result('not_found','所给物种与名称未匹配到唯一、已审阅的精确条目。可改用 UniProt 编号。');
    } catch (err) {
      if (signal?.aborted) return result('aborted','已取消本次位置查询。');
      return result('error',controller.signal.aborted ? 'UniProt 位置查询超时，可稍后重试。' :
        'UniProt 位置查询失败，可稍后重试。' + (/^HTTP \d{3}$/.test(err?.message) ? '（' + err.message + '）' : ''));
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
    }
  };
})();

const lookupKnownDrugs = (() => {
  const base = 'https://www.ebi.ac.uk/chembl/api/data/';
  const accessionPattern = /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})$/;
  const chemblId = /^CHEMBL\d+$/;
  const waiting = [];
  let active = 0;

  function pump() {
    while (active < 3 && waiting.length) {
      const job = waiting.shift();
      job.signal.removeEventListener('abort', job.cancel);
      active++;
      job.work().then(job.resolve, job.reject).finally(() => { active--; pump(); });
    }
  }

  function limited(work, signal) {
    return new Promise((resolve, reject) => {
      const job = {work, signal, resolve, reject};
      job.cancel = () => {
        const index = waiting.indexOf(job);
        if (index >= 0) waiting.splice(index, 1);
        reject(signal.reason);
      };
      if (signal.aborted) return job.cancel();
      signal.addEventListener('abort', job.cancel, {once:true});
      waiting.push(job);
      pump();
    });
  }

  function urlFor(resource, parameters) {
    const url = new URL(resource + '.json', base);
    url.search = new URLSearchParams(parameters).toString();
    return url.href;
  }

  async function page(resource, key, params, limit, signal) {
    const url = urlFor(resource, {...params, limit:String(limit)});
    return limited(async () => {
      const response = await window.WBSearchPrivacy.fetch(url, {signal, credentials:'omit', referrerPolicy:'no-referrer'});
      if (!response.ok) throw new Error('ChEMBL 返回 HTTP ' + response.status);
      const data = await response.json();
      const rows = data?.[key], meta = data?.page_meta;
      if (!Array.isArray(rows) || !meta || !Number.isInteger(meta.total_count) || meta.total_count < rows.length) {
        throw new Error('ChEMBL 返回的数据字段或分页信息异常');
      }
      return {rows:rows.slice(0,limit), more:!!meta.next || meta.total_count > Math.min(rows.length,limit)};
    }, signal);
  }

  return async function lookupKnownDrugs(accession, signal) {
    const acc = String(accession || '').trim().toUpperCase();
    const result = (status, note, records=[]) => ({status, note, records});
    if (!accessionPattern.test(acc)) return result('unresolved','需要先确认 UniProt 主条目编号。');
    const bounds = new AbortController();
    const cancel = () => bounds.abort();
    if (signal?.aborted) return result('aborted','查询已取消。');
    signal?.addEventListener('abort', cancel, {once:true});
    const timer = setTimeout(cancel, 30000);
    const incomplete = [];
    const finish = (message, records=[]) => result(incomplete.length ? 'partial' : records.length ? 'ok' : 'empty',
      [message, ...incomplete].join(' '), records);
    try {
      const targetPage = await page('target','targets',{
        target_components__accession:acc, target_type:'SINGLE PROTEIN',
        only:'target_chembl_id,target_type,target_components'
      },8,bounds.signal);
      if (targetPage.more) incomplete.push('靶点查询只核对了前 8 条。');
      const targetIds = new Set(targetPage.rows.filter(row =>
        row?.target_type === 'SINGLE PROTEIN' && row.target_components?.length === 1 &&
        row.target_components[0]?.accession === acc && chemblId.test(row.target_chembl_id)
      ).map(row => row.target_chembl_id));
      if (!targetIds.size) return finish(acc + ' 在本次返回中没有精确匹配的单蛋白靶点。');
      const mechanisms = await page('mechanism','mechanisms',{
        target_chembl_id__in:[...targetIds].join(','), only:'mec_id,molecule_chembl_id,target_chembl_id,mechanism_of_action,action_type'
      },24,bounds.signal);
      if (mechanisms.more) incomplete.push('当前核对的是前 24 条机制记录，后续页未收录。');
      const matches = mechanisms.rows.filter(row => targetIds.has(row?.target_chembl_id) && chemblId.test(row.molecule_chembl_id));
      if (!matches.length) return finish('已核对 ' + acc + ' 的单蛋白靶点，本页未找到对应的药物机制记录。');
      const ids = [...new Set(matches.map(row => row.molecule_chembl_id))];
      const molecules = await page('molecule','molecules',{
        molecule_chembl_id__in:ids.join(','), only:'molecule_chembl_id,pref_name,molecule_type'
      },ids.length,bounds.signal);
      const byId = new Map(molecules.rows.filter(row => ids.includes(row?.molecule_chembl_id)).map(row => [row.molecule_chembl_id,row]));
      if (molecules.more || ids.some(id => !byId.get(id)?.molecule_type)) incomplete.push('部分分子的类型未核实。');
      const records = [], seen = new Set();
      for (const row of matches) {
        const id = row.molecule_chembl_id, molecule = byId.get(id);
        if (molecule?.molecule_type?.toLowerCase() !== 'small molecule') continue;
        const action = [row.action_type,row.mechanism_of_action].filter(Boolean).join(' · ') || '机制条目未注明作用方向';
        const key = [id,row.target_chembl_id,action].join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        const source = Number.isSafeInteger(row.mec_id) && row.mec_id > 0 ?
          base + 'mechanism/' + row.mec_id + '.json' :
          urlFor('mechanism',{target_chembl_id:row.target_chembl_id,molecule_chembl_id:id});
        records.push({id, name:molecule.pref_name || id, action, url:'https://www.ebi.ac.uk/chembl/explore/compound/' + id, source});
      }
      return finish(records.length ? '已按 ' + acc + ' 核对 ChEMBL 单蛋白靶点、小分子类型及机制记录。' :
        '本页未检出具备单蛋白机制记录且类型已核实的小分子。',records);
    } catch (error) {
      if (signal?.aborted) return result('aborted','查询已取消。');
      if (bounds.signal.aborted) return result('error','ChEMBL 查询超时，可重试。');
      return result('error',error?.message ? '查询失败。' + error.message : 'ChEMBL 暂时未能返回数据。');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
    }
  };
})();

const requestModes = {protein:'蛋白质或多肽',drug:'小分子药物'};
const targetRelations = {separate:'逐个靶点评估',all:'同一条件下所有目标结果都达标',simultaneous:'同一分子同时结合多个靶点',either:'任一靶点满足即可'};
const referenceTagTask = {
  goal:'为无细胞测定准备识别纯化 GFP 和 mCherry 的双标签结合蛋白候选。',
  outcome:'得到一份调用蛋白模型的程序，运行后返回连接区补全的候选 FASTA、两条参考链和生成报告。',
  targets:[
    {name:'GFP',organism:'Aequorea victoria',where:'无细胞体系，纯化标签',site:'PDB 3OGO，标签实体 1，链 A',effect:'识别 GFP'},
    {name:'mCherry',organism:'',where:'无细胞体系，纯化标签',site:'PDB 6IR2，标签实体 1，链 A',effect:'识别 mCherry'}
  ]
};
const tagEvidence = [
  {id:'3OGO',target:'GFP',chain:'eGFP 链 A，识别链 E；主要接触 β 桶第 8–11 条 β 链',entry:'3OGO_2',length:123},
  {id:'6IR2',target:'mCherry',chain:'mCherry 链 A，LaM2 识别链 B；结合在 β 桶侧面',entry:'6IR2_2',length:127}
];
const requestResources = {
  uni:{title:'UniProt · 蛋白条目与位置注释',url:'https://www.uniprot.org/uniprotkb'},
  pdb:{title:'RCSB PDB · 实验结构与链',url:'https://www.rcsb.org/'},
  drugs:{title:'ChEMBL · 药物与靶点 API',url:'https://chembl.gitbook.io/chembl-interface-documentation/web-services/chembl-data-web-services'}
};
function isTagReferenceRequest(r) {
  if (r.modality!=='protein' || r.recipe==='evidence' || r.targets.length!==2 || r.relation!=='simultaneous') return false;
  if (/死亡|杀伤|抑制|毒性|疗效|治疗|不(?:在|用|是)?体外|胞内|活细胞|胞外|磷酸化|亲和力优化|cell death|cytotoxi|in vivo/i.test([r.goal,r.outcome].join(' '))) return false;
  const names=r.targets.map(t=>t.name.trim().toLowerCase());
  if (!names.includes('mcherry') || !names.some(n=>['gfp','egfp','绿色荧光蛋白'].includes(n))) return false;
  for (const t of r.targets) {
    if (!/^(?:无细胞体系，纯化标签|无细胞(?:体系|溶液)?|纯化(?:体系|蛋白|标签)?|体外(?:纯化体系|溶液)?|缓冲液|cell.free|in vitro)$/i.test(t.where)) return false;
    if(t.effect && !/^(?:分别)?(?:识别|结合|检测|捕获|示踪)(?:纯化的?)?\s*(?:GFP|eGFP|mCherry|绿色荧光蛋白|荧光标签|标签)?$/i.test(t.effect)) return false;
    const tagIndex=t.name.toLowerCase()==='mcherry'?1:0;
    if(t.site && t.site!==referenceTagTask.targets[tagIndex].site) return false;
    if(t.organism && !(tagIndex===0?/^Aequorea victoria$/i:/^synthetic construct$|^人工构建$/i).test(t.organism.trim())) return false;
  }
  return r.recipe==='tags' || /无细胞|纯化|cell.free|in vitro/i.test(r.goal);
}

function targetRequestPlan(r) {
  const missing = [];
  if (!r.targets.length) missing.push('添加至少一个靶点名称或数据库编号。');
  if (r.targets.length===1 && r.targets[0].name.toLowerCase()===r.goal.trim().toLowerCase()) missing.push('请说明你希望蛋白或药物对这个靶点实现什么功能。');
  if (!r.outcome) missing.push('填写一个可判定的结果，包括希望观察的变化或需要的输出文件。');
  for (const [i,t] of r.targets.entries()) {
    const name = t.name || '第 '+(i+1)+' 个靶点';
    if (!t.name) missing.push(name+'：填写名称或 accession。');
    if (!t.where) missing.push(name+'：说明目标区室，或填写“待确认”。');
    if (!t.effect) missing.push(name+'：填写这个靶点应产生的作用。');
  }
  if (r.relation === 'simultaneous' && r.targets.length < 2) missing.push('同时作用需要列出至少两个靶点。');
  const tag = isTagReferenceRequest(r);
  if(r.recipe==='tags' && !tag) missing.push('双标签 FASTA 模板适用于无细胞 GFP 和 mCherry 两个标签同时识别。可载入示例核对输入，当前交付为证据核查。');
  const isDrug = r.modality === 'drug';
  const matched = matchedTargetPlan(r);
  if (matched) {
    const model = matched.title===plannerTasks.interface.label?'Boltz-2':'BindCraft';
    const files = model==='Boltz-2'?'复合物结构和置信度文件':'GFP 识别候选 FASTA、预测结构与评分';
    return {...matched,requestSpec:r,title:model+' · '+matched.title,files,
      missing:[...new Set([...missing,...matched.missing])],status:missing.length?'partial':matched.status,
      interpretation:'将提示词交给编程 Agent，由它写出调用 '+model+' 的代码。运行后获取'+files+'。',
      workflow:[{title:'准备输入并核对位置',action:'核对各靶点的身份、位置和已有资料，再准备模型输入。',output:'按链或结构整理的输入。'},
        {title:'运行模型并验收输出',action:'在 Agent 交付的运行环境中执行代码，记录模型版本和成功状态。',output:files}]};
  }
  const files = tag ? 'candidates.fasta、controls.fasta、generation_report.json' :
    isDrug ? 'targets.tsv、drug_target_evidence.tsv、coverage.tsv' : 'targets.tsv、protein_evidence.tsv、coverage.tsv';
  const checks = ['把预期位置、数据库位置和实测结合界面分列；区室、结构链和残基编号各有独立含义。'];
  if (r.relation === 'simultaneous') checks.push('同一分子分别对两个靶点有记录，只支持分别作用；同时占位需另有同体系证据。');
  if (r.relation === 'all') checks.push('每个靶点需在同一实验条件达到各自的验收指标，逐篇列出的独立结果不足以证实所有结果同时成立。');
  const step=(title,action,output)=>({title,action,output});
  const workflow=[step('核对靶点和位置','逐行核对身份、物种、区室和指定区域，并记录来源及编号体系。','独立的靶点位置记录。'),
    step(tag?'用 ESM3 补全两条识别链之间的区段':isDrug?'查已登记药物':'查已发表互作伙伴',
      tag?'固定两个已发表的识别链，由编程 Agent 实现 ESM3 调用，检查模型返回的序列与位置。':isDrug?'按已确认靶点查 ChEMBL 的小分子机制记录，保留每条来源及命中范围。':'按已确认靶点在 PDB 与原文中核对已知伙伴、链和结构覆盖。',files),
    step('按预期结果验收','核对输出文件、数据来源和未确定项。若要求同时作用，另外列出能支持这一关系的证据。','已核实资料、计算候选与仍需验证的结论。')];
  return {requestSpec:r,title:tag?'体外双荧光标签 · ESM3 序列补全':isDrug?'多靶点药物 · 公开机制检索':'蛋白互作 · 靶点与结构证据',
    interpretation:tag?'将提示词交给编程 Agent。它会写出调用 ESM3 的代码；你运行后可取得候选 FASTA 并核对固定区段。':
      isDrug?'按已确认的靶点查询已有药物与作用方式，并生成可复现查询的代码提示词。':'逐个确认靶点的位置和参考结构，生成核对已发表互作证据的代码提示词。',
    status:missing.length?'partial':'ready', known:[requestModes[r.modality]+' · '+targetRelations[r.relation],'预期交付文件：'+files],
    missing, models:[],alternatives:[],checks,links:tag?tagEvidence.map(e=>({title:e.target+' 实验结构 '+e.id,url:'https://www.rcsb.org/structure/'+e.id})):
      [requestResources.uni,isDrug?requestResources.drugs:requestResources.pdb],workflow,steps:[],prompt:'请按所附靶点需求与位置逐项核对来源，说明现有证据能支持的作用、多靶点关系和未验证的结果。',files};
}

function targetRequestText(r, results) {
  const lines = ['设计对象：'+requestModes[r.modality],'期望功能：'+r.goal,'多靶点关系：'+targetRelations[r.relation],
    '期望结果：'+(r.outcome || '待填写')];
  const materials = proteinPlanner.assets.filter(a=>r.availableAssets?.includes(a.id)).map(a=>a.label);
  if (materials.length) lines.push('已提供的资料类型：'+materials.join('、'));
  r.targets.forEach((t,i)=>{
    lines.push('',(i+1)+'. '+(t.name || '名称待填写')+' ｜ 物种：'+(t.organism || '待核对'),
      '预期作用：'+(t.effect || '待填写')+' ｜ 期望区室：'+(t.where || '待填写')+' ｜ 指定区域、链或位点：'+(t.site || '未指定'));
    const found = results[i];
    if (!found) {lines.push('数据库注释：尚未查询');return;}
    const loc = found.location;
    lines.push('数据库注释：'+[loc.label,loc.accession,loc.note,loc.url].filter(Boolean).join(' ｜ '));
    if (loc.compartments.length) lines.push('区室：'+loc.compartments.join('；'));
    if (loc.features.length) lines.push('结构区域：'+loc.features.join('；'));
    if (found.drugs) {
      lines.push('已登记药物机制：'+found.drugs.note);
      for (const item of found.drugs.records) lines.push([item.id,item.name,item.action,item.url,item.source].filter(Boolean).join(' ｜ '));
    }
  });
  return lines.join('\n');
}

// Each branch returns instructions for a coding agent. Inference happens in the
// agent's generated program, using the model's documented input/output format.
const agentModelDocs = {
  esm:'https://biohub.ai/models/esm3',
  esmSdk:'https://github.com/Biohub/esm/blob/main/cookbook/snippets/esm3.py',
  boltz:'https://github.com/jwohlwend/boltz/blob/main/docs/prediction.md',
  mpnn:'https://github.com/dauparas/ProteinMPNN',
  bind:'https://github.com/martinpacesa/BindCraft',
  pdb:'https://www.rcsb.org/',
  uni:'https://www.uniprot.org/'
};

const agentDelivery = '请把可运行代码交给我，并附最短使用说明：依赖与版本、需要我准备的输入、凭据如何通过环境变量传入、一条启动命令、返回文件的位置。提供一个离线测试，另列真实模型或数据源调用的状态。未获得真实响应时，报告缺少的输入或错误；示例与测试数据单独标注。';

function tagAgentPrompt(r, results) {
  return [
    '你是我的编程 Agent。请写一份 Python 程序，为下面这项无细胞荧光标签研究调用指定的蛋白生成模型。请把源码和使用说明交给我，我将自行运行。',
    '模型选择与用途\n选用 Biohub 托管的 ESM3（模型 ID：esm3-open-2024-03）。两端都有已发表的识别蛋白序列，本次让序列模型只补全它们之间的 10 个未知氨基酸。该任务能返回候选序列。结合、同时占位和荧光变化分别列为待验证。',
    '输入与位置\nGFP 参照复合物为 3OGO，标签链 A，识别链 E，识别链实体 3OGO_2（123 aa）；mCherry 参照复合物为 6IR2，标签链 A，LaM2 识别链 B，识别链实体 6IR2_2（127 aa）。从 RCSB 下载这两个已发表实体的 FASTA：\nhttps://www.rcsb.org/fasta/entity/3OGO_2/download\nhttps://www.rcsb.org/fasta/entity/6IR2_2/download\n保留两端的原始构建体序列。按 GFP 识别链、10 个下划线、mCherry 识别链构造唯一的输入。候选坐标采用从 1 开始的闭区间：1–123 和 134–260 固定，124–133 由模型补全。这些是候选序列坐标，靶标原始链编号另列。',
    '模型怎么用\n采用官方 Python 包 esm。按模型页的 ESM3ForgeInferenceClient 配置 https://biohub.ai ，从环境变量读取 API 密钥。把带掩码序列作为 ESMProtein 的 sequence，用 GenerationConfig 的 sequence 轨道调用 client.generate。首先检查返回类型和服务端错误，再读取返回对象的 sequence。给我分别说明准备输入、设置密钥、安装依赖、运行脚本和查看输出的方法。',
    '本次功能、靶点位置与预期结果\n'+targetRequestText(r,results),
    '验收与输出\n模型成功返回后，校验总长 260 aa、两个固定段与来源逐位一致、掩码已全部填成标准氨基酸。将通过校验的真实返回写入 candidates.fasta；两条公开参照写入 controls.fasta。生成 generation_report.json，记录模型 ID、SDK 版本、输入来源、掩码区间、运行状态及每条候选的校验结果。将认证失败、网络错误和响应不合格分别报告。保持原结果文件完整，避免用上一次的输出充当本次成功。',
    agentDelivery,
    '官方模型与用例\n'+[agentModelDocs.esm,agentModelDocs.esmSdk,'https://www.rcsb.org/structure/3OGO','https://www.rcsb.org/structure/6IR2'].join('\n')
  ].join('\n\n');
}

function modelForExistingChains() {
  return '模型选择与用法\n若目标是预测已有伙伴的复合物结构，选用 Boltz-2。先核对每个伙伴的序列、链 ID 和拷贝数；缺少候选链时逐项注明。用官方 YAML 格式为每个已知组分分配独立链标识，准备所需 MSA 后以 boltz predict 调用，保留预测坐标、置信度与链对界面信息。要检查一分子同时接触两个靶点，输入中必须包含该候选和两个伙伴。这项调用交付结构预测，不能据此报告新序列、实验亲和力或同体系共占位。官方用法：'+agentModelDocs.boltz;
}

function evidenceAgentPrompt(r, results) {
  const drug=r.modality==='drug';
  const task=drug?'小分子药物与靶点证据':'蛋白身份、位置与已有互作证据';
  const tools=drug?
    '模型选择与用法\n当前对象是小分子。先用 UniProt 确认靶点身份，用 ChEMBL 官方接口按已核实的 accession 匹配单蛋白靶标和已有小分子机制。对同一 molecule_chembl_id 核对各靶点的作用与原始引用，分页并报告检索范围与覆盖缺口。此任务交付已登记的小分子记录；蛋白序列生成模型不适用。\n'+requestResources.drugs.url:
    '模型选择与用法\n当前任务先用 UniProt 和 RCSB PDB 核对现有资料。请写代码识别已有伙伴、链、位置与实际结构覆盖，保留密切相关的原文和实验证据。对于只有靶点名称、信号状态或期望表型的输入，明确列出需要我补交的结构、已知伙伴或参照；在输出中写明序列生成的适用性。\n'+agentModelDocs.uni+'\n'+agentModelDocs.pdb;
  const parts=[
    '你是我的编程 Agent。请为“'+task+'”交付可运行的 Python 3 程序和用法。下面是本次研究输入，逐个保留靶点及期望位置。',
    targetRequestText(r,results),tools
  ];
  if (!r.targets.length || !r.outcome || r.targets.some(t=>!t.name || !t.effect || !t.where)) parts.push('缺项请向我提问\n只询问尚未填写且会改变模型选择的信息，包括希望实现的功能、各靶点及作用区室、多个靶点是否需同时作用、用什么结果验收。可查证的身份和结构继续检索。');
  if(!drug && r.targets.length>1 && r.relation==='simultaneous') parts.push('多靶点判读\n单个候选是否能同时占位，需要该候选及各靶点在同一体系中的证据。已有的各自二元记录只能支持分别结合。请把候选身份、链和化学计量的缺项列出来。');
  if(!drug && results.some(x=>x?.location?.structures?.length)) {
    parts.push('已核对的结构候选\n'+r.targets.flatMap((t,i)=>(results[i]?.location?.structures||[]).map(s=>[t.name,s.id,s.chains,s.method].filter(Boolean).join(' · '))).join('\n'));
  }
  parts.push(
    '验收与输出\n把用户期望位置、数据库定位和实测结合界面分别列出，记录物种、亚型、结构链、残基编号体系与来源链接。没有可靠数据的字段写“待核实”。逐靶点记录与同一分子跨靶点证据分别汇总。输出 targets.tsv、'+(drug?'drug_target_evidence.tsv':'protein_evidence.tsv')+' 和 coverage.tsv。报告所有靶点的证据覆盖以及需要补充的输入。',
    agentDelivery
  );
  return parts.join('\n\n');
}

function matchedTargetPlan(r) {
  if (r.modality==='protein' && r.recipe==='auto') {
    const input=[r.goal,r.outcome,...r.targets.map(t=>[t.name,t.effect,t.where,t.site].join(' '))].join('。');
    const planned=proteinPlanner.plan(input,{assets:r.availableAssets||[]});
    const knownPair=r.availableAssets?.includes('pair') || /已有两个伙伴|已有.{0,5}(?:两条|2条).{0,4}序列|我有.{0,4}两条.{0,4}序列/.test(r.goal);
    if(knownPair && planned.title===plannerTasks.interface.label) return planned;
    const t=r.targets[0];
    if(r.targets.length===1 && /^(?:e?GFP|绿色荧光蛋白)$/i.test(t.name.trim()) &&
       planned.title===plannerTasks.binder.label && /荧光|探针|成像|观察|示踪|纯化标签/i.test(input)) return planned;
  }
  return null;
}

function targetCodePrompt(r, results=[]) {
  if (isTagReferenceRequest(r)) return tagAgentPrompt(r,results);
  const plan=matchedTargetPlan(r);
  if(plan?.title===plannerTasks.interface.label) return ['你是我的编程 Agent。请写出预测已知伙伴结构的程序，逐链标注输入位置和结果文件。',targetRequestText(r,results),modelForExistingChains(),agentDelivery].join('\n\n');
  if(plan) return [legacyAgentPrompt(plan,r.goal+'（GFP 荧光标签）',[],r.targets[0].name),'本次靶点与预期结果\n'+targetRequestText(r,results)].join('\n\n');
  return evidenceAgentPrompt(r,results);
}

function legacyAgentPrompt(plan, goal, assetNames=[], subject='') {
  const isRoute=id=>plan.title===plannerTasks[id].label;
  // Limit sequence generation to the identified fluorescent demonstration. A
  // route name alone is not evidence of a scaffold or the identity of a target.
  const tagProbe=isRoute('binder') && /\b(?:e?gfp)\b|绿色荧光蛋白/i.test(goal) &&
    (!subject || /^(?:gfp|egfp|绿色荧光蛋白)$/i.test(subject.trim()));
  const barrel=isRoute('backbone') && /\b(?:sfGFP|e?GFP|mCherry)\b|荧光蛋白|人工.{0,3}桶/i.test(goal);
  const parts=['你是我的编程 Agent。请根据这项研究任务写出可运行的代码，并告诉我应该使用哪个模型、模型需要什么输入、如何运行和从哪里读取结果。',
    '期望功能：'+goal+'\n研究任务：'+(plan.title||'待确认')+'\n指定靶点或编号：'+(subject||'见功能描述，未给定的身份待确认')+
    '\n已有资料：'+([...new Set([...assetNames,...(plan.known||[])])].join('、')||'待填写')];
  if(isRoute('interface')) parts.push(modelForExistingChains());
  else if(tagProbe) parts.push('模型选择与用法\n本次针对 GFP 荧光标签提出识别蛋白候选，选 BindCraft。以实验复合物 3OGO 的 GFP 链 A 核对目标身份与可见表面，将识别链另作实测参照。请只为本 GFP 观察探针准备输入，用官方 settings_target 配置中的 PDB 路径和目标链调用 bindcraft.py，说明 GPU 和权重要求。归档真实返回的候选氨基酸序列为 FASTA，并保留原始排名与预测坐标。分别标明结合、定位和荧光亮度的实测状态。\n'+agentModelDocs.bind+'\nhttps://www.rcsb.org/structure/3OGO');
  else if(isRoute('backbone')) parts.push(barrel?
    '模型选择与用法\n荧光蛋白或人工桶的已知骨架适合 ProteinMPNN 逆折叠。按官方固定骨架示例读取 PDB，核对结构链、待保留部分和真实坐标，运行官方 protein_mpnn_run.py，将返回序列写作候选 FASTA，保留与骨架条件有关的评分及模型版本。荧光效果需另行验证。\n'+agentModelDocs.mpnn:
    '模型选择与用法\n已指定固定骨架任务，候选模型是 ProteinMPNN。它需要骨架坐标、设计链和应固定的位置。请先写输入检查程序，列出 PDB 中实际可见的链和坐标覆盖；缺少骨架来源、蛋白用途或参考编号时，请向我索取这些资料。本轮先交付输入检查与可运行的测试。\n'+agentModelDocs.mpnn);
  else if(isRoute('structure')) parts.push('模型选择与用法\n先查 RCSB PDB 的实验结构。缺少覆盖时，以 UniProt accession 查询 AlphaFold DB 的已有预测，返回坐标、覆盖区间与逐残基置信度；记录哪些部分有实测依据。\n'+agentModelDocs.pdb+'\nhttps://alphafold.ebi.ac.uk/');
  else if(isRoute('variants')) parts.push('模型选择与用法\n本题比较实测变体表型，优先使用 ProteinGym 的实验数据。用实验 ID、原始参考背景和变体编号筛选，分别记录分数方向、终点和来源。若缺少对应实验，请返回缺项。\nhttps://proteingym.org/');
  else if(isRoute('state')) parts.push('模型选择与用法\n当前目标是区分分子状态。请先写代码汇总原文中的状态对照和实测读出，逐项登记目标修饰、参考总量、实验测量指标、定位和图号。若只有状态名称，序列模型无法判断选择性。'+
    (/ERK|MAPK/i.test(goal)?'在 ERK 案例中，分别记录 pERK 丰度与激酶活性报告器读数；在表内注明原研究实际测了哪一个。\n'+plannerPages.ekar.url+'\n'+plannerPages.ktr.url:''));
  else parts.push('模型选择与用法\n本题先核对公开实验及输入。请写代码登记靶点、物种、位置、输入条件和实验实际测得的结果，说明现有证据可回答哪一部分。若目标或可测结果尚缺，在使用说明中先向我询问。序列模型不能从目标描述直接推定细胞表型。\n'+agentModelDocs.uni+'\n'+agentModelDocs.pdb);
  if(plan.missing.length) parts.push('请先处理这些缺项\n'+plan.missing.join('\n'));
  parts.push('验收时，把模型输出、支持它的原始记录和仍待实验验证的结论分列。',agentDelivery);
  return parts.join('\n\n');
}

function createTargetRequestEditor(get, node, button, edited) {
  const rows = get('target-rows');
  const details = get('request-open');
  let previousGoal = null;
  let followGoalTargets = false;
  let presetLoaded = false;
  const fields = [
    ['name','靶点名称或 UniProt 编号','例如 MAPK1 或 P28482'],
    ['organism','物种或 TaxID','例如 Homo sapiens 或 9606'],
    ['effect','希望它怎样作用于这个靶点？','例如识别、结合或观察状态'],
    ['where','期望的作用位置','例如胞外、胞质或无细胞溶液'],
    ['site','指定区域或结构位置（选填）','例如结构域、PDB 链、参考序列上的位点']
  ];
  function renumber() {
    Array.from(rows.children).forEach((row,i)=>{row.querySelector('legend').textContent='靶点 '+(i+1);});
  }
  function add(values={}, focus=false, origin='manual') {
    const row = node('fieldset');
    row.dataset.origin=origin;
    row.append(node('legend','靶点 '+(rows.children.length+1)));
    const grid = node('div','','engine-target-grid');
    for (const [key,label,hint] of fields) {
      const wrapper = node('label',label);
      const input = node('input');
      input.type='text';
      input.dataset.targetField=key;
      input.maxLength = key==='name'||key==='organism'?80:220;
      input.placeholder=hint;
      input.value=values[key] || '';
      wrapper.append(input); grid.append(wrapper);
    }
    const remove = button('移除靶点',()=>{
      const next=(row.nextElementSibling || row.previousElementSibling)?.querySelector('input') || get('add-target');
      row.remove();renumber();edited();next.focus();
    });
    row.append(grid,remove);rows.append(row);
    if (focus) grid.querySelector('input').focus();
    return row;
  }
  function retirePreset() {
    if (!presetLoaded) return;
    for (const row of rows.querySelectorAll('[data-origin="preset"]')) row.remove();
    if (get('outcome').value===referenceTagTask.outcome) get('outcome').value='';
    if (get('deliverable').value==='tags') get('deliverable').value='auto';
    for (const [id,value] of [['modality','protein'],['relationship','separate']]) {
      if (get(id).dataset.chosen==='preset') {
        delete get(id).dataset.chosen;
        get(id).value=value;
      }
    }
    presetLoaded=false;
  }
  function reset() {
    previousGoal=null;followGoalTargets=false;presetLoaded=false;
    rows.replaceChildren();delete get('modality').dataset.chosen;delete get('relationship').dataset.chosen;add();
  }
  reset();
  get('goal').addEventListener('input',()=>{
    if (get('goal').value.trim()) return;
    previousGoal=null;followGoalTargets=false;retirePreset();
    for (const row of rows.querySelectorAll('[data-origin="inferred"]')) row.remove();
    if (!rows.children.length) add(); else renumber();
  });
  get('add-target').addEventListener('click',()=>{add({},true);edited();});
  rows.addEventListener('input',event=>{
    const row=event.target.closest('fieldset');
    if(row) row.dataset.origin='manual';
    edited();
  });
  for (const id of ['modality','outcome','relationship','deliverable']) get(id).addEventListener('input',edited);
  get('modality').addEventListener('change',()=>{get('modality').dataset.chosen='user';});
  get('relationship').addEventListener('change',()=>{get('relationship').dataset.chosen='user';});
  get('demo-tags').addEventListener('click',()=>{
    previousGoal=null;followGoalTargets=false;presetLoaded=true;
    get('goal').value=referenceTagTask.goal;
    get('modality').value='protein';
    get('modality').dataset.chosen='preset';
    get('relationship').value='simultaneous';
    get('relationship').dataset.chosen='preset';
    get('deliverable').value='tags';
    get('outcome').value=referenceTagTask.outcome;
    get('subject').value='';
    get('route').value='auto';
    for(const choice of get('assets').querySelectorAll('input')) choice.checked=false;
    rows.replaceChildren(); referenceTagTask.targets.forEach(t=>add(t,false,'preset'));
    details.open=true; edited(); get('generate').focus();
  });
  function read(goal,subject) {
    goal = goal.trim();
    const changedGoal = goal !== previousGoal;
    const manual = String(subject || '').trim().split(/[,，、;；\n]/).map(s=>s.trim()).filter(Boolean);
    if (goal !== referenceTagTask.goal) retirePreset();
    if (changedGoal || manual.length || get('route').value!=='auto') {
      for (const row of rows.querySelectorAll('[data-origin="inferred"]')) row.remove();
    }
    const detected = designSearch.subjects(goal,'').values;
    renumber();
    const targets = Array.from(rows.children).map(row=>
      Object.fromEntries(Array.from(row.querySelectorAll('input')).map(input=>[input.dataset.targetField,input.value.trim()])))
      .filter(t=>Object.values(t).some(Boolean));
    const loneTarget=detected.length===1 && detected[0].toLowerCase()===goal.trim().toLowerCase();
    const intent = /多靶|双靶|多个靶|生成代码|编程|FASTA|代码提示词|小分子药物/i.test(goal);
    const structured = targets.length || get('outcome').value.trim() || get('deliverable').value!=='auto' ||
      get('modality').dataset.chosen || get('relationship').dataset.chosen;
    const infer = changedGoal && (!targets.length || followGoalTargets);
    const explicit=structured || manual.length;
    if ((!structured && get('route').value!=='auto') ||
        (!explicit && !intent && !loneTarget && (detected.length<2 || !/设计|靶点|药物/.test(goal)))) {
      previousGoal=null;followGoalTargets=false;return null;
    }
    const supplied = manual.length ? manual : infer ? detected : [];
    previousGoal=goal;
    if (manual.length) followGoalTargets=false;
    else if (infer && detected.length) followGoalTargets=true;
    if (!targets.length && supplied.length) rows.replaceChildren();
    for (const name of supplied) {
      if (targets.some(t=>t.name.toLowerCase()===name.toLowerCase())) continue;
      const organism=/人源|人类|\bhuman\b|Homo sapiens/i.test(goal)?'9606':'';
      const t = {name,organism,effect:'',where:'',site:''};
      targets.push(t);add(t,false,manual.length?'manual':'inferred');
    }
    if(manual.length) get('subject').value='';
    if (!get('modality').dataset.chosen) get('modality').value=/(?:蛋白质?|多肽|抗体|生物)药|结合蛋白|纳米抗体/.test(goal)?'protein':/小分子|药物/.test(goal)?'drug':'protein';
    if(!get('relationship').dataset.chosen) {
      get('relationship').value=/同时(?:识别|结合|占位)|共占位|三元复合物/.test(goal)?'simultaneous':
        /任[一意](?:个)?靶点|任选其一/.test(goal)?'either':
        /都(?:达标|满足)|全部.{0,12}满足|多个条件同时|\bAND\b/i.test(goal)?'all':'separate';
    }
    details.open=true;
    return {goal,targets,modality:get('modality').value,recipe:get('deliverable').value,relation:get('relationship').value,outcome:get('outcome').value.trim()};
  }
  return {read,reset};
}

function createTargetResults(get,node,button,reference,changed) {
  const box = get('design-delivery');
  let controller = null, records=[], slots=[], request=null, overview;
  function clear() {
    controller?.abort();
    controller=null;records=[];slots=[];request=null;box.replaceChildren();box.hidden=true;
  }
  function drawItem(index, text) {
    const el=slots[index];
    el.replaceChildren();
    const t=request.targets[index], url=new URL('https://www.uniprot.org/uniprotkb');
    url.searchParams.set('query',t.name);
    el.append(node('h6',(index+1)+'. '+(t.name||'靶点待填写')),
      node('p','期望作用：'+(t.effect||'待填写')+'　·　期望位置：'+(t.where||'待填写')),
      node('p','指定区域或结构位置：'+(t.site||'未指定')));
    const rec=records[index];
    if (!rec) {el.append(node('p',text));return;}
    const loc=rec.location;
    const line=node('p','数据库位置 · '+loc.label+'　');
    if (loc.url) line.append(reference(loc.accession||'来源条目',loc.url));
    else if (t.name) line.append(reference('按名称在 UniProt 核对',url.href));
    el.append(line);
    if(loc.note) el.append(node('p',loc.note));
    if(loc.structures?.length) {
      const structures=node('p','结构记录　');
      for(const record of loc.structures) {
        if(!/^(?:[0-9][a-z0-9]{3}|PDB_[A-Z0-9]{8})$/i.test(record.id)) continue;
        structures.append(reference([record.id,record.chains,record.method].filter(Boolean).join(' · '),'https://www.rcsb.org/structure/'+record.id),document.createTextNode('　'));
      }
      el.append(structures);
    }
    for (const [label,arr] of [['亚细胞定位',loc.compartments],['结构区域及编号',loc.features]]) {
      if (!arr.length) continue;
      const d=node('details'),s=node('summary',label+' · '+arr.length+' 项');
      if(label==='亚细胞定位') d.open=true;
      const ul=node('ul'); for(const item of arr) ul.append(node('li',item));
      d.append(s,ul);el.append(d);
    }
    const drugs=rec.drugs;
    if(drugs) {
      el.append(node('p',drugs.note));
      if(drugs.records.length) {
        const d=node('details'),list=node('ul'); d.append(node('summary','已登记小分子机制 · '+drugs.records.length+' 条'));
        for(const drug of drugs.records) {
          const li=node('li');li.append(reference(drug.name||drug.id,drug.url),document.createTextNode(' · '+(drug.action||'作用类型未注释')));
          if(drug.source) li.append(document.createTextNode('　'),reference('机制来源',drug.source));
          list.append(li);
        }
        d.append(list);el.append(d);
      }
    }
  }
  function updateOverview(done) {
    const count=request.targets.length;
    let statement='位置核查 '+done+' / '+count+' 项已结束。';
    if(request.modality==='drug' && count>1 && done===count) {
      const ids=new Set(records.map(r=>r?.location?.accession).filter(Boolean));
      const sets=records.map(r=>new Set((r?.drugs?.records||[]).map(v=>v.id)));
      if(request.relation==='either') {
        statement+=' 本轮至少一个靶点有记录的小分子共 '+new Set(sets.flatMap(s=>[...s])).size+' 个，按已返回记录统计。';
      } else if(ids.size!==count || records.some(r=>!r?.drugs || !['ok','partial','empty'].includes(r.drugs.status))) {
        statement+=' 靶点身份或药物记录尚不完整，全靶点覆盖待核查。';
      } else {
        const common=[...sets[0]].filter(id=>sets.every(s=>s.has(id)));
        statement+= common.length?' 本轮所有靶点均有机制记录的分子：'+common.join('、')+'。':' 已返回的记录中，未发现覆盖所有靶点的同一小分子。';
        if(records.some(r=>r?.drugs?.status==='partial')) statement+=' 部分来源仅返回了部分记录。';
      }
    }
    overview.textContent=statement;
  }
  function start(r,online) {
    clear(); request=r; box.hidden=false;
    box.append(node('h5','靶点与位置依据'),node('p','预期结果：'+(r.outcome||'待填写')+'　·　'+targetRelations[r.relation]));
    if(isTagReferenceRequest(r)) {
      const p=node('p','体外参考体系　');
      for(const e of tagEvidence) p.append(reference(e.id+' · '+e.chain,'https://www.rcsb.org/structure/'+e.id),document.createTextNode('　'));
      box.append(p);
      box.append(node('p','两条公开结构分别记录了各自标签与识别蛋白的结合。两种标签能否被同一候选同时识别，以及结合对荧光的影响，均待验证。'));
    }
    overview=node('p', online?'逐个核对靶点身份及位置。':'离线模式。上方为用户指定信息，数据库定位待查询。');
    overview.setAttribute('role','status');box.append(overview);
    for(const t of r.targets) {const el=node('section','','engine-target-result');slots.push(el);box.append(el);drawItem(slots.length-1,online?'等待查询公开条目。':'数据库位置：未联网核对。');}
    if(!r.targets.length) {box.append(node('p','请在上方添加靶点。'));return;}
    if (!online) return;
    const run=new AbortController();controller=run;
    box.append(button('重新核查靶点',()=>{start(r,true);changed();}));
    let next=0,done=0;
    async function worker() {
      while(!run.signal.aborted && next<r.targets.length) {
        const i=next++, t=r.targets[i];
        drawItem(i,'正在核查数据库位置。');
        try {
          const loc=await lookupOneTargetLocation(t,run.signal);
          if(run.signal.aborted) return;
          records[i]={location:loc};
          drawItem(i,'');changed();
          if(r.modality==='drug' && loc.accession && ['resolved','partial'].includes(loc.status)) {
            const drugs=await lookupKnownDrugs(loc.accession,run.signal);
            if(run.signal.aborted) return;
            records[i].drugs=drugs;
          }
        } catch {
          if(run.signal.aborted) return;
          if(records[i]) records[i].drugs={status:'error',note:'药物记录请求失败，可重试。',records:[]};
          else records[i]={location:{label:'未能获取',note:'请求失败，可重新核查。',accession:'',url:'',compartments:[],features:[]}};
        }
        drawItem(i,''); updateOverview(++done); changed();
      }
    }
    for(let i=0;i<Math.min(3,r.targets.length);i++) void worker();
  }
  return {start,clear,records:()=>records,summary:()=>overview?.isConnected?overview.textContent:''};
}

{
  const panel = document.getElementById('ppi-design-engine');
  const get = part => panel.querySelector('#ppi-engine-' + part);
  const form = get('form');
  const goal = get('goal');
  const route = get('route');
  const assets = get('assets');
  const online = get('online');
  const subject = get('subject');
  const result = get('result');
  const feedback = get('message');
  const copyStatus = get('copy-status');
  const copyCode = get('copy-code');
  const codeField = get('code-prompt');
  const statuses = {
    ready: '编程提示词已生成。',
    partial: '编程提示词已生成，其中标出了待补信息。',
    clarify: '编程提示词已生成。请核对其中需要澄清的目标。'
  };
  let revision = 0;
  let current = null;
  const live = createEngineOnlineView({host:get('live'), statusChanged:refreshExports});
  const requestEditor = createTargetRequestEditor(get,node,button,markEdited);
  const targetView = createTargetResults(get,node,button,reference,refreshExports);

  function node(tag, value, className) {
    const element = document.createElement(tag);
    if (value) element.textContent = value;
    if (className) element.className = className;
    return element;
  }

  function button(label, action) {
    const control = node('button', label);
    control.type = 'button';
    control.addEventListener('click', action);
    return control;
  }

  function reference(title, url) {
    const text = node('span', title);
    let href = '';
    if (typeof url === 'string' && /^#[a-z0-9][a-z0-9/_-]*$/i.test(url)) {
      href = url;
    } else {
      try {
        const parsed = new URL(url);
        if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) href = parsed.href;
      } catch { /* Resources without a usable URL retain their names. */ }
    }
    if (!href) return text;
    const link = node('a', title);
    link.href = href;
    if (!href.startsWith('#')) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    return link;
  }

  function resetCopyState() {
    revision++;
    copyStatus.textContent = '';
  }

  function markEdited() {
    const hadResult=!result.hidden;
    updateSettingsSummary();
    current = null;
    targetView.clear();
    live.clear();
    goal.removeAttribute('aria-invalid');
    resetCopyState();
    copyCode.disabled = true;
    codeField.value = '';
    get('evidence').open = false;
    result.hidden = true;
    feedback.textContent = hadResult ? '输入已修改，请重新生成编程提示词。' : '';
  }

  function updateSettingsSummary() {
    const selections = [];
    const count = assets.querySelectorAll('input:checked').length;
    if (count) selections.push(count + ' 项资料');
    if (route.value !== 'auto') selections.push('已指定目标');
    if (subject.value.trim()) selections.push('已指定靶标');
    const summary = get('settings-count');
    summary.textContent = selections.join(' · ');
    summary.hidden = !selections.length;
  }

  function resultJump(label, heading) {
    if (!heading) return;
    heading.tabIndex = -1;
    get('result-nav').append(button(label, () => {
      heading.focus({preventScroll:true});
      heading.scrollIntoView({block:'start'});
    }));
  }

  function refreshExports() {
    if (!current) return;
    const stages = Array.from(get('review').querySelectorAll('.engine-phase-evidence'));
    const records = live.stageRecords();
    for (const [index, box] of stages.entries()) {
      const matched = records.filter(item => Math.min(item.phase,stages.length-1) === index);
      box.replaceChildren();
      box.hidden = !matched.length;
      for (const item of matched) {
        const line = node('p');
        line.append(document.createTextNode(item.label+' · '), reference(item.title,item.url), document.createTextNode('。'+item.hint));
        box.append(line);
      }
    }
    const next = current.request
      ? targetCodePrompt(current.request, targetView.records())
      : legacyAgentPrompt(current.plan, current.text, current.assetNames, current.subjectText);
    if (codeField.value !== next) {
      const selectingAll = document.activeElement === codeField && codeField.value.length > 0 &&
        codeField.selectionStart === 0 && codeField.selectionEnd === codeField.value.length;
      resetCopyState();
      codeField.value = next;
      if (selectingAll) {
        codeField.select();
        copyStatus.textContent = '提示词已更新并全部选中，可使用系统复制命令。';
      }
    }
    copyCode.disabled = !codeField.value;
  }

  function updateSources() {
    if (current?.request) {
      if (online.checked) live.search(current.plan,current.text,'');
      else live.off();
      targetView.start(current.request,online.checked);
    } else if (!current || current.plan.status === 'clarify') live.clear();
    else if (online.checked) live.search(current.plan, current.text, subject.value.trim());
    else live.off();
    refreshExports();
  }

  function listSection(parent, heading, values, ordered) {
    if (!values.length) return;
    const group = node('section');
    const title = node('h5', heading);
    group.append(title);
    const list = node(ordered ? 'ol' : 'ul');
    for (const item of values) list.append(node('li', item));
    group.append(list);
    parent.append(group);
    return title;
  }

  function showWorkflow(parent, phases) {
    if (!phases.length) return;
    const list = node('ol', '', 'engine-workflow');
    for (const [index, phase] of phases.entries()) {
      const row = node('li');
      const detail = node('details');
      detail.open = index === 0;
      const summary = node('summary');
      summary.append(node('h6', phase.title));
      detail.append(summary);
      const definitions = node('dl');
      for (const [label, raw] of [['所需资料',phase.inputs], ['如何开展',phase.action],
          ['阶段产出',phase.output], ['判断与下一步',phase.decision]]) {
        const value = Array.isArray(raw) ? raw.join('\n') : raw;
        if (!value) continue;
        definitions.append(node('dt', label), node('dd', value));
      }
      detail.append(definitions);
      row.append(detail);
      const evidence = node('div', '', 'engine-phase-evidence');
      evidence.hidden = true;
      row.append(evidence);
      list.append(row);
    }
    const heading = node('h5', '分阶段研究流程');
    parent.append(heading, list);
    resultJump('研究流程 · ' + phases.length + ' 个阶段', heading);
  }

  function render(plan, text, assetNames, request) {
    updateSettingsSummary();
    current = null;
    live.clear();
    targetView.clear();
    resetCopyState();
    const title = plan.title || '研究方案';
    get('title').textContent = title;
    get('interpretation').textContent = plan.interpretation || '';
    const alternativeBox = get('alternatives');
    alternativeBox.replaceChildren();
    const alternatives = plan.alternatives.filter(item => Array.from(route.options).some(option => option.value === item.id));
    if (alternatives.length) {
      alternativeBox.append(node('span', '改按其他目标分析'));
      for (const item of alternatives) alternativeBox.append(button(item.label, () => {
        route.value = item.id;
        generate();
      }));
    }
    alternativeBox.hidden = !alternatives.length;

    const review = get('review');
    review.replaceChildren();
    get('result-nav').replaceChildren();
    const inputs = node('div', '', 'engine-input-grid');
    listSection(inputs, '目前可用的信息', plan.known);
    const missing = listSection(inputs, '还需补充的信息', plan.missing);
    if (inputs.childElementCount) review.append(inputs);
    showWorkflow(review, request ? plan.workflow : designWorkflow(plan, text, route.value));
    resultJump('待补资料 · ' + plan.missing.length + ' 项', missing);
    if (plan.models.length || plan.modelRationale) {
      const heading = node('h5', '模型与资源怎么用');
      review.append(heading);
      resultJump(plan.models.length ? '模型与资源 · ' + plan.models.length + ' 项' : '模型选择理由', heading);
      if (plan.modelRationale) review.append(node('p', plan.modelRationale));
      for (const model of plan.models) {
        const entry = node('div', '', 'engine-model');
        const name = node('p');
        name.append(reference(model.name, model.url));
        entry.append(name);
        if (model.reason) entry.append(node('p', model.reason));
        const fields = node('dl');
        for (const [label, value] of [['需要输入',model.input],['可获得的输出',model.output]]) {
          if (value) fields.append(node('dt', label), node('dd', value));
        }
        if (fields.childElementCount) entry.append(fields);
        review.append(entry);
      }
    }
    listSection(review, '验证与判读', plan.checks);
    if (plan.links.length) {
      review.append(node('h5', '相关案例与资料'));
      const links = node('div', '', 'engine-links');
      for (const item of plan.links) links.append(reference(item.title, item.url));
      review.append(links);
    }

    current = {plan, text, request, assetNames, subjectText:subject.value.trim()};
    get('evidence').open = false;
    result.hidden = false;
    feedback.textContent = statuses[plan.status] || statuses.partial;
    updateSources();
    const heading = get('code-heading');
    heading.focus({preventScroll:true});
    heading.scrollIntoView({block:'start'});
  }

  function generate() {
    const text = goal.value.trim();
    if (!text) {
      markEdited();
      goal.setAttribute('aria-invalid', 'true');
      feedback.textContent = '请先填写你希望蛋白完成的功能。';
      goal.focus();
      return;
    }
    goal.removeAttribute('aria-invalid');
    const selected = Array.from(assets.querySelectorAll('input:checked'));
    const request = requestEditor.read(text,subject.value);
    const assetIds = selected.map(input => input.value);
    if (request) request.availableAssets = assetIds;
    const plan = request ? targetRequestPlan(request) : proteinPlanner.plan(text, {route:route.value, assets:assetIds});
    render(plan, text, selected.map(input => input.labels[0].textContent.trim()),request);
  }

  async function copyAgentPrompt() {
    if (!codeField.value) return;
    const atRevision = revision;
    try {
      await navigator.clipboard.writeText(codeField.value);
      if (atRevision !== revision) return;
      copyStatus.textContent = '已复制，可粘贴给编程 Agent。';
    } catch {
      if (atRevision !== revision) return;
      codeField.focus({preventScroll:true});
      codeField.select();
      copyStatus.textContent = '已选中整段提示词，可使用系统复制命令。';
    }
  }

  for (const item of proteinPlanner.routes) {
    if (item.id === 'auto') continue;
    const option = node('option', item.label);
    option.value = item.id;
    route.append(option);
  }
  for (const item of proteinPlanner.assets) {
    const label = node('label');
    const input = node('input');
    input.type = 'checkbox';
    input.value = item.id;
    label.append(input, node('span', item.label));
    assets.append(label);
  }
  const exampleLabels = ['GFP 探针','两条序列的复合物','固定骨架','pERK 读出'];
  proteinPlanner.examples.forEach((sample, index) => {
    get('examples').append(button(exampleLabels[index] || sample, () => {
      const keepOnline = online.checked;
      form.reset();
      requestEditor.reset();
      online.checked = keepOnline;
      goal.value = sample;
      generate();
    }));
  });
  goal.addEventListener('input', markEdited);
  subject.addEventListener('input', markEdited);
  online.addEventListener('change', updateSources);
  route.addEventListener('change', markEdited);
  assets.addEventListener('change', markEdited);
  form.addEventListener('submit', event => { event.preventDefault(); generate(); });
  copyCode.addEventListener('click', copyAgentPrompt);
}

})();
