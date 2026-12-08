import assert from "node:assert/strict";
import { test } from "node:test";
import { messageEmotes } from "../public/chat.js";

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
