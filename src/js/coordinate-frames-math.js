// Rigid transforms. A planar pose is { angle, position }: the frame's heading in radians,
// counterclockwise, and the place of its origin, both seen from its parent frame.
import { add, rotate, sub } from './lib/vec.js';

/** Turns a point's coordinates in the frame into coordinates in the parent. */
export const apply = (pose, point) => add(rotate(point, pose.angle), pose.position);

/** The other way: from coordinates in the parent to coordinates in the frame. */
export const applyInverse = (pose, point) => rotate(sub(point, pose.position), -pose.angle);

/** The pose of `inner` seen from the parent of `outer`. */
export const compose = (outer, inner) => ({
  angle: outer.angle + inner.angle,
  position: apply(outer, inner.position),
});

/** The parent seen from the frame: undoes `pose`. */
export const inverse = (pose) => ({
  angle: -pose.angle,
  position: applyInverse(pose, [0, 0]),
});

/** The 2x2 rotation matrix, as rows. */
export const rotationMatrix = (angle) => [
  [Math.cos(angle), -Math.sin(angle)],
  [Math.sin(angle), Math.cos(angle)],
];

/** The 3x3 transform matrix, as rows. */
export function poseMatrix({ angle, position }) {
  const [top, bottom] = rotationMatrix(angle);
  return [
    [...top, position[0]],
    [...bottom, position[1]],
    [0, 0, 1],
  ];
}

/**
 * A turn about the parent's origin and a move along the parent's axes, done in either order.
 * @param {boolean} moveFirst  move and then turn, so the turn swings the frame round
 */
export const poseFromSteps = (angle, move, moveFirst) => ({
  angle,
  position: moveFirst ? rotate(move, angle) : move,
});

export const multiply = (a, b) =>
  a.map((row) => b[0].map((_, j) => row.reduce((sum, value, k) => sum + value * b[k][j], 0)));

export const multiplyVector = (matrix, vector) =>
  matrix.map((row) => row.reduce((sum, value, i) => sum + value * vector[i], 0));

/** Turn about the fixed x axis, then the fixed y axis, then the fixed z axis, as in URDF. */
export function rpyToMatrix(roll, pitch, yaw) {
  const [cr, sr] = [Math.cos(roll), Math.sin(roll)];
  const [cp, sp] = [Math.cos(pitch), Math.sin(pitch)];
  const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
  const aboutX = [
    [1, 0, 0],
    [0, cr, -sr],
    [0, sr, cr],
  ];
  const aboutY = [
    [cp, 0, sp],
    [0, 1, 0],
    [-sp, 0, cp],
  ];
  const aboutZ = [
    [cy, -sy, 0],
    [sy, cy, 0],
    [0, 0, 1],
  ];
  return multiply(aboutZ, multiply(aboutY, aboutX));
}
