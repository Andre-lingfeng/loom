"use client";

import { useMemo } from "react";
import { AlertTriangle, Check, Target, X } from "lucide-react";

import { analyzeGaps } from "@/lib/kb/gaps";
import { useKb } from "@/lib/kb/store";
import type { GapLevel } from "@/lib/kb/types";
import { cn } from "@/lib/utils";

import { card } from "./theme";
import { Badge } from "./ui";

const LEVEL_META: Record<
  GapLevel,
  { icon: typeof Check; label: string; className: string; tone: "ok" | "warn" | "danger" }
> = {
  ok: { icon: Check, label: "多条命中", className: "text-emerald-400", tone: "ok" },
  weak: { icon: AlertTriangle, label: "需核对", className: "text-amber-300", tone: "warn" },
  missing: { icon: X, label: "空白", className: "text-red-400", tone: "danger" },
};

export function GapView() {
  const goal = useKb((s) => s.goal);
  const setGoal = useKb((s) => s.setGoal);
  const sources = useKb((s) => s.sources);
  const select = useKb((s) => s.select);

  const report = useMemo(
    () => (goal.trim().length > 1 ? analyzeGaps(goal, sources) : null),
    [goal, sources],
  );

  return (
    <div className="mx-auto w-full max-w-3xl px-6 py-6">
      <div className="mb-5">
        <h2 className="text-xl font-medium tracking-tight">写到哪儿卡住了？</h2>
        <p className="mt-1.5 text-xs leading-relaxed text-white/35">
          写下目标，检查关键词命中、重复来源和有分歧的材料。
        </p>
      </div>

      <textarea
        value={goal}
        onChange={(event) => setGoal(event.target.value)}
        rows={2}
        placeholder="例：写一篇 AI Agent 落地现状的综述"
        className="w-full resize-none rounded-2xl bg-[var(--kb-surface-2)] px-4 py-3 text-sm leading-relaxed text-white ring-1 ring-white/[0.07] outline-none transition-shadow placeholder:text-white/25 focus:ring-white/20"
      />

      {!report && (
        <div className="mt-5 rounded-2xl border border-dashed border-white/10 p-12 text-center">
          <Target size={18} className="mx-auto text-white/25" />
          <p className="mt-2 text-sm text-white/50">输入一句目标就会自动体检</p>
          <p className="mt-1 text-2xs text-white/25">不联网、不生成，纯本地覆盖度计算</p>
        </div>
      )}

      {report && (
        <div className="mt-5 space-y-3">
          <div className={`${card} p-5`}>
            <div className="flex items-center gap-3">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                <div
                  className={cn(
                    "h-full rounded-full transition-all duration-500",
                    report.coverage >= 67
                      ? "bg-emerald-400"
                      : report.coverage >= 34
                        ? "bg-amber-300"
                        : "bg-red-400",
                  )}
                  style={{ width: `${Math.max(report.coverage, 4)}%` }}
                />
              </div>
              <span className="shrink-0 text-2xs text-white/40">
                多条命中 {report.coverage}%
              </span>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-white/85">
              {report.verdict}
            </p>
          </div>

          <div className="space-y-1.5">
            {report.terms.map((term) => {
              const meta = LEVEL_META[term.level];
              const Icon = meta.icon;
              return (
                <div
                  key={term.term}
                  className={`${card} flex items-start gap-3 px-4 py-3`}
                >
                  <Icon size={15} className={cn("mt-0.5 shrink-0", meta.className)} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm text-white/85">{term.term}</span>
                      <Badge tone={meta.tone}>
                        {term.disputed ? "保留双方" : meta.label} · 去重后 {term.count} 条
                      </Badge>
                      {term.matches > term.count && <span className="text-xs text-white/55">合并了 {term.matches - term.count} 条重复材料</span>}
                      {term.approximate > 0 && <span className="text-xs text-white/55">另有 {term.approximate} 条近似命中</span>}
                    </div>

                    {term.sourceIds.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {term.sourceIds.map((id, index) => {
                          const source = sources.find((item) => item.id === id);
                          if (!source) return null;
                          return (
                            <button
                              key={id}
                              onClick={() => select(id)}
                              className="max-w-full truncate rounded-md bg-white/[0.06] px-1.5 py-0.5 text-2xs text-white/45 transition-colors hover:bg-white/10 hover:text-white"
                            >
                              {index >= term.matches && "近似 · "}{source.title}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="mt-1 text-2xs text-white/25">
                        没有直接命中，可尝试同义词
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <p className="px-1 text-2xs leading-relaxed text-white/20">
            按标题和正文匹配。同一网址或相同正文只计一次，近似命中和反方归档不计入。至少 3 条直接命中且没有已记录分歧的词组才计入覆盖率，来源是否独立仍需核实。
          </p>
        </div>
      )}
    </div>
  );
}
