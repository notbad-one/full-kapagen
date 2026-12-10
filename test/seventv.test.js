import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";
import { subscribeToChat } from "../public/chat.js";
import { defaults } from "../public/config.js";
import { applySevenUpdate, sevenEmote } from "../public/seventv.js";

const globalId = "01JH0VF0VXCK1WM83GC8WFMCDR";
const channelId = "01JBFJ7JMP7ND89794FJBV34JV";
const nextSetId = "01JGJCANV798N56YAYBXG2M06P";
const userId = "01FE9DRF000009TR6M9N941CYW";
const item = { id: "01F6MZGCNG000255K4X1K7NTHR", name: "NEW", flags: 1 };
const renamed = { ...item, name: "RENAMED" };
const field = (value) => ({ key: "emotes", value });

test("whole-set changes request a fresh snapshot", () => {
  const catalog = { channel: { setId: channelId, items: [sevenEmote(item)] } };
  assert.equal(applySevenUpdate(catalog, { id: channelId, updated: [field([renamed])] }), "refresh");
  assert.deepEqual(catalog.channel.items, [sevenEmote(item)]);
});

test("Twitch chat sees live 7TV additions, aliases, removals and set switches", async (t) => {
  const streams = [];
  let twitch;
  let holdNextRefresh = false;
  let finishRefresh;
  let activeSet = channelId;
  const requests = [];
  const seen = [];

  class TwitchSocket extends EventTarget {
    constructor() {
      super();
      twitch = this;
    }

    close() {}

    message(data) { this.dispatchEvent(new MessageEvent("message", { data })); }
  }

  class SevenStream extends EventTarget {
    constructor(url) {
      super();
      this.url = url;
      streams.push(this);
    }

    close() { this.closed = true; }

    send(type, body) {
      this.dispatchEvent(new MessageEvent("dispatch", { data: JSON.stringify({ type, body }) }));
    }
  }

  const original = Object.getOwnPropertyDescriptor(globalThis, "EventSource");
  Object.defineProperty(globalThis, "EventSource", { configurable: true, value: SevenStream });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "EventSource", original);
    else delete globalThis.EventSource;
  });
  t.mock.method(globalThis, "WebSocket", function () { return new TwitchSocket(); });
  t.mock.method(globalThis, "fetch", (url) => {
    const query = new URL(url, "http://localhost").searchParams;
    requests.push(query);
    const snapshot = { seventv: {
      global: { ok: true, items: [], setId: globalId },
      channel: query.has("room") ? {
        ok: true, items: activeSet === nextSetId ? [sevenEmote(renamed)] : [], setId: activeSet, userId,
      } : null,
    } };
    if (query.has("refresh") && holdNextRefresh) {
      holdNextRefresh = false;
      return new Promise((resolve) => { finishRefresh = () => resolve(Response.json(snapshot)); });
    }
    return Promise.resolve(Response.json(snapshot));
  });

  const stop = subscribeToChat("example", { getSettings: () => defaults, onEmotes: (emotes) => seen.push(...emotes) });
  t.after(stop);
  twitch.message("@room-id=123 :tmi.twitch.tv ROOMSTATE #example");
  await setImmediate();
  const [stream] = streams;
  assert.match(decodeURIComponent(stream.url), new RegExp(`emote_set\\.\\*<object_id=${channelId}>`));
  assert.match(decodeURIComponent(stream.url), new RegExp(`emote_set\\.\\*<object_id=${globalId}>`));
  assert.equal(requests.length, 2);

  holdNextRefresh = true;
  stream.dispatchEvent(new Event("hello"));
  stream.send("emote_set.update", { id: channelId, pushed: [field(item)] });
  const chat = (words) => twitch.message(`:tester PRIVMSG #example :${words}`);
  chat("NEW");
  assert.deepEqual(seen.map(({ name, overlay }) => [name, overlay]), [["NEW", true]]);

  finishRefresh();
  await setImmediate();
  chat("NEW");
  assert.equal(seen.length, 2);

  stream.send("emote_set.update", { id: channelId, updated: [{ ...field(renamed), old_value: item }] });
  chat("NEW RENAMED");
  assert.deepEqual(seen.map(({ name }) => name), ["NEW", "NEW", "RENAMED"]);
  stream.send("emote_set.update", { id: channelId, pulled: [{ key: "emotes", old_value: renamed }] });
  chat("RENAMED");
  assert.equal(seen.length, 3);

  activeSet = nextSetId;
  stream.send("user.update", { id: userId });
  await setImmediate();
  assert.equal(stream.closed, true);
  assert.match(decodeURIComponent(streams[1].url), new RegExp(nextSetId));
  chat("RENAMED");
  assert.equal(seen.length, 4);
  stop();
  assert.equal(streams[1].closed, true);
});
