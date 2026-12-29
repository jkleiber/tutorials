import 'katex/dist/katex.min.css';
import './site.js';
import { fillTable, fixed } from './frame-view.js';
import {
  LENGTHS,
  differenceColumn,
  differenceError,
  exactJacobian,
  gap,
  gapGradient,
  isSingular,
  lineAngle,
  nudge,
  railJacobian,
  railPoints,
  rotatingColumn,
  speedRange,
  tip,
  uphill,
  velocity,
} from './jacobians-math.js';
import { armPoints } from './lib/arm.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createLoop } from './lib/loop.js';
import { createPlot } from './lib/plot.js';
import { createStage } from './lib/stage.js';
import { add, clamp, degrees, distance, norm, normalize, radians, scale, sub } from './lib/vec.js';

const [blue, orange, green] = colors.series;
const RAIL = '#c3c8d0';
const LINK = '#b9c1cd';
const angleOf = ([x, y]) => Math.atan2(y, x);
const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

const parts = (id) => {
  const demo = document.getElementById(id);
  return {
    demo,
    form: demo.querySelector('form'),
    canvas: demo.querySelector('canvas'),
    table: demo.querySelector('table'),
    goal: demo.querySelector('.goal'),
    slot: (name) => demo.querySelector(`[data-slot="${name}"]`),
  };
};

/** An arrow with its name just past the tip. */
function namedArrow(stage, from, vector, name, color, style = {}) {
  if (norm(vector) * stage.scale < 2) return;
  const to = add(from, vector);
  stage.arrow(from, to, { stroke: color, width: 3.5, ...style });
  const [x, y] = scale(normalize(vector), 13);
  stage.text(to, name, { color, weight: 600, size: 13, offset: [x, -y] });
}

// One joint and one point.
{
  const { form, canvas, table } = parts('one-joint-demo');
  const JOINT = [0, 0];
  const START = [2, 1];
  const ARROW = 0.5; // meters drawn per m/s
  let point = START;
  const sliding = () => controls.values.type === 'sliding';
  const controls = bindControls(form, (_, name) => {
    if (!name) point = START;
    update();
  });
  const motion = () => (sliding() ? [1, 0] : rotatingColumn(JOINT, point));
  const stage = createStage(canvas, {
    bounds: [-3, 3, -2.2, 2.2],
    handles: [
      {
        position: () => point,
        move: (next) => {
          point = next;
          update();
        },
      },
    ],
    draw() {
      stage.grid(1);
      if (sliding()) {
        stage.line(
          [
            [-2.8, 0],
            [2.8, 0],
          ],
          { stroke: RAIL, width: 10 },
        );
        stage.polygon(
          [
            [-0.25, -0.15],
            [0.25, -0.15],
            [0.25, 0.15],
            [-0.25, 0.15],
          ],
          {
            fill: '#fff',
            stroke: colors.ink,
          },
        );
      } else {
        stage.disc(JOINT, norm(point), {
          fill: undefined,
          stroke: RAIL,
          dash: [3, 6],
          width: 1.5,
        });
      }
      stage.line([JOINT, point], { stroke: LINK, width: 9 });
      stage.circle(JOINT, 7, { fill: colors.surface, stroke: colors.ink });
      stage.text(JOINT, 'joint', { offset: [0, 24], size: 13 });
      stage.arrow(point, add(point, scale(motion(), ARROW)), { stroke: blue, width: 4 });
    },
  });
  function update() {
    fillTable(table, [sub(point, JOINT), motion()]);
    stage.redraw();
  }
  update();
}

// Joint speeds in, gripper velocity out.
{
  const { demo, form, canvas, table } = parts('speeds-demo');
  const START = [-0.5, radians(65), radians(-75)];
  const LOWER = [-1.2, radians(30), radians(-150)];
  const UPPER = [1.2, radians(150), radians(150)];
  const ARROW = 1; // meters drawn per m/s
  const NAMES = ['slide', 'shoulder', 'elbow'];
  const button = demo.querySelector('[data-play]');
  let positions = START;
  let trail = [];

  const speeds = () => NAMES.map((name) => controls.values[name]);
  const controls = bindControls(form, (_, name) => {
    if (!name) {
      loop.pause();
      positions = START;
      trail = [];
    }
    update();
  });
  const loop = createLoop(demo, (dt) => {
    const next = positions.map((value, i) => value + speeds()[i] * dt);
    // Stop at the end of any joint's range.
    if (next.some((value, i) => value < LOWER[i] || value > UPPER[i])) loop.pause();
    else {
      if (trail.length === 0) trail.push(railPoints(positions).at(-1));
      positions = next;
      trail.push(railPoints(positions).at(-1));
      if (trail.length > 600) trail.shift();
    }
    update();
  });
  button.addEventListener('click', () => {
    if (loop.playing) loop.pause();
    else loop.play();
    update();
  });

  const stage = createStage(canvas, {
    bounds: [-2.2, 2.2, -0.6, 2],
    draw() {
      stage.grid(0.5);
      stage.line(
        [
          [-1.4, 0],
          [1.4, 0],
        ],
        { stroke: RAIL, width: 12 },
      );
      const points = railPoints(positions);
      if (trail.length > 1) stage.line(trail, { stroke: colors.soft, dash: [2, 5], width: 1.5 });
      stage.arm(points, { color: LINK, width: 11 });
      // Tip to tail, so that the arrows add up to the total.
      let from = points.at(-1);
      railJacobian(positions).forEach((column, i) => {
        const part = scale(column, speeds()[i] * ARROW);
        namedArrow(stage, from, part, String(i + 1), colors.series[i]);
        from = add(from, part);
      });
      const total = scale(velocity(railJacobian(positions), speeds()), ARROW);
      stage.arrow(points.at(-1), add(points.at(-1), total), {
        stroke: colors.ink,
        width: 2,
        dash: [6, 5],
      });
    },
  });
  function update() {
    button.textContent = loop.playing ? 'Pause' : 'Move';
    const columns = railJacobian(positions);
    const total = velocity(columns, speeds());
    fillTable(table, [
      [...columns.map(([x]) => x), total[0]],
      [...columns.map(([, y]) => y), total[1]],
    ]);
    stage.redraw();
  }
  update();
}

// The slope of a curve from two points on it.
{
  const { form, canvas, slot } = parts('slope-demo');
  const controls = bindControls(form, update);
  const height = Math.sin;
  const around = () => {
    const { angle, step, central } = controls.values;
    const a = central ? angle - step : angle;
    const b = angle + step;
    return { a, b, slope: (height(b) - height(a)) / (b - a) };
  };
  const stage = createStage(canvas, {
    bounds: [-1.3, 3.6, -1.35, 1.65],
    draw() {
      stage.grid(1);
      const { angle } = controls.values;
      const { a, b, slope } = around();
      const line = (x, y, m) => [
        [x - 6, y - 6 * m],
        [x + 6, y + 6 * m],
      ];
      stage.line(
        Array.from({ length: 100 }, (_, i) => [-1.3 + i * 0.05, height(-1.3 + i * 0.05)]),
        { stroke: colors.ink, width: 2.5 },
      );
      stage.line(line(angle, height(angle), Math.cos(angle)), { stroke: green, width: 2 });
      stage.line(line(a, height(a), slope), { stroke: orange, dash: [7, 5], width: 2 });
      for (const x of [a, b]) stage.circle([x, height(x)], 6, { fill: orange });
      stage.circle([angle, height(angle)], 6, { fill: colors.surface, stroke: green, width: 3 });
      stage.text([3.5, -1.2], 'joint angle (rad)', {
        align: 'right',
        color: colors.soft,
        size: 13,
      });
      stage.text([-1.2, 1.5], 'height of the tip (m)', {
        align: 'left',
        color: colors.soft,
        size: 13,
      });
    },
  });
  function update() {
    const { slope } = around();
    const exact = Math.cos(controls.values.angle);
    slot('slopes').textContent =
      `Exact slope ${fixed(exact, 3)}, from two points ${fixed(slope, 3)}, ` +
      `error ${fixed(Math.abs(slope - exact), 3)}.`;
    stage.redraw();
  }
  update();
}

// The main demo: exact arrows, finite differences, and a singularity to find.
{
  const { form, canvas, table, goal, slot } = parts('singularity-demo');
  const ARROW = 0.5;
  const LIMIT = 150; // degrees, for the elbow
  const angles = () => [radians(controls.values.shoulder), radians(controls.values.elbow)];
  const controls = bindControls(form, update);

  const stage = createStage(canvas, {
    bounds: [-2.7, 2.7, -2.5, 2.5],
    handles: [
      {
        position: () => armPoints(angles(), LENGTHS)[1],
        move: (next) => {
          controls.set({ shoulder: Math.round(degrees(angleOf(next))) });
          update();
        },
      },
      {
        position: () => tip(angles()),
        move: (next) => {
          const [shoulder] = angles();
          const [, joint] = armPoints(angles(), LENGTHS);
          const elbow = degrees(wrap(angleOf(sub(next, joint)) - shoulder));
          controls.set({ elbow: Math.round(clamp(elbow, -LIMIT, LIMIT)) });
          update();
        },
      },
    ],
    draw() {
      stage.grid(1);
      const points = armPoints(angles(), LENGTHS);
      const end = points.at(-1);
      const columns = exactJacobian(angles());
      if (controls.values.reach) {
        const outline = Array.from({ length: 72 }, (_, i) => {
          const turn = (i / 72) * 2 * Math.PI;
          return add(end, scale(velocity(columns, [Math.cos(turn), Math.sin(turn)]), ARROW));
        });
        stage.polygon(outline, { fill: '#f2a600', alpha: 0.18 });
        stage.polygon(outline, { fill: undefined, stroke: '#b57c00', width: 1.5 });
      }
      stage.arm(points, { color: LINK, width: 12 });
      columns.forEach((column, i) => {
        namedArrow(stage, end, scale(column, ARROW), String(i + 1), colors.series[i], { width: 5 });
      });
      if (controls.values.compare) {
        columns.forEach((_, i) => {
          const column = differenceColumn(tip, angles(), i, 10 ** controls.values.power);
          stage.arrow(end, add(end, scale(column, ARROW)), {
            stroke: colors.ink,
            width: 1.75,
            dash: [5, 4],
          });
        });
      }
    },
  });

  const plot = createPlot(slot('plot'), {
    title: 'Error against step size',
    xLabel: 'step size in rad, as a power of ten',
    yLabel: 'largest error in m/rad, as a power of ten',
  });
  const POWERS = Array.from({ length: 137 }, (_, i) => -17 + i / 8);
  const errorCurve = (central) =>
    POWERS.map((power) => [
      power,
      Math.log10(Math.max(differenceError(angles(), 10 ** power, central), 1e-16)),
    ]);

  function update() {
    const { power } = controls.values;
    const columns = exactJacobian(angles());
    const rows = columns.map((column, i) => {
      const estimate = differenceColumn(tip, angles(), i, 10 ** power);
      return [
        `(${column.map((value) => fixed(value)).join(', ')})`,
        `(${estimate.map((value) => fixed(value)).join(', ')})`,
        // A minus sign, unlike a hyphen, doesn't let the line break.
        distance(column, estimate).toExponential(1).replace('-', '−'),
      ];
    });
    fillTable(table, rows);
    plot.render({
      series: [
        { name: 'one-sided', color: blue, points: errorCurve(false) },
        { name: 'central', color: orange, dash: [7, 4], points: errorCurve(true) },
      ],
      x: [-17, 0],
      y: [-16, 1],
      cursor: power,
    });
    const angle = lineAngle(...columns);
    const { slowest } = speedRange(columns);
    const reached = isSingular(columns);
    setGoal(
      goal,
      reached,
      `the arrows are ${fixed(angle, 1)}° from lining up. In its slowest direction the gripper ` +
        `moves at ${fixed(slowest)} m/s.`,
    );
    stage.redraw();
  }
  update();
}

// The gap to an obstacle, and which joints open it.
{
  const { demo, form, canvas, table, slot } = parts('gap-demo');
  const ARM = [1, 0.9, 0.7];
  const LINK_RADIUS = 0.08;
  const OBSTACLE = { center: [1.95, -0.35], radius: 0.35 };
  const ARROW = 0.45;
  const NUDGE = radians(5);
  const NAMES = ['shoulder', 'elbow', 'wrist'];
  let center = OBSTACLE.center;
  const obstacle = () => ({ ...OBSTACLE, center });
  const angles = () => NAMES.map((name) => radians(controls.values[name]));
  const measure = (q) => gap(armPoints(q, ARM), LINK_RADIUS, obstacle());

  const controls = bindControls(form, (_, name) => {
    if (!name) center = OBSTACLE.center;
    update();
  });
  demo.querySelector('[data-uphill]').addEventListener('click', () => {
    const q = angles();
    const step = uphill(gapGradient(armPoints(q, ARM), measure(q)), NUDGE);
    controls.set(Object.fromEntries(NAMES.map((name, i) => [name, degrees(q[i] + step[i])])));
    update();
  });

  const stage = createStage(canvas, {
    bounds: [-0.9, 3.1, -1.9, 1.9],
    handles: [
      {
        position: () => center,
        move: (next) => {
          center = next;
          update();
        },
      },
    ],
    draw() {
      stage.grid(1);
      const points = armPoints(angles(), ARM);
      const nearest = measure(angles());
      stage.disc(center, OBSTACLE.radius, { alpha: 0.75 });
      stage.arm(points, { color: LINK, width: 2 * LINK_RADIUS * stage.scale });
      const surface = add(center, scale(nearest.normal, OBSTACLE.radius));
      const skin = sub(nearest.point, scale(nearest.normal, LINK_RADIUS));
      stage.line([surface, skin], { stroke: colors.bad, width: 3 });
      // The direction away from the obstacle.
      stage.line([nearest.point, add(nearest.point, scale(nearest.normal, 1.1))], {
        stroke: colors.bad,
        dash: [3, 5],
        width: 1.5,
      });
      points.slice(0, nearest.link + 1).forEach((joint, i) => {
        const column = scale(rotatingColumn(joint, nearest.point), ARROW);
        namedArrow(stage, nearest.point, column, String(i + 1), colors.series[i]);
      });
      points.slice(0, -1).forEach((joint, i) => {
        stage.text(joint, String(i + 1), { offset: [-14, -14], size: 13 });
      });
      stage.circle(nearest.point, 5, { fill: colors.bad });
    },
  });
  function update() {
    const q = angles();
    const now = measure(q);
    const gradient = gapGradient(armPoints(q, ARM), now);
    slot('gap').textContent =
      now.value >= 0
        ? `Gap: ${fixed(now.value * 100, 1)} cm`
        : `Overlap: ${fixed(-now.value * 100, 1)} cm`;
    fillTable(
      table,
      gradient.map((rate, i) => [
        rate,
        fixed(rate * NUDGE * 100, 1),
        fixed((measure(nudge(q, i, NUDGE)).value - now.value) * 100, 1),
      ]),
    );
    stage.redraw();
  }
  update();
}
