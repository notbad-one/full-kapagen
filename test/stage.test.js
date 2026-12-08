import assert from "node:assert/strict";
import { test } from "node:test";
import { emoteDimensions } from "../public/stage.js";

const frame = { width: 96, height: 96 };

test("wide emotes gain width while keeping the selected height", () => {
  assert.deepEqual(emoteDimensions(frame, 320, 80, 1920), { width: 384, height: 96 });
  assert.deepEqual(emoteDimensions({ width: 64, height: 80 }, 108, 36, 1920), { width: 240, height: 80 });
});

test("extremely wide emotes fit the stage without changing their aspect ratio", () => {
  assert.deepEqual(emoteDimensions(frame, 800, 100, 400), { width: 400, height: 50 });
});

test("square and portrait emotes retain the configured frame", () => {
  assert.deepEqual(emoteDimensions(frame, 112, 112, 800), frame);
  assert.deepEqual(emoteDimensions(frame, 56, 112, 800), frame);
});
