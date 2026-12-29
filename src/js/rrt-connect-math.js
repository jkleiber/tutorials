// Path search with rapidly-exploring random trees. No DOM code.
//
// Works for any number of joints. A pose is an array with one number per joint, and
// a problem is an object with:
//
//   start, goal    poses
//   bounds         [[lowest, highest], ...] for each joint. Joints are walls at both
//                  ends: angles never wrap around, so -100 and 260 degrees differ.
//   isFree(pose)          whether a pose is clear of obstacles
//   edgeFree(from, to)    whether the whole straight line between two poses is clear
//   distance(a, b)        how far apart two poses are. Euclidean if left out. It must be
//                         a norm of a - b; see `travelTime`.
//   step                  longest line to add at once, in units of `distance`. If left
//                         out, 15% of what the widest joint needs to cross its range.
//   random()              numbers in [0, 1), such as from createRandom(seed)
//
// To plan a path in one call, use `planPath` and then `shortcut`:
//
//   const path = planPath({ start, goal, bounds, isFree, edgeFree, random });
//   const shorter = path && shortcut(path, { edgeFree, random, iterations: 40 });
//
// To watch a search, loop over `growTwoTrees` or `growOneTree`, which stop after
// each attempt to add a line to a tree.

export const euclidean = (a, b) => Math.hypot(...a.map((value, i) => value - b[i]));

/** Distance as the time the slowest joint needs, with every joint at full speed. */
export const travelTime = (speeds) => (a, b) =>
  Math.max(...a.map((value, i) => Math.abs(value - b[i]) / speeds[i]));

const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);

/** Total length of a path. */
export const pathLength = (path, distance = euclidean) =>
  path.slice(1).reduce((sum, pose, i) => sum + distance(path[i], pose), 0);

export function defaultStep(bounds, distance = euclidean) {
  const low = bounds.map(([min]) => min);
  const widest = bounds.map(([, max], joint) =>
    distance(
      low,
      low.map((value, i) => (i === joint ? max : value)),
    ),
  );
  return 0.15 * Math.max(...widest);
}

/** Index of the pose in a tree that is closest to `target`. */
export function nearest(poses, target, distance = euclidean) {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < poses.length; i++) {
    const d = distance(poses[i], target);
    if (d < bestDistance) [best, bestDistance] = [i, d];
  }
  return best;
}

const createTree = (root) => ({ poses: [root], parents: [-1] });

/**
 * Tries to add one line to a tree, from its nearest pose towards `target`.
 * Returns { from, pose, result }: `from` is the index of the nearest pose, `pose` where
 * the line ends, and `result` is 'blocked' (nothing added), 'advanced' (one step
 * closer) or 'reached' (the line ends at the target).
 */
export function extend(tree, target, { edgeFree, distance = euclidean, step }) {
  const from = nearest(tree.poses, target, distance);
  const near = tree.poses[from];
  const gap = distance(near, target);
  const reach = gap <= step;
  const pose = reach ? target : mix(near, target, step / gap);
  if (!edgeFree(near, pose)) return { from, pose, result: 'blocked' };
  tree.poses.push(pose);
  tree.parents.push(from);
  return { from, pose, result: reach ? 'reached' : 'advanced' };
}

/** The poses from a tree's root to one of its nodes. */
export function trace(tree, node = tree.poses.length - 1) {
  const path = [];
  for (let i = node; i >= 0; i = tree.parents[i]) path.push(tree.poses[i]);
  return path.reverse();
}

const samplePose = (bounds, random) => bounds.map(([min, max]) => min + random() * (max - min));

const complete = (problem) => ({
  ...problem,
  distance: problem.distance ?? euclidean,
  step: problem.step ?? defaultStep(problem.bounds, problem.distance),
  maxIterations: problem.maxIterations ?? 5000,
});

const canStart = ({ start, goal, bounds, isFree }) =>
  [start, goal].every(
    (pose) => pose.every((v, i) => v >= bounds[i][0] && v <= bounds[i][1]) && isFree(pose),
  );

/**
 * RRT-Connect, one attempt at a time. A generator that yields after every `extend`:
 *
 *   { trees, tree, target, from, pose, result, connecting }
 *
 * `trees` is [from the start, from the goal]; `tree` is which of them was extended;
 * `connecting` is false when reaching for a random pose and true when reaching for
 * the other tree. Returns the path when the trees meet (the for loop drops it: read
 * `value` from `next()`), or null after `maxIterations` random poses.
 */
export function* growTwoTrees(problem) {
  const options = complete(problem);
  if (!canStart(options)) return null;
  const trees = [createTree(options.start), createTree(options.goal)];
  for (let i = 0; i < options.maxIterations; i++) {
    const growing = i % 2;
    const other = 1 - growing;
    const sample = samplePose(options.bounds, options.random);
    const grown = extend(trees[growing], sample, options);
    yield { trees, tree: growing, target: sample, connecting: false, ...grown };
    if (grown.result === 'blocked') continue;

    let reaching;
    do {
      reaching = extend(trees[other], grown.pose, options);
      yield { trees, tree: other, target: grown.pose, connecting: true, ...reaching };
    } while (reaching.result === 'advanced');

    if (reaching.result === 'reached') {
      // Both end at the meeting pose: keep it once.
      return [...trace(trees[0]), ...trace(trees[1]).reverse().slice(1)];
    }
  }
  return null;
}

/**
 * The plain RRT: a single tree from the start, one attempt at a time. It reaches for
 * the goal instead of a random pose every `1 / goalBias` attempts on average, and
 * finishes when a line ends there. Yields and returns the same as `growTwoTrees`.
 */
export function* growOneTree({ goalBias = 0.05, ...problem }) {
  const options = complete(problem);
  if (!canStart(options)) return null;
  const tree = createTree(options.start);
  for (let i = 0; i < options.maxIterations; i++) {
    const aim = options.random() < goalBias;
    const target = aim ? options.goal : samplePose(options.bounds, options.random);
    const grown = extend(tree, target, options);
    yield { trees: [tree], tree: 0, target, connecting: aim, ...grown };
    if (aim && grown.result === 'reached') return trace(tree);
  }
  return null;
}

/** Runs a search to its end. Gives up after `maxAttempts`. Returns { path, attempts }. */
export function runSearch(search, maxAttempts = Infinity) {
  for (let attempts = 0; attempts <= maxAttempts; attempts++) {
    const { done, value } = search.next();
    if (done) return { path: value, attempts };
  }
  return { path: null, attempts: maxAttempts };
}

/**
 * Finds a path around obstacles with RRT-Connect. Takes a problem as described at the
 * top of this file, and `maxIterations` (5000 random poses if left out).
 *
 * Returns poses from `start` to `goal`, whose straight lines all pass `edgeFree`, or
 * null: no path found in time, or the start or goal is blocked or out of bounds. The
 * path is jagged, so follow with `shortcut`. It doesn't try the straight line first.
 */
export const planPath = (problem) => runSearch(growTwoTrees(problem)).path;

/**
 * One attempt to shorten a path: picks two random places along it and, if the straight
 * line between them is clear, cuts out everything in between.
 * Returns { path, line, result }: `line` is the two ends, and `result` is 'cut',
 * 'blocked' or 'skipped' (both places were on the same line, so there's nothing to cut).
 */
export function tryShortcut(path, { edgeFree, random }) {
  const count = path.length - 1;
  const places = [random() * count, random() * count].sort((a, b) => a - b);
  const [first, second] = places.map((place) => Math.min(Math.floor(place), count - 1));
  const line = [
    mix(path[first], path[first + 1], places[0] - first),
    mix(path[second], path[second + 1], places[1] - second),
  ];
  if (first === second) return { path, line, result: 'skipped' };
  if (!edgeFree(...line)) return { path, line, result: 'blocked' };
  return {
    path: [...path.slice(0, first + 1), ...line, ...path.slice(second + 1)],
    line,
    result: 'cut',
  };
}

/**
 * Straightens a path with `iterations` random shortcuts. Returns a new path with the
 * same ends, never longer than the old one. Every line still passes `edgeFree`,
 * as long as parts of a clear line are clear too.
 */
export function shortcut(path, { edgeFree, random, iterations = 40 }) {
  let result = path;
  for (let i = 0; i < iterations && result.length > 2; i++) {
    result = tryShortcut(result, { edgeFree, random }).path;
  }
  return result;
}

/** How many poses a grid needs: `perJoint` angles for each of `joints` joints. */
export const gridPoses = (perJoint, joints) => perJoint ** joints;

// Maps drawn by hand: a grid of cells, 1 where blocked.

/** Marks (or clears) the cells of a grid whose centres are within `radius` of a point. */
export function paintCells(grid, center, radius, blocked) {
  const { cells, columns, rows, size } = grid;
  const span = (at, count) => [
    Math.max(0, Math.floor((at - radius) / size)),
    Math.min(count - 1, Math.floor((at + radius) / size)),
  ];
  const [left, right] = span(center[0], columns);
  const [bottom, top] = span(center[1], rows);
  for (let row = bottom; row <= top; row++) {
    for (let column = left; column <= right; column++) {
      const x = (column + 0.5) * size - center[0];
      const y = (row + 0.5) * size - center[1];
      if (Math.hypot(x, y) <= radius) cells[row * columns + column] = blocked ? 1 : 0;
    }
  }
}

const cellAt = (at, size, count) => Math.min(Math.max(Math.floor(at / size), 0), count - 1);

export const cellIndex = ({ columns, rows, size }, [x, y]) =>
  cellAt(y, size, rows) * columns + cellAt(x, size, columns);

/** Whether a line crosses no blocked cell. Exact: visits every cell on the way. */
export function cellsClear(grid, a, b) {
  const crossings = [0, 1];
  for (const axis of [0, 1]) {
    const travel = b[axis] - a[axis];
    if (travel === 0) continue;
    const low = Math.min(a[axis], b[axis]) / grid.size;
    const high = Math.max(a[axis], b[axis]) / grid.size;
    for (let i = Math.ceil(low); i <= high; i++) crossings.push((i * grid.size - a[axis]) / travel);
  }
  crossings.sort((x, y) => x - y);
  for (let i = 1; i < crossings.length; i++) {
    const t = (crossings[i - 1] + crossings[i]) / 2;
    if (grid.cells[cellIndex(grid, mix(a, b, t))]) return false;
  }
  return true;
}
