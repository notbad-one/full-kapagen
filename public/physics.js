import { clamp } from "./config.js";

function collide(a, b, merge, chooseSurvivor) {
  if (a.mergeOnly !== b.mergeOnly) return;
  const canMerge = merge && a.mergeKey && a.mergeKey === b.mergeKey &&
    a.age < a.lifetime && b.age < b.lifetime && a.contactReady !== false && b.contactReady !== false;
  if (a.mergeOnly && !canMerge) return;
  const dx = b.x - a.x;
  const overlapX = a.radiusX + b.radiusX - Math.abs(dx);
  if (overlapX <= 0) return;
  const dy = b.y - a.y;
  const overlapY = a.radiusY + b.radiusY - Math.abs(dy);
  if (overlapY <= 0) return;

  const separating = dx * (b.vx - a.vx) + dy * (b.vy - a.vy) > 0;
  const survivor = canMerge && !separating ? chooseSurvivor(a, b) : null;
  if (survivor) {
    const absorbed = survivor === a ? b : a;
    const share = survivor.inverseMass / (survivor.inverseMass + absorbed.inverseMass);
    survivor.x += (absorbed.x - survivor.x) * share;
    survivor.y += (absorbed.y - survivor.y) * share;
    survivor.vx += (absorbed.vx - survivor.vx) * share;
    survivor.vy += (absorbed.vy - survivor.vy) * share;
    survivor.inverseMass *= 1 - share;
    merge(survivor, absorbed);
    return survivor;
  }
  if (a.mergeOnly) return;

  const horizontal = overlapX < overlapY;
  const position = horizontal ? "x" : "y";
  const velocity = horizontal ? "vx" : "vy";
  const tangent = horizontal ? "vy" : "vx";
  const normal = (horizontal ? dx : dy) >= 0 ? 1 : -1;
  const inverseMass = a.inverseMass + b.inverseMass;

  // Move overlapping bodies apart in proportion to their inverse masses.
  const correction = normal * (Math.min(overlapX, overlapY) / inverseMass);
  a[position] -= correction * a.inverseMass;
  b[position] += correction * b.inverseMass;

  const closingSpeed = (a[velocity] - b[velocity]) * normal;
  if (closingSpeed <= 0) return;

  const impulse = closingSpeed * (1 + Math.max(a.bounce, b.bounce)) / inverseMass;
  a[velocity] -= normal * impulse * a.inverseMass;
  b[velocity] += normal * impulse * b.inverseMass;

  const frictionLimit = impulse * Math.min(a.friction, b.friction);
  const friction = clamp((a[tangent] - b[tangent]) / inverseMass, -frictionLimit, frictionLimit);
  a[tangent] -= friction * a.inverseMass;
  b[tangent] += friction * b.inverseMass;
}

export function resolveCollisions(bodies, merge, chooseSurvivor = (a) => a) {
  for (let first = 0; first < bodies.length; first++) {
    for (let second = first + 1; second < bodies.length; second++) {
      const survivor = collide(bodies[first], bodies[second], merge, chooseSurvivor);
      if (survivor) {
        bodies[first] = survivor;
        bodies.splice(second--, 1);
      }
    }
  }
}
