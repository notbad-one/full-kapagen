import { channelLogin, clamp, defaults, normalizePhysics, normalizeSettings, overlayUrl, ranges } from "./config.js";
import { subscribeToChat } from "./chat.js";
import { createStage, emoteImage } from "./stage.js";
import { demoEmotes } from "./demo.js";
import { createPhysicsEditor } from "./physics-editor.js";

const $ = (selector) => document.querySelector(selector);
const storageKey = "kappagen-settings-v1";
const sourceNames = { seventv: "7TV", bttv: "BetterTTV", ffz: "FFZ" };
const connectionLabels = {
  idle: "Чат не подключён", connecting: "Подключаем чат…",
  connected: "Чат подключён", reconnecting: "Переподключаем чат…",
};
const scenery = [
  [17, 26, 13, -17], [50, 51, 22, -9], [77, 29, 15, 14],
  [63, 24, 9, 15], [81, 69, 16, -12], [30, 67, 15, 16],
  [35, 29, 10, 12], [66, 75, 12, 12], [15, 72, 10, -9],
  [88, 49, 8, 12],
];
const sparks = [
  [12, 47, 2.4, 20], [26, 40, 1.5, 0], [45, 22, 1.4, 0], [48, 77, 1.8, 15],
  [65, 53, 2.6, 25], [84, 48, 1.2, 0], [87, 30, 1.8, 10], [39, 81, 1.2, 15],
];
const inputs = [...document.querySelectorAll("input[name=source]")];
const effects = [...document.querySelectorAll("input[name=effect]")];
const aggregationFields = document.querySelectorAll('#physics-editor [data-physics$="Aggregation"]');
const mergeMaxSize = $("#merge-max-size");
const mergeAbsorbAtLimit = $("#merge-absorb-at-limit");
const number = new Intl.NumberFormat("ru", { maximumFractionDigits: 3 });
const stage = createStage($("#preview-stage"), { preview: true });
const scene = $("#stage-scene");
const channelField = $("#channel");
const channelHelp = $("#channel-help");
const copy = $("#copy");
const openOverlay = $("#open-overlay");
const importDialog = $("#import-dialog");
const importUrl = $("#import-url");
let settings = { ...defaults };
let connection = "idle";
let catalog;
let unsubscribe;
let toastTimer;
let testTimer;
let importRequest;

const renderPhysics = createPhysicsEditor($("#physics-editor"), (physics) => {
  applyPhysics(physics);
  save();
  render();
});

try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved && typeof saved === "object") settings = normalizeSettings(saved);
} catch {
  // The panel can also run without browser storage.
}

function save() {
  try { localStorage.setItem(storageKey, JSON.stringify(settings)); } catch { /* Session remains usable. */ }
}

function place(node, [x, y, width, angle]) {
  node.style.setProperty("--x", `${x}%`);
  node.style.setProperty("--y", `${y}%`);
  node.style.setProperty("--width", `${width}%`);
  node.style.setProperty("--angle", `${angle}deg`);
  scene.append(node);
}

demoEmotes.forEach((emote, index) => {
  const image = emoteImage(emote);
  image.className = "scene-emote";
  image.dataset.source = emote.source;
  place(image, scenery[index]);
});
sparks.forEach((spot) => {
  const star = document.createElement("i");
  star.className = "scene-spark";
  place(star, spot);
});

function toast(message) {
  clearTimeout(toastTimer);
  const node = $("#toast");
  node.hidden = false;
  node.textContent = message;
  toastTimer = setTimeout(() => { node.hidden = true; }, 5200);
}

function showCatalog() {
  const failed = Object.entries(catalog ?? {}).filter(([provider, value]) =>
    settings.providers.includes(provider) && (!value.global.ok || value.channel?.ok === false))
    .map(([provider]) => sourceNames[provider]);
  const status = $("#catalog-status");
  status.hidden = catalog !== null && !failed.length;
  status.textContent = catalog === null ? "Не удалось загрузить сторонние наборы смайлов."
    : failed.length ? `Часть смайлов временно недоступна (${failed.join(", ")}).` : "";
}

function setConnection(next) {
  connection = next;
  $("#connection").dataset.state = next;
  $("#connection-text").textContent = next === "connected" ? `Чат #${settings.channel}` : connectionLabels[next];
  $("#preview-mode").textContent = next === "connected" ? "Чат Twitch" : "Демо";
  $("#connect").textContent = next === "connected" ? "Обновить" : next === "idle" ? "Подключить" : "Повторить";
}

function render() {
  const isPhysics = settings.effect === "da";
  $("#basic-appearance").hidden = isPhysics;
  renderPhysics(isPhysics ? settings.physics : null);
  for (const field of aggregationFields) field.disabled = settings.merge;
  for (const effect of effects) effect.checked = effect.value === settings.effect;
  for (const source of inputs) source.checked = settings.providers.includes(source.value);
  $("#emoji-source").checked = settings.emoji;
  $("#merge-emotes").checked = settings.merge;
  $("#merge-size-setting").hidden = !settings.merge;
  mergeMaxSize.value = settings.mergeMaxSize ?? "";
  $("#merge-absorb-setting").hidden = !settings.merge;
  mergeAbsorbAtLimit.disabled = settings.mergeMaxSize === null;
  mergeAbsorbAtLimit.checked = settings.mergeAbsorbAtLimit;
  for (const image of scene.querySelectorAll("[data-source]")) image.hidden = !sourceEnabled(image.dataset.source);
  for (const [key, unit] of [["size", " px"], ["duration", " с"], ["limit", ""]]) {
    const slider = $(`#${key}`);
    slider.value = settings[key];
    slider.style.setProperty("--fill", `${(slider.value - slider.min) / (slider.max - slider.min) * 100}%`);
    $(`#${key}-value`).value = number.format(settings[key]) + unit;
  }
  const href = settings.channel ? overlayUrl(settings, location.origin) : "";
  copy.disabled = !href;
  $("#manual-link").hidden = true;
  if (href) openOverlay.href = href;
  else openOverlay.removeAttribute("href");
  openOverlay.setAttribute("aria-disabled", String(!href));
  showCatalog();
}

function sourceEnabled(source) {
  return source === "emoji" ? settings.emoji : settings.providers.includes(source);
}

function applyPhysics(physics) {
  settings.physics = physics;
  settings.size = physics.emote.size.width;
  settings.duration = physics.animation.duration / 1000;
}

function connect() {
  unsubscribe?.();
  catalog = undefined;
  setConnection("idle");
  showCatalog();
  if (!settings.channel) return;
  unsubscribe = subscribeToChat(settings.channel, {
    getSettings: () => settings,
    onStatus: setConnection,
    onCatalog: (next) => {
      catalog = next;
      showCatalog();
    },
    onEmotes: (emotes, badges) => {
      scene.hidden = true;
      stage.emit(emotes, settings, { badges });
    },
  });
}

function clearChannelError() {
  channelField.removeAttribute("aria-invalid");
  channelHelp.classList.remove("error-text");
  channelHelp.textContent = "Логин или ссылка на канал";
}

channelField.value = settings.channel;
channelField.addEventListener("input", clearChannelError);
$("#channel-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const value = channelField.value.trim();
  const channel = channelLogin(value);
  if (value && !channel) {
    channelField.setAttribute("aria-invalid", "true");
    channelHelp.classList.add("error-text");
    channelHelp.textContent = "Введите логин или ссылку на канал Twitch.";
    channelField.focus();
    return;
  }
  clearChannelError();
  channelField.value = channel;
  settings.channel = channel;
  clearPreview();
  scene.hidden = Boolean(channel);
  save();
  render();
  connect();
});

for (const effect of effects) {
  effect.addEventListener("change", () => {
    settings.effect = effect.value;
    if (settings.effect === "da") applyPhysics(settings.physics ?? normalizePhysics({}));
    save();
    render();
  });
}
for (const source of inputs) {
  source.addEventListener("change", () => {
    settings.providers = inputs.filter((item) => item.checked).map((item) => item.value);
    save();
    render();
  });
}
$("#emoji-source").addEventListener("change", (event) => {
  settings.emoji = event.currentTarget.checked;
  save();
  render();
});
function updateMergeSettings() {
  if (scene.hidden) clearPreview();
  save();
  render();
}

$("#merge-emotes").addEventListener("change", (event) => {
  settings.merge = event.currentTarget.checked;
  updateMergeSettings();
});
mergeMaxSize.addEventListener("change", () => {
  const size = mergeMaxSize.valueAsNumber;
  settings.mergeMaxSize = Number.isFinite(size) ? clamp(size, ...ranges.mergeMaxSize) : null;
  updateMergeSettings();
});
mergeAbsorbAtLimit.addEventListener("change", () => {
  settings.mergeAbsorbAtLimit = mergeAbsorbAtLimit.checked;
  updateMergeSettings();
});
for (const key of ["size", "duration", "limit"]) {
  $(`#${key}`).addEventListener("input", (event) => {
    settings[key] = Number(event.currentTarget.value);
    save();
    render();
  });
}

$("#background").addEventListener("click", (event) => {
  const solid = $("#viewport").classList.toggle("solid");
  event.currentTarget.setAttribute("aria-pressed", String(solid));
});

function clearPreview() {
  clearInterval(testTimer);
  stage.clear();
  scene.hidden = true;
  setConnection(connection);
}

$("#clear").addEventListener("click", clearPreview);
$("#test").addEventListener("click", () => {
  const enabled = demoEmotes.filter((emote) => sourceEnabled(emote.source));
  if (!enabled.length) {
    toast("Включите хотя бы один источник смайлов.");
    return;
  }
  clearPreview();
  $("#preview-mode").textContent = "Тест";
  const demo = Array.from({ length: Math.min(settings.limit, 16) }, (_, index) =>
    enabled[(settings.merge ? Math.floor(index / 4) : index) % enabled.length]);
  stage.emit(demo, settings, { demo: true });
  const snow = settings.effect === "da" && settings.physics?.snowify;
  const end = performance.now() + settings.duration * 1000 + demo.length * 35;
  testTimer = setInterval(() => {
    if (performance.now() >= end) {
      clearInterval(testTimer);
      setConnection(connection);
    } else if (snow?.enabled && Math.random() < snow.intensity) {
      stage.snow(snow.intensity);
    }
  }, 250);
});

copy.addEventListener("click", async () => {
  const url = openOverlay.href;
  try {
    await navigator.clipboard.writeText(url);
    toast("Ссылка для OBS скопирована.");
  } catch {
    const textbox = $("#manual-link");
    textbox.value = url;
    textbox.hidden = false;
    textbox.focus();
    textbox.select();
  }
});

function showImportError(message = "") {
  $("#import-error").textContent = message;
  $("#import-error").hidden = !message;
  if (message) importUrl.setAttribute("aria-invalid", "true");
  else importUrl.removeAttribute("aria-invalid");
}

$("#open-import").addEventListener("click", () => {
  showImportError();
  importDialog.showModal();
  importUrl.focus();
});
$("#close-import").addEventListener("click", () => importDialog.close());
importDialog.addEventListener("close", () => {
  importRequest?.abort();
  importUrl.value = "";
});
importUrl.addEventListener("input", () => showImportError());

$("#import-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!importUrl.value.trim()) {
    showImportError("Вставьте ссылку на виджет Kappagen.");
    return;
  }
  const submit = $("#import-submit");
  const recoverText = submit.lastChild;
  submit.disabled = true;
  recoverText.textContent = " Импортируем…";
  showImportError();
  const controller = new AbortController();
  importRequest = controller;
  try {
    const response = await fetch("/api/import", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: importUrl.value.trim() }), signal: controller.signal,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    if (controller.signal.aborted) return;
    settings = normalizeSettings({
      ...settings, channel: result.channel || settings.channel,
      size: result.size, duration: result.duration, physics: result.physics, effect: "da",
    });
    channelField.value = settings.channel;
    clearChannelError();
    clearPreview();
    save();
    render();
    connect();
    importDialog.close();
    const details = [];
    if (!result.channel) details.push("Логин Twitch можно ввести вручную.");
    if (result.skippedImages) details.push("Часть ссылок на изображения пропущена.");
    toast(["Настройки DonationAlerts импортированы.", ...details].join(" "));
  } catch (error) {
    if (!controller.signal.aborted) showImportError(error.message === "Failed to fetch"
      ? "Локальный сервер недоступен. Проверьте, что Kappagen запущен." : error.message);
  } finally {
    if (importRequest === controller) importRequest = null;
    submit.disabled = false;
    recoverText.textContent = " Импортировать";
  }
});

render();
connect();
