import assert from "node:assert/strict";
import { test } from "node:test";
import { defaults, effects, normalizeSettings, overlayUrl, settingsFromUrl } from "../public/config.js";
import { createStage, emoteDimensions } from "../public/stage.js";

const frame = { width: 96, height: 96 };

test("the OBS link preserves the merge checkbox for every effect", () => {
  for (const effect of effects) {
    for (const merge of [false, true]) {
      const settings = normalizeSettings({
        ...defaults, effect, merge, channel: "example", size: 72, duration: 6, mergeMaxSize: 480, mergeAbsorbAtLimit: merge,
      });
      const url = new URL(overlayUrl(settings, "https://example.com"));
      assert.deepEqual([...url.searchParams.keys()], ["config"]);
      assert.match(url.searchParams.get("config"), /^[A-Za-z0-9_-]+$/);
      assert.deepEqual(settingsFromUrl(url.search), settings);
    }
  }
});

test("the merge size limit is optional and constrained to the reference frame size", () => {
  assert.equal(settingsFromUrl("?merge=1").mergeMaxSize, null);
  assert.equal(settingsFromUrl("?merge=1&mergeMaxSize=440").mergeMaxSize, 440);
  assert.equal(settingsFromUrl("?merge=1&mergeMaxSize=440").mergeAbsorbAtLimit, false);
  assert.equal(normalizeSettings({ mergeMaxSize: 2500 }).mergeMaxSize, 1920);
});

test("legacy DonationAlerts links keep their settings when converted to Base64URL", () => {
  const legacy = new URLSearchParams({
    channel: "example", effect: "da", size: "100", duration: "6.5", limit: "16", sources: "twitch,seventv", merge: "1",
    physics: JSON.stringify({
      emote: { size: { width: 100, height: 75, frameless: false }, customImages: ["https://example.com/смайл.webp"] },
      gravity: { x: 0.2, y: 1 }, animation: { type: "shrink", duration: 6500 }, snowify: { enabled: true },
    }),
  });
  const settings = settingsFromUrl(legacy);
  assert.equal(settings.channel, "example");
  assert.deepEqual(settings.providers, ["twitch", "seventv"]);
  assert.equal(settings.merge, true);
  assert.equal(settings.physics.animation.type, "shrink");
  const url = new URL(overlayUrl(settings, "https://example.com"));
  assert.deepEqual(settingsFromUrl(url.search), settings);
  legacy.set("physics", JSON.stringify(settings.physics));
  assert(url.search.length < legacy.toString().length);
});

test("malformed Base64URL config falls back to the legacy query or defaults", () => {
  for (const config of ["?", "a", btoa("null"), btoa("[]"), btoa("\u00ff")]) {
    const query = new URLSearchParams({ config, channel: "example", effect: "rain" });
    assert.deepEqual(settingsFromUrl(query), normalizeSettings({ channel: "example", effect: "rain" }));
    assert.deepEqual(settingsFromUrl(new URLSearchParams({ config })), defaults);
  }
});

test("older merge presets migrate to burst with merging enabled", () => {
  const saved = normalizeSettings({ effect: "merge" });
  assert.equal(saved.effect, "burst");
  assert.equal(saved.merge, true);
  assert.deepEqual(settingsFromUrl("?effect=merge"), saved);
  assert.equal(settingsFromUrl("?effect=rain").merge, false);
});

test("OBS links preserve emote sizes above 240 px for regular and DonationAlerts effects", () => {
  const normal = normalizeSettings({ effect: "rain", size: 540 });
  const da = normalizeSettings({ effect: "da", physics: { emote: { size: { width: 720, height: 480 } } } });
  for (const settings of [normal, da]) {
    const url = new URL(overlayUrl(settings, "https://example.com"));
    assert.deepEqual(settingsFromUrl(url.search), settings);
  }
  assert.equal(normal.size, 540);
  assert.equal(da.size, 720);
  assert.equal(da.physics.emote.size.height, 480);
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

test("OBS-sized stages keep initial overlaps separate and animate growth after a visible collision", (t) => {
  const root = {
    children: [], clientWidth: 1000, clientHeight: 600,
    append(node) { this.children.push(node); },
  };
  let draw;
  const fakes = {
    matchMedia: () => ({ matches: false }),
    Image: class {
      complete = true;
      naturalWidth = 96;
      naturalHeight = 96;
    },
    document: {
      createElement: () => ({
        style: { setProperty() {} },
        append(image) { this.firstElementChild = image; },
        getAnimations: () => [],
        remove() { root.children.splice(root.children.indexOf(this), 1); },
      }),
    },
    requestAnimationFrame(callback) { draw = callback; return 1; },
    cancelAnimationFrame() {},
  };
  for (const [name, value] of Object.entries(fakes)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  }
  let samples = [];
  t.mock.method(Math, "random", () => samples.shift() ?? 0.5);

  const stage = createStage(root);
  const emote = { name: "Test", url: "https://example.test/emote.png" };
  const position = ({ style }) => {
    const [, x, y] = /translate3d\(([\d.-]+)px, ([\d.-]+)px,/.exec(style.transform);
    return { x: Number(x), y: Number(y) };
  };
  const inFrame = (node) => {
    const { y } = position(node);
    return y >= 0 && y < root.clientHeight && node.style.opacity >= 0.1;
  };
  const physics = {
    emote: {
      size: { width: 96, height: 96, frameless: false },
      position: { x: { base: 0, deviation: 0.25 }, y: { base: 0, deviation: 0 } },
      angle: { base: 0, deviation: 0 }, frictionAir: { base: 0, deviation: 0 },
    },
    gravity: { x: 0, y: 0 }, force: { angle: 0, module: 0.04, angularDeviation: 0 },
  };
  for (const [width, height] of [[800, 600], [2000, 900]]) {
    root.clientWidth = width;
    root.clientHeight = height;
    const initialSize = 96 * Math.min(width / 1920, height / 1080);

    stage.emit([emote, emote], normalizeSettings({ effect: "rain", merge: true }));
    let now = performance.now();
    const tick = () => { draw(now += 8); };
    for (let frame = 0; frame < 140; frame++) tick();
    assert.equal(root.children.length, 2, "overlapping emotes that enter on the same path");
    assert(root.children.every(inFrame));
    assert(root.children.every(({ style }) => parseFloat(style.width) === initialSize));
    stage.clear();

    for (const effect of ["rain", "float", "burst", "da"]) {
      samples = effect === "burst" ? [0.375, 1, 0.5, 0.65, 0.625, 0, 0.5, 0.65]
        : effect === "da" ? [0.5, 0.25, 0.2, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.75, 0.8]
        : [0.375, 1, 0.5, 0.625, 0, 0.5];
      stage.emit([emote, emote], normalizeSettings({
        effect, merge: true, size: 96, duration: 4, physics,
      }));
      now = performance.now();
      let seenApart = false;
      for (let frame = 0; frame < 480 && root.children.length === 2; frame++) {
        tick();
        if (root.children.length === 2 && root.children.every(inFrame)) {
          const [a, b] = root.children.map(position);
          seenApart ||= Math.abs(a.x - b.x) > initialSize * 1.1;
        }
      }
      assert(seenApart, effect);
      assert.equal(root.children.length, 1, effect);
      const readSize = () => parseFloat(root.children[0].style.width);
      assert(readSize() < initialSize * Math.sqrt(2), effect);
      for (let frame = 0; frame < 25; frame++) tick();
      assert(Math.abs(readSize() - initialSize * Math.sqrt(2)) < 1e-8, effect);
      stage.clear();
    }
  }

  root.clientWidth = 800;
  root.clientHeight = 600;
  const limitedSize = 100 * (800 / 1920);
  const cases = [
    { max: null, sizes: [40 * Math.sqrt(3)] },
    { max: 100, sizes: [40, limitedSize] },
    { max: 90, sizes: [40, 40, 40] },
    { max: 100, absorb: true, sizes: [limitedSize] },
    { max: 90, absorb: true, sizes: [40] },
  ];
  for (const { max, absorb = false, sizes } of cases) {
    const left = [0.5, 0.25, 0.2, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    const middle = [0.5, 0.75, 0.8, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    const right = [0.5, 1, 0.99, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    samples = absorb ? [...right, ...left, ...middle] : [...left, ...middle, ...right];
    stage.emit([emote, emote, emote], normalizeSettings({
      effect: "da", merge: true, mergeMaxSize: max, mergeAbsorbAtLimit: absorb, size: 96, duration: 4,
      physics: { ...physics, animation: { type: "grow" } },
    }));
    const leftNode = root.children[absorb ? 1 : 0];
    let now = performance.now();
    for (let frame = 0; frame < 250; frame++) draw(now += 8);
    const actual = root.children.map(({ style }) => parseFloat(style.width)).sort((a, b) => a - b);
    assert.equal(actual.length, sizes.length, `size limit ${max}, absorb=${absorb}`);
    actual.forEach((value, index) => assert(Math.abs(value - sizes[index]) < 1e-8, `size limit ${max}, absorb=${absorb}`));
    if (max === 100) {
      const merged = root.children.find(({ style }) => parseFloat(style.width) > 40);
      assert.equal(merged, leftNode);
      for (let frame = 0; frame < 220; frame++) draw(now += 8);
      assert(merged.style.opacity < 1);
      assert.match(merged.style.transform, /scale\(1\)$/);
    }
    stage.clear();
  }
});
