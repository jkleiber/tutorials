import './site.js';
import 'katex/dist/katex.min.css';
import { armPoints } from './lib/arm.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createPlot } from './lib/plot.js';
import { createStage } from './lib/stage.js';
import { radians } from './lib/vec.js';
import {
  curve,
  moveTime,
  rampedPush,
  rockStack,
  sample,
  sCurve,
  stack,
  stretch,
  tippingAcceleration,
  trapezoid,
} from './motion-profiles-math.js';
import { createPlayer } from './play-time.js';

const [blue, orange, , amber] = colors.series;
const RAIL = 2.5; // m
const CARRIAGE = { width: 0.36, height: 0.1 };
const TIP = tippingAcceleration(stack);

function drawRail(stage, distance) {
  stage.line(
    [
      [0, -0.02],
      [RAIL, -0.02],
    ],
    { stroke: colors.obstacle, width: 4 },
  );
  for (const [x, label] of [
    [0, 'A'],
    [distance, 'B'],
  ]) {
    stage.line(
      [
        [x, -0.06],
        [x, 0.02],
      ],
      { stroke: colors.accent, width: 3 },
    );
    stage.text([x, -0.06], label, { offset: [0, 13], weight: 600, color: colors.accent });
  }
}

function drawCarriage(stage, x) {
  const half = CARRIAGE.width / 2;
  stage.polygon(
    [
      [x - half, 0.03],
      [x + half, 0.03],
      [x + half, CARRIAGE.height],
      [x - half, CARRIAGE.height],
    ],
    { fill: colors.ink },
  );
  for (const side of [-0.6, 0.6]) {
    stage.disc([x + side * half, 0.025], 0.035, { fill: colors.soft });
  }
}

/** Blocks leaning by `lean` (1 is the tipping point), or `fallen` from 0 to 1, about `x`. */
function drawStack(stage, x, lean, fallen = 0, side = -1) {
  const size = stack.height / stack.blocks;
  const half = stack.width / 2;
  const angle = side * -fallen * (Math.PI / 2);
  const pivot = [x + side * half, CARRIAGE.height * (1 - fallen)];
  const place = ([dx, dy]) => {
    const px = dx - side * half;
    return [
      pivot[0] + px * Math.cos(angle) - dy * Math.sin(angle),
      pivot[1] + px * Math.sin(angle) + dy * Math.cos(angle),
    ];
  };
  for (let i = 0; i < stack.blocks; i++) {
    const shift = (y) => lean * half * (y / stack.height) ** 1.5;
    const [low, high] = [i * size, (i + 1) * size];
    stage.polygon(
      [
        [shift(low) - half, low],
        [shift(low) + half, low],
        [shift(high) + half, high],
        [shift(high) - half, high],
      ].map(place),
      { fill: i % 2 ? amber : orange, stroke: colors.surface, width: 1.5 },
    );
  }
}

// Each curve is the slope of the one before.
{
  const section = document.querySelector('#slopes-demo');
  const profile = sCurve(2, 1.25, 2, 5);
  const keys = [
    ['x', 'Position', 'm', 'v'],
    ['v', 'Velocity', 'm/s', 'a'],
    ['a', 'Acceleration', 'm/s²', 'j'],
    ['j', 'Jerk', 'm/s³', null],
  ];
  const plots = keys.map(([key, title, yLabel]) =>
    createPlot(section.querySelector(`[data-plot="${key}"]`), {
      title,
      yLabel,
      xLabel: 'Time (s)',
      height: 170,
    }),
  );
  const curves = keys.map(([key]) => curve(profile, key));

  function show(time) {
    const now = sample(profile, time);
    controls.set({ time });
    keys.forEach(([key, title, , slope], i) => {
      const series = [{ name: title, points: curves[i], color: blue }];
      if (slope) {
        const reach = 0.25;
        series.push({
          name: 'Tangent',
          color: orange,
          dash: [7, 4],
          points: [
            [time - reach, now[key] - now[slope] * reach],
            [time, now[key]],
            [time + reach, now[key] + now[slope] * reach],
          ],
        });
      }
      const y = { x: [-0.2, 2.2], v: [-0.2, 1.5], a: [-2.6, 2.6], j: [-6, 6] }[key];
      plots[i].render({ series, x: [0, profile.time], y, cursor: time });
    });
    readout.textContent =
      `At ${time.toFixed(2)} s: position ${now.x.toFixed(2)} m, velocity ${now.v.toFixed(2)} m/s, ` +
      `acceleration ${now.a.toFixed(2)} m/s², jerk ${now.j.toFixed(1)} m/s³.`;
  }

  const readout = section.querySelector('[data-readout]');
  const controls = bindControls(section.querySelector('form'), ({ time }) => player.seek(time));
  section.querySelector('[name=time]').max = profile.time.toFixed(2);
  const player = createPlayer(section, { duration: () => profile.time, show });
  show(controls.values.time);
  player.seek(controls.values.time);
}

// Triangle or trapezoid.
{
  const section = document.querySelector('#shape-demo');
  const speed = createPlot(section.querySelector('[data-plot="speed"]'), {
    title: 'Speed during the move',
    xLabel: 'Time (s)',
    yLabel: 'm/s',
  });
  const times = createPlot(section.querySelector('[data-plot="times"]'), {
    title: 'Shortest move time',
    xLabel: 'Distance (m)',
    yLabel: 's',
  });
  const readout = section.querySelector('[data-readout]');

  function update({ distance, topSpeed, acceleration }) {
    const profile = trapezoid(distance, topSpeed, acceleration);
    const change = topSpeed ** 2 / acceleration;
    speed.render({
      series: [{ name: 'Speed', points: curve(profile, 'v') }],
      limits: [{ value: topSpeed, label: 'Top speed' }],
      x: [0, 6],
      y: [0, 2.4],
    });
    const span = (from, to) =>
      Array.from({ length: 41 }, (_, i) => {
        const d = from + ((to - from) * i) / 40;
        return [d, moveTime(Math.max(d, 1e-9), topSpeed, acceleration)];
      });
    const series = [{ name: 'Triangle', points: span(0, Math.min(change, 4)) }];
    if (change < 4) series.push({ name: 'Trapezoid', points: span(change, 4), dash: [8, 4] });
    times.render({ series, x: [0, 4], y: [0, 6], cursor: distance });
    readout.textContent =
      `${profile.triangle ? 'Triangle' : 'Trapezoid'}: ${profile.time.toFixed(2)} s, ` +
      `reaching ${profile.peak.toFixed(2)} m/s. The shape changes at a distance of ` +
      `${change.toFixed(2)} m.`;
  }
  const controls = bindControls(section.querySelector('form'), update);
  update(controls.values);
}

// One push, applied suddenly or gently.
{
  const section = document.querySelector('#push-demo');
  const HOLD = 1.2;
  const plot = createPlot(section.querySelector('[data-plot="push"]'), {
    title: 'Acceleration',
    xLabel: 'Time (s)',
    yLabel: 'm/s²',
  });
  const readout = section.querySelector('[data-readout]');
  let run;
  const stage = createStage(section.querySelector('canvas'), {
    bounds: [-0.55, 0.55, -0.1, 0.85],
    draw(stage) {
      const felt = run.points[Math.min(Math.round(player.time / run.dt), run.points.length - 1)][1];
      drawCarriage(stage, 0);
      drawStack(stage, 0, -felt / TIP);
      const { a } = sample(run.profile, Math.min(player.time, HOLD - 1e-6));
      stage.arrow([0.2, 0.06], [0.2 + a * 0.12, 0.06], { stroke: blue });
    },
  });
  function show(time) {
    plot.render({
      series: [
        { name: 'Carriage', points: curve(run.profile, 'a').slice(0, -1) },
        {
          name: 'Felt by the stack',
          points: run.points.filter(([t]) => t <= HOLD),
          dash: [7, 3],
        },
      ],
      limits: [{ value: TIP, label: 'Falls above this' }],
      x: [0, HOLD],
      y: [0, 3.6],
      cursor: time,
    });
    stage.redraw();
  }
  function update({ ramp }) {
    const profile = rampedPush(1.8, ramp, HOLD);
    run = { ...rockStack(profile, stack, 0), profile };
    readout.textContent =
      `The carriage never passes 1.80 m/s², but the stack feels up to ${run.peak.toFixed(2)} m/s²` +
      `${run.fallTime === null ? '.' : ', which is enough to topple it.'}`;
  }
  const controls = bindControls(section.querySelector('form'), (values) => {
    update(values);
    player.seek();
  });
  update(controls.values);
  const player = createPlayer(section, { duration: () => HOLD, show });
  show(0);
}

// The main demo.
{
  const TARGET = 2.15; // s
  const DISTANCE = 2; // m
  const SETTLE = 1; // s
  const FALL = 0.45; // s

  const section = document.querySelector('#carriage-demo');
  const form = section.querySelector('form');
  const plots = Object.fromEntries(
    [
      ['x', 'Position', 'm'],
      ['v', 'Velocity', 'm/s'],
      ['a', 'Acceleration', 'm/s²'],
    ].map(([key, title, yLabel]) => [
      key,
      createPlot(section.querySelector(`[data-plot="${key}"]`), {
        title,
        xLabel: 'Time (s)',
        yLabel,
        height: key === 'a' ? 220 : 170,
      }),
    ]),
  );
  const readout = section.querySelector('[data-readout]');
  const goal = section.querySelector('.goal');
  let profile;
  let run;
  let finished = false;

  const stage = createStage(section.querySelector('canvas'), {
    bounds: [-0.75, 2.75, -0.32, 0.8],
    draw(stage) {
      const { time } = player;
      drawRail(stage, controls.values.distance);
      const { x } = sample(profile, time);
      drawCarriage(stage, x);
      const at = (t) => run.points[Math.min(Math.round(t / run.dt), run.points.length - 1)][1];
      if (run.fallTime !== null && time > run.fallTime) {
        const fallen = Math.min((time - run.fallTime) / FALL, 1) ** 2;
        const side = -Math.sign(at(run.fallTime));
        const start = sample(profile, run.fallTime).x;
        drawStack(stage, start, 0, fallen, side);
        stage.text([start, 0.72], 'Fell', { color: colors.bad, weight: 600 });
      } else drawStack(stage, x, -at(time) / TIP);
    },
  });

  function show(time) {
    const x = [0, profile.time + SETTLE];
    const extended = (key) => [...curve(profile, key), [x[1], sample(profile, profile.time)[key]]];
    plots.x.render({ series: [{ name: 'Position', points: extended('x') }], x, cursor: time });
    plots.v.render({
      series: [{ name: 'Velocity', points: extended('v') }],
      x,
      limits: [{ value: controls.values.topSpeed, label: 'Top speed' }],
      cursor: time,
    });
    plots.a.render({
      series: [
        { name: 'Carriage', points: extended('a') },
        { name: 'Felt by the stack', points: run.points, dash: [7, 3] },
      ],
      limits: [{ value: TIP, label: 'Falls outside these lines' }, { value: -TIP }],
      x,
      cursor: time,
    });
    if (time >= x[1]) finished = true;
    report();
    stage.redraw();
  }

  function report() {
    const farEnough = controls.values.distance >= DISTANCE;
    const quick = profile.time < TARGET;
    const stands = run.fallTime === null;
    if (!finished) {
      return setGoal(
        goal,
        false,
        `press Play to test a move of ${DISTANCE} m or more in under ${TARGET} s.`,
      );
    }
    const took = `the move took ${profile.time.toFixed(2)} s`;
    let message;
    if (!stands) message = `the stack fell after ${run.fallTime.toFixed(2)} s.`;
    else if (!farEnough) message = `the stack stood, but move it at least ${DISTANCE} m.`;
    else if (!quick) message = `the stack stood, but ${took}. Get under ${TARGET} s.`;
    else message = `${took} and the stack is still standing.`;
    setGoal(goal, stands && farEnough && quick, message);
  }

  function update({ distance, topSpeed, acceleration, jerk, smooth }) {
    form.elements.jerk.disabled = !smooth;
    profile = smooth
      ? sCurve(distance, topSpeed, acceleration, jerk)
      : trapezoid(distance, topSpeed, acceleration);
    run = rockStack(profile, stack, SETTLE);
    finished = false;
    const change = smooth ? null : topSpeed ** 2 / acceleration;
    readout.textContent =
      `${profile.triangle ? 'Never reaches top speed' : 'Reaches top speed'}, so the speed plot is ` +
      `a ${smooth ? 'rounded ' : ''}${profile.triangle ? 'triangle' : 'trapezoid'}. Move time ` +
      `${profile.time.toFixed(2)} s.` +
      (smooth ? '' : ` It changes shape at ${change.toFixed(2)} m.`);
  }

  const controls = bindControls(form, (values) => {
    update(values);
    player.seek();
  });
  update(controls.values);
  const player = createPlayer(section, { duration: () => profile.time + SETTLE, show });
  show(0);
}

// Several joints, one motion.
{
  const section = document.querySelector('#joints-demo');
  const START = [radians(150), radians(-120)];
  const LENGTHS = [1, 0.8];
  const plot = createPlot(section.querySelector('[data-plot="joints"]'), {
    title: 'Joint speed',
    xLabel: 'Time (s)',
    yLabel: 'rad/s',
  });
  const readout = section.querySelector('[data-readout]');
  let profiles;
  let duration;
  let path;
  const pose = (time) =>
    armPoints(
      profiles.map((profile, i) => START[i] - (i ? -1 : 1) * sample(profile, time).x),
      LENGTHS,
    );
  const stage = createStage(section.querySelector('canvas'), {
    bounds: [-1.7, 2, -0.5, 1.9],
    draw(stage) {
      stage.line(path, { stroke: colors.accent, dash: [5, 5], width: 2 });
      stage.arm(pose(duration), { alpha: 0.2 });
      stage.arm(pose(player.time));
      stage.text([0, 0], 'Shoulder', { offset: [0, 22] });
    },
  });
  function show(time) {
    plot.render({
      series: ['Shoulder', 'Elbow'].map((name, i) => ({
        name,
        points: [...curve(profiles[i], 'v'), [duration, 0]],
        dash: i ? [8, 4] : undefined,
      })),
      x: [0, duration],
      y: [0, 2.2],
      cursor: time,
    });
    stage.redraw();
  }
  function update({ shoulder, elbow, match }) {
    const own = [trapezoid(radians(shoulder), 1.5, 2), trapezoid(radians(elbow), 2, 4)];
    duration = Math.max(...own.map(({ time }) => time));
    profiles = match ? own.map((profile) => stretch(profile, duration)) : own;
    path = Array.from({ length: 81 }, (_, i) => pose((duration * i) / 80).at(-1));
    const slowest = own[0].time >= own[1].time ? 'shoulder' : 'elbow';
    readout.textContent =
      `On its own limits the shoulder needs ${own[0].time.toFixed(2)} s and the elbow ` +
      `${own[1].time.toFixed(2)} s. The ${slowest} sets the time.`;
  }
  const controls = bindControls(section.querySelector('form'), (values) => {
    update(values);
    player.seek();
  });
  update(controls.values);
  const player = createPlayer(section, { duration: () => duration, show });
  show(0);
}
