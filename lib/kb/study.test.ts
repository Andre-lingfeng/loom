import test from "node:test";
import assert from "node:assert/strict";
import {
  asMarkdown,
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
  const a = writeJudgment(b.studies[0], "先测一轮自己的任务", 1);
  assert.equal(writeJudgment(a, " ", 2), a);
  const c = writeJudgment(a, "先分开两类任务来测", 3);
  b.studies[0] = c;
  const saved = readBook(JSON.stringify(b));
  assert.equal(saved.studies[0].history[1].text, a.history[0].text);
  const md = asMarkdown(c, library(b));
  assert.ok(
    md.includes("[1] GitHub Copilot") && md.includes("[2] METR") && md.includes(a.history[0].text),
  );
  assert.throws(() => readBook("{}"));
});
