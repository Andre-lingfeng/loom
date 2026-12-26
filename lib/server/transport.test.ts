import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { Response } from "undici";
import {
  completionSettings,
  modelFetch,
  modelTarget,
  officialDeepSeek,
} from "./model-transport.ts";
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

test("官方模型可走服务端 HTTPS 代理，CONNECT 只包含官方域名和端口", async (t) => {
  const tunnels: string[] = [];
  const proxy = createServer();
  proxy.on("connect", (req, socket) => {
    tunnels.push([req.url, req.headers.authorization ?? ""].join("|"));
    // Stop at CONNECT so the test never sends a request to the public internet.
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  assert.ok(address && typeof address !== "string");
  const previous = { https_proxy: process.env.https_proxy, no_proxy: process.env.no_proxy };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    proxy.close();
    proxy.closeAllConnections();
  });
  process.env.https_proxy = "http://127.0.0.1:" + address.port;
  process.env.no_proxy = "";
  for (const shared of [false, true]) {
    await assert.rejects(
      modelFetch({ baseUrl: "https://api.deepseek.com/v1", shared }, "models", {
        headers: { authorization: "Bearer mock-secret" },
        signal: AbortSignal.timeout(1500),
      }),
    );
  }
  assert.deepEqual(tunnels, ["api.deepseek.com:443|", "api.deepseek.com:443|"]);
});

test("代理仅匹配官方 HTTPS 端点，不匹配相似域名、其他端口和自定义路径", () => {
  for (const suffix of ["", "/v1/", "/v1", ":443/"])
    assert.ok(
      officialDeepSeek(
        modelTarget({ baseUrl: "https://api.deepseek.com" + suffix, shared: false }),
      ),
    );
  for (const baseUrl of [
    "https://api.deepseek.com.example/v1",
    "https://api.deepseek.com:8443/v1",
    "https://api.deepseek.com/other",
    "https://example.org/v1",
    "http://api.deepseek.com/v1",
    "http://127.0.0.1:8080/v1",
  ])
    assert.equal(officialDeepSeek(modelTarget({ baseUrl, shared: true })), false);
});

test("only the configured official Flash model gets provider-specific output settings", () => {
  const model = "deepseek-flash";
  for (const base of ["https://api.deepseek.com", "https://api.deepseek.com/v1"]) {
    assert.deepEqual(completionSettings(base, model), { thinking: { type: "disabled" } });
    assert.deepEqual(completionSettings(base, "custom"), {});
  }
  assert.deepEqual(completionSettings("https://provider.example/v1", model), {});
  assert.deepEqual(completionSettings("https://api.deepseek.com/other", model), {});
});
