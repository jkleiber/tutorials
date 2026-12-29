import './site.js';
import 'katex/dist/katex.min.css';
import {
  ARM,
  MOTION,
  advance,
  ballChecks,
  compare,
  contactIntervals,
  fastestPoint,
  gapAt,
  pointVelocities,
  poseAt,
  reach,
  speedBounds,
} from './continuous-collision-math.js';
import { armPoints } from './lib/arm.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createLoop } from './lib/loop.js';
import { createPlot } from './lib/plot.js';
import { createStage } from './lib/stage.js';
import { add, clamp, cross, dot, radians, scale, sub } from './lib/vec.js';

const [COLOR_ARM, COLOR_SAMPLES, COLOR_ADVANCE] = colors.series;
const cell = (root, name) => root.querySelector(`[data-value="${name}"]`);
const cm = (meters, digits = 1) => `${(meters * 100).toFixed(digits)} cm`;
const seconds = (value) => `${value.toFixed(2)} s`;

/** The arm at its real thickness. */
function drawArm(stage, angles, { color = COLOR_ARM, alpha = 1, joints = true } = {}) {
  const points = armPoints(angles, ARM.lengths);
  stage.line(points, { stroke: color, width: 2 * ARM.radius * stage.scale, alpha });
  if (!joints) return;
  for (const point of points.slice(0, -1)) {
    stage.circle(point, Math.max(3, ARM.radius * stage.scale * 0.55), {
      fill: colors.surface,
      stroke: colors.ink,
      width: 1.5,
      alpha,
    });
  }
}

// The pole is thinner than a handle, so its handle floats above it, like a flag.
const FLAG = [0, 0.17];

function drawPole(stage, pole) {
  stage.line([pole.center, add(pole.center, FLAG)], { stroke: colors.soft, width: 1.5 });
  stage.disc(pole.center, pole.radius, { fill: colors.accent });
  const left = pole.center[0] > 0.9;
  stage.text(add(pole.center, FLAG), 'pole', {
    size: 13,
    weight: 600,
    align: left ? 'right' : 'left',
    offset: [left ? -15 : 15, 0],
  });
}

const poleHandle = (pole, moved) => ({
  position: () => add(pole.center, FLAG),
  move: (point) => {
    const [x, y] = sub(point, FLAG);
    pole.center = [clamp(x, -1.1, 1.1), clamp(y, -0.1, 1.2)];
    moved();
  },
});

// A ball that jumps over a wall.
{
  const demo = document.querySelector('#tunnel-demo');
  const RADIUS = 2; // cm
  const [FROM, TO] = [-26, 26];
  const START = 3;
  let wall = START;
  let position = null; // of the ball while playing
  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) wall = START;
    stop();
  });
  const playButton = demo.querySelector('[data-play]');
  const checks = () => {
    const { speed, interval, thickness } = controls.values;
    // m/s times ms, in cm.
    const step = (speed * interval) / 10;
    const reachSum = RADIUS + thickness / 2;
    return { step, list: ballChecks({ from: FROM, to: TO, step, wall, reachSum }) };
  };
  const stage = createStage(demo.querySelector('canvas'), {
    bounds: [-30, 30, -11, 11],
    handles: [
      {
        position: () => [wall, 0],
        move: ([x]) => {
          wall = clamp(x, -15, 20);
          stop();
        },
      },
    ],
    draw(s) {
      const { thickness } = controls.values;
      s.line(
        [
          [FROM, 0],
          [TO, 0],
        ],
        { stroke: colors.soft, width: 1, dash: [3, 5] },
      );
      s.polygon([
        [wall - thickness / 2, -8],
        [wall + thickness / 2, -8],
        [wall + thickness / 2, 8],
        [wall - thickness / 2, 8],
      ]);
      const shown = checks().list.filter(({ x }) => position === null || x <= position);
      for (const { x, touching } of shown) {
        s.disc([x, 0], RADIUS, { fill: touching ? colors.bad : COLOR_ARM, alpha: 0.3 });
        s.disc([x, 0], RADIUS, {
          fill: undefined,
          stroke: touching ? colors.bad : COLOR_ARM,
          width: touching ? 4 : 2,
        });
      }
      if (position !== null) s.disc([position, 0], RADIUS, { fill: COLOR_ARM });
      s.text([wall, 9.5], 'wall', { size: 13, weight: 600 });
    },
  });
  const loop = createLoop(demo, (dt) => {
    position += dt * 16;
    if (position > TO) return stop();
    stage.redraw();
  });
  playButton.addEventListener('click', () => {
    if (loop.playing) return stop();
    position = FROM;
    playButton.textContent = 'Stop';
    loop.play();
  });
  function stop() {
    loop.pause();
    position = null;
    playButton.textContent = 'Play in slow motion';
    update();
  }
  function update() {
    const { thickness } = controls.values;
    const { step, list } = checks();
    const both = 2 * RADIUS + thickness;
    cell(demo, 'step').textContent = `${step.toFixed(1)} cm`;
    cell(demo, 'both').textContent = `${both.toFixed(1)} cm`;
    cell(demo, 'result').textContent = list.some(({ touching }) => touching)
      ? 'One of them touches the wall'
      : 'All clear, but the ball went through the wall';
    cell(demo, 'possible').textContent =
      step > both ? 'Yes, if it stands in the wrong place' : 'No, the steps are small enough';
    stage.redraw();
  }
  update();
}

// The speed of the fastest point, against its bound.
{
  const demo = document.querySelector('#speed-demo');
  const START = [radians(35), radians(75)];
  let angles = START;
  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) angles = START;
    update();
  });
  const rates = () => [controls.values.shoulder, controls.values.elbow];
  const headingOf = (from, to) => Math.atan2(to[1] - from[1], to[0] - from[0]);
  const stage = createStage(demo.querySelector('canvas'), {
    bounds: [-1.35, 1.35, -1.25, 1.25],
    handles: [
      {
        position: () => armPoints(angles, ARM.lengths)[1],
        move: (point) => {
          angles = [headingOf([0, 0], point), angles[1]];
          update();
        },
      },
      {
        position: () => armPoints(angles, ARM.lengths)[2],
        move: (point) => {
          const elbow = armPoints(angles, ARM.lengths)[1];
          const link = sub(elbow, [0, 0]);
          const out = sub(point, elbow);
          angles = [angles[0], Math.atan2(cross(link, out), dot(link, out))];
          update();
        },
      },
    ],
    draw(s) {
      const points = armPoints(angles, ARM.lengths);
      s.disc([0, 0], reach(0, 1), {
        fill: undefined,
        stroke: colors.soft,
        width: 1.5,
        dash: [6, 5],
      });
      s.disc(points[1], reach(1, 1), {
        fill: undefined,
        stroke: colors.soft,
        width: 1.5,
        dash: [2, 4],
      });
      drawArm(s, angles);
      pointVelocities(angles, rates()).forEach((velocity, i) => {
        s.arrow(points[i + 1], add(points[i + 1], scale(velocity, 0.16)), {
          stroke: colors.accent,
          width: 3,
        });
      });
      const base = angles[0] > 0 ? 24 : -24;
      s.text([0, 0], 'shoulder', { size: 13, offset: [0, base] });
    },
  });
  function update() {
    const [shoulder, elbow] = rates().map(Math.abs);
    const bound = speedBounds(rates())[1];
    const fastest = fastestPoint(angles, rates());
    cell(demo, 'shoulder').textContent =
      `${shoulder.toFixed(1)} rad/s × ${reach(0, 1).toFixed(2)} m = ${(shoulder * reach(0, 1)).toFixed(2)} m/s`;
    cell(demo, 'elbow').textContent =
      `${elbow.toFixed(1)} rad/s × ${reach(1, 1).toFixed(2)} m = ${(elbow * reach(1, 1)).toFixed(2)} m/s`;
    cell(demo, 'bound').textContent = `${bound.toFixed(2)} m/s`;
    cell(demo, 'fastest').textContent =
      `${fastest.toFixed(2)} m/s` +
      (bound > 0 ? ` (${Math.round((fastest / bound) * 100)}% of the bound)` : '');
    stage.redraw();
  }
  update();
}

const ARM_BOUNDS = [-1.17, 1.17, -0.25, 1.5];

// Conservative advancement, one check at a time.
{
  const demo = document.querySelector('#advance-demo');
  const START = [0, 1.16];
  const pole = { center: START, radius: 0.02 };
  let shown = 1; // checks made so far
  let result;
  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) pole.center = START;
    restart();
  });
  const nextButton = demo.querySelector('[data-next]');
  const endButton = demo.querySelector('[data-end]');
  const stage = createStage(demo.querySelector('canvas'), {
    bounds: ARM_BOUNDS,
    handles: [poleHandle(pole, restart)],
    draw(s) {
      result.checks
        .slice(0, shown - 1)
        .forEach(({ time }) => drawArm(s, poseAt(MOTION, time), { alpha: 0.12, joints: false }));
      const { time, gap } = result.checks[shown - 1];
      s.disc(pole.center, pole.radius + Math.max(gap, 0), {
        fill: undefined,
        stroke: colors.good,
        width: 2,
        dash: [6, 5],
      });
      drawArm(s, poseAt(MOTION, time));
      drawPole(s, pole);
    },
  });
  const plot = createPlot(demo.querySelector('[data-plot]'), {
    title: 'Gap between the arm and the pole',
    xLabel: 'time (s)',
    yLabel: 'cm',
  });

  function restart() {
    result = advance(MOTION, pole, { trust: controls.values.trust });
    shown = 1;
    update();
  }
  function update() {
    const checks = result.checks.slice(0, shown);
    const { time, gap, safe } = checks.at(-1);
    const done = shown === result.checks.length;
    nextButton.disabled = endButton.disabled = done;
    const saw = checks.flatMap((check) => [
      [check.time, check.gap * 100],
      [check.time + check.safe, 0],
    ]);
    const curve = Array.from({ length: 201 }, (_, i) => {
      const t = (i / 200) * MOTION.duration;
      return [t, gapAt(MOTION, pole, t) * 100];
    });
    plot.render({
      series: [
        { name: 'Real gap', points: curve },
        { name: 'Smallest it could be', points: saw, dash: [6, 3] },
      ],
      x: [0, MOTION.duration],
      limits: [{ value: 0, label: 'contact' }],
    });
    cell(demo, 'checks').textContent = `${shown}, at ${seconds(time)}`;
    cell(demo, 'gap').textContent = cm(gap);
    let next = `Nothing can happen for ${safe.toFixed(3)} s`;
    if (done && result.hit) next = 'Stop: contact found';
    else if (done) {
      next = contactIntervals(MOTION, pole).length
        ? 'Reported clear, but the arm did hit the pole!'
        : 'Done: the whole motion is clear';
    }
    cell(demo, 'next').textContent = next;
    stage.redraw();
  }
  nextButton.addEventListener('click', () => {
    shown = Math.min(shown + 1, result.checks.length);
    update();
  });
  endButton.addEventListener('click', () => {
    shown = result.checks.length;
    update();
  });
  restart();
}

// The main demo: even samples against conservative advancement.
{
  const demo = document.querySelector('#compare-demo');
  const START = [0, 0.95];
  const SLOWDOWN = 4;
  const pole = { center: START, radius: 0.02 };
  const goal = demo.querySelector('.goal');
  const playButton = demo.querySelector('[data-play]');
  let result;
  let time = 0;
  const finished = () => time >= MOTION.duration;

  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (name === 'show') return stage.redraw();
    if (!name) pole.center = START;
    restart();
  });

  const stage = createStage(demo.querySelector('[data-scene]'), {
    bounds: ARM_BOUNDS,
    handles: [poleHandle(pole, restart)],
    draw(s) {
      const samples = controls.values.show === 'samples';
      const made = result.advancement.checks.filter((check) => check.time <= time);
      for (const check of samples ? result.samples : made) {
        drawArm(s, poseAt(MOTION, check.time), {
          color: samples ? COLOR_SAMPLES : COLOR_ADVANCE,
          alpha: 0.3,
          joints: false,
        });
      }
      const touching = gapAt(MOTION, pole, time) <= 0;
      drawArm(s, poseAt(MOTION, time), { color: touching ? colors.bad : COLOR_ARM });
      drawPole(s, pole);
      if (touching) {
        s.text([0, -0.16], 'The arm is touching the pole', { color: colors.bad, weight: 600 });
      }
    },
  });

  // Time runs from left to right, with one row for each method.
  const timeline = createStage(demo.querySelector('[data-timeline]'), {
    bounds: [0, 100, 0, 42],
    draw(s) {
      const x = (t) => 4 + (92 * t) / MOTION.duration;
      const row = (y, name, checks, color, isHit) => {
        const made = checks.filter((check) => check.time <= time + 1e-9);
        s.text([5, y + 8], `${name}: ${made.length} ${made.length === 1 ? 'check' : 'checks'}`, {
          align: 'left',
          size: 14,
          weight: 600,
        });
        s.line(
          [
            [x(0), y],
            [x(MOTION.duration), y],
          ],
          { stroke: colors.soft, width: 1 },
        );
        for (const check of made) {
          s.line(
            [
              [x(check.time), y - 3],
              [x(check.time), y + 3],
            ],
            { stroke: color, width: 3 },
          );
          if (isHit(check)) {
            s.circle([x(check.time), y], 8, { stroke: colors.bad, width: 3 });
          }
        }
      };
      if (finished()) {
        for (const [from, to] of result.contacts) {
          const [left, right] = [x(from), Math.max(x(to), x(from) + 0.6)];
          s.polygon(
            [
              [left, 7],
              [right, 7],
              [right, 36],
              [left, 36],
            ],
            { fill: colors.bad, alpha: 0.18 },
          );
        }
      }
      row(29, 'Even samples', result.samples, COLOR_SAMPLES, ({ gap }) => gap <= 0);
      const last = result.advancement.checks.at(-1);
      row(
        11,
        'Conservative advancement',
        result.advancement.checks,
        COLOR_ADVANCE,
        (check) => result.advancement.hit && check === last,
      );
      s.line(
        [
          [x(time), 5],
          [x(time), 38],
        ],
        { width: 1.5 },
      );
      s.text([4, 3], '0 s', { size: 12, color: colors.soft });
      s.text([96, 3], `${MOTION.duration} s`, { size: 12, color: colors.soft });
    },
  });

  const loop = createLoop(demo, (dt) => {
    time = Math.min(time + dt / SLOWDOWN, MOTION.duration);
    if (finished()) loop.pause();
    update();
  });
  playButton.addEventListener('click', () => {
    if (loop.playing) loop.pause();
    else {
      if (finished()) time = 0;
      loop.play();
    }
    update();
  });

  function restart() {
    pole.radius = controls.values.radius / 100;
    result = compare(MOTION, pole, controls.values.count);
    time = 0;
    loop.pause();
    update();
  }

  function report() {
    const { samples, sampleHit, advancement, contacts, needed, tunnelled } = result;
    if (!finished()) {
      return sampleHit
        ? 'one of the even samples touches the pole. Drag the pole to a place between them.'
        : 'every even sample is clear. Does the arm really miss the pole? Press Play.';
    }
    const count = advancement.checks.length;
    if (tunnelled) {
      return `all ${samples.length} even samples missed a real contact. Conservative advancement caught it with ${count} checks. Even samples would need ${needed} to be sure.`;
    }
    if (contacts.length > 0) return 'the even samples caught this one. Try another pole position.';
    return advancement.hit
      ? 'the arm passed within 1 mm of the pole, which counts as too close, but it did not touch.'
      : `the arm really missed the pole, and ${count} checks proved it. Try another position.`;
  }

  function update() {
    setGoal(goal, finished() && result.tunnelled, report());
    playButton.textContent = loop.playing ? 'Pause' : finished() ? 'Play again' : 'Play';
    stage.redraw();
    timeline.redraw();
  }
  restart();
}
