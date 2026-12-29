// Collision checks and maps for a two-joint planar arm. No DOM code.
// A pose is [shoulder, elbow] in radians, counterclockwise. The elbow angle is
// relative to the first link. Obstacles are discs: { center: [x, y], radius }.
import { armPoints } from './lib/arm.js';
import { clamp, closestOnSegment, distance, radians } from './lib/vec.js';

/** Link lengths, and how thick the links are (half their width), in metres. */
export const ARM = { lengths: [1, 0.8], radius: 0.06 };

/** [lowest, highest] angle of each joint. */
export const LIMITS = [
  [radians(-170), radians(170)],
  [radians(-150), radians(150)],
];

export const clampPose = (pose, limits = LIMITS) =>
  pose.map((angle, i) => clamp(angle, limits[i][0], limits[i][1]));

export const withinLimits = (pose, limits = LIMITS) =>
  pose.every((angle, i) => angle >= limits[i][0] && angle <= limits[i][1]);

/** Gap between one link and the nearest obstacle. Negative when they overlap. */
function linkClearance(a, b, obstacles, radius) {
  let gap = Infinity;
  for (const obstacle of obstacles) {
    const nearest = distance(obstacle.center, closestOnSegment(obstacle.center, a, b));
    gap = Math.min(gap, nearest - obstacle.radius - radius);
  }
  return gap;
}

/** Gap between the arm and the nearest obstacle. Negative when they overlap. */
export function clearance(pose, obstacles, arm = ARM) {
  const [base, elbow, tip] = armPoints(pose, arm.lengths);
  return Math.min(
    linkClearance(base, elbow, obstacles, arm.radius),
    linkClearance(elbow, tip, obstacles, arm.radius),
  );
}

/**
 * Whether the arm stays clear all the way along the straight line between two poses.
 *
 * No point of the arm can move further than |change in shoulder| * (both lengths) +
 * |change in elbow| * (second length). If the gap in the middle of the line is wider
 * than that, the whole line is clear; otherwise, look at each half. Nothing can slip
 * between samples. Lines that come within a millimetre count as blocked.
 */
export function lineClear(a, b, obstacles, arm = ARM) {
  const middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const gap = clearance(middle, obstacles, arm);
  if (gap <= 0) return false;
  const motion =
    Math.abs(middle[0] - a[0]) * (arm.lengths[0] + arm.lengths[1]) +
    Math.abs(middle[1] - a[1]) * arm.lengths[1];
  if (gap > motion) return true;
  if (motion < 1e-3) return false;
  return lineClear(a, middle, obstacles, arm) && lineClear(middle, b, obstacles, arm);
}

/**
 * Checks a grid of poses. Returns one byte per cell, row by row, with the lowest
 * shoulder angle on the left and the highest elbow angle at the top:
 * 0 free, 1 the first link hits something, 2 only the second link does.
 *
 * Pass an earlier `cells` with only the new obstacles to add them to it.
 */
export function blockedCells(
  obstacles,
  { columns, rows, limits = LIMITS, arm = ARM, cells = new Uint8Array(columns * rows) },
) {
  const [[left, right], [bottom, top]] = limits;
  const [first, second] = arm.lengths;
  for (let column = 0; column < columns; column++) {
    const shoulder = left + ((column + 0.5) / columns) * (right - left);
    const ex = first * Math.cos(shoulder);
    const ey = first * Math.sin(shoulder);
    for (const { center, radius } of obstacles) {
      const reach = radius + arm.radius;
      const nearest = closestOnSegment(center, [0, 0], [ex, ey]);
      if (distance(center, nearest) <= reach) {
        for (let row = 0; row < rows; row++) cells[row * columns + column] = 1;
        break;
      }
      const dx = center[0] - ex;
      const dy = center[1] - ey;
      if (Math.hypot(dx, dy) > reach + second) continue;
      for (let row = 0; row < rows; row++) {
        const index = row * columns + column;
        if (cells[index]) continue;
        const heading = shoulder + top - ((row + 0.5) / rows) * (top - bottom);
        const cos = Math.cos(heading);
        const sin = Math.sin(heading);
        const along = clamp(dx * cos + dy * sin, 0, second);
        if (Math.hypot(dx - along * cos, dy - along * sin) <= reach) cells[index] = 2;
      }
    }
  }
  return cells;
}

/** Whether free cells join two cells of a grid, moving up, down, left and right. */
export function connected(cells, columns, from, to) {
  if (cells[from] || cells[to]) return false;
  const seen = new Uint8Array(cells.length);
  const queue = [from];
  seen[from] = 1;
  while (queue.length > 0) {
    const cell = queue.pop();
    if (cell === to) return true;
    const column = cell % columns;
    const next = [];
    if (column > 0) next.push(cell - 1);
    if (column < columns - 1) next.push(cell + 1);
    if (cell >= columns) next.push(cell - columns);
    if (cell + columns < cells.length) next.push(cell + columns);
    for (const neighbour of next) {
      if (seen[neighbour] || cells[neighbour]) continue;
      seen[neighbour] = 1;
      queue.push(neighbour);
    }
  }
  return false;
}

/** The grid cell that holds a pose, numbered as in `blockedCells`. */
export function cellOf(pose, { columns, rows, limits = LIMITS }) {
  const [[left, right], [bottom, top]] = limits;
  const column = Math.floor(((pose[0] - left) / (right - left)) * columns);
  const row = Math.floor(((top - pose[1]) / (top - bottom)) * rows);
  return clamp(row, 0, rows - 1) * columns + clamp(column, 0, columns - 1);
}

/**
 * The pose that puts the gripper at `point` with the elbow bent in the direction of
 * `bend` (1 or -1), or null if it is out of reach. The shoulder angle comes out
 * within half a turn of `near`.
 */
export function poseFor(point, bend, near = 0, arm = ARM) {
  const [first, second] = arm.lengths;
  const reach = Math.hypot(...point);
  const cos = (reach ** 2 - first ** 2 - second ** 2) / (2 * first * second);
  if (Math.abs(cos) > 1 + 1e-9) return null;
  const elbow = bend * Math.acos(clamp(cos, -1, 1));
  const shoulder =
    Math.atan2(point[1], point[0]) -
    Math.atan2(second * Math.sin(elbow), first + second * Math.cos(elbow));
  return [shoulder - 2 * Math.PI * Math.round((shoulder - near) / (2 * Math.PI)), elbow];
}
