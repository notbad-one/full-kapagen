import assert from "node:assert/strict";
import { test } from "node:test";
import { messageEmotes } from "../public/chat.js";
import { defaults, overlayUrl, settingsFromUrl } from "../public/config.js";

const base = { name: "PartyKirby", source: "seventv", overlay: false };
const modifier = { name: "Overlay", source: "seventv", overlay: true };
const catalog = new Map([[base.name, [base]], [modifier.name, [modifier]]]);
const parse = (body) => messageEmotes({ body, tags: {} }, catalog, ["seventv"]);

test("standalone modifier repeats remain separate emotes", () => {
  const emotes = parse("Overlay Overlay Overlay");
  assert.deepEqual(emotes, Array.from({ length: 3 }, () => ({ ...modifier, layers: [] })));
});

test("modifiers stack only when they follow a base emote", () => {
  const emotes = parse("PartyKirby Overlay Overlay text Overlay Overlay");
  assert.deepEqual(emotes, [
    { ...base, layers: [modifier, modifier] },
    { ...modifier, layers: [] },
    { ...modifier, layers: [] },
  ]);
});

test("emoji stays intact next to text, Twitch emotes and external emotes", () => {
  const body = "тест👩🏽‍💻KappaPartyKirby🇷🇺1️⃣🏳️‍🌈";
  const tags = { emotes: "25:8-12" };
  const emotes = messageEmotes({ body, tags }, catalog, ["emoji", "twitch", "seventv"]);
  assert.deepEqual(emotes.map(({ source, id }) => [source, id]), [
    ["emoji", "1f469-1f3fd-200d-1f4bb"],
    ["twitch", "25"],
    ["seventv", undefined],
    ["emoji", "1f1f7-1f1fa"],
    ["emoji", "31-20e3"],
    ["emoji", "1f3f3-fe0f-200d-1f308"],
  ]);
});

test("emoji preserves repeats and respects the source switch", () => {
  const message = { body: "© 123 ❤️❤️ ☺︎", tags: {} };
  assert.deepEqual(messageEmotes(message, catalog, ["emoji"]).map(({ id }) => id), ["2764", "2764"]);
  assert.deepEqual(messageEmotes(message, catalog, ["twitch"]), []);
});

test("legacy OBS URLs show emoji and new URLs preserve an opt-out", () => {
  assert.equal(settingsFromUrl("?channel=example&sources=twitch").emoji, true);
  const url = new URL(overlayUrl({ ...defaults, emoji: false }, "https://example.com"));
  assert.equal(settingsFromUrl(url.search).emoji, false);
});
