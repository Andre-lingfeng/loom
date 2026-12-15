// Node 20+, zero dependencies. Offline unless --live is explicitly passed.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { suites } from "./relations-data.mjs";
const kinds = ["contradicts", "supports", "duplicates", "related"];
const key = (a, b) => [a, b].sort().join("|");
const ratio = (a, b) => (b ? a / b : null);
const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
function requireThat(ok, msg) {
  if (!ok) throw new Error(msg);
}
function schema(suite) {
  const ids = new Set(suite.sources.map((s) => s.id));
  requireThat(
    ids.size === suite.sources.length &&
      [...ids].every((x) => typeof x === "string" && x && !x.includes("|")),
    "Invalid source IDs",
  );
  const pairs = new Map();
  const pair = (a, b) => {
    requireThat(ids.has(a) && ids.has(b) && a !== b, "Unknown ID or self-link");
    return key(a, b);
  };
  for (const [a, b, label] of suite.labels) {
    const k = pair(a, b);
    requireThat(
      !pairs.has(k) && [...kinds, "none"].includes(label),
      "Invalid or overlapping label: " + k,
    );
    pairs.set(k, label);
  }
  return { pair, pairs, n: (ids.size * (ids.size - 1)) / 2 };
}

function metrics(tp, fp, fn) {
  return {
    tp,
    fp,
    fn,
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    f1: ratio(2 * tp, 2 * tp + fp + fn),
  };
}
export function score(run, suite = suites.audit) {
  const { pair, pairs, n } = schema(suite);
  requireThat(Array.isArray(run?.relations), "Missing relations array");
  const predictions = new Map();
  let repeats = 0;
  for (const edge of run.relations) {
    const k = pair(edge?.source, edge?.target);
    requireThat(
      kinds.includes(edge.kind) &&
        Number.isFinite(edge.strength) &&
        edge.strength >= 0.45 &&
        edge.strength <= 1,
      "Invalid kind or API strength: " + k,
    );
    const old = predictions.get(k);
    // Inconsistent duplicate outputs invalidate the run; never choose the answer matching gold.
    if (old) {
      requireThat(
        old.kind === edge.kind && old.strength === edge.strength,
        "Conflicting predictions: " + k,
      );
      repeats++;
      continue;
    }
    predictions.set(k, edge);
  }
  const rows = Array.from(pairs, ([pair, expected]) => {
    const edge = predictions.get(pair);
    const predicted = edge?.kind ?? "none";
    return {
      pair,
      expected,
      predicted,
      strength: edge?.strength ?? null,
      correct: expected === predicted,
    };
  });
  const review = [...predictions]
    .filter(([k]) => !pairs.has(k))
    .map(([pair, e]) => ({ pair, kind: e.kind, strength: e.strength, reason: e.reason ?? null }));
  const count = (fn) => rows.filter(fn).length;
  const perKind = Object.fromEntries(
    kinds.map((k) => [
      k,
      metrics(
        count((x) => x.expected === k && x.correct),
        count((x) => x.predicted === k && !x.correct),
        count((x) => x.expected === k && !x.correct),
      ),
    ]),
  );
  const sum = (field) => Object.values(perKind).reduce((n, m) => n + m[field], 0);
  const e = rows.filter((r) => /^e[1-7]\|e[1-7]$/.test(r.pair) && r.expected === "none");
  const eNoise = (threshold) => {
    const hits = e.filter((r) => r.strength !== null && r.strength >= threshold).map((r) => r.pair);
    return {
      threshold,
      count: hits.length,
      denominator: e.length,
      rate: ratio(hits.length, e.length),
      pairs: hits,
    };
  };
  const judged = predictions.size - review.length;
  return {
    possiblePairs: n,
    labelledPairs: pairs.size,
    uniquePredictions: predictions.size,
    judgedPredictions: judged,
    predictionCoverage: ratio(judged, predictions.size),
    repeats,
    typedMicro: metrics(sum("tp"), sum("fp"), sum("fn")),
    perKind,
    eForbiddenAny: eNoise(0.45),
    eForbiddenStrong: eNoise(0.7),
    rows,
    review,
  };
}

export function summarize(runs, suite = suites.audit) {
  const attempts = runs.map((r, i) => {
    try {
      if (r?.failure) throw new Error(String(r.failure));
      return { attempt: i + 1, score: score(r, suite) };
    } catch (e) {
      return { attempt: i + 1, error: e.message };
    }
  });
  const valid = attempts.filter((a) => a.score);
  const mean = (values) => {
    const v = values.filter(Number.isFinite);
    return {
      value: ratio(
        v.reduce((a, b) => a + b, 0),
        v.length,
      ),
      defined: v.length,
    };
  };
  const frequency = {};
  for (const { score: s } of valid) {
    for (const { pair, predicted } of s.rows) {
      const bucket = (frequency[pair] ??= {});
      bucket[predicted] = (bucket[predicted] ?? 0) + 1;
    }
  }
  return {
    requested: runs.length,
    valid: valid.length,
    failed: runs.length - valid.length,
    meanTypedPrecision: mean(valid.map((a) => a.score.typedMicro.precision)),
    meanTypedRecall: mean(valid.map((a) => a.score.typedMicro.recall)),
    meanTokens: mean(valid.map((a) => runs[a.attempt - 1].tokens)),
    meanElapsedMs: mean(valid.map((a) => runs[a.attempt - 1].elapsedMs)),
    frequency,
    attempts,
  };
}
async function live(suite, endpoint) {
  const start = performance.now();
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sources: suite.sources }),
      signal: AbortSignal.timeout(75000),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    return {
      relations: data.relations,
      tokens: data.tokens ?? null,
      elapsedMs: Math.round(performance.now() - start),
    };
  } catch (e) {
    return { failure: e.message, elapsedMs: Math.round(performance.now() - start) };
  }
}
async function main() {
  const { values: v } = parseArgs({
    options: {
      suite: { type: "string", default: "audit" },
      live: { type: "boolean" },
      replay: { type: "string" },
      out: { type: "string" },
    },
  });
  requireThat(Object.hasOwn(suites, v.suite), "Unknown suite");
  const suite = suites[v.suite];
  schema(suite);
  requireThat(
    Boolean(v.live) !== Boolean(v.replay),
    "Choose --replay FILE or --live (may incur charges)",
  );
  const sourceHash = hash(suite.sources);
  let runs, provenance;
  if (v.live) {
    const n = Number(process.env.EVAL_RUNS ?? 4);
    requireThat(Number.isInteger(n) && n >= 1 && n <= 100, "EVAL_RUNS must be 1..100");
    const endpoint = process.env.EVAL_ENDPOINT ?? "http://127.0.0.1:3000/api/relations";
    runs = [];
    provenance = {
      mode: "live",
      started: new Date().toISOString(),
      model: process.env.EVAL_MODEL ?? null,
      revision: process.env.EVAL_REVISION ?? null,
    };
    for (let i = 0; i < n; i++) {
      if (i) await new Promise((r) => setTimeout(r, 1500));
      runs.push(await live(suite, endpoint));
    }
  } else {
    const data = JSON.parse(await readFile(v.replay, "utf8"));
    requireThat(
      data.sourceHash === undefined || data.sourceHash === sourceHash,
      "Source hash mismatch",
    );
    runs = Array.isArray(data) ? data : (data.runs ?? [data]);
    provenance = {
      mode: "replay",
      inputHash: hash(data),
      sourceHashVerified: data.sourceHash === sourceHash,
    };
  }
  requireThat(Array.isArray(runs) && runs.length > 0, "No attempts");
  const summary = summarize(runs, suite);
  const result = {
    version: 2,
    suite: v.suite,
    sourceHash,
    labelHash: hash(suite.labels),
    provenance,
    runs,
    summary,
  };
  const text = JSON.stringify(result, null, 2) + "\n";
  if (v.out) await writeFile(v.out, text, { flag: "wx" });
  else process.stdout.write(text);
  if (summary.failed) process.exitCode = 2;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
