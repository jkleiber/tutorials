// A DC motor behind a gearbox. SI units throughout: N*m, A, V, rad/s, ohm.
import { smoothMove } from './inverse-dynamics-math.js';

export const GRAVITY = 9.81; // m/s^2
export const BUS_VOLTAGE = 12;

const rpm = (value) => (value * 2 * Math.PI) / 60;

/** Motor constants from what a datasheet says at 12 V, in the same way as swoop. */
export function fromDatasheet({ stallTorque, stallCurrent, freeCurrent, freeSpeed }) {
  const resistance = BUS_VOLTAGE / stallCurrent;
  return {
    stallTorque,
    stallCurrent,
    freeSpeed,
    kt: stallTorque / stallCurrent,
    resistance,
    // At free speed, the resistance still drops a little of the voltage.
    kv: freeSpeed / (BUS_VOLTAGE - resistance * freeCurrent),
  };
}

const preset = (name, stallTorque, stallCurrent, freeCurrent, freeRpm) => ({
  name,
  ...fromDatasheet({ stallTorque, stallCurrent, freeCurrent, freeSpeed: rpm(freeRpm) }),
});

// Values from WPILib's DCMotor class, which swoop's presets use too.
export const motors = {
  kraken: preset('Kraken X60', 7.09, 366, 2, 6000),
  falcon: preset('Falcon 500', 4.69, 257, 1.5, 6380),
  neo: preset('NEO', 2.6, 105, 1.8, 5676),
  neo550: preset('NEO 550', 0.97, 100, 1.4, 11000),
};

// Not from a datasheet: a plausible size for a motor of this kind.
export const ROTOR_INERTIA = 6e-5; // kg*m^2

/** Torque that a motor gives at a voltage and speed. */
export const torqueAt = (motor, voltage, speed) =>
  (motor.kt * (voltage - speed / motor.kv)) / motor.resistance;

/** What one motor needs for a torque and speed of its own shaft. */
export function motorPoint(motor, torque, speed) {
  const stator = torque / motor.kt;
  const voltage = stator * motor.resistance + speed / motor.kv;
  return { torque, speed, stator, voltage, supply: (voltage * stator) / BUS_VOLTAGE };
}

// The elevator of the main demo.
export const elevator = {
  height: 1, // m
  drum: 0.022, // m, radius
  efficiency: 0.9,
  limits: { voltage: 12, stator: 80, supply: 40 }, // the currents are per motor
};

/**
 * One motor's operating point while the carriage of `load` kg moves at `speed` and
 * `acceleration`. The motors also have to spin up their own rotors, which adds
 * count * inertia * gearing^2 to the mass, with the gearing in motor radians per metre.
 */
export function elevatorPoint({ motor, ratio, count, load }, speed, acceleration) {
  const gearing = ratio / elevator.drum;
  const rotors = count * ROTOR_INERTIA * gearing ** 2;
  const force = load * (GRAVITY + acceleration) + rotors * acceleration;
  const torque = force / (count * gearing * elevator.efficiency);
  return { force, ...motorPoint(motor, torque, speed * gearing) };
}

/** A smooth lift: the operating point over time, and the peak of each quantity. */
export function lift(setup, duration, count = 120) {
  const samples = Array.from({ length: count + 1 }, (_, i) => {
    const time = (duration * i) / count;
    const { angles, speeds, accelerations } = smoothMove([0], [elevator.height], duration, time);
    return { time, height: angles[0], ...elevatorPoint(setup, speeds[0], accelerations[0]) };
  });
  const peak = (key) => Math.max(...samples.map((sample) => Math.abs(sample[key])));
  return {
    samples,
    peaks: {
      voltage: peak('voltage'),
      stator: peak('stator'),
      // Current fed back to the battery is not limited.
      supply: Math.max(...samples.map(({ supply }) => supply)),
    },
  };
}

/** How fast a load speeds up from rest for a fixed current, by gear ratio. */
export function launch({ motor, ratio, load, current }) {
  const gearing = ratio / elevator.drum;
  const rotor = ROTOR_INERTIA * gearing ** 2;
  return { rotor, acceleration: (motor.kt * current * gearing) / (load + rotor) };
}

/** The stator current at which the supply current reaches `supply`, at a given speed. */
export function statorAtSupply(motor, supply, speed) {
  // Solves (I R + speed / kv) I = supply * bus voltage for I.
  const emf = speed / motor.kv;
  const discriminant = emf ** 2 + 4 * motor.resistance * supply * BUS_VOLTAGE;
  return (Math.sqrt(discriminant) - emf) / (2 * motor.resistance);
}

/** Where a motor settles when it gets a voltage and has to turn against a torque. */
export function settle(motor, voltage, load) {
  const stator = load / motor.kt;
  const speed = motor.kv * (voltage - stator * motor.resistance);
  // Too heavy: it stands still, and all of the voltage drives current.
  if (speed <= 0) return { speed: 0, stator: voltage / motor.resistance, stalled: true };
  return { speed, stator, stalled: false };
}

/** Battery voltage under load. Representative values for a charged 12 V battery. */
export const battery = { open: 12.6, resistance: 0.02 };
export const batteryVoltage = (current) => battery.open - battery.resistance * current;
