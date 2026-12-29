// A planar arm of rotating joints. Each angle is relative to the previous link,
// counterclockwise, in radians.
import { add, perp, sub } from './vec.js';

/** Positions of the base, every joint and the tip: `lengths.length + 1` points. */
export function armPoints(angles, lengths, base = [0, 0]) {
  const points = [base];
  let heading = 0;
  lengths.forEach((length, i) => {
    heading += angles[i];
    points.push(add(points[i], [length * Math.cos(heading), length * Math.sin(heading)]));
  });
  return points;
}

/** One [dx, dy] column per joint: how `point` on the last link moves with that joint. */
export function armJacobian(points, point = points.at(-1)) {
  return points.slice(0, -1).map((joint) => perp(sub(point, joint)));
}
