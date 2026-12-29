import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ARM,
  LIMITS,
  blockedCells,
  cellOf,
  clearance,
  connected,
  lineClear,
  poseFor,
} from '../src/js/configuration-space-math.js';
import { armPoints } from '../src/js/lib/arm.js';
import { createRandom } from '../src/js/lib/random.js';
import { distance, lerp, radians } from '../src/js/lib/vec.js';

const GRID = { columns: 170, rows: 150 };
const pose = (a, b) => [radians(a), radians(b)];
const START = pose(20, 30);
const GOAL = pose(140, 30);
const POST = [{ center: [0.02, 1.45], radius: 0.25 }];

const randomPose = (random) => LIMITS.map(([low, high]) => low + random() * (high - low));
const randomPost = (random) => ({
  center: [random() * 3 - 1.5, random() * 3 - 1.5],
  radius: 0.05 + random() * 0.3,
});

test('clearance matches hand-worked distances', () => {
  const post = [{ center: [0.5, 0.5], radius: 0.1 }];
  assert.ok(Math.abs(clearance([0, 0], post) - (0.5 - 0.1 - ARM.radius)) < 1e-12);
  const beyond = [{ center: [2, 0], radius: 0.1 }];
  assert.ok(Math.abs(clearance([0, 0], beyond) - (0.2 - 0.1 - ARM.radius)) < 1e-12);
  assert.ok(clearance([Math.PI / 2, 0], [{ center: [0, 1.4], radius: 0.1 }]) < 0);
});

test('lineClear agrees with checking many poses along random lines', () => {
  const random = createRandom(1);
  let blocked = 0;
  for (let i = 0; i < 400; i++) {
    const obstacles = [randomPost(random), randomPost(random)];
    const [a, b] = [randomPose(random), randomPose(random)];
    let gap = Infinity;
    for (let k = 0; k <= 1000; k++) gap = Math.min(gap, clearance(lerp(a, b, k / 1000), obstacles));
    if (gap <= 0) {
      blocked++;
      assert.equal(lineClear(a, b, obstacles), false);
    } else if (gap > 0.02) assert.equal(lineClear(a, b, obstacles), true);
  }
  assert.ok(blocked > 50 && blocked < 350);
});

test('the blocked map agrees with checking each pose, and can be added to', () => {
  const random = createRandom(2);
  const obstacles = [randomPost(random), randomPost(random), randomPost(random)];
  const cells = blockedCells(obstacles, GRID);
  for (let i = 0; i < cells.length; i++) {
    const column = i % GRID.columns;
    const row = Math.floor(i / GRID.columns);
    const q = [-169 + 2 * column, 149 - 2 * row].map(radians);
    assert.equal(cellOf(q, GRID), i);
    const gap = clearance(q, obstacles);
    if (Math.abs(gap) > 1e-9) assert.equal(cells[i] > 0, gap < 0);
  }
  const added = blockedCells(obstacles.slice(0, 1), GRID);
  blockedCells(obstacles.slice(1), { ...GRID, cells: added });
  assert.deepEqual(added.map(Boolean), cells.map(Boolean));
});

test('a post within reach of the first link blocks every elbow angle', () => {
  const cells = blockedCells([{ center: [0, 0.6], radius: 0.1 }], GRID);
  const column = cellOf(pose(90, 0), GRID) % GRID.columns;
  for (let row = 0; row < GRID.rows; row++) assert.equal(cells[row * GRID.columns + column], 1);
  assert.equal(connected(cells, GRID.columns, cellOf(START, GRID), cellOf(GOAL, GRID)), false);
  // The map doesn't wrap: both sides are free at the limits, yet not joined.
  assert.equal(connected(cells, GRID.columns, cellOf(pose(-170, 0), GRID), cellOf(pose(170, 0), GRID)), false); // prettier-ignore
});

test('the design goal: straight across is blocked, folding the elbow is clear', () => {
  assert.equal(lineClear(START, GOAL, POST), false);
  for (const elbow of [140, -140]) {
    const path = [START, pose(20, elbow), pose(140, elbow), GOAL];
    assert.ok(
      path.slice(1).every((q, i) => lineClear(path[i], q, POST)),
      `elbow ${elbow}`,
    );
  }
});

test('poseFor puts the gripper at the point, with the bend asked for', () => {
  const random = createRandom(3);
  for (let i = 0; i < 200; i++) {
    const q = randomPose(random);
    const tip = armPoints(q, ARM.lengths)[2];
    const solved = poseFor(tip, Math.sign(q[1]), q[0]);
    assert.ok(distance(solved, q) < 1e-6);
  }
  assert.equal(poseFor([1.9, 0], 1), null);
  assert.equal(poseFor([0.1, 0], 1), null);
});
