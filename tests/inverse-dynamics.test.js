import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  demo,
  demoLinks,
  energy,
  inverseDynamics,
  moveTorques,
  rodInertia,
  rodWithWeight,
  smoothMove,
  speedTorques,
  splitTorques,
} from '../src/js/inverse-dynamics-math.js';
import { createRandom } from '../src/js/lib/random.js';

const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected}`);
const random = createRandom(4);
const between = (min, max) => min + (max - min) * random();
const randomLink = () => ({
  length: between(0.2, 1),
  mass: between(0.5, 4),
  com: between(0.05, 0.8),
  inertia: between(0.01, 0.3),
});
const randomArm = (count) => ({
  links: Array.from({ length: count }, randomLink),
  angles: Array.from({ length: count }, () => between(-3, 3)),
  speeds: Array.from({ length: count }, () => between(-4, 4)),
  accelerations: Array.from({ length: count }, () => between(-9, 9)),
});

/** The textbook equations of a two-link arm: M(q) q'' + C(q, q') + G(q). */
function closedForm([one, two], [q1, q2], [w1, w2], [a1, a2], g) {
  const coupling = two.mass * one.length * two.com * Math.cos(q2);
  const h = two.mass * one.length * two.com * Math.sin(q2);
  const m22 = two.inertia + two.mass * two.com ** 2;
  const m12 = m22 + coupling;
  const m11 =
    one.inertia + one.mass * one.com ** 2 + two.mass * one.length ** 2 + m22 + 2 * coupling;
  const g2 = two.mass * g * two.com * Math.cos(q1 + q2);
  const g1 = (one.mass * one.com + two.mass * one.length) * g * Math.cos(q1) + g2;
  return [
    m11 * a1 + m12 * a2 - h * (2 * w1 * w2 + w2 ** 2) + g1,
    m12 * a1 + m22 * a2 + h * w1 ** 2 + g2,
  ];
}

test('matches the closed-form equations of a two-link arm', () => {
  for (let i = 0; i < 200; i++) {
    const { links, angles, speeds, accelerations } = randomArm(2);
    const { torques } = inverseDynamics(links, angles, speeds, accelerations, 9.81);
    const expected = closedForm(links, angles, speeds, accelerations, 9.81);
    torques.forEach((torque, joint) => near(torque, expected[joint]));
  }
});

test('gravity, acceleration and speed parts add up to the total', () => {
  for (let i = 0; i < 100; i++) {
    const { links, angles, speeds, accelerations } = randomArm(1 + (i % 5));
    const split = splitTorques(links, angles, speeds, accelerations);
    split.total.forEach((total, joint) =>
      near(split.gravity[joint] + split.acceleration[joint] + split.speed[joint], total),
    );
  }
});

test('centripetal and Coriolis parts add up to the speed part', () => {
  for (let i = 0; i < 100; i++) {
    const { links, angles, speeds } = randomArm(2);
    const { speed } = splitTorques(links, angles, speeds, [0, 0]);
    const { centripetal, coriolis } = speedTorques(links, angles[1], speeds);
    speed.forEach((torque, joint) => near(centripetal[joint] + coriolis[joint], torque));
  }
});

test('the power of the joints is the rate at which the energy grows, for any number of links', () => {
  const h = 1e-5;
  for (let i = 0; i < 50; i++) {
    const { links, angles, speeds, accelerations } = randomArm(1 + (i % 5));
    const at = (t) =>
      energy(
        links,
        angles.map((q, k) => q + speeds[k] * t + (accelerations[k] * t * t) / 2),
        speeds.map((w, k) => w + accelerations[k] * t),
      );
    const { torques } = inverseDynamics(links, angles, speeds, accelerations);
    const power = torques.reduce((sum, torque, k) => sum + torque * speeds[k], 0);
    near((at(h) - at(-h)) / (2 * h), power, 1e-4 * (1 + Math.abs(power)));
  }
});

test('a rod with a weight has the same mass, balance and inertia as its parts', () => {
  const link = rodWithWeight(0.4, 1, 2, 0.3);
  near(link.mass, 3);
  near(link.com, (1 * 0.2 + 2 * 0.3) / 3);
  // About the joint, by adding up the parts.
  near(link.inertia + link.mass * link.com ** 2, rodInertia(1, 0.4) + 1 * 0.2 ** 2 + 2 * 0.3 ** 2);
});

test('the smooth move matches its own slopes, and half the time needs four times as much', () => {
  const h = 1e-5;
  for (const t of [0.1, 0.4, 0.77]) {
    const at = (time) => smoothMove([0], [2], 1, time);
    near((at(t + h).angles[0] - at(t - h).angles[0]) / (2 * h), at(t).speeds[0], 1e-6);
    near((at(t + h).speeds[0] - at(t - h).speeds[0]) / (2 * h), at(t).accelerations[0], 1e-6);
  }
  const links = demoLinks(2, 0.4);
  const slow = moveTorques(links, demo.start, demo.end, 2).samples[40];
  const fast = moveTorques(links, demo.start, demo.end, 1).samples[40];
  for (const joint of [0, 1]) {
    near(fast.gravity[joint], slow.gravity[joint]);
    near(fast.acceleration[joint], 4 * slow.acceleration[joint]);
    near(fast.speed[joint], 4 * slow.speed[joint]);
  }
});

test('the design goal can be reached, but not with the weight at the tip', () => {
  const works = (position, duration) =>
    moveTorques(demoLinks(demo.weight, position), demo.start, demo.end, duration).peaks.every(
      (peak, joint) => peak <= demo.limits[joint],
    );
  const fastest = (position) => {
    let steps = 300;
    while (steps > 50 && works(position, (steps - 1) / 100)) steps--;
    return steps / 100;
  };
  assert.ok(works(0.4, 2), 'the starting values stay within the limits');
  assert.ok(fastest(0.4) > 1.5 && fastest(0.4) < 1.65, `${fastest(0.4)}`);
  const best = fastest(0.1);
  assert.ok(best <= demo.target && best > demo.target - 0.08, `${best}`);
});
