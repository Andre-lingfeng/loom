import { normalize } from "../retrieval-terms.ts";
import { calendar } from "./calendar.ts";

// A passage can match the premise verbatim without answering the actual
// question. For a few unambiguous fields, check the predicate in the quote,
// not the title, summary, or distant sentences from the same document.
const amount =
  "[零一二三四五六七八九十百千万两半\\d]{1,16}(?:[.点][零一二三四五六七八九\\d]{1,8})?\\s*";
const tentative =
  /还没|没有定|未[定选拍决锁]|待定|未敲定|待确认|还要等|待.{1,24}确定|再[决定说]|以后再|到时再|要等|另行|拟[于在定]|打算|暂[定时]|计划|想[在放把换]|希望|倾向|建议|考虑|提议|可能|预计|要.{0,6}或[者是]?|候选|假如|如果/;
const resolved =
  /实际|已经|已[经于确按办]|最终(?:确认|确定|选定|采用|决定|定[为下]|用[的了])|敲定[了为]|正式|确认[为过了]|确定[为过了]|决定[了采用]|选[定中用]了|最后(?:用了|选了|换成了|退[回给了])|实[付收到]/;
const sale = /售[出卖]|卖[掉出了]|卖完|售完|销量|销售|售票量/;
const idProof =
  /身份证|学生证|工作证|护照|[员业军车]证|证件|证[明照]|驾驶证|通行证|[园工民生]卡|居住证|凭证|证书/;

const pending = /尚未|还没|未定|待定|待确认|另行通知|未通知|没有确定|待通知|没说|未公布|暂缺/;
const timed = /[\d零一二三四五六七八九十两]+[点时]|[012]?\d:[0-5]\d/;
const timedActions: [RegExp, RegExp][] = [
  [/开门|开馆|开放/, /开[门馆放]|开始营业|营业时间/],
  [/开演|开场/, /开演|开场|演出时间/],
  [/集合|会合|碰头/, /集合|会合|碰头/],
  [/出发|发车/, /出发|发车|启程/],
  [/闭馆|关门/, /闭馆|关门|结束营业/],
];
function localChecks(q: string) {
  const rules: ((part: string) => boolean)[] = [];
  const repeated = q.match(/([\p{Script=Han}])了(?:多少|几)次([\p{Script=Han}])$/u);
  if (repeated && !/[个在往和当就才来再去到]/.test(repeated[2])) {
    const [, a, b] = repeated;
    const count = amount + "次";
    const occurs = new RegExp(
      a + "(?:了)?" + count + b + "|" + a + b + "(?:了)?" + count + "|" + count + a + b,
    );
    rules.push((s) => occurs.test(s));
  }
  const printed = q.match(/印(?:了|出|制)?(?:了)?(?:多少|几)(张|本|份|册)/);
  if (printed) {
    const value = new RegExp(amount + printed[1]);
    rules.push((s) => /印/.test(s) && value.test(s) && !pending.test(s));
  }
  return rules;
}
export function factCheck(question: string) {
  const q = normalize(question.slice(0, 512)).replace(/[。;?]+$/u, "");
  if (!/\p{Script=Han}/u.test(q)) return;
  const checks = localChecks(q);
  const timeAction =
    /几点|什么时候|开放时间/.test(q) && timedActions.find(([ask]) => ask.test(q))?.[1];
  const priceSubject = q.match(
    /([\p{Script=Han}]{2})的?(?:价格|定价|单价|报价)(?:为|是)?(?:多少|几元)/u,
  )?.[1];
  if (/(?:出示|带|提供|检查|查验|凭).{0,9}证件|(?:哪种|什么)证件/.test(q))
    checks.push((s) => idProof.test(s));
  if (/(?:收在|存放在|收到了?|放在|放到)(?:哪[儿里]|什么地方)/.test(q))
    checks.push((s) =>
      /放|存[在到入放]|留在|位于|收[到在进]|开头|结尾|末尾|两端|中间|前后|首尾|[里内侧旁边上]面|仓库|[台柜箱]里|移[到入]/u.test(
        s,
      ),
    );
  if (/(?:叫(什么|啥)名字|全名是|姓名是)/.test(q))
    checks.push((s) =>
      /叫[作做]?[^什啥]|姓名|名字|全名|名叫|名为|名是|命名|姓[\p{Script=Han}]/u.test(s),
    );
  if (/年份|哪一年|哪年/.test(q))
    checks.push((s) => /(?:19|20)\d{2}(?=\s*年|[./-])|[一二][〇零一二三四五六七八九]{3}年/.test(s));
  if (/哪家.{0,8}(?:公司|企业|机构)/.test(q))
    checks.push((s) => /公司|企业|机构|[厂店社]的|[“《「]/.test(s));
  if (
    /实际.{0,8}(?:参加|出席|参与|到场|签到)|实际(?:来了|有).{0,4}人/.test(q) &&
    /多少|几[人位名]/.test(q)
  ) {
    const n = new RegExp(amount + "(?:人|名|位)");
    checks.push(
      (s) =>
        n.test(s) &&
        /到场|实到|实际|来[了的]|参加|签到|参与|出席/.test(s) &&
        !/未[能到来]|没[有到来]|缺席|名额|上限|预计|计划|最多|限报|报名/.test(s),
    );
  }
  const colored = q.match(/([\p{Script=Han}]{2})(?:是|为)?什么颜色/u)?.[1];
  if (colored && !/[的选用做成染]/.test(colored)) {
    const shade = /[红橙黄绿青蓝紫白黑灰棕粉褐银彩]色?|色调|透明|无色/;
    checks.push((s) => s.includes(colored) && shade.test(s.replace(colored, "")));
  }
  if (/(?:最终|最后|实际).{0,8}(?:成交|卖出|卖了|买到)/.test(q))
    checks.push((s) => /成交|售出|卖[出了掉]|实[付收]|买[到下]/.test(s) && !tentative.test(s));
  const event = q.match(/具体(?:是什么时候|什么时候|何时)([\p{Script=Han}]{2})/u)?.[1];
  if (event)
    checks.push(
      (s) =>
        s.includes(event) &&
        /[\d一二三四五六七八九十两]+[点月日时号]|星期|周[一二三四五六日天]|\d:\d\d/.test(s),
    );
  const dimension = q.match(/([^\s,，。]{2})有多([长高宽深厚])/u);
  if (dimension)
    checks.push(
      (s) =>
        s.includes(dimension[1]) &&
        /[\d零一二三四五六七八九十百两半]+(?:公[分里]|厘?米|毫[米秒]|小时|分钟|英尺|cm|mm)/u.test(
          s,
        ),
    );
  // Capacity/headcounts and the driver do not identify passengers.
  if (/(?:坐|搭载|乘坐|接送|载有)(?:了|的有|的)?(?:哪些|哪几位|谁)/.test(q))
    checks.push((s) =>
      /(?:坐|接送|搭载|乘坐|载有)(?:的|了|着|的是|有)?(?![零一二三四五六七八九十百两\d]+[名位人个])[^,;。]{2,}|(?:[、和].{1,10}|[阿老小].{1,4})(?:坐在|乘坐|搭乘|上车)/.test(
        s,
      ),
    );
  const actor = q.match(
    /(摄影师|设计师|撰稿人|编剧|作者|主讲人|主持人|签字人|审核人|联系人|经办人|报名人|收件人|负责人)(?:到底|究竟)?(?:是|为|由)?(?:哪位|谁)/u,
  )?.[1];
  if (actor)
    checks.push(
      (s) =>
        s.includes(actor) ||
        (actor === "摄影师" && /摄影[：:]|拍摄[者人]|[由是].{1,6}拍[摄的]/.test(s)),
    );
  if (sale.test(q) && /多少|几[张份本件套]/.test(q)) {
    const unit = q.match(/(?:多少|几)([张份本件套])/u)?.[1] ?? "";
    const sold = new RegExp(amount + unit);
    checks.push(
      (s) =>
        sale.test(s) && sold.test(s) && !/(?:计划|拟|预计|尚未)(?:能|可)?(?:[售卖]|销售)/.test(s),
    );
  }
  const length = q.match(
    /(宽度?|高度?|长度?|深度?|厚度?)(?:是|为|有|约|大约|共){0,2}多少(米|厘米|毫米|公里|千米)/u,
  );
  if (length && !/(?:差了?|多出|比.{1,10}(?:更|还)?[高长宽深厚])/.test(q)) {
    const value = new RegExp(
      length[1][0] + "度?(?:是|为|有|约|大约|共|达|[ :]){0,4}" + amount + length[2],
    );
    checks.push((s) => value.test(s) && !/比.{1,10}[高长宽深厚]/u.test(s));
  }
  const outcome =
    /(?:最终|最后).{0,12}(?:定下|选|采用|到底|怎么处理|有没有|是.{0,16}还是|决定|退[给到]|换成)/u.test(
      q,
    );
  const date = /实际.{0,10}(?:哪一?天|哪日|几月几[号日])/.test(q);
  if (outcome || date)
    checks.push((s) => {
      if (date && !/(?:周|星期)[一二三四五六日天]|\d{1,2}日/.test(calendar(s))) return false;
      if (tentative.test(s) && !resolved.test(s)) return false;
      return (
        date ||
        resolved.test(s) ||
        /定[了为]|[退换付选]了|[已又]改成|[已曾]用|退回[了给]|改成了|抵扣了|取消了/u.test(s)
      );
    });
  if (!checks.length && !timeAction && !priceSubject) return;
  return (snippet: string) => {
    // An explicit list may state its verb once, followed by several
    // per-item figures. Keep that list together, but never join sentences.
    const parts = normalize(snippet).split(/(?:各|分别)印/.test(q) ? /[。!?;]/u : /[。!?;,]/u);
    // A different figure later in the paragraph cannot establish the
    // value of a field explicitly described as still pending.
    if (
      timeAction &&
      parts.some((s) => timeAction.test(s) && pending.test(s)) &&
      !parts.some((s) => timeAction.test(s) && timed.test(s) && !pending.test(s))
    )
      return false;
    if (priceSubject) {
      const bound = new RegExp(
        priceSubject +
          "(?:的)?(?:价格|定价|报价|单价)?(?:是|为|卖|只卖|卖价|约|[: ]){0,3}" +
          amount +
          "(?:元|块|美元|欧元)",
      );
      if (
        parts.some((s) => s.includes(priceSubject) && pending.test(s)) &&
        !parts.some((s) => bound.test(s) && !pending.test(s))
      )
        return false;
    }
    return checks.every((c) => parts.some(c));
  };
}
