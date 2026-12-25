import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const load = (name) =>
  import(pathToFileURL(resolve(process.argv[2] ?? ".", "lib/kb", name + ".ts")).href);
const { suggestEvidence } = await load("study");
const { answerQuery } = await load("answer");
const sources = [
  [
    "n1",
    "青松馆 · 寒假公告",
    "寒假期间青松图书馆每周一闭馆。周二至周日开放阅览室，开放时间为上午九点至下午五点。",
  ],
  [
    "n2",
    "青松馆 · 暑假公告",
    "暑假期间青松图书馆每周三闭馆。阅览室在其余各日开放，时间为上午八点至晚上八点。",
  ],
  [
    "n3",
    "海棠馆 · 寒假公告",
    "寒假期间海棠图书馆每周四闭馆。工作日的开放时间为上午九点至下午四点。",
  ],
  ["n4", "青松馆自习室使用规则", "青松图书馆自习室须提前一天通过小程序预约，每人每天限用三小时。"],
  ["n5", "海棠馆自习室使用规则", "海棠图书馆自习室无需预约，持读者证先到先得。"],
  ["n6", "遗失物认领通知", "红色手提袋与保温杯请到海棠馆前台认领。"],
].map(([id, title, text]) => ({
  id,
  title,
  text,
  kind: "text",
  tags: [],
  summary: "",
  createdAt: 0,
  openedAt: 0,
}));
const cases = [
  ["青松图书馆寒假每周哪一天闭馆？", ["n1"]],
  ["青松图书馆暑假阅览室几点开放？", ["n2"]],
  ["寒假期间，青松馆和海棠馆的闭馆日分别是什么时候？", ["n1", "n3"]],
  ["青松馆自习室每天限用几小时？", ["n4"]],
  ["哪家自习室要提前预约，哪家先到先得？", ["n4", "n5"]],
  ["保温杯在哪里认领？", ["n6"]],
  ["海棠图书馆暑假的开放时间是什么？", []],
  ["青松馆停车场每小时收费多少？", []],
];
// Synthetic transfer cases. Only the question and shuffled documents enter retrieval.
const more = [
  ["a", "云杉医院 · 春季门诊", "春季门诊每周三停诊。门诊挂号费为 12 元。"],
  ["b", "云杉医院 · 秋季门诊", "秋季门诊每周四停诊。门诊挂号费为 18 元。"],
  ["c", "云溪医院 · 春季门诊", "春季门诊每周五停诊。门诊挂号费为 28 元。"],
  ["d", "北湖校区 · 2025年第一季度", "第一季度停车费为每小时 3 元。"],
  ["e", "北湖校区 · 2025年第二季度", "第二季度停车费为每小时 4 元。"],
  ["f", "东湖校区 · 2025年第一季度", "第一季度停车费为每小时 8 元。"],
  ["g", "东湖校区 · 2024年第二季度", "第二季度停车费为每小时 9 元。"],
  [
    "h",
    "班车时刻表",
    "金谷校区工作日首班车为 06:30。金谷校区周末首班车为 08:30。银谷校区工作日首班车为 07:10。",
  ],
].map(([id, title, text]) => ({
  id,
  title,
  text,
  kind: "text",
  tags: [],
  summary: "",
  createdAt: 0,
  openedAt: 0,
}));
const transfer = [
  ["云杉医院春季门诊什么时候停诊？", ["a"], ["周三"]],
  ["云杉医院秋季门诊挂号费多少钱？", ["b"], ["18 元"]],
  ["春季云杉医院和云溪医院分别什么时候停诊？", ["a", "c"], ["周三", "周五"]],
  ["云溪医院秋季门诊挂号费是多少？", []],
  ["飞云医院春季门诊什么时候停诊？", []],
  ["北湖校区2025年第二季度停车费是多少？", ["e"], ["4 元"]],
  ["2025年第一季度，北湖校区与东湖校区停车费分别多少元？", ["d", "f"], ["3 元", "8 元"]],
  ["东湖校区2025年第二季度停车费多少元？", []],
  ["北湖校区2024年第一季度停车费多少元？", []],
  ["金谷校区周末首班车是几点？", ["h"], ["08:30"]],
  ["银谷校区工作日首班车是几点？", ["h"], ["07:10"]],
  ["银谷校区周末首班车是几点？", []],
];
let failed = 0;
for (const [group, docs, suite] of [
  ["library", sources, cases],
  ["transfer", more, transfer],
]) {
  let exact = 0;
  for (const [question, ids, need] of suite) {
    const ok = [docs, [...docs].reverse()].every((pool) => {
      const suggested = suggestEvidence(question, pool);
      const { citations } = answerQuery(question, pool);
      const same = (list) => list.slice().sort().join(",") === ids.slice().sort().join(",");
      return (
        same(suggested) &&
        same(citations.map((c) => c.sourceId)) &&
        citations.every((c) => {
          const text = docs.find((d) => d.id === c.sourceId).text;
          return (
            c.snippet &&
            text.includes(c.snippet) &&
            (!need || c.snippet.includes(need[ids.indexOf(c.sourceId)]))
          );
        })
      );
    });
    if (ok) exact++;
    else {
      failed++;
      console.log(
        question,
        answerQuery(question, docs).citations.map((c) => c.sourceId + " " + c.snippet),
      );
    }
  }
  console.log(group, exact, "/", suite.length);
}
if (failed) process.exitCode = 1;
