"use client";

import { create } from "zustand";

import { answerQuery } from "./answer";
import { createAnalysis, type AnalysisState, type AnalysisActions } from "./classic/analysis";
import { automaticRelations, classicDocuments, reviewedConflicts } from "./classic/relations";
import { generateAnswer, generateBrief } from "./generate";
import { buildGraph, type GraphEdge } from "./graph";
import { isConfigured, loadConfig } from "./llm";
import { suggestSources } from "./suggest";
import { requestRelations } from "./relations";
import { seedSources } from "./seed";
import { readWebpage } from "./importing/webpage";
import { material } from "./importing/plan";
import type { Conflict, ConflictResolution, Source, SourceKind, View } from "./types";

import { openWorkspace } from "./workspace";
import { protectResearch } from "./storage/protect";
import { capture, ensureCurrent } from "./persistence";
import type { RawState } from "./persistence";
import { assertAcyclic, projectJudgments, revise } from "./judgments";
import { idsKey, keys, persist, readEdges, seedVersion } from "./persistence";
import type { Changes } from "./persistence";

const AUTO_KEY = "loom.autoRecompute";
const SHOW_RESET_KEY = "loom.showReset";

interface AddInput {
  format?: Source["format"];
  pageStarts?: Source["pageStarts"];
  title: string;
  text: string;
  kind: SourceKind;
  url?: string;
  intent?: string;
  thumbnail?: string;
}

interface KbStore extends AnalysisState, AnalysisActions {
  hydrated: boolean;
  storageError: string | null;
  storageBlocked: boolean;
  sources: Source[];
  view: View;
  selectedId: string | null;
  query: string;
  goal: string;
  question: string;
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
  setAutoRecompute: (value: boolean) => void;
  setShowReset: (value: boolean) => void;
  loadServerCloud: () => Promise<void>;
}

export const useKb = create<KbStore>()((set, get) => {
  const analysis = createAnalysis(get, set, {
    generateAnswer,
    generateBrief,
    suggestSources,
    readWebpage,
  });
  const clearOutputs = analysis.reset;
  let relationRun = 0;
  let baseline: RawState | undefined;
  function current() {
    if (get().storageBlocked) throw new Error("本地数据已变更或无法读取，请刷新后再试");
    if (!baseline) throw new Error("正在载入素材，请稍后再试");
    const expected = { ...baseline, book: localStorage.getItem(keys.book) };
    ensureCurrent(expected);
    return expected;
  }
  function commit(changes: Changes): boolean {
    try {
      const expected = current();
      const plan = protectResearch(changes, get().sources, expected.book);
      ensureCurrent(expected);
      persist(plan);
      baseline = capture();
      set({ storageError: null });
      return true;
    } catch (error) {
      set({ storageError: error instanceof Error ? error.message : "写入失败，请检查浏览器权限" });
      return false;
    }
  }

  const automatic = automaticRelations(
    () => {
      try {
        if (!get().autoRecompute || localStorage.getItem(AUTO_KEY) !== "1") return null;
        const config = loadConfig();
        return isConfigured(config) ? config : null;
      } catch {
        return null;
      }
    },
    () => void get().refreshEdges(),
    (job) => {
      const timer = setTimeout(job, 1500);
      return () => clearTimeout(timer);
    },
  );

  return {
    ...analysis.actions,
    ...clearOutputs(),
    hydrated: false,
    storageError: null,
    storageBlocked: false,
    sources: [],
    view: "library",
    selectedId: null,
    query: "",
    goal: "",
    question: "",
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
      set({ ...analysis.resetAnswers(), question });
    },

    submitQuestion: () => {
      const { question, sources } = get();
      if (!question.trim()) return;
      set({ ...analysis.resetAnswers(), answer: answerQuery(question, sources) });
    },

    addSource: (input) => {
      if (!input.text.trim()) return "";
      const now = Date.now();
      const source: Source = {
        id: `s${now.toString(36)}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`,
        ...material({
          ...input,
          title: input.title.trim() || "未命名素材",
          intent: input.intent?.trim() || undefined,
        }),
        createdAt: now,
        openedAt: now,
      };
      const sources = [source, ...get().sources];
      if (!commit({ sources, edges: null })) return "";
      relationRun++;
      automatic.cancel();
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

      automatic.schedule();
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
      automatic.cancel();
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
      automatic.cancel();
      const { sources } = get();
      const docs = classicDocuments(sources);
      if (docs.length < 2) return;
      const run = ++relationRun;
      set({ edgeStatus: "loading", edgeError: null });
      try {
        current();
        const { edges, tokens } = await requestRelations(docs);
        if (run !== relationRun) return;
        const conflicts = reviewedConflicts(docs, edges, get().conflicts);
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
      if (!value) automatic.cancel();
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
        automatic.cancel();
        relationRun++;
        set({ sources, conflicts, ...clearOutputs(), edgeStatus: "idle", edgeError: null });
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
      automatic.cancel();
      set({
        ...clearOutputs(),
        sources,
        conflicts: [],
        selectedId: null,
        edgeSavedAt: null,
        query: "",
        goal: "",
        question: "",
        edges: buildGraph(sources).edges,
        edgeSource: "local",
        edgeStatus: "idle",
        edgeError: null,
        edgeTokens: null,
      });
    },
  };
});
