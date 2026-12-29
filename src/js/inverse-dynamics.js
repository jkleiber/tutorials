import './site.js';
import 'katex/dist/katex.min.css';
import { armPoints } from './lib/arm.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createPlot } from './lib/plot.js';
import { createStage } from './lib/stage.js';
import { add, clamp, lerp, norm, normalize, radians, scale, sub } from './lib/vec.js';
import {
  demo,
  demoLinks,
  GRAVITY,
  inverseDynamics,
  moveTorques,
  smoothMove,
  speedTorques,
} from './inverse-dynamics-math.js';
import { createPlayer } from './play-time.js';

const [blue, orange, green] = colors.series;
const signed = (value, digits = 1) => {
  const text = Math.abs(value).toFixed(digits);
  return Number(text) === 0 ? text : (value < 0 ? '−' : '+') + text;
};

/** A curved arrow round `center`, `radius` CSS pixels out, turning the way `value` does. */
function drawTurn(stage, center, radius, value, color) {
  if (Math.abs(value) < 0.02) return;
  const side = Math.sign(value);
  const size = 0.7 + clamp(Math.abs(value), 0, 1) * 3.6;
  const from = Math.PI / 2 - (side * size) / 2;
  const point = (angle, r = radius) =>
    add(center, scale([Math.cos(angle), Math.sin(angle)], r / stage.scale));
  const end = from + side * size;
  const neck = end - (side * 11) / radius;
  stage.line(
    Array.from({ length: 25 }, (_, i) => point(from + ((neck - from) * i) / 24)),
    { stroke: color, width: 3 },
  );
  stage.polygon([point(end), point(neck, radius - 6), point(neck, radius + 6)], { fill: color });
}

// Torque: force times lever arm.
{
  const section = document.querySelector('#lever-demo');
  const START = [0.7, 0.35];
  let weight = [...START];
  const readout = section.querySelector('[data-readout]');
  const stage = createStage(section.querySelector('canvas'), {
    bounds: [-1.15, 1.15, -0.85, 1],
    handles: [
      {
        position: () => weight,
        move(point) {
          const length = norm(point);
          weight = scale(length > 0.05 ? normalize(point) : [1, 0], clamp(length, 0.2, 0.9));
          update();
        },
      },
    ],
    draw(stage) {
      const { mass } = controls.values;
      const torque = mass * GRAVITY * weight[0];
      stage.line(
        [
          [0, 0.95],
          [0, -0.8],
        ],
        { stroke: colors.obstacle, width: 1.5, dash: [4, 5] },
      );
      stage.line(
        [
          [weight[0], 0.95],
          [weight[0], -0.8],
        ],
        { stroke: colors.obstacle, width: 1.5, dash: [4, 5] },
      );
      stage.line([[0, 0], weight], { stroke: blue, width: 10 });
      stage.circle([0, 0], 7, { fill: colors.surface, stroke: colors.ink });
      stage.arrow(weight, [weight[0], weight[1] - mass * 0.09], { stroke: orange, width: 3.5 });
      const low = -0.7;
      stage.line(
        [
          [0, low],
          [weight[0], low],
        ],
        { stroke: colors.accent, width: 4 },
      );
      stage.text([weight[0] / 2, low], `${Math.abs(weight[0]).toFixed(2)} m`, {
        offset: [0, -14],
        color: colors.accent,
        weight: 600,
      });
      drawTurn(stage, [0, 0], 30, torque / 45, green);
    },
  });
  function update() {
    const force = controls.values.mass * GRAVITY;
    readout.textContent =
      `Weight ${force.toFixed(1)} N, lever arm ${Math.abs(weight[0]).toFixed(2)} m. ` +
      `The motor must hold with ${signed(force * weight[0])} N·m.`;
    stage.redraw();
  }
  const controls = bindControls(section.querySelector('form'), (_, name) => {
    if (!name) weight = [...START];
    update();
  });
  update();
}

// Centre of mass: where the beam balances.
{
  const section = document.querySelector('#balance-demo');
  const BEAM = 1; // kg, 1 m long, middle at 0
  let pivot = 0;
  const readout = section.querySelector('[data-readout]');
  const comOf = ({ left, right }) => (right * 0.45 - left * 0.45) / (left + right + BEAM);
  const stage = createStage(section.querySelector('canvas'), {
    bounds: [-0.65, 0.65, -0.3, 0.45],
    handles: [
      {
        position: () => [pivot, -0.1],
        move([x]) {
          pivot = clamp(x, -0.45, 0.45);
          update();
        },
      },
    ],
    draw(stage) {
      const { left, right } = controls.values;
      const offset = comOf(controls.values) - pivot;
      const tilt = -Math.atan(offset * 4) * 0.35;
      const on = (x, y) => [
        pivot + (x - pivot) * Math.cos(tilt) - y * Math.sin(tilt),
        (x - pivot) * Math.sin(tilt) + y * Math.cos(tilt),
      ];
      stage.polygon([
        [pivot, 0],
        [pivot - 0.06, -0.12],
        [pivot + 0.06, -0.12],
      ]);
      stage.line([on(-0.5, 0.01), on(0.5, 0.01)], { stroke: blue, width: 8 });
      for (const [x, mass] of [
        [-0.45, left],
        [0.45, right],
      ]) {
        const half = 0.035 + mass * 0.008;
        stage.polygon(
          [
            on(x - half, 0.02),
            on(x + half, 0.02),
            on(x + half, 0.02 + half * 2),
            on(x - half, 0.02 + half * 2),
          ],
          { fill: orange },
        );
        stage.text(on(x, 0.02 + half * 2), `${mass.toFixed(1)} kg`, { offset: [0, -13] });
      }
      const com = on(comOf(controls.values), 0.01);
      stage.circle(com, 6, { fill: colors.ink, stroke: colors.surface });
      stage.text(com, 'Centre of mass', { offset: [0, -20], size: 13 });
    },
  });
  function update() {
    const offset = comOf(controls.values) - pivot;
    readout.textContent =
      Math.abs(offset) < 0.012
        ? 'Balanced: the support is under the centre of mass.'
        : `It tips to the ${offset > 0 ? 'right' : 'left'}: the centre of mass is ` +
          `${(Math.abs(offset) * 100).toFixed(0)} cm away from the support.`;
    stage.redraw();
  }
  const controls = bindControls(section.querySelector('form'), (_, name) => {
    if (!name) pivot = 0;
    update();
  });
  update();
}

// Moment of inertia: the same push on two bars.
{
  const section = document.querySelector('#inertia-demo');
  const DURATION = 2; // s
  const TORQUE = 0.3; // N*m
  const BAR = 0.02; // kg m^2
  const MASS = 1; // kg at each end
  const readout = section.querySelector('[data-readout]');
  const inertia = (radius) => BAR + 2 * MASS * radius ** 2;
  const plot = createPlot(section.querySelector('[data-plot="turn"]'), {
    title: 'Angle turned',
    xLabel: 'Time (s)',
    yLabel: 'turns',
  });
  const bars = () => [
    ['Near', controls.values.near],
    ['Far', controls.values.far],
  ];
  const turns = (radius, time) => (TORQUE * time ** 2) / (2 * inertia(radius)) / (2 * Math.PI);
  const stage = createStage(section.querySelector('canvas'), {
    bounds: [-1.15, 1.15, -0.62, 0.62],
    draw(stage) {
      bars().forEach(([name, radius], i) => {
        const center = [i ? 0.58 : -0.58, 0.05];
        const angle = turns(radius, player.time) * 2 * Math.PI;
        const arm = [Math.cos(angle), Math.sin(angle)];
        stage.disc(center, 0.52, { fill: undefined, stroke: colors.grid, width: 2 });
        stage.line([add(center, scale(arm, -0.5)), add(center, scale(arm, 0.5))], {
          stroke: colors.series[i],
          width: 6,
        });
        for (const side of [-1, 1])
          stage.disc(add(center, scale(arm, side * radius)), 0.07, { fill: colors.ink });
        stage.circle(center, 5, { fill: colors.surface, stroke: colors.ink });
        stage.text([center[0], -0.55], name, { weight: 600 });
      });
    },
  });
  function show(time) {
    plot.render({
      series: bars().map(([name, radius], i) => ({
        name,
        dash: i ? [8, 4] : undefined,
        points: Array.from({ length: 41 }, (_, k) => {
          const t = (DURATION * k) / 40;
          return [t, turns(radius, t)];
        }),
      })),
      x: [0, DURATION],
      cursor: time,
    });
    stage.redraw();
  }
  function update() {
    const [near, far] = bars().map(([, radius]) => inertia(radius));
    readout.textContent =
      `Moments of inertia: ${near.toFixed(3)} and ${far.toFixed(3)} kg·m². With the same torque, ` +
      `the far one speeds up ${(far / near).toFixed(1)} times as slowly.`;
  }
  const controls = bindControls(section.querySelector('form'), () => {
    update();
    player.seek();
  });
  update();
  const player = createPlayer(section, { duration: () => DURATION, show });
  show(0);
}

// Forces that come from speed, seen from above.
{
  const section = document.querySelector('#speed-demo');
  const DURATION = 2; // s
  const links = [
    { length: 0.5, mass: 1, com: 0.25, inertia: 0.02 },
    { length: 0.45, mass: 1.5, com: 0.3, inertia: 0.02 },
  ];
  const cells = section.querySelectorAll('td');
  const anglesAt = (time) => {
    const { elbow, shoulderSpeed, elbowSpeed } = controls.values;
    return [0.4 + shoulderSpeed * time, radians(elbow) + elbowSpeed * time];
  };
  const stage = createStage(section.querySelector('canvas'), {
    bounds: [-1.05, 1.05, -1.05, 1.05],
    draw(stage) {
      const angles = anglesAt(player.time);
      const { shoulderSpeed, elbowSpeed } = controls.values;
      const points = armPoints(
        angles,
        links.map(({ length }) => length),
      );
      const { steps } = inverseDynamics(links, angles, [shoulderSpeed, elbowSpeed], [0, 0], 0);
      const com = lerp(points[1], points[2], links[1].com / links[1].length);
      stage.disc([0, 0], norm(com), {
        fill: undefined,
        stroke: colors.obstacle,
        width: 1.5,
        dash: [4, 5],
      });
      stage.arm(points);
      stage.arrow(com, add(com, scale(steps[1].force, 0.02)), { stroke: orange, width: 3.5 });
      stage.circle(com, 6, { fill: colors.ink, stroke: colors.surface });
    },
  });
  function show(time) {
    const { shoulderSpeed, elbowSpeed } = controls.values;
    const { centripetal, coriolis } = speedTorques(links, anglesAt(time)[1], [
      shoulderSpeed,
      elbowSpeed,
    ]);
    [...centripetal, ...coriolis, ...centripetal.map((value, i) => value + coriolis[i])].forEach(
      (value, i) => (cells[i].textContent = signed(value, 2)),
    );
    stage.redraw();
  }
  const controls = bindControls(section.querySelector('form'), () => player.seek());
  const player = createPlayer(section, { duration: () => DURATION, show });
  show(0);
}

// Newton-Euler, one step at a time.
{
  const section = document.querySelector('#passes-demo');
  const links = [
    { length: 0.5, mass: 2, com: 0.25, inertia: (2 * 0.5 ** 2) / 12 },
    { length: 0.45, mass: 1.5, com: 0.225, inertia: (1.5 * 0.45 ** 2) / 12 },
  ];
  const START = [0.5, 0.6];
  const SPEEDS = [1.5, 1];
  const ACCELERATIONS = [4, 3];
  let angles = [...START];
  let step = 0;
  const explanations = [
    'Start at the base. Pretend it accelerates upwards at 9.81 m/s². The arm then feels pressed down exactly as it does under gravity.',
    'Outwards to the upper arm. Add the shoulder’s speed and acceleration to the base’s. That gives the acceleration of its centre of mass.',
    'Outwards to the forearm. It inherits the motion of the elbow, and the elbow joint adds its own.',
    'Force on each link: mass times the acceleration of its centre of mass.',
    'Inwards to the elbow. It carries only the forearm: the leverage of the forearm’s force, plus what it takes to turn it.',
    'Inwards to the shoulder. It carries the upper arm and everything the elbow passes on. Both torques are now known.',
  ];
  const text = section.querySelector('[data-step]');
  const rows = [...section.querySelectorAll('tbody tr')].map((row) => row.querySelectorAll('td'));
  const [back, next] = ['[data-back]', '[data-next]'].map((name) => section.querySelector(name));
  const lengths = links.map(({ length }) => length);
  const solve = () => inverseDynamics(links, angles, SPEEDS, ACCELERATIONS);
  const pointAngle = ([x, y]) => Math.atan2(y, x);
  const stage = createStage(section.querySelector('canvas'), {
    bounds: [-1.05, 1.15, -0.8, 1.3],
    handles: [
      {
        position: () => armPoints(angles, lengths)[1],
        move(point) {
          angles = [pointAngle(point), angles[1]];
          update();
        },
      },
      {
        position: () => armPoints(angles, lengths)[2],
        move(point) {
          angles = [angles[0], pointAngle(sub(point, armPoints(angles, lengths)[1])) - angles[0]];
          update();
        },
      },
    ],
    draw(stage) {
      const points = armPoints(angles, lengths);
      const { steps, torques } = solve();
      stage.polygon(
        [
          [-0.12, -0.16],
          [0.12, -0.16],
          [0.06, 0],
          [-0.06, 0],
        ],
        { fill: colors.obstacle },
      );
      stage.arm(points);
      const coms = links.map(({ com, length }, i) => lerp(points[i], points[i + 1], com / length));
      coms.forEach((com) => stage.circle(com, 5, { fill: colors.ink, stroke: colors.surface }));
      if (step <= 2) {
        stage.arrow([-0.2, -0.16], [-0.2, -0.16 + GRAVITY * 0.025], { stroke: green });
        for (let i = 0; i < step; i++) {
          stage.arrow(coms[i], add(coms[i], scale(steps[i].accelerationOfCom, 0.025)), {
            stroke: green,
          });
        }
      } else {
        coms.forEach((com, i) =>
          stage.arrow(com, add(com, scale(steps[i].force, 0.015)), { stroke: orange }),
        );
      }
      if (step >= 4) drawTurn(stage, points[1], 24, torques[1] / 20, colors.accent);
      if (step >= 5) drawTurn(stage, points[0], 24, torques[0] / 40, colors.accent);
    },
  });
  function update() {
    const { steps, torques } = solve();
    text.textContent = `Step ${step + 1} of ${explanations.length}. ${explanations[step]}`;
    back.disabled = step === 0;
    next.disabled = step === explanations.length - 1;
    const [acceleration, force, torque] = rows;
    links.forEach((_, i) => {
      acceleration[i].textContent = step > i ? norm(steps[i].accelerationOfCom).toFixed(1) : '?';
      force[i].textContent = step >= 3 ? norm(steps[i].force).toFixed(1) : '?';
      torque[i].textContent = step >= 5 - i ? signed(torques[i]) : '?';
    });
    stage.redraw();
  }
  const move = (by) => () => {
    step += by;
    update();
  };
  back.addEventListener('click', move(-1));
  next.addEventListener('click', move(1));
  bindControls(section.querySelector('form'), () => {
    angles = [...START];
    step = 0;
    update();
  });
  update();
}

// The main demo.
{
  const section = document.querySelector('#arm-demo');
  const goal = section.querySelector('.goal');
  const lengths = [demo.upper.length, demo.forearm.length];
  const JOINTS = ['Shoulder', 'Elbow'];
  const plots = JOINTS.map((name, i) =>
    createPlot(section.querySelector(`[data-plot="${name.toLowerCase()}"]`), {
      title: `${name} torque`,
      xLabel: 'Time (s)',
      yLabel: 'N·m',
      height: 240,
    }),
  );
  const cells = [...section.querySelectorAll('tbody tr')].map((row) => row.querySelectorAll('td'));
  let move;
  const pose = (time) =>
    armPoints(smoothMove(demo.start, demo.end, controls.values.duration, time).angles, lengths);
  const stage = createStage(section.querySelector('canvas'), {
    bounds: [-0.75, 1.1, -1, 0.95],
    draw(stage) {
      const { duration, position, weight } = controls.values;
      const path = Array.from({ length: 61 }, (_, i) => pose((duration * i) / 60).at(-1));
      stage.line(path, { stroke: colors.accent, dash: [5, 5] });
      const end = pose(duration);
      stage.arm(end, { alpha: 0.2 });
      stage.text(end.at(-1), 'Goal', { offset: [0, -18], color: colors.accent, weight: 600 });
      const points = pose(player.time);
      stage.arm(points);
      const held = lerp(points[1], points[2], position / lengths[1]);
      stage.circle(held, 9 + weight * 2.5, { fill: orange, stroke: colors.surface });
      const { total } = at(player.time);
      points.slice(0, 2).forEach((point, i) => {
        const over = Math.abs(total[i]) > demo.limits[i];
        drawTurn(stage, point, 26, total[i] / demo.limits[i] / 1.5, over ? colors.bad : green);
      });
    },
  });
  const at = (time) =>
    move.samples[Math.round((time / controls.values.duration) * (move.samples.length - 1))];

  function show(time) {
    const now = at(time);
    const { duration } = controls.values;
    plots.forEach((plot, joint) => {
      const line = (name, key, style) => ({
        name,
        points: move.samples.map((sample) => [sample.time, sample[key][joint]]),
        ...style,
      });
      const limit = demo.limits[joint];
      const reach = Math.max(limit, move.peaks[joint]) * 1.15;
      plot.render({
        series: [
          line('Total', 'total', { color: colors.ink }),
          line('Gravity', 'gravity', { color: blue, dash: [9, 4] }),
          line('Acceleration', 'acceleration', { color: orange, dash: [4, 4] }),
          line('Speed', 'speed', { color: green, dash: [10, 3, 2, 3] }),
        ],
        limits: [{ value: limit, label: 'Limit' }, { value: -limit }],
        x: [0, duration],
        y: [-reach, reach],
        cursor: time,
      });
    });
    ['gravity', 'acceleration', 'speed', 'total'].forEach((key, row) =>
      cells[row].forEach((cell, joint) => (cell.textContent = signed(now[key][joint]))),
    );
    stage.redraw();
  }

  function report() {
    const { duration, weight } = controls.values;
    const over = JOINTS.findIndex((_, i) => move.peaks[i] > demo.limits[i]);
    const time = `${duration.toFixed(2)} s`;
    let message;
    if (over >= 0) {
      message =
        `the ${JOINTS[over].toLowerCase()} needs ${move.peaks[over].toFixed(1)} N·m, ` +
        `more than its ${demo.limits[over]} N·m.`;
    } else if (weight < demo.weight) message = `carry at least ${demo.weight} kg.`;
    else if (duration > demo.target) {
      message = `both joints are within their limits, but ${time} is too slow. Aim for ${demo.target} s.`;
    } else message = `${time}, with both joints inside their limits.`;
    setGoal(goal, over < 0 && weight >= demo.weight && duration <= demo.target, message);
  }

  function update({ weight, position, duration }) {
    move = moveTorques(demoLinks(weight, position), demo.start, demo.end, duration);
    report();
  }
  const controls = bindControls(section.querySelector('form'), (values) => {
    update(values);
    player.seek();
  });
  update(controls.values);
  const player = createPlayer(section, { duration: () => controls.values.duration, show });
  show(0);
}
