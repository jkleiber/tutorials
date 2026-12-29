import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cascade,
  elevatorArm,
  forward,
  isCarriedBy,
  isOnTarget,
  targetError,
  targetPositions,
  targets,
  twoArms,
} from '../src/js/forward-kinematics-math.js';
import { armPoints } from '../src/js/lib/arm.js';
import { degrees, radians } from '../src/js/lib/vec.js';

const near = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

test('the gripper matches the formula worked out by hand on the page', () => {
  for (const [lift, shoulder, elbow] of [
    [0, 0, 0],
    [0.3, 0.8, -1.4],
    [0.7, -1.2, 2],
  ]) {
    const { angle, position } = forward(elevatorArm, [lift, shoulder, elbow]).at(-1);
    near(position[0], -0.1 + 0.5 * Math.cos(shoulder) + 0.35 * Math.cos(shoulder + elbow));
    near(
      position[1],
      0.3 + 2 * lift + 0.5 * Math.sin(shoulder) + 0.35 * Math.sin(shoulder + elbow),
    );
    near(angle, shoulder + elbow);
  }
});

test('the arm part matches the shared planar arm', () => {
  const poses = forward(elevatorArm, [0.25, 0.6, 0.9]);
  const points = armPoints([0.6, 0.9], [0.5, 0.35], poses[2].position);
  [2, 3, 4].forEach((stage, i) => {
    near(poses[stage].position[0], points[i][0]);
    near(poses[stage].position[1], points[i][1]);
  });
});

test('each cascade stage rises one more joint travel than the last', () => {
  const stages = cascade(3);
  const [low, high] = [forward(stages, [0]), forward(stages, [0.4])];
  stages.forEach((_, i) => near(high[i].position[1] - low[i].position[1], 0.4 * (i + 1)));
});

test('a joint moves exactly the links it carries', () => {
  const zero = [0, 0, 0, 0, 0, 0];
  const before = forward(twoArms, zero);
  twoArms.forEach((_, mover) => {
    const after = forward(twoArms, zero.with(mover, 0.2));
    twoArms.forEach((_, i) => {
      const moved = JSON.stringify(after[i]) !== JSON.stringify(before[i]);
      assert.equal(moved, isCarriedBy(twoArms, i, mover), `${mover} ${i}`);
    });
  });
});

test('every parent comes before its children', () => {
  for (const stages of [elevatorArm, twoArms, cascade(3)]) {
    stages.forEach((stage, i) => assert.ok(stage.parent < i));
  }
});

test('targets are missed on load and reached with whole slider steps', () => {
  const start = forward(elevatorArm, [0.1, 0, 0]).at(-1);
  targets.forEach((target, i) => {
    assert.ok(!isOnTarget(targetError(start, target)));
    const [lift, ...angles] = targetPositions[i];
    const rounded = [
      Math.round(lift * 100) / 100,
      ...angles.map((a) => radians(Math.round(degrees(a)))),
    ];
    assert.ok(isOnTarget(targetError(forward(elevatorArm, rounded).at(-1), target)));
  });
});

test('heading error wraps round', () => {
  const pose = (angle) => ({ angle, position: [0, 0] });
  near(targetError(pose(radians(179)), pose(radians(-179))).angle, radians(2));
});
