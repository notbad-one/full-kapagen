import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveCollisions } from "../public/physics.js";

const body = (properties = {}) => ({
  x: 0, y: 0, vx: 0, vy: 0, radiusX: 10, radiusY: 10,
  inverseMass: 1, bounce: 1, friction: 0, ...properties,
});

test("overlapping emotes bounce apart and conserve speed in an elastic collision", () => {
  const left = body({ vx: 60 });
  const right = body({ x: 18, vx: -40 });
  resolveCollisions([left, right]);
  assert.equal(right.x - left.x, 20);
  assert.equal(left.vx, -40);
  assert.equal(right.vx, 60);
});

test("emotes that are separating keep their velocities while overlap is corrected", () => {
  const upper = body({ vy: -25, inverseMass: 0.25 });
  const lower = body({ y: 15, vy: 15 });
  resolveCollisions([upper, lower]);
  assert.deepEqual([upper.y, lower.y], [-1, 19]);
  assert.deepEqual([upper.vy, lower.vy], [-25, 15]);
});

test("an inelastic collision respects different masses and tangential friction", () => {
  const light = body({ vx: 10, vy: 4, bounce: 0, friction: 0.5 });
  const heavy = body({ x: 19, inverseMass: 0.25, bounce: 0, friction: 0.5 });
  resolveCollisions([light, heavy]);
  assert.deepEqual([light.vx, heavy.vx], [2, 2]);
  assert(Math.abs(light.vy - heavy.vy) < 1e-10);
});

test("emotes only interact when both rectangles overlap", () => {
  const left = body({ y: 20, vx: 60 });
  const right = body({ x: 10, vx: -40 });
  const before = structuredClone([left, right]);
  resolveCollisions([left, right]);
  assert.deepEqual([left, right], before);
});

test("merged bodies consume each overlapping partner once and can merge again", () => {
  const first = body({ mergeKey: "emote", age: 0, lifetime: 4 });
  const second = { ...first, x: 16 };
  const third = { ...first, x: 25 };
  const bodies = [first, second, third];
  const consumed = [];
  resolveCollisions(bodies, (survivor, partner) => {
    assert.equal(survivor, first);
    consumed.push(partner);
    survivor.radiusX += partner.radiusX;
  });
  assert.deepEqual(consumed, [second, third]);
  assert.deepEqual(bodies, [first]);
});

test("merges skip distant or expired matches", () => {
  const fresh = body({ mergeKey: "emote", age: 1, lifetime: 4 });
  const bodies = [fresh, { ...fresh, x: 30 }, { ...fresh, age: 4 }];
  resolveCollisions(bodies, () => assert.fail("unexpected merge"));
  assert.equal(bodies.length, 3);
});

test("different images bounce normally with merging enabled", () => {
  const left = body({ mergeKey: "left", age: 1, lifetime: 4, vx: 60 });
  const right = body({ mergeKey: "right", age: 1, lifetime: 4, x: 18, vx: -40 });
  resolveCollisions([left, right], () => assert.fail("unexpected merge"));
  assert.deepEqual([left.vx, right.vx], [-40, 60]);
});

test("guided emotes merge at their center of mass with conserved momentum", () => {
  const left = body({ mergeOnly: true, mergeKey: "match", age: 1, lifetime: 4, vx: 50, vy: 4 });
  const right = { ...left, x: 18, vx: -10, vy: 0, inverseMass: 1 / 3 };
  const bodies = [left, right];
  resolveCollisions(bodies, () => {
    assert.deepEqual([left.x, left.vx, left.vy, left.inverseMass], [13.5, 5, 1, 0.25]);
  });
  assert.deepEqual(bodies, [left]);
});

test("the selected survivor can be the second body in a collision", () => {
  const incoming = body({ mergeKey: "emote", age: 0, lifetime: 4, vx: 30 });
  const capped = { ...incoming, x: 18, vx: 0, inverseMass: 0.5 };
  const bodies = [incoming, capped];
  resolveCollisions(bodies, (survivor, absorbed) => {
    assert.equal(survivor, capped);
    assert.equal(absorbed, incoming);
    assert.equal(survivor.x, 12);
    assert.equal(survivor.vx, 10);
  }, (a, b) => b);
  assert.deepEqual(bodies, [capped]);
});

test("guided emotes do not merge when hidden or already moving apart", () => {
  const left = body({ mergeOnly: true, mergeKey: "match", age: 1, lifetime: 4, vx: -40 });
  const right = { ...left, x: 18, vx: 40 };
  const overlap = [left, right];
  const unexpectedMerge = () => assert.fail("unexpected merge");
  resolveCollisions(overlap, unexpectedMerge);
  right.vx = -60;
  right.contactReady = false;
  resolveCollisions(overlap, unexpectedMerge);
  assert.deepEqual(overlap, [left, right]);
});
