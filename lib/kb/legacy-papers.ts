// These exact texts were stored by older releases. Match them read-only so
// existing references stay attached to the public papers. Never rewrite a
// saved note or assign the public-paper presentation to an edited document.
export const legacyPapers = {
  s7: {
    title: "GitHub Copilot 对照实验：任务完成时间缩短 55.8%（2023）",
    text: "《The Impact of AI on Developer Productivity: Evidence from GitHub Copilot》由 Sida Peng 等人在 2023 年 2 月提交到 arXiv。\n\n实验设计是一场受控实验：招募开发者，任务是「尽快用 JavaScript 实现一个 HTTP 服务器」，随机分为使用 GitHub Copilot 的实验组和对照组。\n\n结果是：实验组完成任务的速度比对照组快 55.8%。论文还报告了异质性效应，认为 AI 结对编程可能对想转入软件开发行业的人帮助更大。\n\n需要注意的边界：任务是单一、结构清晰的编码任务，被试不是长期维护同一代码库的资深开发者——这一点和后出的 METR 研究恰好构成对照。",
  },
  s8: {
    title: "METR 随机对照实验：资深开发者用 AI 反而慢了 19%（2025）",
    text: "《Measuring the Impact of Early-2025 AI on Experienced Open-Source Developer Productivity》由 Becker、Rush、Barnes、Rein 在 2025 年 7 月提交。\n\n方法是一场随机对照试验（RCT）：16 位有中等 AI 使用经验的开发者，在平均熟悉 5 年的成熟开源项目里完成 246 个任务，每个任务随机决定是否允许使用早期 2025 年的 AI 工具（主要用 Cursor Pro 与 Claude 3.5/3.7 Sonnet）。\n\n关键数字：开发者事前预测 AI 能缩短 24% 的时间，事后自评缩短 20%，而实测结果是完成任务时间增加了 19%——AI 让这些人变慢了。这个结果也推翻了经济学专家（预测快 39%）与机器学习专家（预测快 38%）的判断。\n\n作者逐一检查了 20 种可能解释（项目规模、质量标准、使用经验等），认为虽然无法完全排除实验设计的影响，但减速效应在各种分析下都稳健。",
  },
} as const;
