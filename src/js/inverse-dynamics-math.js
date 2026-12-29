// Dynamics of a planar arm. Angles are relative to the previous link, counterclockwise,
// in radians. The weight of the arm pulls along -y.
import { add, cross, dot, perp, rotate, scale } from './lib/vec.js';

export const GRAVITY = 9.81; // m/s^2

/** Moment of inertia of a thin rod about its middle. */
export const rodInertia = (mass, length) => (mass * length ** 2) / 12;

/** A straight rod with a weight fixed `position` along it, as one rigid link. */
export function rodWithWeight(length, rodMass, weight, position) {
  const mass = rodMass + weight;
  const com = (rodMass * (length / 2) + weight * position) / mass;
  const inertia =
    rodInertia(rodMass, length) +
    rodMass * (com - length / 2) ** 2 +
    weight * (com - position) ** 2;
  return { length, mass, com, inertia };
}

/**
 * Torque each joint needs for a motion, by recursive Newton-Euler.
 *
 * Each link is { length, mass, com, inertia }: `com` is the distance from its joint to its
 * centre of mass, and `inertia` is about the centre of mass. Returns the torques, and what
 * was worked out for each link on the way: its heading, turning rate and acceleration, the
 * acceleration of its centre of mass, the force on the link itself, and the total load
 * (force and moment) that its joint carries.
 */
export function inverseDynamics(links, angles, speeds, accelerations, gravity = GRAVITY) {
  // Outwards, from base to tip. Accelerating the base upwards has the same effect as gravity.
  let motion = { heading: 0, omega: 0, alpha: 0, end: [0, gravity] };
  const steps = links.map((link, i) => {
    const heading = motion.heading + angles[i];
    const omega = motion.omega + speeds[i];
    const alpha = motion.alpha + accelerations[i];
    const along = rotate([1, 0], heading);
    const across = perp(along);
    // A point `r` along the link: its joint's acceleration + speeding up + turning.
    const at = (r) =>
      add(motion.end, add(scale(across, alpha * r), scale(along, -(omega ** 2) * r)));
    const accelerationOfCom = at(link.com);
    const force = scale(accelerationOfCom, link.mass);
    const step = { heading, omega, alpha, along, accelerationOfCom, force };
    motion = { heading, omega, alpha, end: at(link.length) };
    return step;
  });

  // Inwards, from tip to base, adding up the loads.
  let outer = { force: [0, 0], moment: 0 };
  for (let i = links.length - 1; i >= 0; i--) {
    const link = links[i];
    const step = steps[i];
    const moment =
      link.inertia * step.alpha +
      cross(scale(step.along, link.com), step.force) +
      outer.moment +
      cross(scale(step.along, link.length), outer.force);
    outer = { force: add(step.force, outer.force), moment };
    step.load = outer;
  }
  return { torques: steps.map(({ load }) => load.moment), steps };
}

/** The same torques, split by cause. The three parts add up to the total. */
export function splitTorques(links, angles, speeds, accelerations, gravity = GRAVITY) {
  const still = links.map(() => 0);
  const torques = (...args) => inverseDynamics(links, ...args).torques;
  return {
    total: torques(angles, speeds, accelerations, gravity),
    gravity: torques(angles, still, still, gravity),
    acceleration: torques(angles, still, accelerations, 0),
    speed: torques(angles, speeds, still, 0),
  };
}

/** Speed torques of a two-link arm, split into their centripetal and Coriolis parts. */
export function speedTorques([first, second], elbow, [w1, w2]) {
  const h = second.mass * first.length * second.com * Math.sin(elbow);
  return { centripetal: [-h * w2 ** 2, h * w1 ** 2], coriolis: [-2 * h * w1 * w2, 0] };
}

/** A smooth move from `start` to `end`: speed and acceleration are zero at both ends. */
export function smoothMove(start, end, duration, time) {
  const s = Math.min(Math.max(time / duration, 0), 1);
  const position = s ** 3 * (10 - 15 * s + 6 * s ** 2);
  const speed = (30 * s ** 2 * (1 - s) ** 2) / duration;
  const acceleration = (60 * s * (1 - s) * (1 - 2 * s)) / duration ** 2;
  const delta = end.map((angle, i) => angle - start[i]);
  return {
    angles: start.map((angle, i) => angle + delta[i] * position),
    speeds: delta.map((d) => d * speed),
    accelerations: delta.map((d) => d * acceleration),
  };
}

/** Torques over a whole move, as [{ time, total, gravity, acceleration, speed }], and peaks. */
export function moveTorques(links, start, end, duration, count = 120) {
  const samples = Array.from({ length: count + 1 }, (_, i) => {
    const time = (duration * i) / count;
    const { angles, speeds, accelerations } = smoothMove(start, end, duration, time);
    return { time, ...splitTorques(links, angles, speeds, accelerations) };
  });
  const peaks = links.map((_, joint) =>
    Math.max(...samples.map(({ total }) => Math.abs(total[joint]))),
  );
  return { samples, peaks };
}

/** Kinetic plus potential energy, to check the torques against. */
export function energy(links, angles, speeds, gravity = GRAVITY) {
  let [heading, omega, total] = [0, 0, 0];
  let [joint, velocity] = [
    [0, 0],
    [0, 0],
  ];
  links.forEach((link, i) => {
    heading += angles[i];
    omega += speeds[i];
    const along = rotate([1, 0], heading);
    const at = (r) => add(velocity, scale(perp(along), omega * r));
    const v = at(link.com);
    const height = joint[1] + along[1] * link.com;
    total += (link.mass * dot(v, v) + link.inertia * omega ** 2) / 2;
    total += link.mass * gravity * height;
    velocity = at(link.length);
    joint = add(joint, scale(along, link.length));
  });
  return total;
}

// The arm of the main demo.
export const demo = {
  upper: { length: 0.5, mass: 2, com: 0.25, inertia: rodInertia(2, 0.5) },
  forearm: { length: 0.4, mass: 1 },
  start: [-1.3, 0.2],
  end: [1, 1.6],
  limits: [40, 15], // N*m
  weight: 2, // kg, the least that counts
  target: 0.88, // s
};

export const demoLinks = (weight, position) => [
  demo.upper,
  rodWithWeight(demo.forearm.length, demo.forearm.mass, weight, position),
];
