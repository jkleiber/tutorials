// Derivatives of planar arms: exact ones from the geometry, and finite differences.
import { armJacobian, armPoints } from './lib/arm.js';
import {
  add,
  closestOnSegment,
  cross,
  degrees,
  distance,
  dot,
  normalize,
  perp,
  scale,
  sub,
} from './lib/vec.js';

/** Velocity of `point` when a joint turns at 1 rad/s: the joint axis crossed with the arm. */
export const rotatingColumn = (joint, point) => perp(sub(point, joint));

/** The arm used for the singularity demo. */
export const LENGTHS = [1.2, 1];
export const tip = (angles, lengths = LENGTHS) => armPoints(angles, lengths).at(-1);

/** One [dx, dy] column per joint of the two-joint arm. */
export const exactJacobian = (angles, lengths = LENGTHS) => armJacobian(armPoints(angles, lengths));

/** The values with one of them changed by `step`. */
export const nudge = (values, index, step) =>
  values.map((value, i) => (i === index ? value + step : value));

/** One column by moving a joint a little one way, or both ways when `central`. */
export function differenceColumn(position, angles, joint, step, central = false) {
  const ahead = position(nudge(angles, joint, step));
  const behind = central ? position(nudge(angles, joint, -step)) : position(angles);
  return scale(sub(ahead, behind), 1 / (central ? 2 * step : step));
}

/** The largest error of any column found by finite differences. */
export function differenceError(angles, step, central, lengths = LENGTHS) {
  const exact = exactJacobian(angles, lengths);
  const errors = exact.map((column, joint) =>
    distance(
      column,
      differenceColumn((q) => tip(q, lengths), angles, joint, step, central),
    ),
  );
  return Math.max(...errors);
}

/** Gripper velocity for given joint speeds: the columns, scaled and added. */
export const velocity = (columns, speeds) =>
  columns.reduce((sum, column, i) => add(sum, scale(column, speeds[i])), [0, 0]);

/** Angle between the lines two arrows lie on, in degrees from 0 to 90. */
export const lineAngle = (a, b) => degrees(Math.atan2(Math.abs(cross(a, b)), Math.abs(dot(a, b))));

export const SINGULAR_ANGLE = 1; // degrees
export const isSingular = ([a, b]) => lineAngle(a, b) <= SINGULAR_ANGLE;

// A sliding base carrying a two-joint arm. Positions: slide (m), shoulder and elbow (rad).
export const RAIL_ARM = [0.9, 0.7];
export const railPoints = ([slide, ...angles]) => armPoints(angles, RAIL_ARM, [slide, 0]);
export function railJacobian(positions) {
  const [shoulder, elbow, end] = railPoints(positions);
  return [[1, 0], rotatingColumn(shoulder, end), rotatingColumn(elbow, end)];
}

/**
 * The gap between a round obstacle and an arm whose links have a radius.
 * `normal` points from the obstacle to the arm, and `point` is on the center line of `link`.
 */
export function gap(points, linkRadius, obstacle) {
  let best = { value: Infinity };
  for (let link = 0; link < points.length - 1; link++) {
    const point = closestOnSegment(obstacle.center, points[link], points[link + 1]);
    const value = distance(point, obstacle.center) - linkRadius - obstacle.radius;
    if (value < best.value) best = { value, point, link };
  }
  return { ...best, normal: normalize(sub(best.point, obstacle.center)) };
}

/** How fast the gap grows as each joint turns, in meters per radian. */
export const gapGradient = (points, { point, link, normal }) =>
  points
    .slice(0, -1)
    .map((joint, i) => (i <= link ? dot(normal, rotatingColumn(joint, point)) : 0));

/** Joint changes of total size `size` that open the gap fastest. */
export const uphill = (gradient, size) => {
  const length = Math.hypot(...gradient);
  return gradient.map((rate) => (length ? (rate / length) * size : 0));
};

/** The longest and shortest gripper speeds when the joint speeds have a total size of 1. */
export function speedRange([a, b]) {
  const sum = dot(a, a) + dot(b, b);
  const area = Math.abs(cross(a, b));
  const fastest = Math.sqrt((sum + Math.sqrt(Math.max(sum * sum - 4 * area * area, 0))) / 2);
  return { fastest, slowest: fastest ? area / fastest : 0 };
}
