import assert from "node:assert/strict";
import test from "node:test";
import { resolveVisionModel, resolveTextModel } from "./model.ts";

test("共享配置与个人配置隔离，跨服务地址不会自动复用文本密钥", () => {
  const env = process.env;
  try {
    process.env = {
      ...env,
      DEEPSEEK_API_KEY: "mock-only",
      DEEPSEEK_BASE_URL: "https://text.example.org/v1",
      VISION_BASE_URL: "https://vision.example.org/v1",
      VISION_MODEL: "vl",
      VISION_API_KEY: "",
    };
    assert.equal(resolveVisionModel({}), null);
    assert.equal(resolveTextModel({ apiKey: "incomplete" }), null);
    process.env.VISION_API_KEY = "mock-vision";
    assert.equal(resolveVisionModel({})?.apiKey, "mock-vision");
    assert.equal(resolveVisionModel({ apiKey: "incomplete" }), null);
    process.env.VISION_BASE_URL = "";
    process.env.VISION_API_KEY = "";
    assert.equal(resolveVisionModel({})?.apiKey, "mock-only");
    process.env.VISION_MODEL = "";
    assert.equal(resolveVisionModel({}), null);
    const personal = { baseUrl: "https://client.example.org/api", apiKey: "test-only", model: "m" };
    assert.deepEqual(resolveVisionModel(personal), { ...personal, shared: false });
    assert.deepEqual(resolveTextModel(personal), { ...personal, shared: false });
  } finally {
    process.env = env;
  }
});
