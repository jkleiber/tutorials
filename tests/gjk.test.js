import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SHAPES,
  closestPoints,
  isConvex,
  judgeRun,
  minkowskiDifference,
  originDistance,
  outlineDistance,
  place,
  reduceSimplex,
  runGjk,
  startGjk,
  stepGjk,
  supportChoices,
  supportIndex,
} from '../src/js/gjk-math.js';
import { createRandom } from '../src/js/lib/random.js';
import { add, cross, distance, dot, norm, scale, sub } from '../src/js/lib/vec.js';

const near = (actual, expected, tolerance, message) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message ?? ''} got ${actual}, expected ${expected}`,
  );

/** Random points on a circle, stretched: always convex and counterclockwise. */
function randomPolygon(random, spread) {
  const count = 3 + Math.floor(random() * 5);
  const angles = Array.from({ length: count }, (_, i) => ((i + 0.8 * random()) / count) * 6.283);
  const [width, height] = [1 + 4 * random(), 1 + 4 * random()];
  const center = [(random() - 0.5) * spread, (random() - 0.5) * spread];
  return angles.map((t) => add(center, [width * Math.cos(t), height * Math.sin(t)]));
}
const mean = (points) => scale(points.reduce(add), 1 / points.length);

/** Overlap by the separating axis test on the polygons themselves. */
function overlapDepth(a, b) {
  let widest = -Infinity;
  for (const polygon of [a, b]) {
    polygon.forEach((start, i) => {
      const edge = sub(polygon[(i + 1) % polygon.length], start);
      const axis = scale([edge[1], -edge[0]], 1 / norm(edge));
      const [low, high] = polygon === a ? [b, a] : [a, b];
      const gap =
        Math.min(...low.map((p) => dot(p, axis))) - Math.max(...high.map((p) => dot(p, axis)));
      widest = Math.max(widest, gap);
    });
  }
  return widest;
}

test('matches brute force on random polygons, apart and overlapping', () => {
  const random = createRandom(1);
  let overlaps = 0;
  for (let i = 0; i < 3000; i++) {
    const [a, b] = [randomPolygon(random, 12), randomPolygon(random, 12)];
    const result = runGjk(a, b, mean(a), mean(b));
    const sat = overlapDepth(a, b);
    const signed = originDistance(minkowskiDifference(a, b).map(({ point }) => point)).value;
    assert.notEqual(result.status, 'running');
    if (sat <= 0) {
      overlaps++;
      assert.equal(result.distance, 0, `pair ${i}`);
      near(signed, sat, 1e-9, `depth, pair ${i}`);
    } else {
      near(result.distance, outlineDistance(a, b), 1e-6, `pair ${i}`);
      near(signed, result.distance, 1e-6);
      const [onA, onB] = closestPoints(result);
      near(distance(onA, onB), result.distance, 1e-9);
      near(norm(sub(sub(onA, onB), result.closest)), 0, 1e-9);
    }
  }
  assert.ok(overlaps > 500 && overlaps < 2500, `${overlaps} overlaps`);
});

test('touching shapes', () => {
  const at = (x, y) => runGjk(place(SHAPES.box, [x, y]), SHAPES.box, [x, y], [0, 0]).distance;
  near(at(12, 1), 0, 1e-6, 'sides');
  near(at(12, 8), 0, 1e-6, 'corners');
  near(at(12.001, 1), 0.001, 1e-9, 'just apart');
  assert.equal(at(11.999, 1), 0);
});

test('every step gets closer, whichever tied vertex is chosen', () => {
  const random = createRandom(2);
  const names = Object.keys(SHAPES);
  for (let i = 0; i < 1500; i++) {
    const pick = () => SHAPES[names[Math.floor(random() * names.length)]];
    // Whole numbers make plenty of exact ties.
    const [centerA, centerB] = [0, 0].map(() => [0, 0].map(() => Math.round(30 * random() - 15)));
    const [a, b] = [place(pick(), centerA), place(pick(), centerB)];
    const vertices = minkowskiDifference(a, b);
    let state = startGjk(centerA, centerB);
    while (state.status === 'running') {
      const before = norm(state.closest);
      const { tied, best, accepted } = supportChoices(vertices, state.closest);
      assert.ok(tied.includes(best) && tied.every((k) => accepted.includes(k)));
      state = stepGjk(state, vertices[tied[Math.floor(random() * tied.length)]]);
      if (state.status === 'running') assert.ok(norm(state.closest) < before);
      assert.ok(state.steps < 12);
    }
    const expected = overlapDepth(a, b) <= 0 ? 0 : outlineDistance(a, b);
    near(state.status === 'overlap' ? 0 : norm(state.closest), expected, 1e-6, `pair ${i}`);
  }
});

test('the final question on a flat side is an exact tie, and both answers count', () => {
  const [centerA, centerB] = [
    [16, 1],
    [0, 0],
  ];
  const vertices = minkowskiDifference(place(SHAPES.box, centerA), SHAPES.box);
  const { tied, accepted } = supportChoices(vertices, [4, 0]);
  assert.equal(tied.length, 2);
  assert.deepEqual(tied, accepted);
  for (const choice of tied) {
    const state = stepGjk({ ...startGjk(centerA, centerB), closest: [4, 0] }, vertices[choice]);
    assert.equal(state.status, 'apart');
  }
});

test('Minkowski difference holds every difference of points, and nothing further out', () => {
  const random = createRandom(3);
  for (let i = 0; i < 200; i++) {
    const [a, b] = [randomPolygon(random, 8), randomPolygon(random, 8)];
    const hull = minkowskiDifference(a, b).map(({ point }) => point);
    assert.ok(isConvex(hull));
    for (const p of a) {
      for (const q of b) {
        hull.forEach((start, k) => {
          const edge = sub(hull[(k + 1) % hull.length], start);
          assert.ok(cross(edge, sub(sub(p, q), start)) > -1e-7);
        });
      }
    }
    // Its support point is the difference of the shapes' support points.
    const direction = [Math.cos(i), Math.sin(i)];
    const separate = sub(a[supportIndex(a, direction)], b[supportIndex(b, scale(direction, -1))]);
    near(dot(hull[supportIndex(hull, direction)], direction), dot(separate, direction), 1e-9);
  }
});

test('reduceSimplex matches a dense search of the triangle', () => {
  const random = createRandom(4);
  for (let i = 0; i < 100; i++) {
    const points = [0, 0, 0].map(() => [10 * random() - 4, 10 * random() - 4]);
    const { point, kept, weights } = reduceSimplex(points);
    let best = Infinity;
    for (let u = 0; u <= 100; u++) {
      for (let v = 0; u + v <= 100; v++) {
        const mix = [u, v, 100 - u - v].map((w, k) => scale(points[k], w / 100));
        best = Math.min(best, norm(mix.reduce(add)));
      }
    }
    assert.ok(norm(point) <= best + 1e-9 && norm(point) >= best - 0.2);
    near(
      weights.reduce((x, y) => x + y),
      1,
      1e-9,
    );
    assert.equal(kept.length === 3, norm(point) < 1e-9);
  }
});

test('convexity', () => {
  for (const shape of Object.values(SHAPES)) assert.ok(isConvex(shape));
  assert.equal(
    isConvex([
      [0, 0],
      [4, 0],
      [1, 1],
      [0, 4],
    ]),
    false,
  );
});

test('the design goal needs a full run with every step right', () => {
  assert.equal(judgeRun('running', []).reached, false);
  assert.equal(judgeRun('running', [true, true, true]).reached, false);
  assert.equal(judgeRun('apart', [true, true]).reached, false);
  assert.equal(judgeRun('apart', [true, null, true]).reached, false);
  assert.equal(judgeRun('apart', [true, false, true]).reached, false);
  assert.equal(judgeRun('apart', [true, true, true]).reached, true);
  assert.equal(judgeRun('overlap', [true, true, true]).reached, true);
});
