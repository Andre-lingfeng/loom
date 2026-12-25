import { exampleBook } from "@/lib/kb/study";
import type { Study } from "@/lib/kb/study";

export const titles = {
  data: "数据与备份",
  review: "核对证据",
  checks: "核对记录",
  revisit: "研究回顾",
  model: "模型接入",
  new: "新建研究",
  edit: "修改问题",
  library: "素材库",
  choose: "调整对照素材",
  stars: "星标研究",
  history: "判断历史",
  notes: "我的判断",
  find: "查找研究",
  add: "添加素材",
  read: "来源详情",
  help: "研究台使用说明",
  menu: "工作区",
};
export type Mode = keyof typeof titles;
export const when = (at: number) =>
  new Date(at).toLocaleString("zh-CN", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const examples = exampleBook().studies;
const exampleTitles: Record<string, string> = {
  dev: "AI 编程与开发效率",
  long: "长上下文与检索",
  learn: "阅读与长期记忆",
};
export const copyLabel = (s: Study) => {
  const suffix = s.id.match(/~(\d+)$/);
  return suffix ? "导入副本 " + suffix[1] + " · " : "";
};
export const label = (s: Study) =>
  s.question === examples.find((q) => q.id === s.id)?.question ? exampleTitles[s.id] : s.question;
