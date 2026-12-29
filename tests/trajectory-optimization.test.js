import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRandom } from '../src/js/lib/random.js';
import {
  blockedEnd,
  clearance,
  closestMoment,
  createOptimizer,
  createProblem,
  defaults,
  dependencies,
  finish,
  gaps,
  lineGuess,
  mainScene,
  measureLimits,
  optimize,
  pathGuess,
  searchGuess,
  solveArrow,
  staysClear,
  torques,
  visitTerms,
} from '../src/js/trajectory-optimization-math.js';

const random = createRandom(11);
const spread = (size) => (random() * 2 - 1) * size;
const pair = (size) => [spread(size), spread(size)];
const near = (a, b, tolerance = 1e-6) =>
  assert.ok(Math.abs(a - b) <= tolerance * (1 + Math.abs(b)), `${a} is not ${b}`);
const nudge = (list, i, by) => list.map((x, k) => (k === i ? x + by : x));

const scene = (center, changes) => ({
  ...defaults,
  start: [0.2, 0.6],
  goal: [2.2, 0.4],
  obstacles: center ? [{ center, radius: 0.2 }] : [],
  ...changes,
});
const fold = [
  [0.2, 0.6],
  [0.4, 2.2],
  [2, 2.2],
  [2.2, 0.4],
];

test('torques match a horizontal arm at rest, worked out by hand', () => {
  // 3 kg at 0.5 m, 2 kg at 1.4 m; and 2 kg at 0.4 m from the elbow.
  const { torque } = torques(defaults.arm, [0, 0], [0, 0], [0, 0]);
  near(torque[0], 9.81 * (3 * 0.5 + 2 * 1.4));
  near(torque[1], 9.81 * 2 * 0.4);
});

test('torque slopes match finite differences', () => {
  const h = 1e-5;
  for (let trial = 0; trial < 10; trial++) {
    const state = [pair(3), pair(3), pair(5)];
    const slopes = torques(defaults.arm, ...state, true);
    ['byPosition', 'byVelocity', 'byAcceleration'].forEach((name, which) => {
      for (let joint = 0; joint < 2; joint++) {
        const at = (by) =>
          torques(defaults.arm, ...state.map((x, i) => (i === which ? nudge(x, joint, by) : x)))
            .torque;
        const [before, after] = [at(-h), at(h)];
        for (let i = 0; i < 2; i++) {
          near(slopes[name][i][joint], (after[i] - before[i]) / (2 * h), 1e-5);
        }
      }
    });
  }
});

test('gap slopes match finite differences', () => {
  const problem = scene([0.6, 0.9]);
  const h = 1e-6;
  for (let trial = 0; trial < 30; trial++) {
    const pose = pair(2.5);
    gaps(problem, pose).forEach(({ slope }, i) => {
      for (let joint = 0; joint < 2; joint++) {
        const after = gaps(problem, nudge(pose, joint, h))[i].gap;
        const before = gaps(problem, nudge(pose, joint, -h))[i].gap;
        near(slope[joint], (after - before) / (2 * h), 1e-4);
      }
    });
  }
});

test('every term of the cost has the right slope for every unknown', () => {
  const problem = scene([0.6, 0.9], { segments: 7 });
  const points = pathGuess(problem, fold).points.map((p) => p.map((x) => x + spread(0.2)));
  const values = (at, logTime) => {
    const list = [];
    visitTerms(problem, at, Math.exp(logTime), [0.02, 0.02], (...term) => list.push(term));
    return list;
  };
  const h = 1e-6;
  const logTime = -1.5;
  const terms = values(points, logTime);
  const compare = (after, before, slopeOf) =>
    terms.forEach(([, , , gradient], i) =>
      near(slopeOf(gradient()), (after[i][2] - before[i][2]) / (2 * h), 1e-4),
    );
  compare(values(points, logTime + h), values(points, logTime - h), (g) => g.byLogTime);
  for (let k = 0; k < points.length; k++) {
    for (let joint = 0; joint < 2; joint++) {
      const moved = (by) => points.map((p, i) => (i === k ? nudge(p, joint, by) : p));
      compare(
        values(moved(h), logTime),
        values(moved(-h), logTime),
        (g) => g.weights[k - g.point]?.[joint] ?? 0,
      );
    }
  }
});

test('the arrow solver solves its system, and refuses an indefinite one', () => {
  const [size, width] = [12, 3];
  const full = Array.from({ length: size + 1 }, () => Array(size + 1).fill(0));
  for (let i = 0; i <= size; i++) {
    for (let j = 0; j < i; j++) {
      if (i === size || i - j <= width) full[i][j] = full[j][i] = spread(1);
    }
    full[i][i] = 12;
  }
  const rhs = Array.from({ length: size + 1 }, () => spread(5));
  const band = new Float64Array(size * (width + 1));
  for (let i = 0; i < size; i++) {
    for (let j = Math.max(0, i - width); j <= i; j++)
      band[i * (width + 1) + j - i + width] = full[i][j];
  }
  const system = {
    band,
    border: Float64Array.from(full[size].slice(0, size)),
    rhs: Float64Array.from(rhs.slice(0, size)),
    corner: full[size][size],
    rhsCorner: rhs[size],
    width,
  };
  const { step, last } = solveArrow(system, 0, 0);
  const solution = [...step, last];
  full.forEach((row, i) =>
    near(
      row.reduce((sum, x, j) => sum + x * solution[j], 0),
      rhs[i],
      1e-9,
    ),
  );
  assert.equal(solveArrow({ ...system, corner: -1 }, 0, 0), null);
});

test('with only a speed limit, the slowest joint runs at its limit most of the way', () => {
  const problem = scene(null, { use: { velocity: true } });
  const result = optimize(problem, lineGuess(problem));
  assert.equal(result.status, 'converged');
  assert.ok(result.ok);
  const atFullSpeed = 2 / defaults.limits.velocity[0];
  assert.ok(result.duration > atFullSpeed && result.duration < 1.25 * atFullSpeed);
  near(measureLimits(problem, result).velocity, 0.99, 0.01);
});

test('limits that are on are kept, and limits that are off can be broken', () => {
  const duration = (use) => {
    const problem = scene(null, { use });
    const result = optimize(problem, lineGuess(problem));
    assert.ok(result.ok, JSON.stringify(use));
    return { ...measureLimits(problem, result), duration: result.duration };
  };
  const both = duration({ velocity: true, torque: true });
  const speed = duration({ velocity: true });
  const torque = duration({ torque: true });
  const none = duration({});
  assert.ok(both.velocity <= 1.001 && both.torque <= 1.001);
  assert.ok(speed.torque > 1.5 && torque.velocity > 1.2);
  assert.ok(none.duration < speed.duration && none.duration < torque.duration);
  assert.ok(speed.duration < both.duration && torque.duration < both.duration);
});

test('a straight guess through the edge of an obstacle is bent clear', () => {
  const problem = scene([0.4, 1.75]);
  const guess = lineGuess(problem);
  assert.equal(staysClear(problem, guess.points), false);
  const result = optimize(problem, guess);
  assert.equal(result.status, 'converged');
  assert.deepEqual(result.problems, []);
  assert.ok(result.duration < 1.3);
  assert.deepEqual(result.points.slice(0, 3), Array(3).fill(problem.start));
  assert.deepEqual(result.points.slice(-3), Array(3).fill(problem.goal));
});

test('the design goal: a straight guess fails where a path round the obstacle works', () => {
  const problem = scene([0.35, 1.45]);
  const straight = optimize(problem, lineGuess(problem));
  assert.deepEqual(straight.problems, ['clearance']);
  const around = optimize(problem, pathGuess(problem, fold));
  assert.equal(around.status, 'converged');
  assert.ok(around.ok);
  assert.ok(around.duration < 1.5);
});

test('steps can be taken one at a time, and stop when finished', () => {
  const problem = scene([0.4, 1.75]);
  const optimizer = createOptimizer(problem, lineGuess(problem));
  const first = optimizer.points;
  assert.ok(optimizer.violation.clearance > 0.1);
  while (optimizer.status === 'running') optimizer.step();
  const { iterations, points } = optimizer;
  assert.ok(iterations > 5 && iterations < 100);
  assert.ok(Math.max(...Object.values(optimizer.violation)) < 0.01);
  optimizer.step();
  assert.equal(optimizer.iterations, iterations);
  assert.equal(optimizer.points, points);
  assert.deepEqual(first, lineGuess(problem).points);
});

test('the clearance check finds a hit between knots', () => {
  // The arm sweeps past a thin obstacle, which it only touches between two knots.
  const problem = scene(null, {
    start: [0, 0],
    goal: [2, 0],
    segments: 4,
    obstacles: [{ center: [1.7 * Math.cos(0.6), 1.7 * Math.sin(0.6)], radius: 0.02 }],
  });
  const points = [0, 0, 0, 1, 2, 2, 2].map((angle) => [angle, 0]);
  const knots = [1, 2, 3].map((i) => (points[i][0] + 4 * points[i + 1][0] + points[i + 2][0]) / 6);
  assert.ok(knots.every((angle) => clearance(problem, [angle, 0]) > 0.05));
  assert.equal(staysClear(problem, points), false);
  assert.equal(staysClear({ ...problem, obstacles: [] }, points), true);
});

test('a motion slightly over a limit is slowed down, and a hopeless one is refused', () => {
  const problem = scene(null, { use: { velocity: true } });
  const { points, duration } = optimize(problem, lineGuess(problem));
  const slowed = finish(problem, { points, duration: duration * 0.95 });
  assert.ok(slowed.ok && slowed.duration > duration * 0.95);
  assert.deepEqual(finish(problem, { points, duration: duration / 2 }).problems, ['velocity']);
});

test('the design goal is not met by the first scene, but by moving only its start', () => {
  const judge = (changes) => {
    const problem = createProblem({ ...mainScene, ...changes });
    return [lineGuess(problem), searchGuess(problem)].map((guess) => optimize(problem, guess));
  };
  assert.deepEqual(
    judge({}).map(({ ok }) => ok),
    [true, true],
  );
  for (const changes of [{ start: [0, 0] }, { start: [0.2, -1] }, { goal: [2.6, -0.5] }]) {
    const [line, search] = judge(changes);
    assert.deepEqual(line.problems, ['clearance']);
    assert.equal(line.status, 'converged'); // The optimizer didn't notice.
    assert.ok(search.ok);
  }
});

test('a searched guess is clear, and null when there is no way round', () => {
  const problem = createProblem(mainScene);
  const { path } = searchGuess(problem);
  assert.deepEqual([path[0], path.at(-1)], [mainScene.start, mainScene.goal]);
  assert.ok(path.every((pose) => clearance(problem, pose) >= problem.margin - 1e-9));
  assert.equal(searchGuess(createProblem({ ...mainScene, center: [0.3, 0.75] })), null);
});

test('a start or goal inside an obstacle is noticed', () => {
  assert.equal(blockedEnd(createProblem(mainScene)), null);
  assert.equal(blockedEnd(createProblem({ ...mainScene, center: [1.25, 0.5] })), 'start');
  assert.equal(blockedEnd(createProblem({ ...mainScene, center: [-1.27, 1.22] })), 'goal');
});

test('the closest moment is where the arm goes through the obstacle', () => {
  const problem = createProblem({ ...mainScene, start: [0, 0] });
  const { points } = optimize(problem, lineGuess(problem));
  const { gap, pose } = closestMoment(problem, points);
  assert.ok(gap < 0);
  near(gap, clearance(problem, pose));
});

test('each cost depends on a few neighbouring points, and the pairs form a band', () => {
  const problem = { ...createProblem(mainScene), segments: 11 };
  const span = { position: 1, velocity: 2, torque: 3, clearance: 3, jerk: 4 };
  const seen = {};
  const points = lineGuess(problem).points.map(([a, b], i) => [a + 0.05 * (i % 3), b]);
  for (const { kind, unknowns } of dependencies(problem, points)) {
    const places = new Set(unknowns.map((unknown) => Math.floor(unknown / 2)));
    seen[kind] = Math.max(seen[kind] ?? 0, places.size);
    if (unknowns.length > 0) assert.ok(Math.max(...unknowns) - Math.min(...unknowns) < 8);
  }
  assert.deepEqual(seen, span);
});
