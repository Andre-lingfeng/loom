import test from "node:test";
import assert from "node:assert/strict";
import { readWebpage } from "./webpage.ts";
import { sourceAddress } from "../source-url.ts";

test("网页提取仅发送网址，片段标记留在本机，不能把标题或错误页当成正文", async (t) => {
  const sent: unknown[] = [];
  const replies = [
    Response.json({ title: "  观测数据  ", text: "  降雨量记录。 ", truncated: true }),
    new Response("<h1>不应显示的服务端错误</h1>", { status: 503 }),
    Response.json({ title: "只有标题" }),
    Response.json({ text: "  " }),
    Response.json({ error: "不应显示的原始错误" }, { status: 429 }),
  ];
  const url = "https://example.org/river?day=1#page=3";
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    assert.equal(path, "/api/ingest");
    sent.push(JSON.parse(String(init.body)));
    return replies.shift();
  });
  assert.deepEqual(await readWebpage(url), {
    url,
    title: "观测数据",
    text: "降雨量记录。",
    truncated: true,
  });
  assert.deepEqual(sent, [{ url: "https://example.org/river?day=1" }]);
  for (let i = 0; i < 3; i++) await assert.rejects(readWebpage(url), /网页提取暂时不可用/);
  await assert.rejects(readWebpage(url), /次数暂时用完/);
  for (const value of [
    "file:///tmp/paper",
    "data:text/plain,ok",
    "https://name:demo@example.org/",
    "无效地址",
  ])
    assert.throws(() => sourceAddress(value), /请填写/);
  assert.equal(sent.length, 5);
});
