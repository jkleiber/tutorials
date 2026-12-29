import 'katex/dist/katex.min.css';
import './site.js';
import {
  apply,
  applyInverse,
  compose,
  inverse,
  multiplyVector,
  poseFromSteps,
  poseMatrix,
  rotationMatrix,
  rpyToMatrix,
} from './coordinate-frames-math.js';
import { coordinates, drawFrame, fillTable, fixed, showMatrix } from './frame-view.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createLoop } from './lib/loop.js';
import { createStage } from './lib/stage.js';
import { clamp, degrees, distance, norm, radians, rotate, sub } from './lib/vec.js';

const [blue, orange, green] = colors.series;
const WORLD = { angle: 0, position: [0, 0] };
const angleOf = ([x, y]) => Math.atan2(y, x);

/** Whole degrees between -180 and 180. */
const wrapDegrees = (angle) => {
  const deg = Math.round(degrees(angle)) % 360;
  return deg > 180 ? deg - 360 : deg < -180 ? deg + 360 : deg;
};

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

/** The two steps along a frame's axes that lead from its origin to a point. */
function drawReading(stage, pose, point, color) {
  const [x, y] = applyInverse(pose, point);
  const corner = apply(pose, [x, 0]);
  stage.line([pose.position, corner], { stroke: color, dash: [2, 6], width: 3 });
  stage.line([corner, point], { stroke: color, dash: [2, 6], width: 3 });
  const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  // Labels go on the outside of the corner, clear of the lines.
  const outside = (dx, dy) => {
    const [ox, oy] = rotate([dx * 18, dy * 14], pose.angle);
    return { color, weight: 600, offset: [ox, -oy] };
  };
  stage.text(middle(pose.position, corner), fixed(x, 1), outside(0, y < 0 ? 1 : -1));
  stage.text(middle(corner, point), fixed(y, 1), outside(x < 0 ? -1 : 1, 0));
}

// One point read in two frames.
{
  const { form, canvas, table } = parts('readings-demo');
  const START = [5.5, 4];
  let point = START;
  const frameB = () => ({ angle: radians(controls.values.angle), position: [3.5, 1] });

  const controls = bindControls(form, (_, name) => {
    if (!name) point = START;
    update();
  });
  const stage = createStage(canvas, {
    bounds: [-1, 7, -1, 5],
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
      if (controls.values.steps) {
        drawReading(stage, WORLD, point, blue);
        drawReading(stage, frameB(), point, orange);
      }
      drawFrame(stage, WORLD, { name: 'A', color: blue });
      drawFrame(stage, frameB(), { name: 'B', color: orange });
    },
  });
  function update() {
    fillTable(table, [point, applyInverse(frameB(), point)]);
    stage.redraw();
  }
  update();
}

// The columns of a rotation matrix.
{
  const { form, canvas, table, slot } = parts('rotation-demo');
  const POINT = [1.25, 0.5];
  const angle = () => radians(controls.values.angle);
  const controls = bindControls(form, update);
  const stage = createStage(canvas, {
    bounds: [-1.7, 1.7, -1.55, 1.55],
    handles: [
      {
        position: () => rotate([1, 0], angle()),
        move: (next) => {
          controls.set({ angle: wrapDegrees(angleOf(next)) });
          update();
        },
      },
    ],
    draw() {
      stage.grid(0.5);
      stage.disc([0, 0], 1, { fill: undefined, stroke: '#c3c8d0', width: 1.5 });
      const x = rotate([1, 0], angle());
      const y = rotate([0, 1], angle());
      for (const [tip, color] of [
        [x, blue],
        [y, orange],
      ]) {
        stage.line([[tip[0], 0], tip], { stroke: color, dash: [3, 5], width: 1.5 });
        stage.line([[0, tip[1]], tip], { stroke: color, dash: [3, 5], width: 1.5 });
        stage.arrow([0, 0], tip, { stroke: color, width: 3.5 });
      }
      stage.text(rotate([1.2, 0], angle()), 'x', { color: blue, weight: 600 });
      stage.text(rotate([0, 1.15], angle()), 'y', { color: orange, weight: 600 });
      const p = rotate(POINT, angle());
      stage.line([[0, 0], p], { stroke: green, width: 1.5 });
      stage.circle(p, 6, { fill: green });
      stage.text(p, 'p', { color: green, offset: [12, -10], weight: 600 });
    },
  });
  function update() {
    showMatrix(slot('matrix'), rotationMatrix(angle()));
    fillTable(table, [POINT, rotate(POINT, angle())]);
    stage.redraw();
  }
  update();
}

/** Plays the slider called `progress` from its start to its end. */
function playProgress(demo, controls, update, seconds) {
  const button = demo.querySelector('[data-play]');
  const slider = demo.querySelector('[name="progress"]');
  const max = Number(slider.max);
  const show = () => (button.textContent = loop.playing ? 'Pause' : 'Play the steps');
  const loop = createLoop(demo, (dt) => {
    const next = controls.values.progress + (dt * max) / seconds;
    controls.set({ progress: Math.min(next, max) });
    if (next >= max) loop.pause();
    show();
    update();
  });
  button.addEventListener('click', () => {
    if (loop.playing) loop.pause();
    else {
      if (controls.values.progress >= max) controls.set({ progress: 0 });
      loop.play();
    }
    show();
    update();
  });
  return () => {
    loop.pause();
    show();
  };
}

// Turning then moving, against moving then turning.
{
  const { demo, form, canvas, table, slot } = parts('order-demo');
  const BODY = [
    [-0.4, -0.35],
    [0.3, -0.35],
    [0.65, 0],
    [0.3, 0.35],
    [-0.4, 0.35],
  ];
  const controls = bindControls(form, (_, name) => {
    if (!name || name === 'progress') stop();
    update();
  });
  const stop = playProgress(demo, controls, update, 4);

  /** The pose part-way through the two steps. */
  function poseAt(progress, moveFirst) {
    const first = clamp(progress, 0, 1);
    const second = clamp(progress - 1, 0, 1);
    const [turned, moved] = moveFirst ? [second, first] : [first, second];
    const angle = radians(controls.values.angle) * turned;
    return poseFromSteps(angle, [controls.values.distance * moved, 0], moveFirst);
  }

  const stage = createStage(canvas, {
    bounds: [-1.3, 5.2, -1.2, 5],
    draw() {
      stage.grid(1);
      drawFrame(stage, WORLD, { color: colors.soft, length: 1.2 });
      for (const [moveFirst, color, name, side] of [
        [false, blue, 'turn, then move', 1],
        [true, orange, 'move, then turn', -1],
      ]) {
        const trail = [];
        for (let t = 0; t <= controls.values.progress + 1e-9; t += 0.05) {
          trail.push(poseAt(t, moveFirst).position);
        }
        stage.line(trail, { stroke: color, dash: moveFirst ? [8, 6] : [2, 6], width: 2.5 });
        const pose = poseAt(controls.values.progress, moveFirst);
        stage.polygon(
          BODY.map((corner) => apply(pose, corner)),
          { fill: color, alpha: 0.35 },
        );
        stage.polygon(
          BODY.map((corner) => apply(pose, corner)),
          { fill: undefined, stroke: color, dash: moveFirst ? [8, 5] : [] },
        );
        stage.circle(pose.position, 4, { fill: color });
        const offset = [0, side * (0.8 * stage.scale + 6)];
        stage.text(pose.position, name, { color, offset, weight: 600 });
      }
    },
  });
  function update() {
    const { progress } = controls.values;
    slot('step').textContent =
      progress === 0
        ? 'Both start at the origin.'
        : progress <= 1
          ? 'Step 1: blue turns on the spot. Orange moves along x.'
          : 'Step 2: blue moves along x. Orange turns about the origin, which swings it round.';
    fillTable(
      table,
      [false, true].map((moveFirst) => poseAt(progress, moveFirst).position),
    );
    stage.redraw();
  }
  update();
}

// World, robot and camera frames in a chain.
{
  const { form, canvas, table } = parts('chain-demo');
  const START = { robot: [2, 1.5], ball: [5.5, 4] };
  let robotAt = START.robot;
  let ball = START.ball; // in the world frame

  const robot = () => ({ angle: radians(controls.values.heading), position: robotAt });
  const cameraOnRobot = () => ({ angle: radians(controls.values.pan), position: [0.7, 0] });
  const camera = () => compose(robot(), cameraOnRobot());

  /** Runs a change, and carries the ball along with the camera when it is attached. */
  function moving(change, attached = controls.values.attached) {
    const seen = applyInverse(previousCamera, ball);
    change();
    if (attached) ball = apply(camera(), seen);
    update();
  }

  const controls = bindControls(form, (_, name) => {
    if (name) return moving(() => {});
    robotAt = START.robot;
    ball = START.ball;
    update();
  });
  let previousCamera = camera();

  const stage = createStage(canvas, {
    bounds: [-0.8, 8, -0.8, 6],
    handles: [
      { position: () => robotAt, move: (next) => moving(() => (robotAt = next)) },
      {
        position: () => ball,
        move: (next) => {
          ball = next;
          update();
        },
      },
    ],
    draw() {
      stage.grid(1);
      const lens = camera();
      stage.polygon([lens.position, apply(lens, [9, 3.3]), apply(lens, [9, -3.3])], {
        fill: green,
        alpha: 0.1,
      });
      const body = [
        [-0.9, -0.6],
        [0.9, -0.6],
        [0.9, 0.6],
        [-0.9, 0.6],
      ].map((corner) => apply(robot(), corner));
      stage.polygon(body, { fill: orange, alpha: 0.18 });
      stage.polygon(body, { fill: undefined, stroke: orange, width: 1.5 });
      stage.line([[0, 0], robotAt], { stroke: colors.soft, dash: [4, 5], width: 1.5 });
      stage.line([lens.position, ball], { stroke: green, dash: [4, 5], width: 1.5 });
      drawFrame(stage, WORLD, { color: blue, name: 'world', nameOffset: [26, 14] });
      drawFrame(stage, robot(), { color: orange, name: 'robot', nameOffset: [0, 30] });
      drawFrame(stage, lens, { color: green, name: 'camera', nameOffset: [0, -28] });
      stage.disc(ball, 0.32, { fill: '#f2a600', alpha: 0.6 });
      stage.text(ball, 'ball', { offset: [0, -28], weight: 600 });
    },
  });
  function update() {
    previousCamera = camera();
    fillTable(table, [applyInverse(camera(), ball), applyInverse(robot(), ball), ball]);
    stage.redraw();
  }
  update();
}

// The main demo: place frame B so that the point reads (0, 0) in it.
{
  const { form, canvas, table, goal, slot } = parts('frames-demo');
  const POINT = [1.5, 1]; // in A
  const AXIS = 1.3;
  const TOLERANCE = 0.1;
  const START = { angle: radians(20), position: [-2.6, -1.2] };
  let frameA = START;

  const moveFirst = () => controls.values.order === 'move-first';
  const frameB = () => {
    const { x, y, angle } = controls.values;
    return poseFromSteps(radians(angle), [x, y], moveFirst());
  };
  const controls = bindControls(form, (_, name) => {
    if (!name) frameA = START;
    update();
  });

  const stage = createStage(canvas, {
    bounds: [-5, 5, -4, 4],
    handles: [
      {
        position: () => frameA.position,
        move: (position) => {
          frameA = { ...frameA, position };
          update();
        },
      },
      {
        position: () => apply(frameA, [AXIS, 0]),
        move: (next) => {
          frameA = { ...frameA, angle: angleOf(sub(next, frameA.position)) };
          update();
        },
      },
      {
        position: () => frameB().position,
        move: (next) => {
          const [x, y] = moveFirst() ? rotate(next, -frameB().angle) : next;
          controls.set({ x, y });
          update();
        },
      },
      {
        position: () => apply(frameB(), [AXIS, 0]),
        move: (next) => {
          // When the move comes first, a turn swings all of B about the world's origin.
          const { x, y } = controls.values;
          const angle = moveFirst()
            ? angleOf(next) - angleOf([x + AXIS, y])
            : angleOf(sub(next, frameB().position));
          controls.set({ angle: wrapDegrees(angle) });
          update();
        },
      },
    ],
    draw() {
      stage.grid(1);
      drawFrame(stage, WORLD, {
        color: colors.obstacle,
        length: 0.8,
        name: 'world',
        nameOffset: [28, 16],
      });
      const point = apply(frameA, POINT);
      const b = frameB();
      if (moveFirst()) {
        const radius = norm(b.position);
        stage.disc([0, 0], radius, { fill: undefined, stroke: orange, dash: [2, 7], width: 1.5 });
      }
      stage.line([frameA.position, point], { stroke: blue, width: 1.5 });
      stage.line([b.position, point], { stroke: orange, dash: [5, 6], width: 1.5 });
      stage.circle(point, 7, { fill: colors.ink });
      drawFrame(stage, frameA, { color: blue, name: 'A', length: AXIS, nameOffset: [-16, 16] });
      drawFrame(stage, b, { color: orange, name: 'B', length: AXIS, nameOffset: [-16, 16] });
      stage.text(point, 'point', { offset: [0, -20], weight: 600 });
    },
  });
  function update() {
    const world = apply(frameA, POINT);
    const reading = applyInverse(frameB(), world);
    fillTable(table, [POINT, world, reading]);
    showMatrix(slot('pose'), poseMatrix(frameB()));
    showMatrix(slot('relative'), poseMatrix(compose(inverse(frameB()), frameA)));
    const reached = distance(reading, [0, 0]) <= TOLERANCE;
    const text = `the point reads ${coordinates(reading)} in B`;
    setGoal(
      goal,
      reached,
      reached ? `${text}. Now turn B. Does the reading stay?` : `${text}. Aim for (0, 0).`,
    );
    stage.redraw();
  }
  update();
}

// Roll, pitch and yaw of a box, drawn with a fixed parallel projection.
{
  const { demo, form, canvas, slot } = parts('rpy-demo');
  const AZIMUTH = radians(-55);
  const ELEVATION = radians(28);
  const [ca, sa, ce, se] = [
    Math.cos(AZIMUTH),
    Math.sin(AZIMUTH),
    Math.cos(ELEVATION),
    Math.sin(ELEVATION),
  ];
  // Rows: right, up and towards the viewer.
  const view = [
    [-sa, ca, 0],
    [-se * ca, -se * sa, ce],
    [ce * ca, ce * sa, se],
  ];
  const HALF = [1.1, 0.7, 0.28];
  const FACES = [0, 1, 2].flatMap((axis) =>
    [1, -1].map((sign) => {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      const corners = [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ].map(([su, sv]) => {
        const corner = [];
        corner[axis] = sign * HALF[axis];
        corner[u] = su * HALF[u];
        corner[v] = sv * HALF[v];
        return corner;
      });
      const normal = [0, 0, 0];
      normal[axis] = sign;
      return { corners, normal, front: axis === 0 && sign === 1 };
    }),
  );

  const controls = bindControls(form, (_, name) => {
    if (!name || name === 'progress') stop();
    update();
  });
  const stop = playProgress(demo, controls, update, 5);
  const matrix = () => {
    const { roll, pitch, yaw, progress } = controls.values;
    return rpyToMatrix(
      radians(roll) * clamp(progress, 0, 1),
      radians(pitch) * clamp(progress - 1, 0, 1),
      radians(yaw) * clamp(progress - 2, 0, 1),
    );
  };

  const stage = createStage(canvas, {
    bounds: [-2.4, 2.4, -2.1, 2.1],
    draw() {
      const r = matrix();
      const project = (point) => multiplyVector(view, point);
      const body = (point) => project(multiplyVector(r, point));
      const origin = [0, 0, 0];
      const unit = (axis, length) => origin.map((_, i) => (i === axis ? length : 0));
      const names = ['x', 'y', 'z'];
      const axisColors = [blue, orange, green];

      names.forEach((name, axis) => {
        stage.line([origin, project(unit(axis, 1.95))], {
          stroke: colors.obstacle,
          dash: [4, 5],
          width: 1.5,
        });
        stage.text(project(unit(axis, 2.1)), name, { color: colors.soft, size: 13 });
      });

      const drawAxis = (axis) => {
        const tip = body(unit(axis, 1.6));
        stage.arrow(body(unit(axis, HALF[axis])), tip, { stroke: axisColors[axis], width: 3.5 });
        stage.text(body(unit(axis, 1.8)), names[axis], { color: axisColors[axis], weight: 600 });
      };
      const towardsViewer = (axis) => body(unit(axis, 1))[2] > 0;
      [0, 1, 2].filter((axis) => !towardsViewer(axis)).forEach(drawAxis);
      for (const { corners, normal, front } of FACES) {
        const facing = body(normal)[2];
        if (facing <= 0) continue;
        const shade = Math.round(214 + 34 * facing);
        stage.polygon(corners.map(body), {
          fill: front ? '#f7c1a5' : `rgb(${shade - 12}, ${shade - 4}, ${shade})`,
          stroke: colors.ink,
          width: 1.5,
        });
      }
      [0, 1, 2].filter(towardsViewer).forEach(drawAxis);
    },
  });
  function update() {
    const { progress } = controls.values;
    slot('step').textContent =
      progress < 3
        ? [
            'Roll: turning about the fixed x axis.',
            'Pitch: turning about the fixed y axis.',
            'Yaw: turning about the fixed z axis.',
          ][Math.floor(progress)]
        : 'All three turns are done.';
    showMatrix(slot('matrix'), matrix());
    stage.redraw();
  }
  update();
}
