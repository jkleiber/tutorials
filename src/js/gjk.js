import './site.js';
import 'katex/dist/katex.min.css';
import {
  MIN_STEPS,
  SHAPES,
  closestPoints,
  isConvex,
  judgeRun,
  minkowskiDifference,
  originDistance,
  place,
  reduceSimplex,
  runGjk,
  startGjk,
  stepGjk,
  supportChoices,
  supportIndex,
} from './gjk-math.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createPlot } from './lib/plot.js';
import { createRandom } from './lib/random.js';
import { createStage } from './lib/stage.js';
import {
  add,
  clamp,
  degrees,
  distance,
  dot,
  lerp,
  norm,
  normalize,
  perp,
  radians,
  scale,
  sub,
} from './lib/vec.js';

const [COLOR_A, COLOR_B, COLOR_SIMPLEX] = colors.series;
const COLOR_DIFFERENCE = colors.obstacle;
const cm = (value) => `${value.toFixed(1)} cm`;
const cell = (root, name) => root.querySelector(`[data-value="${name}"]`);

function drawShape(stage, points, color, name, at) {
  stage.polygon(points, { fill: color, alpha: 0.25 });
  stage.polygon(points, { fill: undefined, stroke: color, width: 2.5 });
  if (name) stage.text(at, name, { color, weight: 600, size: 16, offset: [0, -20] });
}

function drawOrigin(stage, offset = [0, 20]) {
  const [x, y] = stage.px([0, 0]);
  for (const [dx, dy] of [
    [6, 6],
    [6, -6],
  ]) {
    stage.line([stage.world([x - dx, y - dy]), stage.world([x + dx, y + dy])], { width: 3 });
  }
  stage.text([0, 0], 'origin', { weight: 600, size: 13, offset });
}

/** The Minkowski difference on its own axes. */
function drawDifference(stage, vertices) {
  const points = vertices.map(({ point }) => point);
  stage.grid(10);
  stage.polygon(points, { fill: COLOR_DIFFERENCE, alpha: 0.18 });
  stage.polygon(points, { fill: undefined, stroke: COLOR_DIFFERENCE, width: 2 });
}

/** Keeps A close enough to B for their difference to stay in the drawing. */
const nearOther = (point, other) => [
  clamp(point[0], other[0] - 20, other[0] + 20),
  clamp(point[1], other[1] - 12, other[1] + 12),
];

/** Two movable shapes and their Minkowski difference. */
function createPair(shapeA, shapeB, centerA, centerB) {
  const pair = {
    centerA,
    centerB,
    shapeA,
    shapeB,
    get a() {
      return place(SHAPES[pair.shapeA], pair.centerA);
    },
    get b() {
      return place(SHAPES[pair.shapeB], pair.centerB);
    },
    get difference() {
      return minkowskiDifference(pair.a, pair.b);
    },
    run: () => runGjk(pair.a, pair.b, pair.centerA, pair.centerB),
    handles: (moved) => [
      {
        position: () => pair.centerA,
        move: (point) => {
          pair.centerA = nearOther(point, pair.centerB);
          moved();
        },
      },
      {
        position: () => pair.centerB,
        move: (point) => {
          pair.centerB = nearOther(point, pair.centerA);
          moved();
        },
      },
    ],
  };
  return pair;
}

const PAIR_BOUNDS = [-24, 24, -17, 17];
const DIFFERENCE_BOUNDS = [-34, 34, -24, 24];

// Is the outline convex?
{
  const demo = document.querySelector('#convex-demo');
  const start = [
    [-9, -5],
    [6, -7],
    [10, 3],
    [1, 8],
    [-8, 6],
  ];
  let points = start;
  bindControls(demo.querySelector('form'), () => {
    points = start;
    update();
  });
  const stage = createStage(demo.querySelector('canvas'), {
    bounds: [-16, 16, -11, 11],
    handles: [
      {
        position: () => points[3],
        move: ([x, y]) => {
          // Stay where the outline can't cross itself.
          const point = [clamp(x, -7.5, 6.5), clamp(y, -4, 10.5)];
          points = points.map((old, i) => (i === 3 ? point : old));
          update();
        },
      },
    ],
    draw(s) {
      const convex = isConvex(points);
      s.polygon(points, { fill: COLOR_A, alpha: 0.25 });
      s.polygon(points, { fill: undefined, stroke: COLOR_A, width: 2.5 });
      s.line([points[2], points[4]], {
        stroke: convex ? colors.good : colors.bad,
        width: 2.5,
        dash: convex ? [] : [7, 5],
      });
      for (const end of [points[2], points[4]]) s.circle(end, 5, { fill: colors.ink });
    },
  });
  function update() {
    const convex = isConvex(points);
    cell(demo, 'convex').textContent = convex
      ? 'Convex: the line stays inside'
      : 'Not convex: the line leaves the shape';
    stage.redraw();
  }
  update();
}

// The support point of one shape.
{
  const demo = document.querySelector('#support-demo');
  const RADIUS = 7;
  const controls = bindControls(demo.querySelector('form'), update);
  const heading = () => {
    const angle = radians(controls.values.direction);
    return [Math.cos(angle), Math.sin(angle)];
  };
  const stage = createStage(demo.querySelector('canvas'), {
    bounds: [-18, 18, -13, 13],
    handles: [
      {
        position: () => scale(heading(), 11),
        move: ([x, y]) => {
          controls.set({ direction: Math.round((degrees(Math.atan2(y, x)) + 360) % 360) });
          update();
        },
      },
    ],
    draw(s) {
      const direction = heading();
      const points = SHAPES[controls.values.shape];
      const best = support();
      if (points) drawShape(s, points, COLOR_A);
      else {
        s.disc([0, 0], RADIUS, { fill: COLOR_A, alpha: 0.25 });
        s.disc([0, 0], RADIUS, { fill: undefined, stroke: COLOR_A, width: 2.5 });
      }
      // The line that sweeps outward and leaves the shape at the support point.
      const at = scale(direction, dot(best, direction));
      const side = perp(direction);
      s.line([add(at, scale(side, -40)), add(at, scale(side, 40))], {
        stroke: colors.accent,
        width: 1.5,
        dash: [6, 5],
      });
      s.arrow([0, 0], scale(direction, 10), { width: 3 });
      s.circle(best, 8, { fill: colors.accent });
      (points ?? []).forEach((point) => {
        const away = normalize(point);
        s.text(point, dot(point, direction).toFixed(1), {
          size: 13,
          weight: point === best ? 600 : 400,
          color: point === best ? colors.accent : colors.ink,
          offset: [away[0] * 24, -away[1] * 20],
        });
      });
    },
  });
  function support() {
    const points = SHAPES[controls.values.shape];
    return points ? points[supportIndex(points, heading())] : scale(heading(), RADIUS);
  }
  function update() {
    const [x, y] = support();
    cell(demo, 'support').textContent = `(${x.toFixed(1)},\u00a0${y.toFixed(1)})`;
    cell(demo, 'reach').textContent = cm(dot([x, y], heading()));
    stage.redraw();
  }
  update();
}

// Two shapes and their Minkowski difference, side by side.
{
  const demo = document.querySelector('#difference-demo');
  const start = [
    [-9, 3],
    [8, -3],
  ];
  const pair = createPair('pentagon', 'box', ...start);
  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) [pair.centerA, pair.centerB] = start;
    update();
  });
  const scene = createStage(demo.querySelector('[data-scene]'), {
    bounds: PAIR_BOUNDS,
    handles: pair.handles(update),
    draw(s) {
      s.grid(10);
      drawShape(s, pair.a, COLOR_A, 'A', pair.centerA);
      drawShape(s, pair.b, COLOR_B, 'B', pair.centerB);
      const result = pair.run();
      if (result.distance > 0) {
        const [onA, onB] = closestPoints(result);
        s.arrow(onB, onA, { stroke: colors.good, width: 3 });
      }
    },
  });
  const difference = createStage(demo.querySelector('[data-difference]'), {
    bounds: DIFFERENCE_BOUNDS,
    draw(s) {
      drawDifference(s, pair.difference);
      if (controls.values.corners) {
        for (const a of pair.a) for (const b of pair.b) s.circle(sub(a, b), 3.5);
      }
      const { closest, distance: gap } = pair.run();
      if (gap > 0) s.arrow([0, 0], closest, { stroke: colors.good, width: 3 });
      drawOrigin(s, closest[1] < 0 ? [0, -20] : [0, 20]);
    },
  });
  function update() {
    const { distance: gap } = pair.run();
    const { value } = originDistance(pair.difference.map(({ point }) => point));
    cell(demo, 'gap').textContent = gap > 0 ? cm(gap) : 'They overlap';
    cell(demo, 'origin').textContent = value > 0 ? cm(value) : 'The origin is inside';
    scene.redraw();
    difference.redraw();
  }
  update();
}

// Reducing a simplex to what is needed.
{
  const demo = document.querySelector('#simplex-demo');
  const start = [
    [4, 7],
    [12, -2],
    [7, -7],
  ];
  const names = ['P', 'Q', 'R'];
  let points = start;
  bindControls(demo.querySelector('form'), () => {
    points = start;
    update();
  });
  const stage = createStage(demo.querySelector('canvas'), {
    bounds: [-16, 16, -11, 11],
    handles: start.map((_, i) => ({
      position: () => points[i],
      move: (point) => {
        points = points.map((old, k) => (k === i ? point : old));
        update();
      },
    })),
    draw(s) {
      const { point, kept } = reduceSimplex(points);
      s.grid(4);
      s.polygon(points, { fill: COLOR_DIFFERENCE, alpha: 0.18 });
      s.polygon(points, { fill: undefined, stroke: COLOR_DIFFERENCE, width: 1.5, dash: [5, 5] });
      const keep = kept.map((i) => points[i]);
      if (keep.length === 3) s.polygon(keep, { fill: COLOR_SIMPLEX, alpha: 0.3 });
      if (keep.length > 1) s.line([...keep, keep[0]], { stroke: COLOR_SIMPLEX, width: 5 });
      keep.forEach((corner) => s.circle(corner, 14, { stroke: COLOR_SIMPLEX, width: 4 }));
      if (norm(point) > 0.01) {
        s.line([[0, 0], point], { stroke: colors.accent, width: 2, dash: [5, 4] });
      }
      s.circle(point, 6, { fill: colors.accent });
      drawOrigin(s, [0, point[1] < 0 ? -20 : 20]);
      const middle = scale(add(add(points[0], points[1]), points[2]), 1 / 3);
      points.forEach((corner, i) => {
        const away = normalize(sub(corner, middle));
        const inward = Math.abs(corner[1]) > 8 || Math.abs(corner[0]) > 13 ? -1 : 1;
        s.text(corner, names[i], {
          weight: 600,
          size: 16,
          offset: [away[0] * 27 * inward, -away[1] * 27 * inward],
        });
      });
    },
  });
  function update() {
    const { kept, weights, distance: gap } = reduceSimplex(points);
    const part = ['', 'A corner', 'An edge', 'The whole triangle'][kept.length];
    cell(demo, 'part').textContent = `${part}: ${kept.map((i) => names[i]).join(', ')}`;
    cell(demo, 'weights').textContent = kept
      .map((i, k) => `${Math.round(weights[k] * 100)}% ${names[i]}`)
      .join(' + ');
    cell(demo, 'distance').textContent = gap < 1e-9 ? '0, the origin is inside' : cm(gap);
    stage.redraw();
  }
  update();
}

// The main demo: predict each support point, then step.
{
  const demo = document.querySelector('#gjk-demo');
  const stepButton = demo.querySelector('[data-step]');
  const goal = demo.querySelector('.goal');
  const note = demo.querySelector('[data-note]');
  const canvas = demo.querySelector('[data-difference]');
  const start = [
    [-10, -3],
    [8, -4],
  ];
  const pair = createPair('pentagon', 'triangle', ...start);
  const FIRST_NOTE =
    'Start: the difference of the two centers. Which corner is furthest along the arrow? Click it, then press Step.';
  let random = createRandom(9);
  let vertices; // of the Minkowski difference
  let state;
  let scores; // one per step: true, false, or null without a prediction
  let guess; // index of the predicted vertex
  let last; // the last support vertex

  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) {
      [pair.centerA, pair.centerB] = start;
      random = createRandom(9);
    }
    restart();
  });

  const scene = createStage(demo.querySelector('[data-scene]'), {
    bounds: PAIR_BOUNDS,
    handles: pair.handles(restart),
    draw(s) {
      s.grid(10);
      drawShape(s, pair.a, COLOR_A, 'A', pair.centerA);
      drawShape(s, pair.b, COLOR_B, 'B', pair.centerB);
      if (state.status === 'overlap') return;
      const [onA, onB] = closestPoints(state);
      const done = state.status === 'apart';
      s.line([onA, onB], {
        stroke: done ? colors.good : colors.accent,
        width: done ? 3 : 2,
        dash: done ? [] : [5, 4],
      });
      if (last) {
        s.circle(last.a, 6, { fill: COLOR_SIMPLEX, stroke: colors.ink, width: 1.5 });
        s.circle(last.b, 6, { fill: COLOR_SIMPLEX, stroke: colors.ink, width: 1.5 });
      }
    },
  });

  const difference = createStage(canvas, {
    bounds: DIFFERENCE_BOUNDS,
    draw(s) {
      drawDifference(s, vertices);
      const points = state.simplex.map(({ point }) => point);
      if (points.length === 3) s.polygon(points, { fill: COLOR_SIMPLEX, alpha: 0.35 });
      if (points.length > 1) s.line([...points, points[0]], { stroke: COLOR_SIMPLEX, width: 5 });
      vertices.forEach(({ point }) =>
        s.circle(point, 5, { fill: colors.surface, stroke: colors.soft, width: 2 }),
      );
      points.forEach((point) => s.circle(point, 7, { fill: COLOR_SIMPLEX }));
      if (state.status === 'running') {
        s.arrow(state.closest, lerp(state.closest, [0, 0], 0.92), {
          stroke: colors.accent,
          width: 2.5,
        });
      } else if (state.status === 'apart') {
        s.line([state.closest, [0, 0]], { stroke: colors.good, width: 3 });
      }
      if (state.status !== 'overlap') s.circle(state.closest, 5, { fill: colors.accent });
      drawOrigin(s, state.closest[1] < 0 ? [0, -20] : [0, 20]);
      // Labels go on the side facing away from the origin.
      const outside = ({ point }, x, y) => {
        const away = normalize(point);
        return [away[0] * x, -away[1] * y];
      };
      if (last) s.circle(last.point, 11, { stroke: COLOR_SIMPLEX, width: 2 });
      if (guess !== null) {
        const vertex = vertices[guess];
        s.circle(vertex.point, 12, { stroke: colors.accent, width: 3 });
        s.text(vertex.point, '?', {
          color: colors.accent,
          weight: 600,
          size: 18,
          offset: outside(vertex, 23, 24),
        });
      }
    },
  });

  /** Clicks, rather than drags, so that a finger can still scroll the page from here. */
  function vertexAt(event) {
    const box = canvas.getBoundingClientRect();
    const at = [event.clientX - box.left, event.clientY - box.top];
    const away = vertices.map(({ point }) => distance(difference.px(point), at));
    const nearest = away.indexOf(Math.min(...away));
    return away[nearest] < 32 ? nearest : null;
  }
  canvas.addEventListener('click', (event) => {
    const vertex = vertexAt(event);
    if (vertex !== null) predict(vertex);
  });
  canvas.addEventListener('pointermove', (event) => {
    const active = state.status === 'running' && vertexAt(event) !== null;
    canvas.style.cursor = active ? 'pointer' : '';
  });
  canvas.tabIndex = 0;
  canvas.addEventListener('keydown', (event) => {
    const turn = { ArrowLeft: 1, ArrowRight: -1 }[event.key];
    if (turn) {
      event.preventDefault();
      const count = vertices.length;
      predict(guess === null ? 0 : (guess + turn + count) % count);
    } else if (event.key === 'Enter') step();
  });

  function predict(vertex) {
    if (state.status !== 'running') return;
    guess = vertex;
    difference.redraw();
  }

  function step() {
    if (state.status !== 'running') return;
    const { best, tied, accepted } = supportChoices(vertices, state.closest);
    const right = guess === null ? null : accepted.includes(guess);
    // With an exact tie, the algorithm may take either vertex, so it takes the reader's.
    last = vertices[tied.includes(guess) ? guess : best];
    scores.push(right);
    guess = null;
    const before = norm(state.closest);
    state = stepGjk(state, last);

    let verdict = 'No prediction for that step. ';
    if (right) verdict = 'Right. ';
    if (right && accepted.length > 1) verdict = 'Right. Two corners were tied, so both count. ';
    if (right === false) {
      verdict = 'Not that one: slide a line along the arrow, and see which corner it leaves last. ';
    }
    let result = `The distance went from ${cm(before)} to ${cm(norm(state.closest))}. Where next?`;
    if (state.status === 'apart') {
      result = 'That corner is no closer to the origin than we already are, so nothing is. Done.';
    } else if (state.status === 'overlap') {
      result = 'The simplex now reaches the origin, so the shapes overlap. Done.';
    }
    note.textContent = verdict + result;
    update();
  }

  function restart() {
    pair.shapeA = controls.values.shapeA;
    pair.shapeB = controls.values.shapeB;
    vertices = pair.difference;
    state = startGjk(pair.centerA, pair.centerB);
    scores = [];
    guess = null;
    last = null;
    note.textContent =
      state.status === 'running' ? FIRST_NOTE : 'The centers coincide, so the shapes overlap.';
    update();
  }

  function shuffle() {
    const names = Object.keys(SHAPES);
    const pick = () => names[Math.floor(random() * names.length)];
    do {
      pair.shapeA = pick();
      pair.shapeB = pick();
      pair.centerA = [-15 + 9 * random(), 14 * random() - 7];
      pair.centerB = [2 + 9 * random(), 14 * random() - 7];
      pair.centerB = nearOther(pair.centerB, pair.centerA);
    } while (pair.run().steps < MIN_STEPS);
    controls.set({ shapeA: pair.shapeA, shapeB: pair.shapeB });
    restart();
  }

  function report({ right, perfect, reached }) {
    const total = scores.length;
    if (reached) return `you predicted all ${total} steps of the run.`;
    if (state.status === 'running') {
      if (right < total) return `${right} of ${total} right so far. Finish the run, or restart it.`;
      return total === 0
        ? 'predict every support point of a full run.'
        : `${right} of ${total} right so far. Keep going.`;
    }
    if (perfect)
      return `all right, but that run was short. Try one with ${MIN_STEPS} steps or more.`;
    return `${right} of ${total} right. Restart the run, or try new shapes.`;
  }

  function update() {
    const result = judgeRun(state.status, scores);
    setGoal(goal, result.reached, report(result));
    stepButton.disabled = state.status !== 'running';
    cell(demo, 'steps').textContent = String(state.steps);
    cell(demo, 'score').textContent = `${result.right} of ${scores.length}`;
    cell(demo, 'distance').textContent =
      state.status === 'overlap' ? '0, they overlap' : cm(norm(state.closest));
    scene.redraw();
    difference.redraw();
  }

  stepButton.addEventListener('click', step);
  demo.querySelector('[data-restart]').addEventListener('click', restart);
  demo.querySelector('[data-shuffle]').addEventListener('click', shuffle);
  restart();
}

// Sliding A through B: GJK goes blind once they overlap.
{
  const demo = document.querySelector('#overlap-demo');
  const REACH = 18;
  const pair = createPair('pentagon', 'box', [-REACH, 1], [0, 0]);
  const at = (x) => {
    pair.centerA = [x, 1];
    return {
      gjk: pair.run().distance,
      signed: originDistance(pair.difference.map(({ point }) => point)),
    };
  };
  const curve = Array.from({ length: 181 }, (_, i) => {
    const x = -REACH + (i * 2 * REACH) / 180;
    return [x, at(x)];
  });
  const controls = bindControls(demo.querySelector('form'), update);
  const scene = createStage(demo.querySelector('[data-scene]'), {
    bounds: PAIR_BOUNDS,
    draw(s) {
      s.grid(10);
      drawShape(s, pair.a, COLOR_A);
      drawShape(s, pair.b, COLOR_B);
      s.text(pair.centerA, 'A', { color: COLOR_A, weight: 600, size: 16 });
      s.text(pair.centerB, 'B', { color: COLOR_B, weight: 600, size: 16 });
    },
  });
  const difference = createStage(demo.querySelector('[data-difference]'), {
    bounds: DIFFERENCE_BOUNDS,
    draw(s) {
      drawDifference(s, pair.difference);
      const result = pair.run();
      const points = result.simplex.map(({ point }) => point);
      if (points.length === 3) s.polygon(points, { fill: COLOR_SIMPLEX, alpha: 0.35 });
      if (points.length > 1) s.line([...points, points[0]], { stroke: COLOR_SIMPLEX, width: 5 });
      points.forEach((point) => s.circle(point, 6, { fill: COLOR_SIMPLEX }));
      const { value, nearest } = originDistance(pair.difference.map(({ point }) => point));
      s.line([[0, 0], nearest], {
        stroke: value < 0 ? colors.bad : colors.good,
        width: 3,
        dash: value < 0 ? [5, 4] : [],
      });
      drawOrigin(s, [0, nearest[1] < 0 ? -20 : 20]);
    },
  });
  const plot = createPlot(demo.querySelector('[data-plot]'), {
    title: 'Distance as A slides past B',
    xLabel: 'position of A (cm)',
    yLabel: 'cm',
  });

  function update() {
    const { x } = controls.values;
    const { gjk, signed } = at(x);
    plot.render({
      series: [
        {
          name: 'Signed distance',
          points: curve.map(([p, y]) => [p, y.signed.value]),
          dash: [6, 4],
        },
        { name: 'GJK', points: curve.map(([p, y]) => [p, y.gjk]) },
      ],
      cursor: x,
    });
    cell(demo, 'gjk').textContent = cm(gjk);
    cell(demo, 'signed').textContent = cm(signed.value);
    scene.redraw();
    difference.redraw();
  }
  update();
}
