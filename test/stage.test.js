import assert from "node:assert/strict";
import { test } from "node:test";
import { defaults, effects, normalizeSettings, overlayUrl, settingsFromUrl } from "../public/config.js";
import { emoteDimensions } from "../public/stage.js";

const frame = { width: 96, height: 96 };

test("the OBS link preserves the merge checkbox for every effect", () => {
  for (const effect of effects) {
    for (const merge of [false, true]) {
      const settings = normalizeSettings({ ...defaults, effect, merge, channel: "example", size: 72, duration: 6 });
      const url = new URL(overlayUrl(settings, "https://example.com"));
      assert.deepEqual(settingsFromUrl(url.search), settings);
    }
  }
});

test("older merge presets migrate to burst with merging enabled", () => {
  const saved = normalizeSettings({ effect: "merge" });
  assert.equal(saved.effect, "burst");
  assert.equal(saved.merge, true);
  assert.deepEqual(settingsFromUrl("?effect=merge"), saved);
  assert.equal(settingsFromUrl("?effect=rain").merge, false);
});

test("wide emotes gain width while keeping the selected height", () => {
  assert.deepEqual(emoteDimensions(frame, 320, 80, 1920), { width: 384, height: 96, maxWidth: 384 });
  assert.deepEqual(emoteDimensions({ width: 64, height: 80 }, 108, 36, 1920), { width: 240, height: 80, maxWidth: 320 });
});

test("extremely wide emotes scale uniformly to a limit based on the configured size and stage width", () => {
  assert.deepEqual(emoteDimensions(frame, 800, 100, 1920), { width: 384, height: 48, maxWidth: 384 });
  assert.deepEqual(emoteDimensions(frame, 800, 100, 400), { width: 100, height: 12.5, maxWidth: 100 });
});

test("square and portrait emotes retain the configured frame", () => {
  const largeFrame = { width: 200, height: 200 };
  assert.deepEqual(emoteDimensions(largeFrame, 112, 112, 400), { ...largeFrame, maxWidth: 200 });
  assert.deepEqual(emoteDimensions(largeFrame, 56, 112, 400), { ...largeFrame, maxWidth: 200 });
});

test("the configured frame itself scales down if it exceeds the stage width", () => {
  assert.deepEqual(emoteDimensions(frame, 112, 112, 48), { width: 48, height: 48, maxWidth: 48 });
});
