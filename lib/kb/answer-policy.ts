import { splitAnswer } from "./evidence.ts";

// With selected sources, the model can identify a missing type of evidence.
// It cannot author unreferenced facts, procedures or thresholds in this box.
// The same policy applies before the API response and on both clients.
const hints = {
  缺实测: "请补充相同条件下的实测记录，区分目标、预测、自评和实际结果。",
  缺时段: "请核对记录的起止日期，并补充问题所涉时段的原始数据。",
  缺范围: "请核对材料涉及的对象和场景，补充与问题范围相符的记录。",
  缺口径: "请补充指标定义、计量单位和比较基准，再对照各项结果。",
  缺来源: "请补充能直接回答问题的原文或原始记录，再核对结论。",
};
export const gapCodes = Object.keys(hints);
const rendered = new Set(Object.values(hints));

// No sources: only the classic workspace's explicit background request. It
// must stay clearly separate from evidence and cannot supply a protocol.
function background(extra: string) {
  const value = extra.replace(/^以下内容库中没有出处[。:：，,\s]*/u, "").trim();
  if (
    !value ||
    value.length > 260 ||
    /[一二两三四五六七八九十百千万]+(?:个|天|周|月|日|次|成|人|条|份|组|小时|分钟|倍)/u.test(
      value,
    ) ||
    /[\p{N}%％]|https?:|建议|推荐|必须|应当|应该|务必|需要|请|优先|操作步骤|具体步骤|可(?:以|先|按|将|用)|采用|抽取|抽样(?:量|方案)|采样(?:量|方案|频率)|设定|设置为|阈值|置信区间|份样本|\b(?:should|must|use|recommend)\b/iu.test(
      value,
    )
  ) {
    return hints.缺来源;
  }
  return "以下内容库中没有出处。" + value;
}

export function checkedAnswer(raw: string, count: number) {
  const { grounded, extra } = splitAnswer(raw, count);
  if (rendered.has(extra)) return { grounded, extra };
  const code = extra.replace(/[。.]$/u, "");
  if (Object.hasOwn(hints, code)) return { grounded, extra: hints[code as keyof typeof hints] };
  if (!count) return { grounded: "", extra: background(extra) };
  return { grounded, extra: grounded ? "" : hints.缺来源 };
}

export function checkedAnswerText(raw: string, count: number) {
  const { grounded, extra } = checkedAnswer(raw, count);
  return ["【库中依据】", grounded || "无", "【库外补充】", extra || "无"].join("\n");
}
