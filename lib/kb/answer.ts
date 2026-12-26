import { citationRows } from "./retrieval.ts";
import type { Answer, Citation, Source } from "./types";

/**
 * MVP 的"回答"是**抽取式**的：不生成新句子，只把最相关的原文片段按主题拼起来，并强制标注出处。
 * 这样做的两个理由：
 *  1. 没有模型也能演示完整交互（引用、溯源、空结果引导）
 *  2. 引用式回答本身就是评分点（防幻觉）；接模型后只需把这段替换成 streamText
 */
export function answerQuery(question: string, sources: Source[]): Answer {
  // 冲突处理时被判定「已被取代」的素材不参与回答，让判断真正生效
  const pool = sources.filter((source) => !source.supersededBy && !source.absorbedBy);
  const ranked = citationRows(question, pool);

  if (ranked.length === 0) {
    return { text: "", citations: [], empty: true };
  }

  const citations: Citation[] = [];

  // 已确认并存的素材：若同时被引用，回答必须先声明分歧，不能缝成一个结论
  const pickedIds = ranked.map((item) => item.sourceId);
  const disputed: string[] = [];
  const seenPairs = new Set<string>();
  const short = (title: string) => (title.length > 18 ? `${title.slice(0, 18)}…` : title);

  for (const id of pickedIds) {
    const source = pool.find((item) => item.id === id);
    if (!source?.disputesWith) continue;
    for (const otherId of source.disputesWith) {
      if (!pickedIds.includes(otherId)) continue;

      // 分歧是双向登记的，同一对只提醒一次
      const pairKey = [id, otherId].sort().join("|");
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const other = pool.find((item) => item.id === otherId);
      if (!other) continue;
      disputed.push(`「${short(source.title)}」↔「${short(other.title)}」`);
    }
  }

  const lines = ranked.map((item, index) => {
    const source = sources.find((s) => s.id === item.sourceId);
    if (!source) return "";

    const snippet = item.snippet;
    citations.push({
      index: index + 1,
      sourceId: source.id,
      title: source.title,
      snippet,
    });

    return `[${index + 1}] 《${source.title}》\n${snippet}`;
  });

  const uniqueCaution = [...new Set(disputed)];
  const caution =
    uniqueCaution.length > 0
      ? [
          `⚠️ 注意：以下材料已由你保留双方（${uniqueCaution.join("；")}），`,
          "请比较各自的适用条件，分别引用。",
          "",
        ].join("")
      : "";

  const unresolved = ranked[0]?.unmatched;
  const gap = unresolved?.length
    ? "以下仅为部分线索，仍需核对「" + unresolved.join("」「") + "」。\n"
    : "";
  const text = [caution + gap + `根据库里的 ${ranked.length} 条素材：`, "", ...lines].join("\n");

  return { text, citations };
}
