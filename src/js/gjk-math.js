// The GJK distance algorithm for convex polygons in 2D, one step at a time.
import { add, closestOnSegment, cross, distance, dot, norm, scale, sub } from './lib/vec.js';

const EPS = 1e-9;

/** Corner outlines around [0, 0], counterclockwise, in centimeters. */
export const SHAPES = {
  triangle: [
    [-5, -5],
    [7, -3],
    [-2, 7],
  ],
  box: [
    [-6, -4],
    [6, -4],
    [6, 4],
    [-6, 4],
  ],
  kite: [
    [-7, 0],
    [0, -4],
    [5, 0],
    [0, 4],
  ],
  pentagon: [0, 1, 2, 3, 4].map((i) => {
    const angle = 0.25 + (i * 2 * Math.PI) / 5;
    return [6 * Math.cos(angle), 6 * Math.sin(angle)];
  }),
};

export const place = (points, center) => points.map((point) => add(point, center));

/** The corner furthest along `direction`. */
export const supportIndex = (points, direction) =>
  points.reduce(
    (best, point, i) => (dot(point, direction) > dot(points[best], direction) ? i : best),
    0,
  );

/** True if every corner turns the same way. Needs at least three corners. */
export function isConvex(points) {
  const turns = points.map((point, i) => {
    const next = points[(i + 1) % points.length];
    return cross(sub(next, point), sub(points[(i + 2) % points.length], next));
  });
  return turns.every((turn) => turn >= -EPS) || turns.every((turn) => turn <= EPS);
}

/**
 * The Minkowski difference of two convex polygons: the hull of every corner of A minus
 * every corner of B. Each vertex is { point, a, b } with point = a - b.
 */
export function minkowskiDifference(cornersA, cornersB) {
  const all = cornersA
    .flatMap((a) => cornersB.map((b) => ({ point: sub(a, b), a, b })))
    .sort((p, q) => p.point[0] - q.point[0] || p.point[1] - q.point[1]);
  const chain = (vertices) => {
    const hull = [];
    for (const vertex of vertices) {
      while (
        hull.length > 1 &&
        cross(sub(hull.at(-1).point, hull.at(-2).point), sub(vertex.point, hull.at(-1).point)) <=
          EPS
      ) {
        hull.pop();
      }
      hull.push(vertex);
    }
    return hull.slice(0, -1);
  };
  return [...chain(all), ...chain([...all].reverse())];
}

/**
 * Signed distance from the origin to a convex polygon given counterclockwise: negative
 * inside. This looks at every edge, which GJK avoids.
 */
export function originDistance(points) {
  let edgeDistance = Infinity;
  let inside = true;
  let nearest = points[0];
  points.forEach((start, i) => {
    const end = points[(i + 1) % points.length];
    if (cross(sub(end, start), scale(start, -1)) < 0) inside = false;
    const point = closestOnSegment([0, 0], start, end);
    if (norm(point) < edgeDistance) [edgeDistance, nearest] = [norm(point), point];
  });
  return { value: inside ? -edgeDistance : edgeDistance, nearest };
}

/** Weights that make the point closest to the origin, or null if that point is outside. */
function closestWeights(points) {
  const [p, q, r] = points;
  if (points.length === 1) return [1];
  let weights;
  if (points.length === 2) {
    const edge = sub(q, p);
    const lengthSquared = dot(edge, edge);
    if (lengthSquared < 1e-18) return null;
    const along = -dot(p, edge) / lengthSquared;
    weights = [1 - along, along];
  } else {
    // Only a triangle around the origin counts, and then the closest point is the origin.
    const area = cross(sub(q, p), sub(r, p));
    if (Math.abs(area) < 1e-12) return null;
    weights = [cross(q, r) / area, cross(r, p) / area, cross(p, q) / area];
  }
  return weights.every((weight) => weight >= 0) ? weights : null;
}

/**
 * Finds the point of a simplex (up to three points) closest to the origin, by trying every
 * corner, edge and the triangle. `kept` holds the indexes of the points that are needed.
 */
export function reduceSimplex(points) {
  let best = { distance: Infinity };
  for (let mask = 1; mask < 1 << points.length; mask++) {
    const kept = points.map((_, i) => i).filter((i) => (mask >> i) & 1);
    const weights = closestWeights(kept.map((i) => points[i]));
    if (!weights) continue;
    const point = kept.reduce((sum, i, k) => add(sum, scale(points[i], weights[k])), [0, 0]);
    if (norm(point) < best.distance) best = { point, weights, kept, distance: norm(point) };
  }
  return best;
}

/**
 * The state before the first step. `status` is 'running', 'apart' or 'overlap'.
 * `simplex` holds { point, a, b } and `closest` is its point closest to the origin.
 */
export function startGjk(centerA, centerB) {
  const point = sub(centerA, centerB);
  return {
    simplex: [{ point, a: centerA, b: centerB }],
    weights: [1],
    closest: point,
    steps: 0,
    status: norm(point) < EPS ? 'overlap' : 'running',
  };
}

/**
 * Finds the vertices furthest towards the origin from `closest`. `tied` lists the exact
 * ties, and `accepted` also has those too close to tell apart by eye, within 1% of the width.
 */
export function supportChoices(vertices, closest) {
  const reach = vertices.map(({ point }) => -dot(point, closest) / norm(closest));
  const most = Math.max(...reach);
  const width = most - Math.min(...reach);
  const within = (slack) => reach.flatMap((value, i) => (value >= most - slack ? [i] : []));
  return { best: reach.indexOf(most), tied: within(EPS * width), accepted: within(0.01 * width) };
}

/** One step: adds a support vertex, then keeps what is needed. Returns a new state. */
export function stepGjk(state, vertex) {
  const { simplex, closest, steps } = state;
  const squared = dot(closest, closest);
  // No vertex is closer to the origin along this direction, so `closest` is the answer.
  if (squared - dot(closest, vertex.point) <= EPS * squared) {
    return { ...state, steps: steps + 1, status: 'apart' };
  }
  const candidates = [...simplex, vertex];
  const next = reduceSimplex(candidates.map(({ point }) => point));
  return {
    simplex: next.kept.map((i) => candidates[i]),
    weights: next.weights,
    closest: next.point,
    steps: steps + 1,
    status: next.distance < EPS ? 'overlap' : 'running',
    candidates,
  };
}

/** The same weights that make `closest` also give the closest point on each shape. */
export function closestPoints({ simplex, weights }) {
  const mix = (side) =>
    simplex.reduce((sum, vertex, i) => add(sum, scale(vertex[side], weights[i])), [0, 0]);
  return [mix('a'), mix('b')];
}

/** Runs to the end. The distance is 0 for any overlap. */
export function runGjk(cornersA, cornersB, centerA, centerB) {
  const vertices = minkowskiDifference(cornersA, cornersB);
  let state = startGjk(centerA, centerB);
  while (state.status === 'running' && state.steps < 40) {
    state = stepGjk(state, vertices[supportChoices(vertices, state.closest).best]);
  }
  return { ...state, distance: state.status === 'overlap' ? 0 : norm(state.closest) };
}

export const MIN_STEPS = 3;
/** Whether a run counts for the design goal. `scores` has true, false or null for each step. */
export function judgeRun(status, scores) {
  const right = scores.filter((score) => score === true).length;
  const perfect = status !== 'running' && right === scores.length;
  return { right, perfect, reached: perfect && scores.length >= MIN_STEPS };
}

/** Brute-force distance between two polygon outlines that don't cross. */
export function outlineDistance(cornersA, cornersB) {
  let best = Infinity;
  const compare = (points, edge) =>
    points.forEach((p) =>
      edge.forEach((start, i) => {
        const q = closestOnSegment(p, start, edge[(i + 1) % edge.length]);
        best = Math.min(best, distance(p, q));
      }),
    );
  compare(cornersA, cornersB);
  compare(cornersB, cornersA);
  return best;
}
