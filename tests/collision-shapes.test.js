import assert from 'node:assert/strict';
import test from 'node:test';
import {
  area,
  candidateAxes,
  circleDistance,
  corners,
  judgePush,
  outline,
  pointDistance,
  separation,
  shapeDistance,
} from '../src/js/collision-shapes-math.js';
import { createRandom } from '../src/js/lib/random.js';
import { add, closestOnSegment, distance, norm, scale, sub } from '../src/js/lib/vec.js';

const near = (actual, expected, tolerance, message) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message ?? ''} got ${actual}, expected ${expected}`,
  );
const box = (center, angle = 0, half = [2, 1], radius = 0) => ({ center, angle, half, radius });

function randomShape(random, spread = 6) {
  const kind = Math.floor(random() * 4); // circle, capsule, box, rounded box
  return {
    center: [(random() - 0.5) * spread, (random() - 0.5) * spread],
    angle: random() * 2 * Math.PI,
    half: [kind > 0 ? 0.3 + 2 * random() : 0, kind > 1 ? 0.3 + 1.5 * random() : 0],
    radius: kind === 2 ? 0 : 0.2 + random(),
  };
}

// Brute force: the signed distance is the largest gap between shadows over every direction.
// Dense angles, then golden-section refinement around the best one.
function bruteForce(a, b) {
  const at = (angle) => separation(a, b, [Math.cos(angle), Math.sin(angle)]);
  const count = 720;
  let best = 0;
  for (let i = 0; i < count; i++) {
    if (at((i * Math.PI) / count) > at((best * Math.PI) / count)) best = i;
  }
  let [low, high] = [((best - 1) * Math.PI) / count, ((best + 1) * Math.PI) / count];
  for (let i = 0; i < 80; i++) {
    const [p, q] = [low + (high - low) * 0.382, low + (high - low) * 0.618];
    if (at(p) < at(q)) low = p;
    else high = q;
  }
  return at((low + high) / 2);
}

test('known distances', () => {
  assert.equal(circleDistance([0, 0], 1, [3, 4], 2), 2);
  assert.equal(circleDistance([0, 0], 3, [3, 4], 4), -2);
  // Facing sides, a corner to a corner, and an overlap.
  near(shapeDistance(box([6, 0]), box([0, 0])).value, 2, 1e-12);
  near(shapeDistance(box([7, 6]), box([0, 0])).value, 5, 1e-12);
  near(shapeDistance(box([3, 0.5]), box([0, 0])).value, -1, 1e-12);
  // Capsules that cross at right angles: the push is the two radii plus half the short one.
  const capsules = [box([0, 0], 0, [3, 0], 0.5), box([0, 0], Math.PI / 2, [1, 0], 0.5)];
  near(shapeDistance(...capsules).value, -2, 1e-12);
});

test('touching shapes are at zero', () => {
  near(shapeDistance(box([4, 0.3]), box([0, 0])).value, 0, 1e-12, 'sides');
  near(shapeDistance(box([4, 2]), box([0, 0])).value, 0, 1e-12, 'corners');
  near(shapeDistance(box([3, 0], 0, [0, 0], 1), box([0, 0])).value, 0, 1e-12, 'circle');
  const diamond = box([2 + Math.SQRT2, 0], Math.PI / 4, [1, 1]);
  near(shapeDistance(diamond, box([0, 0])).value, 0, 1e-12, 'corner on a side');
});

test('matches brute force on random shapes', () => {
  const random = createRandom(1);
  let overlaps = 0;
  for (let i = 0; i < 1500; i++) {
    const [a, b] = [randomShape(random), randomShape(random)];
    const { value } = shapeDistance(a, b);
    if (value < 0) overlaps++;
    near(value, bruteForce(a, b), 1e-6, `pair ${i}`);
  }
  assert.ok(overlaps > 300 && overlaps < 1200, `${overlaps} overlaps`);
});

test('closest points are on both surfaces, along the normal, the distance apart', () => {
  const random = createRandom(2);
  for (let i = 0; i < 1500; i++) {
    const [a, b] = [randomShape(random), randomShape(random)];
    const { value, normal, pointA, pointB } = shapeDistance(a, b);
    near(norm(normal), 1, 1e-9);
    near(distance(pointA, add(pointB, scale(normal, value))), 0, 1e-7, `pair ${i}`);
    near(pointDistance(pointA, a), 0, 1e-7, `on A, pair ${i}`);
    near(pointDistance(pointB, b), 0, 1e-7, `on B, pair ${i}`);
  }
});

test('agrees with sampled outlines when apart', () => {
  const random = createRandom(3);
  for (let i = 0; i < 150; i++) {
    const [a, b] = [randomShape(random, 12), randomShape(random, 12)];
    const { value } = shapeDistance(a, b);
    if (value <= 0) continue;
    const [edgeA, edgeB] = [outline(a), outline(b)];
    let sampled = Infinity;
    const compare = (points, edge) => {
      for (const p of points) {
        edge.forEach((start, k) => {
          const q = closestOnSegment(p, start, edge[(k + 1) % edge.length]);
          sampled = Math.min(sampled, distance(p, q));
        });
      }
    };
    compare(edgeA, edgeB);
    compare(edgeB, edgeA);
    near(value, sampled, 0.012, `pair ${i}`); // the drawn arcs are cut slightly short
  }
});

test('the push out is enough, and no shorter push in any direction is', () => {
  const random = createRandom(4);
  for (let i = 0; i < 400; i++) {
    const [a, b] = [randomShape(random, 3), randomShape(random, 3)];
    const { value, normal } = shapeDistance(a, b);
    if (value > -0.01) continue;
    const push = (offset) => shapeDistance({ ...a, center: add(a.center, offset) }, b).value;
    near(push(scale(normal, -value)), 0, 1e-7, `pair ${i}`);
    for (let k = 0; k < 24; k++) {
      const heading = (k * Math.PI) / 12;
      const shorter = scale([Math.cos(heading), Math.sin(heading)], -value * 0.99);
      assert.ok(push(shorter) < 0);
    }
  }
});

test('swapping the shapes flips the normal', () => {
  const [a, b] = [box([3.1, 0.4], 0.3), box([0, 0], 1.1)];
  const [one, two] = [shapeDistance(a, b), shapeDistance(b, a)];
  near(one.value, two.value, 1e-12);
  near(norm(add(one.normal, two.normal)), 0, 1e-9);
});

test('for boxes, four axes settle overlap but only bound the gap', () => {
  const random = createRandom(5);
  let short = 0;
  for (let i = 0; i < 500; i++) {
    const make = () => ({ ...randomShape(random), half: [1.5, 0.8], radius: 0 });
    const [a, b] = [make(), make()];
    const widest = Math.max(...candidateAxes(a, b).map((axis) => axis.separation));
    const { value } = shapeDistance(a, b);
    assert.equal(widest > 1e-9, value > 1e-9);
    assert.ok(widest <= value + 1e-9);
    if (value < 0) near(widest, value, 1e-9);
    if (widest < value - 0.01) short++;
  }
  assert.ok(short > 10); // corner to corner
});

test('area and outline agree', () => {
  const shape = box([1, 2], 0.4, [2, 1], 0.7);
  const edge = outline(shape);
  const shoelace =
    edge.reduce((sum, [x, y], i) => {
      const [nextX, nextY] = edge[(i + 1) % edge.length];
      return sum + x * nextY - nextX * y;
    }, 0) / 2;
  near(shoelace, area(shape), 0.02);
  assert.equal(corners(shape).length, 4);
});

test('judges a push', () => {
  assert.deepEqual(judgePush({ depth: 5, moved: 5.5, value: 0.2 }), {
    separated: true,
    reached: true,
  });
  assert.equal(judgePush({ depth: 5, moved: 4.9, value: -0.1 }).reached, false);
  assert.equal(judgePush({ depth: 5, moved: 9, value: 1 }).reached, false);
  assert.ok(sub([1, 1], [1, 1]).every((x) => x === 0));
});
