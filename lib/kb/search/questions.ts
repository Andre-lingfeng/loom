// Normalize sentence boundaries only in Chinese prose. Don't split
// identifiers, decimal numbers, file names or space-delimited unit values.
export function boundaryText(query: string) {
  return query
    .slice(0, 512)
    .replace(/(?<=\p{Script=Han})\.(?=\s*\p{Script=Han})/gu, "。")
    .replace(/(?<=\p{Script=Han}{2})\s+(?=\p{Script=Han}{2})/gu, "，");
}

// A topic, a condition and a request are often three different clauses.
// Split on actual requests, not every comma. Keep context for short follow-ups.
export type Request = { text: string; lead: string; separate: boolean };
const asks =
  /多少|(?<![这那好前后])几(?!乎|次都|个字)|哪|谁|什么|怎么|怎样|为啥|啥|多久|多长|如何|何时|何处|是否|[吗呢]$|能不能|要不要|可不可以|有没有|行不行|[请也](?:一并|同时|顺便|再)?(?:写|列|说|补|给|算|说明)/u;

export function requests(q: string) {
  const parts: Request[] = [];
  let lead = "";
  for (const block of q.split(/[?？;；。!！\n]+/u)) {
    if (!block.trim()) continue;
    const words = block
      .split(/[,，]+/u)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!words.some((s) => asks.test(s)) && parts.length === 0) {
      lead += block + " ";
      continue;
    }
    let pending = "";
    let separate = parts.length > 0;
    for (const word of words) {
      pending += (pending ? "," : "") + word;
      if (!asks.test(word)) continue;
      parts.push({ text: pending, lead, separate });
      pending = "";
      lead = "";
      separate = false;
    }
    if (pending) {
      if (parts.length) parts[parts.length - 1].text += "," + pending;
      else lead += pending;
    }
  }
  if (!parts.length) parts.push({ text: q, lead: "", separate: false });
  // A calculation needs both the observations and the convention. Do not
  // require a count sheet to repeat definitions from a separate methods note.
  const head = parts[0];
  if (
    /^(?:按|照|依据|根据).{1,36}(?:口径|公式|算法),/.test(head.text) &&
    /率|比例|平均|合计|总数/.test(head.text)
  ) {
    const [method, ...request] = head.text.split(",");
    head.text = request.join(",");
    parts.unshift({ text: method, lead: "", separate: false });
  }
  const at = head.text.search(/,(?=.{0,5}(?:按|依据|根据|用|照))/u);
  if (
    at > 0 &&
    /算|口径|公式/.test(head.text.slice(at)) &&
    /比例|率|平均|总数|合计|总量|分[子母]/.test(q)
  ) {
    const target = head.text.slice(0, at);
    head.text = head.text.slice(at + 1);
    parts.unshift({ text: target, lead: "", separate: false });
  }
  // A comma can introduce the same switch in perspective as a full stop.
  if (parts.length > 1 && !head.lead) {
    const clauses = head.text.split(",");
    const pivot = clauses.findIndex(
      (fragment, i) => i > 0 && /^(?:按|依据|照|根据|依照|[^，,]{2,6}时)/.test(fragment),
    );
    if (pivot > 0 && clauses.slice(0, pivot).join("").length >= 7) {
      head.lead = clauses.slice(0, pivot).join(",") + " ";
      head.text = clauses.slice(pivot).join(",");
    }
  }
  return parts;
}

// N-grams recover specific phrases obscured by segmentation. Ignore question
// scaffolding, but never join characters across a removed word or punctuation.
const stop =
  /什么时候|何时|何处|谁|为什么|怎么样|怎么回事|哪(?:一个|一位|几[个份条张]|些|个|里|儿|家|种|位)|有没有|能不能|是不是|要不要|多少|什么|怎么|如何|怎样|注意|哪天|几[点个号次]|啥|还要|还有|需要|应该|我们|大家|自己|一下|这次|上次|那个|这个|那[一条个天段张把]|具体|分别|直接|准备|一共|最后|第一[次个]|已经|现在|之前|之后|时候|以后|原来|接下来|后来|问题|哪些|笔记|材料|根据|请问|以及|打算|顺便|东西|情况|一定|可以|出来|出去|回来|回去|起来|下来|过去|看到|发现|这样|一样|到了|一起|只记得/g;
const grammar =
  /[的了是在我你他她它那这还和与被把给着就也又来得请想能会要让该都从到只好有吗呢谁哪几或]/;
const common =
  /^(?:最后|时候|那里|这里|地方|一天|一张|一条|只有|个人|同学|后面|前面|底下|下面|上面|老师|然后|内容|要求|顺序|知道|有人|提醒|第一次|两天|头一|一个|以后|另外|同时|东西|时间|小时|分钟|日期|开始|结束|周[一二三四五六日天末]|下午|上午|晚上|目前|别人|如果|推出|就是|位置|下次|当天)$/;
// A single Han character can occur in unrelated words. It may help
// resolve a paraphrase in untitled prose, but never identifies a subject
// on its own. Frequency and co-occurrence are checked by the caller.
export function contentLetters(text: string) {
  const clean = text
    .replace(stop, " ")
    .replace(/(?:上次|第一|这个|一个|要是|有人|时候|什么|为什么|按照|顺便|才能)/gu, " ");
  return new Set(
    (clean.match(/\p{Script=Han}/gu) ?? []).filter(
      (c) =>
        !grammar.test(c) &&
        !/[一二三四五六七八九十百千万零两第儿何里外谁啥点样条做个张份次东西前后照按之或就也将又用过对再时天请]/u.test(
          c,
        ),
    ),
  );
}
export function fragments(text: string) {
  const keys = new Map<string, number>();
  for (const run of text
    .replace(stop, " ")
    .match(/[\p{Script=Han}]{2,}|[a-z0-9]+(?:[-_.][a-z0-9]+)*/gu) ?? []) {
    if (/^[a-z0-9]/u.test(run)) {
      if (run.length >= 2) keys.set(run, 2);
      continue;
    }
    for (let i = 0; i < run.length - 1; i++) {
      const pair = run.slice(i, i + 2);
      if (common.test(pair)) keys.set(pair, 0.38);
      else if (!grammar.test(pair)) keys.set(pair, 1);
      else if (/^[^的了这那是谁我你他她它][会着到]$/u.test(pair)) keys.set(pair, 0.45);
      if (i + 2 < run.length) {
        const triple = run.slice(i, i + 3);
        if (!grammar.test(triple) || /^[^的了这那]到[^的我这那]$/u.test(triple))
          keys.set(triple, 0.9);
        else if (!/[我的了是这那他她它有]/.test(triple) && !grammar.test(triple[0]))
          keys.set(triple, 0.5);
      }
    }
  }
  return keys;
}
