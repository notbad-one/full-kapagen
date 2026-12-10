import { sevenEmote } from "./public/seventv.js";

const cache = new Map();
const ttl = 5 * 60 * 1000;

const seven = (set, userId) => ({
  items: (set?.emotes ?? []).map((item) => sevenEmote(item)).filter(Boolean),
  setId: set?.id,
  userId,
});

const better = (items) => items.map(({ id, code, modifier }) => ({
  name: code, id, overlay: Boolean(modifier),
  source: "bttv", url: `https://cdn.betterttv.net/emote/${id}/3x`,
}));

const bestImage = (urls) => urls?.[4] ?? urls?.[2] ?? urls?.[1];
const franker = (items) => items.filter((emote) => !emote.hidden).flatMap((emote) => {
  const url = bestImage(emote.animated) ?? bestImage(emote.urls);
  if (!url) return [];
  return [{
    name: emote.name, id: String(emote.id), overlay: Boolean(emote.modifier),
    source: "ffz", url: url.startsWith("//") ? `https:${url}` : url,
  }];
});

const setEmotes = (payload, ids) => ids.flatMap((id) => payload.sets?.[id]?.emoticons ?? []);

const sources = {
  seventv: {
    global: ["https://api.7tv.app/v3/emote-sets/global", (data) => seven(data)],
    room: ["https://api.7tv.app/v3/users/twitch/", (data) => seven(data.emote_set ?? { id: data.emote_set_id }, data.user?.id)],
  },
  bttv: {
    global: ["https://api.betterttv.net/3/cached/emotes/global", better],
    room: ["https://api.betterttv.net/3/cached/users/twitch/", (data) =>
      better([...(data.channelEmotes ?? []), ...(data.sharedEmotes ?? [])])],
  },
  ffz: {
    global: ["https://api.frankerfacez.com/v1/set/global", (data) => franker(setEmotes(data, data.default_sets ?? []))],
    room: ["https://api.frankerfacez.com/v1/room/id/", (data) => franker(setEmotes(data, [data.room?.set]))],
  },
};

function cachedEmotes(url, convert, channel, refresh) {
  const entry = cache.get(url);
  if (entry?.pending) return entry.pending;
  if (entry?.expires > Date.now() && (!refresh || Date.now() - entry.loaded < 1000)) return Promise.resolve(entry.value);
  const pending = (async () => {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(6000), cache: refresh ? "no-cache" : "default" });
      if (!response.ok && !(channel && response.status === 404)) throw new Error("Provider unavailable");
      const converted = response.ok ? convert(await response.json()) : [];
      const value = { ok: true, ...(Array.isArray(converted) ? { items: converted } : converted) };
      const loaded = Date.now();
      cache.set(url, { value, loaded, expires: loaded + ttl });
      return value;
    } catch {
      const loaded = Date.now();
      const value = { items: [], ...entry?.value, ok: false };
      cache.set(url, { value, loaded, expires: loaded + 20000 });
      return value;
    }
  })();
  cache.set(url, { pending });
  if (cache.size > 200) {
    const oldest = [...cache].find(([, value]) => !value.pending)?.[0];
    if (oldest) cache.delete(oldest);
  }
  return pending;
}

export async function emoteCatalog(room, { sevenOnly = false } = {}) {
  const requested = sevenOnly ? [["seventv", sources.seventv]] : Object.entries(sources);
  const entries = await Promise.all(requested.map(async ([provider, source]) => {
    const [global, channel] = await Promise.all([
      cachedEmotes(...source.global, false, sevenOnly),
      room && cachedEmotes(source.room[0] + room, source.room[1], true, sevenOnly),
    ]);
    return [provider, { global, channel: channel || null }];
  }));
  return Object.fromEntries(entries);
}
