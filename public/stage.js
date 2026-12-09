import { clamp } from "./config.js";
import { resolveCollisions } from "./physics.js";

const random = (min, max) => min + Math.random() * (max - min);
const sample = ({ base, deviation }) => random(base - deviation, base + deviation);
const radians = (degrees) => degrees * Math.PI / 180;
const point = (x, y, angle = 0, scale = 1) =>
  `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) rotate(${angle}deg) scale(${scale})`;
const mergeMotion = {
  gravity: { x: 0, y: 0 },
  screenBorder: { withLeft: true, withRight: true, withTop: true, withBottom: true },
  animation: { type: "fade" },
};

export function emoteImage(emote) {
  const image = new Image();
  image.alt = emote.name;
  image.src = emote.url;
  image.draggable = false;
  image.decoding = "async";
  return image;
}

function emoteNode(emote) {
  const element = document.createElement("span");
  element.className = "particle";
  const layers = [emote, ...(emote.layers ?? []).slice(0, 4)];
  for (const layer of layers) element.append(emoteImage(layer));
  return element;
}

export function emoteDimensions(frame, imageWidth, imageHeight, stageWidth) {
  const wideLimit = Math.min(frame.height * 4, stageWidth / 4);
  const maxWidth = Math.min(stageWidth, Math.max(frame.width, wideLimit));
  const desiredWidth = Math.max(frame.width, frame.height * imageWidth / imageHeight);
  const width = Math.min(desiredWidth, maxWidth);
  return { width, height: frame.height * width / desiredWidth, maxWidth };
}

function keyframes(effect, width, height, index) {
  const x = random(width * 0.1, width * 0.9);
  const swing = random(-width * 0.09, width * 0.09);
  const rotation = random(-45, 45);
  if (effect === "rain") {
    return [
      { transform: point(x, -70, rotation), opacity: 0 },
      { transform: point(x + swing / 3, height * 0.2, 0), opacity: 1, offset: 0.25 },
      { transform: point(x + swing, height + 70, -rotation), opacity: 0.9 },
    ];
  }
  if (effect === "float") {
    return [
      { transform: point(x, height + 70, rotation / 2, 0.8), opacity: 0 },
      { transform: point(x + swing, height * 0.66), opacity: 1, offset: 0.28 },
      { transform: point(x - swing / 2, height * 0.25, -rotation / 2), opacity: 1, offset: 0.68 },
      { transform: point(x, -45, rotation / 2, 0.75), opacity: 0 },
    ];
  }
  const direction = index % 2 ? 1 : -1;
  return [
    { transform: point(width * 0.5, height * 0.61, 0, 0.15), opacity: 0 },
    { transform: point(x, random(height * 0.16, height * 0.69), rotation, 1.06), opacity: 1,
      easing: "cubic-bezier(.15,.64,.32,1)", offset: 0.28 },
    { transform: point(x + swing / 2, height * 0.66, rotation + direction * 13), opacity: 1, offset: 0.65 },
    { transform: point(x + swing, height * 0.97, rotation + direction * 28, 0.72), opacity: 0 },
  ];
}

function roleSize(badges) {
  if (badges.includes("broadcaster/")) return 1.25;
  if (badges.includes("moderator/")) return 1;
  if (badges.includes("subscriber/") || badges.includes("founder/")) return 0.75;
  return 0.5;
}

function aggregate(emotes, { withAggregation, withExternalAggregation }) {
  const grouped = new Map();
  const particles = [];
  for (const emote of emotes) {
    const shouldGroup = emote.source === "twitch" ? withAggregation : withExternalAggregation;
    if (!shouldGroup) {
      particles.push(emote);
      continue;
    }
    const key = JSON.stringify([emote.source, emote.url, ...(emote.layers ?? []).map((layer) => layer.url)]);
    const item = grouped.get(key);
    if (item) {
      item.count++;
      continue;
    }
    const particle = { ...emote, count: 1 };
    grouped.set(key, particle);
    particles.push(particle);
  }
  return particles;
}

function physicsBody(node, options, lifetime, stage, frame) {
  const { emote, force } = options;
  const { width, height, ratio } = stage;
  const angle = radians(sample({ base: force.angle, deviation: force.angularDeviation }));
  const density = Math.max(0.005, sample(emote.density));
  const speed = Math.min(1400, force.module * 17000 * 0.055 / density) * ratio;
  const radiusX = emote.size.frameless ? 5 * ratio : frame.width / 2;
  const radiusY = emote.size.frameless ? 5 * ratio : frame.height / 2;
  return {
    node, options, lifetime, age: 0, ratio,
    x: (0.5 + sample(emote.position.x)) * width, y: (0.5 + sample(emote.position.y)) * height,
    vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
    angle: sample(emote.angle), spin: 0,
    radiusX, radiusY, inverseMass: 1 / (density * radiusX * radiusY),
    air: clamp(sample(emote.frictionAir), 0, 1),
    friction: clamp(sample(emote.friction), 0, 1),
    staticFriction: clamp(sample(emote.frictionStatic), 0, 1),
    bounce: clamp(sample(emote.restitution), 0, 1),
    opacity: clamp(sample(emote.opacity), 0, 1),
  };
}

function mergeBody(node, lifetime, { width, height, ratio }, frame, direction) {
  const offsetX = Math.cos(direction) * width * 0.39;
  const offsetY = Math.sin(direction) * height * 0.39;
  const flightTime = Math.min(1.35, lifetime * 0.6);
  return {
    node, options: mergeMotion, merging: true, lifetime, age: 0, ratio,
    x: width / 2 + offsetX, y: height / 2 + offsetY,
    vx: -offsetX / flightTime, vy: -offsetY / flightTime,
    angle: 0, spin: 0, radiusX: frame.width / 2, radiusY: frame.height / 2,
    inverseMass: 4 / (frame.width * frame.height),
    air: 0, friction: 0, staticFriction: 0, bounce: 1, opacity: 1,
  };
}

function sizeMergeBody(body, width, height) {
  if (!width || !height) return;
  const fit = Math.min(1, width * 0.4 / body.radiusX, height * 0.4 / body.radiusY);
  body.radiusX *= fit;
  body.radiusY *= fit;
  body.node.style.width = `${body.radiusX * 2}px`;
  body.node.style.height = `${body.radiusY * 2}px`;
  body.node.style.setProperty("--merge-inset", `${Math.min(body.radiusX, body.radiusY) * 0.12}px`);
}

function mergeTiles(node) {
  if (node.classList.contains("particle-merged")) return [...node.children];
  const tile = document.createElement("span");
  tile.className = "merge-tile";
  tile.append(...node.children);
  return [tile];
}

function moveBody(body, delta) {
  const { gravity } = body.options;
  body.age += delta;
  const gx = gravity.x === "sin" ? Math.sin(body.age * 3) : gravity.x;
  const drag = Math.pow(1 - body.air, delta * 60);
  body.vx = (body.vx + gx * 1000 * delta * body.ratio) * drag;
  body.vy = (body.vy + gravity.y * 1000 * delta * body.ratio) * drag;
  body.x += body.vx * delta;
  body.y += body.vy * delta;
  body.angle += body.spin * delta;
}

function constrainBody(body, width, height) {
  const { screenBorder } = body.options;
  const left = screenBorder.withLeft && body.x < body.radiusX;
  const right = screenBorder.withRight && body.x > width - body.radiusX;
  const top = screenBorder.withTop && body.y < body.radiusY;
  const bottom = screenBorder.withBottom && body.y > height - body.radiusY;
  if (left || right) {
    body.x = left ? body.radiusX : width - body.radiusX;
    body.vx = Math.abs(body.vx) * body.bounce * (left ? 1 : -1);
    body.vy *= 1 - body.friction;
  }
  if (top || bottom) {
    body.y = top ? body.radiusY : height - body.radiusY;
    body.vy = Math.abs(body.vy) * body.bounce * (top ? 1 : -1);
    body.vx = Math.abs(body.vx) < body.staticFriction * 28 ? 0 : body.vx * (1 - body.friction);
    body.spin += (clamp(body.vx * 0.3, -120, 120) - body.spin) * body.friction;
  }
}

function renderBody(body) {
  const { animation } = body.options;
  const fade = body.merging ? Math.min(0.45, body.lifetime * 0.22) : 0.45;
  const ending = clamp(1 - (body.lifetime - body.age) / fade, 0, 1);
  const scale = { grow: 1 + ending * 0.6, shrink: 1 - ending, explode: 1 + ending ** 2 * 1.4 }[animation.type] ?? 1;
  const pulse = body.mergedAt === undefined ? 1 : 1 + 0.13 * Math.max(0, 1 - (body.age - body.mergedAt) / 0.24) ** 2;
  body.node.style.transform = point(body.x, body.y, body.angle, scale * pulse);
  body.node.style.opacity = body.opacity * (1 - ending);
}

export function createStage(root, referenceWidth = 0) {
  const active = new Map();
  const bodies = new Map();
  let retained = 0;
  let mergeAngle = 0;
  let animationFrame = 0;
  let previous = 0;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  function remove(node) {
    retained -= active.get(node) ?? 0;
    active.delete(node);
    bodies.delete(node);
    node.remove();
  }

  function combine(a, b, width, height) {
    const share = a.inverseMass / (a.inverseMass + b.inverseMass);
    a.x += (b.x - a.x) * share;
    a.y += (b.y - a.y) * share;
    a.vx += (b.vx - a.vx) * share;
    a.vy += (b.vy - a.vy) * share;
    a.inverseMass *= 1 - share;
    a.radiusX = Math.hypot(a.radiusX, b.radiusX);
    a.radiusY = Math.hypot(a.radiusY, b.radiusY);
    a.lifetime = Math.max(a.lifetime, a.age + b.lifetime - b.age);
    a.mergedAt = a.age;

    const tiles = [...mergeTiles(a.node), ...mergeTiles(b.node)];
    a.node.classList.add("particle-merged");
    a.node.append(...tiles);
    a.node.style.setProperty("--merge-columns", Math.ceil(Math.sqrt(tiles.length)));
    sizeMergeBody(a, width, height);

    active.set(a.node, active.get(a.node) + active.get(b.node));
    active.set(b.node, 0);
    remove(b.node);
  }

  function draw(now) {
    const delta = clamp((now - previous) / 1000, 0, 0.05);
    previous = now;
    const { clientWidth, clientHeight } = root;
    const particles = [...bodies.values()];
    let steps = Math.max(1, Math.ceil(delta * 240));
    const merge = (a, b) => combine(a, b, clientWidth, clientHeight);
    for (const body of particles) {
      if (!body.merging) continue;
      if (body.radiusX > clientWidth * 0.4 || body.radiusY > clientHeight * 0.4) {
        sizeMergeBody(body, clientWidth, clientHeight);
      }
      const speed = Math.max(Math.abs(body.vx) / body.radiusX, Math.abs(body.vy) / body.radiusY);
      steps = Math.max(steps, Math.ceil(delta * speed));
    }
    for (let step = 0; step < steps; step++) {
      for (const body of particles) moveBody(body, delta / steps);
      resolveCollisions(particles, merge);
      for (const body of particles) constrainBody(body, clientWidth, clientHeight);
    }
    for (const [node, body] of bodies) {
      if (body.age >= body.lifetime) remove(node);
      else renderBody(body);
    }
    animationFrame = bodies.size ? requestAnimationFrame(draw) : 0;
  }

  function add(node) {
    if (retained >= 120) {
      const oldest = active.keys().next().value;
      oldest.getAnimations().forEach((animation) => animation.cancel());
      remove(oldest);
    }
    active.set(node, 1);
    retained++;
    root.append(node);
  }

  function emit(emotes, settings, { badges = "", demo = false } = {}) {
    const width = root.clientWidth;
    const height = root.clientHeight;
    if (!width || !height) return;
    const ratio = referenceWidth ? width / referenceWidth : 1;
    const stage = { width, height, ratio };
    const { effect } = settings;
    const physics = effect === "da" ? settings.physics : null;
    const frameSize = physics?.emote.size ?? { width: settings.size, height: settings.size };
    const duration = physics?.animation.duration ?? settings.duration * 1000;
    const still = referenceWidth && reducedMotion.matches;
    const images = physics?.emote.customImages;
    const objects = images?.length
      ? emotes.map(({ source }) => ({ source, name: "Изображение", url: images[Math.floor(Math.random() * images.length)] }))
      : emotes;
    const grouped = physics?.emote.withAggregation || physics?.emote.withExternalAggregation;
    const selected = (grouped ? aggregate(objects, physics.emote) : objects).slice(0, settings.limit);
    const direction = mergeAngle;
    if (effect === "merge") mergeAngle += 2.4;
    selected.forEach((emote, index) => {
      const multiplier = physics?.emote.withRoleConsideration ? roleSize(badges) : (emote.count > 1 ? 1 + Math.log2(emote.count) * 0.3 : 1);
      const frame = { width: frameSize.width * ratio * multiplier, height: frameSize.height * ratio * multiplier };
      const node = emoteNode(emote);
      const image = node.firstElementChild;
      add(node);

      function startEmote() {
        if (!active.has(node)) return;
        if (!image.naturalWidth || !image.naturalHeight) {
          remove(node);
          return;
        }
        const dimensions = emoteDimensions(frame, image.naturalWidth, image.naturalHeight, width);
        node.style.width = `${dimensions.width}px`;
        node.style.height = `${dimensions.height}px`;
        node.style.setProperty("--emote-max-width", `${dimensions.maxWidth}px`);
        if ((physics || effect === "merge") && !still) {
          const body = physics
            ? physicsBody(node, physics, duration / 1000, stage, dimensions)
            : mergeBody(node, duration / 1000, stage, dimensions, direction + index * 2 * Math.PI / selected.length);
          if (body.merging) sizeMergeBody(body, width, height);
          constrainBody(body, width, height);
          renderBody(body);
          bodies.set(node, body);
          if (!animationFrame) {
            previous = performance.now();
            animationFrame = requestAnimationFrame(draw);
          }
          return;
        }

        const spot = point(random(width * 0.15, width * 0.85), random(height * 0.2, height * 0.8));
        const motion = still ? [{ transform: spot, opacity: 1 }, { transform: spot, opacity: 0 }]
          : keyframes(effect, width, height, index);
        const animation = node.animate(motion, {
          duration, delay: still ? 0 : index * (demo ? 35 : 16), fill: "both",
          easing: effect === "burst" ? "cubic-bezier(.13,.75,.32,1)" : "linear",
        });
        animation.onfinish = () => remove(node);
      }

      if (image.complete) startEmote();
      else {
        image.addEventListener("load", startEmote, { once: true });
        image.addEventListener("error", () => remove(node), { once: true });
      }
    });
  }

  function snow(intensity) {
    const width = root.clientWidth;
    const height = root.clientHeight;
    const node = document.createElement("i");
    const size = random(3, 10) * (referenceWidth ? width / referenceWidth : 1);
    node.className = "snow";
    node.style.width = node.style.height = `${size}px`;
    add(node);
    const animation = node.animate(keyframes("rain", width, height, 0), {
      duration: random(5000, 8500) / (0.65 + intensity * 0.35), fill: "both",
    });
    animation.onfinish = () => remove(node);
  }

  function clear() {
    for (const node of active.keys()) {
      node.getAnimations().forEach((animation) => animation.cancel());
      remove(node);
    }
    cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    mergeAngle = 0;
  }

  return { emit, clear, snow };
}
