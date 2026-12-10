import { clamp, referenceStage } from "./config.js";
import { resolveCollisions } from "./physics.js";

const random = (min, max) => min + Math.random() * (max - min);
const sample = ({ base, deviation }) => random(base - deviation, base + deviation);
const radians = (degrees) => degrees * Math.PI / 180;
const point = (x, y, angle = 0, scale = 1) =>
  `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) rotate(${angle}deg) scale(${scale})`;
const pose = (x, y, angle, scale, opacity, offset, easing) => ({ x, y, angle, scale, opacity, offset, easing });
const burstEasing = [0.13, 0.75, 0.32, 1];
const burstLaunchEasing = [0.15, 0.64, 0.32, 1];
const cssEasing = (curve) => curve ? `cubic-bezier(${curve.join(",")})` : "linear";
const growthDuration = 0.18;

function stageScale(width, height) {
  return Math.min(width / referenceStage.width, height / referenceStage.height);
}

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

function motionPath(effect, width, height, index) {
  const x = random(width * 0.1, width * 0.9);
  const swing = random(-width * 0.09, width * 0.09);
  const rotation = random(-45, 45);
  if (effect === "rain") {
    return [
      pose(x, -70, rotation, 1, 0, 0),
      pose(x + swing / 3, height * 0.2, 0, 1, 1, 0.25),
      pose(x + swing, height + 70, -rotation, 1, 0.9, 1),
    ];
  }
  if (effect === "float") {
    return [
      pose(x, height + 70, rotation / 2, 0.8, 0, 0),
      pose(x + swing, height * 0.66, 0, 1, 1, 0.28),
      pose(x - swing / 2, height * 0.25, -rotation / 2, 1, 1, 0.68),
      pose(x, -45, rotation / 2, 0.75, 0, 1),
    ];
  }
  const direction = index % 2 ? 1 : -1;
  return [
    pose(width * 0.5, height * 0.61, 0, 0.15, 0, 0, burstLaunchEasing),
    pose(x, random(height * 0.16, height * 0.69), rotation, 1.06, 1, 0.28),
    pose(x + swing / 2, height * 0.66, rotation + direction * 13, 1, 1, 0.65),
    pose(x + swing, height * 0.97, rotation + direction * 28, 0.72, 0, 1),
  ];
}

function animationFrames(path) {
  return path.map(({ x, y, angle, scale, opacity, offset, easing }) => ({
    transform: point(x, y, angle, scale), opacity, offset, easing: cssEasing(easing),
  }));
}

function bezier(t, first, second) {
  const remaining = 1 - t;
  return t * (3 * remaining * (remaining * first + t * second) + t * t);
}

function ease(progress, curve) {
  if (!curve || progress <= 0 || progress >= 1) return progress;
  const [x1, y1, x2, y2] = curve;
  // Find the parameter for the CSS curve's horizontal coordinate.
  let low = 0;
  let high = 1;
  for (let step = 0; step < 16; step++) {
    const mid = (low + high) / 2;
    if (bezier(mid, x1, x2) < progress) low = mid;
    else high = mid;
  }
  return bezier((low + high) / 2, y1, y2);
}

function samplePath({ path, duration, easing }, elapsed) {
  const progress = ease(clamp(elapsed / duration, 0, 1), easing);
  const next = path.findIndex((frame, index) => index > 0 && frame.offset >= progress);
  const from = path[next - 1];
  const to = path[next];
  const mix = ease((progress - from.offset) / (to.offset - from.offset), from.easing);
  return {
    x: from.x + (to.x - from.x) * mix,
    y: from.y + (to.y - from.y) * mix,
    angle: from.angle + (to.angle - from.angle) * mix,
    scale: from.scale + (to.scale - from.scale) * mix,
    opacity: from.opacity + (to.opacity - from.opacity) * mix,
  };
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

function physicsBody(particle, options, lifetime, stage) {
  const { emote, force } = options;
  const { dimensions: frame } = particle;
  const { width, height, ratio } = stage;
  const angle = radians(sample({ base: force.angle, deviation: force.angularDeviation }));
  const density = Math.max(0.005, sample(emote.density));
  const speed = Math.min(1400, force.module * 17000 * 0.055 / density) * ratio;
  const radiusX = emote.size.frameless ? 5 * ratio : frame.width / 2;
  const radiusY = emote.size.frameless ? 5 * ratio : frame.height / 2;
  return {
    ...particle, options, lifetime, age: 0, ratio,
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

function sizeParticle({ node, dimensions }, scale, stageWidth) {
  node.style.width = `${dimensions.width * scale}px`;
  node.style.height = `${dimensions.height * scale}px`;
  node.style.setProperty("--emote-max-width", `${Math.min(dimensions.maxWidth * scale, stageWidth)}px`);
}

function guidedBody(particle, path, duration, delay, easing) {
  const frame = path[0];
  const { width, height } = particle.dimensions;
  return {
    ...particle, mergeOnly: true, age: 0, lifetime: duration + delay,
    guide: { path, duration, easing, start: delay, pose: frame, vx: 0, vy: 0 },
    x: frame.x, y: frame.y, vx: 0, vy: 0, angle: frame.angle, motionScale: frame.scale,
    radiusX: width * frame.scale / 2, radiusY: height * frame.scale / 2,
    inverseMass: 1 / particle.area, opacity: frame.opacity,
  };
}

function moveGuided(body, delta) {
  const { guide } = body;
  const next = samplePath(guide, body.age - guide.start);
  guide.vx = (next.x - guide.pose.x) / delta;
  guide.vy = (next.y - guide.pose.y) / delta;
  guide.pose = next;

  let { x, y } = next;
  if (guide.impact) {
    const { age, x: offsetX, y: offsetY, vx, vy } = guide.impact;
    const elapsed = body.age - age;
    const damping = 5;
    const decay = Math.exp(-damping * elapsed);
    // Continue from the impact position and velocity, then ease back towards the preset's path.
    x += (offsetX + (vx + damping * offsetX) * elapsed) * decay;
    y += (offsetY + (vy + damping * offsetY) * elapsed) * decay;
  }
  body.vx = (x - body.x) / delta;
  body.vy = (y - body.y) / delta;
  body.x = x;
  body.y = y;
  body.angle = next.angle;
  body.motionScale = cappedMotionScale(body, next.scale);
  body.radiusX = body.dimensions.width * body.scale * body.motionScale / 2;
  body.radiusY = body.dimensions.height * body.scale * body.motionScale / 2;
  body.opacity = next.opacity;
}

function moveBody(body, delta) {
  body.age += delta;
  if (body.growth) {
    const { start, from, to } = body.growth;
    const progress = clamp((body.age - start) / growthDuration, 0, 1);
    const scale = to - (to - from) * (1 - progress) ** 3;
    body.radiusX *= scale / body.scale;
    body.radiusY *= scale / body.scale;
    body.scale = scale;
    if (progress === 1) body.growth = null;
  }
  if (body.guide) {
    moveGuided(body, delta);
    return;
  }
  const { gravity } = body.options;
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

function fadeProgress(body) {
  return clamp(1 - (body.lifetime - body.age) / 0.45, 0, 1);
}

function visibleInFrame(body, width, height) {
  const opacity = body.guide ? body.opacity : body.opacity * (1 - fadeProgress(body));
  return opacity >= 0.1 && body.x >= 0 && body.x < width && body.y >= 0 && body.y < height;
}

function visualRadii(body) {
  const scale = body.scale * (body.motionScale ?? 1) / 2;
  const angle = radians(body.angle);
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  const { width, height } = body.dimensions;
  return { x: (width * cos + height * sin) * scale, y: (width * sin + height * cos) * scale };
}

function mergeScaleLimit({ dimensions, mergeMaxSize }) {
  return mergeMaxSize / Math.max(dimensions.width, dimensions.height);
}

function cappedMotionScale(body, scale) {
  const { width, height } = body.dimensions;
  if (body.area === width * height) return scale;
  return Math.min(scale, mergeScaleLimit(body) / body.scale);
}

function atMergeLimit(body) {
  return (body.growth?.to ?? body.scale) >= mergeScaleLimit(body);
}

function chooseSurvivor(a, b) {
  if (!a.seenApart.has(b) || !b.seenApart.has(a)) return null;
  const aAtLimit = atMergeLimit(a);
  const bAtLimit = atMergeLimit(b);
  if (!aAtLimit && !bAtLimit) return a;
  if (!a.absorbAtLimit || !b.absorbAtLimit) return null;
  if (!aAtLimit) return b;
  if (!bAtLimit) return a;
  const sizeA = Math.max(a.dimensions.width, a.dimensions.height) * (a.growth?.to ?? a.scale);
  const sizeB = Math.max(b.dimensions.width, b.dimensions.height) * (b.growth?.to ?? b.scale);
  return sizeB > sizeA ? b : a;
}

function renderBody(body) {
  if (body.guide) {
    body.node.style.transform = point(body.x, body.y, body.angle, body.motionScale);
    body.node.style.opacity = body.opacity;
    return;
  }
  const { animation } = body.options;
  const ending = fadeProgress(body);
  const scale = { grow: 1 + ending * 0.6, shrink: 1 - ending, explode: 1 + ending ** 2 * 1.4 }[animation.type] ?? 1;
  body.node.style.transform = point(body.x, body.y, body.angle, cappedMotionScale(body, scale));
  body.node.style.opacity = body.opacity * (1 - ending);
}

export function createStage(root, { preview = false } = {}) {
  const active = new Set();
  const bodies = new Map();
  let animationFrame = 0;
  let previous = 0;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  function remove(node) {
    node.getAnimations().forEach((animation) => animation.cancel());
    active.delete(node);
    bodies.delete(node);
    node.remove();
  }

  function grow(a, b, width, height) {
    const { width: baseWidth, height: baseHeight } = a.dimensions;
    a.area += b.area;
    const limit = Math.max(1, Math.min(width / baseWidth, height / baseHeight, mergeScaleLimit(a)));
    const to = Math.max(a.scale, Math.min(limit, Math.sqrt(a.area / (baseWidth * baseHeight))));
    a.growth = { start: a.age, from: a.scale, to };
  }

  function combineBodies(a, b, width, height) {
    const grows = !atMergeLimit(a);
    const remaining = a.age + b.lifetime - b.age;
    if (a.guide) {
      if (grows && remaining > a.lifetime) {
        a.guide = b.guide;
        a.guide.start += a.age - b.age;
      }
      const { guide } = a;
      a.angle = guide.pose.angle;
      a.opacity = guide.pose.opacity;
      guide.impact = {
        age: a.age, x: a.x - guide.pose.x, y: a.y - guide.pose.y,
        vx: a.vx - guide.vx, vy: a.vy - guide.vy,
      };
    }
    if (grows) {
      a.lifetime = Math.max(a.lifetime, remaining);
      grow(a, b, width, height);
    }
    if (a.guide) {
      const scale = cappedMotionScale(a, a.guide.pose.scale);
      a.radiusX *= scale / a.motionScale;
      a.radiusY *= scale / a.motionScale;
      a.motionScale = scale;
    }
    a.contactReady = false;
    a.renderedInFrame = false;
    remove(b.node);
  }

  function rememberVisibleSeparation(visible) {
    for (const group of visible.values()) {
      for (let first = 0; first < group.length; first++) {
        const [a, radiusA] = group[first];
        for (let second = first + 1; second < group.length; second++) {
          const [b, radiusB] = group[second];
          if (Math.abs(a.x - b.x) > radiusA.x + radiusB.x || Math.abs(a.y - b.y) > radiusA.y + radiusB.y) {
            a.seenApart.add(b);
            b.seenApart.add(a);
          }
        }
      }
    }
  }

  function scheduleDraw() {
    if (!animationFrame) {
      previous = performance.now();
      animationFrame = requestAnimationFrame(draw);
    }
  }

  function draw(now) {
    const delta = clamp((now - previous) / 1000, 0, 0.05);
    previous = now;
    const { clientWidth, clientHeight } = root;
    const particles = [...bodies.values()];
    if (particles.length && delta > 0) {
      const steps = Math.max(1, Math.ceil(delta * 240));
      const merge = (a, b) => combineBodies(a, b, clientWidth, clientHeight);
      for (let step = 0; step < steps; step++) {
        for (const body of particles) {
          moveBody(body, delta / steps);
          if (body.mergeKey) {
            body.contactReady = body.renderedInFrame === true && visibleInFrame(body, clientWidth, clientHeight);
          }
        }
        resolveCollisions(particles, merge, chooseSurvivor);
        for (const body of particles) {
          if (!body.guide) constrainBody(body, clientWidth, clientHeight);
        }
      }
    }
    const visible = new Map();
    for (const [node, body] of bodies) {
      if (body.age >= body.lifetime) {
        remove(node);
        continue;
      }
      if (body.renderedScale !== body.scale) {
        sizeParticle(body, body.scale, clientWidth);
        body.renderedScale = body.scale;
      }
      renderBody(body);
      if (!body.mergeKey) continue;
      const inFrame = visibleInFrame(body, clientWidth, clientHeight);
      if (!inFrame && body.renderedInFrame) body.seenApart = new WeakSet();
      body.renderedInFrame = inFrame;
      if (!inFrame) continue;
      if (!visible.has(body.mergeKey)) visible.set(body.mergeKey, []);
      visible.get(body.mergeKey).push([body, visualRadii(body)]);
    }
    rememberVisibleSeparation(visible);
    animationFrame = bodies.size ? requestAnimationFrame(draw) : 0;
  }

  function add(node) {
    if (active.size >= 120) remove(active.values().next().value);
    active.add(node);
    root.append(node);
  }

  function emit(emotes, settings, { badges = "", demo = false } = {}) {
    const width = root.clientWidth;
    const height = root.clientHeight;
    if (!width || !height) return;
    const ratio = stageScale(width, height);
    const mergeMaxSize = settings.mergeMaxSize == null ? Infinity : settings.mergeMaxSize * ratio;
    const stage = { width, height, ratio };
    const { effect } = settings;
    const physics = effect === "da" ? settings.physics : null;
    const frameSize = physics?.emote.size ?? { width: settings.size, height: settings.size };
    const duration = physics?.animation.duration ?? settings.duration * 1000;
    const still = preview && reducedMotion.matches;
    const images = physics?.emote.customImages;
    const objects = images?.length
      ? emotes.map(({ source }) => ({ source, name: "Изображение", url: images[Math.floor(Math.random() * images.length)] }))
      : emotes;
    const grouped = !settings.merge && (physics?.emote.withAggregation || physics?.emote.withExternalAggregation);
    const selected = (grouped ? aggregate(objects, physics.emote) : objects).slice(0, settings.limit);
    selected.forEach((emote, index) => {
      const multiplier = physics?.emote.withRoleConsideration ? roleSize(badges) : (emote.count > 1 ? 1 + Math.log2(emote.count) * 0.3 : 1);
      const frame = { width: frameSize.width * ratio * multiplier, height: frameSize.height * ratio * multiplier };
      const node = emoteNode(emote);
      const mergeKey = settings.merge && !still ? JSON.stringify(
        [emote.url, ...(emote.layers ?? []).slice(0, 4).map((layer) => layer.url)],
      ) : "";
      const image = node.firstElementChild;
      add(node);

      function startEmote() {
        if (!active.has(node)) return;
        if (!image.naturalWidth || !image.naturalHeight) {
          remove(node);
          return;
        }
        const dimensions = emoteDimensions(frame, image.naturalWidth, image.naturalHeight, width);
        const particle = {
          node, dimensions, mergeKey, area: dimensions.width * dimensions.height, scale: 1, renderedScale: 1,
          mergeMaxSize, absorbAtLimit: settings.mergeAbsorbAtLimit === true, seenApart: mergeKey ? new WeakSet() : null,
        };
        sizeParticle(particle, 1, width);
        if (physics && !still) {
          const body = physicsBody(particle, physics, duration / 1000, stage);
          constrainBody(body, width, height);
          renderBody(body);
          bodies.set(node, body);
          scheduleDraw();
          return;
        }

        const delay = still ? 0 : index * (demo ? 35 : 16);
        const easing = effect === "burst" ? burstEasing : undefined;
        const path = still ? null : motionPath(effect, width, height, index);
        if (mergeKey) {
          const body = guidedBody(particle, path, duration / 1000, delay / 1000, easing);
          renderBody(body);
          bodies.set(node, body);
          scheduleDraw();
          return;
        }

        const spot = point(random(width * 0.15, width * 0.85), random(height * 0.2, height * 0.8));
        const motion = path ? animationFrames(path) : [{ transform: spot, opacity: 1 }, { transform: spot, opacity: 0 }];
        const animation = node.animate(motion, {
          duration, delay, fill: "both", easing: cssEasing(easing),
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
    const size = random(3, 10) * stageScale(width, height);
    node.className = "snow";
    node.style.width = node.style.height = `${size}px`;
    add(node);
    const animation = node.animate(animationFrames(motionPath("rain", width, height, 0)), {
      duration: random(5000, 8500) / (0.65 + intensity * 0.35), fill: "both",
    });
    animation.onfinish = () => remove(node);
  }

  function clear() {
    for (const node of active) remove(node);
    cancelAnimationFrame(animationFrame);
    animationFrame = 0;
  }

  return { emit, clear, snow };
}
