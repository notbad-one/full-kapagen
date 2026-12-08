import { settingsFromUrl } from "./config.js";
import { subscribeToChat } from "./chat.js";
import { createStage } from "./stage.js";

const settings = settingsFromUrl(location.search);
const stage = createStage(document.querySelector("#overlay-stage"));
const stop = settings.channel && subscribeToChat(settings.channel, {
  getSettings: () => settings,
  onEmotes: (emotes, badges) => stage.emit(emotes, settings, { badges }),
});
const snow = settings.effect === "da" && settings.physics?.snowify;
const snowTimer = snow?.enabled && snow.intensity > 0
  ? setInterval(() => stage.snow(snow.intensity), 1400 - 1200 * snow.intensity)
  : 0;
window.addEventListener("pagehide", (event) => {
  if (event.persisted) return;
  if (stop) stop();
  clearInterval(snowTimer);
  stage.clear();
});
