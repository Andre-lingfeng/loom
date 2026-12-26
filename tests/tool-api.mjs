// Start an isolated mock provider and the production server. No external
// requests, credentials or browser state are required for these checks.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

const host = "127.0.0.1";
const announced = [];
const planned = { id: "demo_call", numbers: [1, 2] };
const titles = ["市场调查", "通勤记录"];
const choose = { step: "choose", statement: "这趟班车耗时 54 分钟。", titles };
const excerpt = "这趟班车实际耗时 54 分钟。";
const review = { ...choose, step: "review", plan: planned, clips: [{ source: 2, text: excerpt }] };
const key = "mocked-service-only";
async function listen(server) {
  server.listen(0, host);
  await once(server, "listening");
  return server.address().port;
}
const fixture = createServer(async (req, res) => {
  let body = "";
  for await (const piece of req) body += piece;
  assert.equal(req.headers.authorization, "Bearer " + key);
  assert.equal(req.url, "/v1/chat/completions");
  const request = JSON.parse(body);
  announced.push(request);
  const call = announced.length;
  const selection = [1, 5].includes(call);
  const message = selection
    ? {
        content: null,
        tool_calls: [
          {
            type: "function",
            id: planned.id,
            function: {
              name: call === 5 ? "unregistered" : "read_sources",
              arguments: '{"numbers":[1,2]}',
            },
          },
        ],
      }
    : {
        content: JSON.stringify({
          verdict: "supported",
          reason: "通勤记录中有相同用时。",
          evidence: [{ source: call === 3 ? 1 : 2, quote: excerpt }],
        }),
      };
  const finish_reason = selection ? "tool_calls" : call === 4 ? "length" : "stop";
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ choices: [{ finish_reason, message }], usage: { total_tokens: 32 } }));
});
const upstream = await listen(fixture);
const temporary = createServer();
const port = await listen(temporary);
await new Promise((resolve) => temporary.close(resolve));
const base = "http://" + host + ":" + port;
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", host, "-p", String(port)],
  {
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      DEEPSEEK_API_KEY: key,
      DEEPSEEK_BASE_URL: "http://" + host + ":" + upstream + "/v1",
      DEEPSEEK_MODEL: "mock",
      DEMO_QUOTA_PER_IP: "5",
      DEMO_QUOTA_GLOBAL: "5",
      DEMO_TOKEN_BUDGET: "500",
    },
    stdio: ["ignore", "ignore", "inherit"],
  },
);
async function quota() {
  const data = await (
    await fetch(base + "/api/health", { signal: AbortSignal.timeout(2000) })
  ).json();
  return data.quota.used;
}
async function request(data, status) {
  const res = await fetch(base + "/api/evidence", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(8000),
  });
  assert.equal(res.status, status);
  assert.match(res.headers.get("cache-control"), /no-store/);
  const result = await res.json();
  assert.ok(!JSON.stringify(result).includes(key));
  if (!res.ok) assert.ok(!JSON.stringify(result).includes(excerpt));
  return result;
}
try {
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("本地测试服务启动失败");
    if ((await quota().catch(() => null)) === 0) break;
    await delay(120);
  }
  assert.equal(await quota(), 0);
  for (const bad of [
    { ...choose, history: ["私密笔记"] },
    { ...choose, clips: [] },
    { ...choose, titles: ["abc".repeat(40000)] },
    { ...choose, apiKey: "test-only" },
    { ...review, plan: { ...planned, numbers: [1] } },
    { ...review, clips: [{ source: 5, text: excerpt }] },
    { ...review, clips: [] },
  ])
    await request(bad, 400);
  assert.equal(announced.length, 0);
  assert.deepEqual((await request(choose, 200)).plan, planned);
  assert.equal(announced[0].tools[0].function.name, "read_sources");
  assert.equal(announced[0].messages.length, 2);
  assert.deepEqual(JSON.parse(announced[0].messages[1].content), {
    statement: choose.statement,
    catalog: titles.map((title, i) => ({ source: i + 1, title })),
  });
  assert.ok(!JSON.stringify(announced[0]).includes(excerpt));
  assert.equal(await quota(), 32);
  assert.equal((await request(review, 200)).check.evidence[0].source, 2);
  const { messages } = announced[1];
  assert.equal(messages[2].tool_calls[0].id, messages[3].tool_call_id);
  assert.equal(messages[3].role, "tool");
  assert.deepEqual(JSON.parse(messages[3].content), review.clips);
  await request(review, 422); // read denied by the user
  await request(review, 422); // truncated output
  await request(choose, 422); // unregistered function
  await request(choose, 429); // per-call quota, including rejected completions
  assert.equal(announced.length, 5);
  assert.equal(await quota(), 160);
  console.log(
    "PASS 7 malformed requests stopped before provider, 5 upstream calls accounted, 1 quota refusal",
  );
} finally {
  server.kill("SIGTERM");
  fixture.closeAllConnections();
  fixture.close();
}
