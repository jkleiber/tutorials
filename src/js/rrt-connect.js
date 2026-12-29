import './site.js';
import 'katex/dist/katex.min.css';
import { ARM, LIMITS, clearance, lineClear } from './configuration-space-math.js';
import { ROOM, createPoseMap, drawArm, drawObstacles, toMap } from './configuration-space-map.js';
import {
  cellIndex,
  cellsClear,
  euclidean,
  gridPoses,
  growOneTree,
  growTwoTrees,
  nearest,
  paintCells,
  pathLength,
  planPath,
  runSearch,
  shortcut,
  travelTime,
  tryShortcut,
} from './rrt-connect-math.js';
import { MAPS, FLOOR, createFloor, judge, median, paintStrokes } from './rrt-connect-maps.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createLoop } from './lib/loop.js';
import { createPlot } from './lib/plot.js';
import { createRandom } from './lib/random.js';
import { createStage } from './lib/stage.js';
import { clamp, degrees, distance, lerp, radians } from './lib/vec.js';

const find = (id) => {
  const demo = document.getElementById(id);
  return {
    demo,
    form: demo.querySelector('form'),
    status: demo.querySelector('[data-status]'),
    get: (name) => demo.querySelector(`[data-${name}]`),
  };
};
const setText = (element, text) => {
  if (element.textContent !== text) element.textContent = text;
};
const FLOOR_BOUNDS = [0, FLOOR.width, 0, FLOOR.height];
const TREE_COLORS = [colors.series[0], colors.series[1]];

/** Keeps a small picture of a floor's blocked cells, to draw it quickly. */
function createFloorImage(floor) {
  const image = document.createElement('canvas');
  image.width = floor.columns;
  image.height = floor.rows;
  const ctx = image.getContext('2d');
  return {
    update() {
      const pixels = ctx.createImageData(floor.columns, floor.rows);
      floor.cells.forEach((blocked, i) => {
        if (!blocked) return;
        const row = floor.rows - 1 - Math.floor(i / floor.columns);
        pixels.data.set([139, 145, 156, 255], (row * floor.columns + (i % floor.columns)) * 4);
      });
      ctx.putImageData(pixels, 0, 0);
    },
    draw(stage) {
      stage.ctx.drawImage(image, 0, 0, FLOOR.width * stage.scale, FLOOR.height * stage.scale);
      frame(stage);
    },
  };
}

function frame(stage) {
  const { width, height } = FLOOR;
  stage.polygon([[0, 0], [width, 0], [width, height], [0, height]], { fill: undefined, stroke: colors.obstacle, width: 2 }); // prettier-ignore
}

/** Draws all of a tree's lines in one go. `at` turns a pose into a stage point. */
function drawTree(stage, tree, color, at = (pose) => pose) {
  const { ctx } = stage;
  ctx.beginPath();
  tree.poses.forEach((pose, i) => {
    if (tree.parents[i] < 0) return;
    ctx.moveTo(...stage.px(at(tree.poses[tree.parents[i]])));
    ctx.lineTo(...stage.px(at(pose)));
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.75;
  ctx.stroke();
  ctx.beginPath();
  for (const pose of tree.poses) {
    const [x, y] = stage.px(at(pose));
    ctx.moveTo(x + 2.5, y);
    ctx.arc(x, y, 2.5, 0, 2 * Math.PI);
  }
  ctx.fillStyle = color;
  ctx.fill();
}

/** The last attempt: the pose it aimed for, and the line it tried to add. */
function drawAttempt(stage, attempt, at = (pose) => pose) {
  const from = at(attempt.trees[attempt.tree].poses[attempt.from]);
  const blocked = attempt.result === 'blocked';
  stage.line([from, at(attempt.target)], { stroke: colors.soft, width: 1, dash: [3, 5] });
  stage.line([from, at(attempt.pose)], { stroke: blocked ? colors.bad : colors.ink, width: 3 });
  if (!attempt.connecting) {
    stage.circle(at(attempt.target), 5, { stroke: colors.ink, fill: colors.surface });
  }
  if (blocked) stage.text(at(attempt.pose), '×', { color: colors.bad, size: 20, weight: 600 });
}

function gridDemo() {
  const ui = find('grid-demo');
  const RATE = 1e5;
  const [LOW, HIGH] = [-3, 10];
  const marks = [
    [1, '1 s'],
    [3600, '1 hour'],
    [3.156e7, '1 year'],
  ];
  const { values } = bindControls(ui.form, () => refresh());
  const seconds = (joints) => gridPoses(values.angles, joints) / RATE;
  const amount = (value, unit) => `${value < 10 ? value.toFixed(1) : Math.round(value)} ${unit}`;
  const duration = (time) => {
    if (time < 1e-3) return 'under 1 ms';
    if (time < 1) return amount(time * 1e3, 'ms');
    if (time < 60) return amount(time, 's');
    if (time < 3600) return amount(time / 60, 'min');
    if (time < 86400) return amount(time / 3600, 'hours');
    if (time < 3.156e7) return amount(time / 86400, 'days');
    return amount(time / 3.156e7, 'years');
  };

  const bars = createStage(ui.get('bars'), {
    bounds: [0, 100, 0, 78],
    draw(stage) {
      const left = 60 / stage.scale; // room for the row labels
      const right = 100 - 74 / stage.scale; // and for the durations
      const x = (time) =>
        left + (clamp(Math.log10(time), LOW, HIGH) - LOW) * ((right - left) / (HIGH - LOW));
      for (const [time, label] of marks) {
        stage.line([[x(time), 8], [x(time), 78]], { stroke: colors.obstacle, width: 1, dash: [4, 4] }); // prettier-ignore
        stage.text([x(time), 4], label, { size: 12, color: colors.soft });
      }
      for (let joints = 1; joints <= 7; joints++) {
        const y = 83 - joints * 10;
        const chosen = joints === values.joints;
        const time = seconds(joints);
        const [x0, y0] = stage.px([left, y + 3]);
        const [x1, y1] = stage.px([Math.max(x(time), left + 0.5), y - 3]);
        stage.ctx.fillStyle = chosen ? colors.series[0] : '#b9c7da';
        stage.ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        const style = { size: 12, weight: chosen ? 600 : 400 };
        const name = `${joints} joint${joints > 1 ? 's' : ''}`;
        stage.text([left, y], name, { ...style, align: 'right', offset: [-8, 0] });
        stage.text([x(time), y], duration(time), { ...style, align: 'left', offset: [8, 0] });
      }
    },
  });

  function refresh() {
    const poses = gridPoses(values.angles, values.joints);
    setText(
      ui.status,
      `${values.angles} angles for each of ${values.joints} joints: ${poses.toLocaleString('en')} poses, or ${duration(seconds(values.joints))} of checking.`,
    );
    bars.redraw();
  }
  refresh();
}

function treeDemo() {
  const ui = find('tree-demo');
  const STEP = 0.6;
  const LIMIT = 400;
  const START = [6, 4];
  const floor = createFloor();
  paintStrokes(floor, [[[3, 1.2], [3, 4.6]], [[8.6, 3.4], [8.6, 6.8]]]); // prettier-ignore
  const image = createFloorImage(floor);
  image.update();
  const free = floor.cells.reduce((sum, cell) => sum + (cell ? 0 : 1), 0);
  const plot = createPlot(ui.get('plot'), {
    title: 'How much of the floor is near a branch',
    xLabel: 'Lines tried',
    yLabel: '% within 0.6 m',
    height: 190,
  });

  // A picture of which branch each cell is closest to.
  const shade = document.createElement('canvas');
  shade.width = floor.columns;
  shade.height = floor.rows;
  const shadeContext = shade.getContext('2d');

  let seed = 1;
  let tree, owner, gap, random, attempts, attempt;
  let covered = 0;
  const history = { aim: [], wander: [] };
  const center = (i) => [
    ((i % floor.columns) + 0.5) * floor.size,
    (Math.floor(i / floor.columns) + 0.5) * floor.size,
  ];

  function added() {
    // Only the newest branch can have changed which one is closest.
    const node = tree.poses.length - 1;
    covered = 0;
    for (let i = 0; i < owner.length; i++) {
      const away = distance(center(i), tree.poses[node]);
      if (away < gap[i]) [gap[i], owner[i]] = [away, node];
      if (!floor.cells[i] && gap[i] <= STEP) covered++;
    }
    const territory = new Float64Array(tree.poses.length);
    owner.forEach((node) => territory[node]++);
    const pixels = shadeContext.createImageData(floor.columns, floor.rows);
    owner.forEach((node, i) => {
      const share = Math.sqrt(territory[node] / owner.length);
      const row = floor.rows - 1 - Math.floor(i / floor.columns);
      pixels.data.set(
        [37, 125, 224, clamp(share * 420, 8, 150)],
        (row * floor.columns + (i % floor.columns)) * 4,
      );
    });
    shadeContext.putImageData(pixels, 0, 0);
  }

  function restart() {
    play(false);
    random = createRandom(seed);
    tree = { poses: [START], parents: [-1] };
    owner = new Int32Array(floor.cells.length);
    gap = new Float64Array(floor.cells.length).fill(Infinity);
    attempts = 0;
    attempt = null;
    added();
    history[values.mode] = [[0, (100 * covered) / free]];
    show();
  }

  function step() {
    if (attempts >= LIMIT) return play(false);
    let target;
    let from;
    if (values.mode === 'aim') {
      target = [random() * FLOOR.width, random() * FLOOR.height];
      from = nearest(tree.poses, target);
    } else {
      from = Math.floor(random() * tree.poses.length);
      const angle = random() * 2 * Math.PI;
      const [x, y] = tree.poses[from];
      target = [x + STEP * Math.cos(angle), y + STEP * Math.sin(angle)];
    }
    const near = tree.poses[from];
    const pose = lerp(near, target, Math.min(1, STEP / distance(near, target)));
    const inside =
      pose[0] >= 0 && pose[0] <= FLOOR.width && pose[1] >= 0 && pose[1] <= FLOOR.height;
    const clear = inside && cellsClear(floor, near, pose);
    attempts++;
    attempt = {
      trees: [tree],
      tree: 0,
      from,
      target,
      pose,
      result: clear ? 'advanced' : 'blocked',
    };
    if (clear) {
      tree.poses.push(pose);
      tree.parents.push(from);
      added();
    }
    history[values.mode].push([attempts, (100 * covered) / free]);
  }

  function show() {
    stage.redraw();
    plot.render({
      series: [
        { name: 'Aim at a random point', points: history.aim },
        { name: 'Random branch, random direction', points: history.wander, dash: [6, 4] },
      ],
      x: [0, LIMIT],
      y: [0, 100],
    });
    setText(
      ui.status,
      `${attempts} lines tried, ${tree.poses.length - 1} added. ${((100 * covered) / free).toFixed(0)}% of the free floor is within one step of a branch.`,
    );
  }

  const stage = createStage(ui.get('stage'), {
    bounds: FLOOR_BOUNDS,
    draw(stage) {
      if (values.mode === 'aim' && values.shade) {
        stage.ctx.drawImage(shade, 0, 0, FLOOR.width * stage.scale, FLOOR.height * stage.scale);
      }
      image.draw(stage);
      drawTree(stage, tree, TREE_COLORS[0]);
      if (attempt) drawAttempt(stage, attempt);
      stage.circle(START, 7, { fill: colors.ink });
    },
  });
  const loop = createLoop(ui.demo, (seconds) => {
    due += seconds * 40;
    for (; due >= 1; due--) step();
    show();
  });
  let due = 0;
  function play(on) {
    if (on) loop.play();
    else loop.pause();
    setText(ui.get('play'), on ? 'Pause' : 'Play');
  }
  const { values } = bindControls(ui.form, (_, name) => {
    if (name === 'shade') return stage.redraw();
    if (!name) {
      seed = 1;
      history.aim = history.wander = [];
    }
    restart();
  });
  ui.get('play').addEventListener('click', () => {
    if (attempts >= LIMIT) restart();
    play(!loop.playing);
  });
  ui.get('step').addEventListener('click', () => {
    play(false);
    step();
    show();
  });
  ui.get('seed').addEventListener('click', () => {
    seed++;
    restart();
  });
  restart();
}

function metricDemo() {
  const ui = find('metric-demo');
  const home = [radians(60), radians(40)];
  const nodes = [[-60, 45], [55, -75], [-20, -20], [135, -95]].map((q) => q.map(radians)); // prettier-ignore
  let target = home;
  const { values } = bindControls(ui.form, (_, name) => {
    if (!name) target = home;
    refresh();
  });
  const speeds = () => [radians(values.shoulder), radians(values.elbow)];

  const map = createPoseMap(ui.get('map'), {
    handles: [
      {
        position: () => target,
        move: (pose) => {
          target = pose;
          refresh();
        },
      },
    ],
    draw({ stage, line }) {
      const time = travelTime(speeds());
      const byAngle = nodes[nearest(nodes, target)];
      const byTime = nodes[nearest(nodes, target, time)];
      stage.ctx.save();
      const [[x0, x1], [y0, y1]] = LIMITS.map((range) => range.map(degrees));
      const [left, top] = stage.px([x0, y1]);
      const [right, bottom] = stage.px([x1, y0]);
      stage.ctx.beginPath();
      stage.ctx.rect(left, top, right - left, bottom - top);
      stage.ctx.clip();
      // Every pose exactly as far away as the closest one, by each measure.
      stage.disc(toMap(target), degrees(euclidean(target, byAngle)), {
        fill: undefined,
        stroke: TREE_COLORS[0],
        dash: [6, 5],
      });
      const [w, h] = speeds().map((speed) => degrees(speed) * time(target, byTime));
      const [x, y] = toMap(target);
      stage.polygon([[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]], { fill: undefined, stroke: TREE_COLORS[1] }); // prettier-ignore
      stage.ctx.restore();
      line([target, byAngle], { stroke: TREE_COLORS[0], width: 3, dash: [6, 5] });
      line([target, byTime], { stroke: TREE_COLORS[1], width: 3 });
      nodes.forEach((node, i) => {
        stage.circle(toMap(node), 12, { fill: colors.ink });
        stage.text(toMap(node), 'ABCD'[i], { size: 13, weight: 600, offset: [20, -10] });
      });
    },
  });

  const rows = nodes.map((_, i) => {
    const row = ui.get('rows').insertRow();
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = 'ABCD'[i];
    row.append(name);
    return [row.insertCell(), row.insertCell()];
  });
  function refresh() {
    const time = travelTime(speeds());
    const best = [nearest(nodes, target), nearest(nodes, target, time)];
    nodes.forEach((node, i) => {
      const texts = [
        `${degrees(euclidean(target, node)).toFixed(0)}°`,
        `${time(target, node).toFixed(2)} s`,
      ];
      texts.forEach((text, k) => {
        rows[i][k].textContent = best[k] === i ? `closest: ${text}` : text;
        rows[i][k].style.fontWeight = best[k] === i ? 600 : 400;
      });
    });
    map.redraw();
  }
  refresh();
}

function searchDemo() {
  const ui = find('search-demo');
  const BRUSH = 0.28;
  const START = [1.5, 4];
  const GOAL = [10.2, 4];
  const floor = createFloor();
  const image = createFloorImage(floor);
  let ends = [START, GOAL];

  // The arm's version of the same problem.
  const armEnds = [[20, 30], [140, 30]].map((q) => q.map(radians)); // prettier-ignore
  const armHome = [[0.02, 1.45], [0.75, -0.75], [-1.25, -0.6]].map((center) => ({ center, radius: 0.22 })); // prettier-ignore
  let discs = armHome;

  let seed = 1;
  let random, search, attempt, attempts, path, jagged, over;
  let due = 0;
  let travel = null; // how far the arm has got along the path, in segments
  let judging = 0;
  let results = null;

  const isArm = () => values.arm;
  const problem = () =>
    isArm()
      ? {
          start: armEnds[0],
          goal: armEnds[1],
          bounds: LIMITS,
          step: 0.25,
          isFree: (pose) => clearance(pose, discs) > 0,
          edgeFree: (a, b) => lineClear(a, b, discs),
        }
      : floor.problem(...ends);

  function restart() {
    play(false);
    random = createRandom(seed);
    const grow = values.planner === 'one' ? growOneTree : growTwoTrees;
    search = grow({ ...problem(), random, maxIterations: Infinity });
    attempt = path = jagged = travel = null;
    over = false;
    attempts = 0;
    show();
  }

  function step() {
    if (over) return;
    const { done, value } = search.next();
    if (!done) {
      attempt = value;
      attempts++;
      if (attempts < 5000) return;
    }
    over = true;
    path = done ? value : null;
    if (path && isArm()) travel = 0;
    else play(false);
  }

  function describe() {
    const names = values.planner === 'one' ? ['The tree'] : ['The start tree', 'The goal tree'];
    if (path && jagged) {
      const distances = [jagged, path].map((p) => pathLength(p));
      const [before, after] = distances.map((d) =>
        isArm() ? `${degrees(d).toFixed(0)}°` : `${d.toFixed(1)} m`,
      );
      return `Shortcuts took the path from ${before} to ${after}.`;
    }
    if (path) return `Found a path after trying ${attempts} lines.`;
    if (over) return `No path after trying ${attempts} lines.`;
    if (!attempt) return 'Press Play, or Step to add one line at a time.';
    const { connecting, result, tree } = attempt;
    const aim = !connecting
      ? 'a random pose'
      : values.planner === 'one'
        ? 'the goal'
        : `the ${tree ? 'start' : 'goal'} tree`;
    const outcome = { blocked: 'and hit something', advanced: 'and grew by a step', reached: 'and got there' }; // prettier-ignore
    return `Line ${attempts}: ${names[tree].toLowerCase()} reached for ${aim} ${outcome[result]}.`;
  }

  function show() {
    if (isArm()) {
      map.redraw();
      room.redraw();
    } else stage.redraw();
    setText(ui.status, describe());
    ui.get('shortcut').disabled = !path || path.length < 3;
  }

  function drawSearch(stage, at) {
    if (attempt) {
      attempt.trees.forEach((tree, i) => drawTree(stage, tree, TREE_COLORS[i], at));
      if (!over) drawAttempt(stage, attempt, at);
    }
    if (jagged) stage.line(jagged.map(at), { stroke: colors.soft, width: 2, dash: [4, 5] });
    if (path) stage.line(path.map(at), { stroke: colors.accent, width: 4 });
  }

  const letter = (stage, point, text) =>
    stage.text(point, text, { size: 14, weight: 600, offset: [0, -20] });

  const stage = createStage(ui.get('stage'), {
    bounds: FLOOR_BOUNDS,
    handles: [0, 1].map((i) => ({
      position: () => ends[i],
      move: (point) => {
        // The start and goal can't go into obstacles.
        const spot = [clamp(point[0], 0.3, FLOOR.width - 0.3), clamp(point[1], 0.3, FLOOR.height - 0.3)]; // prettier-ignore
        if (floor.cells[cellIndex(floor, spot)]) return;
        ends = ends.map((end, k) => (k === i ? spot : end));
        restart();
        compareSoon();
      },
    })),
    pointer: {
      start: (point) => {
        last = point;
        paint(point);
      },
      move: (point) => paint(point),
      end: () => compare(),
    },
    draw(stage) {
      image.draw(stage);
      drawSearch(stage, (pose) => pose);
      ends.forEach((end, i) => letter(stage, end, ['Start', 'Goal'][i]));
    },
  });
  let last = null;
  function paint(point) {
    const count = Math.ceil(distance(last, point) / 0.1) || 1;
    for (let i = 0; i <= count; i++) {
      paintCells(floor, lerp(last, point, i / count), BRUSH, values.brush === 'draw');
    }
    ends.forEach((end) => paintCells(floor, end, 0.25, false)); // keep the ends clear
    last = point;
    controls.set({ preset: 'custom' });
    image.update();
    cancel();
    restart();
  }

  const map = createPoseMap(ui.get('map'), {
    draw(map) {
      drawSearch(map.stage, toMap);
      armEnds.forEach((end, i) => {
        map.marker(end, ['Start', 'Goal'][i], TREE_COLORS[i]);
      });
      if (travel !== null) map.stage.circle(toMap(armPose()), 8, { fill: colors.ink });
    },
  });
  function armPose() {
    if (travel === null) return armEnds[0];
    const i = Math.min(Math.floor(travel), path.length - 2);
    return lerp(path[i], path[i + 1], travel - i);
  }
  const room = createStage(ui.get('room'), {
    bounds: ROOM,
    pointer: {
      start: (point) => sprinkle(point, true),
      move: (point) => sprinkle(point),
    },
    draw(stage) {
      stage.grid(1);
      armEnds.forEach((end, i) => {
        drawArm(stage, end, { color: colors.obstacle, alpha: 0.35, label: ['Start', 'Goal'][i] });
      });
      drawObstacles(stage, discs);
      drawArm(stage, armPose());
    },
  });
  function sprinkle(center, first = false) {
    if (values.brush === 'erase') {
      discs = discs.filter((disc) => distance(disc.center, center) > disc.radius + 0.08);
      map.update(discs);
      return restart();
    }
    const disc = { center, radius: 0.12 };
    if (!first && distance(center, discs.at(-1)?.center ?? [9, 9]) < 0.09) return;
    // Leave the start and goal poses clear.
    if (armEnds.some((end) => clearance(end, [disc]) < 0.03)) return;
    discs = [...discs, disc];
    map.update([disc], { added: true });
    restart();
  }

  const loop = createLoop(ui.demo, (seconds) => {
    if (travel !== null) {
      // The path is found: move the arm along it at a steady rate.
      let left = seconds * 1.2;
      while (left > 0 && travel < path.length - 1) {
        const i = Math.floor(travel);
        const length = euclidean(path[i], path[i + 1]) || 1e-9;
        const rest = (i + 1 - travel) * length;
        travel = left < rest ? travel + left / length : i + 1;
        left -= rest;
      }
      if (travel >= path.length - 1) play(false);
    } else {
      due += seconds * 10 ** values.speed;
      for (; due >= 1; due--) step();
    }
    show();
  });
  function play(on) {
    if (on) loop.play();
    else loop.pause();
    setText(ui.get('play'), on ? 'Pause' : 'Play');
  }

  // The design goal: both planners on this map, with the same seeds.
  const strip = createStage(ui.get('strip'), {
    bounds: [0, 100, 0, 30],
    draw(stage) {
      const small = stage.canvas.clientWidth < 500;
      const left = (small ? 42 : 90) / stage.scale;
      const right = 100 - 50 / stage.scale;
      const { MIN, CAP } = judge;
      const x = (n) =>
        left + (Math.log10(Math.max(n, MIN) / MIN) / Math.log10(CAP / MIN)) * (right - left);
      const height = stage.canvas.clientHeight / stage.scale;
      const y = [0.24, 0.56].map((share) => 30 - share * height);
      const base = 30 - 0.76 * height;
      for (const tick of [10, 100, 1000]) {
        stage.line([[x(tick), base], [x(tick), 30]], { stroke: colors.grid, width: 1 }); // prettier-ignore
        stage.text([x(tick), base], `${tick}`, { size: 12, color: colors.soft, offset: [0, 9] });
      }
      stage.text([100, base], 'gave up', { size: 12, color: colors.soft, align: 'right', offset: [0, 9] }); // prettier-ignore
      ['one', 'two'].forEach((planner, row) => {
        const name = small ? ['One', 'Two'][row] : ['One tree', 'Two trees'][row];
        stage.text([0, y[row]], name, { size: 13, align: 'left' });
        const target = x(row ? judge.QUICK : judge.STRUGGLE);
        const [bar, end] = row ? [left, target] : [target, 100];
        const half = 11 / stage.scale;
        stage.polygon([[bar, y[row] - half], [end, y[row] - half], [end, y[row] + half], [bar, y[row] + half]], { fill: '#cfe9d6' }); // prettier-ignore
        if (!results) return;
        const counts = results[planner];
        counts.forEach((count, i) => {
          // Stagger the dots, so that equal counts don't hide each other.
          const at = [
            count === Infinity ? 100 - 22 / stage.scale : x(count),
            y[row] + (((i % 3) - 1) * 5) / stage.scale,
          ];
          if (count === Infinity) stage.text(at, '×', { size: 16, color: TREE_COLORS[row] });
          else stage.circle(at, 4, { fill: TREE_COLORS[row], stroke: colors.surface, width: 1 });
        });
        const middle = median(counts);
        if (counts.length > 0 && middle !== Infinity) {
          const [mx, my] = stage.px([x(middle), y[row]]);
          stage.ctx.fillStyle = colors.ink;
          stage.ctx.fillRect(mx - 1.5, my - 14, 3, 28);
        }
      });
    },
  });

  function cancel() {
    clearTimeout(judging);
    judging = 0;
  }
  /** Runs one seed at a time, so that the page stays responsive on a slow phone. */
  function compare() {
    cancel();
    const task = floor.problem(...ends);
    results = { one: [], two: [] };
    if (!floor.reachable(...ends)) {
      strip.redraw();
      return setGoal(
        ui.get('goal'),
        false,
        'the goal is sealed off, so no planner can reach it. Leave a way through.',
      );
    }
    const next = () => {
      const count = results.one.length;
      if (count < judge.SEEDS) {
        const run = judge.run(task, count + 1);
        results.one.push(run.one);
        results.two.push(run.two);
        judging = setTimeout(next, 0);
        setText(
          ui.get('goal'),
          `Comparing the planners on your map: seed ${count + 1} of ${judge.SEEDS}.`,
        );
        ui.get('goal').classList.remove('reached');
      } else {
        judging = 0;
        setGoal(ui.get('goal'), ...judge.verdict(results));
      }
      strip.redraw();
    };
    next();
  }
  function compareSoon() {
    cancel();
    judging = setTimeout(compare, 250);
  }

  function load(preset) {
    floor.cells.fill(0);
    paintStrokes(floor, MAPS[preset] ?? []);
    ends = [START, GOAL];
    image.update();
    compare();
  }
  function setView() {
    ui.demo.querySelectorAll('[data-view]').forEach((part) => {
      const shown = part.dataset.view === (isArm() ? 'arm' : 'floor');
      part.hidden = !shown;
      part.style.display = shown ? '' : 'none'; // labels set their own display
    });
  }

  const controls = bindControls(ui.form, (_, name) => {
    if (name === 'brush' || name === 'speed') return;
    if (!name) {
      seed = 1;
      discs = armHome;
      map.update(discs);
    }
    if (!name || name === 'preset') load(values.preset);
    setView();
    restart();
  });
  const { values } = controls;
  ui.get('play').addEventListener('click', () => {
    if (travel !== null && travel >= path.length - 1) travel = 0;
    else if (over && travel === null) restart();
    play(!loop.playing);
  });
  ui.get('step').addEventListener('click', () => {
    play(false);
    if (over) restart();
    step();
    show();
  });
  ui.get('seed').addEventListener('click', () => {
    const playing = loop.playing;
    seed++;
    restart();
    play(playing);
  });
  ui.get('shortcut').addEventListener('click', () => {
    jagged ??= path;
    path = shortcut(path, { edgeFree: problem().edgeFree, random, iterations: 40 });
    if (isArm()) travel = 0;
    show();
  });
  map.update(discs);
  setView();
  load(values.preset);
  restart();
}

function shortcutDemo() {
  const ui = find('shortcut-demo');
  const floor = createFloor();
  paintStrokes(floor, MAPS.posts);
  const image = createFloorImage(floor);
  image.update();
  const problem = floor.problem([1, 1], [11, 7]);
  let seed, random, original, path, last, tries;
  const plot = createPlot(ui.get('plot'), {
    title: 'Speed along each axis',
    xLabel: 'Time at a steady 1 m/s (s)',
    yLabel: 'm/s',
    height: 200,
  });

  function restart(next) {
    seed = next;
    random = createRandom(seed);
    original = path = planPath({ ...problem, random });
    last = null;
    tries = 0;
    show();
  }
  function attempt() {
    tries++;
    last = tryShortcut(path, { edgeFree: problem.edgeFree, random });
    path = last.path;
  }
  function show() {
    stage.redraw();
    const speeds = [[], []];
    let time = 0;
    path.slice(1).forEach((to, i) => {
      const length = distance(path[i], to);
      if (length < 1e-9) return;
      [0, 1].forEach((axis) => {
        const speed = (to[axis] - path[i][axis]) / length;
        speeds[axis].push([time, speed], [time + length, speed]);
      });
      time += length;
    });
    plot.render({
      series: [
        { name: 'Across', points: speeds[0] },
        { name: 'Up', points: speeds[1], dash: [6, 4] },
      ],
      x: [0, pathLength(original)],
      y: [-1.1, 1.1],
    });
    const outcome = {
      cut: 'The line was clear, so the corner is gone.',
      blocked: 'The line hits an obstacle, so nothing changed.',
      skipped: 'Both points were on the same straight piece, so there was nothing to cut.',
    };
    setText(
      ui.status,
      `${tries} tries. Length ${pathLength(path).toFixed(1)} m, from ${pathLength(original).toFixed(1)} m. ${last ? outcome[last.result] : ''}`.trim(),
    );
  }
  const stage = createStage(ui.get('stage'), {
    bounds: FLOOR_BOUNDS,
    draw(stage) {
      image.draw(stage);
      stage.line(original, { stroke: colors.soft, width: 2, dash: [4, 5] });
      stage.line(path, { stroke: colors.accent, width: 4 });
      path.forEach((pose) => stage.circle(pose, 3.5, { fill: colors.accent }));
      if (last) {
        const blocked = last.result === 'blocked';
        const color = blocked ? colors.bad : colors.good;
        stage.line(last.line, { stroke: color, width: 2.5, dash: blocked ? [3, 5] : [] });
        last.line.forEach((end) => stage.circle(end, 6, { fill: colors.surface, stroke: color }));
        if (blocked) {
          const middle = lerp(...last.line, 0.5);
          stage.text(middle, '×', { color, size: 24, weight: 600 });
        }
      }
      [original[0], original.at(-1)].forEach((end, i) => {
        stage.circle(end, 8, { fill: colors.ink });
        stage.text(end, ['Start', 'Goal'][i], { weight: 600, offset: [0, i ? 20 : -20] });
      });
    },
  });
  bindControls(ui.form, (_, name) => {
    if (!name) restart(1);
  });
  ui.get('one').addEventListener('click', () => {
    attempt();
    show();
  });
  ui.get('many').addEventListener('click', () => {
    for (let i = 0; i < 40; i++) attempt();
    show();
  });
  ui.get('seed').addEventListener('click', () => restart(seed + 1));
  restart(1);
}

gridDemo();
treeDemo();
metricDemo();
searchDemo();
shortcutDemo();
