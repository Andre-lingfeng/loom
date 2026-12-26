import { legacyPapers } from "./legacy-papers.ts";
import { seedSources } from "./seed.ts";
import type { Source } from "./types.ts";

// Manually checked extracts for the two public demo papers. Never inferred from user text.
export const studies = {
  s7: {
    name: "GitHub Copilot",
    by: "Peng 等 · 2023",
    unit: "缩短",
    change: 55.8,
    index: 44.2,
    participants: "95 名开发者随机分组",
    task: "用 JavaScript 编写 HTTP 服务器",
    excerpt:
      "Conditioning on completing the task, the average completion time from the treated group is 71.17 minutes and 160.89 minutes for the control group.",
    note: "只比较完成任务者。Copilot 组平均用时 71.17 分钟，对照组 160.89 分钟。单项任务的结果不能直接推广到大型项目。",
    source: "Peng 等 · 论文第 5 页 · Results",
    link: "https://arxiv.org/pdf/2302.06590v1#page=5",
  },
  s8: {
    name: "METR",
    by: "Becker 等 · 2025",
    unit: "增加",
    change: 19,
    index: 119,
    participants: "16 名熟悉项目的开源开发者",
    task: "在成熟开源项目中完成 246 项任务",
    excerpt:
      "Surprisingly, we find that allowing AI actually increases completion time by 19%—AI tooling slowed developers down.",
    note: "开发者平均已在各自项目上工作 5 年。研究对每个任务随机分配是否允许使用 AI，分析的是耗时变化。19% 是研究估计值，不能与另一实验的百分比直接相减。",
    source: "Becker 等 · 论文第 1 页 · Abstract",
    link: "https://arxiv.org/pdf/2507.09089v2#page=1",
  },
};

const originals = new Map(seedSources().map((s) => [s.id, s]));
export function isExample(s: Source) {
  const original = originals.get(s.id);
  if (!original || original.url !== s.url) return false;
  if (original.title === s.title && original.text === s.text) return true;
  const older = s.id === "s7" || s.id === "s8" ? legacyPapers[s.id] : null;
  return !!older && older.title === s.title && older.text === s.text;
}
export function studyOf(s: Source) {
  if (!isExample(s)) return null;
  return s.id === "s7" || s.id === "s8" ? studies[s.id] : null;
}
