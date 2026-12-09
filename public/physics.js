import { clamp } from "./config.js";

function collide(a, b, merge) {
  if (a.merging !== b.merging) return;
  const dx = b.x - a.x;
  const overlapX = a.radiusX + b.radiusX - Math.abs(dx);
  if (overlapX <= 0) return;
  const dy = b.y - a.y;
  const overlapY = a.radiusY + b.radiusY - Math.abs(dy);
  if (overlapY <= 0) return;

  if (a.merging) {
    if (a.age >= a.lifetime || b.age >= b.lifetime) return;
    merge(a, b);
    return true;
  }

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

export function resolveCollisions(bodies, merge) {
  for (let first = 0; first < bodies.length; first++) {
    for (let second = first + 1; second < bodies.length; second++) {
      if (collide(bodies[first], bodies[second], merge)) bodies.splice(second--, 1);
    }
  }
}
