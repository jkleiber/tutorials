// Wires a `.demo` block's form, canvas and charts to a simulation.
import { createChart } from './chart.js';
import { createSimulation, randomPitch } from './simulation.js';
import { createScene } from './submarine-scene.js';

const STEP_MS = 100;
const DT = STEP_MS / 1000;
const DURATION = 10; // seconds

/**
 * @param {HTMLElement} root
 * @param {string[]} controlNames  legend names for the controller's outputs
 * @param {(params: Record<string, number>) => Function} createController
 *   receives the form's inputs, keyed by their `name`
 */
export function setupDemo(root, { controlNames, createController }) {
  const form = root.querySelector('form');
  const scene = createScene(root.querySelector('canvas'));
  const chartOptions = { duration: DURATION, updateMs: STEP_MS };
  const stateChart = createChart(root.querySelector('[data-chart="state"]'), {
    ...chartOptions,
    title: 'System State',
    names: ['Position', 'Velocity', 'Error'],
  });
  const controlChart = createChart(root.querySelector('[data-chart="control"]'), {
    ...chartOptions,
    title: 'Control',
    names: controlNames,
  });

  let simulation = null; // null when not running
  let pitch = 0;
  let previousPitch = 0;
  let steppedAt = 0;

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const params = Object.fromEntries(
      [...form.querySelectorAll('input')].map((input) => [input.name, input.valueAsNumber || 0]),
    );
    pitch = previousPitch = randomPitch();
    simulation = createSimulation({ controller: createController(params), pitch, dt: DT });
    stateChart.reset();
    controlChart.reset();
  });

  setInterval(() => {
    if (!simulation) return;
    const { t, state, control } = simulation.step();
    previousPitch = pitch;
    pitch = state[0];
    steppedAt = performance.now();
    stateChart.push(t, state);
    controlChart.push(t, control);
    if (simulation.time > DURATION) simulation = null;
  }, STEP_MS);

  // Draw every frame, easing between simulation steps so motion looks smooth.
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let drawnAt = performance.now();
  requestAnimationFrame(function draw(now) {
    const progress = Math.min(Math.max((now - steppedAt) / STEP_MS, 0), 1);
    const elapsed = reducedMotion.matches ? 0 : Math.min((now - drawnAt) / 1000, STEP_MS / 1000);
    scene.draw(previousPitch + (pitch - previousPitch) * progress, elapsed);
    drawnAt = now;
    requestAnimationFrame(draw);
  });
}
