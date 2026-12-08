import { channelLogin, customImageUrl, normalizePhysics } from "./public/config.js";

const api = "https://api-chat.donationalerts.com";

export class ImportError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function twitchLogin(id) {
  if (!/^\d{1,20}$/.test(id)) return "";
  const options = { signal: AbortSignal.timeout(4000) };
  try {
    const response = await fetch(`https://api.ivr.fi/v2/twitch/user?id=${id}`, options);
    if (response.ok) return channelLogin((await response.json())[0]?.login);
  } catch {
    // The streamer can still enter the channel name manually.
  }
  return "";
}

export async function importDonationAlerts(link) {
  let url;
  try { url = new URL(link); } catch { /* Handled by the URL check. */ }
  if (url?.origin !== "https://chat.donationalerts.com" || url.pathname !== "/kappagen.html" || url.username || url.password) {
    throw new ImportError(400, "Вставьте ссылку на виджет Kappagen с chat.donationalerts.com.");
  }
  const token = url.searchParams.get("token");
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token ?? "")) {
    throw new ImportError(400, "В ссылке нет действительного токена виджета.");
  }

  const options = {
    headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    redirect: "error", signal: AbortSignal.timeout(8000),
  };
  const settingsRequest = fetch(api + "/widget/settings/kappagen", options);
  const platformRequest = fetch(api + "/chat/widget/platforms/twitch", options).catch(() => null);
  let raw;
  try {
    const response = await settingsRequest;
    if ([401, 403].includes(response.status)) {
      throw new ImportError(400, "DonationAlerts отклонил токен. Скопируйте актуальную ссылку из панели.");
    }
    if (response.ok) raw = await response.json();
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError(502, "DonationAlerts не ответил. Попробуйте импортировать настройки ещё раз.");
  }
  if (!raw?.emote?.size || !raw?.animation) {
    throw new ImportError(502, "DonationAlerts не вернул настройки Kappagen для этой ссылки.");
  }
  const images = Array.isArray(raw.emote.customImages) ? raw.emote.customImages : [];
  raw.emote.customImages = images.map((url) => customImageUrl(url, "https://chat.donationalerts.com/"));
  const physics = normalizePhysics(raw);
  let channel = "";
  const platform = await platformRequest;
  if (platform?.ok) {
    try { channel = await twitchLogin(String((await platform.json()).user_id)); } catch { /* Settings are still usable. */ }
  }

  return {
    channel, physics, size: physics.emote.size.width, duration: physics.animation.duration / 1000,
    skippedImages: physics.emote.customImages.length < images.length,
  };
}
