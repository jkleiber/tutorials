import './site.js';
import 'katex/dist/katex.min.css';
import {
  applyBoundary,
  bezier,
  boundaryPoints,
  checkCourse,
  controlTimes,
  convexHull,
  course,
  derivativePoints,
  locate,
  sample,
  samplePath,
  segmentCount,
  weights,
} from './b-splines-math.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createLoop } from './lib/loop.js';
import { createPlot } from './lib/plot.js';
import { createStage } from './lib/stage.js';
import { add, distance, lerp, norm, scale, sub } from './lib/vec.js';

const [blue, orange, green] = colors.series;
const copy = (points) => points.map((point) => [...point]);

/** Finds the parts of a demo. */
function parts(id) {
  const root = document.getElementById(id);
  return {
    root,
    form: root.querySelector('form'),
    canvas: root.querySelector('canvas'),
    readout: root.querySelector('[data-readout]'),
    goal: root.querySelector('.goal'),
    plot: (name) => root.querySelector(`[data-plot="${name}"]`),
  };
}

/** Handles that drag the points of `state.points` listed in `indices`. */
const pointHandles = (state, indices, moved) =>
  indices.map((i) => ({
    position: () => state.points[i],
    move(point) {
      state.points[i] = point;
      moved(i);
    },
  }));

const range = (count) => Array.from({ length: count }, (_, i) => i);

/** The smallest of a few round numbers that `values` fit in, so that a plot's scale stays put. */
const fitAxis = (values, steps) => {
  const largest = Math.max(...values.map(Math.abs));
  const top = steps.find((step) => step >= largest) ?? largest * 1.05;
  return [-top, top];
};

/** One axis of a derivative against time, along with its control values. */
function derivativeSeries(points, segmentTime, order, axis) {
  const quantity = ['position', 'velocity', 'acceleration'][order];
  const steps = segmentCount(points) * 16;
  const control = derivativePoints(points, segmentTime, order);
  const times = controlTimes(points, segmentTime, order);
  return [
    {
      name: 'Curve',
      color: blue,
      points: range(steps + 1).map((i) => {
        const time = (i / 16) * segmentTime;
        return [time, sample(points, segmentTime, time)[quantity][axis]];
      }),
    },
    {
      name: 'Control values',
      color: orange,
      dash: [5, 5],
      points: control.map((value, i) => [times[i], value[axis]]),
    },
  ];
}

// Pulling on a curve
{
  const { form, canvas, readout } = parts('pull-demo');
  const defaults = [
    [0.6, 1],
    [2, 3.4],
    [3.6, 1],
    [5, 4],
    [6.6, 1.2],
    [8, 3.6],
    [9.4, 1.4],
  ];
  const state = { points: copy(defaults), last: 3 };
  const stage = createStage(canvas, {
    bounds: [0, 10, 0, 5],
    handles: pointHandles(state, range(defaults.length), (i) => {
      if (i > 0 && i < defaults.length - 1) state.last = i;
      update();
    }),
    draw() {
      const { points, last } = state;
      stage.grid();
      if (controls.values.polygon) stage.line(points, { stroke: colors.obstacle, dash: [6, 5] });
      const [before, point, after] = points.slice(last - 1, last + 2);
      if (controls.values.copies === 1) {
        const middle = lerp(before, after, 0.5);
        stage.line([before, after], { stroke: green, width: 1.5, dash: [2, 5] });
        stage.line([middle, point], { stroke: green, width: 1.5 });
        stage.circle(middle, 4, { fill: green });
      }
      stage.line(samplePath(expanded()), { stroke: blue, width: 4 });
      stage.circle(nearest(), 6, { fill: orange });
      points.forEach((p, i) =>
        stage.text(p, String(i + 1), { offset: [0, p[1] > 0.6 ? 20 : -20], weight: 500 }),
      );
    },
  });
  const expanded = () => {
    const { points, last } = state;
    const copies = Array(controls.values.copies).fill(points[last]);
    return [...points.slice(0, last), ...copies, ...points.slice(last + 1)];
  };
  // Where the pulled point has the most say: a third of the way back to its neighbours.
  const nearest = () => {
    const spline = expanded();
    const time = state.last - 1 + (controls.values.copies - 1) / 2;
    return sample(spline, 1, time).position;
  };
  const update = () => {
    const gap = distance(nearest(), state.points[state.last]);
    readout.textContent = `At the orange dot, where point ${state.last + 1} pulls hardest, the curve is ${gap.toFixed(2)} m from the point.`;
    stage.redraw();
  };
  const controls = bindControls(form, (_, name) => {
    if (!name) Object.assign(state, { points: copy(defaults), last: 3 });
    update();
  });
  update();
}

// Four points at a time
{
  const { root, form, canvas, plot } = parts('four-demo');
  const defaults = [
    [0.6, 1.2],
    [1.6, 3.8],
    [3.4, 4.2],
    [4.4, 1.2],
    [6.2, 0.9],
    [7.2, 3.8],
    [8.8, 4],
    [9.4, 1.6],
  ];
  const state = { points: copy(defaults) };
  const weightPlot = createPlot(plot('weights'), {
    title: 'Weight of each point',
    xLabel: 'Progress through the piece',
    yLabel: '(%)',
    height: 190,
  });
  const stage = createStage(canvas, {
    bounds: [0, 10, 0, 5],
    handles: pointHandles(state, range(defaults.length), () => update()),
    draw() {
      const { points } = state;
      const { segment, fraction } = locate(points, 1, controls.values.progress);
      const active = points.slice(segment, segment + 4);
      stage.grid();
      stage.polygon(convexHull(active), { fill: blue, stroke: blue, width: 1, alpha: 0.15 });
      stage.line(samplePath(points), { stroke: colors.obstacle, width: 3 });
      stage.line(
        range(17).map((i) => sample(points, 1, segment + i / 16).position),
        { stroke: blue, width: 5 },
      );
      weights(fraction).forEach((weight, i) => {
        const p = active[i];
        stage.circle(p, 10 + weight * 22, { fill: orange, alpha: 0.35 });
        stage.text(p, `${Math.round(weight * 100)}%`, {
          offset: [0, p[1] > 1 ? 26 : -26],
          weight: 500,
        });
      });
      stage.circle(sample(points, 1, controls.values.progress).position, 8, { fill: colors.ink });
    },
  });
  const curves = range(4).map((i) => ({
    name: `${['1st', '2nd', '3rd', '4th'][i]} point`,
    dash: [[], [8, 4], [2, 4], [10, 3, 2, 3]][i],
    points: range(41).map((k) => [k / 40, weights(k / 40)[i] * 100]),
  }));
  const update = () => {
    const { fraction } = locate(state.points, 1, controls.values.progress);
    weightPlot.render({ series: curves, x: [0, 1], y: [0, 75], cursor: fraction });
    stage.redraw();
  };
  const controls = bindControls(form, (_, name) => {
    if (!name) {
      loop.pause();
      state.points = copy(defaults);
    }
    if (name === 'progress') loop.pause();
    play.textContent = loop.playing ? 'Pause' : 'Play';
    update();
  });
  const play = root.querySelector('[data-play]');
  const loop = createLoop(canvas, (seconds) => {
    const next = controls.values.progress + seconds * 0.6;
    controls.set({ progress: next > segmentCount(state.points) ? 0 : next });
    update();
  });
  play.addEventListener('click', () => {
    if (loop.playing) loop.pause();
    else loop.play();
    play.textContent = loop.playing ? 'Pause' : 'Play';
  });
  update();
}

// Edits stay local
{
  const { form, canvas, readout } = parts('local-demo');
  const defaults = range(9).map((i) => [0.6 + i * 1.1, i % 2 ? 3.4 : 1.8]);
  const state = { points: copy(defaults) };
  const pieces = segmentCount(defaults);
  /** The curve as `pieces` polylines. */
  const curve = (points) =>
    range(pieces).map((piece) =>
      range(17).map((i) =>
        controls.values.type === 'bezier'
          ? bezier(points, (piece + i / 16) / pieces)
          : sample(points, 1, piece + i / 16).position,
      ),
    );
  const changed = () => {
    const before = curve(defaults);
    return curve(state.points).map((piece, k) =>
      piece.some((point, i) => distance(point, before[k][i]) > 1e-9),
    );
  };
  const stage = createStage(canvas, {
    bounds: [0, 10, 0, 5],
    handles: pointHandles(state, range(defaults.length), () => update()),
    draw() {
      const moved = changed();
      stage.grid();
      stage.line(state.points, { stroke: colors.obstacle, width: 1.5, dash: [6, 5] });
      curve(defaults).forEach((piece) =>
        stage.line(piece, { stroke: colors.soft, width: 2, dash: [2, 5] }),
      );
      curve(state.points).forEach((piece, i) => {
        stage.line(piece, { stroke: moved[i] ? orange : blue, width: moved[i] ? 6 : 3 });
        stage.circle(piece[0], 3.5);
        if (i === pieces - 1) stage.circle(piece[16], 3.5);
      });
    },
  });
  const update = () => {
    const count = changed().filter(Boolean).length;
    readout.textContent = count
      ? `${count} of ${pieces} pieces changed (thick orange). ${pieces - count} are exactly as they were.`
      : 'Nothing has changed yet. Drag one point.';
    stage.redraw();
  };
  const controls = bindControls(form, (_, name) => {
    if (!name) state.points = copy(defaults);
    update();
  });
  update();
}

// Differences of neighbours
{
  const { form, canvas, plot, readout } = parts('difference-demo');
  const defaults = [0.5, 0.5, 0.5, 1.5, 3, 3.5, 3.5, 3.5];
  const segmentTime = 1;
  const times = controlTimes(defaults, segmentTime);
  const state = { heights: [...defaults] };
  const points = () => state.heights.map((height) => [height]);
  const options = { xLabel: 'Time (s)', height: 190 };
  const velocityPlot = createPlot(plot('velocity'), {
    ...options,
    title: 'Velocity',
    yLabel: '(m/s)',
  });
  const accelerationPlot = createPlot(plot('acceleration'), {
    ...options,
    title: 'Acceleration',
    yLabel: '(m/s²)',
  });
  const stage = createStage(canvas, {
    bounds: [-1.5, 6.5, -0.6, 4.4],
    handles: times.map((time, i) => ({
      position: () => [time, state.heights[i]],
      move([, height]) {
        state.heights[i] = Math.max(0, Math.min(4, height));
        update();
      },
    })),
    draw() {
      const spline = points();
      const { time } = controls.values;
      stage.grid();
      const polygon = times.map((t, i) => [t, state.heights[i]]);
      stage.line(polygon, { stroke: orange, dash: [6, 5] });
      stage.line(
        range(81).map((i) => {
          const t = (i / 80) * 5;
          return [t, sample(spline, segmentTime, t).position[0]];
        }),
        { stroke: blue, width: 4 },
      );
      const { position, velocity } = sample(spline, segmentTime, time);
      const tangent = [0.6, 0.6 * velocity[0]];
      stage.line([sub([time, position[0]], tangent), add([time, position[0]], tangent)], {
        stroke: colors.ink,
        width: 2,
      });
      stage.circle([time, position[0]], 6);
      range(6).forEach((t) => stage.text([t, -0.35], `${t} s`, { size: 13, color: colors.soft }));
    },
  });
  const update = () => {
    const spline = points();
    const { time } = controls.values;
    const { velocity, acceleration } = sample(spline, segmentTime, time);
    const render = (target, order, steps) => {
      const series = derivativeSeries(spline, segmentTime, order, 0);
      const values = series[1].points.map(([, value]) => value);
      target.render({ series, x: [-1.5, 6.5], y: fitAxis(values, steps), cursor: time });
    };
    render(velocityPlot, 1, [2, 4]);
    render(accelerationPlot, 2, [2, 4, 8, 16]);
    readout.textContent = `At ${time.toFixed(1)} s the slope of the curve is ${velocity[0].toFixed(2)} m/s, and it is changing by ${acceleration[0].toFixed(2)} m/s².`;
    stage.redraw();
  };
  const controls = bindControls(form, (_, name) => {
    if (!name) state.heights = [...defaults];
    update();
  });
  update();
}

// Starting in motion
{
  const { form, canvas, readout } = parts('start-demo');
  const free = [
    [5, 3.6],
    [6.4, 1.6],
    [8, 1.6],
    [9.2, 3.4],
  ];
  const position = [2.5, 2.5];
  const state = {};
  const robot = () => {
    const { speed, direction, push } = controls.values;
    const angle = (direction * Math.PI) / 180;
    return {
      position,
      velocity: [speed * Math.cos(angle), speed * Math.sin(angle)],
      acceleration: [0, push],
    };
  };
  const segmentTime = () => controls.values.duration / free.length;
  const stage = createStage(canvas, {
    bounds: [0, 10, 0, 5],
    handles: range(free.length).map((i) => ({
      position: () => state.points[i + 3],
      move(point) {
        state.points[i + 3] = point;
        update();
      },
    })),
    draw() {
      const { points } = state;
      stage.grid();
      stage.line(points, { stroke: colors.obstacle, width: 1.5, dash: [6, 5] });
      stage.line(samplePath(points), { stroke: blue, width: 4 });
      const start = sample(points, segmentTime(), 0);
      stage.arrow(start.position, add(start.position, start.velocity), {
        stroke: orange,
        width: 6,
      });
      stage.arrow(position, add(position, robot().velocity), { stroke: colors.ink, width: 2 });
      stage.circle(position, 6);
      // Often on top of each other, so label them only where there is room.
      points.slice(0, 3).forEach((p, i, set) => {
        stage.circle(p, 6, { fill: colors.obstacle, stroke: colors.ink, width: 1.5 });
        if (set.every((q, k) => k === i || distance(p, q) * stage.scale > 22)) {
          stage.text(p, String(i + 1), { offset: [0, 20], weight: 500 });
        }
      });
    },
  });
  const update = () => {
    if (controls.values.follow) {
      state.points = applyBoundary(state.points, segmentTime(), robot());
    }
    const start = sample(state.points, segmentTime(), 0);
    const speed = norm(robot().velocity);
    const jump = norm(sub(start.velocity, robot().velocity));
    const bend = norm(sub(start.acceleration, robot().acceleration));
    readout.textContent =
      jump < 0.005 && bend < 0.005
        ? `The robot moves at ${speed.toFixed(2)} m/s, and the curve starts with exactly the same velocity and acceleration.`
        : `Mismatch: the robot moves at ${speed.toFixed(2)} m/s, but the curve asks for a sudden change of ${jump.toFixed(2)} m/s in velocity and ${bend.toFixed(2)} m/s² in acceleration.`;
    stage.redraw();
  };
  const restore = () => {
    state.points = [...boundaryPoints(robot(), segmentTime()), ...copy(free)];
    update();
  };
  const controls = bindControls(form, (_, name) => (name ? update() : restore()));
  restore();
}

// Two gates
{
  const { root, form, canvas, plot, goal } = parts('gate-demo');
  const { start, end, gates, limit, longest } = course;
  const defaults = range(5).map((i) => lerp(start, end, (i + 1) / 6));
  const state = { points: copy(defaults), progress: 0 };
  let result;

  const names = ['x', 'y'];
  const plots = [1, 2].flatMap((order) =>
    names.map((name, axis) => ({
      order,
      axis,
      target: createPlot(plot(`${order === 1 ? 'velocity' : 'acceleration'}-${name}`), {
        title: `${order === 1 ? 'Velocity' : 'Acceleration'} along ${name}`,
        xLabel: 'Time (s)',
        yLabel: order === 1 ? '(m/s)' : '(m/s²)',
        height: 180,
      }),
    })),
  );

  const stage = createStage(canvas, {
    bounds: [0, 10, 0, 6],
    handles: pointHandles(state, range(defaults.length), () => update()),
    draw() {
      const { points, path, tooFast, passed } = result;
      const time = state.progress;
      const { segment } = locate(points, 1, time);
      stage.grid();
      stage.polygon(convexHull(points.slice(segment, segment + 4)), {
        fill: blue,
        stroke: blue,
        width: 1,
        alpha: 0.15,
      });
      gates.forEach(({ x, low, high }, i) => {
        for (const [bottom, top] of [
          [0, low],
          [high, 6],
        ]) {
          stage.polygon([
            [x - 0.1, bottom],
            [x + 0.1, bottom],
            [x + 0.1, top],
            [x - 0.1, top],
          ]);
        }
        stage.text([x, 0.3], passed[i] ? `Gate ${i + 1} ✓` : `Gate ${i + 1}`, {
          color: passed[i] ? colors.good : colors.soft,
          align: 'left',
          offset: [10, 0],
          weight: 500,
        });
      });
      tooFast.forEach((fast, i) => {
        const step = [points[i], points[i + 1]];
        // Wide enough to show on both sides of a curve that runs along it.
        if (fast) stage.line(step, { stroke: colors.bad, width: 13, alpha: 0.4 });
        else stage.line(step, { stroke: colors.obstacle, width: 1.5, dash: [6, 5] });
      });
      stage.line(path, { stroke: blue, width: 4 });
      stage.circle(start, 7, { fill: colors.surface, stroke: colors.ink });
      stage.circle(end, 7, { fill: colors.surface, stroke: colors.ink });
      stage.text(start, 'Start', { offset: [0, 20] });
      stage.text(end, 'End', { offset: [0, -20] });
      for (const p of points.slice(segment, segment + 4)) {
        stage.circle(p, 14, { stroke: blue, width: 3 });
      }
      const { position, velocity } = sample(points, result.segmentTime, time * result.segmentTime);
      stage.arrow(position, add(position, scale(velocity, 0.6)));
      stage.circle(position, 8, { fill: colors.ink });
    },
  });

  function update() {
    const { duration } = controls.values;
    result = checkCourse(state.points, duration);
    const { points, segmentTime, tooFast, passed, inTime, reached } = result;
    const cursor = state.progress * segmentTime;
    for (const { order, axis, target } of plots) {
      const series = derivativeSeries(points, segmentTime, order, axis);
      const values = series[1].points.map(([, value]) => value);
      target.render({
        // Acceleration runs straight from one control value to the next: nothing more to show.
        series: order === 1 ? series : series.slice(0, 1),
        x: [0, 16],
        y: fitAxis(values, order === 1 ? [3, 6, 12] : [2, 4, 8, 16, 32]),
        limits:
          order === 1
            ? [
                { value: limit, label: 'Limit' },
                { value: -limit, label: 'Limit' },
              ]
            : [],
        cursor,
      });
    }
    const fast = tooFast.filter(Boolean).length;
    setGoal(
      goal,
      reached,
      [
        ...passed.map((ok, i) => `gate ${i + 1} ${ok ? 'cleared' : 'missed'}`),
        fast ? `${fast} of ${tooFast.length} steps too fast` : 'every step within the limit',
        inTime
          ? `${duration.toFixed(1)} s is quick enough`
          : `${duration.toFixed(1)} s is over the ${longest} s allowed`,
      ].join(', ') + '.',
    );
    stage.redraw();
  }

  const play = root.querySelector('[data-play]');
  const label = () => (play.textContent = loop.playing ? 'Pause' : 'Play');
  const loop = createLoop(canvas, (seconds) => {
    const last = segmentCount(result.points);
    state.progress = Math.min(state.progress + seconds / result.segmentTime, last);
    if (state.progress === last) {
      loop.pause();
      label();
    }
    update();
  });
  play.addEventListener('click', () => {
    if (loop.playing) loop.pause();
    else {
      if (state.progress === segmentCount(result.points)) state.progress = 0;
      loop.play();
    }
    label();
  });
  const controls = bindControls(form, (_, name) => {
    if (!name) {
      Object.assign(state, { points: copy(defaults), progress: 0 });
      loop.pause();
      label();
    }
    update();
  });
  update();
}
