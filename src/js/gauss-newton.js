import './site.js';
import 'katex/dist/katex.min.css';
import '../styles/gauss-newton.css';
import { drawArm, drawScene, mapPoint, poseOf, VIEW_BOUNDS } from './arm-view.js';
import { createContourMap, drawAngleAxes, drawPath } from './contour-map.js';
import {
  armCost,
  armResiduals,
  dampedStep,
  descendBowl,
  isWrongValley,
  liftStep,
  linearize,
  lineSearch,
  MAP_BOUNDS,
  predictedCost,
  runGaussNewton,
  runGradientDescent,
} from './gauss-newton-math.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createLoop } from './lib/loop.js';
import { createPlot } from './lib/plot.js';
import { createStage } from './lib/stage.js';
import { clamp, degrees, norm } from './lib/vec.js';

const [BLUE, ORANGE] = colors.series;
const RATE = 0.2; // gradient descent on the arm
const LEVELS = [0.005, 0.02, 0.05, 0.1, 0.2, 0.35, 0.55, 0.8, 1.1, 1.5, 2, 2.6, 3.3, 4.2];

const show = (demo, name, text) => {
  const element = demo.querySelector(`[data-show="${name}"]`);
  if (element.textContent !== text) element.textContent = text;
};
// The damping sliders are logarithmic, with "none" at the left end.
const dampingOf = (index) => (index === 0 ? 0 : 10 ** (-3 + index / 10));
const dampingText = (damping) => (damping === 0 ? 'none' : String(Number(damping.toPrecision(2))));

const armMap = createContourMap({
  f: (point) => armCost(poseOf(point)),
  bounds: MAP_BOUNDS,
  levels: LEVELS,
});

/** The cost of a pose, and which way is down. */
function costDemo() {
  const demo = document.getElementById('cost-demo');
  const [mapCanvas, armCanvas] = demo.querySelectorAll('canvas');
  const start = [2.1, 0.6];
  let q = start;

  const map = createStage(mapCanvas, {
    bounds: MAP_BOUNDS,
    handles: [{ position: () => mapPoint(q), move: (point) => ((q = poseOf(point)), update()) }],
    draw(stage) {
      armMap.draw(stage);
      drawAngleAxes(stage);
      const { gradient } = linearize(armResiduals(q));
      const down = [q[0] - gradient[0] * 0.5, q[1] - gradient[1] * 0.5];
      stage.arrow(mapPoint(q), mapPoint(down), { stroke: colors.accent, width: 3 });
    },
  });
  const arm = createStage(armCanvas, {
    bounds: VIEW_BOUNDS,
    draw(stage) {
      drawScene(stage);
      drawArm(stage, q);
    },
  });

  function update() {
    const { r, J } = armResiduals(q);
    const { cost, gradient } = linearize({ r, J });
    r.forEach((value, i) => {
      show(demo, `r${i}`, value.toFixed(3));
      show(demo, `s${i}`, (0.5 * value * value).toFixed(3));
    });
    show(demo, 'cost', cost.toFixed(3));
    show(demo, 'slope', norm(gradient).toFixed(3));
    map.redraw();
    arm.redraw();
  }
  demo.querySelector('[data-step]').addEventListener('click', () => {
    const { gradient } = linearize(armResiduals(q));
    q = [q[0] - RATE * gradient[0], q[1] - RATE * gradient[1]];
    update();
  });
  bindControls(demo.querySelector('form'), () => ((q = start), update()));
  update();
}

/** Gradient descent against one Newton step on a long, narrow bowl. */
function bowlDemo() {
  const demo = document.getElementById('bowl-demo');
  const bounds = [-3.2, 3.2, -2, 2];
  const levels = [0.02, 0.1, 0.3, 0.7, 1.3, 2.1, 3.2, 4.6, 6.5, 9, 13, 18, 25];
  const start = [-2.7, 0.9];
  let from = start;
  const bowl = (stiffness) => (p) => 0.5 * (p[0] ** 2 + stiffness * p[1] ** 2);
  const contours = createContourMap({ f: bowl(1), bounds, levels });

  const stage = createStage(demo.querySelector('canvas'), {
    bounds,
    handles: [{ position: () => from, move: (point) => ((from = point), update()) }],
    draw() {
      contours.draw(stage);
      drawPath(stage, descendBowl(from, controls.values.stiffness, controls.values.rate).path, {
        color: ORANGE,
        square: true,
      });
      stage.arrow(from, [0, 0], { stroke: BLUE, width: 3 });
      stage.text([0, 0], 'lowest point', { size: 13, offset: [0, 18] });
    },
  });
  const controls = bindControls(demo.querySelector('form'), (values, name) => {
    if (!name) from = start;
    if (name !== 'rate') contours.update(bowl(values.stiffness));
    update();
  });

  function update() {
    const { stiffness, rate } = controls.values;
    const { path, reached } = descendBowl(from, stiffness, rate);
    show(
      demo,
      'descent',
      reached
        ? `${path.length - 1} steps`
        : rate * stiffness >= 2
          ? 'Never arrives: each step overshoots by more than the last'
          : `Not there after ${path.length - 1} steps`,
    );
    stage.redraw();
  }
  contours.update(bowl(controls.values.stiffness));
  update();
}

/** Gauss-Newton with one joint: a tangent line, and the parabola it gives. */
function tangentDemo() {
  const demo = document.getElementById('tangent-demo');
  const [liftCanvas, residualCanvas, costCanvas] = demo.querySelectorAll('canvas');
  const height = 0.6;
  const start = -0.3;
  let angle = start;
  let taken = 0;
  const X = [-Math.PI, Math.PI];
  const samples = Array.from({ length: 181 }, (_, i) => X[0] + (i * (X[1] - X[0])) / 180);
  const next = () => angle + liftStep(angle, height, controls.values.damping).step;
  const setAngle = (value) => {
    angle = value;
    taken = 0;
    update();
  };

  const lift = createStage(liftCanvas, {
    bounds: [-1.3, 1.3, -1.15, 1.15],
    draw(stage) {
      stage.line(
        [
          [-1.3, height],
          [1.3, height],
        ],
        { stroke: colors.accent, dash: [6, 5] },
      );
      stage.text([-1.3, height], 'wanted height', {
        size: 13,
        align: 'left',
        color: colors.accent,
        offset: [6, -12],
      });
      const point = (a) => [
        [0, 0],
        [Math.cos(a), Math.sin(a)],
      ];
      stage.arm(point(next()), { alpha: 0.25 });
      stage.arm(point(angle));
    },
  });

  const miss = (x) => Math.sin(x) - height;
  const cost = (x) => 0.5 * miss(x) ** 2;

  // Both graphs share the angle axis. Heights are stretched to fill the canvas.
  // `f` is the true curve and `model()` the simpler one that the step is worked out from.
  const panel = (canvas, [yMin, yMax], stretch, f, model) =>
    createStage(canvas, {
      bounds: [...X, yMin * stretch, yMax * stretch],
      handles: [{ position: () => [angle, f(angle) * stretch], move: ([x]) => setAngle(x) }],
      draw(stage) {
        const g = model();
        const curve = (h) => samples.map((x) => [x, clamp(h(x), -9, 9) * stretch]);
        stage.line(
          [
            [X[0], 0],
            [X[1], 0],
          ],
          { stroke: colors.soft, width: 1 },
        );
        for (const turn of [-90, 0, 90]) {
          stage.text([(turn * Math.PI) / 180, 0], `${turn}°`, {
            size: 12,
            color: colors.soft,
            offset: [0, 12],
          });
        }
        stage.line(curve(f), { stroke: BLUE, width: 3 });
        stage.line(curve(g), { stroke: ORANGE, dash: [7, 5] });
        stage.circle([next(), g(next()) * stretch], 6, {
          stroke: ORANGE,
          fill: colors.surface,
          width: 3,
        });
      },
    });
  const tangent = () => {
    const { r, slope } = liftStep(angle, height, 0);
    return (x) => r + slope * (x - angle);
  };
  const missPanel = panel(residualCanvas, [-1.8, 0.9], 1.1, miss, tangent);
  const costPanel = panel(costCanvas, [-0.25, 1.4], 1.8, cost, () => {
    const line = tangent();
    const { damping } = controls.values;
    return (x) => 0.5 * line(x) ** 2 + 0.5 * damping * (x - angle) ** 2;
  });

  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) {
      angle = start;
      taken = 0;
    }
    update();
  });
  const button = demo.querySelector('[data-step]');
  button.addEventListener('click', () => {
    angle = next();
    taken++;
    update();
  });

  function update() {
    const { r } = liftStep(angle, height, 0);
    const off = Math.abs(angle) > Math.PI;
    show(demo, 'angle', `${degrees(angle).toFixed(1)}°`);
    show(demo, 'miss', `${r.toFixed(4)} m`);
    show(demo, 'next', `${degrees(next() - angle).toFixed(1)}°`);
    show(demo, 'taken', String(taken));
    show(demo, 'off', off ? 'The step threw the joint past half a turn, off the graph.' : '');
    button.disabled = off;
    for (const stage of [lift, missPanel, costPanel]) stage.redraw();
  }
  update();
}

/** One damped step on the map, and how far along it to go. */
function stepDemo() {
  const demo = document.getElementById('step-demo');
  const start = [0.85, 0.5];
  let q = start;
  let note = '';
  const plot = createPlot(demo.querySelector('[data-plot]'), {
    title: 'Cost along the step',
    xLabel: 'fraction of the full step taken',
    yLabel: '(m²)',
  });

  function current() {
    const model = linearize(armResiduals(q));
    const step = dampedStep(model, dampingOf(controls.values.damping)) ?? [0, 0];
    const at = (alpha) => [q[0] + alpha * step[0], q[1] + alpha * step[1]];
    return { model, step, at };
  }

  const stage = createStage(demo.querySelector('canvas'), {
    bounds: MAP_BOUNDS,
    handles: [
      {
        position: () => mapPoint(q),
        move(point) {
          q = poseOf(point);
          note = '';
          update();
        },
      },
    ],
    draw() {
      armMap.draw(stage);
      drawAngleAxes(stage);
      const { model, at } = current();
      const size = norm(model.gradient) || 1;
      const down = model.gradient.map((g, i) => q[i] - (g / size) * 0.7);
      stage.line([mapPoint(q), mapPoint(down)], { stroke: colors.accent, dash: [4, 5] });
      stage.text(mapPoint(down), 'downhill', { size: 12, color: colors.accent, offset: [0, 12] });
      stage.arrow(mapPoint(q), mapPoint(at(1)), { stroke: BLUE, width: 3 });
      const reached = mapPoint(at(controls.values.fraction));
      const [x, y] = stage.px(reached);
      stage.ctx.fillStyle = colors.ink;
      stage.ctx.fillRect(x - 5, y - 5, 10, 10);
    },
  });

  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) q = start;
    note = '';
    update();
  });
  demo.querySelector('[data-search]').addEventListener('click', () => {
    const { model, step, at } = current();
    const slope = model.gradient[0] * step[0] + model.gradient[1] * step[1];
    const { alpha, trials } = lineSearch((a) => armCost(at(a)), slope);
    const tried = trials.map((t) => `${t.alpha.toFixed(2)} (cost ${t.cost.toFixed(3)})`).join(', ');
    note = alpha
      ? `Tried ${tried}. The last one is low enough.`
      : `Tried ${tried}. None is low enough: raise the damping.`;
    controls.set({ fraction: alpha });
    update();
  });

  function update() {
    const { model, step, at } = current();
    const damping = dampingOf(controls.values.damping);
    const { fraction } = controls.values;
    show(demo, 'damping', dampingText(damping));
    show(demo, 'length', `${degrees(norm(step)).toFixed(0)}°`);
    show(demo, 'before', model.cost.toFixed(3));
    show(demo, 'after', armCost(at(fraction)).toFixed(3));
    show(demo, 'note', note);
    const alphas = Array.from({ length: 101 }, (_, i) => i / 100);
    const actual = alphas.map((a) => [a, armCost(at(a))]);
    plot.render({
      x: [0, 1],
      y: [0, Math.max(...actual.map((p) => p[1])) * 1.05],
      cursor: fraction,
      series: [
        { name: 'Actual cost', points: actual },
        {
          name: 'What the parabola predicts',
          dash: [7, 5],
          points: alphas.map((a) => [a, predictedCost(model, [a * step[0], a * step[1]])]),
        },
      ],
    });
    stage.redraw();
  }
  update();
}

/** The main demo: both methods from one starting point. */
function descentDemo() {
  const demo = document.getElementById('descent-demo');
  const [mapCanvas, armCanvas] = demo.querySelectorAll('canvas');
  const goal = demo.querySelector('.goal');
  const play = demo.querySelector('[data-play]');
  const start = [0.8, -0.8];
  let q = start;
  let newton;
  let descent;
  let position = null; // how many steps are shown while running, or null for all of them
  let wrongFound = false;
  let divergedHere = false; // whether a run from this start has diverged
  let rescued = false;

  const map = createStage(mapCanvas, {
    bounds: MAP_BOUNDS,
    handles: [
      {
        position: () => mapPoint(q),
        move(point) {
          q = poseOf(point);
          divergedHere = false;
          stop();
          update();
        },
      },
    ],
    draw(stage) {
      armMap.draw(stage);
      drawAngleAxes(stage);
      const { newton: withNewton, descent: withDescent } = controls.values;
      const cut = (run) => run.path.slice(0, position === null ? undefined : position + 1);
      if (withDescent) drawPath(stage, cut(descent).map(mapPoint), { color: ORANGE, square: true });
      if (withNewton) drawPath(stage, cut(newton).map(mapPoint), { color: BLUE });
    },
  });
  const arm = createStage(armCanvas, {
    bounds: VIEW_BOUNDS,
    draw(stage) {
      drawScene(stage);
      const at = (run) => run.path[Math.min(position ?? Infinity, run.path.length - 1)];
      drawArm(stage, q, { color: colors.obstacle, alpha: 0.35 });
      if (controls.values.descent) drawArm(stage, at(descent), { color: ORANGE, width: 14 });
      if (controls.values.newton) drawArm(stage, at(newton), { color: BLUE, width: 7 });
    },
  });
  const plot = createPlot(demo.querySelector('[data-plot]'), {
    title: 'Cost after each step',
    xLabel: 'steps',
    yLabel: '(m²)',
  });

  // Gauss-Newton gets half a second a step at most, and a run never takes over 5 seconds.
  let clock = 0;
  const loop = createLoop(demo, (seconds) => {
    clock += Math.max(seconds, 0); // the first frame can be slightly negative
    const last = newton.path.length - 1;
    const pace = Math.min(0.5, 5 / Math.max(last, 1));
    position = Math.floor(clock / pace);
    if (position >= last) {
      stop();
      judge();
    }
    redraw();
  });
  function stop() {
    loop.pause();
    position = null;
    play.textContent = 'Run';
  }
  play.addEventListener('click', () => {
    if (loop.playing) stop();
    else {
      clock = 0;
      position = 0;
      controls.set({ newton: true });
      play.textContent = 'Stop';
      loop.play();
    }
    redraw();
  });

  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) {
      q = start;
      wrongFound = divergedHere = rescued = false;
    }
    if (!name || name === 'damping') stop();
    update();
  });

  function judge() {
    if (isWrongValley(newton)) wrongFound = true;
    if (newton.outcome !== 'settled') divergedHere = true;
    else if (divergedHere) rescued = true;
    showGoal();
  }
  function showGoal() {
    const first = wrongFound
      ? 'You ended in the wrong valley.'
      : 'Run Gauss-Newton from a start that ends in the wrong valley.';
    const second = rescued
      ? 'Damping rescued a diverging run.'
      : divergedHere
        ? 'This run diverged. Keep the start, change the damping, and run it again.'
        : 'Find a start from which Gauss-Newton diverges, run it, then run it again with a damping that makes it settle.';
    setGoal(goal, wrongFound && rescued, `${first} ${second}`);
  }

  const describe = (run) => {
    const steps = `${run.path.length - 1} step${run.path.length === 2 ? '' : 's'}`;
    if (run.outcome === 'left') return `Diverged: past half a turn after ${steps}`;
    if (run.outcome === 'unsettled') return `Not settled after ${steps}`;
    return `${isWrongValley(run) ? 'Wrong valley' : 'Right valley'}, ${steps}`;
  };
  function redraw() {
    map.redraw();
    arm.redraw();
  }
  function update() {
    const damping = dampingOf(controls.values.damping);
    newton = runGaussNewton(q, damping);
    descent = runGradientDescent(q, RATE);
    show(demo, 'damping', dampingText(damping));
    show(demo, 'newton', describe(newton));
    show(demo, 'newton-cost', newton.cost.toFixed(4));
    show(demo, 'descent', describe(descent));
    show(demo, 'descent-cost', descent.cost.toFixed(4));
    const costs = (run) => run.path.map((p, i) => [i, armCost(p)]);
    const series = [];
    if (controls.values.newton)
      series.push({ name: 'Gauss-Newton', color: BLUE, points: costs(newton) });
    if (controls.values.descent)
      series.push({
        name: 'Gradient descent',
        color: ORANGE,
        dash: [7, 5],
        points: costs(descent),
      });
    const longest = Math.max(...series.map((s) => s.points.length - 1), 10);
    plot.render({ x: [0, Math.min(longest, 60)], series });
    showGoal();
    redraw();
  }
  update();
}

costDemo();
bowlDemo();
tangentDemo();
stepDemo();
descentDemo();
