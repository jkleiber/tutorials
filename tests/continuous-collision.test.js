import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ARM,
  MOTION,
  TOLERANCE,
  advance,
  ballChecks,
  compare,
  contactIntervals,
  evenSamples,
  fastestPoint,
  gapAt,
  linkGaps,
  pointVelocities,
  poseAt,
  ratesOf,
  reach,
  samplesToBeSure,
  speedBounds,
} from '../src/js/continuous-collision-math.js';
import { armPoints } from '../src/js/lib/arm.js';
import { createRandom } from '../src/js/lib/random.js';
import { distance, lerp, norm, scale, sub } from '../src/js/lib/vec.js';

const near = (actual, expected, tolerance, message) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message ?? ''} got ${actual}, expected ${expected}`,
  );
const span = (random, size) => (random() - 0.5) * 2 * size;
const randomMotion = (random) => ({
  start: [span(random, 3), span(random, 3)],
  end: [span(random, 3), span(random, 3)],
  duration: 0.2 + 2 * random(),
});
const randomPole = (random) => ({
  center: [span(random, 1.2), span(random, 1.2)],
  radius: 0.002 + 0.05 * random(),
});

test('gaps match points sampled along each link', () => {
  const random = createRandom(1);
  for (let i = 0; i < 300; i++) {
    const angles = [span(random, 3), span(random, 3)];
    const pole = randomPole(random);
    const points = armPoints(angles, ARM.lengths);
    linkGaps(angles, pole).forEach((gap, link) => {
      let best = Infinity;
      for (let k = 0; k <= 500; k++) {
        const p = lerp(points[link], points[link + 1], k / 500);
        best = Math.min(best, distance(p, pole.center));
      }
      near(gap, best - ARM.radius - pole.radius, 1e-3);
    });
  }
});

test('velocities match finite differences, and never beat the bound', () => {
  const random = createRandom(2);
  let closest = 0;
  for (let i = 0; i < 3000; i++) {
    const angles = [span(random, 3), i % 3 ? span(random, 3) : 0];
    const rates = [span(random, 4), span(random, 4)];
    const h = 1e-6;
    const at = (sign) =>
      armPoints(
        angles.map((angle, k) => angle + sign * h * rates[k]),
        ARM.lengths,
      );
    const [after, before] = [at(1), at(-1)];
    pointVelocities(angles, rates).forEach((velocity, k) => {
      const slope = scale(sub(after[k + 1], before[k + 1]), 1 / (2 * h));
      near(norm(sub(velocity, slope)), 0, 1e-6);
    });
    const [actual, bound] = [fastestPoint(angles, rates), speedBounds(rates)[1]];
    assert.ok(actual <= bound + 1e-12);
    closest = Math.max(closest, actual / bound);
  }
  assert.ok(closest > 0.99); // reached with the arm straight, so the bound isn't wasteful
  near(reach(0, 1), 1.14, 1e-12);
  near(reach(1, 1), 0.54, 1e-12);
});

test('no gap ever closes faster than the bound', () => {
  const random = createRandom(3);
  for (let i = 0; i < 2000; i++) {
    const motion = randomMotion(random);
    const pole = randomPole(random);
    const bounds = speedBounds(ratesOf(motion));
    const [t1, t2] = [random() * motion.duration, random() * motion.duration];
    const [first, second] = [t1, t2].map((time) => linkGaps(poseAt(motion, time), pole));
    first.forEach((gap, link) => {
      assert.ok(Math.abs(gap - second[link]) <= bounds[link] * Math.abs(t1 - t2) + 1e-12);
    });
  }
});

test('conservative advancement never misses a contact that dense sampling finds', () => {
  const random = createRandom(4);
  let contacts = 0;
  let clear = 0;
  for (let i = 0; i < 3000; i++) {
    const motion = randomMotion(random);
    const pole = randomPole(random);
    const { hit, checks } = advance(motion, pole);
    const [first] = contactIntervals(motion, pole, 2000);
    if (first) {
      contacts++;
      assert.ok(hit, `missed a contact in motion ${i}`);
      assert.ok(checks.at(-1).time <= first[0] + 1e-9, 'found no later than it starts');
    } else if (!hit) {
      clear++;
      assert.equal(checks.at(-1).time, motion.duration);
    } else {
      // A false alarm is only allowed within the tolerance.
      assert.ok(checks.at(-1).gap <= TOLERANCE);
    }
  }
  assert.ok(contacts > 500 && clear > 500, `${contacts} contacts, ${clear} clear`);
});

test('the gap stays above the falling line between two checks', () => {
  const random = createRandom(5);
  for (let i = 0; i < 300; i++) {
    const motion = randomMotion(random);
    const pole = randomPole(random);
    for (const { time, gap, safe } of advance(motion, pole).checks) {
      if (gap <= 0) continue; // already touching, so there is nothing to wait for
      for (let k = 0; k <= 10; k++) {
        const later = time + (safe * k) / 10;
        if (later > motion.duration) break;
        assert.ok(gapAt(motion, pole, later) >= gap * (1 - k / 10) - 1e-9);
      }
    }
  }
});

test('an underestimated bound does miss contacts', () => {
  const random = createRandom(6);
  let missed = 0;
  for (let i = 0; i < 500; i++) {
    const pole = { center: [span(random, 1), random()], radius: 0.015 };
    if (contactIntervals(MOTION, pole).length && !advance(MOTION, pole, { trust: 0.4 }).hit) {
      missed++;
    }
  }
  assert.ok(missed > 5, `${missed} missed`);
});

test('the design goal can be reached, and is not at the start', () => {
  const start = compare(MOTION, { center: [0, 0.95], radius: 0.02 }, 8);
  assert.equal(start.tunnelled, false);
  let holes = 0;
  for (let x = -1; x <= 1; x += 0.05) {
    for (let y = 0; y <= 1.1; y += 0.05) {
      const result = compare(MOTION, { center: [x, y], radius: 0.02 }, 8);
      if (!result.tunnelled) continue;
      holes++;
      assert.ok(result.needed > 8);
    }
  }
  assert.ok(holes > 30, `${holes} holes`);
});

test('enough samples are sure to catch a contact', () => {
  const pole = { center: [0.3, 0.9], radius: 0.015 };
  const [[from, to]] = contactIntervals(MOTION, pole);
  const enough = samplesToBeSure(MOTION, to - from);
  for (let count = enough; count < enough + 50; count++) {
    assert.ok(evenSamples(MOTION, pole, count).some(({ gap }) => gap <= 1e-6));
  }
});

test('a ball can only skip a wall if it moves further than both are wide', () => {
  const run = (step, wall) =>
    ballChecks({ from: -26, to: 26, step, wall, reachSum: 2.5 }).some(({ touching }) => touching);
  for (let wall = -15; wall <= 15; wall += 0.1) assert.ok(run(5, wall));
  let missed = 0;
  for (let wall = -15; wall <= 15; wall += 0.1) if (!run(8, wall)) missed++;
  assert.ok(missed > 0);
});
