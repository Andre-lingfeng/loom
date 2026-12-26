import { checkDifference } from "./claim-arithmetic.ts";

const ref = /\[(\d+)\]/g;
const numbers = (text: string) =>
  text
    .normalize("NFKC")
    .replace(ref, "")
    .match(/[+−-]?\d+(?:[.,]\d+)*\s*%?/g)
    ?.map((n) => n.trim().replace(/\s+%/g, "%").replace("−", "-")) ?? [];
const quantities = (text: string) =>
  Array.from(
    text
      .normalize("NFKC")
      .replace(ref, "")
      .matchAll(
        /[+−-]?\d+(?:[.,]\d+)*\s*(?:万|亿|千|百)?(?:个百分点|小时|分钟|毫秒|秒|年|天|美元|人民币|元|人|公里|千米|厘米|米|公斤|千克|克|倍|次|%)/g,
      ),
    (m) => m[0].replace(/\s+/g, "").replace("−", "-"),
  );

const down =
  /减少|下降|降低|缩短|节省|更少|更快|变快|降至|减至|\b(?:decreas(?:e[ds]?|ing)|reduc(?:e[ds]?|ing|tion)|shorter|faster)\b/;
const up =
  /增加|增长|上升|提高|提升|延长|更多|更慢|变慢|增至|\b(?:increas(?:e[ds]?|ing)|longer|slower)\b/;
const movement = new RegExp(down.source + "|" + up.source, "g");
const omission = /尚无|暂无|没有|缺少|缺乏|未提供|未包含|不包含/u;
const negative =
  /(?:不得|无法|不能|没有|未能|未|不(?!是)|尚无|暂无|缺少|缺乏|从未)\s*(?:完全|显著|直接|据此|明显)?([\p{Script=Han}]{1,2})|(?:并非|不是)\s*([\p{Script=Han}]{1,5})|\b(?:not|never|no)\s+([a-z]+)/giu;

// Keep the predicate with its negator. “未统计周末” must not negate “工作日实测”.
function negatedPredicates(text: string) {
  // Date modifiers can intervene (“尚无七月实测结果”).
  const normalized = text
    .replace(/不同(?!意|步|时|行)/gu, "不相同")
    .replace(/(?<![并除])非(?!常|洲|法|凡|遗|对错)/gu, "不是")
    .replace(/(尚无|暂无|没有|缺少|缺乏)(?:[0-9一二三四五六七八九十]+[年月日])+/gu, "$1");
  return new Set(Array.from(normalized.matchAll(negative), (m) => m[1] ?? m[2] ?? m[3]));
}

// Compare statements to individual clauses. Include decimals and thousands
// separators in a clause. An unrelated limitation elsewhere in a document
// is not a negation of its measurements.
function clauses(text: string) {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .replace(ref, "")
      .split(/[。！？!?;；\n]+|[.,，](?!\d)|(?:但是|但|然而|而(?=实测)|\bbut\b)/iu)
      // An absence can govern a whole list, e.g. "未包含六月、七月数据".
      .flatMap((s) => (omission.test(s) ? [s] : s.split("、")))
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        // Remove the signs that we are testing from the similarity measure:
        // otherwise an opposite claim would prefer a different subject.
        const topic = s
          .replace(movement, "")
          .replace(/并非|不是|没有|无法|不能|不|未|\b(?:not|never|no)\b/gi, "")
          .replace(/[^\p{L}]+/gu, "");
        const words = new Set<string>();
        for (let n = 0; n + 1 < topic.length; n++) words.add(topic.slice(n, n + 2));
        return {
          words,
          values: new Set(numbers(s)),
          amounts: quantities(s).filter((q) => !q.endsWith("年")),
          text: s,
          planned:
            /目标|计划|预估|预测|预计|自评|\b(?:target|forecast|predict(?:ed)?|estimate[ds]?)\b/.test(
              s,
            ),
          measured: /实测|实际|观测|\b(?:actual(?:ly)?|measured|observed)\b/.test(s),
          negated: negatedPredicates(s),
          down: down.test(s),
          up: up.test(s),
        };
      })
  );
}
type Clause = ReturnType<typeof clauses>[number];

function lostNegation(a: Clause, b: Clause) {
  if (/(?:无法|不能|不得)(?:据此)?(?:当作|视为|当成|推断|认定)/u.test(b.text)) return false;
  for (const key of a.negated) {
    const pos = b.text.indexOf(key);
    if (pos < 0 || b.negated.has(key)) continue;
    // The two descriptions may give different detail before the same missing item.
    if (omission.test(a.text) && omission.test(b.text.slice(0, pos))) continue;
    return true;
  }
  return false;
}

function mismatch(a: Clause, b: Clause) {
  return (
    lostNegation(a, b) ||
    lostNegation(b, a) ||
    (a.down && !b.down && b.up) ||
    (a.up && !b.up && b.down)
  );
}

function overlap(a: Set<string>, b: Set<string>) {
  let shared = 0;
  for (const item of a) if (b.has(item)) shared++;
  return shared;
}

function mismatchedDirection(sentence: string, texts: string[]) {
  const evidence = texts.flatMap(clauses);
  return clauses(sentence).some((part) => {
    // Comparing against a target is different from reporting a measured value.
    // Do not allow a goal or self-estimate to supply the only matching result.
    if (
      part.measured &&
      !part.planned &&
      !/(?:超过|高于|低于|多于|少于|不足|达到|大于|小于|不到|无法|不能|尚无|没有)/u.test(part.text)
    ) {
      for (const amount of part.amounts) {
        const same = evidence.filter((c) => c.amounts.includes(amount));
        if (same.length && same.every((c) => c.planned && !c.measured)) return true;
      }
    }
    if (evidence.length === 1 && !part.values.size && !part.words.size)
      return mismatch(part, evidence[0]);
    let best = 0;
    let conflict = false;
    for (const candidate of evidence) {
      // A threshold on a plan and an observation can legitimately disagree.
      if (
        (part.measured && !part.planned && candidate.planned && !candidate.measured) ||
        (part.planned && !part.measured && candidate.measured && !candidate.planned)
      )
        continue;
      const matches = overlap(part.values, candidate.values);
      if (part.values.size && !matches) continue;
      const words = overlap(part.words, candidate.words);
      if (!matches && words < Math.min(2, Math.max(1, part.words.size))) continue;
      // Exact numeric matches dominate. Use context to disambiguate the same
      // amount at two sites, or forecast and observed values. Warn on ties.
      const score = 2 * matches + words / Math.max(1, part.words.size);
      if (score < best) continue;
      conflict = (score === best && conflict) || mismatch(part, candidate);
      best = score;
    }
    return conflict;
  });
}
// “尚无证据证明所有人都受益” is a limitation rather than a universal claim.
function generalizes(text: string) {
  return text.split(/[。；;，,\n]/u).some((part) => {
    const at = part.search(/所有|全部|必然|一律|普遍|总是/);
    return (
      at >= 0 &&
      !/(?:无法|不能|不代表|并非|不足以|缺少|缺乏|尚无|未能证明)[^。]{0,12}$/u.test(
        part.slice(0, at),
      )
    );
  });
}
function checkSource(sentence: string, texts: string[]) {
  const source = texts.join("\n");
  const values = new Set(numbers(source));
  const absent = [...new Set(numbers(sentence).filter((n) => !values.has(n)))];
  if (absent.length) return "引文中未找到数字 " + absent.join("、");
  const units = new Set(quantities(source));
  if (quantities(sentence).some((value) => !units.has(value))) return "请核对数字单位或数量级";
  if (mismatchedDirection(sentence, texts)) return "请核对否定词或变化方向";
  if (generalizes(sentence) && !generalizes(source)) return "请核对结论是否扩大了范围";
  return "";
}

export function checkStatement(sentence: string, texts: string[]) {
  if (!texts.length) return { flag: "这句话没有标明出处", calculation: "" };
  const difference = checkDifference(sentence, texts);
  const flag = difference.error || checkSource(difference.sentence, texts);
  return { flag, calculation: flag ? "" : difference.calculation };
}

export function warning(sentence: string, texts: string[]) {
  return checkStatement(sentence, texts).flag;
}
