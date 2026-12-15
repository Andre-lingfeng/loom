"use client";
import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  Check,
  BookOpen,
  CircleCheck,
  RotateCcw,
  BookmarkPlus,
  FileSearch,
  ChevronDown,
  Plus,
} from "lucide-react";
import type { Study } from "@/lib/kb/study";
import type { Anchor } from "@/lib/kb/anchors";
import type { Source } from "@/lib/kb/types";
import { revisit, dismiss, citationsFor, canKeep, keepConclusion } from "@/lib/kb/revisit";
import type { Revisit } from "@/lib/kb/revisit";

const captions = {
  invalid: "依据有变化",
  added: "已补入对照",
  possible: "可能相关",
  waiting: "待补材料",
};
const date = (at: number) => new Date(at).toLocaleDateString("zh-CN");
type Props = {
  studies: Study[];
  sources: Source[];
  inspect: (s: Source, r?: Anchor) => void;
  update: (s: Study) => boolean;
  resume: (s: Study) => void;
  create: () => void;
  locked: boolean;
};
export function RevisitPanel({ studies, sources, inspect, update, resume, create, locked }: Props) {
  const items = useMemo(() => revisit(studies, sources), [studies, sources]);
  const closed = studies.filter((s) => !!s.closedAt).sort((a, b) => b.closedAt! - a.closedAt!);
  const [finished, setFinished] = useState(false);
  const [limit, setLimit] = useState(3);
  const [message, setMessage] = useState("");
  const rows = finished ? closed : items;
  function apply(next: Study, notice: string) {
    if (update(next)) setMessage(notice);
  }
  function card({ study: s, kind, source, snippet, issue, anchor }: Revisit) {
    const last = s.history[0];
    return (
      <article className="lm-return-card" key={s.id} data-kind={kind}>
        <header>
          <b>
            {kind === "invalid" ? <FileSearch /> : <BookmarkPlus />}
            {captions[kind]}
          </b>
          {s.followUp && <time>标记于 {date(s.followUp.since)}</time>}
        </header>
        <h3>{s.question}</h3>
        {last && (
          <p className="lm-return-text">
            <span>上次判断</span>
            {last.text}
          </p>
        )}
        {!last && s.draft?.trim() && (
          <p className="lm-return-text">
            <span>草稿</span>
            {s.draft}
          </p>
        )}
        {s.followUp?.gap.trim() && (
          <p className="lm-return-text">
            <span>还缺</span>
            {s.followUp.gap}
          </p>
        )}
        {issue && <p className="lm-return-issue">{issue}</p>}
        {source && (
          <button className="lm-return-source" onClick={() => inspect(source, anchor)}>
            <strong>
              <BookOpen />
              {source.title}
              <ArrowUpRight />
            </strong>
            {snippet && <span>{snippet}</span>}
          </button>
        )}
        {kind === "waiting" && <p>暂无新的材料提示。可以继续写，或补充一份材料。</p>}
        {kind === "possible" && <p>新素材的正文与待补内容有匹配，请先核对原文。</p>}
        <div className="lm-return-actions">
          {kind === "possible" && source && (
            <button
              className="lm-primary"
              disabled={locked}
              onClick={() =>
                apply({ ...s, ids: [...s.ids, source.id] }, "已加入对照，原判断和草稿保持不变。")
              }
            >
              <Plus />
              加入对照
            </button>
          )}
          <button
            className={kind === "possible" ? "lm-inline" : "lm-primary"}
            onClick={() => resume(s)}
          >
            {kind === "invalid" ? "检查引用" : "继续研究"}
            <ArrowRight />
          </button>
          {source && (kind === "added" || kind === "possible") && (
            <button
              className="lm-inline"
              disabled={locked}
              onClick={() => apply(dismiss(s, source), "已隐藏此版本的提示，素材仍然保留。")}
            >
              {kind === "added" ? "已看过" : "忽略这条"}
            </button>
          )}
          {kind !== "invalid" && canKeep(s, sources) && (
            <button
              className="lm-inline"
              disabled={locked}
              onClick={() =>
                apply(keepConclusion(s, sources, Date.now()), "已维持原判并取消待补。原引用未变。")
              }
            >
              <Check />
              维持原判
            </button>
          )}
          <button
            className="lm-inline lm-end-return"
            disabled={locked}
            onClick={() => apply({ ...s, closedAt: Date.now() }, "已移到「已结束」，可随时恢复。")}
          >
            结束回顾
          </button>
        </div>
      </article>
    );
  }
  return (
    <div className="lm-return">
      <div className="lm-return-tabs">
        {[false, true].map((done) => (
          <button
            key={String(done)}
            aria-pressed={finished === done}
            onClick={() => {
              setFinished(done);
              setMessage("");
              setLimit(3);
            }}
          >
            {done ? "已结束" : "待回顾"}
            <small>{done ? closed.length : items.length}</small>
          </button>
        ))}
      </div>
      <p role="status">
        {message ||
          (finished
            ? "结束回顾会保留问题、判断与草稿。"
            : "优先检查失效引用。只在打开回顾时检索本机素材。")}
      </p>
      {!rows.length && (
        <div className="lm-return-empty">
          <CircleCheck size={28} />
          <h3>{finished ? "还没有结束的回顾" : "目前没有待回顾的问题"}</h3>
          {!finished && (
            <>
              <p>写判断时选「暂不判断」，记下缺少的证据。补入材料后，回到这里接着研究。</p>
              <button className="lm-outline" onClick={create}>
                新建研究
                <Plus size={16} />
              </button>
            </>
          )}
        </div>
      )}
      {finished
        ? closed.slice(0, limit).map((s) => (
            <article className="lm-return-card" key={s.id}>
              <header>
                <b>已结束</b>
                <time>{date(s.closedAt!)}</time>
              </header>
              <h3>{s.question}</h3>
              {s.followUp?.gap.trim() && <p className="lm-return-text">{s.followUp.gap}</p>}
              <div className="lm-return-actions">
                <button
                  className="lm-outline"
                  disabled={locked}
                  onClick={() => apply({ ...s, closedAt: undefined }, "已恢复回顾。")}
                >
                  <RotateCcw />
                  恢复回顾
                </button>
                <button className="lm-inline" onClick={() => resume(s)}>
                  查看研究
                  <ArrowRight />
                </button>
              </div>
            </article>
          ))
        : items.slice(0, limit).map(card)}
      {rows.length > limit && (
        <button className="lm-inline lm-return-more" onClick={() => setLimit(limit + 3)}>
          显示更多 · 还有 {rows.length - limit} 项<ChevronDown size={15} />
        </button>
      )}
    </div>
  );
}

export function Backlinks({
  source,
  studies,
  open,
}: {
  source: Source;
  studies: Study[];
  open: (s: Study, index: number) => void;
}) {
  const links = useMemo(() => citationsFor(source, studies), [source, studies]);
  if (!links.length) return null;
  return (
    <div className="lm-backlinks">
      <h3>引用过这份素材的判断 · {links.length}</h3>
      {links.map(({ study, judgment, current, quote, index }) => (
        <button
          className="lm-return-source"
          key={study.id + "-" + index}
          onClick={() => open(study, index)}
        >
          <small>
            {current ? "最近判断" : "历史判断"} · {date(judgment.at)}
            {!quote ? " · 引用已失效" : ""}
          </small>
          <strong>
            {judgment.question ?? study.question}
            <ArrowUpRight />
          </strong>
          <span>{judgment.text}</span>
        </button>
      ))}
    </div>
  );
}
