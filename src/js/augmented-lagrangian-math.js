// Penalties and the augmented Lagrangian for one inequality, on the arm of the
// Gauss-Newton tutorial. No DOM code. A constraint value above zero means "broken".
import { closestOnSegment, distance, norm } from './lib/vec.js';
import {
  ARM,
  armResiduals,
  dampedStep,
  halfSquares,
  linearize,
  lineSearch,
} from './gauss-newton-math.js';

export const WALL = 0.8; // m, how far right the tip may go; the target is at 1.1 m
export const TOLERANCE = 1e-3; // m

const TARGET_PAST_WALL = ARM.target[0] - WALL;

/** How far the arm's tip is past the wall, in metres. */
export const wallViolation = (q) => armResiduals(q).r[0] + TARGET_PAST_WALL;

/**
 * The penalty and the multiplier term as one more residual, so that Gauss-Newton can
 * be used unchanged: 0.5 weight max(0, value + multiplier / weight)^2.
 */
export function penalizedResiduals(q, weight, multiplier = 0) {
  const { r, J } = armResiduals(q);
  const shifted = r[0] + TARGET_PAST_WALL + multiplier / weight;
  const root = Math.sqrt(weight);
  return shifted > 0
    ? { r: [...r, root * shifted], J: [...J, J[0].map((slope) => root * slope)] }
    : { r, J };
}

export const penalizedCost = (q, weight, multiplier = 0) =>
  halfSquares(penalizedResiduals(q, weight, multiplier).r);

const LONGEST_STEP = 1; // radian

/**
 * Damped Gauss-Newton with a line search, adjusting the damping the way swoop does.
 * Longer steps are cut to 1 radian, which keeps the run on the map.
 */
export function solveInner(start, weight, multiplier = 0, maxSteps = 300) {
  const path = [start];
  let q = start;
  let damping = 1e-4;
  let settled = false;
  for (let attempt = 0; attempt < maxSteps; attempt++) {
    const model = linearize(penalizedResiduals(q, weight, multiplier));
    if (Math.hypot(...model.gradient) < 1e-6) {
      settled = true;
      break;
    }
    let step = dampedStep(model, damping);
    if (step) {
      const shrink = Math.min(1, LONGEST_STEP / norm(step));
      step = [step[0] * shrink, step[1] * shrink];
    }
    const at = (alpha) => [q[0] + alpha * step[0], q[1] + alpha * step[1]];
    const slope = step ? model.gradient[0] * step[0] + model.gradient[1] * step[1] : 0;
    const { alpha } = step
      ? lineSearch((a) => penalizedCost(at(a), weight, multiplier), slope)
      : { alpha: 0 };
    if (alpha === 0) {
      damping = Math.max(damping * 30, 1e-4);
      continue;
    }
    damping = alpha > 0.5 ? Math.max(damping * 0.2, 1e-7) : damping * 2;
    q = at(alpha);
    path.push(q);
  }
  return { q, path, settled };
}

/** Raises the price of a broken limit and lowers that of one with room to spare, never below 0. */
export const updateMultiplier = (multiplier, weight, violation) =>
  Math.max(0, multiplier + weight * violation);

/** One round: solve with the multiplier fixed, then update it. */
export function solveRound(start, weight, multiplier) {
  const result = solveInner(start, weight, multiplier);
  const violation = wallViolation(result.q);
  return {
    ...result,
    violation,
    steps: result.path.length - 1,
    multiplier: updateMultiplier(multiplier, weight, violation),
  };
}

/**
 * The same in one dimension, solved exactly: minimize 0.5 (x - wish)^2 subject to x <= 0.
 * Returns the resting place x and the two parts of the push that holds it there.
 */
export function priceRound(wish, weight, multiplier) {
  const active = wish + multiplier / weight > 0;
  const x = active ? (wish - multiplier) / (1 + weight) : wish;
  const push = Math.max(0, weight * x + multiplier);
  return { x, push, multiplier: updateMultiplier(multiplier, weight, x) };
}

/**
 * Gradient descent on 0.5 |p - target|^2 + 0.5 weight max(0, x)^2, with the largest step
 * size that is safe everywhere, 1 / (1 + weight). Stops within `near` of the lowest point.
 */
export function descendPenalty(start, target, weight, near = 1e-3) {
  const lowest = [target[0] / (1 + weight), target[1]];
  const path = [start];
  while (distance(path.at(-1), lowest) > near) {
    const [x, y] = path.at(-1);
    path.push([
      x - (x - target[0] + weight * Math.max(0, x)) / (1 + weight),
      y - (y - target[1]) / (1 + weight),
    ]);
  }
  return { path, lowest };
}

/**
 * The best allowed place for a robot that wants to be at `target`, and the price of each
 * limit. With 'walls': x <= wall and y <= ceiling. With 'rail': y = 0.4 x exactly.
 */
export function bestAllowed(target, kind, { wall = 1, ceiling = 0.8, slope = 0.4 } = {}) {
  if (kind === 'walls') {
    const point = [Math.min(target[0], wall), Math.min(target[1], ceiling)];
    return { point, prices: [target[0] - point[0], target[1] - point[1]] };
  }
  const size = Math.hypot(1, slope);
  const off = (target[1] - slope * target[0]) / size; // signed distance from the rail
  return { point: [target[0] + (off * slope) / size, target[1] - off / size], prices: [off] };
}

/**
 * A path over a round post, with `count` points resting on a circle of `radius + margin`.
 * Returns how deep the points and the straight lines between them go into the post.
 */
export function pathOverPost(count, radius, margin) {
  const reach = radius + margin;
  const from = [-1.7, 0];
  const to = [1.7, 0];
  // Where a taut string from each end would touch the circle.
  const touch = Math.acos(reach / 1.7);
  const points = Array.from({ length: count }, (_, i) => {
    const angle = Math.PI - touch - ((Math.PI - 2 * touch) * i) / (count - 1);
    return [reach * Math.cos(angle), reach * Math.sin(angle)];
  });
  const path = [from, ...points, to];
  const deepest = path.slice(1).map((b, i) => {
    const at = closestOnSegment([0, 0], path[i], b);
    return { at, depth: radius - distance([0, 0], at) };
  });
  return {
    path,
    atPoints: Math.max(...points.map((p) => radius - distance([0, 0], p))),
    between: deepest.reduce((a, b) => (b.depth > a.depth ? b : a)),
  };
}
