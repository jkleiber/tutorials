import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  RAIL_ARM,
  differenceColumn,
  differenceError,
  exactJacobian,
  gap,
  gapGradient,
  isSingular,
  lineAngle,
  railJacobian,
  railPoints,
  speedRange,
  tip,
  uphill,
  velocity,
} from '../src/js/jacobians-math.js';
import { armPoints } from '../src/js/lib/arm.js';
import { distance, norm, radians } from '../src/js/lib/vec.js';

const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);

const START = [radians(30), radians(70)]; // the main demo on load

test('a straight arm along x moves straight up, fastest at the shoulder', () => {
  const [shoulder, elbow] = exactJacobian([0, 0]);
  near(distance(shoulder, [0, 2.2]), 0);
  near(distance(elbow, [0, 1]), 0);
});

test('exact columns match central differences', () => {
  for (const q of [START, [-1, 2], [2.5, -0.4]]) {
    exactJacobian(q).forEach((column, i) => {
      near(distance(column, differenceColumn(tip, q, i, 1e-5, true)), 0);
    });
  }
  const q = [0.3, 0.9, -1.3];
  railJacobian(q).forEach((column, i) => {
    near(
      distance(
        column,
        differenceColumn((p) => railPoints(p).at(-1), q, i, 1e-5, true),
      ),
      0,
    );
  });
  assert.equal(RAIL_ARM.length, 2);
});

test('error falls with the step and then rises again from rounding', () => {
  const error = (power, central) => differenceError(START, 10 ** power, central);
  // Ten times smaller step: ten times less error one-sided, a hundred times less central.
  near(error(-2, false) / error(-3, false), 10, 0.2);
  near(error(-2, true) / error(-3, true), 100, 1);
  assert.ok(error(-8, false) < 1e-7 && error(-8, false) < error(-4, false));
  assert.ok(error(-14, false) > 100 * error(-8, false));
  assert.ok(error(-5, true) < 1e-9 && error(-12, true) > 100 * error(-5, true));
  // The step disappears completely: the gripper doesn't seem to move at all.
  near(norm(differenceColumn(tip, START, 0, 1e-17)), 0);
});

test('the goal is missed on load and reached by a straight elbow', () => {
  assert.ok(!isSingular(exactJacobian(START)));
  assert.ok(isSingular(exactJacobian([START[0], 0])));
  assert.ok(!isSingular(exactJacobian([START[0], radians(5)])));
});

test('at a singularity the gripper cannot move along the arm', () => {
  const angle = 0.6;
  const columns = exactJacobian([angle, 0]);
  for (const speeds of [
    [1, 0],
    [0.3, -2],
    [-1, 1],
  ]) {
    const [x, y] = velocity(columns, speeds);
    near(x * Math.cos(angle) + y * Math.sin(angle), 0);
  }
  near(speedRange(columns).slowest, 0);
  near(lineAngle([1, 0], [-2, 0]), 0);
  near(lineAngle([1, 0], [0, 3]), 90);
});

test('speed range matches a search over joint speeds', () => {
  const columns = exactJacobian(START);
  const speeds = Array.from({ length: 20000 }, (_, i) =>
    norm(velocity(columns, [Math.cos(i / 1000), Math.sin(i / 1000)])),
  );
  const { fastest, slowest } = speedRange(columns);
  near(Math.max(...speeds), fastest, 1e-5);
  near(Math.min(...speeds), slowest, 1e-5);
});

const LENGTHS = [1, 0.9, 0.7];
const RADIUS = 0.08;
const gapAt = (q, obstacle) => gap(armPoints(q, LENGTHS), RADIUS, obstacle);

test('gap gradient matches finite differences, wherever the nearest point is', () => {
  const q = [0.6, -0.5, -0.7];
  const links = new Set();
  for (const center of [
    [2.2, -0.6],
    [1.2, 0.2],
    [0.4, 0.9],
    [2.9, 0.3],
  ]) {
    const obstacle = { center, radius: 0.3 };
    const now = gapAt(q, obstacle);
    links.add(now.link);
    gapGradient(armPoints(q, LENGTHS), now).forEach((rate, i) => {
      const h = 1e-6;
      const ahead = gapAt(q.with(i, q[i] + h), obstacle).value;
      const behind = gapAt(q.with(i, q[i] - h), obstacle).value;
      near(rate, (ahead - behind) / (2 * h), 1e-7);
    });
  }
  assert.ok(links.size > 1);
});

test('an uphill step opens the gap by about the size of the gradient', () => {
  const q = [0.6, -0.5, -0.7];
  const obstacle = { center: [2.2, -0.6], radius: 0.3 };
  const now = gapAt(q, obstacle);
  const gradient = gapGradient(armPoints(q, LENGTHS), now);
  const step = uphill(gradient, 1e-4);
  near(Math.hypot(...step), 1e-4);
  const next = gapAt(
    q.map((value, i) => value + step[i]),
    obstacle,
  );
  near(next.value - now.value, 1e-4 * Math.hypot(...gradient), 1e-7);
  assert.deepEqual(uphill([0, 0], 1), [0, 0]);
});
