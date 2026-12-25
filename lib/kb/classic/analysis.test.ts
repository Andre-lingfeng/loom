import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnalysis } from "./analysis.ts";
import { automaticRelations, classicDocuments, reviewedConflicts } from "./relations.ts";
import type { Credentials } from "../model-config.ts";
import type { Source, Conflict } from "../types.ts";

type State = ReturnType<Parameters<typeof createAnalysis>[0]>;
type Ports = Parameters<typeof createAnalysis>[2];
const source = (id: string): Source => ({
  id,
  title: "样本" + id,
  text: "原文",
  kind: "text",
  summary: "不得发送",
  tags: ["私有标签"],
  intent: "不得发送",
  url: "https://example.org/notes",
  createdAt: 1,
  openedAt: 1,
});
const page = { url: "https://example.org/", title: "标题", text: "新网页的正文", truncated: false };
const suggestion = (title: string) => ({
  suggestions: [{ title, reason: "", url: page.url }],
  tokens: null,
});
const generated = { text: "示例", tokens: null };
function pending<T>() {
  let resolve!: (v: T) => void, reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function workspace(ports: Partial<Ports> = {}) {
  let state: State;
  const saved: string[] = [];
  const patch = (value: Partial<State>) => {
    state = { ...state, ...value };
  };
  const analysis = createAnalysis(() => state, patch, {
    generateBrief: async () => generated,
    generateAnswer: async () => generated,
    suggestSources: async (q) => suggestion(q),
    readWebpage: async () => page,
    ...ports,
  });
  state = {
    ...analysis.reset(),
    question: "旧问题",
    sources: [source("a"), source("b")],
    conflicts: [],
    answer: { text: "", citations: [], empty: true },
    addSource(item) {
      saved.push(item.text);
      return "c";
    },
  };
  return {
    ...analysis.actions,
    saved,
    get: () => state,
    patch,
    reset: () => patch(analysis.reset()),
    ask: (question: string) => patch({ ...analysis.resetAnswers(), question }),
  };
}

test("classic workspaces don't share request state or resurrect stale advice", async () => {
  const a = pending<ReturnType<typeof suggestion>>();
  const oldError = pending<ReturnType<typeof suggestion>>();
  const left = workspace({
    suggestSources: async (q) =>
      q === "旧问题" ? a.promise : q === "过时请求" ? oldError.promise : suggestion(q),
  });
  const right = workspace();
  const first = left.findMissingSources();
  left.ask("过时请求");
  const second = left.findMissingSources();
  left.ask("新问题");
  await Promise.all([left.findMissingSources(), right.findMissingSources()]);
  a.resolve(suggestion("旧结果"));
  oldError.reject(Error("旧错误"));
  await Promise.all([first, second]);
  assert.equal(left.get().suggestions[0].title, "新问题");
  assert.equal(right.get().suggestions[0].title, "旧问题");
  assert.equal(left.get().suggestError, null);
});

test("changing the question cancels the webpage and rejects even a late success", async () => {
  const gate = pending<typeof page>();
  const requests: AbortSignal[] = [];
  const w = workspace({
    readWebpage: async (_, signal) => {
      requests.push(signal!);
      return gate.promise;
    },
  });
  await w.findMissingSources();
  const first = w.addSuggested(0);
  await w.addSuggested(0);
  assert.equal(requests.length, 1);
  w.ask("新问题");
  assert.equal(requests[0].aborted, true);
  gate.resolve(page);
  await first;
  assert.deepEqual(w.saved, []);
  assert.equal(w.get().suggestAdding, null);
  assert.equal(w.get().suggestError, null);
});

test("truncated suggestions require confirmation and successful imports remove their suggestion", async () => {
  const w = workspace({ readWebpage: async () => ({ ...page, truncated: true }) });
  await w.findMissingSources();
  await w.addSuggested(0);
  assert.deepEqual(w.saved, []);
  assert.match(w.get().suggestError!, /核对/);
  const good = workspace();
  await good.findMissingSources();
  await good.addSuggested(0);
  assert.deepEqual(good.saved, [page.text]);
  assert.deepEqual(good.get().suggestions, []);
});

test("a changed library invalidates in-flight classic answers and briefs", async () => {
  const gate = pending<typeof generated>();
  const w = workspace({ generateAnswer: () => gate.promise, generateBrief: () => gate.promise });
  const requests = [w.generateCloudAnswer(), w.generateBriefSummary()];
  assert.equal(w.get().briefStatus, "loading");
  assert.equal(w.get().answerStatus, "loading");
  w.reset();
  gate.resolve(generated);
  await Promise.all(requests);
  assert.equal(w.get().answerCloud, null);
  assert.equal(w.get().briefCloud, null);
  assert.equal(w.get().answerStatus, "idle");
  assert.equal(w.get().briefStatus, "idle");
});

test("only active, capped, allowlisted classic relation fields may leave the browser", () => {
  const raw = Array.from({ length: 29 }, (_, i) => source(String(i)));
  raw[0].supersededBy = "4";
  raw[1].absorbedBy = "5";
  raw[2].text = "水".repeat(519) + "🌊" + "排除的尾部";
  raw[3].text = "甲 \n  乙";
  const docs = classicDocuments(raw);
  assert.equal(docs.length, 24);
  assert.deepEqual(docs[0], { id: "2", title: "样本2", text: "水".repeat(519) });
  assert.equal(docs[1].text, "甲 乙");
  assert.equal(docs.at(-1)!.id, "25");
  assert.doesNotMatch(JSON.stringify(docs), /不得发送|尾部|私有|example/);
});

test("partial recomputation keeps judgments and out-of-window pending reviews", () => {
  const pending: Conflict = { id: "a|b", aId: "a", bId: "b", status: "pending", reason: "待核对" };
  const absent = { ...pending, id: "a|c", bId: "c" };
  const resolved = { ...pending, id: "d|e", aId: "d", bId: "e", status: "resolved" as const };
  const docs = classicDocuments([source("a"), source("b")]);
  assert.deepEqual(reviewedConflicts(docs, [], [pending, absent, resolved]), [resolved, absent]);
  assert.throws(
    () =>
      reviewedConflicts(
        docs,
        [
          {
            source: "a",
            target: "c",
            kind: "contradicts",
            reason: "",
            strength: 0.7,
            level: "strong",
            shared: [],
          },
        ],
        [],
      ),
    /范围/,
  );
});

test("automatic analysis coalesces bursts and verifies opt-in and account at send time", () => {
  const credential = { model: "sample", baseUrl: "https://example.org", apiKey: "token" };
  let active: Credentials | null = credential;
  let calls = 0;
  const callbacks: (() => void)[] = [];
  const auto = automaticRelations(
    () => active,
    () => calls++,
    (job) => {
      callbacks.push(job);
      return () => {};
    },
  );
  auto.schedule();
  auto.schedule();
  callbacks[0]();
  callbacks[1]();
  assert.equal(calls, 1);
  auto.schedule();
  auto.cancel();
  callbacks[2]();
  for (const next of [
    null,
    { ...credential, apiKey: "changed" },
    { ...credential, model: "different" },
    { ...credential, baseUrl: "https://elsewhere.invalid" },
  ]) {
    active = credential;
    auto.schedule();
    active = next;
    callbacks.at(-1)!();
  }
  assert.equal(calls, 1);
});
