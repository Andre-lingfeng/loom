import { test } from "node:test";
import assert from "node:assert/strict";
import { checkedAnswer, checkedAnswerText, gapCodes } from "./answer-policy.ts";
import { parseCloud } from "./cloud-analysis.ts";

const answer = (extra: string, grounded = "六月仅调查工作日 [1]。") =>
  "【库中依据】" + grounded + "【库外补充】" + extra;
const advice = "以下内容库中没有出处。可在两站各取连续的 4 个周末日，计算 95% 置信区间。";

test("有材料时保留已引用的回答，不把模型指定的无来源方案发给用户", () => {
  for (const extra of [
    advice,
    "缺实测。建议另外采集四天",
    "缺来源\n附加内容",
    "constructor",
    "__proto__",
  ]) {
    const raw = answer(extra);
    const safe = checkedAnswerText(raw, 1);
    assert.doesNotMatch(safe, /周末日|95%|四天|附加内容|constructor|__proto__/);
    assert.deepEqual(checkedAnswer(safe, 1), { grounded: "六月仅调查工作日 [1]。", extra: "" });
    const input = { sources: [{ id: "doc-1", title: "六月调查", text: "六月仅调查工作日。" }] };
    assert.deepEqual(parseCloud("answer", input, { text: raw }), {
      task: "answer",
      grounded: "六月仅调查工作日 [1]。",
      extra: "",
    });
  }
});
test("五类证据提示由应用生成，多次解析不变，保留缺证据时的正常拒答", () => {
  for (const code of gapCodes) {
    const raw = answer(code, "无");
    const safe = checkedAnswerText(raw, 1);
    assert.equal(checkedAnswerText(safe, 1), safe);
    const parts = checkedAnswer(safe, 1);
    assert.equal(parts.grounded, "");
    assert.match(parts.extra, /请补充|请核对/);
  }
  assert.match(checkedAnswer(answer("无", "无。"), 1).extra, /原始记录/);
  assert.doesNotMatch(checkedAnswer(answer(advice, "无"), 1).extra, /周末日|95%/);
});
test("不合规分段和错引用明确拒绝，不能用缺口提示掩盖解析失败", () => {
  for (const wrong of [
    answer("缺口径", "没有依据"),
    answer("缺时段", "错误 [2]"),
    answer("缺实测 [1]"),
    answer("", ""),
    "无",
    answer("【库外补充】无"),
  ])
    assert.throws(() => checkedAnswerText(wrong, 1));
});
test("经典工作台明确请求无素材背景时，保留概念说明并拦截带数字的建议", () => {
  const raw = answer("以下内容库中没有出处。抽样是从总体中选取部分对象。", "无");
  assert.equal(checkedAnswer(raw, 0).extra, "以下内容库中没有出处。抽样是从总体中选取部分对象。");
  const concept = answer("注意力机制根据上下文分配权重。", "无");
  assert.equal(
    checkedAnswer(concept, 0).extra,
    "以下内容库中没有出处。注意力机制根据上下文分配权重。",
  );
  assert.doesNotMatch(checkedAnswer(answer(advice, "无"), 0).extra, /周末日|95%/);
  assert.throws(() => checkedAnswer(answer("缺实测"), 0));
});
