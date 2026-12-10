import { emojiIn } from "./twemoji.js";
import { applySevenUpdate, sevenEventUrl } from "./seventv.js";

const endpoint = "wss://irc-ws.chat.twitch.tv:443";

export function twitchEmote(id, name) {
  const cdn = `https://static-cdn.jtvnw.net/emoticons/v2/${id}`;
  return { source: "twitch", id, name, url: `${cdn}/default/dark/3.0` };
}

export function parseIrc(line) {
  const parts = /^(?:@([^ ]+) )?(?::[^ ]+ )?([A-Z]+|\d{3})(?: ([^:]*))?(?::(.*))?$/.exec(line);
  if (!parts) return null;
  const [, rawTags, command, target = "", body = ""] = parts;
  const tags = Object.fromEntries((rawTags ?? "").split(";").filter(Boolean).map((tag) => tag.split(/=(.*)/s, 2)));
  return { command, target: target.trim(), body, tags };
}

export function messageEmotes(message, catalog, sources) {
  const text = message.body.replace(/^\x01ACTION (.*)\x01$/, "$1");
  const characters = Array.from(text);
  const native = new Map();
  for (const group of (message.tags.emotes ?? "").split("/")) {
    const [id, positions] = group.split(":");
    if (!/^(?:\d+|emotesv2_[\da-f]+)$/i.test(id) || !positions) continue;
    for (const position of positions.split(",")) {
      const [start, end] = position.split("-").map(Number);
      if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start && end < characters.length) {
        native.set(start, { end, emote: twitchEmote(id, characters.slice(start, end + 1).join("")) });
      }
    }
  }

  const enabled = new Set(sources);
  const output = [];
  let base = null;
  const named = (word) => catalog.get(word)?.find((item) => enabled.has(item.source));

  function append(emote) {
    if (!emote) {
      base = null;
    } else if (emote.overlay && base) {
      base.layers.push(emote);
    } else {
      const particle = { ...emote, layers: [] };
      output.push(particle);
      base = emote.overlay ? null : particle;
    }
  }

  for (let index = 0; index < characters.length;) {
    if (/\s/u.test(characters[index])) {
      index++;
      continue;
    }
    const recognized = native.get(index);
    if (recognized) {
      index = recognized.end + 1;
      append(enabled.has("twitch") ? recognized.emote : undefined);
      continue;
    }

    let end = index + 1;
    while (end < characters.length && !/\s/u.test(characters[end]) && !native.has(end)) end++;
    const word = characters.slice(index, end).join("");
    index = end;
    const emote = named(word);
    if (emote || !enabled.has("emoji")) {
      append(emote);
      continue;
    }
    let offset = 0;
    for (const { index: start, emote: emoji } of emojiIn(word)) {
      if (start > offset) append(named(word.slice(offset, start)));
      append(emoji);
      offset = start + emoji.name.length;
    }
    if (offset < word.length) append(named(word.slice(offset)));
  }
  return output;
}

function emoteIndex(payload) {
  const result = new Map();
  for (const scope of ["channel", "global"]) {
    for (const provider of ["seventv", "bttv", "ffz"]) {
      for (const emote of payload[provider]?.[scope]?.items ?? []) {
        if (!result.has(emote.name)) result.set(emote.name, []);
        result.get(emote.name).push(emote);
      }
    }
  }
  return result;
}

export function subscribeToChat(channel, { getSettings, onEmotes, onStatus = () => {}, onCatalog = () => {} }) {
  let socket;
  let retryTimer;
  let handshakeTimer;
  let catalogTimer;
  let stopped = false;
  let failures = 0;
  let connected = false;
  let room = "";
  let catalog = new Map();
  let catalogData = {};
  let pendingMessages = [];
  let catalogLoading = false;
  let catalogRequest;
  let sevenEvents;
  let sevenLive = false;
  let sevenRefreshQueued = false;

  function display(message) {
    const settings = getSettings();
    const sources = settings.emoji ? [...settings.providers, "emoji"] : settings.providers;
    const emotes = messageEmotes(message, catalog, sources);
    if (emotes.length) onEmotes(emotes, message.tags.badges ?? "");
  }

  function watchSevenTV() {
    if (!room || typeof EventSource === "undefined") return;
    const url = sevenEventUrl(catalogData.seventv);
    if (sevenEvents?.url === url) return;
    sevenEvents?.close();
    sevenEvents = undefined;
    sevenLive = false;
    if (!url) return;

    const stream = new EventSource(url);
    sevenEvents = stream;
    stream.addEventListener("hello", () => {
      if (stream !== sevenEvents || stopped) return;
      sevenLive = true;
      loadCatalog(room, true, true);
    });
    stream.addEventListener("error", () => {
      if (stream === sevenEvents) {
        sevenLive = false;
        if (stream.readyState === EventSource.CLOSED) sevenEvents = undefined;
      }
    });
    stream.addEventListener("dispatch", ({ data }) => {
      if (stream !== sevenEvents || stopped) return;
      let event;
      try { event = JSON.parse(data); } catch { return; }
      if (typeof event?.type !== "string") return;
      if (event.type === "emote_set.update") {
        const result = applySevenUpdate(catalogData.seventv, event.body);
        if (result === "updated") {
          catalogRequest?.updates.push(event.body);
          catalog = emoteIndex(catalogData);
        }
        if (result === "refresh") loadCatalog(room, true, true);
      } else if (event.type === "emote_set.delete" || event.type.startsWith("user.")) {
        loadCatalog(room, true, true);
      }
    });
  }

  async function loadCatalog(id, refresh = false, sevenOnly = false) {
    if (refresh && catalogRequest) {
      if (sevenOnly) sevenRefreshQueued = true;
      else catalogTimer = setTimeout(() => loadCatalog(room, true), 1000);
      return;
    }
    catalogRequest?.controller.abort();
    if (!sevenOnly) clearTimeout(catalogTimer);
    const controller = new AbortController();
    const request = { controller, updates: [] };
    catalogRequest = request;
    if (!refresh) catalogLoading = true;
    const query = new URLSearchParams();
    if (id) query.set("room", id);
    if (sevenOnly) query.set("refresh", "seventv");
    const search = query.toString();
    try {
      const response = await fetch(`/api/emotes${search ? "?" + search : ""}`, { signal: controller.signal });
      if (!response.ok) throw new Error("Cannot load catalogs");
      const payload = await response.json();
      if (controller.signal.aborted) return;
      if (payload.seventv) {
        for (const scope of ["global", "channel"]) {
          const current = catalogData.seventv?.[scope];
          const next = payload.seventv[scope];
          if (!current || !next) continue;
          if (!next.ok || (!sevenOnly && sevenLive && current.ok && current.setId === next.setId)) {
            payload.seventv[scope] = { ...current, ok: next.ok };
          }
        }
        for (const change of request.updates) applySevenUpdate(payload.seventv, change);
      }
      catalogData = sevenOnly ? { ...catalogData, ...payload } : payload;
      catalog = emoteIndex(catalogData);
      onCatalog(catalogData);
      watchSevenTV();
    } catch {
      if (!controller.signal.aborted && !sevenOnly) onCatalog(null);
    } finally {
      if (!controller.signal.aborted) {
        catalogRequest = undefined;
        catalogLoading = false;
        const messages = pendingMessages;
        pendingMessages = [];
        messages.forEach(display);
        if (!sevenOnly) catalogTimer = setTimeout(() => loadCatalog(room, true), 5 * 60 * 1000);
        if (sevenRefreshQueued) {
          sevenRefreshQueued = false;
          loadCatalog(room, true, true);
        }
      }
    }
  }

  function connect() {
    if (stopped) return;
    onStatus(failures ? "reconnecting" : "connecting");
    const client = new WebSocket(endpoint);
    socket = client;
    handshakeTimer = setTimeout(() => client.close(), 12000);
    const send = (line) => client.send(line + "\r\n");
    client.addEventListener("open", () => {
      if (stopped) return;
      send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      send("PASS SCHMOOPIIE");
      send(`NICK justinfan${Math.floor(100000 + Math.random() * 899999999)}`);
      send(`JOIN #${channel}`);
    });
    client.addEventListener("message", ({ data }) => {
      if (stopped || client !== socket) return;
      for (const line of String(data).split("\r\n")) {
        const message = parseIrc(line);
        if (!message) continue;
        const { command, target, body, tags } = message;
        if (command === "PING") send(`PONG :${body || target}`);
        if (command === "RECONNECT") {
          client.close();
          return;
        }
        if (command === "ROOMSTATE" && target === `#${channel}` && /^\d{1,20}$/.test(tags["room-id"] ?? "")) {
          const nextRoom = tags["room-id"];
          if (nextRoom !== room) {
            sevenEvents?.close();
            sevenEvents = undefined;
            sevenLive = false;
            sevenRefreshQueued = false;
            if (catalogData.seventv) catalogData.seventv.channel = null;
            room = nextRoom;
            loadCatalog(room);
          }
          clearTimeout(handshakeTimer);
          failures = 0;
          if (!connected) onStatus("connected");
          connected = true;
        }
        if (command === "PRIVMSG" && target === `#${channel}`) {
          if (catalogLoading) {
            if (pendingMessages.length >= 30) pendingMessages.shift();
            pendingMessages.push(message);
          } else {
            display(message);
          }
        }
      }
    });
    client.addEventListener("close", () => {
      if (stopped || client !== socket) return;
      clearTimeout(handshakeTimer);
      connected = false;
      failures++;
      onStatus("reconnecting");
      retryTimer = setTimeout(connect, Math.min(30000, 1000 * 2 ** (failures - 1)));
    });
  }

  loadCatalog("");
  connect();
  return () => {
    stopped = true;
    catalogRequest?.controller.abort();
    sevenEvents?.close();
    clearTimeout(catalogTimer);
    clearTimeout(retryTimer);
    clearTimeout(handshakeTimer);
    socket?.close();
  };
}
