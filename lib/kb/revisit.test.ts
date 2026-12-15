import assert from "node:assert/strict";
import test from "node:test";
import { anchorAt, resolveAnchor } from "./anchors.ts";
import { asMarkdown, copyJudgment, readBook, writeJudgment } from "./study.ts";
import type { Study } from "./study.ts";
import type { Source } from "./types.ts";
import {
  citationsFor,
  dismiss,
  keepConclusion,
  postpone,
  revisit,
  withMaterials,
} from "./revisit.ts";

const gap = "团队维护记录";
function doc(id: string, text: string, createdAt = 50): Source {
  return {
    id,
    title: "材料 " + id,
    text,
    kind: "text",
    createdAt,
    openedAt: createdAt,
    summary: "",
    tags: [],
  };
}
const original = doc("a", "原文指出独立任务耗时下降。", 1);
const fresh = doc("b", "团队维护记录显示，返工耗时三小时。");
const other = doc("c", "独立编程任务的记录。");
const saved: Study = {
  id: "case",
  question: "效率有变化吗？",
  ids: ["a"],
  history: [
    {
      text: "两类项目分开看。",
      at: 5,
      ids: ["a"],
      question: "效率有变化吗？",
      refs: [anchorAt(original, 0, 8)],
    },
  ],
};
const open = postpone(saved, 20, gap);
const first = (s: Study, docs: Source[]) => revisit([s], [original, ...docs])[0];

test("回顾按失效、主动补入、正文线索、待补排序，每个问题最多出现一次", () => {
  const pending = { ...open, id: "pending", followUp: undefined };
  const broken = { ...open, id: "invalid", refs: [anchorAt(other, 0, 3)] };
  const added = { ...open, id: "added", ids: ["a", "b"] };
  const rows = revisit([pending, open, added, broken], [original, fresh]);
  assert.deepEqual(
    rows.map((x) => x.kind),
    ["invalid", "added", "possible", "waiting"],
  );
  assert.equal(rows[2].source?.id, "b");
  assert.equal(resolveAnchor(rows[2].anchor!, [fresh])?.quote, rows[2].snippet);
  assert.deepEqual(open.ids, ["a"]);
  assert.equal(open.history.length, 1);
  assert.equal(revisit([{ ...open, closedAt: 25 }], [original, fresh]).length, 0);
  assert.equal(first({ ...open, closedAt: undefined }, [fresh]).kind, "possible");
});
test("忽略限定于当前问题和版本，同文转载、同网址、旧资料、归档和私人字段不触发提示", () => {
  const ignored = dismiss(open, fresh);
  assert.equal(
    first(ignored, [fresh, { ...fresh, id: "copy", text: "  " + fresh.text }]).kind,
    "waiting",
  );
  assert.equal(first(ignored, [{ ...fresh, text: fresh.text + "订正" }]).kind, "possible");
  assert.equal(first(open, [fresh]).kind, "possible");
  const old = { ...fresh, id: "old", createdAt: 19, url: "https://example.org/n" };
  for (const candidate of [
    { ...other, title: gap, intent: gap, tags: [gap], summary: gap },
    { ...fresh, createdAt: 20 },
    { ...fresh, absorbedBy: "c" },
    { ...fresh, supersededBy: "c" },
  ])
    assert.equal(first(open, [candidate]).kind, "waiting");
  assert.equal(
    first(open, [old, { ...fresh, text: gap + "今日", url: old.url + "?utm_source=test" }]).kind,
    "waiting",
  );
  assert.equal(first(dismiss({ ...open, ids: ["a", "b"] }, fresh), [fresh]).kind, "waiting");
});
test("维持原判保留原文、原日期和引用，无法覆盖改动、清空的草稿或失效出处", () => {
  const done = keepConclusion(open, [original], 70);
  assert.equal(done.history[0].confirmedAt, 70);
  assert.equal(done.history[0].at, 5);
  assert.equal(done.history.length, 1);
  assert.equal(done.deferred, undefined);
  assert.match(asMarkdown(done, [original]), /维持原判/);
  assert.doesNotMatch(copyJudgment(open.history[0], [original])!, /团队维护记录/);
  for (const s of [
    { ...open, draft: "不同看法" },
    { ...open, draft: "" },
    { ...open, refs: [] },
    { ...open, question: "另一个问题" },
  ]) {
    assert.equal(keepConclusion(s, [original], 80), s);
  }
  assert.equal(keepConclusion(open, [{ ...original, text: "变更" }], 70), open);
});
test("只按正式引文反查历史判断，待补期间改判不会抹去旧版", () => {
  const revised = writeJudgment(
    { ...open, ids: ["a", "b", "c"], refs: [anchorAt(fresh, 0, 6)] },
    "返工也要计入。",
    80,
    [original, fresh, other],
  );
  assert.equal(revised.followUp, undefined);
  assert.equal(revised.history.length, 2);
  assert.equal(citationsFor(original, [revised])[0].index, 1);
  assert.equal(citationsFor(other, [revised]).length, 0);
  assert.equal(citationsFor(fresh, [revised])[0].quote, gap);
  assert.equal(citationsFor({ ...fresh, text: "已变更" }, [revised])[0].quote, undefined);
});
test("旧待补记录正常载入，新字段拒绝损坏数据且不保存正文副本", () => {
  const data = (s: Study) =>
    JSON.stringify({ studies: [s], shared: true, active: "case", added: [] });
  const old = readBook(data({ ...saved, deferred: true })).studies[0];
  assert.equal(first(old, [fresh]).kind, "waiting");
  assert.equal(first(withMaterials(old, ["a", "b"], 60), [fresh]).kind, "added");
  assert.ok(!data(open).includes(original.text));
  assert.match(asMarkdown(open, [original]), /待补证据 · 团队维护记录/);
  for (const f of [
    { since: 0 },
    { gap: "字".repeat(401) },
    { baseline: ["a", "a"] },
    { ignored: [123] },
  ]) {
    assert.throws(() =>
      readBook(
        JSON.stringify({
          ...JSON.parse(data(open)),
          studies: [{ ...open, followUp: { ...open.followUp, ...f } }],
        }),
      ),
    );
  }
});

test("待补原文直查覆盖分词遗漏和特殊符号，限制为正文并保留可定位的上下文", () => {
  for (const term of ["能耗", "C++", "证据", "AB[3]"]) {
    const study = postpone(saved, 10, term);
    const note = doc("n", "😃".repeat(110) + "此处提到" + term + "并附注。");
    const found = first(study, [note]);
    assert.equal(found.kind, "possible", term);
    assert.ok(found.snippet?.includes(term));
    assert.equal(resolveAnchor(found.anchor!, [note])?.quote, found.snippet);
    assert.equal(first(dismiss(study, note), [note]).kind, "waiting");
    assert.equal(first(study, [{ ...other, title: term, intent: term }]).kind, "waiting");
  }
  for (const term of ["AI", ".*", "a", "++"]) {
    assert.equal(first(postpone(saved, 10, term), [doc("n", "email .* ++")]).kind, "waiting");
  }
});

test("明确写出待补原话的正文优先，未找到原话时仍可用多个词项匹配", () => {
  const q = postpone(saved, 10, "团队维护任务的记录");
  const near = doc("near", "我们需要讨论维护文化的团队管理准则");
  const exact = doc("exact", "本周团队维护任务的记录列在下方。");
  assert.equal(first(q, [near, exact]).source?.id, "exact");
  const evidence = doc("data", "维护任务清单和这周的团队记录。");
  assert.equal(first(q, [evidence]).kind, "possible");
});
