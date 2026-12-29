import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyBoundary,
  bezier,
  boundaryPoints,
  boundaryPointsByLogTime,
  checkCourse,
  controlTimes,
  convexHull,
  course,
  derivativePoints,
  locate,
  passesGate,
  sample,
  samplePath,
  segmentCount,
  shortestSegmentTime,
  weights,
} from '../src/js/b-splines-math.js';
import { createRandom } from '../src/js/lib/random.js';
import { lerp } from '../src/js/lib/vec.js';

const random = createRandom(7);
const randomPoints = (count, axes = 2) =>
  Array.from({ length: count }, () => Array.from({ length: axes }, () => random() * 10 - 5));
const near = (actual, expected, tolerance = 1e-9) =>
  actual.forEach((x, i) =>
    assert.ok(Math.abs(x - expected[i]) <= tolerance, `${actual} is not ${expected}`),
  );
const sum = (list) => list.reduce((a, b) => a + b, 0);

test('position weights are a weighted average, and match known values at a knot', () => {
  near(weights(0), [1 / 6, 4 / 6, 1 / 6, 0]);
  near(weights(1), [0, 1 / 6, 4 / 6, 1 / 6]);
  near(weights(0.5), [1 / 48, 23 / 48, 23 / 48, 1 / 48]);
  for (let u = 0; u <= 1; u += 0.05) {
    assert.ok(weights(u).every((w) => w >= 0));
    near(
      [0, 1, 2, 3].map((order) => sum(weights(u, order))),
      [1, 0, 0, 0],
    );
  }
});

test('evenly spaced points give a straight line at constant velocity', () => {
  const points = Array.from({ length: 7 }, (_, i) => [2 * i, 1 - i]);
  const { position, velocity, acceleration, jerk } = sample(points, 0.5, 1.2);
  near(position, [2 * 3.4, 1 - 3.4]); // Time 1.2 s is 2.4 segments, one point further along.
  near(velocity, [4, -2]);
  near(acceleration, [0, 0]);
  near(jerk, [0, 0]);
});

test('each derivative matches finite differences', () => {
  const points = randomPoints(8, 3);
  const h = 1e-5;
  const names = ['position', 'velocity', 'acceleration', 'jerk'];
  for (const time of [0.1, 0.37, 0.83, 1.33]) {
    for (let order = 1; order < 4; order++) {
      const before = sample(points, 0.3, time - h)[names[order - 1]];
      const after = sample(points, 0.3, time + h)[names[order - 1]];
      const slope = after.map((x, i) => (x - before[i]) / (2 * h));
      near(sample(points, 0.3, time)[names[order]], slope, 1e-3);
    }
  }
});

test('position, velocity and acceleration are continuous across knots', () => {
  const points = randomPoints(9);
  for (let knot = 1; knot < segmentCount(points); knot++) {
    const before = sample(points, 0.4, knot * 0.4 - 1e-9);
    const after = sample(points, 0.4, knot * 0.4 + 1e-9);
    for (const name of ['position', 'velocity', 'acceleration'])
      near(before[name], after[name], 1e-5);
  }
});

test('time is clamped to the motion', () => {
  const points = randomPoints(6);
  assert.deepEqual(locate(points, 2, -1), { segment: 0, fraction: 0 });
  assert.deepEqual(locate(points, 2, 99), { segment: 2, fraction: 1 });
});

test('moving a point only changes four pieces, but all of a polynomial', () => {
  const points = randomPoints(11);
  const moved = points.map((p, i) => (i === 5 ? [p[0] + 1, p[1]] : p));
  const differs = (curve) =>
    Array.from({ length: 8 }, (_, i) => Math.abs(curve(moved, i)[0] - curve(points, i)[0]) > 1e-9);
  const spline = differs((p, i) => sample(p, 1, i + 0.5).position);
  assert.deepEqual(spline, [false, false, true, true, true, true, false, false]);
  assert.ok(differs((p, i) => bezier(p, (i + 0.5) / 8)).every(Boolean));
});

test('the curve and its derivatives stay within their control values', () => {
  for (let trial = 0; trial < 20; trial++) {
    const points = randomPoints(8);
    ['position', 'velocity', 'acceleration', 'jerk'].forEach((name, order) => {
      const control = derivativePoints(points, 0.7, order);
      for (let i = 0; i <= 100; i++) {
        const time = i * 0.035;
        const { segment } = locate(points, 0.7, time);
        const active = control.slice(segment, segment + 4 - order);
        sample(points, 0.7, time)[name].forEach((x, axis) => {
          const values = active.map((v) => v[axis]);
          assert.ok(x >= Math.min(...values) - 1e-9 && x <= Math.max(...values) + 1e-9);
        });
      }
    });
  }
});

test('control times place the control values of a straight line on that line', () => {
  const points = Array.from({ length: 6 }, (_, i) => [i * i]);
  const velocity = derivativePoints(points, 0.5);
  // The velocity of these points is a straight line, so its control values lie on it.
  controlTimes(points, 0.5, 1).forEach((time, i) => {
    if (time >= 0 && time <= 1.5) near(sample(points, 0.5, time).velocity, velocity[i]);
  });
  near(controlTimes(points, 0.5), [-0.5, 0, 0.5, 1, 1.5, 2]);
});

test('boundary points reproduce the state at the start and at the end', () => {
  const start = { position: [1, 2], velocity: [0.5, -1], acceleration: [3, 0.2] };
  const end = { position: [4, -2], velocity: [-0.3, 0.8], acceleration: [-1, 2] };
  const points = applyBoundary(randomPoints(9), 0.35, start, end);
  for (const [state, time] of [
    [start, 0],
    [end, 6 * 0.35],
  ]) {
    const actual = sample(points, 0.35, time);
    for (const name of ['position', 'velocity', 'acceleration']) near(actual[name], state[name]);
  }
  assert.deepEqual(boundaryPoints({ position: [1, 2] }, 3), [
    [1, 2],
    [1, 2],
    [1, 2],
  ]);
});

test('boundary points move with the logarithm of the segment time as stated', () => {
  const state = { position: [1, 2], velocity: [0.5, -1], acceleration: [3, 0.2] };
  const at = (log) => boundaryPoints(state, Math.exp(log));
  const [before, after] = [at(-0.4 - 1e-6), at(-0.4 + 1e-6)];
  boundaryPointsByLogTime(state, Math.exp(-0.4)).forEach((point, i) =>
    near(
      point,
      after[i].map((x, axis) => (x - before[i][axis]) / 2e-6),
      1e-7,
    ),
  );
});

test('stretching time scales velocity, acceleration and jerk, but not the path', () => {
  const points = randomPoints(7);
  const fast = sample(points, 0.5, 0.8);
  const slow = sample(points, 1, 1.6);
  near(slow.position, fast.position);
  near(
    slow.velocity,
    fast.velocity.map((x) => x / 2),
  );
  near(
    slow.acceleration,
    fast.acceleration.map((x) => x / 4),
  );
  near(
    slow.jerk,
    fast.jerk.map((x) => x / 8),
  );
});

test('the shortest segment time just meets the tightest limit', () => {
  const points = randomPoints(7);
  const limits = { velocity: 2, acceleration: 5, jerk: 9 };
  const worst = (time) =>
    Math.max(
      ...['velocity', 'acceleration', 'jerk'].map(
        (name, i) =>
          Math.max(
            ...derivativePoints(points, time, i + 1)
              .flat()
              .map(Math.abs),
          ) / limits[name],
      ),
    );
  assert.ok(Math.abs(worst(shortestSegmentTime(points, limits)) - 1) < 1e-9);
});

test('the hull contains its points and drops inner ones', () => {
  assert.equal(
    convexHull([
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
      [1, 1],
    ]).length,
    4,
  );
  assert.deepEqual(
    convexHull([
      [1, 1],
      [1, 1],
      [1, 1],
    ]),
    [[1, 1]],
  );
  assert.equal(
    convexHull([
      [1, 1],
      [1, 1],
      [3, 1],
    ]).length,
    2,
  );
});

test('a gate must be crossed inside its opening', () => {
  const gate = { x: 1, low: 0, high: 1 };
  assert.equal(
    passesGate(
      [
        [0, 0.5],
        [2, 0.5],
      ],
      gate,
    ),
    true,
  );
  assert.equal(
    passesGate(
      [
        [0, 1.5],
        [2, 1.5],
      ],
      gate,
    ),
    false,
  );
  assert.equal(
    passesGate(
      [
        [0, 0.5],
        [0.9, 0.5],
      ],
      gate,
    ),
    false,
  );
  assert.equal(
    passesGate(
      [
        [0, 0.5],
        [2, 0.5],
        [0, 3],
      ],
      gate,
    ),
    false,
  );
});

test('the design goal is not met at first, but can be, with room to spare', () => {
  const line = Array.from({ length: 5 }, (_, i) => lerp(course.start, course.end, (i + 1) / 6));
  for (const duration of [4, 6, 11, 16]) assert.equal(checkCourse(line, duration).reached, false);

  const solution = [
    [2, 2.6],
    [3.5, 4.4],
    [5.2, 3],
    [6.6, 1.6],
    [7.7, 3.4],
  ];
  assert.equal(checkCourse(solution, 10).reached, true);
  assert.equal(checkCourse(solution, 11).reached, true);
  assert.equal(checkCourse(solution, 7).reached, false);
  assert.equal(checkCourse(solution, 12).reached, false);
  assert.equal(
    samplePath(checkCourse(solution, 10).points).every((p) => p[1] > 0 && p[1] < 6),
    true,
  );
});
