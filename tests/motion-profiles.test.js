import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  curve,
  moveTime,
  rampedPush,
  rockStack,
  sample,
  sCurve,
  stack,
  stretch,
  tippingAcceleration,
  trapezoid,
} from '../src/js/motion-profiles-math.js';

const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected}`);

const cases = [];
for (const d of [0.1, 0.5, 1.125, 2, 6])
  for (const v of [0.5, 1.5, 4]) for (const a of [0.5, 2, 6]) cases.push([d, v, a]);

function check(profile, d, v, a, j = Infinity) {
  near(profile.distance, d);
  near(sample(profile, profile.time - 1e-9).v, 0, 1e-6);
  near(Math.max(...curve(profile, 'v').map((p) => p[1])), profile.peak);
  const h = 1e-5;
  for (let i = 1; i < 200; i++) {
    const t = (profile.time * i) / 200;
    const now = sample(profile, t);
    assert.ok(now.v <= v + 1e-9 && now.v >= -1e-9);
    assert.ok(Math.abs(now.a) <= a + 1e-9 && Math.abs(now.j) <= j + 1e-9);
    if (profile.segments.some(({ start }) => Math.abs(start - t) < 2 * h)) continue;
    const [before, after] = [sample(profile, t - h), sample(profile, t + h)];
    near((after.x - before.x) / (2 * h), now.v, 1e-6);
    near((after.v - before.v) / (2 * h), now.a, 1e-6);
    near((after.a - before.a) / (2 * h), now.j, 1e-5);
  }
}

test('trapezoids cover the distance within the limits, in the shortest time', () => {
  for (const [d, v, a] of cases) {
    const profile = trapezoid(d, v, a);
    check(profile, d, v, a);
    near(profile.time, moveTime(d, v, a));
    assert.equal(profile.triangle, d <= v ** 2 / a);
  }
  near(moveTime(3, 1.5, 2), 2.75); // the example in the text
});

test('S-curves cover the distance within the limits, and are never faster', () => {
  for (const [d, v, a] of cases) {
    for (const j of [1, 5, 40]) {
      const profile = sCurve(d, v, a, j);
      check(profile, d, v, a, j);
      assert.ok(profile.time >= moveTime(d, v, a));
    }
    near(sCurve(d, v, a, 1e7).time, moveTime(d, v, a), 1e-4);
  }
  // Reaching both limits costs exactly a / j more.
  near(sCurve(6, 1.5, 2, 10).time, moveTime(6, 1.5, 2) + 2 / 10);
});

test('a stretched profile takes the given time and stays consistent', () => {
  const profile = trapezoid(1, 1, 2);
  const slow = stretch(profile, profile.time * 2);
  check(slow, 1, 0.5, 0.5);
});

test('a sudden push overshoots as theory says, and one rock of easing removes it', () => {
  const overshoot = Math.exp((-Math.PI * stack.damping) / Math.sqrt(1 - stack.damping ** 2));
  near(rockStack(rampedPush(1, 0, 2), stack, 0).peak, 1 + overshoot, 0.01);
  assert.ok(rockStack(rampedPush(1, 1 / stack.frequency, 2), stack, 0).peak < 1.1);
  near(tippingAcceleration(stack), 2.943);
});

test('the design goal needs a jerk limit, and is not met on load', () => {
  const stands = (profile) => rockStack(profile).fallTime === null;
  let best = Infinity;
  for (let v = 5; v <= 40; v++) {
    for (let a = 5; a <= 60; a++) {
      const profile = trapezoid(2, v / 10, a / 10);
      if (profile.time < best && stands(profile)) best = profile.time;
    }
  }
  assert.ok(best > 2.25 && best < 2.35, `best trapezoid ${best}`);
  const answer = sCurve(2, 2.5, 2.5, 10);
  assert.ok(answer.time < 2.15 && stands(answer));
  assert.ok(trapezoid(2, 1.2, 1.2).time > 2.15);
});
