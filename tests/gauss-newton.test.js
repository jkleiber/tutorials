import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  armCost,
  armResiduals,
  dampedStep,
  descendBowl,
  isWrongValley,
  liftStep,
  linearize,
  lineSearch,
  predictedCost,
  runGaussNewton,
  runGradientDescent,
} from '../src/js/gauss-newton-math.js';

const close = (a, b, tolerance = 1e-6) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${a} is not within ${tolerance} of ${b}`);

const poses = [
  [0.4, 1.1],
  [-0.7, 2],
  [1.3, -1.2],
  [2.2, 0.3],
];

test('the gradient and the residual derivatives match finite differences', () => {
  const h = 1e-6;
  for (const q of poses) {
    const { r, J } = armResiduals(q);
    const { gradient } = linearize({ r, J });
    for (const k of [0, 1]) {
      const plus = q.map((value, i) => value + (i === k ? h : 0));
      const minus = q.map((value, i) => value - (i === k ? h : 0));
      close(gradient[k], (armCost(plus) - armCost(minus)) / (2 * h));
      r.forEach((_, i) => {
        close(J[i][k], (armResiduals(plus).r[i] - armResiduals(minus).r[i]) / (2 * h));
      });
    }
  }
});

test('a Gauss-Newton step solves a linear problem at once', () => {
  // Fit a line y = a + b x to points on 2 - 3x.
  const residuals = ([a, b]) => ({
    r: [0, 1, 2, 5].map((x) => a + b * x - (2 - 3 * x)),
    J: [0, 1, 2, 5].map((x) => [1, x]),
  });
  const run = runGaussNewton([0, 0], 0, { residuals });
  assert.equal(run.outcome, 'settled');
  assert.equal(run.path.length, 2);
  close(run.path[1][0], 2);
  close(run.path[1][1], -3);
});

test('the step minimizes the damped model, and turns to the gradient as damping grows', () => {
  const model = linearize(armResiduals(poses[0]));
  const damping = 0.3;
  const step = dampedStep(model, damping);
  const damped = (s) => predictedCost(model, s) + 0.5 * damping * (s[0] ** 2 + s[1] ** 2);
  for (const [dx, dy] of [
    [1e-3, 0],
    [-1e-3, 0],
    [0, 1e-3],
    [0, -1e-3],
  ]) {
    assert.ok(damped(step) < damped([step[0] + dx, step[1] + dy]));
  }
  const long = dampedStep(model, 1e6);
  close(long[0] * 1e6, -model.gradient[0], 1e-4);
  close(long[1] * 1e6, -model.gradient[1], 1e-4);
  assert.ok(Math.hypot(...long) < Math.hypot(...step));
});

test('the map has exactly two valleys', () => {
  const found = new Set();
  for (let shoulder = -1.4; shoulder < 2.7; shoulder += 0.2) {
    for (let elbow = -3; elbow <= 3; elbow += 0.2) {
      const run = runGaussNewton([shoulder, elbow], 0.3);
      if (run.outcome === 'settled') found.add(run.cost > 1e-3 ? 'wrong' : 'right');
      if (run.outcome === 'settled') {
        const [s, e] = run.path.at(-1);
        if (isWrongValley(run)) (close(s, 0.09, 0.01), close(e, 1.29, 0.01));
        else (close(s, 1.19, 0.01), close(e, -1.61, 0.01));
      }
    }
  }
  assert.deepEqual([...found].sort(), ['right', 'wrong']);
});

test('the design goal: some runs diverge without damping and converge with it', () => {
  let rescued = 0;
  let unsettled = 0;
  for (let shoulder = -1.4; shoulder < 2.6; shoulder += 0.1) {
    for (let elbow = -3; elbow <= 3; elbow += 0.1) {
      const bare = runGaussNewton([shoulder, elbow], 0);
      const damped = runGaussNewton([shoulder, elbow], 0.3);
      if (bare.outcome !== 'settled' && damped.outcome === 'settled') rescued++;
      // Not only because the run is stopped at half a turn: some never settle at all.
      const free = { maxSteps: 1000, limit: Infinity };
      if (runGaussNewton([shoulder, elbow], 0, free).outcome === 'unsettled') unsettled++;
    }
  }
  assert.ok(rescued > 300, `${rescued} rescued`);
  assert.ok(unsettled > 100, `${unsettled} never settle`);
});

test('gradient descent finds the same valley, in many more steps', () => {
  const slow = runGradientDescent([0.8, -0.8]);
  const fast = runGaussNewton([0.8, -0.8], 0.01);
  assert.equal(slow.outcome, 'settled');
  assert.equal(fast.outcome, 'settled');
  close(slow.cost, 0);
  assert.ok(slow.path.length > 5 * fast.path.length);
});

test('gradient descent on a bowl is stable only below 2 / stiffness', () => {
  assert.ok(descendBowl([2, 1], 10, 0.19).reached);
  assert.ok(!descendBowl([2, 1], 10, 0.21).reached);
});

test('the line search accepts a good step and shortens a bad one', () => {
  assert.equal(lineSearch((a) => (1 - a) ** 2, -2).alpha, 1);
  // The parabola through an exact parabola finds its bottom on the second try.
  const { alpha, trials } = lineSearch((a) => (a - 0.3) ** 2, -0.6);
  assert.equal(trials.length, 2);
  close(alpha, 0.3);
  assert.equal(lineSearch((a) => a, -1).alpha, 0);
});

test('one joint: the step reaches the zero of the tangent line', () => {
  const { r, slope, step } = liftStep(0.2, 0.6, 0);
  close(r + slope * step, 0);
  assert.ok(Math.abs(liftStep(1.5, 0.6, 0).step) > 3);
  assert.ok(Math.abs(liftStep(1.5, 0.6, 0.3).step) < 0.2);
});
