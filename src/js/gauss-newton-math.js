// Nonlinear least squares in two unknowns: gradient descent, damped Gauss-Newton and
// a line search. No DOM code. Costs are always half the sum of the squared residuals.
import { armJacobian, armPoints } from './lib/arm.js';

export const ARM = {
  lengths: [1, 0.8], // m
  target: [1.1, 0.6], // m
  clearance: 0.35, // m, the height above the bench where the elbow should stay
};

/** Elbow angles across, shoulder angles up: [elbowMin, elbowMax, shoulderMin, shoulderMax]. */
export const MAP_BOUNDS = [-Math.PI, Math.PI, -1.5, 2.7];

/**
 * The residuals of the arm at `q` = [shoulder, elbow], in metres, and one row of
 * derivatives [d/dshoulder, d/delbow] for each:
 * how far right of the target the tip is, how far above it, and how much of the
 * elbow's clearance is missing.
 */
export function armResiduals(q) {
  const points = armPoints(q, ARM.lengths);
  const [, elbow, tip] = points;
  const [byShoulder, byElbow] = armJacobian(points);
  const missing = ARM.clearance - elbow[1];
  return {
    r: [tip[0] - ARM.target[0], tip[1] - ARM.target[1], Math.max(0, missing)],
    J: [
      [byShoulder[0], byElbow[0]],
      [byShoulder[1], byElbow[1]],
      missing > 0 ? [-elbow[0], 0] : [0, 0],
    ],
  };
}

export const halfSquares = (r) => 0.5 * r.reduce((sum, value) => sum + value * value, 0);
export const armCost = (q) => halfSquares(armResiduals(q).r);

/** From residuals and their derivatives: cost, gradient J'r and curvature J'J as [a, b, c] = [[a, b], [b, c]]. */
export function linearize({ r, J }) {
  const gradient = [0, 0];
  const curvature = [0, 0, 0];
  r.forEach((value, i) => {
    const [x, y] = J[i];
    gradient[0] += x * value;
    gradient[1] += y * value;
    curvature[0] += x * x;
    curvature[1] += x * y;
    curvature[2] += y * y;
  });
  return { cost: halfSquares(r), gradient, curvature };
}

/** Solves (curvature + damping I) step = -gradient. Null if there is no single answer. */
export function dampedStep({ gradient, curvature }, damping) {
  const a = curvature[0] + damping;
  const b = curvature[1];
  const c = curvature[2] + damping;
  const determinant = a * c - b * b;
  if (!(determinant > 1e-14)) return null;
  return [
    (b * gradient[1] - c * gradient[0]) / determinant,
    (b * gradient[0] - a * gradient[1]) / determinant,
  ];
}

/** The cost that the model behind a Gauss-Newton step (without the damping) expects after `step`. */
export function predictedCost({ cost, gradient: g, curvature: [a, b, c] }, [x, y]) {
  return cost + g[0] * x + g[1] * y + 0.5 * (a * x * x + 2 * b * x * y + c * y * y);
}

/**
 * Tries a full step, then shorter ones, until the cost has fallen by at least a small
 * share of what the slope promises. The next length is the bottom of the parabola through
 * what is known so far, kept between 10% and 60% of the last one. Same rule as swoop.
 * `costAt(alpha)` is the cost after that fraction of the step; `slope` is its derivative at 0.
 */
export function lineSearch(costAt, slope, attempts = 5) {
  const start = costAt(0);
  const trials = [];
  let alpha = 1;
  for (let i = 0; i < attempts; i++) {
    const cost = costAt(alpha);
    const accepted = cost <= start + 1e-4 * alpha * slope;
    trials.push({ alpha, cost, accepted });
    if (accepted) return { alpha, trials };
    const minimizer = (-slope * alpha * alpha) / (2 * (cost - start - slope * alpha));
    alpha = Math.min(Math.max(minimizer, 0.1 * alpha), 0.6 * alpha);
  }
  return { alpha: 0, trials };
}

const TOLERANCE = 1e-5; // size of the gradient at which a run counts as settled

/**
 * Repeats `next(model)` from `start`. The outcome is 'settled', 'left' (a joint went past
 * `limit`, half a turn) or 'unsettled' (still moving after `maxSteps`). `path` holds every point.
 */
function iterate({ residuals = armResiduals, maxSteps, limit = Math.PI }, start, next) {
  const path = [start];
  let q = start;
  for (;;) {
    const model = linearize(residuals(q));
    if (Math.hypot(...model.gradient) < TOLERANCE)
      return { outcome: 'settled', path, cost: model.cost };
    if (path.length > maxSteps) return { outcome: 'unsettled', path, cost: model.cost };
    const step = next(model);
    if (!step) return { outcome: 'left', path, cost: model.cost };
    q = [q[0] + step[0], q[1] + step[1]];
    path.push(q);
    if (Math.max(Math.abs(q[0]), Math.abs(q[1])) > limit) {
      return { outcome: 'left', path, cost: halfSquares(residuals(q).r) };
    }
  }
}

export function runGaussNewton(start, damping, options) {
  return iterate({ maxSteps: 60, ...options }, start, (model) => dampedStep(model, damping));
}

export function runGradientDescent(start, rate = 0.2, options) {
  return iterate({ maxSteps: 400, ...options }, start, ({ gradient }) =>
    gradient.map((g) => -rate * g),
  );
}

/** A run that settled with cost to spare is in the wrong valley: the right one reaches zero. */
export const isWrongValley = (run) => run.outcome === 'settled' && run.cost > 1e-3;

/**
 * Gradient descent on the bowl 0.5 (x^2 + stiffness y^2), until the cost is a ten-thousandth
 * of what it was, or `maxSteps`.
 */
export function descendBowl(start, stiffness, rate, maxSteps = 300) {
  const cost = ([x, y]) => 0.5 * (x * x + stiffness * y * y);
  const path = [start];
  const enough = cost(start) * 1e-4;
  while (path.length <= maxSteps && cost(path.at(-1)) > enough) {
    const [x, y] = path.at(-1);
    path.push([x - rate * x, y - rate * stiffness * y]);
    if (cost(path.at(-1)) > 1e4) break;
  }
  return { path, reached: cost(path.at(-1)) <= enough };
}

/** One joint that lifts a tip on a 1 m link to `height`: residual sin(angle) - height. */
export function liftStep(angle, height, damping) {
  const r = Math.sin(angle) - height;
  const slope = Math.cos(angle);
  const curvature = slope * slope;
  const step = curvature + damping > 1e-12 ? (-slope * r) / (curvature + damping) : 0;
  return { r, slope, step, cost: 0.5 * r * r };
}
