// Trajectory optimization for a two-joint planar arm, without any DOM code.
//
// The unknowns are the free control points of a uniform cubic B-spline (b-splines-math.js)
// and its duration. Both ends are at rest. The method follows swoop's optimizer.cpp:
// Gauss-Newton steps on an augmented Lagrangian, on a banded system with one border row.
//
// A pose is [shoulder, elbow] in radians, the elbow relative to the first link. A problem is:
//
//   start, goal   poses
//   arm           { lengths, radius (half a link's width), links: [{ length, mass, com, inertia }] }
//   obstacles     [{ center: [x, y], radius }]
//   limits        { position: [[low, high], ...], velocity: [...], torque: [...] }, one per joint
//   use           { velocity, torque, clearance }: false switches that limit off
//   acceleration  a typical acceleration for each joint: sets the scale of the jerk cost, and
//                 the duration of a first guess. It is not a limit.
//   margin        gap to keep from obstacles, in metres
//   segments      pieces in the spline
//   smoothness    weight of the jerk cost against the duration
//
// To optimize one iteration at a time:
//
//   const optimizer = createOptimizer(problem, lineGuess(problem));
//   while (optimizer.status === 'running') optimizer.step();
//   const result = finish(problem, optimizer);   // checked separately
import {
  applyBoundary,
  derivativePoints,
  DIFFERENCES,
  sample,
  segmentCount,
} from './b-splines-math.js';
import { ARM, LIMITS, clearance as armClearance, lineClear } from './configuration-space-math.js';
import { armPoints } from './lib/arm.js';
import { createRandom } from './lib/random.js';
import { clamp, closestOnSegment, cross, distance, normalize, perp, sub } from './lib/vec.js';
import { planPath, shortcut } from './rrt-connect-math.js';

const GRAVITY = 9.81;
const HEADROOM = 0.01; // plan to slightly less than each limit, as they are met to a tolerance
const TOLERANCE = 0.5 * HEADROOM;
const CLEARANCE_SCALE = 0.05; // metres of overlap that count as much as 100% over a limit
const rod = (length, mass) => ({
  length,
  mass,
  com: length / 2,
  inertia: (mass * length ** 2) / 12,
});

export const defaults = {
  arm: { ...ARM, links: [rod(1, 3), rod(0.8, 2)] },
  limits: {
    position: LIMITS,
    velocity: [2.5, 3.5],
    torque: [70, 20],
  },
  use: { velocity: true, torque: true, clearance: true },
  acceleration: [5, 10],
  margin: 0.02,
  segments: 32,
  smoothness: 1e-3,
  obstacles: [],
};

// The arm

/**
 * Joint torques for a motion, and with `derivatives` their slopes `byPosition`, `byVelocity`
 * and `byAcceleration`, each as [torque][joint].
 */
export function torques({ links }, [q1, q2], [v1, v2], [a1, a2], derivatives = false) {
  const [first, second] = links;
  const reach = second.mass * second.com;
  const h = reach * first.length;
  const b = second.inertia + reach * second.com;
  const a = first.inertia + first.mass * first.com ** 2 + second.mass * first.length ** 2 + b;
  const [sin, cos] = [Math.sin(q2), Math.cos(q2)];
  const shoulderWeight = GRAVITY * (first.mass * first.com + second.mass * first.length);
  const elbowWeight = GRAVITY * reach;
  const m11 = a + 2 * h * cos;
  const m12 = b + h * cos;
  const turning = 2 * v1 * v2 + v2 * v2;
  const elbowLoad = elbowWeight * Math.cos(q1 + q2);
  const torque = [
    m11 * a1 + m12 * a2 - h * sin * turning + shoulderWeight * Math.cos(q1) + elbowLoad,
    m12 * a1 + b * a2 + h * sin * v1 * v1 + elbowLoad,
  ];
  if (!derivatives) return { torque };
  const elbowSlope = -elbowWeight * Math.sin(q1 + q2);
  return {
    torque,
    byPosition: [
      [
        -shoulderWeight * Math.sin(q1) + elbowSlope,
        -h * sin * (2 * a1 + a2) - h * cos * turning + elbowSlope,
      ],
      [elbowSlope, -h * sin * a1 + h * cos * v1 * v1 + elbowSlope],
    ],
    byVelocity: [
      [-2 * h * sin * v2, -2 * h * sin * (v1 + v2)],
      [2 * h * sin * v1, 0],
    ],
    byAcceleration: [
      [m11, m12],
      [m12, b],
    ],
  };
}

/**
 * Gap between each link and each obstacle, negative when they overlap, as
 * [{ gap, slope }], where `slope` says how the gap changes with each joint.
 */
export function gaps({ arm, obstacles }, pose) {
  const joints = armPoints(pose, arm.lengths);
  return obstacles.flatMap(({ center, radius }) =>
    [0, 1].map((link) => {
      const [a, b] = [joints[link], joints[link + 1]];
      const point = closestOnSegment(center, a, b);
      const away = distance(point, center);
      // An obstacle centred on the link could go either way: pick one side.
      const out = away > 1e-9 ? normalize(sub(point, center)) : normalize(perp(sub(b, a)));
      const slope = [0, 1].map((joint) =>
        joint > link ? 0 : cross(sub(point, joints[joint]), out),
      );
      return { gap: away - radius - arm.radius, slope };
    }),
  );
}

/** Gap between the arm and the nearest obstacle. */
export const clearance = ({ arm, obstacles }, pose) => armClearance(pose, obstacles, arm);

// First guesses

/** Time to move between two poses at the typical accelerations, within the speed limits. */
function moveTime({ limits, acceleration }, from, to) {
  return Math.max(
    1e-3,
    ...from.map((angle, joint) => {
      const travel = Math.abs(to[joint] - angle);
      const [speed, push] = [limits.velocity[joint], acceleration[joint]];
      return travel > speed ** 2 / push
        ? travel / speed + speed / push
        : 2 * Math.sqrt(travel / push);
    }),
  );
}

/**
 * A guess that follows `path`, a list of poses from start to goal such as a path search
 * returns. Returns { points, duration }.
 */
export function pathGuess(problem, path) {
  const { segments, start, goal } = problem;
  const arrivals = [0];
  for (let i = 1; i < path.length; i++) {
    arrivals.push(arrivals[i - 1] + moveTime(problem, path[i - 1], path[i]));
  }
  let leg = 1;
  const points = Array.from({ length: segments + 3 }, (_, i) => {
    const time = clamp((i - 2) / (segments - 2), 0, 1) * arrivals.at(-1);
    while (leg + 1 < path.length && arrivals[leg] < time) leg++;
    const t = clamp((time - arrivals[leg - 1]) / (arrivals[leg] - arrivals[leg - 1]), 0, 1);
    return path[leg].map(
      (angle, joint) => path[leg - 1][joint] + t * (angle - path[leg - 1][joint]),
    );
  });
  return {
    points: applyBoundary(points, 1, { position: start }, { position: goal }),
    duration: arrivals.at(-1),
  };
}

/** A guess straight from start to goal, whatever is in the way, easing in and out. */
export function lineGuess(problem) {
  const { segments, start, goal } = problem;
  const points = Array.from({ length: segments + 3 }, (_, i) => {
    const t = clamp((i - 2) / (segments - 2), 0, 1);
    return start.map((angle, joint) => angle + t * t * (3 - 2 * t) * (goal[joint] - angle));
  });
  return { points, duration: moveTime(problem, start, goal) };
}

/**
 * A guess from RRT-Connect and random shortcuts, as { points, duration, path }, or null if the
 * search finds no path. It keeps `problem.margin` from obstacles where it can.
 */
export function searchGuess(problem, seed = 1) {
  const { start, goal, arm, limits, margin } = problem;
  const room = Math.min(clearance(problem, start), clearance(problem, goal));
  const extra = clamp(room / 2, 0, margin);
  const obstacles = problem.obstacles.map((o) => ({ ...o, radius: o.radius + extra }));
  const edgeFree = (a, b) => lineClear(a, b, obstacles, arm);
  const random = createRandom(seed);
  const path = planPath({
    start,
    goal,
    bounds: limits.position,
    isFree: (pose) => armClearance(pose, obstacles, arm) > 0,
    edgeFree,
    random,
    maxIterations: 1500,
  });
  if (!path) return null;
  const short = shortcut(path, { edgeFree, random, iterations: 60 });
  return { ...pathGuess(problem, short), path: short };
}

// The linear system

/**
 * Solves [band border; border' corner] [step; last] = [rhs; rhsCorner] for a symmetric matrix,
 * after adding `damping * (diagonal + floor)` to its diagonal. `band` holds the lower triangle
 * row by row, each row from `width` left of the diagonal up to it. Returns null if the matrix
 * is not positive definite.
 */
export function solveArrow({ band, border, rhs, corner, rhsCorner, width }, damping, floor) {
  const size = rhs.length;
  const row = width + 1;
  const factor = band.slice();
  const at = (i, j) => i * row + j - i + width;
  for (let i = 0; i < size; i++) {
    const first = Math.max(0, i - width);
    factor[at(i, i)] += damping * (factor[at(i, i)] + floor);
    for (let j = first; j <= i; j++) {
      let sum = factor[at(i, j)];
      for (let k = Math.max(first, j - width); k < j; k++)
        sum -= factor[at(i, k)] * factor[at(j, k)];
      if (j < i) factor[at(i, j)] = sum / factor[at(j, j)];
      else if (sum > 0) factor[at(i, i)] = Math.sqrt(sum);
      else return null;
    }
  }
  const substitute = (values) => {
    const x = values.slice();
    for (let i = 0; i < size; i++) {
      for (let k = Math.max(0, i - width); k < i; k++) x[i] -= factor[at(i, k)] * x[k];
      x[i] /= factor[at(i, i)];
    }
    for (let i = size - 1; i >= 0; i--) {
      x[i] /= factor[at(i, i)];
      for (let k = Math.max(0, i - width); k < i; k++) x[k] -= factor[at(i, k)] * x[i];
    }
    return x;
  };
  const byBorder = substitute(border);
  const byRhs = substitute(rhs);
  let pivot = corner + damping * (corner + 1);
  let rest = rhsCorner;
  for (let i = 0; i < size; i++) {
    pivot -= border[i] * byBorder[i];
    rest -= border[i] * byRhs[i];
  }
  if (!(pivot > 0)) return null;
  const last = rest / pivot;
  return { step: byRhs.map((x, i) => x - last * byBorder[i]), last };
}

// The optimizer

const JOINTS = 2;
const WIDTH = 4 * JOINTS - 1; // a cost involves at most four neighbouring control points
const KINDS = ['position', 'velocity', 'torque', 'clearance'];

/**
 * The cost of a motion and its constraints, as `terms`: each is one number (`value`) and how
 * it changes with the control points and with the logarithm of the segment time.
 * Calls `visit(kind, index, value, gradient)`; `kind` is 'jerk' for costs, or one of KINDS for
 * constraints, which hold when `value <= 0`. `gradient()` returns
 * { point, weights, byLogTime }: `weights[i][joint]` belongs to control point `point + i`.
 */
export function visitTerms(problem, points, segmentTime, margins, visit) {
  const { limits, use, acceleration } = problem;
  const segments = segmentCount(points);
  const only = (joint, value) => (joint === 0 ? [value, 0] : [0, value]);
  let index = 0;

  for (let joint = 0; joint < JOINTS; joint++) {
    const [low, high] = limits.position[joint];
    for (let point = 3; point < segments; point++) {
      for (const sign of [1, -1]) {
        const past = sign > 0 ? points[point][joint] - high : low - points[point][joint];
        visit('position', index++, past / (high - low), () => ({
          point,
          weights: [only(joint, sign / (high - low))],
          byLogTime: 0,
        }));
      }
    }

    // Differences of neighbours, relative to the speed limit and to the typical acceleration.
    const difference = (point, order, scale) => {
      let sum = 0;
      for (let i = 0; i <= order; i++) sum += DIFFERENCES[order][i] * points[point + i][joint];
      return sum * scale;
    };
    if (use.velocity) {
      const scale = 1 / ((1 - HEADROOM) * limits.velocity[joint] * segmentTime);
      for (let point = 2; point < segments; point++) {
        const ratio = difference(point, 1, scale);
        for (const sign of [1, -1]) {
          visit('velocity', index++, sign * ratio - 1, () => ({
            point,
            weights: DIFFERENCES[1].map((w) => only(joint, sign * w * scale)),
            byLogTime: -sign * ratio,
          }));
        }
      }
    }
    const scale = 1 / (acceleration[joint] * segmentTime ** 2);
    for (let point = 0; point < segments; point++) {
      const ratio = difference(point, 3, scale);
      visit('jerk', -1, ratio, () => ({
        point,
        weights: DIFFERENCES[3].map((w) => only(joint, w * scale)),
        byLogTime: -2 * ratio,
      }));
    }
  }

  // Clearance and torque are looked at where two pieces meet, which involves three points.
  for (let point = 1; point < segments; point++) {
    const [a, b, c] = [points[point], points[point + 1], points[point + 2]];
    const pose = [(a[0] + 4 * b[0] + c[0]) / 6, (a[1] + 4 * b[1] + c[1]) / 6];
    if (use.clearance) {
      gaps(problem, pose).forEach(({ gap, slope }, pair) => {
        visit('clearance', index++, (margins[pair] - gap) / CLEARANCE_SCALE, () => ({
          point,
          weights: [1, 4, 1].map((w) => slope.map((s) => (-s * w) / (6 * CLEARANCE_SCALE))),
          byLogTime: 0,
        }));
      });
    }
    if (use.torque) {
      const span = 2 * segmentTime;
      const square = segmentTime ** 2;
      const speed = [(c[0] - a[0]) / span, (c[1] - a[1]) / span];
      const push = [(a[0] - 2 * b[0] + c[0]) / square, (a[1] - 2 * b[1] + c[1]) / square];
      const { torque } = torques(problem.arm, pose, speed, push);
      for (let joint = 0; joint < JOINTS; joint++) {
        for (const sign of [1, -1]) {
          const scale = sign / ((1 - HEADROOM) * limits.torque[joint]);
          visit('torque', index++, scale * torque[joint] - 1, () => {
            const slopes = torques(problem.arm, pose, speed, push, true);
            const by = [slopes.byPosition, slopes.byVelocity, slopes.byAcceleration].map((m) =>
              m[joint].map((s) => s * scale),
            );
            const [p, v, q] = by;
            return {
              point,
              weights: [
                [0, 1].map((j) => p[j] / 6 - v[j] / span + q[j] / square),
                [0, 1].map((j) => (4 * p[j]) / 6 - (2 * q[j]) / square),
                [0, 1].map((j) => p[j] / 6 + v[j] / span + q[j] / square),
              ],
              byLogTime:
                -(v[0] * speed[0] + v[1] * speed[1]) - 2 * (q[0] * push[0] + q[1] * push[1]),
            };
          });
        }
      }
    }
  }
}

/**
 * Starts from a guess { points, duration }. The result has
 *
 *   step()       runs one iteration: a Gauss-Newton step, and when the motion has settled for the
 *                present penalties, an update of the penalties
 *   status       'running', 'converged', 'stuck' (the limits can't all be met from here) or
 *                'stopped' (out of iterations)
 *   points, duration, iterations
 *   violation    largest violation of each kind: a fraction of the limit, and metres for
 *                clearance. Zero when kept. It includes the headroom, so 0.01 is on the limit.
 *   updated      whether the last step updated the penalties
 */
export function createOptimizer(problem, guess, { maxIterations = 200 } = {}) {
  const segments = segmentCount(guess.points);
  const size = JOINTS * (segments - 3);
  const range = problem.limits.position[0][1] - problem.limits.position[0][0];
  const floor = 1e-2 / range ** 2;
  const firstLogTime = Math.log(guess.duration / segments);
  const margins = Array(problem.obstacles.length * 2).fill(problem.margin);
  const multipliers = [];
  let logTime = firstLogTime;
  let penalty = 10;
  let damping = 1e-4;
  let inner = 0;
  let stalled = 0;
  let best = Infinity;
  let previousLogTime = logTime;

  const visit = (points, log, each) => visitTerms(problem, points, Math.exp(log), margins, each);

  function costOf(points, log) {
    let cost = Math.exp(log - firstLogTime);
    visit(points, log, (kind, index, value) => {
      if (kind === 'jerk') cost += 0.5 * problem.smoothness * value ** 2;
      else cost += 0.5 * penalty * Math.max(0, value + (multipliers[index] ?? 0) / penalty) ** 2;
    });
    return cost;
  }

  function assemble(points, log) {
    const time = Math.exp(log - firstLogTime);
    const system = {
      band: new Float64Array(size * (WIDTH + 1)),
      border: new Float64Array(size),
      rhs: new Float64Array(size),
      corner: time,
      rhsCorner: -time,
      width: WIDTH,
    };
    const variables = new Int32Array(8);
    const slopes = new Float64Array(8);
    visit(points, log, (kind, index, value, gradient) => {
      const curvature = kind === 'jerk' ? problem.smoothness : penalty;
      const residual = kind === 'jerk' ? value : value + (multipliers[index] ?? 0) / penalty;
      if (kind !== 'jerk' && residual <= 0) return;
      const { point, weights, byLogTime } = gradient();
      let count = 0;
      for (let i = 0; i < weights.length; i++) {
        if (point + i < 3 || point + i >= segments) continue; // fixed by the ends
        for (let joint = 0; joint < JOINTS; joint++) {
          if (weights[i][joint] === 0) continue;
          variables[count] = (point + i - 3) * JOINTS + joint;
          slopes[count++] = weights[i][joint];
        }
      }
      for (let i = 0; i < count; i++) {
        const row = variables[i];
        const weighted = curvature * slopes[i];
        for (let j = 0; j <= i; j++) {
          system.band[row * (WIDTH + 1) + variables[j] - row + WIDTH] += weighted * slopes[j];
        }
        system.border[row] += weighted * byLogTime;
        system.rhs[row] -= weighted * residual;
      }
      system.corner += curvature * byLogTime ** 2;
      system.rhsCorner -= curvature * residual * byLogTime;
    });
    return system;
  }

  function measure() {
    const violation = Object.fromEntries(KINDS.map((kind) => [kind, 0]));
    visit(self.points, logTime, (kind, _, value) => {
      if (kind !== 'jerk') violation[kind] = Math.max(violation[kind], value);
    });
    const worst = Math.max(...Object.values(violation));
    violation.clearance *= CLEARANCE_SCALE;
    self.violation = violation;
    self.duration = Math.exp(logTime) * segments;
    return worst;
  }

  /** One Gauss-Newton step with a line search. Returns whether the motion has settled. */
  function descend() {
    const cost = costOf(self.points, logTime);
    const system = assemble(self.points, logTime);
    let solution = solveArrow(system, damping, floor);
    while (!solution && damping < 1e8) {
      damping = Math.max(damping * 10, 1e-8);
      solution = solveArrow(system, damping, floor);
    }
    if (!solution) return true;
    const { step, last } = solution;

    let alpha = Math.min(1, 0.7 / Math.max(Math.abs(last), 1e-12));
    let slope = -system.rhsCorner * last;
    for (let i = 0; i < size; i++) slope -= system.rhs[i] * step[i];
    for (let attempt = 0; attempt < 5; attempt++) {
      const trial = self.points.map((point, i) =>
        i < 3 || i >= segments
          ? point
          : point.map((angle, joint) => angle + alpha * step[(i - 3) * JOINTS + joint]),
      );
      const trialCost = costOf(trial, logTime + alpha * last);
      if (trialCost <= cost + 1e-4 * alpha * slope) {
        self.points = trial;
        logTime += alpha * last;
        damping = alpha > 0.5 ? Math.max(damping * 0.2, 1e-7) : damping * 2;
        return cost - trialCost < 3e-4 * (1 + cost);
      }
      const lowest = (-slope * alpha ** 2) / (2 * (trialCost - cost - slope * alpha));
      alpha = clamp(lowest, 0.1 * alpha, 0.6 * alpha);
    }
    if (damping > 1e3) return true;
    damping = Math.max(damping * 30, 1e-4);
    return false;
  }

  /** Where the curve cuts a corner between two knots, asks for more room at the knots. */
  function widen() {
    const closest = margins.map(() => Infinity);
    for (let i = 0; i <= segments * 8; i++) {
      const pose = sample(self.points, 1, i / 8).position;
      gaps(problem, pose).forEach(
        ({ gap }, pair) => (closest[pair] = Math.min(closest[pair], gap)),
      );
    }
    let widened = false;
    closest.forEach((gap, pair) => {
      const missing = problem.margin - gap - 1e-3;
      if (missing <= 0 || margins[pair] > problem.margin + 0.1) return;
      margins[pair] += 1.2 * missing + 5e-4;
      widened = true;
    });
    return widened;
  }

  function updatePenalties() {
    const worst = measure();
    visit(self.points, logTime, (kind, index, value) => {
      if (kind !== 'jerk')
        multipliers[index] = Math.max(0, (multipliers[index] ?? 0) + penalty * value);
    });
    const widened = worst < 0.1 && problem.use.clearance && widen();
    if (!widened && worst < TOLERANCE && Math.abs(logTime - previousLogTime) < 3e-3) {
      self.status = 'converged';
      return;
    }
    if (worst > 0.4 * best) penalty = Math.min(penalty * 4, 1e4);
    stalled = worst < TOLERANCE || worst < 0.8 * best ? 0 : stalled + 1;
    if (stalled >= 4 && !widened) self.status = 'stuck';
    best = Math.min(best, worst);
    previousLogTime = logTime;
  }

  const self = {
    points: guess.points,
    duration: guess.duration,
    status: 'running',
    iterations: 0,
    violation: null,
    updated: false,
    step() {
      if (self.status !== 'running') return;
      self.iterations++;
      inner++;
      self.updated = descend() || inner === 12;
      if (self.updated) {
        inner = 0;
        updatePenalties();
      } else measure();
      if (self.status === 'running' && self.iterations >= maxIterations) self.status = 'stopped';
      if (self.status !== 'running') {
        // Limits are met to a tolerance, but a joint can't pass the end of its range at all.
        // If every control point is inside, so is the curve.
        self.points = self.points.map((point) =>
          point.map((angle, joint) => clamp(angle, ...problem.limits.position[joint])),
        );
        measure();
      }
    },
  };
  measure();
  return self;
}

// Checking a result, without relying on the optimizer

/**
 * Whether the arm stays clear during the whole motion. The velocity control values bound how
 * fast each joint moves within a piece, so a wide gap in the middle of a stretch proves that all
 * of it is clear. Otherwise both halves are looked at. Nothing can slip between samples.
 */
export function staysClear(problem, points) {
  const [first, second] = problem.arm.lengths;
  const speeds = derivativePoints(points, 1).map(
    ([a, b]) => Math.abs(a) * (first + second) + Math.abs(b) * second,
  );
  const clear = (from, to, speed) => {
    const middle = (from + to) / 2;
    const gap = clearance(problem, sample(points, 1, middle).position);
    if (gap <= 0) return false;
    const travel = (speed * (to - from)) / 2;
    if (gap > travel) return true;
    if (travel < 1e-4) return false;
    return clear(from, middle, speed) && clear(middle, to, speed);
  };
  return Array.from({ length: segmentCount(points) }, (_, i) =>
    clear(i, i + 1, Math.max(...speeds.slice(i, i + 3))),
  ).every(Boolean);
}

/** The moment when the arm is closest to an obstacle: { progress: 0 to 1, pose, gap }. */
export function closestMoment(problem, points, perSegment = 16) {
  const count = segmentCount(points) * perSegment;
  let closest = { gap: Infinity };
  for (let i = 0; i <= count; i++) {
    const pose = sample(points, 1, i / perSegment).position;
    const gap = clearance(problem, pose);
    if (gap < closest.gap) closest = { progress: i / count, pose, gap };
  }
  return closest;
}

/**
 * Speed and torque of each joint over a motion, as fractions of their limits:
 * [{ time, position, velocity: [...], torque: [...] }].
 */
export function limitUse({ arm, limits }, { points, duration }, perSegment = 8) {
  const segments = segmentCount(points);
  return Array.from({ length: segments * perSegment + 1 }, (_, i) => {
    const time = ((i / perSegment) * duration) / segments;
    const { position, velocity, acceleration } = sample(points, duration / segments, time);
    const { torque } = torques(arm, position, velocity, acceleration);
    return {
      time,
      position,
      velocity: velocity.map((v, joint) => v / limits.velocity[joint]),
      torque: torque.map((t, joint) => t / limits.torque[joint]),
    };
  });
}

/** Largest speed and torque, as a fraction of each limit, and whether positions stay in range. */
export function measureLimits(problem, motion) {
  const samples = limitUse(problem, motion);
  const peak = (name) => Math.max(...samples.flatMap((s) => s[name].map(Math.abs)));
  const inRange = samples.every(({ position }) =>
    position.every((angle, joint) => {
      const [low, high] = problem.limits.position[joint];
      return angle >= low - 1e-6 && angle <= high + 1e-6;
    }),
  );
  return { velocity: peak('velocity'), torque: peak('torque'), inRange };
}

/**
 * Checks a motion { points, duration } against every limit in use. If it is only slightly too
 * fast, slows it down by up to 10%. Returns { ok, problems, points, duration }, where
 * `problems` lists what is still wrong: 'position', 'velocity', 'torque' or 'clearance'.
 */
export function finish(problem, { points, duration }) {
  const { use } = problem;
  const inspect = (time) => {
    const peaks = measureLimits(problem, { points, duration: time });
    return [
      !peaks.inRange && 'position',
      use.velocity && peaks.velocity > 1.001 && 'velocity',
      use.torque && peaks.torque > 1.001 && 'torque',
    ].filter(Boolean);
  };
  let time = duration;
  let problems = inspect(time);
  for (let i = 1; i <= 10 && problems.length > 0; i++) {
    const slower = inspect(duration * (1 + i / 100));
    if (slower.length === 0) time = duration * (1 + i / 100);
    if (slower.length === 0 || i === 10) problems = slower;
  }
  if (use.clearance && !staysClear(problem, points)) problems.push('clearance');
  return { ok: problems.length === 0, problems, points, duration: time };
}

/** Optimizes a guess to the end. Returns the checked motion, with `status` and `iterations`. */
export function optimize(problem, guess, options) {
  const optimizer = createOptimizer(problem, guess, options);
  while (optimizer.status === 'running') optimizer.step();
  const { status, iterations } = optimizer;
  return { ...finish(problem, optimizer), status, iterations };
}

// For the demos

/** The main demo's scene when the page opens. The obstacle is in the way of the straight line. */
export const mainScene = { start: [0.2, 0.6], goal: [2.2, 0.4], center: [0.4, 1.75], radius: 0.2 };

/** A problem with one disc. `use` switches limits, all on by default. */
export const createProblem = ({ start, goal, center, radius }, use = defaults.use) => ({
  ...defaults,
  start,
  goal,
  obstacles: [{ center, radius }],
  use,
});

/** Which end of the motion touches an obstacle: 'start', 'goal' or null. */
export const blockedEnd = (problem) =>
  ['start', 'goal'].find((end) => clearance(problem, problem[end]) <= 0) ?? null;

/**
 * Which unknowns each cost and constraint of a motion depends on:
 * [{ kind, point, unknowns: [...], duration: whether it depends on the duration }].
 * Unknown `2 * i + joint` belongs to the i-th free control point.
 */
export function dependencies(problem, points) {
  const segments = segmentCount(points);
  const margins = Array(problem.obstacles.length * 2).fill(problem.margin);
  const terms = [];
  visitTerms(problem, points, 0.1, margins, (kind, _, value, gradient) => {
    const { point, weights } = gradient();
    const unknowns = weights.flatMap((byJoint, i) =>
      byJoint.flatMap((weight, joint) =>
        weight !== 0 && point + i >= 3 && point + i < segments
          ? [(point + i - 3) * JOINTS + joint]
          : [],
      ),
    );
    const duration = kind !== 'position' && kind !== 'clearance';
    terms.push({ kind, point, unknowns, duration });
  });
  return terms;
}
