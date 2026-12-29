// Uniform cubic B-splines, without any DOM code.
//
// A spline is an array of at least four control points, and every control point is an
// array with one number per dimension: [x, y] for a path on a plane, one angle per joint
// for an arm, [height] for a single value. `n` control points make `n - 3` pieces
// ("segments"). Each segment takes `segmentTime` seconds, so the whole motion lasts
// `(n - 3) * segmentTime`. No function changes its arguments.

/**
 * `DIFFERENCES[k]` holds the weights that turn `k + 1` neighbouring control points into one
 * control value of the k-th derivative, before dividing by `segmentTime ** k`.
 */
export const DIFFERENCES = [[1], [-1, 1], [1, -2, 1], [-1, 3, -3, 1]];

/** Weighted sum of points: `weights[0] * points[first] + weights[1] * points[first + 1] + ...` */
function combine(points, first, weights) {
  return points[first].map((_, axis) =>
    weights.reduce((sum, weight, i) => sum + weight * points[first + i][axis], 0),
  );
}

export const segmentCount = (points) => points.length - 3;

/**
 * Weights of the four control points of a segment, at `fraction` (0 to 1) of the way through.
 * `order` 0 gives the position, 1 the velocity, 2 the acceleration and 3 the jerk; divide the
 * weighted sum of the points by `segmentTime ** order`. Order 0 weights are never negative
 * and add up to 1. The others add up to 0.
 */
export function weights(fraction, order = 0) {
  const u = fraction;
  const v = 1 - u;
  if (order === 0) {
    return [
      v ** 3 / 6,
      (3 * u ** 3 - 6 * u ** 2 + 4) / 6,
      (-3 * u ** 3 + 3 * u ** 2 + 3 * u + 1) / 6,
      u ** 3 / 6,
    ];
  }
  if (order === 1) {
    return [-(v ** 2) / 2, (3 * u ** 2 - 4 * u) / 2, (-3 * u ** 2 + 2 * u + 1) / 2, u ** 2 / 2];
  }
  if (order === 2) return [v, 3 * u - 2, 1 - 3 * u, u];
  return [...DIFFERENCES[3]];
}

/** Which segment `time` falls in, and how far through it. Time is clamped to the motion. */
export function locate(points, segmentTime, time) {
  const segments = segmentCount(points);
  const elapsed = Math.min(Math.max(time / segmentTime, 0), segments);
  const segment = Math.min(Math.floor(elapsed), segments - 1);
  return { segment, fraction: elapsed - segment };
}

/** `{ position, velocity, acceleration, jerk }` at `time` seconds, each one number per axis. */
export function sample(points, segmentTime, time) {
  const { segment, fraction } = locate(points, segmentTime, time);
  const at = (order) =>
    combine(
      points,
      segment,
      weights(fraction, order).map((weight) => weight / segmentTime ** order),
    );
  return { position: at(0), velocity: at(1), acceleration: at(2), jerk: at(3) };
}

/** Evenly spaced positions along the spline, `perSegment` for every segment, plus the end. */
export function samplePath(points, perSegment = 16) {
  const count = segmentCount(points) * perSegment;
  return Array.from({ length: count + 1 }, (_, i) => sample(points, 1, i / perSegment).position);
}

/**
 * Control values of the velocity (`order` 1), acceleration (2) or jerk (3): scaled differences
 * of neighbouring control points, `points.length - order` of them. The derivative is itself a
 * uniform B-spline of these values, so on every axis it stays between the smallest and the
 * largest of them.
 */
export function derivativePoints(points, segmentTime, order = 1) {
  const scaled = DIFFERENCES[order].map((weight) => weight / segmentTime ** order);
  return Array.from({ length: points.length - order }, (_, i) => combine(points, i, scaled));
}

/**
 * The time at which each control value of the `order`-th derivative acts most, for drawing it
 * against time. The first and last can lie outside the motion.
 */
export function controlTimes(points, segmentTime, order = 0) {
  return Array.from({ length: points.length - order }, (_, i) => (i - 1 + order / 2) * segmentTime);
}

/**
 * The three control points that make the spline pass through a state at a knot:
 * the first three points for the start of a motion, or the last three for its end.
 * `velocity` and `acceleration` default to zero, which stacks all three on `position`.
 */
export function boundaryPoints({ position, velocity, acceleration }, segmentTime) {
  const step = (axis) => segmentTime * (velocity?.[axis] ?? 0);
  const bend = (axis) => (segmentTime ** 2 * (acceleration?.[axis] ?? 0)) / 6;
  return [
    position.map((x, axis) => x - step(axis) + 2 * bend(axis)),
    position.map((x, axis) => x - bend(axis)),
    position.map((x, axis) => x + step(axis) + 2 * bend(axis)),
  ];
}

/**
 * How `boundaryPoints` moves with the logarithm of the segment time: d(point) / d(log T).
 * An optimizer that also chooses the duration needs this.
 */
export function boundaryPointsByLogTime({ position, velocity, acceleration }, segmentTime) {
  const step = (axis) => segmentTime * (velocity?.[axis] ?? 0);
  const bend = (axis) => (segmentTime ** 2 * (acceleration?.[axis] ?? 0)) / 3;
  return [
    position.map((_, axis) => -step(axis) + 2 * bend(axis)),
    position.map((_, axis) => -bend(axis)),
    position.map((_, axis) => step(axis) + 2 * bend(axis)),
  ];
}

/** A copy of `points` whose first and last three are set by the `start` and `end` states. */
export function applyBoundary(points, segmentTime, start, end) {
  return [
    ...(start ? boundaryPoints(start, segmentTime) : points.slice(0, 3)),
    ...points.slice(3, -3),
    ...(end ? boundaryPoints(end, segmentTime) : points.slice(-3)),
  ];
}

/**
 * The shortest segment time at which every velocity, acceleration and jerk control value is
 * within its limit, for these exact control points. Limits are for each axis on its own, and
 * may be left out. Stretching time by s divides velocity by s, acceleration by s^2 and jerk
 * by s^3. (Points set by a moving start or end change with the time, so they would need
 * `applyBoundary` again.)
 */
export function shortestSegmentTime(points, limits) {
  const order = { velocity: 1, acceleration: 2, jerk: 3 };
  let time = 0;
  for (const [name, limit] of Object.entries(limits)) {
    const largest = Math.max(...derivativePoints(points, 1, order[name]).flat().map(Math.abs));
    time = Math.max(time, (largest / limit) ** (1 / order[name]));
  }
  return time;
}

/** Corners of the smallest convex shape around 2D points, counterclockwise. */
export function convexHull(points) {
  const sorted = [...points]
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .filter((p, i, all) => i === 0 || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
  const half = (list) => {
    const chain = [];
    for (const p of list) {
      while (chain.length > 1) {
        const [a, b] = chain.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        chain.pop();
      }
      chain.push(p);
    }
    return chain.slice(0, -1);
  };
  const hull = [...half(sorted), ...half(sorted.reverse())];
  return hull.length > 0 ? hull : [sorted[0]];
}

/** A single Bezier curve steered by all of `points` at once, to compare with a spline. */
export function bezier(points, t) {
  let level = points;
  while (level.length > 1) {
    level = level.slice(1).map((b, i) => b.map((x, axis) => (1 - t) * level[i][axis] + t * x));
  }
  return level[0];
}

/**
 * The gate puzzle of the main demo. A wall at `x` has one opening from `low` to `high`; the
 * path is through if it crosses the wall, and only ever inside the opening.
 */
export const course = {
  start: [1, 1],
  end: [9, 5],
  gates: [
    { x: 3.5, low: 3.8, high: 5 },
    { x: 6.5, low: 1, high: 2.2 },
  ],
  limit: 1.5, // m/s, on each axis
  longest: 11, // s
};

export function passesGate(path, { x, low, high }) {
  let crossed = false;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    if (a[0] < x === b[0] < x) continue;
    crossed = true;
    const y = a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    if (y < low || y > high) return false;
  }
  return crossed;
}

/** Checks a motion through the course. `free` are the points between the stacked ends. */
export function checkCourse(free, duration) {
  const { start, end, gates, limit, longest } = course;
  const points = [start, start, start, ...free, end, end, end];
  const segmentTime = duration / segmentCount(points);
  const path = samplePath(points, 24);
  const velocityPoints = derivativePoints(points, segmentTime);
  const tooFast = velocityPoints.map((v) => v.some((x) => Math.abs(x) > limit + 1e-9));
  const passed = gates.map((gate) => passesGate(path, gate));
  const inTime = duration <= longest + 1e-9;
  return {
    points,
    segmentTime,
    path,
    velocityPoints,
    tooFast,
    passed,
    inTime,
    reached: passed.every(Boolean) && !tooFast.includes(true) && inTime,
  };
}
