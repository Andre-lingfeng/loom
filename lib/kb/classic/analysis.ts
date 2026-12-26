import { checkedAnswer } from "../answer-policy.ts";
import type { Answer, Conflict, Source } from "../types.ts";
import type { SuggestedSource } from "../suggest.ts";

type Ports = {
  generateBrief: typeof import("../generate.ts").generateBrief;
  generateAnswer: typeof import("../generate.ts").generateAnswer;
  suggestSources: typeof import("../suggest.ts").suggestSources;
  readWebpage: typeof import("../importing/webpage.ts").readWebpage;
};
type Progress = "idle" | "loading" | "error";
export interface AnalysisState {
  answer: Answer | null;
  briefCloud: { text: string; tokens: number | null } | null;
  briefStatus: Progress;
  briefError: string | null;
  answerCloud: { text: string; extra: string; tokens: number | null } | null;
  answerStatus: Progress;
  answerError: string | null;
  suggestions: SuggestedSource[];
  suggestStatus: Progress;
  suggestError: string | null;
  suggestAdding: number | null;
}
type State = AnalysisState & {
  question: string;
  sources: Source[];
  conflicts: Conflict[];
  addSource: (input: Pick<Source, "kind" | "title" | "text" | "url" | "intent">) => string;
};

// Each workspace owns its own request lifetimes. Changing a question or
// restoring a library invalidates successes and failures from older requests.
export function createAnalysis(
  get: () => State,
  set: (change: Partial<AnalysisState>) => void,
  api: Ports,
) {
  let answerRun = 0,
    briefRun = 0,
    suggestionRun = 0;
  let pendingPage: AbortController | undefined;
  const resetAnswers = () => {
    answerRun++;
    suggestionRun++;
    pendingPage?.abort();
    pendingPage = undefined;
    return {
      answer: null,
      answerCloud: null,
      answerStatus: "idle" as const,
      answerError: null,
      suggestions: [] as SuggestedSource[],
      suggestStatus: "idle" as const,
      suggestError: null,
      suggestAdding: null,
    };
  };
  const reset = () => {
    briefRun++;
    return { ...resetAnswers(), briefCloud: null, briefStatus: "idle" as const, briefError: null };
  };
  return {
    reset,
    resetAnswers,
    actions: {
      async findMissingSources() {
        const { question } = get();
        if (!question.trim()) return;
        const run = ++suggestionRun;
        pendingPage?.abort();
        pendingPage = undefined;
        set({ suggestStatus: "loading", suggestError: null, suggestions: [], suggestAdding: null });
        try {
          const result = await api.suggestSources(question);
          if (run !== suggestionRun) return;
          set({ suggestions: result.suggestions, suggestStatus: "idle" });
        } catch (error) {
          if (run !== suggestionRun) return;
          set({
            suggestStatus: "error",
            suggestError: error instanceof Error ? error.message : "没能给出建议",
          });
        }
      },
      async addSuggested(index: number) {
        const { question, suggestions, suggestAdding } = get();
        const candidate = suggestions[index];
        if (!candidate || suggestAdding !== null) return;
        if (!candidate.url) {
          set({ suggestError: "这条建议没有可读取的链接，请核实标题后手动添加。" });
          return;
        }
        const run = suggestionRun;
        const controller = new AbortController();
        pendingPage = controller;
        set({ suggestAdding: index, suggestError: null });
        try {
          const data = await api.readWebpage(candidate.url, controller.signal);
          if (run !== suggestionRun || get().suggestions[index] !== candidate) return;
          if (data.truncated) {
            set({ suggestError: "网页超过 2 万字。请在「添加素材」中核对内容后再导入。" });
            return;
          }
          const added = get().addSource({
            kind: "url",
            title: data.title || candidate.title,
            text: data.text,
            url: data.url,
            intent: candidate.reason || "为回答「" + question + "」补充的证据",
          });
          if (!added && run === suggestionRun)
            set({ suggestError: "未能保存建议的素材，请检查存储后重试。" });
          // addSource clears the answer when it commits the changed library.
          if (added && run === suggestionRun)
            set({ suggestions: suggestions.filter((_, i) => i !== index) });
        } catch {
          if (run === suggestionRun) set({ suggestError: "入库失败，检查网络后重试" });
        } finally {
          if (pendingPage === controller) {
            pendingPage = undefined;
            set({ suggestAdding: null });
          }
        }
      },
      generateBriefSummary: async () => {
        const sources = get().sources.filter((s) => !s.absorbedBy);
        if (!sources.length || get().conflicts.some((c) => c.status === "pending")) return;
        const run = ++briefRun;

        set({ briefStatus: "loading", briefError: null });
        try {
          const result = await api.generateBrief(sources);
          if (run !== briefRun) return;
          set({ briefCloud: result, briefStatus: "idle", briefError: null });
        } catch (error) {
          if (run !== briefRun) return;
          set({
            briefStatus: "error",
            briefError: error instanceof Error ? error.message : "生成失败",
          });
        }
      },

      generateCloudAnswer: async () => {
        const { answer, sources } = get();
        if (!answer) return;

        const run = ++answerRun;
        const picked = answer.citations
          .map((citation) => sources.find((source) => source.id === citation.sourceId))
          .filter((source): source is Source => Boolean(source));

        // 检索没命中（answer.empty）也允许问：内容会全部落在「库外补充」里

        set({ answerStatus: "loading", answerError: null });
        try {
          const result = await api.generateAnswer(get().question, picked);
          if (run !== answerRun) return;
          const split = checkedAnswer(result.text, picked.length);
          set({
            answerCloud: { ...result, text: split.grounded, extra: split.extra },
            answerStatus: "idle",
            answerError: null,
          });
        } catch (error) {
          if (run !== answerRun) return;
          set({
            answerStatus: "error",
            answerError: error instanceof Error ? error.message : "生成失败",
          });
        }
      },
    },
  };
}
export type AnalysisActions = ReturnType<typeof createAnalysis>["actions"];
