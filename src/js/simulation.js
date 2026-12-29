// Submarine pitch simulation and the controllers from the PID tutorial.

const SYSTEM = { a: 1, b: -0.2, c: 2 };

/**
 * Second order system:
 *   x_dot  = [0  1][x]     + [0]
 *   x_ddot   [a  b][x_dot]   [c] u
 */
function secondOrderSystem([position, velocity], u, { a, b, c }) {
  return [velocity, a * position + b * velocity + c * u];
}

/** Returns a controller: (error, dt) => [control, P, I, D]. */
export function pidController({ kp, ki, kd }) {
  let integral = 0;
  let previousError = 0;

  return (error, dt) => {
    const p = kp * error;
    integral += ki * error * dt;
    const d = (kd * (error - previousError)) / dt;
    previousError = error;
    return [p + integral + d, p, integral, d];
  };
}

/** Returns a controller: (error) => [control]. */
export function bangBangController({ power, threshold }) {
  return (error) => {
    if (Math.abs(error) <= threshold) return [0];
    return [error < 0 ? -power : power];
  };
}

/** Steps the submarine towards a pitch of 0 degrees, starting from `pitch`. */
export function createSimulation({ controller, pitch, dt, setpoint = 0 }) {
  let state = [pitch, 0];
  let time = 0;

  return {
    get time() {
      return time;
    },
    /** Advances one timestep and returns the values to plot for it. */
    step() {
      const t = time;
      const error = setpoint - state[0];
      const control = controller(error, dt);
      const rate = secondOrderSystem(state, control[0], SYSTEM);

      state = state.map((value, i) => value + rate[i] * dt);
      time += dt;

      return { t, state: [...state, error], control };
    },
  };
}

/** Random starting pitch, 25 to 45 degrees up or down. */
export function randomPitch(min = 25, max = 45) {
  const pitch = min + Math.random() * (max - min);
  return Math.random() > 0.5 ? -pitch : pitch;
}
