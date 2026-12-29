// Forward kinematics of a planar robot, described the way swoop describes one: a list of
// stages, each a joint and the link it moves, where every parent comes before its children.
import { compose } from './coordinate-frames-math.js';
import { distance, radians, scale } from './lib/vec.js';

/**
 * @typedef {object} Stage
 * @property {string} name
 * @property {'linear' | 'rotational' | 'fixed'} type
 * @property {number} parent  index of an earlier stage, or -1 for the base
 * @property {{ angle: number, position: number[] }} origin  the joint, seen from the parent link
 * @property {number[]} [axis]  the direction a linear joint slides in, in its own frame
 * @property {number} [dof]  which entry of the joint positions drives it
 * @property {number} [ratio]  the stage moves by ratio * joint position
 */

const at = (x, y, angle = 0) => ({ angle, position: [x, y] });
const UP = [0, 1];

/** How far a stage has moved from its zero position, in meters or radians. */
export const displacement = ({ dof, ratio = 1 }, positions) =>
  dof === undefined ? 0 : ratio * positions[dof];

/** The transform added by the joint itself. */
export function jointMotion(stage, positions) {
  const amount = displacement(stage, positions);
  if (stage.type === 'linear') return { angle: 0, position: scale(stage.axis, amount) };
  return { angle: amount, position: [0, 0] };
}

/** The transform from a stage's link to its parent's link: where the joint is, then its motion. */
export const stageTransform = (stage, positions) =>
  compose(stage.origin, jointMotion(stage, positions));

/** The pose of every link in the base frame, in one pass from the base to the tips. */
export function forward(stages, positions) {
  const poses = [];
  for (const stage of stages) {
    const parent = stage.parent < 0 ? at(0, 0) : poses[stage.parent];
    poses.push(compose(parent, stageTransform(stage, positions)));
  }
  return poses;
}

/** Whether moving stage `mover` carries stage `index` with it. */
export function isCarriedBy(stages, index, mover) {
  for (let i = index; i >= 0; i = stages[i].parent) if (i === mover) return true;
  return false;
}

/** Elevator stages that share one motor: each slides on the one before. */
export const cascade = (count, spacing = 0.08) =>
  Array.from({ length: count }, (_, i) => ({
    name: `Stage ${i + 1}`,
    type: 'linear',
    parent: i - 1,
    origin: at(0, spacing),
    axis: UP,
    dof: 0,
  }));

export const UPPER_ARM = 0.5;
export const FOREARM = 0.35;

/** The robot of the main demo. Joint positions: lift (m), shoulder and elbow (rad). */
export const elevatorArm = [
  { name: 'First stage', type: 'linear', parent: -1, origin: at(-0.2, 0.2), axis: UP, dof: 0 },
  { name: 'Carriage', type: 'linear', parent: 0, origin: at(0, 0.1), axis: UP, dof: 0 },
  { name: 'Upper arm', type: 'rotational', parent: 1, origin: at(0.1, 0), dof: 1 },
  { name: 'Forearm', type: 'rotational', parent: 2, origin: at(UPPER_ARM, 0), dof: 2 },
  { name: 'Gripper', type: 'fixed', parent: 3, origin: at(FOREARM, 0) },
];

/** A robot with two arms and a camera on a lifting body. */
export const twoArms = [
  { name: 'Body', type: 'linear', parent: -1, origin: at(0, 0.55), axis: UP, dof: 0 },
  {
    name: 'Left upper arm',
    type: 'rotational',
    parent: 0,
    origin: at(-0.22, 0.4, Math.PI),
    dof: 1,
  },
  { name: 'Left forearm', type: 'rotational', parent: 1, origin: at(0.4, 0), dof: 2 },
  { name: 'Right upper arm', type: 'rotational', parent: 0, origin: at(0.22, 0.4), dof: 3 },
  { name: 'Right forearm', type: 'rotational', parent: 3, origin: at(0.4, 0), dof: 4 },
  { name: 'Camera', type: 'rotational', parent: 0, origin: at(0, 0.55, Math.PI / 2), dof: 5 },
];

/** Joint positions that put the gripper on each target, so every target can be reached. */
export const targetPositions = [
  [0.42, radians(38), radians(-85)],
  [0.12, radians(-42), radians(78)],
  [0.55, radians(64), radians(71)],
];
export const targets = targetPositions.map((positions) => forward(elevatorArm, positions).at(-1));

export const TOLERANCE = { distance: 0.03, angle: radians(5) };

/** How far a gripper pose is from a target: meters and radians, both at least 0. */
export function targetError(pose, target) {
  const turn = pose.angle - target.angle;
  return {
    distance: distance(pose.position, target.position),
    angle: Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))),
  };
}
export const isOnTarget = (error) =>
  error.distance <= TOLERANCE.distance && error.angle <= TOLERANCE.angle;
