import { proposalsFor, anchorAt, resolveAnchor, textParts } from "./anchors.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  asMarkdown,
  copyJudgment,
  draftRefs,
  exampleBook,
  library,
  readBook,
  suggestEvidence,
  writeJudgment,
} from "./study.ts";

test("泛问编程效率时保留两项研究，避免把通用 AI 工具说明当成实验", () => {
  const all = library(exampleBook());
  for (const q of [
    "AI 编程到底能不能提高效率？",
    "AI 编程助手能提高开发效率吗？",
    "用 AI 写代码会更快吗？",
  ]) {
    assert.deepEqual(suggestEvidence(q, all).sort(), ["s7", "s8"], q);
  }
  assert.deepEqual(suggestEvidence("火星土壤酸碱度", all), []);
  assert.deepEqual(
    suggestEvidence(
      "AI 编程",
      all.map((s) => (s.id === "s7" ? { ...s, absorbedBy: "s8" } : s)),
    ),
    ["s8"],
  );
});
test("研究记录可恢复并按所选材料顺序导出，空内容不覆盖", () => {
  const b = exampleBook();
  const all = library(b);
  const refs = proposalsFor(
    b.studies[0].question,
    all.filter((s) => b.studies[0].ids.includes(s.id)),
  );
  const a = writeJudgment({ ...b.studies[0], refs }, "先测一轮自己的任务", 1, all);
  assert.equal(writeJudgment(a, " ", 2, all), a);
  const c = writeJudgment(a, "先分开两类任务来测", 3, all);
  b.studies[0] = c;
  const saved = readBook(JSON.stringify(b));
  assert.equal(saved.studies[0].history[1].text, a.history[0].text);
  const md = asMarkdown(c, library(b));
  assert.ok(
    md.includes("[1] GitHub Copilot") && md.includes("[2] METR") && md.includes(a.history[0].text),
  );
  assert.throws(() => readBook("{}"));
});

test("对照、标记待补均不算引用，复制只含已明确选择的出处", () => {
  const b = exampleBook();
  const sources = library(b);
  const study = { ...b.studies[0], deferred: true };
  assert.equal(writeJudgment(study, "没有选出处", 1, sources), study);
  const first = sources.find((s) => s.id === "s7")!;
  const [r] = proposalsFor(study.question, [first]);
  const draft = { ...study, refs: [r] };
  assert.equal(writeJudgment(draft, "  ", 2, sources), draft);
  const saved = writeJudgment(draft, "先验证任务。", 3, sources);
  assert.equal(saved.history.length, 1);
  assert.equal(saved.deferred, undefined);
  assert.equal(draftRefs({ ...saved, question: "另外一个问题" }).length, 0);
  const output = copyJudgment(saved.history[0], sources)!;
  assert.match(output, /71\.17 minutes/);
  assert.match(output, /#page=5/);
  assert.doesNotMatch(output, /METR|19%|先前草稿/);
  const wrong = { ...draft, ids: ["s8"] };
  assert.equal(writeJudgment(wrong, "错误归属", 4, sources), wrong);
  const old = { ...saved.history[0], refs: undefined };
  assert.equal(copyJudgment(old, sources), null);
  assert.equal(
    copyJudgment(
      saved.history[0],
      sources.filter((s) => s !== first),
    ),
    null,
  );
  assert.equal(
    copyJudgment(
      saved.history[0],
      sources.map((s) => (s === first ? { ...s, url: "https://example.org" } : s)),
    ),
    null,
  );
});

test("重复段落用原文位置区分，变更与失效材料禁止保存和复制", () => {
  const item = {
    ...library(exampleBook())[0],
    id: "mine",
    title: "笔记",
    text: "相同的内容。\n\n别的文字。\n\n相同的内容。",
  };
  const parts = textParts(item.text);
  assert.equal(parts.length, 3);
  const r = anchorAt(item, parts[2].start, parts[2].end);
  const hit = resolveAnchor(r, [item]);
  assert.match(hit!.label, /第 3 段/);
  assert.equal(hit!.quote, "相同的内容。");
  const study = { ...exampleBook().studies[1], ids: [item.id], refs: [r] };
  const first = writeJudgment(study, "我的记录", 4, [item]);
  assert.equal(first.history.length, 1);
  const next = writeJudgment(
    { ...first, refs: [anchorAt(item, parts[0].start, parts[0].end)] },
    "我的记录",
    5,
    [item],
  );
  assert.equal(next.history.length, 2);
  assert.equal(next.history[1].refs![0].start, parts[2].start);
  for (const s of [
    { ...item, text: item.text + "又一段" },
    { ...item, supersededBy: "another" },
    { ...item, title: "改名" },
  ]) {
    assert.equal(writeJudgment(study, "我的记录", 4, [s]), study);
    assert.equal(copyJudgment(first.history[0], [s]), null);
    assert.match(asMarkdown(first, [s]), /无法核对/);
  }
  assert.equal(resolveAnchor({ ...r, end: item.text.length + 1 }, [item]), null);
  assert.throws(() =>
    readBook(
      JSON.stringify({
        ...exampleBook(),
        studies: [{ ...exampleBook().studies[0], refs: [{ start: "0" }] }],
      }),
    ),
  );
});

test("标签与收藏理由不能独立充当研究依据", () => {
  const all = library(exampleBook()).map((s) => ({ ...s, tags: ["泥炭沼泽"], intent: "泥炭沼泽" }));
  assert.deepEqual(suggestEvidence("泥炭沼泽", all), []);
});

test("没有匹配或同一句在原文中出现多次时，交给读者选段", () => {
  const item = {
    ...library(exampleBook())[0],
    id: "unique",
    title: "温室记录",
    text: "温室记录了降雨量。\n\n温室记录了降雨量。",
  };
  assert.deepEqual(proposalsFor("温室降雨量", [item]), []);
  assert.deepEqual(proposalsFor("铝粉密度", [item]), []);
});
