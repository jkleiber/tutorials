import './site.js';
import 'katex/dist/katex.min.css';
import '../styles/trajectory-optimization.css';
import { sample, segmentCount } from './b-splines-math.js';
import { ARM, clampPose, poseFor } from './configuration-space-math.js';
import {
  ROOM,
  createPoseMap,
  drawArm,
  drawCross,
  drawObstacles,
} from './configuration-space-map.js';
import {
  blockedEnd,
  clearance,
  closestMoment,
  createOptimizer,
  createProblem,
  defaults,
  dependencies,
  finish,
  limitUse,
  lineGuess,
  mainScene,
  optimize,
  searchGuess,
  staysClear,
} from './trajectory-optimization-math.js';
import { armPoints } from './lib/arm.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createLoop } from './lib/loop.js';
import { createPlot } from './lib/plot.js';
import { createStage } from './lib/stage.js';
import { clamp, norm, scale } from './lib/vec.js';
import { createPlayer } from './play-time.js';

const [blue, orange, green] = colors.series;
const range = (count) => Array.from({ length: count }, (_, i) => i);
const tip = (pose) => armPoints(pose, ARM.lengths).at(-1);
const percent = (fraction) => `${Math.round(fraction * 100)}%`;

function parts(id) {
  const demo = document.getElementById(id);
  return {
    demo,
    form: demo.querySelector('form'),
    get: (name) => demo.querySelector(`[data-${name}]`),
  };
}

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

/** Fills a table body. A cell is text, or [text, class]. The first of each row is its heading. */
function fillRows(body, rows) {
  body.replaceChildren(
    ...rows.map((cells) => {
      const row = document.createElement('tr');
      cells.forEach((cell, i) => {
        const [text, style] = [cell].flat();
        const element = document.createElement(i === 0 ? 'th' : 'td');
        if (i === 0) element.scope = 'row';
        element.textContent = text;
        if (style) element.className = style;
        row.append(element);
      });
      return row;
    }),
  );
}

/** The pose at `progress` (0 to 1) along a motion. */
const poseAt = (points, progress) => sample(points, 1, progress * segmentCount(points)).position;
const posesAlong = (points, count) => range(count + 1).map((i) => poseAt(points, i / count));

/** Where the optimizer looks for torque and collisions. */
const knots = (points) => posesAlong(points, segmentCount(points));

const NAMES = {
  position: 'joint range',
  velocity: 'speed limit',
  torque: 'torque limit',
  clearance: 'collision',
};
const STATUS = {
  running: 'Working',
  converged: 'Converged',
  stuck: 'Gave up',
  stopped: 'Out of iterations',
};

// One path, many trajectories
{
  const { demo, form, get } = parts('timing-demo');
  const problem = { ...createProblem(mainScene), obstacles: [] };
  const ease = (t) => t * t * (3 - 2 * t);
  const timings = {
    even: ease,
    rush: (t) => ease(clamp(t / 0.55, 0, 1)),
    wait: (t) => ease(clamp((t - 0.45) / 0.55, 0, 1)),
  };
  const motion = () => {
    const { segments, start, goal } = problem;
    const points = range(segments + 3).map((i) => {
      const s = timings[controls.values.timing](clamp((i - 2) / (segments - 2), 0, 1));
      return start.map((angle, joint) => angle + s * (goal[joint] - angle));
    });
    return { points, duration: controls.values.duration };
  };
  const plot = (name, title) =>
    createPlot(demo.querySelector(`[data-plot="${name}"]`), {
      title,
      xLabel: 'Time (s)',
      yLabel: '(% of limit)',
      height: 190,
    });
  const plots = { velocity: plot('speed', 'Speed'), torque: plot('torque', 'Torque') };
  let current;
  const stage = createStage(get('room'), {
    bounds: [-1.4, 2, -0.3, 2],
    draw() {
      const { points, duration } = current;
      stage.grid(0.5);
      stage.line(posesAlong(points, 100).map(tip), { stroke: blue, width: 3 });
      posesAlong(points, 12).forEach((pose) => drawArm(stage, pose, { alpha: 0.12 }));
      posesAlong(points, 12).forEach((pose) => stage.circle(tip(pose), 4, { fill: orange }));
      drawArm(stage, poseAt(points, clamp(player.time / duration, 0, 1)));
    },
  });
  const update = () => {
    current = motion();
    const { duration } = current;
    const samples = limitUse(problem, current, 4);
    const over = [];
    for (const [name, target] of Object.entries(plots)) {
      const series = ['Shoulder', 'Elbow'].map((label, joint) => ({
        name: label,
        dash: joint ? [6, 4] : [],
        points: samples.map((s) => [s.time, s[name][joint] * 100]),
      }));
      const largest = Math.max(...samples.flatMap((s) => s[name].map(Math.abs)));
      const top = [150, 300, 600, 1200, 2400].find((value) => value > largest * 100) ?? 5000;
      target.render({
        series,
        x: [0, 4],
        y: [-top, top],
        limits: [{ value: 100, label: 'Limit' }, { value: -100 }],
        cursor: player.time,
      });
      if (largest > 1) over.push(`${NAMES[name]} (${percent(largest)})`);
    }
    setText(
      get('status'),
      over.length
        ? `Same path, but this timing breaks the ${over.join(' and the ')}.`
        : `The arm can follow this timing. It takes ${duration.toFixed(1)} s.`,
    );
    stage.redraw();
  };
  const player = createPlayer(demo, {
    duration: () => controls.values.duration,
    show: () => update(),
  });
  const controls = bindControls(form, () => player.seek());
  update();
}

// Fast against gentle
{
  const { form, get, demo } = parts('cost-demo');
  const free = { velocity: false, torque: false, clearance: false };
  const solve = (smoothness) => {
    const problem = { ...createProblem(mainScene, free), smoothness };
    return optimize(problem, lineGuess(problem));
  };
  const series = ({ points, duration }) => {
    const segments = segmentCount(points);
    const time = duration / segments;
    return range(segments + 1).map((i) => [
      i * time,
      sample(points, time, i * time).acceleration[0],
    ]);
  };
  const usual = solve(defaults.smoothness);
  const plot = createPlot(demo.querySelector('[data-plot]'), {
    title: 'Acceleration of the shoulder',
    xLabel: 'Time (s)',
    yLabel: '(rad/s²)',
  });
  const update = () => {
    const weight = 10 ** controls.values.weight;
    const result = solve(weight);
    const yours = series(result);
    const peak = Math.max(...yours.map(([, a]) => Math.abs(a)));
    plot.render({
      series: [
        { name: 'Your weight', points: yours },
        { name: 'Weight 0.001', points: series(usual), dash: [6, 4] },
      ],
    });
    setText(
      get('status'),
      `With a jerk weight of ${Number(weight.toPrecision(2))}, the best motion takes ${result.duration.toFixed(2)} s and accelerates at up to ${peak.toFixed(0)} rad/s².`,
    );
  };
  const controls = bindControls(form, update);
  update();
}

// Each cost has few neighbours
{
  const { form, get } = parts('pattern-demo');
  const problem = { ...createProblem(mainScene), segments: 15 };
  const points = lineGuess(problem).points.map((p, i) => [p[0] + 0.05 * (i % 3), p[1]]);
  const count = 2 * (problem.segments - 3); // free unknowns, without the duration
  const terms = dependencies(problem, points);
  const connect = (list) => {
    const cells = new Set();
    for (const { unknowns, duration } of list) {
      const all = duration ? [...unknowns, count] : unknowns;
      for (const row of all) for (const column of all) cells.add(row * (count + 1) + column);
    }
    return cells;
  };
  const everything = connect(terms).add(count * (count + 1) + count);
  const chosen = () =>
    controls.values.kind === 'duration'
      ? [{ unknowns: [], duration: true }]
      : terms.filter(
          ({ kind, point }) => kind === controls.values.kind && point === controls.values.place,
        );
  const touched = () => [...new Set(chosen().flatMap(({ unknowns }) => unknowns))];

  const row = createStage(get('points'), {
    bounds: [-0.7, problem.segments + 2.7, -2.6, 1],
    draw() {
      const active = new Set(touched().map((unknown) => 3 + Math.floor(unknown / 2)));
      row.line([[0, 0], [problem.segments + 2, 0]], { stroke: colors.obstacle, dash: [5, 5] }); // prettier-ignore
      points.forEach((_, i) => {
        const fixed = i < 3 || i >= problem.segments;
        const style = active.has(i)
          ? { fill: orange, stroke: colors.ink }
          : { fill: fixed ? colors.obstacle : colors.surface, stroke: colors.ink, width: 1.5 };
        row.circle([i, 0], active.has(i) ? 7 : 5, style);
      });
      row.text([1, 0], 'Start', { size: 13, offset: [0, 24], color: colors.soft });
      row.text([problem.segments + 1, 0], 'Goal', {
        size: 13,
        offset: [0, 24],
        color: colors.soft,
      });
    },
  });
  const matrix = createStage(get('matrix'), {
    bounds: [0, count + 1, 0, count + 1],
    draw() {
      const active = connect(chosen());
      const { ctx } = matrix;
      const size = matrix.scale;
      for (let r = 0; r <= count; r++) {
        for (let c = 0; c <= count; c++) {
          const cell = r * (count + 1) + c;
          ctx.fillStyle = active.has(cell) ? orange : everything.has(cell) ? '#b9d3f3' : '#f1f3f6';
          ctx.fillRect(c * size + 1, r * size + 1, size - 2, size - 2);
          if (active.has(cell)) {
            // A mark as well as a colour.
            ctx.fillStyle = colors.ink;
            ctx.fillRect((c + 0.5) * size - 1.5, (r + 0.5) * size - 1.5, 3, 3);
          }
        }
      }
    },
  });
  const update = () => {
    const { kind } = controls.values;
    form.elements.place.disabled = kind === 'duration';
    const unknowns = touched();
    const controlPoints = new Set(unknowns.map((unknown) => Math.floor(unknown / 2))).size;
    const timed = chosen().some(({ duration }) => duration);
    const text =
      kind === 'duration'
        ? 'The duration cost depends on one number only: the duration.'
        : `This depends on ${controlPoints} of the ${count / 2} free control points${timed ? ', and on the duration' : ', but not on the duration'}.`;
    setText(
      get('status'),
      `${text} All of them together fill ${everything.size} of the ${(count + 1) ** 2} squares.`,
    );
    row.redraw();
    matrix.redraw();
  };
  const controls = bindControls(form, update);
  update();
}

// Several guesses
{
  const { form, get } = parts('guess-demo');
  const problem = createProblem({
    start: [-2.4, -0.9],
    goal: [-0.5, -0.8],
    center: [-0.45, -1.4],
    radius: 0.2,
  });
  const most = 6;
  let tries = [];
  const map = createPoseMap(get('map'), {
    draw() {
      tries.forEach(({ guess, result }, i) => {
        const last = i === tries.length - 1;
        if (last) map.line(posesAlong(guess.points, 100), { stroke: colors.ink, dash: [3, 5] });
        map.line(posesAlong(result.points, 200), {
          stroke: result.ok ? blue : colors.bad,
          width: last ? 4 : 2,
          alpha: last ? 1 : 0.4,
        });
        if (last && !result.ok) map.cross(closestMoment(problem, result.points).pose);
      });
      map.marker(problem.start, 'Start', green);
      map.marker(problem.goal, 'Goal', colors.accent);
    },
  });
  const next = get('next');
  const update = () => {
    const passed = tries.filter(({ result }) => result.ok);
    const best = Math.min(...passed.map(({ result }) => result.duration));
    const worst = Math.max(...passed.map(({ result }) => result.duration));
    fillRows(
      get('rows'),
      tries.map(({ result }, i) => [
        i === 0 ? 'Straight' : `Search ${i}`,
        `${result.duration.toFixed(2)} s`,
        result.ok
          ? [result.duration === best ? '✓ fastest' : '✓ passed', 'pass']
          : ['✗ failed', 'fail'],
      ]),
    );
    setText(
      get('status'),
      tries.length === 0
        ? 'No guesses yet.'
        : tries.length === 1
          ? 'The motion from the straight line still goes through the obstacle, at the cross. Try another guess.'
          : `${passed.length} of ${tries.length} guesses led to a motion that passed. The fastest takes ${best.toFixed(2)} s, and the slowest ${worst.toFixed(2)} s.`,
    );
    next.disabled = tries.length === most;
    map.redraw();
  };
  next.addEventListener('click', () => {
    const guess = tries.length === 0 ? lineGuess(problem) : searchGuess(problem, tries.length);
    tries.push({ guess, result: optimize(problem, guess) });
    update();
  });
  bindControls(form, () => {
    tries = [];
    update();
  });
  map.update(problem.obstacles);
  update();
}

// Looking between the samples
{
  const { form, get } = parts('check-demo');
  const problem = createProblem({
    start: [0.15, 0.2],
    goal: [2.75, 0.2],
    center: [0.35, 1.55],
    radius: 0.04,
  });
  const { points } = lineGuess(problem);
  const looks = () => {
    const { count } = controls.values;
    return range(count).map((i) => poseAt(points, i / (count - 1)));
  };
  const stage = createStage(get('room'), {
    bounds: [-2, 2, -0.3, 2],
    draw() {
      drawObstacles(stage, problem.obstacles);
      stage.line(posesAlong(points, 100).map(tip), { stroke: colors.obstacle, dash: [4, 5] });
      for (const pose of looks()) {
        const hit = clearance(problem, pose) <= 0;
        drawArm(stage, pose, { color: hit ? colors.bad : blue, alpha: hit ? 0.9 : 0.3 });
        if (hit) drawCross(stage, problem.obstacles[0].center);
      }
    },
  });
  const update = () => {
    const hits = looks().filter((pose) => clearance(problem, pose) <= 0).length;
    setText(
      get('samples'),
      hits
        ? `Looking at ${controls.values.count} moments: ${hits} of them ${hits === 1 ? 'hits' : 'hit'} the post.`
        : `Looking at ${controls.values.count} moments: all of them are clear.`,
    );
    setText(
      get('between'),
      staysClear(problem, points)
        ? 'Looking in between as well: the motion is clear.'
        : 'Looking in between as well: the arm hits the post.',
    );
    stage.redraw();
  };
  const controls = bindControls(form, update);
  update();
}

// The optimizer
{
  const { demo, form, get } = parts('optimizer-demo');
  const state = {
    scene: { ...mainScene },
    guess: null, // the first guess, or null if the search found none
    optimizer: null,
    history: [],
    results: {}, // the checked motion for each kind of guess, for this scene
    contact: null,
    progress: 0, // of the arm along the motion
  };
  let problem;
  let trouble = ''; // why there is nothing to optimize
  let timer = 0;

  /** The gripper of one end follows the pointer, with the elbow bent the way it is now. */
  const gripperHandle = (end) => ({
    position: () => tip(state.scene[end]),
    move(point) {
      const pose = state.scene[end];
      const reach = clamp(norm(point), 0.35, ARM.lengths[0] + ARM.lengths[1] - 1e-3);
      const target = scale(point, reach / (norm(point) || 1));
      const moved = poseFor(target, pose[1] < 0 ? -1 : 1, 0);
      if (!moved) return;
      state.scene[end] = clampPose(moved);
      sceneChanged();
    },
  });
  const room = createStage(get('room'), {
    bounds: ROOM,
    handles: [
      gripperHandle('start'),
      gripperHandle('goal'),
      {
        position: () => state.scene.center,
        move(point) {
          // Keep the obstacle off the arm's base, where nothing could ever move.
          const least = state.scene.radius + ARM.radius + 0.05;
          const away = norm(point);
          state.scene.center = away < least ? scale(point, least / (away || 1)) : point;
          if (away === 0) state.scene.center = [0, least];
          sceneChanged();
        },
      },
    ],
    draw() {
      const { scene, guess, optimizer, contact, progress } = state;
      room.grid();
      drawObstacles(room, problem.obstacles);
      drawArm(room, scene.start, { color: green, alpha: 0.35 });
      drawArm(room, scene.goal, { color: colors.accent, alpha: 0.35 });
      if (optimizer) {
        const { points } = optimizer;
        room.line(posesAlong(guess.points, 100).map(tip), { stroke: colors.soft, dash: [3, 5] });
        room.line(posesAlong(points, 200).map(tip), { stroke: blue, width: 3 });
        knots(points).forEach((pose) => room.circle(tip(pose), 2.5, { fill: colors.ink }));
        if (contact) {
          drawArm(room, contact, { color: colors.bad, alpha: 0.75 });
          drawCross(room, tip(contact));
        }
        if (progress > 0) drawArm(room, poseAt(points, progress));
      }
      for (const [end, label] of [
        ['start', 'Start'],
        ['goal', 'Goal'],
      ]) {
        // Keep the label inside the drawing.
        const [x, y] = tip(scene[end]);
        const align = x > 1.5 ? 'right' : x < -1.5 ? 'left' : 'center';
        const side = { right: 8, left: -8, center: 0 }[align];
        room.text([x, y], label, { weight: 600, align, offset: [side, y > 1.7 ? 22 : -20] });
      }
    },
  });
  const mapHandle = (end) => ({
    position: () => state.scene[end],
    move(pose) {
      state.scene[end] = pose;
      sceneChanged();
    },
  });
  const map = createPoseMap(get('map'), {
    handles: [mapHandle('start'), mapHandle('goal')],
    draw() {
      const { scene, guess, optimizer, contact, progress } = state;
      if (optimizer) {
        const { points } = optimizer;
        map.line(posesAlong(guess.points, 100), { stroke: colors.soft, dash: [3, 5] });
        map.line(posesAlong(points, 200), { stroke: blue, width: 3 });
        for (const pose of knots(points)) map.line([pose, pose], { stroke: colors.ink, width: 5 });
        if (contact) map.cross(contact);
        if (progress > 0)
          map.line(Array(2).fill(poseAt(points, progress)), { stroke: orange, width: 14 });
      }
      map.marker(scene.start, 'Start', green);
      map.marker(scene.goal, 'Goal', colors.accent);
    },
  });

  const plot = (name, title, yLabel) =>
    createPlot(demo.querySelector(`[data-plot="${name}"]`), {
      title,
      xLabel: 'Iteration',
      yLabel,
      height: 190,
    });
  const durationPlot = plot('duration', 'Duration', '(s)');
  const violationPlot = plot('violation', 'Over the limit', '(%)');
  const gapPlot = plot('gap', 'Too close to the obstacle', '(cm)');

  const buttons = {
    play: get('play'),
    step: get('step'),
    finish: get('finish'),
    motion: get('motion'),
  };
  const running = () => state.optimizer?.status === 'running';

  function record() {
    const { iterations, duration, violation } = state.optimizer;
    state.history.push({ iterations, duration, violation });
  }

  /** One iteration. After the last one, the separate check has its say. */
  function iterate() {
    const { optimizer } = state;
    optimizer.step();
    record();
    if (optimizer.status === 'running') return;
    const result = finish(problem, optimizer);
    state.results[controls.values.guess] = { ...result, status: optimizer.status };
    showContact();
  }

  function showContact() {
    const result = state.results[controls.values.guess];
    state.contact = result?.problems.includes('clearance')
      ? closestMoment(problem, state.optimizer.points).pose
      : null;
  }

  /** Back to the first guess for the present scene and switches. */
  function restart() {
    clearTimeout(timer);
    optimizing.pause();
    moving.pause();
    Object.assign(state, { guess: null, optimizer: null, history: [], contact: null, progress: 0 });
    trouble = '';
    const end = blockedEnd(problem);
    if (end && problem.use.clearance) {
      trouble = `The arm touches the obstacle at its ${end}. Move the ${end} or the obstacle apart, and there will be something to plan.`;
    } else {
      state.guess = controls.values.guess === 'line' ? lineGuess(problem) : searchGuess(problem);
      if (state.guess) {
        state.optimizer = createOptimizer(problem, state.guess);
        record();
      } else {
        trouble =
          'The path search found no way round that keeps 2 cm from the obstacle. There may not be one: try moving something.';
        state.results.path = { ok: false, problems: [], noPath: true };
      }
    }
    update();
  }

  /** A new scene or new limits: earlier results no longer count. */
  function sceneChanged() {
    const { speed, torque, collision } = controls.values;
    problem = createProblem(state.scene, { velocity: speed, torque, clearance: collision });
    state.results = {};
    map.update(problem.obstacles);
    if (controls.values.guess === 'line') return restart();
    // A search that fails takes a moment, so wait until the dragging pauses.
    optimizing.pause();
    moving.pause();
    Object.assign(state, { guess: null, optimizer: null, history: [], contact: null, progress: 0 });
    trouble = 'Searching for a path…';
    clearTimeout(timer);
    timer = setTimeout(restart, 150);
    update();
  }

  function describeCheck(result) {
    const { use } = problem;
    const all = use.velocity && use.torque && use.clearance;
    if (!result) return ['Separate check: runs when the optimizer has finished.', ''];
    if (result.ok) {
      return [
        `Separate check: passed ✓ The motion takes ${result.duration.toFixed(2)} s.${all ? '' : ' Limits that are switched off were not checked.'}`,
        'pass',
      ];
    }
    if (result.noPath) return ['Separate check: nothing to check, because there is no path.', ''];
    const reasons = result.problems.map((kind) => NAMES[kind]).join(', ');
    const jumped = result.status === 'converged' && result.problems.includes('clearance');
    const why = jumped
      ? ' At the dots, where the optimizer looks, the arm is clear. In between, it goes through the obstacle (red arm and cross).'
      : '';
    return [`Separate check: failed ✗ (${reasons}).${why}`, 'fail'];
  }

  function update() {
    const { optimizer, history, results } = state;
    const { use } = problem;
    const guess = controls.values.guess;
    const { violation } = optimizer ?? {};
    const amount = (kind) => {
      if (kind !== 'position' && !use[kind]) return 'off';
      if (!violation) return '-';
      if (kind === 'clearance') return `${(violation.clearance * 100).toFixed(1)} cm too close`;
      return `${(violation[kind] * 100).toFixed(1)}% over`;
    };
    fillRows(get('violations'), [
      ['Speed', amount('velocity')],
      ['Torque', amount('torque')],
      ['Collision', amount('clearance')],
      ['Joint range', amount('position')],
    ]);
    setText(
      get('progress'),
      optimizer
        ? `${STATUS[optimizer.status]}. Iteration ${optimizer.iterations}, duration ${optimizer.duration.toFixed(2)} s.`
        : trouble,
    );
    const [text, style] = describeCheck(results[guess]);
    setText(get('verdict'), text);
    get('verdict').className = `verdict wide ${style}`;

    const summary = (result) => {
      if (!result) return ['-', 'not run'];
      if (result.noPath) return ['No path', '-'];
      return [
        STATUS[result.status],
        result.ok
          ? [`✓ ${result.duration.toFixed(2)} s`, 'pass']
          : [`✗ ${result.problems.map((kind) => NAMES[kind]).join(', ')}`, 'fail'],
      ];
    };
    fillRows(get('results'), [
      ['Straight line', ...summary(results.line)],
      ['Path search', ...summary(results.path)],
    ]);

    const allOn = use.velocity && use.torque && use.clearance;
    const { line, path } = results;
    setGoal(
      demo.querySelector('.goal'),
      Boolean(allOn && line && !line.ok && path?.ok),
      !allOn
        ? 'switch on all three limits first.'
        : !line && !path
          ? 'run both guesses on the same scene to the end.'
          : line?.ok
            ? 'the straight line works here. Move the start, the goal or the obstacle.'
            : path && !path.ok
              ? 'path search has to succeed here. Move the start, the goal or the obstacle.'
              : !path
                ? 'the straight line fails here. Now run the path search on this scene.'
                : !line
                  ? 'path search works here. Now run the straight line on this scene.'
                  : `the straight line fails here, and path search finds a motion of ${path.duration.toFixed(2)} s.`,
    );

    const trace = (name, value) => ({
      name,
      points: history.map((entry) => [entry.iterations, value(entry)]),
    });
    const x = [0, Math.max(10, history.length - 1)];
    durationPlot.render({ series: [trace('Duration', (entry) => entry.duration)], x });
    violationPlot.render({
      series: [
        trace('Speed', (entry) => entry.violation.velocity * 100),
        { ...trace('Torque', (entry) => entry.violation.torque * 100), dash: [6, 4] },
      ],
      x,
    });
    gapPlot.render({
      series: [trace('Collision', (entry) => entry.violation.clearance * 100)],
      x,
    });

    buttons.play.disabled = buttons.step.disabled = buttons.finish.disabled = !running();
    buttons.motion.disabled = !optimizer;
    buttons.play.textContent = optimizing.playing ? 'Pause' : 'Play optimizer';
    buttons.motion.textContent = moving.playing ? 'Pause motion' : 'Play motion';
    room.redraw();
    map.redraw();
  }

  let waited = 0;
  const optimizing = createLoop(demo, (seconds) => {
    waited += seconds;
    if (waited < 0.1) return;
    waited = 0;
    iterate();
    if (!running()) optimizing.pause();
    update();
  });
  const moving = createLoop(demo, (seconds) => {
    // Anything longer than 5 s is played faster.
    const duration = Math.min(state.optimizer.duration, 5);
    state.progress = Math.min(state.progress + seconds / duration, 1);
    if (state.progress === 1) moving.pause();
    update();
  });
  const pauseAll = () => {
    optimizing.pause();
    moving.pause();
    state.progress = 0;
  };
  buttons.play.addEventListener('click', () => {
    const start = !optimizing.playing;
    pauseAll();
    if (start) optimizing.play();
    update();
  });
  buttons.step.addEventListener('click', () => {
    pauseAll();
    iterate();
    update();
  });
  buttons.finish.addEventListener('click', () => {
    pauseAll();
    while (running()) iterate();
    update();
  });
  buttons.motion.addEventListener('click', () => {
    optimizing.pause();
    if (moving.playing) moving.pause();
    else {
      if (state.progress === 1) state.progress = 0;
      moving.play();
    }
    update();
  });

  const controls = bindControls(form, (_, name) => {
    if (!name) state.scene = { ...mainScene };
    if (name === 'guess') restart();
    else sceneChanged();
  });
  sceneChanged();
}
