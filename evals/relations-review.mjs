// Local blind-review forms. Keep the key with the coordinator.
import { randomInt, createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { suites } from "./relations-data.mjs";
const write = (filename, data) =>
  writeFileSync(filename, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
function shuffle(list) {
  for (let n = list.length; n > 1; n--) {
    const j = randomInt(n);
    [list[j], list[n - 1]] = [list[n - 1], list[j]];
  }
  return list;
}
const labels = ["contradicts", "duplicates", "supports", "related", "none", "uncertain"];
const digest = (cards) => createHash("sha256").update(JSON.stringify(cards)).digest("hex");
const [action, a, b] = process.argv.slice(2);
if (action === "make" && a) {
  const cards = {},
    key = {};
  shuffle([...suites.audit.sources]).forEach(({ id, title, text }, i) => {
    const code = "M" + (i + 101);
    cards[code] = { title, text };
    key[code] = id;
  });
  const pairs = Object.keys(cards).flatMap((id, i, ids) =>
    ids.slice(i + 1).map((other) => id + "|" + other),
  );
  mkdirSync(a);
  write(a + "/private-key.json", { hash: digest(cards), key });
  for (const person of ["A", "B"]) {
    const rows = shuffle([...pairs]).map((pair) => ({
      pair,
      label: "",
      rationale: "",
      evidenceA: "",
      evidenceB: "",
    }));
    write(a + "/" + person + ".json", { cards, labels, rows });
  }
} else if (action === "compare" && a && b) {
  const input = [a, b].map((f) => JSON.parse(readFileSync(f, "utf8")));
  const cards = input[0].cards,
    ids = Object.keys(cards);
  if (ids.length !== 20 || digest(cards) !== digest(input[1].cards))
    throw Error("Cards do not match");
  const required = new Set(
    ids.flatMap((id, i) => ids.slice(i + 1).map((other) => id + "|" + other)),
  );
  const tables = input.map(({ rows }) => {
    const table = new Map();
    for (const row of rows) {
      const { pair, label, rationale, evidenceA, evidenceB } = row;
      if (table.has(pair) || !required.has(pair) || !labels.includes(label) || !rationale?.trim())
        throw Error("Incomplete or invalid: " + pair);
      const [l, r] = pair.split("|");
      if (
        !evidenceA?.trim() ||
        !cards[l].text.includes(evidenceA) ||
        !evidenceB?.trim() ||
        !cards[r].text.includes(evidenceB)
      )
        throw Error("Check quotes: " + pair);
      table.set(pair, row);
    }
    if (table.size !== required.size) throw Error("Missing reviews");
    return table;
  });
  const matrix = labels.map(() => labels.map(() => 0)),
    adjudicate = [];
  for (const pair of required) {
    const [x, y] = tables.map((m) => m.get(pair));
    matrix[labels.indexOf(x.label)][labels.indexOf(y.label)]++;
    if (x.label !== y.label || x.label === "uncertain") adjudicate.push([x, y]);
  }
  const n = required.size,
    sum = (a) => a.reduce((s, v) => s + v, 0);
  const po = sum(matrix.map((r, i) => r[i])) / n;
  const pe = sum(matrix.map((r, i) => sum(r) * sum(matrix.map((l) => l[i])))) / (n * n);
  console.log(
    JSON.stringify(
      {
        hash: digest(cards),
        n,
        labels,
        matrix,
        agreement: po,
        kappa: pe === 1 ? null : (po - pe) / (1 - pe),
        adjudicate,
      },
      null,
      2,
    ),
  );
} else throw Error("make NEW_DIRECTORY or compare A.json B.json");
