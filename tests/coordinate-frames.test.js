import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  apply,
  applyInverse,
  compose,
  inverse,
  multiply,
  multiplyVector,
  poseFromSteps,
  poseMatrix,
  rpyToMatrix,
} from '../src/js/coordinate-frames-math.js';

const close = (actual, expected, tolerance = 1e-12) =>
  actual
    .flat()
    .forEach((value, i) =>
      assert.ok(Math.abs(value - expected.flat()[i]) < tolerance, `${actual} != ${expected}`),
    );

const a = { angle: 0.7, position: [2, -1] };
const b = { angle: -1.9, position: [0.5, 3] };
const point = [1.2, 0.4];

test('a quarter turn sends x to y, then the frame is moved', () => {
  close(apply({ angle: Math.PI / 2, position: [2, 3] }, [1, 0]), [2, 4]);
});

test('the inverse undoes a transform', () => {
  close(applyInverse(a, apply(a, point)), point);
  close(apply(inverse(a), apply(a, point)), point);
  close(
    multiply(poseMatrix(inverse(a)), poseMatrix(a)),
    poseMatrix({ angle: 0, position: [0, 0] }),
  );
});

test('composing poses matches multiplying matrices and applying one after the other', () => {
  close(poseMatrix(compose(a, b)), multiply(poseMatrix(a), poseMatrix(b)));
  close(apply(compose(a, b), point), apply(a, apply(b, point)));
  close(multiplyVector(poseMatrix(a), [...point, 1]), [...apply(a, point), 1]);
});

test('the order of turning and moving matters', () => {
  const turn = Math.PI / 2;
  close(poseFromSteps(turn, [3, 0], false).position, [3, 0]);
  close(poseFromSteps(turn, [3, 0], true).position, [0, 3]);
});

test('the two orders are the two products of the step matrices', () => {
  const turn = poseMatrix({ angle: 0.7, position: [0, 0] });
  const move = poseMatrix({ angle: 0, position: [3, 1] });
  close(poseMatrix(poseFromSteps(0.7, [3, 1], false)), multiply(move, turn));
  close(poseMatrix(poseFromSteps(0.7, [3, 1], true)), multiply(turn, move));
});

test('roll, pitch and yaw follow the fixed-axis convention', () => {
  const quarter = Math.PI / 2;
  close(multiplyVector(rpyToMatrix(quarter, 0, 0), [0, 1, 0]), [0, 0, 1]);
  close(multiplyVector(rpyToMatrix(0, quarter, 0), [1, 0, 0]), [0, 0, -1]); // nose down
  close(multiplyVector(rpyToMatrix(0, 0, quarter), [1, 0, 0]), [0, 1, 0]);
  // Roll first: y goes to z, and a yaw about z then leaves it alone.
  close(multiplyVector(rpyToMatrix(quarter, 0, quarter), [0, 1, 0]), [0, 0, 1]);
});

test('at 90 degrees of pitch only yaw minus roll matters', () => {
  close(rpyToMatrix(0.3, Math.PI / 2, 0.8), rpyToMatrix(0, Math.PI / 2, 0.5));
});

test('a rotation matrix is undone by its transpose', () => {
  const r = rpyToMatrix(0.4, -0.9, 2.2);
  const transpose = r[0].map((_, j) => r.map((row) => row[j]));
  close(multiply(transpose, r), rpyToMatrix(0, 0, 0));
});
