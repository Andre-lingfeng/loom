import assert from "node:assert/strict";
import test from "node:test";
import { legacyPapers } from "./legacy-papers.ts";
import { isExample, studies, studyOf } from "./papers.ts";
import { seedSources } from "./seed.ts";

test("public paper cards distinguish elapsed time, participant selection and self-reports", () => {
  const docs = seedSources();
  const a = docs.find((s) => s.id === "s7")!;
  const b = docs.find((s) => s.id === "s8")!;
  assert.match(a.text, /完成任务的开发者中.*71\.17.*160\.89.*耗时缩短约 55\.8%/);
  assert.equal(Number(((100 * 71.17) / 160.89).toFixed(1)), studies.s7.index);
  assert.match(b.text, /预测.*24%.*自评.*20%.*实测.*增加.*19%/);
  assert.equal(studies.s8.index, 100 + studies.s8.change);
  assert.doesNotMatch(a.text + a.summary + a.intent, /速度.*55\.8|一对反证/);
});

test("previous examples keep paper anchors without overwriting saved text or mislabelling edits", () => {
  for (const key of ["s7", "s8"] as const) {
    const item = seedSources().find((s) => s.id === key)!;
    const old = Object.freeze({ ...item, ...legacyPapers[key] });
    assert.equal(studyOf(old), studies[key]);
    assert.ok(isExample(item));
    for (const edit of [
      { text: old.text + " 我的观察" },
      { title: "个人记录" },
      { url: "https://example.org/" },
    ]) {
      assert.equal(studyOf({ ...old, ...edit }), null);
      assert.equal(studyOf({ ...item, ...edit }), null);
    }
  }
});
