// Generate a sparse table independently of the retriever, then render it as
// notices. A missing cell must stay empty despite all its neighbours existing.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const root = process.argv[2] ?? ".";
const read = (name) => import(pathToFileURL(resolve(root, "lib/kb", name + ".ts")).href);
const { answerQuery } = await read("answer");
const { suggestEvidence } = await read("study");
const cells = [];
for (const [i, place] of ["青云园区", "秋水园区", "云和园区", "锦江园区"].entries()) {
  for (const year of [2024, 2025, 2026]) {
    for (const [j, q] of ["一", "二", "三", "四"].entries()) {
      const id = "notice-" + (cells.length + 500);
      const cost = 101 + cells.length * 3;
      const exists = (i + j + year) % 3 !== 0;
      const title = place + " · " + year + " 年第" + q + "季度";
      const question = "请问" + place + year + "年Q" + (j + 1) + "停车费是多少元？";
      const text = "停车费为每月 " + cost + " 元。年卡请到服务台办理。";
      cells.push({
        question,
        cost,
        exists,
        doc: { id, title, text, kind: "text", summary: "", tags: [], createdAt: 10, openedAt: 10 },
      });
    }
  }
}
const docs = cells.filter((c) => c.exists).map((c) => c.doc);
let hit = 0,
  abstain = 0;
for (const cell of cells) {
  const ok = [docs, docs.slice().reverse()].every((pool) => {
    const r = answerQuery(cell.question, pool);
    const ids = suggestEvidence(cell.question, pool);
    return cell.exists
      ? ids.length === 1 &&
          ids[0] === cell.doc.id &&
          r.citations.length === 1 &&
          r.citations[0].sourceId === cell.doc.id &&
          r.citations[0].snippet.includes(" " + cell.cost + " 元") &&
          cell.doc.text.includes(r.citations[0].snippet)
      : !ids.length && r.empty && !r.citations.length;
  });
  if (ok) {
    if (cell.exists) hit++;
    else abstain++;
  } else console.log("FAIL", cell.question);
}
console.log("present", hit, "/", docs.length, "missing", abstain, "/", cells.length - docs.length);
if (hit + abstain !== cells.length) process.exitCode = 1;
