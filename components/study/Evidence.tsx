import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  FileText,
  Github,
  Quote,
  ExternalLink,
} from "lucide-react";
import type { Source } from "@/lib/kb/types";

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

export function studyOf(s: Source) {
  return s.id === "s7" || s.id === "s8" ? studies[s.id] : null;
}
export function Emblem({ id }: { id: string }) {
  return (
    <span
      aria-hidden="true"
      className={"lm-emblem " + (id === "s7" ? "lm-github" : id === "s8" ? "lm-metr" : "")}
    >
      {id === "s7" ? (
        <Github size={20} strokeWidth={2} />
      ) : id === "s8" ? (
        <svg viewBox="0 0 26 24" width="23" height="23" fill="currentColor">
          <path d="M2 20V11L8.5 4v16zM10 20v-9l6.5-7v16zM18 20v-9l6-7v16z" />
        </svg>
      ) : (
        <FileText size={18} />
      )}
    </span>
  );
}

export function Evidence({
  item,
  index,
  extract,
  open,
}: {
  item: Source;
  index: number;
  extract: boolean;
  open: () => void;
}) {
  const paper = studyOf(item);
  const down = item.id === "s7";
  const Arrow = down ? ArrowDownRight : ArrowUpRight;
  const clip = paper?.excerpt ?? item.text.slice(0, 220) + (item.text.length > 220 ? "…" : "");
  return (
    <article
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("button,.lm-bars")) return;
        if (!window.getSelection()?.toString()) open();
      }}
      className={"lm-card " + (item.id === "s8" ? "lm-rust" : "")}
    >
      <div className="lm-card-head">
        <Emblem id={item.id} />
        <div className="lm-card-name">
          <h3>{paper?.name ?? item.title}</h3>
          <span>{paper?.by ?? (item.url ? "链接素材" : "文本素材")}</span>
        </div>
        <span className="lm-index">[{index + 1}]</span>
      </div>
      {extract ? (
        <div className="lm-quote">
          <Quote size={17} />
          <blockquote>{clip}</blockquote>
          <p>{paper?.source ?? (item.id.startsWith("s") ? "中文整理 · 素材正文" : "素材正文")}</p>
        </div>
      ) : paper ? (
        <>
          <div className="lm-results">
            <div>
              <div className="lm-number">
                <Arrow size={32} strokeWidth={2.15} />
                {paper.change}
                <small>%</small>
              </div>
              <span>任务耗时{paper.unit}</span>
            </div>
            <div
              className="lm-bars"
              tabIndex={0}
              role="img"
              aria-label={"各自对照组耗时为 100，允许 AI 组为 " + paper.index}
            >
              <div>
                对照
                <i style={{ width: "68%" }} />
              </div>
              <div>
                AI
                <i style={{ width: (68 * paper.index) / 100 + "%" }} />
              </div>
            </div>
          </div>
          <dl>
            <div>
              <dt>研究对象</dt>
              <dd>{paper.participants}</dd>
            </div>
            <div>
              <dt>实验任务</dt>
              <dd>{paper.task}</dd>
            </div>
          </dl>
        </>
      ) : (
        <p className="lm-summary">{item.summary || item.text.slice(0, 230)}</p>
      )}
      <button className="lm-card-end" onClick={open}>
        <FileText size={15} />
        {paper ? "查看研究依据" : "查看素材详情"}
        <ChevronRight size={15} />
      </button>
    </article>
  );
}

export function Reading({ item }: { item: Source }) {
  const paper = studyOf(item);
  return (
    <div className="lm-reading">
      <Emblem id={item.id} />
      <h2>{item.title}</h2>
      {paper && (
        <>
          <h3>论文摘录</h3>
          <blockquote>{paper.excerpt}</blockquote>
          <p>{paper.source}</p>
          <h3>如何理解这项结果</h3>
          <p>{paper.note}</p>
        </>
      )}
      {!paper && item.id.startsWith("s") && <h3>中文整理</h3>}
      {!paper && <p>{item.text}</p>}
      {(paper || item.url) && (
        <a href={paper?.link ?? item.url} target="_blank" rel="noopener noreferrer">
          {paper ? "打开论文对应页" : "打开来源链接"}
          <ExternalLink size={15} />
        </a>
      )}
    </div>
  );
}
