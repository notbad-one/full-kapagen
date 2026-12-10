export const providers = ["twitch", "seventv", "bttv", "ffz"];
export const effects = ["burst", "rain", "float", "da"];
export const referenceStage = { width: 1920, height: 1080 };
export const ranges = {
  size: [10, referenceStage.height], duration: [0.5, 30], limit: [1, 50],
  mergeMaxSize: [10, referenceStage.width],
};
export const customImageLimit = 4;
export const customImageLength = 256;
export const defaults = {
  channel: "", effect: "burst", size: 96, duration: 4, limit: 16,
  providers, emoji: true, merge: false, mergeMaxSize: null, mergeAbsorbAtLimit: false, physics: null,
};

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const numeric = (value, fallback, min, max) =>
  isNumber(value) ? clamp(value, min, max) : fallback;

export function channelLogin(value) {
  if (typeof value !== "string") return "";
  let login = value.trim().toLowerCase();
  if (/^(?:https?:\/\/)?(?:www\.)?twitch\.tv\//.test(login)) {
    const url = new URL(login.includes("://") ? login : `https://${login}`);
    login = url.pathname.slice(1).replace(/\/$/, "");
  }
  login = login.replace(/^[@#]/, "");
  return /^[a-z0-9_]{1,25}$/.test(login) ? login : "";
}

function variation(input, base, spread, min, max) {
  return {
    base: numeric(input?.base, base, min, max),
    deviation: numeric(input?.deviation, spread, 0, max - min),
  };
}

export function customImageUrl(value, base) {
  if (typeof value !== "string" || !value.trim() || value.length > customImageLength) return "";
  try {
    const url = new URL(value.trim(), base);
    if (url.protocol === "https:" && !url.username && !url.password && url.href.length <= customImageLength) return url.href;
  } catch {
    return "";
  }
  return "";
}

export function normalizePhysics(source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const { emote, gravity, force, screenBorder, animation, snowify } = source;
  return {
    emote: {
      size: {
        width: numeric(emote?.size?.width, 28, ...ranges.size),
        height: numeric(emote?.size?.height, 28, ...ranges.size),
        frameless: emote?.size?.frameless !== false,
      },
      position: {
        x: variation(emote?.position?.x, 0.5, 0.5, -2, 3),
        y: variation(emote?.position?.y, -0.1, 0.05, -2, 3),
      },
      angle: variation(emote?.angle, 90, 90, -360, 360),
      opacity: variation(emote?.opacity, 1, 0, 0, 1),
      density: variation(emote?.density, 0.055, 0.045, 0.001, 1),
      restitution: variation(emote?.restitution, 0.055, 0.045, 0, 1),
      friction: variation(emote?.friction, 0.1, 0, 0, 1),
      frictionAir: variation(emote?.frictionAir, 0.01, 0, 0, 1),
      frictionStatic: variation(emote?.frictionStatic, 0.5, 0, 0, 1),
      withAggregation: emote?.withAggregation === true,
      withExternalAggregation: emote?.withExternalAggregation === true,
      withRoleConsideration: emote?.withRoleConsideration === true,
      customImages: Array.isArray(emote?.customImages)
        ? emote.customImages.map((url) => customImageUrl(url)).filter(Boolean).slice(0, customImageLimit)
        : [],
    },
    gravity: { x: gravity?.x === "sin" ? "sin" : numeric(gravity?.x, 0, -3, 3), y: numeric(gravity?.y, 0.5, -3, 3) },
    force: {
      angle: numeric(force?.angle, 0, -360, 360),
      module: numeric(force?.module, 0.01, 0, 1),
      angularDeviation: numeric(force?.angularDeviation, 1, 0, 360),
    },
    screenBorder: {
      withTop: screenBorder?.withTop === true,
      withLeft: screenBorder?.withLeft !== false,
      withRight: screenBorder?.withRight !== false,
      withBottom: screenBorder?.withBottom !== false,
    },
    animation: {
      type: ["fade", "grow", "shrink", "explode"].includes(animation?.type) ? animation.type : "fade",
      duration: Math.round(numeric(animation?.duration, 2500, 500, 30000)),
    },
    snowify: { enabled: snowify?.enabled === true, intensity: numeric(snowify?.intensity, 0.5, 0, 1) },
  };
}

export function normalizeSettings(input = {}) {
  const effect = effects.includes(input.effect) ? input.effect : defaults.effect;
  const physics = normalizePhysics(input.physics) ?? (effect === "da" ? normalizePhysics({}) : null);
  const da = effect === "da";
  const size = numeric(input.size, da ? physics.emote.size.width : defaults.size, ...ranges.size);
  const duration = numeric(input.duration, da ? physics.animation.duration / 1000 : defaults.duration, ...ranges.duration);
  if (da) {
    // Older OBS links could override the imported width and duration with the main sliders.
    const frame = physics.emote.size;
    frame.height = clamp(frame.height * (size / frame.width), ...ranges.size);
    frame.width = size;
    physics.animation.duration = Math.round(duration * 1000);
  }
  return {
    channel: channelLogin(input.channel),
    effect, size, duration,
    limit: Math.round(numeric(input.limit, defaults.limit, ...ranges.limit)),
    providers: Array.isArray(input.providers) ? providers.filter((provider) => input.providers.includes(provider)) : providers,
    emoji: input.emoji !== false,
    merge: input.merge === true || (input.merge === undefined && input.effect === "merge"),
    mergeMaxSize: numeric(input.mergeMaxSize, defaults.mergeMaxSize, ...ranges.mergeMaxSize),
    mergeAbsorbAtLimit: input.mergeAbsorbAtLimit === true,
    physics,
  };
}

export function overlayUrl(settings, site) {
  const url = new URL("/overlay", site);
  const config = { channel: settings.channel };
  const da = settings.effect === "da";
  for (const key of ["effect", "limit", "emoji", "merge", "mergeMaxSize", "mergeAbsorbAtLimit"]) {
    if (settings[key] !== defaults[key]) config[key] = settings[key];
  }
  // DonationAlerts has its own size and duration defaults. Keep the explicit values for that preset.
  if (da || settings.size !== defaults.size) config.size = settings.size;
  if (da || settings.duration !== defaults.duration) config.duration = settings.duration;
  if (!providers.every((provider) => settings.providers.includes(provider))) config.providers = settings.providers;
  if (da) config.physics = settings.physics;
  const bytes = new TextEncoder().encode(JSON.stringify(config));
  const base64url = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  url.searchParams.set("config", base64url);
  return url.href;
}

function decodeOverlayConfig(encoded) {
  if (!encoded || !/^[\w-]+$/.test(encoded)) return null;
  try {
    const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const config = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return config && typeof config === "object" && !Array.isArray(config) ? config : null;
  } catch {
    return null;
  }
}

export function settingsFromUrl(query) {
  const input = Object.fromEntries(new URLSearchParams(query));
  const config = decodeOverlayConfig(input.config);
  if (config) return normalizeSettings(config);
  for (const key of ["size", "duration", "limit", "mergeMaxSize"]) {
    if (input[key]?.trim()) input[key] = Number(input[key]);
  }
  input.providers = input.sources?.split(",");
  input.emoji = input.emoji !== "0";
  if (input.merge !== undefined) input.merge = input.merge === "1";
  input.mergeAbsorbAtLimit = input.mergeAbsorbAtLimit === "1";
  try { input.physics = JSON.parse(input.physics); } catch { input.physics = null; }
  return normalizeSettings(input);
}
