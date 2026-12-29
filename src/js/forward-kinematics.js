import 'katex/dist/katex.min.css';
import './site.js';
import { apply, poseMatrix } from './coordinate-frames-math.js';
import {
  FOREARM,
  UPPER_ARM,
  cascade,
  displacement,
  elevatorArm,
  forward,
  isCarriedBy,
  isOnTarget,
  stageTransform,
  targetError,
  targets,
  twoArms,
} from './forward-kinematics-math.js';
import { coordinates, drawFrame, fixed, showMatrix } from './frame-view.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createPlot } from './lib/plot.js';
import { createStage } from './lib/stage.js';
import { degrees, radians, rotate } from './lib/vec.js';

const [blue, orange, green, yellow] = colors.series;
const RAIL = '#c3c8d0';

const parts = (id) => {
  const demo = document.getElementById(id);
  return {
    demo,
    form: demo.querySelector('form'),
    canvas: demo.querySelector('canvas'),
    goal: demo.querySelector('.goal'),
    slot: (name) => demo.querySelector(`[data-slot="${name}"]`),
  };
};

const rectangle = (pose, x0, x1, y0, y1) =>
  [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ].map((corner) => apply(pose, corner));

/** A two-fingered gripper whose tip is the pose's origin. */
function drawGripper(stage, pose, style) {
  const fingers = [
    [0.05, 0.07],
    [-0.05, 0.07],
    [-0.05, -0.07],
    [0.05, -0.07],
  ];
  stage.line(
    fingers.map((point) => apply(pose, point)),
    { width: 4, ...style },
  );
}

// A rotating joint next to a sliding one.
{
  const { form, canvas } = parts('joints-demo');
  const PIVOT = [0.6, 0.5];
  const RAIL_START = [2.5, 0.5];
  const controls = bindControls(form, () => stage.redraw());
  const stage = createStage(canvas, {
    bounds: [0, 5, 0, 2.7],
    draw() {
      const { angle, slide } = controls.values;
      const turn = radians(angle);
      const arc = Array.from({ length: 31 }, (_, i) => {
        const [x, y] = rotate([1.4, 0], (i / 30) * radians(90));
        return [PIVOT[0] + x, PIVOT[1] + y];
      });
      stage.line(arc, { stroke: blue, dash: [3, 6], width: 1.5 });
      const tip = rotate([1.4, 0], turn);
      stage.arm([PIVOT, [PIVOT[0] + tip[0], PIVOT[1] + tip[1]]], { color: blue, width: 14 });
      stage.text([1.3, 0.15], 'rotating joint', { color: blue, weight: 600 });

      const block = { angle: 0, position: [RAIL_START[0] + 0.3 + slide, RAIL_START[1]] };
      stage.line([RAIL_START, [4.7, RAIL_START[1]]], { stroke: RAIL, width: 10 });
      stage.polygon(rectangle(block, -0.25, 0.25, -0.15, 0.15), {
        fill: '#fbd9c6',
        stroke: orange,
      });
      stage.line([block.position, apply(block, [0, 1.3])], { stroke: orange, width: 14 });
      stage.line(
        [
          [2.8, 1.8],
          [4.4, 1.8],
        ],
        { stroke: orange, dash: [3, 6], width: 1.5 },
      );
      stage.circle(apply(block, [0, 1.3]), 5, { fill: colors.ink });
      stage.text([3.6, 0.15], 'sliding joint', { color: orange, weight: 600 });
    },
  });
}

// Which links does a joint carry?
{
  const { form, canvas, slot } = parts('tree-demo');
  const START = [0.1, 0.5, 0.6, -0.4, 0.8, 0];
  // Each slider runs from -100 to 100 percent of these ranges, about the middle.
  const RANGE = [0.25, 1.5, 2, 1.5, 2, 1.2];
  const MIDDLE = [0.25, 0, 0, 0, 0, 0];
  let positions = [...START];

  const joint = () => Number(controls.values.joint);
  const controls = bindControls(form, (_, name) => {
    if (!name) positions = [...START];
    if (name === 'amount') {
      positions[joint()] = MIDDLE[joint()] + (controls.values.amount / 100) * RANGE[joint()];
    } else showAmount();
    update();
  });
  const showAmount = () =>
    controls.set({ amount: ((positions[joint()] - MIDDLE[joint()]) / RANGE[joint()]) * 100 });

  const stage = createStage(canvas, {
    bounds: [-1.4, 1.4, 0, 2.3],
    draw() {
      const poses = forward(twoArms, positions);
      const carried = twoArms.map((_, i) => isCarriedBy(twoArms, i, joint()));
      const color = (i) => (carried[i] ? orange : colors.obstacle);
      stage.polygon(rectangle({ angle: 0, position: [0, 0] }, -0.45, 0.45, 0.05, 0.25), {
        fill: '#dfe3e9',
        stroke: colors.soft,
      });
      stage.line([[0, 0.25], poses[0].position], { stroke: RAIL, width: 16 });
      stage.polygon(rectangle(poses[0], -0.18, 0.18, -0.05, 0.47), {
        fill: carried[0] ? '#fbd9c6' : '#eef0f3',
        stroke: color(0),
        width: carried[0] ? 4 : 2,
      });
      for (const i of [1, 2, 3, 4]) {
        stage.line([poses[i].position, apply(poses[i], [0.4, 0])], {
          stroke: color(i),
          width: carried[i] ? 14 : 8,
        });
      }
      stage.polygon(rectangle(poses[5], -0.08, 0.12, -0.13, 0.13), {
        fill: color(5),
        stroke: color(5),
      });
      stage.circle(apply(poses[5], [0.14, 0]), 5, { fill: colors.ink });
      poses.forEach((pose, i) => {
        const selected = i === joint();
        stage.circle(pose.position, selected ? 9 : 5, {
          fill: colors.surface,
          stroke: selected ? colors.accent : colors.ink,
          width: selected ? 4 : 2,
        });
      });
    },
  });
  function update() {
    const names = twoArms
      .filter((_, i) => isCarriedBy(twoArms, i, joint()))
      .map(({ name }) => name.toLowerCase());
    slot('carried').textContent =
      `This joint moves ${names.length} of 6 links: ${names.join(', ')}.`;
    stage.redraw();
  }
  showAmount();
  update();
}

// Elevator stages that share a motor.
{
  const { form, canvas, slot } = parts('cascade-demo');
  const LENGTH = 0.8;
  const BASE = 0.1;
  const TRAVEL = 0.65;
  const names = ['Stage 1', 'Stage 2', 'Stage 3'];
  const STAGE_COLORS = [blue, orange, green];
  const controls = bindControls(form, update);
  const count = () => Number(controls.values.count);

  const stage = createStage(canvas, {
    bounds: [-1.1, 1.1, 0, 3.05],
    draw() {
      const stages = cascade(count());
      const poses = forward(stages, [controls.values.travel]);
      const resting = forward(stages, [0]);
      stage.line(
        [
          [-1, 0.03],
          [1, 0.03],
        ],
        { stroke: colors.soft, width: 2 },
      );
      const rails = (x, bottom, color) => {
        for (const side of [-x, x]) {
          stage.line(
            [
              [side, bottom],
              [side, bottom + LENGTH],
            ],
            { stroke: color, width: 7 },
          );
        }
        stage.line(
          [
            [-x, bottom],
            [x, bottom],
          ],
          { stroke: color, width: 4 },
        );
      };
      rails(0.42, BASE, RAIL);
      poses.forEach(({ position: [, y] }, i) => {
        const x = 0.34 - 0.08 * i;
        rails(x, BASE + y, STAGE_COLORS[i]);
        // How far this stage slid along the one before, drawn next to it.
        const side = 0.56 + 0.13 * i;
        const parent = i ? poses[i - 1].position[1] - resting[i - 1].position[1] : 0;
        const from = BASE + resting[i].position[1] + parent;
        stage.arrow([side, from], [side, BASE + y], { stroke: STAGE_COLORS[i], width: 2.5 });
      });
      const top = BASE + poses.at(-1).position[1];
      stage.polygon(rectangle({ angle: 0, position: [0, top] }, -0.13, 0.13, 0.05, 0.25), {
        fill: '#f7d98a',
        stroke: colors.ink,
      });
      stage.text([0, top + 0.15], 'load', { size: 13 });
    },
  });
  const plot = createPlot(slot('plot'), {
    title: 'Height gained',
    xLabel: 'motor travel (m)',
    yLabel: 'm',
  });
  function update() {
    const { travel } = controls.values;
    const stages = cascade(count());
    const gain = (q) => forward(stages, [q]).map((pose, i) => pose.position[1] - 0.08 * (i + 1));
    const now = gain(travel);
    slot('gain').textContent =
      `The motor moved each stage ${fixed(travel)} m along the one before, ` +
      `so the load rose ${fixed(now.at(-1))} m.`;
    plot.render({
      series: stages.map((_, i) => ({
        name: names[i],
        color: STAGE_COLORS[i],
        dash: [[], [8, 5], [2, 5]][i],
        points: [
          [0, 0],
          [travel, now[i]],
          [TRAVEL, gain(TRAVEL)[i]],
        ],
      })),
      x: [0, TRAVEL],
      y: [0, 2],
      cursor: travel,
    });
    stage.redraw();
  }
  update();
}

// The main demo: an elevator with a two-joint arm.
{
  const { demo, form, canvas, goal, slot } = parts('elevator-arm-demo');
  const LAST = elevatorArm.length;
  const LINK_COLORS = [green, yellow, blue, orange, colors.accent];
  const AXIS = 0.17;
  let step = LAST; // how many stages of the chain are shown
  let targetIndex = 0;

  const positions = () => {
    const { lift, shoulder, elbow } = controls.values;
    return [lift, radians(shoulder), radians(elbow)];
  };
  const controls = bindControls(form, (_, name) => {
    if (!name) {
      step = LAST;
      targetIndex = 0;
    }
    update();
  });
  const previous = demo.querySelector('[data-previous]');
  const next = demo.querySelector('[data-next]');
  const onClick = (button, change) =>
    button.addEventListener('click', () => {
      change();
      update();
    });
  onClick(previous, () => (step = Math.max(step - 1, 0)));
  onClick(next, () => (step = step === LAST ? 0 : step + 1));
  onClick(demo.querySelector('[data-target]'), () => {
    targetIndex = (targetIndex + 1) % targets.length;
  });

  const stage = createStage(canvas, {
    bounds: [-1, 1.3, -0.1, 2.65],
    draw() {
      stage.grid(0.5);
      const poses = forward(elevatorArm, positions());
      const target = targets[targetIndex];

      const near = apply(target, [-0.24, 0]);
      const side = 24 + 0.1 * stage.scale; // clear of the gripper
      stage.disc(target.position, 0.075, { fill: '#cdebd4', stroke: colors.good, dash: [4, 4] });
      stage.arrow(near, target.position, { stroke: colors.good, width: 2 });
      stage.text(target.position, 'target', {
        color: colors.good,
        weight: 600,
        offset: [side * Math.sin(target.angle), side * Math.cos(target.angle)],
      });

      // Links not reached yet by the chain are faint.
      const alpha = (i) => (i < step ? 1 : 0.13);
      stage.line(
        [
          [-1, 0],
          [1.3, 0],
        ],
        { stroke: colors.soft },
      );
      stage.polygon(rectangle({ angle: 0, position: [0, 0] }, -0.35, 0.35, 0.05, 0.17), {
        fill: '#dfe3e9',
        stroke: colors.soft,
      });
      stage.line(
        [
          [-0.2, 0.17],
          [-0.2, 0.95],
        ],
        { stroke: RAIL, width: 18 },
      );
      stage.line([poses[0].position, apply(poses[0], [0, 0.85])], {
        stroke: LINK_COLORS[0],
        width: 9,
        alpha: alpha(0) * 0.7,
      });
      stage.polygon(rectangle(poses[1], -0.05, 0.1, -0.07, 0.07), {
        fill: LINK_COLORS[1],
        alpha: alpha(1) * 0.7,
      });
      stage.line([poses[2].position, apply(poses[2], [UPPER_ARM, 0])], {
        stroke: LINK_COLORS[2],
        width: 12,
        alpha: alpha(2) * 0.5,
      });
      stage.line([poses[3].position, apply(poses[3], [FOREARM - 0.05, 0])], {
        stroke: LINK_COLORS[3],
        width: 12,
        alpha: alpha(3) * 0.5,
      });
      drawGripper(stage, poses[4], { stroke: colors.ink, alpha: alpha(4) });

      drawFrame(stage, { angle: 0, position: [0, 0] }, { length: AXIS, axes: step === 0 });
      poses.slice(0, step).forEach((pose, i) => {
        const current = i === step - 1;
        drawFrame(stage, pose, { length: AXIS, color: colors.ink, axes: current });
        if (current) stage.circle(pose.position, 6, { fill: colors.accent });
      });
    },
  });

  function describe() {
    if (step === 0) {
      return `Step 0 of ${LAST}: Base. Everything is measured from here, so its transform changes nothing.`;
    }
    const link = elevatorArm[step - 1];
    const parent = link.parent < 0 ? 'base' : elevatorArm[link.parent].name.toLowerCase();
    const amount = displacement(link, positions());
    const motion = {
      linear: `, then slide it ${fixed(amount)} m up`,
      rotational: `, then turn it ${fixed(degrees(amount), 0)}°`,
      fixed: '. It is bolted on, so there is no joint to add',
    }[link.type];
    return `Step ${step} of ${LAST}: ${link.name}. Start at the ${parent}, go to ${coordinates(link.origin.position)}${motion}.`;
  }

  function update() {
    const poses = forward(elevatorArm, positions());
    const base = { angle: 0, position: [0, 0] };
    slot('step').textContent = describe();
    showMatrix(
      slot('own'),
      poseMatrix(step ? stageTransform(elevatorArm[step - 1], positions()) : base),
    );
    showMatrix(slot('total'), poseMatrix(step ? poses[step - 1] : base));
    previous.disabled = step === 0;
    next.textContent = step === LAST ? 'From the base' : 'Next link';
    const error = targetError(poses.at(-1), targets[targetIndex]);
    setGoal(
      goal,
      isOnTarget(error),
      `the gripper is ${fixed(error.distance * 100, 0)} cm from target ${targetIndex + 1} and ` +
        `${fixed(degrees(error.angle), 0)}° off its direction.`,
    );
    stage.redraw();
  }
  update();
}
