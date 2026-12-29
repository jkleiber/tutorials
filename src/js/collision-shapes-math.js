// Signed distance between two rounded boxes in 2D.
//
// A shape is { center, angle, half: [x, y], radius }: a box core with half sizes `half`,
// padded by `radius`. No half sizes makes a circle, one makes a capsule, two make a box.
import { add, closestOnSegment, distance, dot, norm, rotate, scale, sub } from './lib/vec.js';

const EPS = 1e-9;

/** The core's corners, counterclockwise. Some coincide for a circle or a capsule. */
export function corners({ center, angle, half: [x, y] }) {
  return [
    [x, y],
    [-x, y],
    [-x, -y],
    [x, -y],
  ].map((corner) => add(center, rotate(corner, angle)));
}

/** The shape's edge as a polygon, for drawing, optionally grown by a margin. */
export function outline(shape, margin = 0) {
  const radius = shape.radius + margin;
  if (radius <= 0) return corners(shape);
  return corners(shape).flatMap((corner, i) =>
    Array.from({ length: 13 }, (_, k) => {
      const heading = shape.angle + ((i + k / 12) * Math.PI) / 2;
      return add(corner, [radius * Math.cos(heading), radius * Math.sin(heading)]);
    }),
  );
}

export function area({ half: [x, y], radius }) {
  return 4 * x * y + 4 * radius * (x + y) + Math.PI * radius ** 2;
}

/** Signed distance from a point to a shape's surface: negative inside. */
export function pointDistance(point, shape) {
  const local = rotate(sub(point, shape.center), -shape.angle);
  const outside = [Math.abs(local[0]) - shape.half[0], Math.abs(local[1]) - shape.half[1]];
  const beyond = norm([Math.max(outside[0], 0), Math.max(outside[1], 0)]);
  return beyond + Math.min(Math.max(...outside), 0) - shape.radius;
}

/** Signed distance between two circles. */
export const circleDistance = (centerA, radiusA, centerB, radiusB) =>
  distance(centerA, centerB) - radiusA - radiusB;

/** How far the core reaches from its centre along a unit axis: half the length of its shadow. */
export function extent({ angle, half }, axis) {
  const local = rotate(axis, -angle);
  return Math.abs(local[0]) * half[0] + Math.abs(local[1]) * half[1];
}

/** The shape's shadow on a unit axis, as [start, end]. */
export function shadow(shape, axis) {
  const middle = dot(shape.center, axis);
  const reach = extent(shape, axis) + shape.radius;
  return [middle - reach, middle + reach];
}

/** The gap between the shadows on a unit axis, whichever is first. Negative if they overlap. */
export function separation(a, b, axis) {
  const between = Math.abs(dot(sub(a.center, b.center), axis));
  return between - extent(a, axis) - extent(b, axis) - a.radius - b.radius;
}

/**
 * The separating axis test: each box's two side directions, with the gap between the
 * shadows. Each axis points from B towards A.
 */
export function candidateAxes(a, b) {
  return [a, a, b, b].map((shape, i) => {
    let axis = rotate(i % 2 ? [0, 1] : [1, 0], shape.angle);
    if (dot(sub(a.center, b.center), axis) < 0) axis = scale(axis, -1);
    return { axis, owner: i < 2 ? 'a' : 'b', separation: separation(a, b, axis) };
  });
}

/** The core's furthest point along `direction`, in the middle of a side that faces it squarely. */
export function support({ center, angle, half }, direction) {
  const local = rotate(direction, -angle);
  const point = local.map((value, i) => (Math.abs(value) < EPS ? 0 : Math.sign(value) * half[i]));
  return add(center, rotate(point, angle));
}

/** Closest points of two separate cores. One of them is always a corner of its core. */
function closestCores(a, b) {
  const [cornersA, cornersB] = [corners(a), corners(b)];
  const pairs = [];
  for (let i = 0; i < 4; i++) {
    for (let k = 0; k < 4; k++) {
      const onB = closestOnSegment(cornersA[i], cornersB[k], cornersB[(k + 1) % 4]);
      const onA = closestOnSegment(cornersB[i], cornersA[k], cornersA[(k + 1) % 4]);
      pairs.push([cornersA[i], onB], [onA, cornersB[i]]);
    }
  }
  const lengths = pairs.map(([p, q]) => distance(p, q));
  const best = Math.min(...lengths);
  // Parallel sides tie. The average of equally close pairs is just as close, and centred.
  const ties = pairs.filter((_, i) => lengths[i] <= best + EPS);
  const mean = (side) =>
    scale(
      ties.reduce((sum, pair) => add(sum, pair[side]), [0, 0]),
      1 / ties.length,
    );
  return [mean(0), mean(1)];
}

/**
 * Signed distance between two shapes.
 * `normal` points from B to A: moving A by -value * normal makes an overlapping pair touch.
 * `pointA` and `pointB` are the matching points on the two surfaces.
 */
export function shapeDistance(a, b) {
  const axes = candidateAxes(a, b);
  const radii = a.radius + b.radius;
  let best = 0;
  axes.forEach((candidate, i) => {
    if (candidate.separation > axes[best].separation + EPS) best = i;
  });

  let normal = axes[best].axis;
  let core = axes[best].separation + radii; // without the rounding
  let pointA;
  let pointB;
  if (core > EPS) {
    // Apart. The gap between the shadows may be too small, so measure the real one.
    [pointA, pointB] = closestCores(a, b);
    core = distance(pointA, pointB);
    normal = scale(sub(pointA, pointB), 1 / core);
  } else if (axes[best].owner === 'a') {
    pointB = support(b, normal);
    pointA = add(pointB, scale(normal, core));
  } else {
    pointA = support(a, scale(normal, -1));
    pointB = sub(pointA, scale(normal, core));
  }

  return {
    value: core - radii,
    normal,
    pointA: sub(pointA, scale(normal, a.radius)),
    pointB: add(pointB, scale(normal, b.radius)),
    axes,
    best,
  };
}

/**
 * Judges a push that started with the shapes overlapping by `depth` and has moved one of
 * them by `moved`. `value` is the signed distance now.
 */
export const PUSH_TOLERANCE = 1;
export function judgePush({ depth, moved, value }) {
  const separated = value >= -EPS;
  return { separated, reached: separated && moved <= depth + PUSH_TOLERANCE };
}
