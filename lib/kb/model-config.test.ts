import assert from "node:assert/strict";
import test from "node:test";
import { EMPTY_CONFIG, saveConfig, clearConfig, loadConfig } from "./llm.ts";
import { changeConfig, needsVisionKey, resolveVision, isConfigured } from "./model-config.ts";

test("切换主服务或视觉服务时清空旧密钥。不同地址不隐式复用", () => {
  const saved = { ...EMPTY_CONFIG, apiKey: "fake-text-token", model: "alpha" };
  assert.equal(resolveVision(saved).apiKey, saved.apiKey);
  assert.equal(isConfigured({ ...saved, model: "  " }), false);
  const alt = changeConfig(saved, {
    visionBaseUrl: "https://vision.example.org/v1",
    visionModel: "beta",
  });
  assert.ok(needsVisionKey(alt));
  assert.equal(resolveVision(alt).apiKey, "");
  const withKey = changeConfig(alt, { visionApiKey: "fake-vision-token" });
  assert.equal(resolveVision(withKey).apiKey, "fake-vision-token");
  const edited = changeConfig(withKey, { baseUrl: "https://text.example.org/v1" });
  assert.equal(edited.apiKey, "");
  assert.equal(edited.visionApiKey, "fake-vision-token");
  assert.equal(changeConfig(edited, { visionBaseUrl: "" }).visionApiKey, "");
  assert.equal(
    changeConfig(saved, { baseUrl: saved.baseUrl + "/chat/completions/" }).apiKey,
    saved.apiKey,
  );
});
test("本地设置需读回验证，权限失败时不报告保存或清除成功", () => {
  let stored: string | null = null;
  let writable = false;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: () => stored,
      setItem: (_k: string, v: string) => {
        if (writable) stored = v;
      },
      removeItem: () => {
        if (!writable) throw Error("blocked");
        stored = null;
      },
    },
  });
  const config = { ...EMPTY_CONFIG, apiKey: "test-only" };
  assert.equal(saveConfig(config), false);
  writable = true;
  assert.ok(saveConfig(config));
  assert.deepEqual(loadConfig(), config);
  writable = false;
  assert.equal(clearConfig(), false);
  assert.deepEqual(loadConfig(), config);
  writable = true;
  assert.ok(clearConfig());
  assert.deepEqual(loadConfig(), EMPTY_CONFIG);
});
