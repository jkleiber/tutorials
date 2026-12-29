// Motion profiles from rest to rest, as a list of segments with constant jerk.

const GRAVITY = 9.81; // m/s^2

/** Joins segments of [duration, acceleration at its start, jerk], starting at rest at zero. */
function build(parts) {
  const segments = [];
  let [t, x, v] = [0, 0, 0];
  for (const [duration, a, j] of parts) {
    if (!(duration > 1e-12)) continue;
    segments.push({ start: t, duration, x, v, a, j });
    x += v * duration + (a * duration ** 2) / 2 + (j * duration ** 3) / 6;
    v += a * duration + (j * duration ** 2) / 2;
    t += duration;
  }
  return { segments, time: t, distance: x };
}

/** Fastest move that keeps within a top speed and an acceleration limit. */
export function trapezoid(distance, topSpeed, acceleration) {
  // Reaching top speed and braking again uses up this much distance.
  const triangle = distance <= topSpeed ** 2 / acceleration;
  const peak = triangle ? Math.sqrt(distance * acceleration) : topSpeed;
  const ramp = peak / acceleration;
  const cruise = triangle ? 0 : distance / peak - ramp;
  return {
    ...build([
      [ramp, acceleration, 0],
      [cruise, 0, 0],
      [ramp, -acceleration, 0],
    ]),
    triangle,
    peak,
  };
}

/** The same, with acceleration also limited in how fast it may change (its jerk). */
export function sCurve(distance, topSpeed, acceleration, jerk) {
  // `ease` is the time to build up acceleration, `ramp` the whole time spent speeding up.
  let ease = Math.min(acceleration / jerk, Math.sqrt(topSpeed / jerk));
  let ramp = ease + topSpeed / (jerk * ease);
  // Speeding up and slowing down again covers topSpeed * ramp.
  const triangle = distance <= topSpeed * ramp;
  if (triangle) {
    ease = Math.min(acceleration / jerk, Math.cbrt(distance / (2 * jerk)));
    ramp = (ease + Math.sqrt(ease ** 2 + (4 * distance) / (jerk * ease))) / 2;
  }
  const a = jerk * ease;
  const peak = a * (ramp - ease);
  const hold = ramp - 2 * ease;
  const cruise = triangle ? 0 : distance / peak - ramp;
  return {
    ...build([
      [ease, 0, jerk],
      [hold, a, 0],
      [ease, a, -jerk],
      [cruise, 0, 0],
      [ease, 0, -jerk],
      [hold, -a, 0],
      [ease, -a, jerk],
    ]),
    triangle,
    peak,
  };
}

function evaluate({ x, v, a, j }, s) {
  return {
    x: x + v * s + (a * s ** 2) / 2 + (j * s ** 3) / 6,
    v: v + a * s + (j * s ** 2) / 2,
    a: a + j * s,
    j,
  };
}

/** Position x, velocity v, acceleration a and jerk j at time t. */
export function sample(profile, t) {
  if (t < 0) return { x: 0, v: 0, a: 0, j: 0 };
  if (t >= profile.time) return { x: profile.distance, v: 0, a: 0, j: 0 };
  const segment = profile.segments.findLast(({ start }) => start <= t);
  return evaluate(segment, t - segment.start);
}

/** Points [t, value] of one quantity for a plot. Sudden steps stay vertical. */
export function curve(profile, key, count = 16) {
  const points = [[0, 0]];
  for (const segment of profile.segments) {
    for (let i = 0; i <= count; i++) {
      const s = (segment.duration * i) / count;
      points.push([segment.start + s, evaluate(segment, s)[key]]);
    }
  }
  points.push([profile.time, sample(profile, profile.time)[key]]);
  return points;
}

/** Shortest time for a rest-to-rest move, as in swoop's moveTime. */
export function moveTime(distance, topSpeed, acceleration) {
  return distance > topSpeed ** 2 / acceleration
    ? distance / topSpeed + topSpeed / acceleration
    : 2 * Math.sqrt(distance / acceleration);
}

/** Stretches a profile to take `time`: speeds shrink by the ratio, accelerations by its square. */
export function stretch(profile, time) {
  const k = profile.time / time;
  return {
    ...profile,
    time,
    peak: profile.peak * k,
    segments: profile.segments.map(({ start, duration, x, v, a, j }) => ({
      start: start / k,
      duration: duration / k,
      x,
      v: v * k,
      a: a * k ** 2,
      j: j * k ** 3,
    })),
  };
}

// The stack of blocks on the carriage.
export const stack = {
  width: 0.18, // m
  height: 0.6, // m
  blocks: 5,
  frequency: 4, // Hz, how fast it rocks
  damping: 0.05, // fraction of critical damping
};

/** The steady acceleration at which the stack tips over its edge, m/s^2. */
export const tippingAcceleration = ({ width, height }) => (GRAVITY * width) / height;

/**
 * What the rocking stack feels while its base accelerates. It follows the base's
 * acceleration like a weight on a spring, so it overshoots after a sudden change:
 *   felt'' = w^2 (a(t) - felt) - 2 damping w felt'
 * It falls when |felt| passes the tipping acceleration.
 * Runs on for `settle` seconds after the profile ends.
 */
export function rockStack(profile, body = stack, settle = 1) {
  const w = 2 * Math.PI * body.frequency;
  const limit = tippingAcceleration(body);
  const dt = 0.001;
  const steps = Math.ceil((profile.time + settle) / dt);
  const points = [[0, 0]];
  let [felt, rate, peak, fallTime] = [0, 0, 0, null];
  for (let i = 1; i <= steps; i++) {
    const { a } = sample(profile, (i - 0.5) * dt);
    rate += (w * w * (a - felt) - 2 * body.damping * w * rate) * dt;
    felt += rate * dt;
    peak = Math.max(peak, Math.abs(felt));
    if (fallTime === null && Math.abs(felt) > limit) fallTime = i * dt;
    if (i % 10 === 0) points.push([i * dt, felt]);
  }
  return { points, peak, limit, fallTime, dt: 0.01 };
}

/** Acceleration that ramps up over `rampTime` and then holds: a test push for the stack. */
export function rampedPush(acceleration, rampTime, hold) {
  const profile = build([
    [rampTime, 0, rampTime > 0 ? acceleration / rampTime : 0],
    [hold - rampTime, acceleration, 0],
  ]);
  return profile;
}
