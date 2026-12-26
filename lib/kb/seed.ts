import type { Source } from "./types";

const HOUR = 3_600_000;

/**
 * 预置素材：全部为**真实公开材料**，标题、日期、链接均可核对。
 * 正文是按原文整理的中文摘要（含关键数字），不是逐字翻译；
 * 引用时请以链接原文为准。UI 中每条都显示来源链接。
 */
export function seedSources(): Source[] {
  const now = Date.now();
  const base = { openedAt: now - 2 * HOUR };

  return [
    {
      ...base,
      id: "s1",
      kind: "url",
      title: "MIT 报告：95% 的企业生成式 AI 试点没有可衡量回报",
      url: "https://fortune.com/2025/08/18/mit-report-95-percent-generative-ai-pilots-at-companies-failing-cfo/",
      createdAt: now - 3 * HOUR,
      intent: "写「Agent 落地现状」一节时要引用的反方数据",
      tags: ["agent", "落地", "失败率"],
      summary:
        "MIT NANDA 的《The GenAI Divide》调查了 150 位管理者、350 名员工和 300 个公开部署，结论是约 5% 的试点带来快速收入增长，其余 95% 基本没有可衡量的损益影响。",
      text: "MIT 媒体实验室 NANDA 计划的报告《The GenAI Divide: State of AI in Business 2025》（Fortune 2025 年 8 月 18 日报道）给出的核心结论是：企业生成式 AI 试点中，约 5% 实现了快速收入增长，其余 95% 没有产生可衡量的损益影响。\n\n研究方法包括 150 位企业领导者的访谈、350 名员工的问卷，以及对 300 个公开 AI 部署案例的分析。\n\n报告主笔 Aditya Challapally 的解释并不指向模型能力：跑出来的团队往往只挑一个痛点、执行到位，并与工具提供方形成配合；而多数项目试图一次性改造太多流程。\n\n报告原文的表述是「95% 的失败率是企业 AI 解决方案中 GenAI 鸿沟最清晰的体现」。",
    },
    {
      ...base,
      id: "s2",
      kind: "url",
      title: "Anthropic 开源 Model Context Protocol（2024-11-25）",
      url: "https://www.anthropic.com/news/model-context-protocol",
      createdAt: now - 6 * HOUR,
      intent: "解释「为什么工具接入突然标准化了」",
      tags: ["mcp", "协议", "工具"],
      summary:
        "MCP 是连接 AI 助手与数据源的开放标准，用一套协议替代「每个数据源各写一个连接器」的碎片化集成，早期采用者包括 Block、Apollo，开发工具方有 Zed、Replit 等。",
      text: "Anthropic 于 2024 年 11 月 25 日开源 Model Context Protocol（MCP），定位是「连接 AI 助手与数据所在系统」的通用开放标准，覆盖内容仓库、业务工具和开发环境。\n\n它要解决的问题写得很直白：模型能力在快速进步，但仍受限于与数据的隔离——数据被锁在信息孤岛和遗留系统里，每接一个新数据源就要写一套自定义实现，系统难以规模化。\n\nMCP 的做法是用一套协议同时定义服务端（暴露数据）与客户端（AI 应用），并配套提供规范、SDK、Claude Desktop 的本地服务端支持，以及一个开源的服务端仓库。\n\n早期采用者包括 Block 和 Apollo；开发工具侧有 Zed、Replit、Codeium、Sourcegraph 在接入。",
    },
    {
      ...base,
      id: "s3",
      kind: "url",
      title: "RAG 原始论文：检索增强生成（NeurIPS 2020）",
      url: "https://arxiv.org/abs/2005.11401",
      createdAt: now - 26 * HOUR,
      intent: "给「为什么要引用」找理论依据",
      tags: ["rag", "检索", "引用"],
      summary:
        "RAG 把参数化记忆（预训练模型）与非参数化记忆（稠密向量索引）结合，在三个开放域问答任务上取得当时最好结果，并让「给出处」成为可能。",
      text: "Lewis 等人的《Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks》2020 年 5 月提交，后被 NeurIPS 2020 接收。\n\n论文指出的两个痛点：预训练模型把事实知识存在参数里，但对知识的访问与精确操作能力有限；同时「为决策提供出处（provenance）」和「更新世界知识」仍是开放问题。\n\nRAG 的方案是混合记忆——参数化记忆用预训练的 seq2seq 模型，非参数化记忆用 Wikipedia 的稠密向量索引，再配一个预训练神经检索器。\n\n结果是在三个开放域问答任务上达到当时最好水平，超过纯参数化模型和任务专用的检索-抽取架构；生成任务上，RAG 的输出比纯参数化基线更具体、更多样、更符合事实。",
    },
    {
      ...base,
      id: "s4",
      kind: "url",
      title: "Lost in the Middle：长上下文模型并不擅长用中间信息（TACL 2023）",
      url: "https://arxiv.org/abs/2307.03172",
      createdAt: now - 30 * HOUR,
      intent: "和「长上下文足够用」的乐观说法对照",
      tags: ["长上下文", "检索", "评测"],
      summary:
        "在多文档问答和键值检索任务上，相关信息出现在输入开头或结尾时表现最好，落在中间时性能显著下降——即便是明确的长上下文模型。",
      text: "Liu 等人的《Lost in the Middle: How Language Models Use Long Contexts》2023 年 7 月提交，后被 TACL 2023 接收。\n\n论文的出发点是一个被忽略的问题：模型能接受长上下文输入，不代表它能用好长上下文。作者设计了两个需要「在输入中定位相关信息」的任务——多文档问答与键值检索。\n\n实验发现，仅仅改变相关信息在输入中的位置，性能就会显著变化：信息在开头或结尾时表现最好，必须访问长上下文中部时明显退化，而且在明确支持长上下文的模型上同样成立。\n\n作者的结论是，当前模型并不能稳健地利用长输入中的信息，这也给后续长上下文模型提供了新的评测协议。",
    },
    {
      ...base,
      id: "s5",
      kind: "url",
      title: "Gemini 1.5：百万级 token 上下文的多模态模型（2024）",
      url: "https://arxiv.org/abs/2403.05530",
      createdAt: now - 4 * 86_400_000,
      // 故意不写意图：用于演示「收件箱」的待消化状态
      tags: ["长上下文", "多模态", "gemini"],
      summary:
        "Google 的 Gemini 1.5 技术报告，主题是跨数百万 token 上下文的多模态理解，是「把整本书直接塞进上下文」这条路线的重要节点。",
      text: "Gemini Team 的《Gemini 1.5: Unlocking multimodal understanding across millions of tokens of context》2024 年 3 月首次提交，最新修订于 2024 年 12 月。\n\n报告的标题本身说明了方向：跨数百万 token 上下文的多模态理解能力——把长文档、长音视频直接作为上下文输入，而不是先切片检索再拼接。\n\n这条路线与 RAG 形成对照：RAG 假设「先检索再生成」，长上下文路线假设「上下文足够长就不必检索」。\n\n值得注意的是，长上下文能力与「能否可靠利用上下文中的信息」是两个问题，后者需要独立评测。",
    },
    {
      ...base,
      id: "s6",
      kind: "url",
      title: "Test-enhanced Learning：检索练习为何比重复阅读更有效",
      url: "https://www.psychologicalscience.org/observer/test-enhanced-learning",
      createdAt: now - 6 * 86_400_000,
      intent: "「逼你输出」这一产品主张的心理学依据",
      tags: ["学习", "记忆", "输出"],
      summary:
        "美国心理科学协会（APS）关于「以测代学」的综述：主动检索（自测、复述、写作）比反复阅读更能带来长期保持，尽管阅读时主观上更「流畅」。",
      text: "美国心理科学协会（APS）的 Observer 栏目有一篇关于 test-enhanced learning 的综述，梳理 Roediger 与 Karpicke 等人关于「检索练习」的研究脉络。\n\n核心结论是：把时间花在主动检索上（自测、复述、写作），比反复阅读更能形成长期记忆；而重复阅读会带来「流畅感」，让人误以为自己已经掌握。\n\n这解释了一个常见现象：收藏了很多材料、读得很顺，真正要用的时候却调不出来——因为整个过程缺少检索与输出环节。\n\n对知识管理工具的含义是：只做「收藏 + 阅读」的产品，实际上在强化流畅错觉；真正的价值在于逼用户检索、复述、建立连接。",
    },
    {
      ...base,
      id: "s7",
      kind: "url",
      title: "GitHub Copilot 对照实验：任务完成时间缩短 55.8%（2023）",
      url: "https://arxiv.org/abs/2302.06590",
      createdAt: now - 8 * 86_400_000,
      intent: "和 METR 的结果一起读，分清哪些条件不同",
      tags: ["编程", "生产力", "评测"],
      summary:
        "在完成同一项 JavaScript 编程任务的开发者中，获得 Copilot 使用权的一组平均耗时比对照组缩短约 55.8%。",
      text: "Peng 等人在 2023 年发表了关于 AI 编程助手 GitHub Copilot 与开发效率的受控实验。研究随机分配 95 名开发者，45 人获得 Copilot 使用权，50 人进入对照组。\n\n两组的任务相同，都是「尽快用 JavaScript 实现一个 HTTP 服务器」。研究以建立仓库到首次提交通过全部 12 项测试的代码之间的时间衡量完成用时。\n\n实验结果显示，在完成任务的开发者中，获准使用 AI 编程助手 Copilot 的一组平均用时 71.17 分钟，对照组平均用时 160.89 分钟，前者耗时缩短约 55.8%。\n\n这个比较限于完成者和一项明确的编程任务。它无法说明熟悉大型代码库的开发者在维护工作中也会获得同样的收益。",
    },
    {
      ...base,
      id: "s8",
      kind: "url",
      title: "METR 随机对照实验：允许使用 AI 时任务耗时增加 19%（2025）",
      url: "https://arxiv.org/abs/2507.09089",
      createdAt: now - 9 * 86_400_000,
      intent: "区分开发者的事前预测、事后自评和实测结果",
      tags: ["编程", "生产力", "反证"],
      summary:
        "METR 研究了 16 位开发者在熟悉项目中的 246 个任务。允许使用 AI 时，任务耗时估计增加 19%。",
      text: "Becker 等人于 2025 年发表 METR 的随机对照实验，考察当年上半年的 AI 编程工具。\n\nMETR 招募了 16 位开发者，在成熟开源项目中处理 246 个任务。他们参与各自项目的时间平均约为 5 年。研究按任务随机分配是否允许使用 AI，其中 136 项允许使用，110 项禁止使用。\n\n开发者事前预测使用 AI 编程工具能让用时缩短 24%，事后自评缩短 20%，实测结果是完成任务时间增加了 19%。这三个百分比分别表示预测、自我感受与研究估计。\n\n研究按预计不用 AI 时的任务用时控制难度，用对数时间回归估计耗时变化。结论适用于这里的人员、工具和任务，不能直接推广到所有开发者。",
    },
  ];
}
