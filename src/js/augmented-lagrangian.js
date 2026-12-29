import './site.js';
import 'katex/dist/katex.min.css';
import '../styles/augmented-lagrangian.css';
import { drawArm, drawScene, mapPoint, poseOf, VIEW_BOUNDS } from './arm-view.js';
import {
  bestAllowed,
  descendPenalty,
  pathOverPost,
  penalizedCost,
  priceRound,
  solveRound,
  TOLERANCE,
  wallViolation,
  WALL,
} from './augmented-lagrangian-math.js';
import { createContourMap, drawAngleAxes, drawPath } from './contour-map.js';
import { armCost, MAP_BOUNDS } from './gauss-newton-math.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createPlot } from './lib/plot.js';
import { createStage } from './lib/stage.js';
import { distance } from './lib/vec.js';

const [BLUE, ORANGE] = colors.series;

const show = (demo, name, text) => {
  const element = demo.querySelector(`[data-show="${name}"]`);
  if (element.textContent !== text) element.textContent = text;
};
const weightOf = (index) => 10 ** (index / 10);
const weightText = (weight) => String(Number(weight.toPrecision(weight < 1000 ? 3 : 2)));
const cross = (stage, [x, y], style) => {
  const d = 7 / stage.scale;
  stage.line(
    [
      [x - d, y - d],
      [x + d, y + d],
    ],
    { width: 3, ...style },
  );
  stage.line(
    [
      [x - d, y + d],
      [x + d, y - d],
    ],
    { width: 3, ...style },
  );
};

/** Which limits push back, for a wish that the reader drags around. */
function activeDemo() {
  const demo = document.getElementById('active-demo');
  const bounds = [-1.7, 1.9, -1.1, 1.4];
  const [xMin, xMax, yMin, yMax] = bounds;
  const wall = 1;
  const ceiling = 0.8;
  const start = [0.3, 0.2];
  let target = start;

  const stage = createStage(demo.querySelector('canvas'), {
    bounds,
    handles: [{ position: () => target, move: (point) => ((target = point), update()) }],
    draw() {
      const { kind } = controls.values;
      const { point, prices } = bestAllowed(target, kind);
      stage.grid(0.5);
      if (kind === 'walls') {
        const tint = { fill: '#f7dede' };
        stage.polygon(
          [
            [wall, yMin],
            [xMax, yMin],
            [xMax, yMax],
            [wall, yMax],
          ],
          tint,
        );
        stage.polygon(
          [
            [xMin, ceiling],
            [wall, ceiling],
            [wall, yMax],
            [xMin, yMax],
          ],
          tint,
        );
        const active = (price) => ({ stroke: colors.bad, width: price > 0 ? 6 : 2 });
        stage.line(
          [
            [wall, yMin],
            [wall, yMax],
          ],
          active(prices[0]),
        );
        stage.line(
          [
            [xMin, ceiling],
            [xMax, ceiling],
          ],
          active(prices[1]),
        );
        stage.text([wall, yMin], 'wall', { size: 13, align: 'left', offset: [8, -12] });
        stage.text([xMin, ceiling], 'ceiling', { size: 13, align: 'left', offset: [8, -12] });
      } else {
        stage.line(
          [
            [xMin, 0.4 * xMin],
            [xMax, 0.4 * xMax],
          ],
          { stroke: colors.bad, width: 4 },
        );
        stage.text([xMin, 0.4 * xMin], 'rail', { size: 13, align: 'left', offset: [10, -16] });
      }
      if (distance(point, target) > 0.01) {
        stage.line([point, target], { stroke: colors.soft, dash: [4, 5] });
        const push = [point[0] - prices[0], point[1] - (prices[1] ?? 0)];
        const back = [2 * point[0] - target[0], 2 * point[1] - target[1]];
        stage.arrow(point, kind === 'walls' ? push : back, { stroke: ORANGE, width: 3 });
      }
      stage.circle(point, 9, { fill: BLUE });
      stage.text(point, 'robot', { size: 13, color: BLUE, offset: [-32, 0] });
      stage.text(target, 'wish', { size: 13, color: colors.accent, offset: [0, -19] });
    },
  });
  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) target = start;
    update();
  });
  function update() {
    const { kind } = controls.values;
    const { prices } = bestAllowed(target, kind);
    const say = (price) =>
      Math.abs(price) > 1e-9
        ? `active, pushes with ${Math.abs(price).toFixed(2)}`
        : 'inactive, no push';
    show(demo, 'wall', kind === 'walls' ? say(prices[0]) : 'not used');
    show(demo, 'ceiling', kind === 'walls' ? say(prices[1]) : 'not used');
    show(
      demo,
      'rail',
      kind === 'rail' ? `always active, pushes with ${Math.abs(prices[0]).toFixed(2)}` : 'not used',
    );
    stage.redraw();
  }
  update();
}

/** What a penalty does to the map, and to the work of walking down it. */
function penaltyDemo() {
  const demo = document.getElementById('penalty-demo');
  const bounds = [-1.8, 1.4, -1.2, 1.3];
  const start = [-1.5, 1];
  const target = [1, -0.6];
  const cost = ([x, y]) => 0.5 * ((x - target[0]) ** 2 + (y - target[1]) ** 2);
  const total = (weight) => (p) => cost(p) + 0.5 * weight * Math.max(0, p[0]) ** 2;
  const contours = createContourMap({
    f: cost,
    bounds,
    levels: [0.05, 0.15, 0.3, 0.5, 0.6, 0.75, 1, 1.4, 1.9, 2.5, 3.2, 4, 5],
    forbidden: ([x]) => x,
  });
  const plot = createPlot(demo.querySelector('[data-plot]'), {
    title: 'A slice through the lowest point',
    xLabel: 'distance past the limit (m)',
    yLabel: 'cost (m²)',
  });
  let run;
  const stage = createStage(demo.querySelector('canvas'), {
    bounds,
    draw() {
      contours.draw(stage);
      drawPath(stage, run.path, { color: BLUE, dots: run.path.length < 60 });
      stage.circle(start, 5, { fill: colors.ink });
      stage.text(start, 'start', { size: 13, align: 'left', offset: [10, -4] });
      cross(stage, target, { stroke: colors.accent });
      stage.text(target, 'wish', { size: 13, color: colors.accent, offset: [0, 18] });
      stage.circle(run.lowest, 7, { fill: colors.surface, stroke: BLUE, width: 3 });
      stage.text(run.lowest, 'ends here', {
        size: 13,
        color: BLUE,
        align: 'right',
        offset: [-12, 14],
      });
    },
  });
  const controls = bindControls(demo.querySelector('form'), update);
  function update() {
    const weight = weightOf(controls.values.weight);
    run = descendPenalty(start, target, weight);
    contours.update(total(weight));
    show(demo, 'weight', weightText(weight));
    show(demo, 'violation', `${run.lowest[0].toFixed(4)} m`);
    show(demo, 'steps', String(run.path.length - 1));
    const xs = Array.from({ length: 221 }, (_, i) => -1 + i / 100);
    plot.render({
      x: [-1, 1.2],
      y: [0, 2.2],
      cursor: run.lowest[0],
      series: [
        { name: 'Cost plus penalty', points: xs.map((x) => [x, total(weight)([x, target[1]])]) },
        { name: 'Cost alone', dash: [7, 5], points: xs.map((x) => [x, cost([x, target[1]])]) },
      ],
    });
    stage.redraw();
  }
  update();
}

/** One limit, one multiplier, one round at a time. */
function priceDemo() {
  const demo = document.getElementById('price-demo');
  const [lineCanvas, barCanvas] = demo.querySelectorAll('canvas');
  const SHOWN = 6;
  let rounds;
  let multiplier;

  const line = createStage(lineCanvas, {
    bounds: [-0.75, 1.2, -0.27, 0.27],
    draw(stage) {
      stage.polygon(
        [
          [0, -0.27],
          [1.2, -0.27],
          [1.2, 0.27],
          [0, 0.27],
        ],
        { fill: '#f7dede' },
      );
      stage.line(
        [
          [-0.75, 0],
          [1.2, 0],
        ],
        { stroke: colors.soft, width: 1.5 },
      );
      stage.line(
        [
          [0, -0.27],
          [0, 0.27],
        ],
        { stroke: colors.bad, width: 3 },
      );
      stage.text([0, 0.27], 'limit', {
        size: 13,
        color: colors.bad,
        align: 'right',
        offset: [-8, 12],
      });
      const { wish } = controls.values;
      cross(stage, [wish, 0], { stroke: colors.accent });
      stage.text([wish, 0], 'wish', { size: 13, color: colors.accent, offset: [0, -20] });
      const x = rounds.length ? rounds.at(-1).x : wish;
      stage.circle([x, 0], 9, { fill: BLUE });
      stage.text([x, 0], 'robot', { size: 13, color: BLUE, offset: [0, 22] });
    },
  });

  const bars = createStage(barCanvas, {
    bounds: [-0.24, 1.1, -0.95, 0.03],
    draw(stage) {
      const height = 0.09;
      const first = Math.max(0, rounds.length - SHOWN);
      if (rounds.length === 0) {
        stage.text([0.43, -0.4], 'Press "Next round"', { color: colors.soft });
      }
      rounds.slice(first).forEach((round, i) => {
        const y = -0.04 - i * 0.15;
        const box = (from, to, style) =>
          stage.polygon(
            [
              [from, y],
              [to, y],
              [to, y - height],
              [from, y - height],
            ],
            style,
          );
        const paid = Math.min(round.before, round.push);
        box(0, paid, { fill: BLUE });
        box(paid, round.push, { fill: '#fbd5c0', stroke: ORANGE, width: 1.5 });
        stage.text([0, y - height / 2], `round ${first + i + 1}`, {
          size: 12,
          color: colors.soft,
          align: 'right',
          offset: [-6, 0],
        });
      });
      const { wish } = controls.values;
      if (wish > 0) {
        stage.line(
          [
            [wish, 0],
            [wish, -0.95],
          ],
          { stroke: colors.accent, dash: [6, 5] },
        );
      }
    },
  });

  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) restart();
    update();
  });
  function restart() {
    rounds = [];
    multiplier = 0;
  }
  demo.querySelector('[data-step]').addEventListener('click', () => {
    const { wish, weight } = controls.values;
    const round = priceRound(wish, weight, multiplier);
    rounds.push({ ...round, before: multiplier });
    multiplier = round.multiplier;
    update();
  });
  function update() {
    const last = rounds.at(-1);
    show(demo, 'round', String(rounds.length));
    show(demo, 'violation', last ? `${Math.max(0, last.x).toFixed(4)} m` : 'none yet');
    show(demo, 'multiplier', multiplier.toFixed(4));
    line.redraw();
    bars.redraw();
  }
  restart();
  update();
}

/** The main demo: a plain penalty against the augmented Lagrangian, on the arm. */
function limitDemo() {
  const demo = document.getElementById('limit-demo');
  const [mapCanvas, armCanvas, barCanvas] = demo.querySelectorAll('canvas');
  const goal = demo.querySelector('.goal');
  const next = demo.querySelector('[data-step]');
  const rows = demo.querySelector('tbody');
  const ROUNDS = 6;
  const start = [2.3, -1.2];
  let from = start;
  let rounds = [];
  let penaltyWeight = Infinity; // the smallest weight that passed with a plain penalty
  let multiplierWeight = Infinity; // and with multipliers

  const contours = createContourMap({
    f: (point) => armCost(poseOf(point)),
    bounds: MAP_BOUNDS,
    levels: [0.005, 0.02, 0.05, 0.1, 0.2, 0.35, 0.55, 0.8, 1.1, 1.5, 2, 2.6, 3.3, 4.2],
    forbidden: (point) => wallViolation(poseOf(point)),
  });
  const map = createStage(mapCanvas, {
    bounds: MAP_BOUNDS,
    handles: [
      {
        position: () => mapPoint(from),
        move(point) {
          from = poseOf(point);
          rounds = [];
          update();
        },
      },
    ],
    draw(stage) {
      contours.draw(stage);
      drawAngleAxes(stage);
      // A joint may turn past the edge of the map. It comes back in on the other side.
      const turn = 2 * Math.PI;
      for (const across of [-turn, 0, turn]) {
        for (const up of [-turn, 0, turn]) {
          rounds.forEach((round, i) => {
            const path = round.path.map(([s, e]) => [e + across, s + up]);
            drawPath(stage, path, { color: i % 2 ? ORANGE : BLUE });
            if (i === rounds.length - 1) stage.circle(path.at(-1), 6, { fill: colors.ink });
          });
        }
      }
    },
  });
  const arm = createStage(armCanvas, {
    bounds: VIEW_BOUNDS,
    draw(stage) {
      drawScene(stage, { wall: WALL });
      if (rounds.length) drawArm(stage, from, { color: colors.obstacle, alpha: 0.35 });
      drawArm(stage, rounds.at(-1)?.q ?? from);
    },
  });

  // Violations span four orders of magnitude, so their bars are logarithmic.
  const bars = createStage(barCanvas, {
    bounds: [-1.6, 10, -7.4, 0.2],
    draw(stage) {
      const at = (violation) => Math.max(0.05, (Math.log10(Math.max(violation, 1e-9)) + 5) * 2);
      for (let power = -5; power <= 0; power++) {
        const x = (power + 5) * 2;
        stage.line(
          [
            [x, 0],
            [x, -6.6],
          ],
          { stroke: colors.grid, width: 1 },
        );
        const label = power === -5 ? '0.00001' : String(10 ** power);
        stage.text([x, -7], power % 2 ? label : '', { size: 12, color: colors.soft });
      }
      rounds.forEach((round, i) => {
        const [top, bottom] = [-0.3 - i * 1.05, -1 - i * 1.05];
        const right = at(round.violation);
        const passed = round.violation <= TOLERANCE;
        stage.polygon(
          [
            [0, top],
            [right, top],
            [right, bottom],
            [0, bottom],
          ],
          {
            fill: passed ? colors.good : BLUE,
          },
        );
        stage.text([0, (top + bottom) / 2], `${i + 1}`, {
          size: 13,
          align: 'right',
          offset: [-8, 0],
        });
        stage.text([right, (top + bottom) / 2], passed ? '✓' : '', {
          size: 14,
          align: 'left',
          offset: [6, 0],
        });
      });
      const limit = at(TOLERANCE);
      stage.line(
        [
          [limit, 0],
          [limit, -6.6],
        ],
        { stroke: colors.bad, dash: [6, 4] },
      );
      stage.text([limit, -6.6], 'allowed', {
        size: 12,
        color: colors.bad,
        align: 'left',
        offset: [6, -6],
      });
    },
  });
  const plot = createPlot(demo.querySelector('[data-plot]'), {
    title: 'Multiplier after each round',
    xLabel: 'rounds',
    yLabel: '(m)',
  });

  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) {
      from = start;
      penaltyWeight = multiplierWeight = Infinity;
    }
    if (name !== 'penalized') rounds = [];
    update();
  });
  next.addEventListener('click', () => {
    const weight = weightOf(controls.values.weight);
    const last = rounds.at(-1);
    const round = solveRound(last?.q ?? from, weight, last?.multiplier ?? 0);
    const plain = controls.values.method === 'penalty';
    rounds.push(plain ? { ...round, multiplier: 0 } : round);
    if (round.settled && round.violation <= TOLERANCE) {
      if (plain) penaltyWeight = Math.min(penaltyWeight, weight);
      // The first round has no multiplier yet, so passing there proves nothing.
      else if (rounds.length > 1) multiplierWeight = Math.min(multiplierWeight, weight);
    }
    update();
  });

  function showGoal() {
    const first =
      penaltyWeight < Infinity
        ? `A plain penalty met the limit with a weight of ${weightText(penaltyWeight)}.`
        : 'Meet the limit to 0.001 m with a plain penalty.';
    const reached = multiplierWeight * 10 <= penaltyWeight * 1.001 && penaltyWeight < Infinity;
    let second = 'Then meet it with multipliers and at most a tenth of that weight.';
    if (reached) second = `Multipliers met it with a weight of ${weightText(multiplierWeight)}.`;
    else if (multiplierWeight < Infinity) {
      second =
        penaltyWeight < Infinity
          ? `Multipliers met it with ${weightText(multiplierWeight)}, but aim for at most ${weightText(penaltyWeight / 10)}.`
          : `Multipliers already met it with ${weightText(multiplierWeight)}.`;
    }
    setGoal(goal, reached, `${first} ${second}`);
  }

  function update() {
    const { method, penalized } = controls.values;
    const plain = method === 'penalty';
    const weight = weightOf(controls.values.weight);
    const last = rounds.at(-1);
    show(demo, 'weight', weightText(weight));
    next.textContent = plain ? 'Solve' : 'Next round';
    next.disabled = rounds.length >= (plain ? 1 : ROUNDS);
    contours.update((point) =>
      penalized
        ? penalizedCost(poseOf(point), weight, last?.multiplier ?? 0)
        : armCost(poseOf(point)),
    );
    rows.replaceChildren(
      ...rounds.map((round, i) => {
        const row = document.createElement('tr');
        const cells = [
          `${i + 1}${round.violation <= TOLERANCE ? ' ✓' : ''}`,
          Math.max(0, round.violation).toFixed(5),
          plain ? 'not used' : round.multiplier.toFixed(4),
          round.settled ? String(round.steps) : `${round.steps}, not settled`,
        ];
        cells.forEach((text, k) => {
          const cell = document.createElement(k ? 'td' : 'th');
          if (!k) cell.scope = 'row';
          cell.textContent = text;
          row.append(cell);
        });
        return row;
      }),
    );
    show(
      demo,
      'total',
      last
        ? `Steps so far: ${rounds.reduce((sum, round) => sum + round.steps, 0)}`
        : plain
          ? 'Press "Solve" to start.'
          : 'Press "Next round" to start.',
    );
    plot.render({
      x: [0, ROUNDS],
      y: [0, 0.35],
      series: [
        { name: 'Multiplier', points: [[0, 0], ...rounds.map((r, i) => [i + 1, r.multiplier])] },
      ],
    });
    showGoal();
    for (const stage of [map, arm, bars]) stage.redraw();
  }
  update();
}

/** A result that passes at its points and fails between them. */
function checkDemo() {
  const demo = document.getElementById('check-demo');
  const RADIUS = 1;
  const stage = createStage(demo.querySelector('canvas'), {
    bounds: [-1.9, 1.9, -0.2, 1.4],
    draw() {
      const { count, margin } = controls.values;
      const { path, between } = pathOverPost(count, RADIUS, margin / 1000);
      stage.disc([0, 0], RADIUS, { fill: '#d5d9df' });
      stage.text([0, 0.2], 'keep out', { size: 14 });
      stage.line(path, { stroke: BLUE, width: 3 });
      path.slice(1, -1).forEach((p) => stage.circle(p, 4.5, { fill: BLUE }));
      if (between.depth > TOLERANCE) {
        stage.circle(between.at, 11, { stroke: colors.bad, width: 3 });
        stage.text(between.at, 'cuts in', { size: 13, color: colors.bad, offset: [0, 24] });
      }
    },
  });
  const controls = bindControls(demo.querySelector('form'), update);
  function update() {
    const { count, margin } = controls.values;
    const { atPoints, between } = pathOverPost(count, RADIUS, margin / 1000);
    const say = (depth) =>
      depth > TOLERANCE
        ? `fails, ${(depth * 1000).toFixed(1)} mm too deep`
        : depth > 1e-9
          ? `passes, ${(depth * 1000).toFixed(1)} mm over is allowed`
          : `passes, ${Math.abs(depth * 1000).toFixed(1)} mm to spare`;
    show(demo, 'points', say(atPoints));
    show(demo, 'between', say(between.depth));
    stage.redraw();
  }
  update();
}

activeDemo();
penaltyDemo();
priceDemo();
limitDemo();
checkDemo();
