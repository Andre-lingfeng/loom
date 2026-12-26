import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MAX_IMAGE_CHARS, readVision } from "./vision-request.ts";

test("Vision accepts the browser JPEG and source PNG and rejects cross-labelled images", () => {
  for (const [file, type] of [["sent.jpg", "jpeg"], ["input.png", "png"]]) {
    const bytes = readFileSync(new URL("../../evals/records/vision/" + file, import.meta.url));
    const image = "data:image/" + type + ";base64," + bytes.toString("base64");
    assert.deepEqual(readVision({ image, extra: "omit", model: "test" }), { image, model: "test" });
    assert.equal(readVision({ image: image.slice(0, -4) }), 400);
    assert.equal(readVision({ image: image.replace(type, "webp") }), 400);
    assert.equal(readVision({ image, model: false }), 400);
  }
});

test("Vision rejects malformed or oversized inputs without model access", () => {
  for (const input of [null, [], {}, { image: [] }, { image: "not an image" }]) {
    assert.equal(readVision(input), 400);
  }
  assert.equal(readVision({ image: "x".repeat(MAX_IMAGE_CHARS + 1) }), 413);
});
