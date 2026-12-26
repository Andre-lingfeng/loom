// Only one explicit, additive change in one passage can license a local
// subtraction. Do not combine values across passages or convert percentages.
const number = "(\\d{1,13}(?:\\.\\d{1,6})?)";
const unit =
  "((?:万|亿|千|百)?(?:小时|分钟|毫秒|秒|天|美元|元|人|公里|千米|厘米|米|公斤|千克|克|次))";
const verb = "(增加|增长|延长|上升|提高|缩短|减少|降低|下降|降|减|增|升)";
const explicitChange = new RegExp(
  "((?:从|由)" +
    number +
    unit +
    verb +
    "(?:到|至)" +
    number +
    unit +
    ")" +
    ",(?:共计|共|净|即)?" +
    verb +
    "了?" +
    number +
    unit +
    "(?=$|[。,;!?\u3001])",
  "gu",
);
const falls = (word: string) => /^(?:缩短|减少|降低|下降|降|减)$/u.test(word);
const compact = (s: string) => s.normalize("NFKC").replace(/[ \t]/g, "");

// Exact fixed-point subtraction, including 0.3 − 0.1. Bounds come from the pattern.
function scaled(value: string) {
  const [integer, fraction = ""] = value.split(".");
  return BigInt(integer + fraction.padEnd(6, "0"));
}

export function checkDifference(sentence: string, texts: string[]) {
  const formulas: string[] = [];
  let error = "";
  const reduced = compact(sentence).replace(
    explicitChange,
    (all, span, start, a, direction, end, b, change, delta, c) => {
      if (a !== b || a !== c) error = "请核对差值的单位";
      else if (!texts.some((text) => compact(text).includes(span))) {
        error = "请核对差值的起止数据是否在同一处原文中";
      } else {
        const [high, low] = falls(direction) ? [start, end] : [end, start];
        const difference = scaled(high) - scaled(low);
        if (difference <= 0n || falls(direction) !== falls(change)) error = "请核对差值的变化方向";
        else if (difference !== scaled(delta)) error = "请核对起止数值与差值是否一致";
        else {
          formulas.push(high + " − " + low + " = " + delta + " " + a);
          // Remove only the recalculated amount. All other quantities and
          // negations, including the original change, must still be checked.
          return span;
        }
      }
      return all;
    },
  );
  return {
    sentence: formulas.length ? reduced : sentence,
    error,
    calculation: formulas.join("，"),
  };
}
