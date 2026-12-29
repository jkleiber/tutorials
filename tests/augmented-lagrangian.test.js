import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bestAllowed,
  descendPenalty,
  pathOverPost,
  penalizedCost,
  penalizedResiduals,
  priceRound,
  solveRound,
  TOLERANCE,
  wallViolation,
  WALL,
} from '../src/js/augmented-lagrangian-math.js';
import { linearize } from '../src/js/gauss-newton-math.js';
import { armPoints } from '../src/js/lib/arm.js';

const close = (a, b, tolerance = 1e-6) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${a} is not within ${tolerance} of ${b}`);

const start = [1.6, -2.4];

test('the violation is how far the tip is past the wall', () => {
  for (const q of [start, [0.2, 0.3], [-1, 2]]) {
    close(wallViolation(q), armPoints(q, [1, 0.8])[2][0] - WALL);
  }
});

test('the penalized cost has the stated value and gradient', () => {
  const h = 1e-6;
  for (const q of [
    [0.3, 0.4],
    [1.44, -1.95],
    [0.1, 1.7],
  ]) {
    const [weight, multiplier] = [30, 0.2];
    const shifted = Math.max(0, wallViolation(q) + multiplier / weight);
    close(penalizedCost(q, weight, multiplier) - penalizedCost(q, 1e-9), 15 * shifted ** 2);
    const { gradient } = linearize(penalizedResiduals(q, weight, multiplier));
    for (const k of [0, 1]) {
      const cost = (d) =>
        penalizedCost(
          q.map((v, i) => v + (i === k ? d : 0)),
          weight,
          multiplier,
        );
      close(gradient[k], (cost(h) - cost(-h)) / (2 * h), 1e-5);
    }
  }
});

test('a plain penalty leaves 0.3 / (1 + weight) over in the elbow-up valley', () => {
  for (const weight of [1, 10, 316, 1000]) {
    const round = solveRound(start, weight, 0);
    assert.ok(round.settled);
    close(round.violation, 0.3 / (1 + weight), 1e-5);
  }
});

test('multipliers reach the same tolerance with a weight of 10, and settle on the price 0.3', () => {
  let [q, multiplier] = [start, 0];
  const violations = [];
  let steps = 0;
  for (let i = 0; i < 5; i++) {
    const round = solveRound(q, 10, multiplier);
    ({ q, multiplier } = round);
    violations.push(round.violation);
    steps += round.steps;
  }
  assert.ok(violations[1] > TOLERANCE && violations[2] < TOLERANCE);
  close(violations[1], violations[0] / 11, 1e-4);
  close(multiplier, 0.3, 1e-4);
  assert.ok(steps < solveRound(start, 10000, 0).steps);
});

test('the design goal works from every start on the map, and never comes for free', () => {
  for (let shoulder = -1.4; shoulder < 2.7; shoulder += 0.2) {
    for (let elbow = -3; elbow < 3; elbow += 0.2) {
      const soft = solveRound([shoulder, elbow], 10, 0);
      const stiff = solveRound([shoulder, elbow], 10 ** 2.5, 0);
      assert.ok(soft.settled && soft.violation > TOLERANCE);
      assert.ok(stiff.settled && stiff.violation < TOLERANCE);
      let [q, multiplier, violation] = [soft.q, soft.multiplier, 1];
      for (let i = 0; i < 4; i++) ({ q, multiplier, violation } = solveRound(q, 10, multiplier));
      assert.ok(Math.abs(violation) < TOLERANCE);
    }
  }
});

test('one dimension: each round finds the lowest point, and the push balances the pull', () => {
  let multiplier = 0;
  for (const wish of [1, 1, 1, 0.4, -0.3, -0.3, -0.3]) {
    const weight = 2;
    const cost = (x) =>
      0.5 * (x - wish) ** 2 + 0.5 * weight * Math.max(0, x + multiplier / weight) ** 2;
    const round = priceRound(wish, weight, multiplier);
    for (const d of [-1e-3, 1e-3]) assert.ok(cost(round.x) < cost(round.x + d));
    close(round.push, wish - round.x);
    multiplier = round.multiplier;
    assert.ok(multiplier >= 0);
  }
  close(multiplier, 0, 0.05);
});

test('gradient descent needs about as many more steps as the weight is larger', () => {
  const steps = (weight) => descendPenalty([-1.5, 1], [1, -0.6], weight).path.length - 1;
  assert.ok(steps(1000) > 8 * steps(100));
});

test('the best allowed point beats every other allowed point', () => {
  for (const target of [
    [1.5, 1.2],
    [0.2, 0.1],
    [-1, 1.2],
  ]) {
    for (const kind of ['walls', 'rail']) {
      const { point, prices } = bestAllowed(target, kind);
      const far = (p) => Math.hypot(p[0] - target[0], p[1] - target[1]);
      for (let x = -2; x <= 1; x += 0.05) {
        for (let y = -2; y <= 0.8; y += 0.05) {
          assert.ok(far(kind === 'rail' ? [x, 0.4 * x] : [x, y]) >= far(point) - 1e-12);
        }
      }
      if (kind === 'rail') close(point[1], 0.4 * point[0]);
      close(Math.hypot(...prices), far(point));
    }
  }
});

test('a path can be clear at every point and still cut the corner', () => {
  const coarse = pathOverPost(4, 1, 0);
  close(coarse.atPoints, 0);
  assert.ok(coarse.between.depth > 0.01);
  assert.ok(pathOverPost(4, 1, 0.1).between.depth < 0);
  assert.ok(pathOverPost(30, 1, 0).between.depth < 1e-3);
});
