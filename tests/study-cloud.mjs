// Run after a production build with Node 22. Both servers listen on loopback.
// No personal key, provider traffic or changes to the running preview are needed.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { cloudInput, parseCloud } from "../lib/kb/study-cloud.ts";

const key = "mock-shared-model-key";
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
  const { model, messages } = JSON.parse(text);
  calls.push({ url: req.url, token: req.headers.authorization, model, messages });
  // A length-truncated reply can still contain a parseable prefix. Discard it and
  // account for both upstream attempts, even if the first JSON object parses.
  if (calls.length === 1) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      choices: [{finish_reason:"length",message:{content:'{"relations":[]}'}}],
      usage:{total_tokens:8},
    }));
    return;
  }
  const scope = calls.length === 2 ? "different" : "same";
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
          verdict:"supported",reason:"时长减少",evidence:[{source:1,quote:calls.length===7?"不在原文里的话":"平均节省两分钟"}],
        })
    : messages[0].content.includes("研究简报")
      ? "【主要发现】两组耗时不同 [1][2]。【适用范围】任务需要核对 [1]。【待核对】补充样本信息 [2]。"
      : "【库中依据】两份记录的耗时方向不同 [1][2]。【库外补充】无";
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      choices: [{ message: { role: "assistant", content } }],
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
      DEEPSEEK_API_KEY: key,
      DEEPSEEK_MODEL: "test-model",
      DEEPSEEK_BASE_URL: "http://127.0.0.1:" + mockPort + "/v1",
      DEMO_QUOTA_PER_IP: "6",
      DEMO_QUOTA_GLOBAL: "6",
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
async function run(task, status = 200) {
  const input = cloudInput(task, docs, "完成时长有什么变化？");
  const response = await fetch(root + (task === "relations" ? "/api/relations" : "/api/generate"), {
    method: "POST",
    body: JSON.stringify(input),
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, status);
  const data = await response.json();
  assert.ok(!JSON.stringify(data).includes(key));
  if (status === 200) {
    if (calls.length === 2) assert.equal(data.tokens,20);
    return parseCloud(task, input, data);
  }
  return data;
}
try {
  const before = await health();
  assert.equal(before.features.cloud.relations, true);
  assert.equal(before.features.cloud.generate, true);
  assert.ok(!JSON.stringify(before).includes(key));
  const first = await run("relations");
  assert.equal(first.pairs[0].kind, "related");
  assert.equal(first.pairs[0].scope.task, "different");
  assert.equal((await health()).quota.used, 20);
  const conflict = (await run("relations")).pairs[0];
  assert.equal(conflict.kind, "contradicts");
  assert.deepEqual(conflict.evidence, ["平均节省两分钟", "平均多用五分钟"]);
  assert.match((await run("answer")).grounded, /\[1\]\[2\]/);
  assert.equal((await run("studyBrief")).sections.length, 3);
  const check = async (question, sources, status) => {
    const response = await fetch(root + "/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({task:"checkClaim",question,sources,notes:["私人备注"],history:[{role:"user",text:"私人历史"}]}),
    });
    assert.equal(response.status,status);
    return response.json();
  };
  const parts=cloudInput("answer",docs.slice(0,1),"test").sources;
  await check("",parts,400);
  await check("检查",Array(9).fill(parts[0]),400);
  await check("检查",[{...parts[0],text:"文".repeat(901)}],400);
  const result=await check("平均节省两分钟",parts,200);
  assert.equal(result.check.verdict,"supported");
  assert.equal(result.check.evidence[0].quote,"平均节省两分钟");
  assert.doesNotMatch(JSON.stringify(calls[5].messages),/私人备注|私人历史|多用五分钟/);
  assert.doesNotMatch(JSON.stringify(await check("不在原文里的话",parts,422)),/不在原文里的话/);
  assert.match((await run("answer", 429)).error, /额度/);
  assert.equal(calls.length, 7);
  assert.equal((await health()).quota.used, 80);
  for (const call of calls) {
    assert.equal(call.url, "/v1/chat/completions");
    assert.equal(call.model, "test-model");
    assert.equal(call.token, "Bearer " + key);
    assert.doesNotMatch(JSON.stringify(call.messages), /个人记录|alpha|beta/);
  }
  console.log("通过 · 共享模型、条件核对、冲突双引、问答、研究简报、单句核查与错引拒绝、用量与限额");
} finally {
  next.kill("SIGTERM");
  mock.close();
  mock.closeAllConnections();
}
