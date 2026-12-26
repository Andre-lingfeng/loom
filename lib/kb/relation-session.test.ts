import { test } from "node:test";
import assert from "node:assert/strict";
import { seedSources } from "./seed.ts";
import { rememberRelations, reorderRelations } from "./relation-session.ts";
import { bindWindows, prepareCloud, type CloudResult } from "./cloud-analysis.ts";

const docs = seedSources().slice(-3);
const question = "如何核对？";
const before = prepareCloud("relations", docs, question);
const result = bindWindows(
  {
    task: "relations",
    at: 8,
    via: "模型",
    tokens: 125,
    pairs: [
      {
        left: 1,
        right: 2,
        kind: "supports",
        reason: "方法可比较",
        evidence: ["尽快用 JavaScript 实现一个 HTTP 服务器", "完成任务时间增加了 19%"],
      },
    ],
  },
  docs,
  before.windows,
) as Extract<CloudResult, { task: "relations" }>;
const saved = rememberRelations(question, docs, [undefined, 0, undefined], result);

test("仅调整顺序时按原始材料映射两端、手选窗口和完整引文，保留时间和消耗", () => {
  const reordered = [docs[2], docs[0], docs[1]];
  const restored = reorderRelations(saved, question, reordered)!;
  const pair = restored.result.pairs[0];
  assert.deepEqual([pair.left, pair.right], [2, 0]);
  assert.equal(restored.result.at, result.at);
  assert.equal(restored.result.tokens, result.tokens);
  assert.equal(restored.choices[2], 0);
  const snapshot = prepareCloud("relations", reordered, question, restored.choices);
  assert.deepEqual(bindWindows(restored.result, reordered, snapshot.windows), restored.result);
  assert.deepEqual(
    result.pairs.map((p) => [p.left, p.right]),
    [[1, 2]],
  );
  assert.ok(reordered[pair.left].text.includes(pair.evidence![0]));
  assert.ok(reordered[pair.right].text.includes(pair.evidence![1]));
});
test("改问题或换材料时不沿用结果，同 id 的更名、正文变化或归档也不沿用", () => {
  assert.equal(reorderRelations(saved, "新问题", docs), undefined);
  for (const list of [
    docs.slice(1),
    [docs[0], docs[1], docs[1]],
    ...[{ id: "替换" }, { title: "更名" }, { text: "修改正文" }, { absorbedBy: "s9" }].map(
      (patch) => [{ ...docs[0], ...patch }, ...docs.slice(1)],
    ),
  ]) {
    assert.equal(reorderRelations(saved, question, list), undefined);
  }
  assert.equal(reorderRelations(undefined, question, docs), undefined);
});
