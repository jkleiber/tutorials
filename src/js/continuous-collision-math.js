// Checking a whole motion of a planar arm against a pole. Meters, seconds and radians.
import { armPoints } from './lib/arm.js';
import { closestOnSegment, distance, lerp, norm, perp, scale, sub, add } from './lib/vec.js';

/** Both links are capsules. */
export const ARM = { lengths: [0.6, 0.5], radius: 0.04 };

/** Every joint turns at a constant speed from `start` to `end`. */
export const MOTION = {
  start: [2.7, -0.9],
  end: [0.35, 0.3],
  duration: 1,
};

/** A gap this small counts as contact, so that the steps can't shrink forever. */
export const TOLERANCE = 0.001;

export const poseAt = ({ start, end, duration }, time) => lerp(start, end, time / duration);
export const ratesOf = ({ start, end, duration }) => scale(sub(end, start), 1 / duration);

/** The gap between each link and a pole { center, radius }. Negative for an overlap. */
export function linkGaps(angles, pole, arm = ARM) {
  const points = armPoints(angles, arm.lengths);
  return arm.lengths.map(
    (_, link) =>
      distance(pole.center, closestOnSegment(pole.center, points[link], points[link + 1])) -
      arm.radius -
      pole.radius,
  );
}

/** The smallest gap at a moment of the motion. */
export const gapAt = (motion, pole, time) => Math.min(...linkGaps(poseAt(motion, time), pole));

/**
 * The furthest that any point of a link can be from a joint: everything in between
 * stretched out straight, plus the link's radius.
 */
export const reach = (joint, link, arm = ARM) =>
  arm.lengths.slice(joint, link + 1).reduce((sum, length) => sum + length, arm.radius);

/** For each link, a speed that none of its points can exceed in any pose. */
export const speedBounds = (rates, arm = ARM) =>
  arm.lengths.map((_, link) =>
    rates
      .slice(0, link + 1)
      .reduce((sum, rate, joint) => sum + Math.abs(rate) * reach(joint, link, arm), 0),
  );

/** The velocity of the elbow and the tip. */
export function pointVelocities(angles, rates, arm = ARM) {
  const points = armPoints(angles, arm.lengths);
  let turning = 0;
  let velocity = [0, 0];
  return rates.map((rate, i) => {
    turning += rate;
    velocity = add(velocity, scale(perp(sub(points[i + 1], points[i])), turning));
    return velocity;
  });
}

/** The speed of the fastest point on the last link right now. */
export function fastestPoint(angles, rates, arm = ARM) {
  const ends = pointVelocities(angles, rates, arm).slice(-2).map(norm);
  const turning = Math.abs(rates.reduce((sum, rate) => sum + rate, 0));
  return Math.max(...ends) + turning * arm.radius;
}

/** Checks `count` evenly spaced moments, including both ends. */
export function evenSamples(motion, pole, count) {
  return Array.from({ length: count }, (_, i) => {
    const time = (i * motion.duration) / (count - 1);
    return { time, gap: gapAt(motion, pole, time) };
  });
}

/**
 * Conservative advancement. No point of a link moves faster than its bound, so its gap needs
 * at least gap / bound seconds to close, and nothing can be missed in that time.
 *
 * Returns every check as { time, gap, safe }, where `safe` is the time that needs no checking
 * afterwards, and `hit`. `trust` scales the bounds: below 1 it breaks the guarantee.
 */
export function advance(motion, pole, { tolerance = TOLERANCE, trust = 1 } = {}) {
  const bounds = speedBounds(ratesOf(motion)).map((bound) => bound * trust);
  const checks = [];
  let time = 0;
  while (true) {
    const gaps = linkGaps(poseAt(motion, time), pole);
    const gap = Math.min(...gaps);
    const hit = gap <= tolerance;
    const safe = hit ? 0 : Math.min(...gaps.map((value, link) => value / bounds[link]));
    checks.push({ time, gap, safe });
    if (hit || time >= motion.duration) return { checks, hit };
    time = Math.min(time + safe, motion.duration);
  }
}

/** Stretches of time with contact, found by looking very often. For judging the others. */
export function contactIntervals(motion, pole, count = 4000) {
  const intervals = [];
  let open = false;
  for (let i = 0; i <= count; i++) {
    const time = (i * motion.duration) / count;
    const touching = gapAt(motion, pole, time) <= 0;
    if (touching && !open) intervals.push([time, time]);
    if (touching) intervals.at(-1)[1] = time;
    open = touching;
  }
  return intervals;
}

/** How many even samples are sure to land in a contact that lasts this long. */
export const samplesToBeSure = (motion, seconds) => Math.ceil(motion.duration / seconds) + 1;

/** Compares both methods for one pole position. */
export function compare(motion, pole, count) {
  const samples = evenSamples(motion, pole, count);
  const sampleHit = samples.some(({ gap }) => gap <= 0);
  const advancement = advance(motion, pole);
  const contacts = contactIntervals(motion, pole);
  const longest = Math.max(0, ...contacts.map(([from, to]) => to - from));
  return {
    samples,
    sampleHit,
    advancement,
    contacts,
    needed: longest > 0 ? samplesToBeSure(motion, longest) : null,
    /** The design goal: a real contact that the samples miss and the other method finds. */
    tunnelled: longest > 0 && !sampleHit && advancement.hit,
  };
}

/** Whether checks every `step` see a ball, moving along x from `from`, touch a wall. */
export function ballChecks({ from, to, step, wall, reachSum }) {
  const checks = [];
  for (let x = from; x <= to + 1e-9; x += step) {
    checks.push({ x, touching: Math.abs(x - wall) <= reachSum });
  }
  return checks;
}
