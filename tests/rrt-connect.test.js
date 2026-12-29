import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIMITS, clearance, lineClear } from '../src/js/configuration-space-math.js';
import { createRandom } from '../src/js/lib/random.js';
import { radians } from '../src/js/lib/vec.js';
import {
  cellIndex,
  cellsClear,
  defaultStep,
  euclidean,
  extend,
  growOneTree,
  growTwoTrees,
  nearest,
  paintCells,
  pathLength,
  planPath,
  runSearch,
  shortcut,
  travelTime,
  tryShortcut,
} from '../src/js/rrt-connect-math.js';
import { MAPS, createFloor, judge, median, paintStrokes } from '../src/js/rrt-connect-maps.js';

const START = [1.5, 4];
const GOAL = [10.2, 4];

function floorWith(name) {
  const floor = createFloor();
  paintStrokes(floor, MAPS[name]);
  return floor;
}

function assertPath(path, { start, goal, bounds, edgeFree }) {
  assert.deepEqual(path[0], start);
  assert.deepEqual(path.at(-1), goal);
  path.slice(1).forEach((pose, i) => assert.ok(edgeFree(path[i], pose)));
  for (const pose of path) {
    pose.forEach((v, i) => assert.ok(v >= bounds[i][0] - 1e-9 && v <= bounds[i][1] + 1e-9));
  }
}

test('travel time is set by the slowest joint', () => {
  const time = travelTime([2, 1]);
  assert.equal(time([0, 0], [4, 1]), 2);
  assert.equal(time([0, 0], [1, -3]), 3);
  assert.equal(nearest([[0, 4], [3, 0]], [0, 0]), 1); // prettier-ignore
  assert.equal(nearest([[0, 4], [5, 0]], [0, 0], time), 1); // prettier-ignore
  // Like swoop: 15% of the slowest joint's sweep.
  assert.equal(defaultStep([[-1, 3], [0, 3]], time), 0.15 * 3); // prettier-ignore
});

test('angles never wrap: -100 and 260 degrees are a full turn apart', () => {
  assert.ok(Math.abs(euclidean([radians(-100)], [radians(260)]) - 2 * Math.PI) < 1e-12);
});

test('extend takes one step from the nearest pose, or stops at the target', () => {
  const options = { step: 1, edgeFree: () => true };
  const tree = { poses: [[0, 0]], parents: [-1] };
  assert.deepEqual(extend(tree, [3, 4], options), { from: 0, pose: [0.6000000000000001, 0.8], result: 'advanced' }); // prettier-ignore
  assert.equal(extend(tree, [0.6, 1], options).result, 'reached');
  assert.deepEqual(tree.parents, [-1, 0, 1]);
  assert.equal(extend(tree, [9, 9], { ...options, edgeFree: () => false }).result, 'blocked');
  assert.equal(tree.poses.length, 3);
});

test('cellsClear agrees with sampling lines finely', () => {
  const random = createRandom(5);
  const floor = createFloor();
  for (let i = 0; i < 25; i++) {
    paintCells(floor, [random() * 12, random() * 8], 0.3, true);
  }
  for (let i = 0; i < 500; i++) {
    const [a, b] = [0, 0].map(() => [random() * 12, random() * 8]);
    let hit = false;
    for (let k = 0; k <= 2000; k++) {
      const t = k / 2000;
      const point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (floor.cells[cellIndex(floor, point)]) hit = true;
    }
    // Sampling can miss a clipped corner, but never the other way round.
    if (hit) assert.equal(cellsClear(floor, a, b), false);
    assert.equal(cellsClear(floor, a, b), cellsClear(floor, b, a));
  }
});

test('planPath finds clear paths on every map, for many seeds', () => {
  for (const [name, ends] of [
    ['empty'],
    ['wall'],
    ['tunnel'],
    ['pocket'],
    [
      'posts',
      [
        [1, 1],
        [11, 7],
      ],
    ],
  ]) {
    // prettier-ignore
    const problem = floorWith(name).problem(...(ends ?? [START, GOAL]));
    for (let seed = 1; seed <= 10; seed++) {
      const random = createRandom(seed);
      const path = planPath({ ...problem, random });
      assert.ok(path, `${name}, seed ${seed}`);
      assertPath(path, problem);
      const short = shortcut(path, { edgeFree: problem.edgeFree, random, iterations: 60 });
      assertPath(short, problem);
      assert.ok(pathLength(short) <= pathLength(path) + 1e-9);
      if (name === 'empty') assert.ok(pathLength(short) < 1.1 * euclidean(START, GOAL));
    }
  }
});

test('planPath returns null when there is no path', () => {
  const problem = floorWith('empty').problem(START, GOAL);
  const random = createRandom(1);
  const wall = (a, b) => a[0] < 6 === b[0] < 6;
  assert.equal(planPath({ ...problem, random, edgeFree: wall, maxIterations: 300 }), null);
  assert.equal(planPath({ ...problem, random, isFree: () => false }), null);
  assert.equal(planPath({ ...problem, random, start: [-1, 4] }), null);
});

test('planPath works for a two-joint arm with travel time, inside its limits', () => {
  const discs = [[0.02, 1.45], [0.75, -0.75], [-1.25, -0.6]].map((center) => ({ center, radius: 0.22 })); // prettier-ignore
  const problem = {
    start: [20, 30].map(radians),
    goal: [140, 30].map(radians),
    bounds: LIMITS,
    distance: travelTime([1, 3]),
    isFree: (pose) => clearance(pose, discs) > 0,
    edgeFree: (a, b) => lineClear(a, b, discs),
  };
  assert.equal(problem.edgeFree(problem.start, problem.goal), false);
  for (let seed = 1; seed <= 10; seed++) {
    const random = createRandom(seed);
    const path = planPath({ ...problem, random });
    assert.ok(path);
    assertPath(path, problem);
    assertPath(shortcut(path, { edgeFree: problem.edgeFree, random }), problem);
  }
});

test('planPath works with six joints', () => {
  // A wall across the first joint, with one opening: all the others below zero.
  const open = (pose) => Math.abs(pose[0]) > 0.2 || pose.slice(1).every((v) => v < 0.3);
  const problem = {
    start: [-1, 0.5, 0.5, 0.5, 0.5, 0.5],
    goal: [1, 0.5, 0.5, 0.5, 0.5, 0.5],
    bounds: Array(6).fill([-1.5, 1.5]),
    isFree: open,
    edgeFree: (a, b) => {
      for (let k = 0; k <= 50; k++) if (!open(a.map((v, i) => v + ((b[i] - v) * k) / 50))) return false; // prettier-ignore
      return true;
    },
  };
  const path = planPath({ ...problem, random: createRandom(1), maxIterations: 20000 });
  assert.ok(path);
  assertPath(path, problem);
});

test('the search yields once per line, with the trees taking turns', () => {
  const problem = floorWith('wall').problem(START, GOAL);
  const search = growTwoTrees({ ...problem, random: createRandom(1) });
  let explorer = 0;
  for (const attempt of search) {
    if (attempt.connecting) assert.notEqual(attempt.tree, explorer);
    else {
      assert.equal(attempt.trees.length, 2);
      explorer = attempt.tree;
    }
  }
  const one = runSearch(growOneTree({ ...problem, random: createRandom(1) }));
  assertPath(one.path, problem);
  assert.deepEqual(runSearch(growOneTree({ ...problem, random: createRandom(1) }), 3), {
    path: null,
    attempts: 3,
  });
});

test('tryShortcut reports what happened', () => {
  const corner = [[0, 0], [1, 0], [1, 1]]; // prettier-ignore
  const places = (values) => () => values.shift();
  const clear = { edgeFree: () => true };
  const cut = tryShortcut(corner, { ...clear, random: places([0.75, 0.25]) });
  assert.equal(cut.result, 'cut');
  assert.deepEqual(cut.path, [[0, 0], [0.5, 0], [1, 0.5], [1, 1]]); // prettier-ignore
  assert.equal(tryShortcut(corner, { ...clear, random: places([0.1, 0.2]) }).result, 'skipped');
  const blocked = tryShortcut(corner, { edgeFree: () => false, random: places([0.25, 0.75]) });
  assert.equal(blocked.result, 'blocked');
  assert.equal(blocked.path, corner);
});

test('the design goal: only the hint map reaches it', () => {
  assert.equal(median([3, Infinity, 1]), 3);
  for (const name of ['empty', 'wall', 'pocket', 'tunnel']) {
    const problem = floorWith(name).problem(START, GOAL);
    const results = { one: [], two: [] };
    for (let seed = 1; seed <= judge.SEEDS; seed++) {
      const { one, two } = judge.run(problem, seed);
      results.one.push(one);
      results.two.push(two);
    }
    const [reached, message] = judge.verdict(results);
    assert.equal(reached, name === 'tunnel', `${name}: ${message}`);
  }
});
