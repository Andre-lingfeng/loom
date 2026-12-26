// Run after a production build with Node 22. Both servers listen on loopback.
// No personal key, provider traffic or changes to the running preview are needed.
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { cloudInput, parseCloud } from "../lib/kb/study-cloud.ts";

const key = "mock-shared-model-key";
const reader = "metrics-test-only";
const calls = [];
const docs = [
  { id: "alpha", title: "记录 A", text: "参与者完成任务平均节省两分钟。", intent: "个人记录" },
  { id: "beta", title: "记录 B", text: "参与者完成任务平均多用五分钟。", intent: "另一份个人记录" },
];
async function bind(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}
const mock = createServer(async (req, res) => {
  let text = "";
  for await (const chunk of req) text += chunk;
  const { model, messages, temperature } = JSON.parse(text);
  calls.push({ url: req.url, token: req.headers.authorization, model, messages, temperature });
  if (Array.isArray(messages[0].content)) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      choices: [{
        finish_reason: calls.length === 12 ? "length" : "stop",
        message: { content: [{ text: "复检记录 L17 不合格 12 件" }] },
      }],
      usage: { total_tokens: 19 },
    }));
    return;
  }
  // A length-truncated reply can still contain a parseable prefix. Discard it and
  // account for both upstream attempts, even if the first JSON object parses.
  if (calls.length === 1) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        choices: [{ finish_reason: "length", message: { content: '{"relations":[]}' } }],
        usage: { total_tokens: 8 },
      }),
    );
    return;
  }
  const scope = calls.length === 2 ? "different" : "same";
  const question = messages[1].content;
  const content = messages[0].content.includes("知识图谱构建器")
    ? JSON.stringify({
        relations: [
          {
            a: "doc-1",
            b: "doc-2",
            kind: "contradicts",
            strength: 0.8,
            reason: "耗时变化方向相反",
            population: "same",
            task: scope,
            metric: "same",
            period: "same",
            quoteA: "平均节省两分钟",
            quoteB: "平均多用五分钟",
          },
        ],
      })
    : messages[0].content.includes("核查单句结论")
      ? JSON.stringify({
          verdict: "supported",
          reason: "时长减少",
          evidence: [
            { source: 1, quote: calls.length === 7 ? "不在原文里的话" : "平均节省两分钟" },
          ],
        })
      : messages[0].content.includes("研究简报")
        ? "【主要发现】两组耗时不同 [1][2]。【适用范围】任务需要核对 [1]。【待核对】补充样本信息 [2]。"
        : question.includes("缺少数据")
          ? "【库中依据】无【库外补充】缺实测"
          : question.includes("错编号")
            ? "【库中依据】内容不符 [3]。【库外补充】无"
            : "【库中依据】两份记录的耗时方向不同 [1][2]。【库外补充】建议取 4 个周末日，计算 95% 置信区间。";
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      choices: [
        {
          finish_reason: question.includes("回答截断") ? "length" : "stop",
          message: { role: "assistant", content },
        },
      ],
      usage: { total_tokens: 12 },
    }),
  );
});
const mockPort = await bind(mock);
const temp = createServer();
const port = await bind(temp);
await new Promise((resolve) => temp.close(resolve));
const root = "http://127.0.0.1:" + port;
const next = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)],
  {
    env: {
      ...process.env,
      METRICS_TOKEN: reader,
      DEEPSEEK_API_KEY: key,
      DEEPSEEK_MODEL: "test-model",
      DEEPSEEK_BASE_URL: "http://127.0.0.1:" + mockPort + "/v1",
      VISION_BASE_URL: "",
      VISION_MODEL: "test-model",
      VISION_API_KEY: "",
      DEMO_QUOTA_PER_IP: "12",
      DEMO_QUOTA_GLOBAL: "12",
    },
    stdio: ["ignore", "ignore", "inherit"],
  },
);
async function health() {
  for (let i = 0; i < 100; i++) {
    if (next.exitCode !== null) throw new Error("测试服务没有启动，请先构建");
    try {
      const res = await fetch(root + "/api/health", { signal: AbortSignal.timeout(2000) });
      if (res.ok) return await res.json();
    } catch {}
    await sleep(150);
  }
  throw new Error("测试服务超时");
}
async function run(task, status = 200, selected = docs, question = "完成时长有什么变化？") {
  const input = cloudInput(task, selected, question);
  const response = await fetch(root + (task === "relations" ? "/api/relations" : "/api/generate"), {
    method: "POST",
    body: JSON.stringify(input),
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, status);
  const data = await response.json();
  assert.ok(!JSON.stringify(data).includes(key));
  assert.doesNotMatch(JSON.stringify(data), /4 个周末日|95%|置信区间/);
  if (status === 200) {
    if (calls.length === 2) assert.equal(data.tokens, 20);
    return parseCloud(task, input, data);
  }
  return data;
}
try {
  const before = await health();
  assert.ok(before.release===null || /^[0-9a-f]{40}$/.test(before.release));
  const monitor = root + "/api/metrics";
  for (const url of [monitor, monitor + "?token=" + reader]) {
    const res = await fetch(url);
    assert.equal(res.status, 401);
    assert.match(res.headers.get("cache-control"), /no-store/);
  }
  const snapshot = await fetch(monitor, { headers: { Authorization: "Bearer " + reader } });
  assert.equal(snapshot.status, 200);
  assert.match(snapshot.headers.get("cache-control"), /no-store/);
  assert.ok(!JSON.stringify(await snapshot.json()).includes(reader));
  assert.equal(before.features.cloud.relations, true);
  assert.equal(before.features.cloud.generate, true);
  assert.ok(!JSON.stringify(before).includes(key));
  const tooMany = await fetch(root + "/api/relations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      sources: Array.from({ length: 25 }, (_, i) => ({ ...docs[0], id: String(i) })),
    }),
  });
  assert.equal(tooMany.status, 400);
  assert.equal(calls.length, 0);
  const valid = cloudInput("answer", docs, "核对版本");
  for (const invalid of [
    {}, { ...valid, question: 123 }, { ...valid, task: "unknown" },
    { ...valid, apiKey: 102 }, { ...valid, notes: [null] },
    { ...valid, history: [{ role:"system",text:"备注" }] },
    { ...valid, sources:Array(9).fill(valid.sources[0]) },
    { ...valid, sources:[null] },
  ]) {
    const rejected=await fetch(root+"/api/generate", {
      method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(invalid)
    });
    assert.equal(rejected.status,400);
  }
  assert.equal(calls.length, 0);
  assert.equal((await health()).quota.used,0);
  const image = "data:image/jpeg;base64," +
    readFileSync(new URL("../evals/records/vision/sent.jpg", import.meta.url)).toString("base64");
  const vision = async (input, status) => {
    const res = await fetch(root + "/api/vision", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
    });
    assert.equal(res.status, status);
    const result = await res.json();
    assert.ok(!JSON.stringify(result).includes(key));
    return result;
  };
  for (const invalid of [
    null, [], { image: 3 }, { image, apiKey: {} }, { image, baseUrl: [] }, { image, model: null },
    { image: image.slice(0, -4) }, { image: image.replace("jpeg", "png") }, { image: image + "####" },
  ]) await vision(invalid, 400);
  assert.equal(calls.length, 0);
  assert.equal((await health()).quota.used, 0);
  const first = await run("relations");
  assert.equal(first.pairs[0].kind, "related");
  assert.equal(first.pairs[0].scope.task, "different");
  assert.equal((await health()).quota.used, 20);
  const conflict = (await run("relations", 200, [...docs].reverse())).pairs[0];
  assert.deepEqual(calls[0].messages, calls[2].messages);
  assert.equal(calls[0].temperature, 0);
  assert.deepEqual([conflict.left, conflict.right], [1, 0]);
  assert.equal(conflict.kind, "contradicts");
  assert.deepEqual(conflict.evidence, ["平均节省两分钟", "平均多用五分钟"]);
  assert.match((await run("answer")).grounded, /\[1\]\[2\]/);
  assert.equal((await run("studyBrief")).sections.length, 3);
  const check = async (question, sources, status) => {
    const response = await fetch(root + "/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        task: "checkClaim",
        question,
        sources,
        notes: ["私人备注"],
        history: [{ role: "user", text: "私人历史" }],
      }),
    });
    assert.equal(response.status, status);
    return response.json();
  };
  const parts = cloudInput("answer", docs.slice(0, 1), "test").sources;
  await check("", parts, 400);
  await check("检查", Array(9).fill(parts[0]), 400);
  await check("检查", [{ ...parts[0], text: "文".repeat(901) }], 400);
  const result = await check("平均节省两分钟", parts, 200);
  assert.equal(result.check.verdict, "supported");
  assert.equal(result.check.evidence[0].quote, "平均节省两分钟");
  assert.doesNotMatch(JSON.stringify(calls[5].messages), /私人备注|私人历史|多用五分钟/);
  assert.doesNotMatch(JSON.stringify(await check("不在原文里的话", parts, 422)), /不在原文里的话/);
  const missing = await run("answer", 200, docs, "缺少数据");
  assert.equal(missing.grounded, "");
  assert.match(missing.extra, /实测记录/);
  await run("answer", 422, docs, "错编号");
  await run("answer", 422, docs, "回答截断");
  await run("studyBrief", 422, docs, "回答截断");

  assert.equal(calls.length, 11);
  assert.equal((await health()).quota.used, 128);
  const truncated = await vision({ image }, 422);
  assert.match(truncated.error, /未完整/);
  assert.ok(!truncated.text);
  const transcript = await vision({ image }, 200);
  assert.equal(transcript.text, "复检记录 L17 不合格 12 件");
  assert.equal(transcript.tokens, 19);
  assert.equal(calls[12].messages[0].content[1].image_url.url, image);
  assert.match((await run("answer", 429)).error, /额度/);
  assert.equal(calls.length, 13);
  assert.equal((await health()).quota.used, 166);
  for (const call of calls) {
    assert.equal(call.url, "/v1/chat/completions");
    assert.equal(call.model, "test-model");
    assert.equal(call.token, "Bearer " + key);
    assert.doesNotMatch(JSON.stringify(call.messages), /个人记录|alpha|beta/);
  }
  console.log("通过 · 共享模型、顺序与双引、证据缺口、错引和截断拒绝、简报、单句核查、图片格式与截断、用量与限额");
} finally {
  next.kill("SIGTERM");
  mock.close();
  mock.closeAllConnections();
}
