"use client";

import { create } from "zustand";

import { answerQuery } from "./answer";
import { splitAnswer } from "./evidence";
import { generateAnswer, generateBrief } from "./generate";
import { buildGraph, type GraphEdge } from "./graph";
import { isConfigured, loadConfig } from "./llm";
import { suggestSources, type SuggestedSource } from "./suggest";
import { requestRelations } from "./relations";
import { seedSources } from "./seed";
import { estimateTags, summarize } from "./text";
import type { Answer, Conflict, ConflictResolution, Source, SourceKind, View } from "./types";

import { openWorkspace } from "./workspace";
import { readBook } from "./study";
import { capture, ensureCurrent } from "./persistence";
import type { RawState } from "./persistence";
import { assertAcyclic, deriveConflicts, projectJudgments, revise } from "./judgments";
import { idsKey, keys, persist, readEdges, seedVersion } from "./persistence";
import type { Changes } from "./persistence";

const AUTO_KEY = "loom.autoRecompute";
const SHOW_RESET_KEY = "loom.showReset";

// 连续添加多条时合并成一次分析
let autoTimer: ReturnType<typeof setTimeout> | null = null;
let relationRun = 0;
let briefRun = 0;
let answerRun = 0;

function clearOutputs() {
  briefRun++;
  answerRun++;
  return {
    answer: null,
    answerCloud: null,
    answerStatus: "idle" as const,
    answerError: null,
    briefCloud: null,
    briefStatus: "idle" as const,
    briefError: null,
  };
}

let baseline: RawState | undefined;
function commit(changes: Changes): boolean {
  const state = useKb.getState();
  try {
    if (state.storageBlocked) throw new Error("本地数据已变更或无法读取，请刷新后再试");
    if (!baseline) throw new Error("正在载入素材，请稍后再试");
    ensureCurrent({ ...baseline, book: localStorage.getItem(keys.book) });
    if (changes.sources) {
      const raw = localStorage.getItem(keys.book);
      const keep = new Map(changes.sources.map((s) => [s.id, s]));
      const removed = state.sources.filter((s) => {
        const same = keep.get(s.id);
        return !same || same.title !== s.title || same.text !== s.text || same.url !== s.url;
      });
      if (raw && removed.length) {
        const book = readBook(raw);
        const lost = new Set(removed.map((s) => s.id));
        for (const item of book.studies) {
          if (
            (item.draft?.trim() && item.ids.some((id) => lost.has(id))) ||
            item.refs?.some((r) => lost.has(r.sourceId)) ||
            item.reviews?.some((r) => r.ids.some((id) => lost.has(id))) ||
            item.history.some((h) => (h.ids ?? item.ids).some((id) => lost.has(id)))
          )
            throw new Error("这份材料仍被研究草稿、核对记录或历史判断引用，已保留原材料。");
          item.ids = item.ids.filter((id) => !lost.has(id));
        }
        changes.book = book;
      }
    }
    persist(changes);
    baseline = capture();
    useKb.setState({ storageError: null });
    return true;
  } catch (error) {
    useKb.setState({
      storageError: error instanceof Error ? error.message : "写入失败，请检查浏览器权限",
    });
    return false;
  }
}

interface AddInput {
  title: string;
  text: string;
  kind: SourceKind;
  url?: string;
  intent?: string;
  thumbnail?: string;
}

interface KbStore {
  hydrated: boolean;
  storageError: string | null;
  storageBlocked: boolean;
  sources: Source[];
  view: View;
  selectedId: string | null;
  query: string;
  goal: string;
  question: string;
  answer: Answer | null;
  /** 当前关系边：本地算法或云端模型产出 */
  edges: GraphEdge[];
  edgeSource: "local" | "cloud";
  edgeStatus: "idle" | "loading" | "error";
  edgeError: string | null;
  edgeTokens: number | null;
  /** 云端结果生成时间；null 表示当前是本地算法 */
  edgeSavedAt: number | null;
  /** 添加素材后是否自动跑一次云端重算 */
  autoRecompute: boolean;
  /** 是否显示「恢复演示数据」入口（默认隐藏，避免误触清空） */
  showReset: boolean;
  /** 服务端能力（来自 /api/health）：没有自带 Key 时也能云端分析 */
  serverCloud: { relations: boolean; generate: boolean; vision: boolean } | null;
  /** 内容冲突：由云端「矛盾」关系派生 */
  conflicts: Conflict[];

  /** 云端生成的日报总结 */
  briefCloud: { text: string; tokens: number | null } | null;
  briefStatus: "idle" | "loading" | "error";
  briefError: string | null;

  /** 云端生成的问答回答 */
  answerCloud: { text: string; extra: string; tokens: number | null } | null;
  /** 模型推荐的可补充材料（用户决定是否入库） */
  suggestions: SuggestedSource[];
  suggestStatus: "idle" | "loading" | "error";
  suggestError: string | null;
  /** 正在抓取入库的建议下标 */
  suggestAdding: number | null;
  answerStatus: "idle" | "loading" | "error";
  answerError: string | null;

  hydrate: () => void;
  setView: (view: View) => void;
  select: (id: string | null) => void;
  setQuery: (query: string) => void;
  setGoal: (goal: string) => void;
  setQuestion: (question: string) => void;
  submitQuestion: () => void;
  addSource: (input: AddInput) => string;
  setIntent: (id: string, intent: string) => boolean;
  removeSource: (id: string) => void;
  reset: () => void;
  refreshEdges: () => Promise<void>;
  /** 处理冲突：必须给出判断，否则不关闭 */
  resolveConflict: (id: string, resolution: ConflictResolution, note: string) => boolean;
  generateBriefSummary: () => Promise<void>;
  generateCloudAnswer: () => Promise<void>;
  findMissingSources: () => Promise<void>;
  addSuggested: (index: number) => Promise<void>;
  setAutoRecompute: (value: boolean) => void;
  setShowReset: (value: boolean) => void;
  loadServerCloud: () => Promise<void>;
}

export const useKb = create<KbStore>()((set, get) => ({
  hydrated: false,
  storageError: null,
  storageBlocked: false,
  sources: [],
  view: "library",
  selectedId: null,
  query: "",
  goal: "",
  question: "",
  answer: null,
  edges: [],
  edgeSource: "local",
  edgeStatus: "idle",
  edgeError: null,
  edgeTokens: null,
  edgeSavedAt: null,
  autoRecompute: false,
  showReset: false,
  serverCloud: null,
  conflicts: [],
  briefCloud: null,
  briefStatus: "idle",
  briefError: null,
  answerCloud: null,
  suggestions: [],
  suggestStatus: "idle",
  suggestError: null,
  suggestAdding: null,
  answerStatus: "idle",
  answerError: null,

  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const { sources, conflicts, raw } = await openWorkspace();
      baseline = raw;
      const restored = readEdges(sources);
      const autoRecompute = localStorage.getItem(AUTO_KEY) === "1";
      const showReset = localStorage.getItem(SHOW_RESET_KEY) === "1";
      set({
        sources,
        conflicts,
        autoRecompute,
        showReset,
        hydrated: true,
        edges: restored?.edges ?? buildGraph(sources).edges,
        edgeSource: restored ? "cloud" : "local",
        edgeSavedAt: restored?.at ?? null,
        edgeTokens: restored?.tokens ?? null,
      });
    } catch (error) {
      set({
        hydrated: true,
        storageBlocked: true,
        storageError:
          error instanceof Error
            ? error.message
            : "本地数据无法读取，已停止写入。请保留本页数据并检查浏览器存储",
      });
    }
  },

  setView: (view) => set({ view, selectedId: view === "library" ? get().selectedId : null }),
  select: (id) => {
    if (!id) {
      set({ selectedId: null });
      return;
    }
    const sources = get().sources.map((source) =>
      source.id === id ? { ...source, openedAt: Date.now() } : source,
    );
    set(commit({ sources }) ? { selectedId: id, sources } : { selectedId: id });
  },
  setQuery: (query) => set({ query }),
  setGoal: (goal) => set({ goal }),
  setQuestion: (question) => {
    answerRun++;
    set({
      question,
      answer: null,
      answerCloud: null,
      answerStatus: "idle",
      answerError: null,
      suggestions: [],
    });
  },

  submitQuestion: () => {
    const { question, sources } = get();
    if (!question.trim()) return;
    answerRun++;
    set({
      answer: answerQuery(question, sources),
      answerCloud: null,
      answerStatus: "idle",
      answerError: null,
    });
  },

  addSource: (input) => {
    const now = Date.now();
    const source: Source = {
      id: `s${now.toString(36)}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`,
      kind: input.kind,
      title: input.title.trim() || "未命名素材",
      url: input.url,
      thumbnail: input.thumbnail,
      text: input.text,
      createdAt: now,
      openedAt: now,
      intent: input.intent?.trim() || undefined,
      tags: estimateTags(input.title, input.text),
      summary: summarize(input.text) || input.text.slice(0, 80),
    };
    const sources = [source, ...get().sources];
    if (!commit({ sources, edges: null })) return "";
    relationRun++;
    set({
      ...clearOutputs(),
      sources,
      selectedId: source.id,
      edgeSavedAt: null,
      edges: buildGraph(sources).edges,
      edgeSource: "local",
      edgeStatus: "idle",
      edgeError: null,
      edgeTokens: null,
    });

    // 自动重算：只在开关打开且配置了模型时触发；1.5s 内的连续添加会合并成一次
    if (get().autoRecompute && isConfigured(loadConfig())) {
      if (autoTimer) clearTimeout(autoTimer);
      autoTimer = setTimeout(() => {
        autoTimer = null;
        void get().refreshEdges();
      }, 1500);
    }

    return source.id;
  },

  setIntent: (id, intent) => {
    const sources = get().sources.map((source) =>
      source.id === id ? { ...source, intent: intent.trim() || undefined } : source,
    );
    if (!commit({ sources })) return false;
    set({ sources, ...clearOutputs() });
    return true;
  },

  removeSource: (id) => {
    const conflicts = get().conflicts.filter((c) => c.aId !== id && c.bId !== id);
    const sources = projectJudgments(
      get().sources.filter((s) => s.id !== id),
      conflicts,
    );
    if (!commit({ sources, conflicts, edges: null })) return;
    relationRun++;
    set({
      ...clearOutputs(),
      sources,
      conflicts,
      edgeSavedAt: null,
      selectedId: get().selectedId === id ? null : get().selectedId,
      edges: buildGraph(sources).edges,
      edgeSource: "local",
      edgeStatus: "idle",
      edgeError: null,
      edgeTokens: null,
    });
  },

  refreshEdges: async () => {
    const { sources } = get();
    if (sources.length < 2) return;

    const run = ++relationRun;
    set({ edgeStatus: "loading", edgeError: null });
    try {
      const { edges, tokens } = await requestRelations(sources);
      if (run !== relationRun) return;
      const conflicts = deriveConflicts(edges, get().conflicts);
      const at = Date.now();
      if (!commit({ conflicts, edges: { edges, tokens, at, ids: idsKey(sources) } })) {
        set({ edgeStatus: "error", edgeError: get().storageError });
        return;
      }
      set({
        ...clearOutputs(),
        edges,
        conflicts,
        edgeSource: "cloud",
        edgeSavedAt: at,
        edgeStatus: "idle",
        edgeError: null,
        edgeTokens: tokens,
      });
    } catch (error) {
      if (run !== relationRun) return;
      // 网络失败不覆盖上一次成功分析或用户判断。
      set({
        edgeStatus: "error",
        edgeError: error instanceof Error ? error.message : "云端分析失败",
      });
    }
  },

  findMissingSources: async () => {
    const { question } = get();
    if (!question.trim()) return;

    set({ suggestStatus: "loading", suggestError: null, suggestions: [] });
    try {
      const result = await suggestSources(question);
      set({
        suggestions: result.suggestions,
        suggestStatus: "idle",
        suggestError: null,
      });
    } catch (error) {
      set({
        suggestStatus: "error",
        suggestError: error instanceof Error ? error.message : "没能给出建议",
      });
    }
  },

  addSuggested: async (index) => {
    const candidate = get().suggestions[index];
    if (!candidate) return;

    set({ suggestAdding: index, suggestError: null });
    try {
      let text = "";
      let finalTitle = candidate.title;

      // 有链接就抓正文；抓不到就让用户自己粘贴，不假装成功
      if (candidate.url) {
        const res = await fetch("/api/ingest", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url: candidate.url }),
        });
        const data = (await res.json()) as { title?: string; text?: string; error?: string };

        if (!res.ok || !data.text) {
          set({
            suggestAdding: null,
            suggestError: data.error ?? "这个链接抓不到正文，可以换成搜索后粘贴",
          });
          return;
        }
        text = data.text;
        finalTitle = data.title || candidate.title;
      } else {
        set({
          suggestAdding: null,
          suggestError: "这条建议没有可抓取的链接，搜索标题后手动粘贴更可靠",
        });
        return;
      }

      const added = get().addSource({
        kind: "url",
        title: finalTitle,
        text,
        url: candidate.url,
        intent: candidate.reason || `为回答「${get().question}」补充的证据`,
      });

      if (!added) {
        set({ suggestAdding: null });
        return;
      }
      // 已入库的从列表移除，避免重复添加
      set((state) => ({
        suggestions: state.suggestions.filter((_, i) => i !== index),
        suggestAdding: null,
      }));
    } catch {
      set({ suggestAdding: null, suggestError: "入库失败，检查网络后重试" });
    }
  },

  generateBriefSummary: async () => {
    const sources = get().sources.filter((s) => !s.absorbedBy);
    if (!sources.length || get().conflicts.some((c) => c.status === "pending")) return;
    const run = ++briefRun;

    set({ briefStatus: "loading", briefError: null });
    try {
      const result = await generateBrief(sources);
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
      const result = await generateAnswer(get().question, picked);
      if (run !== answerRun) return;
      const split = splitAnswer(result.text, picked.length);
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

  loadServerCloud: async () => {
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        features?: { cloud?: { relations?: boolean; generate?: boolean; vision?: boolean } };
      };
      const cloud = data.features?.cloud;
      if (!cloud) return;

      set({
        serverCloud: {
          relations: Boolean(cloud.relations),
          generate: Boolean(cloud.generate),
          vision: Boolean(cloud.vision),
        },
      });
    } catch {
      /* 离线时保持 null，退回纯本地模式 */
    }
  },

  setShowReset: (value) => {
    set({ showReset: value });
    try {
      localStorage.setItem(SHOW_RESET_KEY, value ? "1" : "0");
    } catch {
      /* ignore */
    }
  },

  setAutoRecompute: (value) => {
    set({ autoRecompute: value });
    try {
      localStorage.setItem(AUTO_KEY, value ? "1" : "0");
    } catch {
      /* ignore */
    }
  },

  resolveConflict: (id, resolution, note) => {
    try {
      if (!get().conflicts.some((c) => c.id === id)) return false;
      const conflicts = get().conflicts.map((c) =>
        c.id === id ? revise(c, resolution, note, Date.now()) : c,
      );
      const sources = projectJudgments(get().sources, conflicts);
      assertAcyclic(sources);
      if (!commit({ sources, conflicts })) return false;
      set({ sources, conflicts, ...clearOutputs() });
      return true;
    } catch (error) {
      set({ storageError: error instanceof Error ? error.message : "判断未保存" });
      return false;
    }
  },

  reset: () => {
    const sources = seedSources();
    if (!commit({ sources, conflicts: [], seed: seedVersion, edges: null })) return;
    relationRun++;
    if (autoTimer) clearTimeout(autoTimer);
    set({
      ...clearOutputs(),
      sources,
      conflicts: [],
      selectedId: null,
      edgeSavedAt: null,
      query: "",
      goal: "",
      edges: buildGraph(sources).edges,
      edgeSource: "local",
      edgeStatus: "idle",
      edgeError: null,
      edgeTokens: null,
    });
  },
}));
