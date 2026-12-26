import { normalize } from "../retrieval-terms.ts";
import { calendar } from "./calendar.ts";

// A passage can match the premise verbatim without answering the actual
// question. For a few unambiguous fields, check the predicate in the quote,
// not the title, summary, or distant sentences from the same document.
const amount = "[零一二三四五六七八九十百千万两半\\d]+(?:[.点][零一二三四五六七八九\\d]+)?\\s*";
const tentative =
  /还没|没有定|未[定选拍决锁]|待定|未敲定|待确认|还要等|待.+确定|再[决定说]|以后再|到时再|要等|另行|拟[于在定]|打算|暂[定时]|计划|想[在放把换]|希望|倾向|建议|考虑|提议|可能|预计|要.{0,6}或[者是]?|候选|假如|如果/;
const resolved =
  /实际|已经|已[经于确按办]|最终(?:确认|确定|选定|采用|决定|定[为下]|用[的了])|敲定[了为]|正式|确认[为过了]|确定[为过了]|决定[了采用]|选[定中用]了|最后(?:用了|选了|换成了|退[回给了])|实[付收到]/;
const sale = /售[出卖]|卖[掉出了]|卖完|售完|销量|销售|售票量/;
const idProof =
  /身份证|学生证|工作证|护照|[员业军车]证|证件|证[明照]|驾驶证|通行证|[园工民生]卡|居住证|凭证|证书/;

export function factCheck(question: string) {
  const q = normalize(question).replace(/[。;?]+$/u, "");
  if (!/\p{Script=Han}/u.test(q)) return;
  const checks: ((part: string) => boolean)[] = [];
  if (/(?:出示|带|提供|检查|查验|凭).{0,9}证件|(?:哪种|什么)证件/.test(q))
    checks.push((s) => idProof.test(s));
  if (/(?:收在|存放在|收到了?|放在|放到)(?:哪[儿里]|什么地方)/.test(q))
    checks.push((s) =>
      /放|存[在到入放]|收[到在进]|[里内侧旁边上]面|仓库|[台柜箱]里|移[到入]/u.test(s),
    );
  const actor = q.match(
    /(摄影师|设计师|撰稿人|编剧|作者|主讲人|主持人|签字人|审核人)(?:到底|究竟)?(?:是|为|由)?(?:哪位|谁)/u,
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
  if (!checks.length) return;
  return (snippet: string) => {
    const parts = normalize(snippet).split(/[。!?;,]/u);
    return checks.every((c) => parts.some(c));
  };
}
