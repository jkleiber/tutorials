import './site.js';
import 'katex/dist/katex.min.css';
import '../styles/banded-systems.css';
import { LINKS, START_ORDER, UNKNOWNS } from './banded-puzzle.js';
import {
  bandwidthOf,
  countSolve,
  createArrow,
  entry,
  fillIn,
  sampleBand,
  smoothSystem,
  solveArrow,
  solveBand,
  traceFactor,
} from './banded-systems-math.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createLoop } from './lib/loop.js';
import { createPlot } from './lib/plot.js';
import { createStage } from './lib/stage.js';

const [BLUE, ORANGE] = colors.series;
const PALE_BLUE = '#cfe1f7';
const PALE_ORANGE = '#fbd5c0';
const LINE = '#c9ced6';

const show = (demo, name, text) => {
  const element = demo.querySelector(`[data-show="${name}"]`);
  if (element.textContent !== text) element.textContent = text;
};
const count = (number) => Math.round(number).toLocaleString('en');

/** Draws a square grid into a [0, 1] x [0, 1] area. `cellAt(row, column)` returns { fill, text, dot, ring }. */
function drawGrid(stage, size, cellAt) {
  const { ctx } = stage;
  const side = 1 / size;
  const pixels = side * stage.scale;
  for (let i = 0; i < size; i++) {
    for (let j = 0; j < size; j++) {
      const cell = cellAt(i, j) ?? {};
      const [x, y] = stage.px([j * side, 1 - i * side]);
      ctx.fillStyle = cell.fill ?? colors.surface;
      ctx.fillRect(x, y, pixels, pixels);
      ctx.strokeStyle = LINE;
      ctx.lineWidth = 0.75;
      ctx.strokeRect(x, y, pixels, pixels);
      const middle = [x + pixels / 2, y + pixels / 2];
      if (cell.dot) {
        ctx.beginPath();
        ctx.arc(...middle, Math.max(1.5, pixels * 0.14), 0, 2 * Math.PI);
        ctx.fillStyle = colors.ink;
        ctx.fill();
      }
      if (cell.text) {
        ctx.fillStyle = cell.color ?? colors.ink;
        ctx.font = `${Math.min(13, pixels * 0.42)}px 'Rubik Variable', system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cell.text, ...middle);
      }
      if (cell.ring) {
        ctx.strokeStyle = colors.accent;
        ctx.lineWidth = 2.5;
        ctx.strokeRect(x + 1.5, y + 1.5, pixels - 3, pixels - 3);
      }
    }
  }
}
const gridStage = (canvas, draw) => createStage(canvas, { bounds: [0, 1, 0, 1], draw });

/** A smoothed path, and the equations behind it. */
function pathDemo() {
  const demo = document.getElementById('path-demo');
  const [pathCanvas, matrixCanvas] = demo.querySelectorAll('canvas');
  const start = [0.4, 1.4, 0.7, 2.1, 1.2, 2.4, 1.3, 0.6, 1.5, 0.5];
  let wished = [...start];
  let selected = 4;

  const path = createStage(pathCanvas, {
    bounds: [-0.6, 9.6, -1.4, 4.4],
    handles: start.map((_, i) => ({
      position: () => [i, wished[i]],
      move([, y]) {
        wished[i] = y;
        selected = i;
        update();
      },
    })),
    draw(stage) {
      stage.grid(1);
      const { order, weight } = controls.values;
      const { band, rhs } = smoothSystem(wished, Number(order), weight);
      const x = solveBand(band, rhs);
      wished.forEach((y, i) => {
        stage.line(
          [
            [i, y],
            [i, x[i]],
          ],
          { stroke: colors.soft, width: 1, dash: [3, 4] },
        );
      });
      stage.line(
        [...x].map((y, i) => [i, y]),
        { stroke: BLUE, width: 3 },
      );
      x.forEach((y, i) => stage.circle([i, y], 4.5, { fill: BLUE }));
    },
  });
  const matrix = gridStage(matrixCanvas, (stage) => {
    const { order, weight } = controls.values;
    const { band } = smoothSystem(wished, Number(order), weight);
    drawGrid(stage, wished.length, (i, j) => {
      const value = entry(band, i, j);
      return {
        fill: value ? (i === selected ? PALE_ORANGE : PALE_BLUE) : undefined,
        text: value ? String(value) : i === selected ? '0' : '',
        color: value ? colors.ink : colors.soft,
      };
    });
  });
  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) {
      wished = [...start];
      selected = 4;
    }
    update();
  });
  function update() {
    const order = Number(controls.values.order);
    const from = Math.max(1, selected + 1 - order);
    const to = Math.min(wished.length, selected + 1 + order);
    show(
      demo,
      'row',
      `Point ${selected + 1} shares a cost with points ${from} to ${to}, so row ${selected + 1} has entries only there.`,
    );
    path.redraw();
    matrix.redraw();
  }
  update();
}

/** Forward, then backward substitution with a small factor. */
function substitutionDemo() {
  const demo = document.getElementById('substitution-demo');
  const L = [
    [2, 0, 0, 0],
    [1, 2, 0, 0],
    [0, 1, 1, 0],
    [0, 0, 2, 1],
  ];
  const b = [4, 8, 4, 5];
  const n = L.length;
  const body = demo.querySelector('tbody');
  const next = demo.querySelector('[data-step]');
  let done = 0;

  // The whole calculation, one unknown for each step.
  const y = [];
  const x = [];
  const notes = [];
  const explain = (name, row, known, value, size) => {
    const others = row
      .map((factor, k) => ({ factor, k }))
      .filter(({ factor, k }) => factor && known[k] !== undefined && k !== value.k);
    const parts = others.map(({ factor, k }) => ` - ${factor} × ${known[k]}`).join('');
    const sum = value.right - others.reduce((total, { factor, k }) => total + factor * known[k], 0);
    known[value.k] = sum / size;
    return `${name}${value.k + 1} = ${parts ? `(${value.right}${parts})` : value.right} / ${size} = ${known[value.k]}`;
  };
  for (let i = 0; i < n; i++) notes.push(explain('y', L[i], y, { k: i, right: b[i] }, L[i][i]));
  for (let i = n - 1; i >= 0; i--) {
    const row = L.map((other) => other[i]); // a row of the transposed factor
    notes.push(explain('x', row, x, { k: i, right: y[i] }, L[i][i]));
  }

  const update = () => {
    const forward = done <= n;
    const current = done === 0 ? -1 : done <= n ? done - 1 : 2 * n - done;
    show(
      demo,
      'phase',
      forward ? 'Forward: L y = b, from the top' : 'Backward: Lᵀ x = y, from the bottom',
    );
    show(
      demo,
      'note',
      done ? notes[done - 1] : 'The first row has a single unknown, so start there.',
    );
    show(demo, 'unknown', forward ? 'y' : 'x');
    show(demo, 'right', forward ? 'b' : 'y');
    body.replaceChildren(
      ...L.map((_, i) => {
        const row = document.createElement('tr');
        row.classList.toggle('now', i === current);
        const known = forward ? i < done : 2 * n - done <= i;
        const values = [
          ...L.map((_, k) => (forward ? L[i][k] : L[k][i]) || ''),
          known ? (forward ? y[i] : x[i]) : '?',
          forward ? b[i] : y[i],
        ];
        for (const value of values) {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.append(cell);
        }
        return row;
      }),
    );
    next.disabled = done === 2 * n;
  };
  next.addEventListener('click', () => {
    done++;
    update();
  });
  bindControls(demo.querySelector('form'), () => {
    done = 0;
    update();
  });
  update();
}

/** The main demo: a full and a banded factorization, at the same pace. */
function factorDemo() {
  const demo = document.getElementById('factor-demo');
  const [fullCanvas, bandCanvas] = demo.querySelectorAll('canvas');
  const play = demo.querySelector('[data-play]');
  const step = demo.querySelector('[data-step]');
  let traces;
  let operations = 0; // done so far, by each of the two

  const shape = () => {
    const { size } = controls.values;
    return { size, bandwidth: Math.min(controls.values.bandwidth, size - 1) };
  };
  const doneIn = (trace) => {
    let done = 0;
    while (done < trace.length && trace[done].operations <= operations) done++;
    return done;
  };
  const grid = (canvas, which) =>
    gridStage(canvas, (stage) => {
      const { size, bandwidth } = shape();
      const trace = traces[which];
      const done = doneIn(trace);
      const working = operations > 0 ? trace[done] : undefined;
      const last = trace[done - 1];
      const known = (i, j) => last && (i < last.row || (i === last.row && j <= last.column));
      drawGrid(stage, size, (i, j) => {
        const inBand = Math.abs(i - j) <= bandwidth;
        const used = which === 'full' || inBand;
        if (j <= i && used && known(i, j)) {
          const read = working && j < working.column && (i === working.row || i === working.column);
          return { fill: read ? ORANGE : BLUE, dot: read };
        }
        return {
          fill: inBand ? PALE_BLUE : undefined,
          ring: working?.row === i && working?.column === j,
        };
      });
    });
  const stages = [grid(fullCanvas, 'full'), grid(bandCanvas, 'band')];

  const loop = createLoop(demo, (seconds) => {
    const end = traces.full.at(-1).operations;
    operations = Math.min(end, operations + Math.max(seconds, 0) * Math.max(12, end / 8));
    if (operations >= end) pause();
    update();
  });
  function pause() {
    loop.pause();
    play.textContent = 'Play';
  }
  play.addEventListener('click', () => {
    if (loop.playing) return pause();
    if (operations >= traces.full.at(-1).operations) operations = 0;
    play.textContent = 'Pause';
    loop.play();
  });
  step.addEventListener('click', () => {
    pause();
    const next = Object.values(traces).flatMap((trace) => trace[doneIn(trace)]?.operations ?? []);
    operations = Math.min(...next);
    update();
  });
  const controls = bindControls(demo.querySelector('form'), () => {
    pause();
    restart();
  });
  function restart() {
    const { size, bandwidth } = shape();
    controls.set({ bandwidth });
    traces = { full: traceFactor(size, size - 1), band: traceFactor(size, bandwidth) };
    operations = 0;
    const totals = { full: countSolve(size, size - 1), band: countSolve(size, bandwidth) };
    for (const which of ['full', 'band']) {
      show(demo, `${which}-factor`, count(totals[which].factor));
      show(demo, `${which}-substitute`, count(totals[which].substitute));
      show(demo, `${which}-total`, count(totals[which].total));
    }
    show(demo, 'ratio', `${(totals.full.total / totals.band.total).toFixed(1)} times`);
    update();
  }
  function update() {
    for (const which of ['full', 'band']) {
      const end = traces[which].at(-1).operations;
      show(demo, `${which}-now`, count(Math.min(Math.floor(operations), end)));
    }
    step.disabled = operations >= traces.full.at(-1).operations;
    for (const stage of stages) stage.redraw();
  }
  restart();
}

/** Counted work against size. */
function growthDemo() {
  const demo = document.getElementById('growth-demo');
  const sizes = Array.from({ length: 21 }, (_, i) => Math.max(1, i * 10));
  const full = sizes.map((n) => [n, countSolve(n, n - 1).total]);
  const plot = createPlot(demo.querySelector('[data-plot]'), {
    title: 'Operations for one solve',
    xLabel: 'number of unknowns',
    yLabel: '(thousands)',
  });
  const controls = bindControls(demo.querySelector('form'), update);
  function update() {
    const { size, bandwidth } = controls.values;
    const work = (n) => ({
      full: countSolve(n, n - 1).total,
      band: countSolve(n, Math.min(bandwidth, n - 1)).total,
    });
    const now = work(size);
    const half = work(size / 2);
    for (const which of ['full', 'band']) {
      show(demo, `${which}-half`, count(half[which]));
      show(demo, `${which}-size`, count(now[which]));
      show(demo, `${which}-growth`, `× ${(now[which] / half[which]).toFixed(1)}`);
    }
    show(demo, 'half', count(size / 2));
    show(demo, 'size', count(size));
    plot.render({
      x: [0, 200],
      y: [0, 1400],
      cursor: size,
      series: [
        { name: 'Full', points: full.map(([n, value]) => [n, value / 1000]) },
        {
          name: `Bandwidth ${bandwidth}`,
          dash: [7, 5],
          points: sizes.map((n) => [n, work(n).band / 1000]),
        },
      ],
    });
  }
  update();
}

/** The puzzle: find an order with a narrow band. */
function orderDemo() {
  const demo = document.getElementById('order-demo');
  const [networkCanvas, matrixCanvas] = demo.querySelectorAll('canvas');
  const list = demo.querySelector('.order');
  const GOAL = 2;
  let order = [...START_ORDER];
  let picked = null;
  let swaps = 0;

  const placeOf = (name) => [Number(name[1]), name[0] === 'A' ? 1 : 0];
  const network = createStage(networkCanvas, {
    bounds: [0.3, 4.7, -0.55, 1.55],
    draw(stage) {
      const width = bandwidthOf(order, LINKS);
      for (const [a, b] of LINKS) {
        const apart = Math.abs(order.indexOf(a) - order.indexOf(b));
        const widest = apart === width && width > GOAL;
        stage.line([placeOf(a), placeOf(b)], {
          stroke: widest ? colors.accent : colors.soft,
          width: widest ? 5 : 2,
        });
      }
      for (const name of UNKNOWNS) {
        const isPicked = name === picked;
        stage.circle(placeOf(name), 17, {
          fill: isPicked ? PALE_ORANGE : PALE_BLUE,
          stroke: isPicked ? colors.accent : BLUE,
          width: isPicked ? 4 : 2,
        });
        stage.text(placeOf(name), String(order.indexOf(name) + 1), { weight: 500 });
        stage.text(placeOf(name), name, {
          size: 13,
          color: colors.soft,
          offset: [0, name[0] === 'A' ? -28 : 28],
        });
      }
    },
  });
  const linked = (i, j) =>
    LINKS.some(
      ([a, b]) => (a === order[i] && b === order[j]) || (b === order[i] && a === order[j]),
    );
  const matrix = createStage(matrixCanvas, {
    bounds: [-0.09, 1, 0, 1.09],
    draw(stage) {
      const { cells } = fillIn(order.length, linked);
      const width = bandwidthOf(order, LINKS);
      drawGrid(stage, order.length, (i, j) => {
        const cell = i >= j ? cells[i][j] : null;
        if (i === j || linked(i, j)) return { fill: i >= j ? BLUE : PALE_BLUE };
        if (cell === 'fill') return { fill: PALE_ORANGE, dot: true };
        return { fill: Math.abs(i - j) <= width ? '#f0f2f5' : undefined };
      });
      order.forEach((name, i) => {
        const at = (i + 0.5) / order.length;
        const style = { size: 12, color: name === picked ? colors.accent : colors.soft };
        stage.text([-0.045, 1 - at], name, style);
        stage.text([at, 1.045], name, style);
      });
    },
  });

  const buttons = order.map((_, place) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.addEventListener('click', () => {
      const name = order[place];
      if (picked === null) picked = name;
      else {
        if (picked !== name) {
          const other = order.indexOf(picked);
          [order[place], order[other]] = [order[other], order[place]];
          swaps++;
        }
        picked = null;
      }
      update();
    });
    item.append(button);
    list.append(item);
    return button;
  });

  bindControls(demo.querySelector('form'), () => {
    order = [...START_ORDER];
    picked = null;
    swaps = 0;
    update();
  });
  function update() {
    buttons.forEach((button, place) => {
      button.textContent = order[place];
      button.setAttribute('aria-pressed', String(order[place] === picked));
      button.setAttribute('aria-label', `${order[place]}, place ${place + 1}`);
    });
    const width = bandwidthOf(order, LINKS);
    const { cells } = fillIn(order.length, linked);
    const total = countSolve(order.length, width).total;
    show(demo, 'width', String(width));
    show(demo, 'fill', String(cells.flat().filter((cell) => cell === 'fill').length));
    show(demo, 'total', count(total));
    show(demo, 'swaps', String(swaps));
    setGoal(
      demo.querySelector('.goal'),
      width <= GOAL,
      width <= GOAL
        ? `a bandwidth of ${width}, the narrowest there is, after ${swaps} swaps.`
        : `the bandwidth is ${width}. Get it down to ${GOAL}.`,
    );
    network.redraw();
    matrix.redraw();
  }
  update();
}

/** Where to put the unknown that touches everything. */
function arrowDemo() {
  const demo = document.getElementById('arrow-demo');
  const [matrixCanvas, factorCanvas] = demo.querySelectorAll('canvas');
  const BAND = 2;
  let pattern;
  const total = () => controls.values.size + 1;
  const isShared = (i) => i === (controls.values.place === 'first' ? 0 : total() - 1);
  const linked = (i, j) => isShared(i) || isShared(j) || Math.abs(i - j) <= BAND;

  const matrix = gridStage(matrixCanvas, (stage) =>
    drawGrid(stage, total(), (i, j) => {
      if (isShared(i) || isShared(j)) return { fill: '#b9e4d6' };
      return { fill: linked(i, j) ? PALE_BLUE : undefined };
    }),
  );
  const factor = gridStage(factorCanvas, (stage) =>
    drawGrid(stage, total(), (i, j) => {
      const cell = i >= j ? pattern.cells[i][j] : null;
      if (cell === 'fill') return { fill: PALE_ORANGE, dot: true };
      return { fill: cell ? (isShared(i) || isShared(j) ? colors.series[2] : BLUE) : undefined };
    }),
  );
  const controls = bindControls(demo.querySelector('form'), update);
  function update() {
    const { size } = controls.values;
    pattern = fillIn(total(), linked);
    show(demo, 'fill', String(pattern.cells.flat().filter((cell) => cell === 'fill').length));
    show(demo, 'work', count(pattern.operations));

    const counter = { operations: 0 };
    const system = createArrow(size, BAND);
    system.band = sampleBand(size, BAND);
    system.border.fill(1);
    system.rhs.fill(1);
    system.corner = size;
    solveArrow(system, {}, counter);
    show(demo, 'full', count(countSolve(total(), size).total));
    show(demo, 'arrow', count(counter.operations));
    matrix.redraw();
    factor.redraw();
  }
  update();
}

pathDemo();
substitutionDemo();
factorDemo();
growthDemo();
orderDemo();
arrowDemo();
