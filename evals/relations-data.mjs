// Exact public 20-card input from main e63dc50. Labels are never sent.
const SOURCES = [
  [
    "a1",
    "GitHub Copilot 对照实验",
    "在受控实验中，使用 Copilot 的任务完成时间比对照组缩短 55.8%。样本是在线编程任务。",
  ],
  ["a2", "METR 随机对照实验", "资深开源开发者在真实仓库任务中使用 AI 工具，完成时间反而增加 19%。"],

  [
    "b1",
    "Lost in the Middle",
    "长上下文模型对位于中间位置的信息利用率显著下降，即使上下文窗口足够。检测其原文。",
  ],
  [
    "b2",
    "长上下文够用论",
    "在单文档、单次任务的场景下，把全文放进上下文足以替代 RAG，RAG 会退化为成本优化手段。",
  ],

  ["c1", "MIT NANDA 报告", "约 95% 的企业生成式 AI 试点没有产生可衡量的损益影响。"],
  ["c2", "同一报告的补充说法", "该报告同时指出，只有约 5% 的试点带来了可测量的收益。"],

  [
    "d1",
    "RAG 原始论文",
    "检索增强生成在知识密集型任务上显著优于纯参数化模型，并让引用出处成为可能。",
  ],
  ["d2", "RAG 落地实践", "某团队接入检索增强后，客服问答的事实准确率提升，编造回答的比例下降。"],

  ["e1", "番茄工作法", "每 25 分钟专注工作后休息 5 分钟，四个循环后长休息一次。"],
  ["e2", "睡眠与记忆", "深睡阶段对陈述性记忆的巩固起关键作用，睡眠剥夺会削弱回忆表现。"],
  ["e3", "咖啡因代谢", "咖啡因在人体内的半衰期约为 5 小时，个体差异较大。"],
  ["e4", "康奈尔笔记法", "把页面分为线索、笔记、总结三栏，课后用线索栏自我提问。"],
  ["e5", "费曼技巧", "用尽量简单的语言把概念讲给外行，讲不通的地方就是理解的缺口。"],
  ["e6", "间隔重复", "把复习分散到多天进行，长期保持率显著优于集中突击。"],
  ["e7", "测试效应", "主动回忆比重复阅读更能提升长期记忆，测验本身就是学习。"],

  ["f1", "MCP 协议", "模型上下文协议统一了 AI 助手与外部数据源的连接方式，替代每家自写的适配器。"],
  ["f2", "MCP 接入实践", "某公司把三个内部系统接入 MCP 后，工具调用的适配工作量从 N×M 降到 N+M。"],
  ["f3", "百万级上下文模型", "新一代模型把上下文窗口提升到 100 万 token，可直接放入整本书。"],
  ["f4", "长上下文的成本", "在批量检索场景下，长上下文方案的推理成本明显高于向量检索加片段注入。"],
  ["f5", "结构化输出经验", "要求模型只输出 JSON 并给出示例，能显著降低解析失败率。"],
];

const historical = SOURCES.map(([id, title, text]) => ({ id, title, text }));

// Separate synthetic controls. Never pool these with historical scores.
const controls = [
  ["x1", "独立复核甲", "批号 L17 的 2025 年 3 月封存终表显示，全部 100 件中恰有 12 件不合格。"],
  ["x2", "独立复核乙", "批号 L17 的 2025 年 3 月同一封存终表显示，全部 100 件中恰有 18 件不合格。"],
  ["x3", "交通通告", "2025 年 8 月 9 日，青湖东桥全天禁止机动车通行。"],
  ["x4", "出行提醒", "青湖东桥于 2025 年 8 月 9 日全天封闭机动车交通。"],
  ["x5", "气象判断", "雨量站 Q 在 2025 年 9 月 1 日的累计降水超过 50 毫米。"],
  [
    "x6",
    "分时段原始记录",
    "雨量站 Q 在 2025 年 9 月 1 日前十二小时和后十二小时分别测得降水 30 和 26 毫米。",
  ],
  ["x7", "园艺记录", "这批月季采用扦插繁殖。"],
  ["x8", "音乐课", "钢琴练习使用节拍器。"],
].map(([id, title, text]) => ({ id, title, text }));

// Each pair has a single state. Unlisted pairs are unjudged, never implicit negatives.
const negatives = [
  ["e1", "e3", "none"],
  ["e1", "e5", "none"],
  ["e3", "e4", "none"],
  ["e3", "e5", "none"],
  ["e3", "e6", "none"],
  ["e3", "e7", "none"],
];
export const suites = {
  audit: {
    sources: historical,
    labels: [["a1", "a2", "related"], ["e6", "e7", "related"], ...negatives],
  },
  // Counterfactual: keep all five old positive labels while changing only scoring.
  bridge: {
    sources: historical,
    labels: [
      ["a1", "a2", "contradicts"],
      ["b1", "b2", "contradicts"],
      ["c1", "c2", "duplicates"],
      ["d1", "d2", "supports"],
      ["e6", "e7", "supports"],
      ...negatives,
    ],
  },
  controls: {
    sources: controls,
    labels: [
      ["x1", "x2", "contradicts"],
      ["x3", "x4", "duplicates"],
      ["x5", "x6", "supports"],
      ["x7", "x8", "none"],
    ],
  },
};
