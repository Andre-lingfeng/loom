import assert from "node:assert/strict";
import test from "node:test";
import { anchorAt, resolveAnchor } from "./anchors.ts";
import {
  addToStudy,
  bodyMatches,
  citationCounts,
  citeFromLibrary,
  searchCatalog,
} from "./catalog.ts";
import { postpone, revisit } from "./revisit.ts";
import { copyJudgment, writeJudgment } from "./study.ts";
import type { Study } from "./study.ts";
import type { Source } from "./types.ts";
import { cloudInput } from "./study-cloud.ts";

const source = (id: string, changes: Partial<Source> = {}): Source => ({
  id,
  kind: "text",
  title: "台账 " + id,
  text: "工作记录。",
  summary: "",
  tags: [],
  createdAt: 1,
  openedAt: 1,
  ...changes,
});
const one = source("one", { text: "İ😃第1段费用。\n\n下一段费用。" });
const two = source("two", { title: "费用考察" });
const three = source("three", { tags: ["日常费用"] });
const four = source("four", { intent: "标记费用变化" });
const old = source("archived", { title: "费用", supersededBy: "two" });
const docs = [three, old, four, source("summary", { summary: "费用" }), one, two];
const ref = anchorAt(one, 0, 9);
const study: Study = {
  id: "a",
  ids: ["one", "two"],
  question: "预算",
  history: [{ text: "对比项目", ids: ["one", "two"], refs: [ref], at: 2, question: "预算" }],
};

test("标题和正文优先，私人线索单列，跨字段、摘要和旧归档不混入", () => {
  const data = searchCatalog(docs, " 费用 ", "active", citationCounts([study], docs), ["two"]);
  assert.deepEqual(
    data.direct.map((r) => r.source.id),
    ["one", "two"],
  );
  assert.deepEqual(
    data.clues.map((r) => r.clue?.label),
    ["标签", "收藏理由"],
  );
  assert.deepEqual(data.counts, { active: 4, missing: 3, cited: 1, archived: 1, picked: 1 });
  assert.deepEqual(
    searchCatalog(docs, "费用", "archived", new Map(), []).direct.map((r) => r.source.id),
    ["archived"],
  );
  assert.equal(searchCatalog(docs, "考察 工作记录", "active", new Map(), []).direct.length, 0);
  assert.equal(
    searchCatalog(docs, "费用", "picked", new Map(), ["two"]).direct[0].source.id,
    "two",
  );
});
test("原文搜索能定位重复项和特殊字符，偏移不受大小写折叠影响", () => {
  const text = "İ😃 C++[x]。\n\n重复 C++[x]。";
  const found = bodyMatches(text, "c++[X]");
  assert.equal(found.length, 2);
  assert.equal(found[1].start, text.lastIndexOf("C++"));
  for (const { start, end } of found) assert.equal(text.slice(start, end), "C++[x]");
  assert.deepEqual(bodyMatches(text, " "), []);
  assert.equal(bodyMatches(text, ".*").length, 0);
});
test("反向统计只计有效正式判断，失效、草稿和仅在对照中的材料不计", () => {
  const counts = citationCounts(
    [{ ...study, refs: [anchorAt(two, 0, 3)], history: [...study.history, ...study.history] }],
    docs,
  );
  assert.deepEqual([...counts], [["one", 2]]);
  assert.equal(citationCounts([study], [{ ...one, text: "变更" }]).size, 0);
});
test("选段加入与引用一次完成，原草稿和旧判断都在，待补能看到新对照", () => {
  const s = postpone({ ...study, draft: "需要核对" }, 10, "不同项目");
  const next = citeFromLibrary(s, four, anchorAt(four, 0, 4), 15);
  assert.equal(next.draft, s.draft);
  assert.deepEqual(next.ids, ["one", "two", "four"]);
  assert.deepEqual(
    next.refs?.map((r) => r.sourceId),
    ["one", "four"],
  );
  assert.equal(revisit([next], docs)[0].kind, "added");
  assert.equal(next.history, s.history);
  assert.equal(addToStudy(next, four, 16), next);
  const modified = writeJudgment(next, "检视费用。", 20, docs);
  assert.equal(modified.history.length, 2);
  assert.equal(resolveAnchor(modified.history[0].refs![1], docs)?.quote, "工作记录");
  assert.doesNotMatch(copyJudgment(modified.history[0], docs)!, /标记费用变化|不同项目/);
  for (const task of ["answer", "studyBrief", "relations"] as const) {
    assert.doesNotMatch(
      JSON.stringify(cloudInput(task, [one, four], "预算")),
      /标记费用变化|需要核对/,
    );
  }
});
test("禁止归档、越界、异源或版本过期的引用，修改收藏理由不改变原文位置", () => {
  assert.equal(addToStudy(study, old, 10), study);
  for (const s of [old, two, { ...one, text: "全新文本" }])
    assert.throws(() => citeFromLibrary(study, s, ref, 10));
  assert.throws(() => citeFromLibrary(study, one, { ...ref, end: 999 }, 10));
  assert.ok(resolveAnchor(ref, [{ ...one, intent: "补写理由" }]));
});
