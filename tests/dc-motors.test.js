import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUS_VOLTAGE,
  elevator,
  elevatorPoint,
  launch,
  lift,
  motorPoint,
  motors,
  ROTOR_INERTIA,
  settle,
  statorAtSupply,
  torqueAt,
} from '../src/js/dc-motors-math.js';

const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected}`);
const all = Object.values(motors);

test('the constants reproduce the datasheet', () => {
  for (const motor of all) {
    near(torqueAt(motor, 12, 0), motor.stallTorque);
    near(motorPoint(motor, motor.stallTorque, 0).voltage, 12);
    near(motorPoint(motor, motor.stallTorque, 0).supply, motor.stallCurrent, 1e-6);
  }
  // At the free speed only the free current flows.
  const { kt, freeSpeed } = motors.kraken;
  near(torqueAt(motors.kraken, 12, freeSpeed) / kt, 2, 1e-9);
});

test('motorPoint inverts the torque-speed curve, and power is conserved', () => {
  for (const motor of all) {
    for (const voltage of [3, 7, 12]) {
      for (const speed of [0, 100, 300]) {
        const torque = torqueAt(motor, voltage, speed);
        const point = motorPoint(motor, torque, speed);
        near(point.voltage, voltage);
        // Electrical power in = heat + the power that meets the back-EMF.
        const heat = point.stator ** 2 * motor.resistance;
        near(point.supply * BUS_VOLTAGE, heat + (point.stator * speed) / motor.kv, 1e-6);
      }
    }
  }
});

test('the supply limit curve and the settled speed are consistent', () => {
  for (const motor of all) {
    for (const speed of [0, 200, 500]) {
      const stator = statorAtSupply(motor, 40, speed);
      near(motorPoint(motor, stator * motor.kt, speed).supply, 40, 1e-9);
    }
    const { speed, stator } = settle(motor, 8, 0.3);
    near(torqueAt(motor, 8, speed), 0.3);
    near(stator * motor.kt, 0.3);
    assert.equal(settle(motor, 1, 5).stalled, true);
  }
});

test('matches the equations of swoop for an elevator', () => {
  const motor = motors.kraken;
  const setup = { motor, ratio: 6, count: 2, load: 14 };
  const [velocity, acceleration] = [1.2, 3];
  const gearing = 6 / 0.022;
  const effort = 14 * (9.81 + 3) + 2 * ROTOR_INERTIA * gearing ** 2 * 3;
  const current = effort / (2 * motor.kt * gearing * 0.9);
  const voltage = current * motor.resistance + (velocity * gearing) / motor.kv;
  const point = elevatorPoint(setup, velocity, acceleration);
  near(point.force, effort);
  near(point.stator, current);
  near(point.voltage, voltage);
  near(point.supply, (voltage * current) / 12);
});

test('a cart starts best when the rotor feels as heavy as the load', () => {
  const at = (ratio) => launch({ motor: motors.kraken, ratio, load: 14, current: 60 });
  let best = 1;
  for (let ratio = 1; ratio < 25; ratio += 0.01) {
    if (at(ratio).acceleration > at(best).acceleration) best = ratio;
  }
  near(at(best).rotor, 14, 0.05);
});

test('the design goal has an answer between too little and too much gearing', () => {
  const over = (ratio, load = 14) => {
    const { peaks } = lift({ motor: motors.kraken, ratio, count: 1, load }, 0.95);
    return Object.keys(elevator.limits).filter((key) => peaks[key] > elevator.limits[key]);
  };
  const ratios = Array.from({ length: 39 }, (_, i) => 1 + i / 2);
  const works = ratios.filter((ratio) => over(ratio).length === 0);
  assert.deepEqual(works, [5, 5.5, 6, 6.5]);
  assert.ok(over(2).includes('supply'), 'the starting values miss the goal');
  assert.deepEqual(over(8), ['voltage']);
  assert.ok(ratios.every((ratio) => over(ratio, 16).length > 0));
});
