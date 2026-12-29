// The hand-drawn floor maps of the RRT-Connect tutorial, and the check of its design
// goal. No DOM code.
import { connected } from './configuration-space-math.js';
import { createRandom } from './lib/random.js';
import { distance, lerp } from './lib/vec.js';
import {
  cellIndex,
  cellsClear,
  growOneTree,
  growTwoTrees,
  paintCells,
  runSearch,
} from './rrt-connect-math.js';

export const FLOOR = { width: 12, height: 8, cell: 0.1 }; // metres
const BRUSH = 0.25;

/** An empty floor: a grid for `paintCells`, with the planning problems it poses. */
export function createFloor() {
  const { width, height, cell } = FLOOR;
  const columns = Math.round(width / cell);
  const rows = Math.round(height / cell);
  const floor = { columns, rows, size: cell, cells: new Uint8Array(columns * rows) };
  return Object.assign(floor, {
    problem: (start, goal) => ({
      start,
      goal,
      bounds: [[0, width], [0, height]], // prettier-ignore
      step: 0.6,
      isFree: (point) => !floor.cells[cellIndex(floor, point)],
      edgeFree: (a, b) => cellsClear(floor, a, b),
    }),
    /** Whether there is any way at all from the start to the goal. */
    reachable: (start, goal) =>
      connected(floor.cells, columns, cellIndex(floor, start), cellIndex(floor, goal)),
  });
}

/** Paints lines of obstacles, each a list of points. */
export function paintStrokes(floor, strokes) {
  for (const stroke of strokes) {
    stroke.slice(1).forEach((end, i) => {
      const count = Math.ceil(distance(stroke[i], end) / 0.1);
      for (let k = 0; k <= count; k++) {
        paintCells(floor, lerp(stroke[i], end, k / count), BRUSH, true);
      }
    });
  }
}

// prettier-ignore
export const MAPS = {
  empty: [],
  wall: [[[6, 0], [6, 6]]],
  tunnel: [[[5.8, 4.55], [11.4, 4.55], [11.4, 3.45], [5.8, 3.45]]],
  pocket: [[[9, 2.6], [9, 5.4], [11.2, 5.4]], [[9, 2.6], [11.2, 2.6], [11.2, 4.4]]],
  posts: [[[3, 0], [3, 3.4]], [[5.4, 2.6], [5.4, 8]], [[7.8, 0], [7.8, 2.4]], [[7.8, 4.4], [7.8, 5.6]], [[9.8, 4.6], [12, 4.6]]],
};

/** The middle value. Infinity stands for a search that gave up. */
export const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Infinity;

/** Runs both planners over several seeds, so that luck doesn't decide the design goal. */
export const judge = {
  SEEDS: 11,
  MIN: 8, // left end of the chart
  CAP: 1500, // lines tried before a planner gives up
  STRUGGLE: 300, // the single tree's median must be at least this
  QUICK: 100, // the two trees' median must be at most this

  run(problem, seed) {
    const count = (grow) => {
      const search = grow({ ...problem, random: createRandom(seed), maxIterations: Infinity });
      const { path, attempts } = runSearch(search, judge.CAP);
      return path ? attempts : Infinity;
    };
    return { one: count(growOneTree), two: count(growTwoTrees) };
  },

  /** Returns [whether the goal is reached, what to tell the reader]. */
  verdict({ one, two }) {
    const [single, double] = [median(one), median(two)];
    const lines = (count) => (count === Infinity ? 'gave up' : `needed ${count} lines`);
    const summary = `in a typical run, one tree ${lines(single)} and two trees ${lines(double)}.`;
    const struggles = single >= judge.STRUGGLE;
    const quick = double <= judge.QUICK && two.every(Number.isFinite);
    let advice = '';
    if (!struggles && !quick) advice = ' Two trees need a clear run towards each other.';
    else if (!struggles) advice = ' One tree finds this too easy.';
    else if (!quick) advice = ' Two trees struggle here as well.';
    return [struggles && quick, summary + advice];
  },
};
