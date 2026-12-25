import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { Response } from "undici";
import { modelFetch, modelTarget } from "./model-transport.ts";
import { assertPublicUrl, readLimitedText } from "./ssrf.ts";

test("外部模型使用公开的 HTTPS 地址，文档链接不接受账号，只有服务端显式配置允许本地模型", () => {
  assert.equal(
    modelTarget({ baseUrl: "https://provider.example/v1/", shared: false }),
    "https://provider.example/v1",
  );
  for (const baseUrl of [
    "http://provider.example/model",
    "https://user:token@example.org/v1",
    "https://localhost/v1",
    "https://example.org/v1?key=oops",
  ]) {
    assert.throws(() => modelTarget({ baseUrl, shared: false }));
  }
  assert.equal(
    modelTarget({ baseUrl: "http://localhost:8888/v1", shared: true }),
    "http://localhost:8888/v1",
  );
  assert.equal(assertPublicUrl("https://example.org/research").pathname, "/research");
  assert.throws(() => assertPublicUrl("http://user:password@example.org/"));
});
test("模型授权不会跟随重定向转发，使用本机模拟服务", async () => {
  const paths: string[] = [];
  const server = createServer((req, res) => {
    paths.push(req.url!);
    res.writeHead(307, { location: "/new-path" });
    res.end();
  }).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await assert.rejects(
      modelFetch(
        { baseUrl: "http://127.0.0.1:" + address.port + "/v1", shared: true },
        "chat/completions",
        {
          method: "POST",
          body: "{}",
          headers: { authorization: "Bearer mock-token" },
          signal: AbortSignal.timeout(3000),
        },
      ),
    );
    assert.deepEqual(paths, ["/v1/chat/completions"]);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
test("网页字节数按实际读取统计，超出预算时拒绝保存不完整网页", async () => {
  const text = "研究记录";
  assert.equal(await readLimitedText(new Response(text), 12), text);
  await assert.rejects(readLimitedText(new Response(text), 11), /网页过大/);
});
