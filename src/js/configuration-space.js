import './site.js';
import 'katex/dist/katex.min.css';
import {
  ARM,
  LIMITS,
  cellOf,
  clampPose,
  clearance,
  connected,
  lineClear,
  poseFor,
  withinLimits,
} from './configuration-space-math.js';
import {
  MAP_GRID,
  ROOM,
  createPoseMap,
  drawArm,
  drawCross,
  drawObstacles,
} from './configuration-space-map.js';
import { armPoints } from './lib/arm.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createLoop } from './lib/loop.js';
import { createStage } from './lib/stage.js';
import { clamp, closestOnSegment, degrees, distance, lerp, radians, sub } from './lib/vec.js';

const find = (id) => {
  const demo = document.getElementById(id);
  return {
    demo,
    form: demo.querySelector('form'),
    room: demo.querySelector('[data-room]'),
    map: demo.querySelector('[data-map]'),
    status: demo.querySelector('[role="status"]'),
    button: (name) => demo.querySelector(`[data-${name}]`),
  };
};

const pose = (shoulder, elbow) => [radians(shoulder), radians(elbow)];
const whole = (angle) => `${Math.round(degrees(angle))}°`;
/** The angle in [-180, 180) that points the same way. */
const wrap = (angle) => angle - 2 * Math.PI * Math.floor((angle + Math.PI) / (2 * Math.PI));
const heading = (from, to) => Math.atan2(to[1] - from[1], to[0] - from[0]);
const setText = (element, text) => {
  if (element.textContent !== text) element.textContent = text;
};

function poseDemo() {
  const ui = find('pose-demo');
  let current;

  const change = (next) => {
    current = clampPose(next);
    controls.set({ shoulder: degrees(current[0]), elbow: degrees(current[1]) });
    room.redraw();
    map.redraw();
  };
  const controls = bindControls(ui.form, ({ shoulder, elbow }) => change(pose(shoulder, elbow)));
  const joints = () => armPoints(current, ARM.lengths);
  current = pose(controls.values.shoulder, controls.values.elbow);

  const room = createStage(ui.room, {
    bounds: ROOM,
    handles: [
      {
        position: () => joints()[2],
        move: (point) => change([current[0], wrap(heading(joints()[1], point) - current[0])]),
      },
      {
        position: () => joints()[1],
        move: (point) => change([heading([0, 0], point), current[1]]),
      },
    ],
    draw(stage) {
      stage.grid(1);
      drawArm(stage, current);
    },
  });
  const map = createPoseMap(ui.map, {
    handles: [{ position: () => current, move: change }],
    draw({ line }) {
      const guide = { stroke: colors.series[0], width: 1.5, dash: [5, 5] };
      line([[current[0], LIMITS[1][0]], current], guide);
      line([[LIMITS[0][0], current[1]], current], guide);
    },
  });
}

function obstacleDemo() {
  const ui = find('obstacle-demo');
  const home = { center: [0.45, 1.3], pose: pose(20, 40) };
  let current = home.pose;
  const obstacle = { center: home.center, radius: 0.25 };

  const controls = bindControls(ui.form, ({ radius }, name) => {
    if (!name) {
      current = home.pose;
      obstacle.center = home.center;
    }
    obstacle.radius = radius;
    refresh();
  });
  obstacle.radius = controls.values.radius;

  const move = (next) => {
    current = next;
    describe();
    room.redraw();
    map.redraw();
  };
  const room = createStage(ui.room, {
    bounds: ROOM,
    handles: [
      {
        position: () => obstacle.center,
        move: (point) => {
          // Keep the obstacle off the base, where it would block every pose.
          const away = Math.hypot(...point) || 1;
          const nearest = obstacle.radius + 0.15;
          obstacle.center = away < nearest ? point.map((v) => (v / away) * nearest) : point;
          refresh();
        },
      },
    ],
    draw(stage) {
      stage.grid(1);
      stage.line(circle(ARM.lengths[0]), { stroke: colors.soft, width: 1, dash: [3, 5] });
      drawObstacles(stage, [obstacle]);
      drawArm(stage, current, { color: hits() ? colors.bad : undefined });
    },
  });
  const map = createPoseMap(ui.map, {
    handles: [{ position: () => current, move }],
    pointer: { start: move, move },
    draw() {},
  });
  const hits = () => clearance(current, [obstacle]) <= 0;

  function describe() {
    const [base, elbow] = armPoints(current, ARM.lengths);
    const nearest = distance(obstacle.center, closestOnSegment(obstacle.center, base, elbow));
    const first = nearest <= obstacle.radius + ARM.radius;
    const what = !hits()
      ? 'the arm is clear.'
      : `the ${first ? 'first' : 'second'} link hits the obstacle.`;
    setText(ui.status, `At shoulder ${whole(current[0])}, elbow ${whole(current[1])}, ${what}`);
  }
  function refresh() {
    map.update([obstacle]);
    room.redraw();
    describe();
  }
  refresh();
}

const circle = (radius) =>
  Array.from({ length: 73 }, (_, i) => [
    radius * Math.cos((i * Math.PI) / 36),
    radius * Math.sin((i * Math.PI) / 36),
  ]);

function straightDemo() {
  const ui = find('straight-demo');
  const home = [pose(-10, 50), pose(80, 90)];
  let ends = home;
  let direction = 1;
  const STEPS = 120;
  const tip = (q) => armPoints(q, ARM.lengths)[2];

  // The straight gripper line, as poses. null where the arm can't put the gripper.
  let gripperPoses = [];
  function solve() {
    const [from, to] = ends.map(tip);
    let near = ends[0][0];
    gripperPoses = Array.from({ length: STEPS + 1 }, (_, i) => {
      const q = poseFor(lerp(from, to, i / STEPS), 1, near);
      if (!q) return null;
      near = q[0];
      return withinLimits(q, LIMITS.map(([a, b]) => [a - 1e-6, b + 1e-6])) ? q : null; // prettier-ignore
    });
    const line = Array.from({ length: STEPS + 1 }, (_, i) => tip(lerp(...ends, i / STEPS)));
    const stray = Math.max(...line.map((p) => distance(p, closestOnSegment(p, from, to))));
    const turn = degrees(
      Math.max(
        ...gripperPoses.filter(Boolean).map((q) => distance(q, closestOnSegment(q, ...ends))),
      ),
    );
    const possible = gripperPoses.every(Boolean);
    setText(
      ui.status,
      `Straight for the joints, the gripper strays up to ${stray.toFixed(2)} m from its straight line. ` +
        (possible
          ? `Straight for the gripper, the pose strays up to ${turn.toFixed(0)}° from its straight line on the map.`
          : 'Straight for the gripper is impossible here: the line passes too close to the base, or needs a joint beyond its limit.'),
    );
  }

  const redraw = () => {
    room.redraw();
    map.redraw();
  };
  const controls = bindControls(ui.form, (values, name) => {
    if (!name) {
      ends = home;
      direction = 1;
      play(false);
      solve();
    }
    if (name === 'progress') play(false);
    redraw();
  });
  const atGripper = () => controls.values.mode === 'gripper';
  const currentPose = () => {
    const t = controls.values.progress / 100;
    return atGripper() ? gripperPoses[Math.round(t * STEPS)] : lerp(...ends, t);
  };
  // Lines with gaps where a point is null.
  const pieces = (points) =>
    points.reduce((all, p) => (p ? all.at(-1).push(p) : all.push([]), all), [[]]);

  const jointStyle = { stroke: colors.series[0], width: 3 };
  const gripperStyle = { stroke: colors.series[1], width: 3, dash: [2, 7] };

  const room = createStage(ui.room, {
    bounds: ROOM,
    draw(stage) {
      stage.grid(1);
      ends.forEach((end) => drawArm(stage, end, { color: colors.obstacle, alpha: 0.35 }));
      const joints = Array.from({ length: STEPS + 1 }, (_, i) => tip(lerp(...ends, i / STEPS)));
      const current = currentPose();
      if (current) drawArm(stage, current);
      stage.line(joints, jointStyle);
      stage.line(ends.map(tip), gripperStyle);
      ends.forEach((end, i) => {
        stage.text(tip(end), 'AB'[i], { weight: 600, offset: [0, -18] });
      });
      if (!current) {
        stage.text([0, -1.6], 'The arm can’t reach this point', { color: colors.bad });
      }
    },
  });
  const endHandle = (i) => ({
    position: () => ends[i],
    move: ([shoulder, elbow]) => {
      const moved = [shoulder, clamp(elbow, radians(10), LIMITS[1][1])];
      ends = ends.map((end, k) => (k === i ? moved : end));
      solve();
      redraw();
    },
  });
  const map = createPoseMap(ui.map, {
    handles: [endHandle(0), endHandle(1)],
    draw({ stage, line }) {
      line(ends, jointStyle);
      pieces(gripperPoses).forEach((piece) => line(piece, gripperStyle));
      const current = currentPose();
      if (current) stage.circle(current.map(degrees), 6, { fill: colors.ink });
      ends.forEach((end, i) => {
        stage.text(end.map(degrees), 'AB'[i], { weight: 600, offset: [0, -20] });
      });
    },
  });

  const loop = createLoop(ui.demo, (seconds) => {
    let progress = controls.values.progress + direction * seconds * 40;
    if (progress >= 100 || progress <= 0) direction = -Math.sign(progress - 50);
    progress = clamp(progress, 0, 100);
    controls.set({ progress });
    redraw();
  });
  const play = (on) => {
    if (on) loop.play();
    else loop.pause();
    ui.button('play').textContent = on ? 'Pause' : 'Play';
  };
  ui.button('play').addEventListener('click', () => play(!loop.playing));
  solve();
}

function limitsDemo() {
  const ui = find('limits-demo');
  const [low, high] = [-120, 280];
  const point = (angle, radius) => [
    radius * Math.cos(radians(angle)),
    radius * Math.sin(radians(angle)),
  ];
  const redraw = () => {
    room.redraw();
    track.redraw();
    const { angle } = controls.values;
    const twin = angle + 360 <= high ? angle + 360 : angle - 360 >= low ? angle - 360 : null;
    setText(
      ui.status,
      twin === null
        ? `${Math.round(angle)}° is the only angle in this joint's range that points this way.`
        : `${Math.round(angle)}° and ${Math.round(twin)}° point the same way, with 360° of turning between them.`,
    );
  };
  const controls = bindControls(ui.form, () => {
    play(false);
    redraw();
  });

  const room = createStage(ui.room, {
    bounds: [-1.4, 1.4, -1.4, 1.4],
    draw(stage) {
      const { angle } = controls.values;
      // A cable wound round the joint: one spiral arm per turn.
      const cable = [];
      for (let a = low; a <= angle; a += 4) cable.push(point(a, 0.3 + (0.35 * (a - low)) / 400));
      cable.push(point(angle, 0.3 + (0.35 * (angle - low)) / 400));
      stage.line([[0, 0], point(-100, 1.2)], { stroke: colors.soft, width: 1.5, dash: [5, 5] });
      stage.line([[0, 0], point(angle, 1)], { stroke: colors.series[0], width: 14 });
      stage.line(cable, { stroke: colors.series[1], width: 3 });
      stage.circle([0, 0], 8, { fill: colors.surface, stroke: colors.ink });
      stage.text(point(-100, 1.2), '-100° and 260°', { size: 13, offset: [0, 12] });
    },
  });
  const track = createStage(ui.demo.querySelector('[data-track]'), {
    bounds: [low - 25, high + 25, -52, 24],
    handles: [
      {
        position: () => [controls.values.angle, 0],
        move: ([angle]) => {
          play(false);
          controls.set({ angle: clamp(angle, low, high) });
          redraw();
        },
      },
    ],
    draw(stage) {
      stage.line([[low, 0], [high, 0]], { stroke: colors.obstacle, width: 6 }); // prettier-ignore
      for (const end of [low, high]) {
        stage.line([[end, -13], [end, 13]], { stroke: colors.ink, width: 6 }); // prettier-ignore
      }
      for (const angle of [-100, 0, 100, 260]) {
        const twin = angle === -100 || angle === 260;
        stage.line([[angle, -7], [angle, 7]], { stroke: colors.ink, width: 2 }); // prettier-ignore
        stage.text([angle, -7], `${angle}°`, {
          size: 13,
          weight: twin ? 600 : 400,
          color: twin ? colors.ink : colors.soft,
          offset: [0, 12],
        });
      }
    },
  });

  let target = 260;
  const loop = createLoop(ui.demo, (seconds) => {
    const { angle } = controls.values;
    const next = angle + clamp(target - angle, -seconds * 90, seconds * 90);
    controls.set({ angle: next });
    if (Math.abs(next - target) < 0.01) play(false);
    redraw();
  });
  function play(on) {
    if (on) loop.play();
    else loop.pause();
    setText(ui.button('play'), on ? 'Pause' : 'Drive to the twin angle');
  }
  ui.button('play').addEventListener('click', () => {
    if (loop.playing) return play(false);
    target = controls.values.angle < 80 ? 260 : -100;
    play(true);
  });
  redraw();
}

function pathDemo() {
  const ui = find('path-demo');
  const START = pose(20, 30);
  const GOAL = pose(140, 30);
  const SNAP = radians(9);
  const home = [0.02, 1.45];
  const obstacle = { center: home, radius: 0.25 };
  const markers = [
    [START, 'Start', colors.series[0]],
    [GOAL, 'Goal', colors.series[2]],
  ];

  let path = [START];
  let hit = -1; // index of the first segment that touches the obstacle
  let playback = null; // position along the path while playing

  const last = () => path.at(-1);
  const finished = () => last() === GOAL;
  const shown = () => {
    if (playback === null) return last();
    const i = Math.min(Math.floor(playback), path.length - 2);
    return lerp(path[i], path[i + 1], playback - i);
  };

  function begin(at) {
    stop();
    path = [distance(at, START) < SNAP * 1.6 ? START : at];
    hit = -1;
    judge();
  }
  function extend(at) {
    stop();
    if (finished()) return;
    if (distance(at, last()) < radians(1)) return;
    const next = distance(at, GOAL) < SNAP && path[0] === START ? GOAL : at;
    path.push(next);
    if (hit < 0 && !lineClear(path.at(-2), next, [obstacle])) hit = path.length - 1;
    judge();
  }

  function judge() {
    ui.button('play').disabled = path.length < 2;
    room.redraw();
    map.redraw();
    const [reached, message] = verdict();
    setGoal(ui.status, reached, message);
  }
  function verdict() {
    const covered = markers.find(([at]) => clearance(at, [obstacle]) <= 0);
    if (covered)
      return [false, `the obstacle covers the ${covered[1].toLowerCase()} pose. Move it.`];
    if (lineClear(START, GOAL, [obstacle])) {
      return [false, 'the straight line is clear, so put the obstacle back in the way.'];
    }
    const [from, to] = [START, GOAL].map((q) => cellOf(q, MAP_GRID));
    if (!connected(map.cells, MAP_GRID.columns, from, to)) {
      return [false, 'the map shows no way through with the obstacle there. Move it.'];
    }
    if (path[0] !== START) return [false, 'the arm follows you, but a path has to begin at Start.'];
    if (hit > 0)
      return [false, 'the arm touched the obstacle at the cross. Clear the path and try again.'];
    if (finished()) return [true, 'the arm got from start to goal without touching the obstacle.'];
    return [
      false,
      path.length > 1 ? 'clear so far. Carry on to Goal.' : 'draw a path from Start to Goal.',
    ];
  }

  const room = createStage(ui.room, {
    bounds: ROOM,
    handles: [
      {
        position: () => obstacle.center,
        move: (point) => {
          const away = Math.hypot(...point) || 1;
          const nearest = obstacle.radius + 0.15;
          obstacle.center = away < nearest ? point.map((v) => (v / away) * nearest) : point;
          refresh();
        },
      },
    ],
    draw(stage) {
      stage.grid(1);
      markers.forEach(([at, label]) => {
        drawArm(stage, at, { color: colors.obstacle, alpha: 0.35, label });
      });
      drawObstacles(stage, [obstacle]);
      const now = shown();
      const touching = clearance(now, [obstacle]) <= 0;
      drawArm(stage, now, { color: touching ? colors.bad : undefined });
      if (touching) drawCross(stage, obstacle.center);
    },
  });
  const map = createPoseMap(ui.map, {
    handles: [{ position: last, move: extend, enabled: () => playback === null }],
    pointer: { start: begin, move: extend },
    draw({ line, marker, cross, stage }) {
      line([START, GOAL], { stroke: colors.soft, width: 1.5, dash: [4, 6] });
      line(path, { stroke: hit > 0 ? colors.bad : colors.accent, width: 3.5 });
      markers.forEach((entry) => marker(...entry));
      if (hit > 0) cross(path[hit]);
      if (playback !== null) stage.circle(shown().map(degrees), 8, { fill: colors.ink });
    },
  });

  const loop = createLoop(ui.demo, (seconds) => {
    // Move at a steady rate on the map, whatever the spacing of the points.
    let travel = seconds * 1.2;
    while (travel > 0 && playback < path.length - 1) {
      const i = Math.floor(playback);
      const length = Math.hypot(...sub(path[i + 1], path[i]));
      const left = (i + 1 - playback) * length;
      playback = travel < left ? playback + travel / length : i + 1;
      travel -= left;
    }
    if (playback >= path.length - 1) stop();
    room.redraw();
    map.redraw();
  });
  function stop() {
    loop.pause();
    playback = null;
    setText(ui.button('play'), 'Play the path');
  }
  ui.button('play').addEventListener('click', () => {
    if (loop.playing) stop();
    else {
      playback = 0;
      loop.play();
      setText(ui.button('play'), 'Stop');
    }
    room.redraw();
    map.redraw();
  });
  ui.button('clear').addEventListener('click', () => begin(START));

  const controls = bindControls(ui.form, ({ radius }, name) => {
    if (!name) obstacle.center = home;
    obstacle.radius = radius;
    refresh();
  });
  function refresh() {
    map.update([obstacle]);
    begin(START);
  }
  obstacle.radius = controls.values.radius;
  refresh();
}

poseDemo();
obstacleDemo();
straightDemo();
limitsDemo();
pathDemo();
