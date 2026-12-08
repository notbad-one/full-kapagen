import { customImageLimit, customImageLength, customImageUrl, normalizePhysics } from "./config.js";

const variations = {
  "emote.position.x": ["X от центра, %", -200, 300, 500, 100],
  "emote.position.y": ["Y от центра, %", -200, 300, 500, 100],
  "emote.angle": ["Поворот, °", -360, 360, 720, 1],
  "emote.opacity": ["Непрозрачность, %", 0, 100, 100, 100],
  "emote.density": ["Плотность", 0.001, 1, 0.999, 1],
  "emote.restitution": ["Упругость", 0, 1, 1, 1],
  "emote.friction": ["Трение", 0, 1, 1, 1],
  "emote.frictionAir": ["Сопротивление воздуха", 0, 1, 1, 1],
  "emote.frictionStatic": ["Трение покоя", 0, 1, 1, 1],
};

function variationFields(root) {
  for (const row of root.querySelectorAll("[data-variation]")) {
    const path = row.dataset.variation;
    const [label, min, max, maxDeviation, factor] = variations[path];
    const title = document.createElement("span");
    title.textContent = label;
    row.append(title);
    for (const [part, hint, lower, upper] of [
      ["base", "значение", min, max], ["deviation", "разброс", 0, maxDeviation],
    ]) {
      const field = document.createElement("input");
      field.type = "number";
      field.min = lower;
      field.max = upper;
      field.step = "any";
      field.dataset.physics = `${path}.${part}`;
      field.dataset.factor = factor;
      field.setAttribute("aria-label", `${label} — ${hint}`);
      row.append(field);
    }
  }
}

export function createPhysicsEditor(root, onChange) {
  variationFields(root);
  const controls = [...root.querySelectorAll("[data-physics]")].map((element) => ({
    element, keys: element.dataset.physics.split("."), factor: Number(element.dataset.factor ?? 1),
  }));
  const sine = root.querySelector("#da-sine");
  const gravityX = root.querySelector('[data-physics="gravity.x"]');
  const intensity = root.querySelector('[data-physics="snowify.intensity"]');
  const images = root.querySelector("#da-images");
  const imageError = root.querySelector("#da-images-error");
  const get = (object, keys) => keys.reduce((value, key) => value[key], object);
  let current;

  function showImageError(message = "") {
    imageError.textContent = message;
    imageError.hidden = !message;
    if (message) images.setAttribute("aria-invalid", "true");
    else images.removeAttribute("aria-invalid");
  }

  function render(physics) {
    root.hidden = !physics;
    if (!physics) return;
    const newImages = physics.emote.customImages.join("\n");
    if (current?.emote.customImages.join("\n") !== newImages) {
      images.value = newImages;
      showImageError();
    }
    current = physics;
    sine.checked = physics.gravity.x === "sin";
    gravityX.disabled = sine.checked;
    intensity.disabled = !physics.snowify.enabled;
    for (const { element, keys, factor } of controls) {
      const value = get(physics, keys);
      if (element.type === "checkbox") element.checked = value;
      else if (element.type === "number") element.value = Number.isFinite(value) ? Number((value * factor).toFixed(8)) : "";
      else element.value = value;
    }
  }

  root.addEventListener("change", (event) => {
    if (!current) return;
    const field = event.target;
    const next = structuredClone(current);
    if (field === sine) {
      next.gravity.x = sine.checked ? "sin" : 0;
    } else if (field === images) {
      const lines = images.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const parsed = lines.map((line) => customImageUrl(line));
      if (lines.length > customImageLimit || parsed.some((url) => !url)) {
        showImageError(`Введите до ${customImageLimit} HTTPS-ссылок длиной до ${customImageLength} символов каждая.`);
        return;
      }
      showImageError();
      next.emote.customImages = parsed;
    } else {
      const control = controls.find(({ element }) => element === field);
      if (!control) return;
      const { keys, factor } = control;
      const parent = get(next, keys.slice(0, -1));
      const key = keys.at(-1);
      if (field.type === "number") {
        if (!Number.isFinite(field.valueAsNumber)) {
          render(current);
          return;
        }
        parent[key] = field.valueAsNumber / factor;
      } else {
        parent[key] = field.type === "checkbox" ? field.checked : field.value;
      }
    }
    onChange(normalizePhysics(next));
  });

  root.querySelector("#da-reset").addEventListener("click", () => {
    images.value = "";
    showImageError();
    onChange(normalizePhysics({}));
  });

  return render;
}
