import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addTo,
  bandFrom,
  bandwidthOf,
  countSolve,
  createArrow,
  createBand,
  entry,
  factorBand,
  fillIn,
  smoothSystem,
  solveArrow,
  solveBand,
  traceFactor,
} from '../src/js/banded-systems-math.js';
import { LINKS, START_ORDER, UNKNOWNS } from '../src/js/banded-puzzle.js';
import { createRandom } from '../src/js/lib/random.js';

const close = (a, b, tolerance = 1e-9) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${a} is not within ${tolerance} of ${b}`);

/** Gaussian elimination with pivoting, to compare with. */
function solveDense(matrix, rhs) {
  const rows = matrix.map((row, i) => [...row, rhs[i]]);
  const n = rows.length;
  for (let k = 0; k < n; k++) {
    let best = k;
    for (let i = k; i < n; i++) if (Math.abs(rows[i][k]) > Math.abs(rows[best][k])) best = i;
    [rows[k], rows[best]] = [rows[best], rows[k]];
    for (let i = 0; i < n; i++) {
      if (i === k) continue;
      const f = rows[i][k] / rows[k][k];
      for (let j = k; j <= n; j++) rows[i][j] -= f * rows[k][j];
    }
  }
  return rows.map((row, i) => row[n] / row[i]);
}

/** A random arrow system built like least squares, so that it is positive definite. */
function randomArrow(size, bandwidth, seed) {
  const random = createRandom(seed);
  const system = createArrow(size, bandwidth);
  for (let first = -bandwidth; first < size; first++) {
    for (let repeat = 0; repeat < 2; repeat++) {
      const g = Array.from({ length: size }, (_, i) =>
        i >= first && i <= first + bandwidth ? random() - 0.5 : 0,
      );
      const last = random() - 0.5;
      const r = random() - 0.5;
      for (let i = Math.max(0, first); i <= Math.min(size - 1, first + bandwidth); i++) {
        for (let j = Math.max(0, first); j <= i; j++) addTo(system.band, i, j, g[i] * g[j]);
        system.border[i] += g[i] * last;
        system.rhs[i] -= g[i] * r;
      }
      system.corner += last * last;
      system.rhsCorner -= last * r;
    }
  }
  return system;
}

const full = ({ band, border, corner }) => [
  ...Array.from({ length: band.size }, (_, i) => [
    ...Array.from({ length: band.size }, (_, j) => entry(band, i, j)),
    border[i],
  ]),
  [...border, corner],
];

test('the factor of a known matrix', () => {
  const factor = factorBand(
    bandFrom(
      [
        [4, 2, 0],
        [2, 5, 2],
        [0, 2, 5],
      ],
      1,
    ),
  );
  assert.deepEqual([...factor.data], [0, 2, 1, 2, 1, 2]);
});

test('a banded solve agrees with Gaussian elimination, at every bandwidth', () => {
  for (const size of [1, 2, 7, 12]) {
    for (let bandwidth = 0; bandwidth < size; bandwidth++) {
      const { band, rhs } = randomArrow(size, bandwidth, 10 * size + bandwidth);
      const before = band.data.slice();
      const matrix = full({ band, border: [], corner: 0 })
        .slice(0, size)
        .map((row) => row.slice(0, size));
      const expected = solveDense(matrix, [...rhs]);
      solveBand(band, rhs).forEach((value, i) => close(value, expected[i], 1e-6));
      assert.deepEqual(band.data, before);
    }
  }
});

test('an arrow solve agrees with solving the whole matrix, with and without damping', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const system = randomArrow(9, 3, seed);
    for (const damping of [0, 0.2]) {
      const diagonalFloor = Array.from({ length: 9 }, (_, i) => 0.1 * i);
      const matrix = full(system);
      matrix.forEach((row, i) => (row[i] += damping * (row[i] + (diagonalFloor[i] ?? 1))));
      const expected = solveDense(matrix, [...system.rhs, system.rhsCorner]);
      const { x, corner } = solveArrow(system, { damping, diagonalFloor, cornerFloor: 1 });
      [...x, corner].forEach((value, i) => close(value, expected[i], 1e-6));
    }
  }
});

test('a matrix that is not positive definite is refused', () => {
  const band = bandFrom(
    [
      [1, 2],
      [2, 1],
    ],
    1,
  );
  assert.equal(factorBand(band), null);
  assert.equal(solveBand(band, [1, 1]), null);
  const arrow = createArrow(1, 0);
  addTo(arrow.band, 0, 0, 1);
  arrow.border[0] = 2;
  arrow.corner = 1;
  assert.equal(solveArrow(arrow), null);
  assert.ok(solveArrow(arrow, { damping: 1, cornerFloor: 5 }));
  assert.throws(() => addTo(createBand(4, 1), 3, 1, 1), RangeError);
});

test('counted operations match the exact formulas', () => {
  for (const n of [1, 2, 5, 20, 60]) {
    const { factor, substitute } = countSolve(n, n - 1);
    // One for each entry, and one for each k < j <= i.
    assert.equal(factor, (n * (n + 1)) / 2 + ((n - 1) * n * (n + 1)) / 6);
    assert.equal(substitute, n * (n + 1));
  }
  // Doubling the size: eight times the work for a full matrix, twice for a band.
  close(countSolve(400, 399).factor / countSolve(200, 199).factor, 8, 0.1);
  close(countSolve(400, 3).total / countSolve(200, 3).total, 2, 0.02);
  assert.equal(traceFactor(12, 4).at(-1).operations, countSolve(12, 4).factor);
});

test('the symbolic factor agrees with the numbers', () => {
  // A band has no fill-in, and skips nothing.
  const band = fillIn(12, (i, j) => i - j <= 3);
  assert.ok(!band.cells.flat().includes('fill'));
  assert.equal(band.operations, countSolve(12, 3).factor);
  // An unknown that touches everything: last is free, first fills the matrix.
  const last = fillIn(10, (i, j) => i - j <= 1 || i === 9);
  const first = fillIn(10, (i, j) => i - j <= 1 || j === 0);
  assert.ok(!last.cells.flat().includes('fill'));
  assert.ok(!first.cells.flat().includes(null));
});

test('the numbers quoted for swoop: 6 joints and 32 segments', () => {
  const [size, bandwidth] = [6 * (32 - 3), 4 * 6 - 1];
  const counter = { operations: 0 };
  solveArrow(randomArrow(size, bandwidth, 1), { damping: 1e-4, cornerFloor: 1 }, counter);
  assert.equal(size, 174);
  assert.ok(Math.abs(countSolve(size + 1, size).total - 939400) < 100);
  assert.ok(Math.abs(counter.operations - 63897) < 100, `${counter.operations}`);
});

test('the puzzle starts wide, and its narrowest band is 2', () => {
  assert.deepEqual([...START_ORDER].sort(), [...UNKNOWNS].sort());
  assert.ok(bandwidthOf(START_ORDER, LINKS) >= 6);
  assert.equal(bandwidthOf(UNKNOWNS, LINKS), 2);
  const search = (order, rest) => {
    if (order.length > 1) {
      const placed = LINKS.filter((link) => link.every((name) => order.includes(name)));
      if (placed.length && bandwidthOf(order, placed) > 1) return false;
    }
    if (rest.length === 0) return true;
    return rest.some((name) =>
      search(
        [...order, name],
        rest.filter((other) => other !== name),
      ),
    );
  };
  assert.equal(search([], UNKNOWNS), false);
});

test('the smooth path is the lowest point of its cost', () => {
  const wished = [0, 1, -1, 2, 0.5, 0, 1];
  for (const order of [1, 2, 3]) {
    const { band, rhs } = smoothSystem(wished, order, 0.7);
    const x = [...solveBand(band, rhs)];
    const cost = (p) => {
      let differences = p;
      for (let i = 0; i < order; i++) {
        differences = differences.slice(1).map((value, k) => value - differences[k]);
      }
      const squares = (list) => list.reduce((sum, value) => sum + value * value, 0);
      return squares(p.map((value, i) => value - wished[i])) + 0.7 * squares(differences);
    };
    for (let i = 0; i < x.length; i++) {
      for (const d of [-1e-3, 1e-3]) {
        assert.ok(cost(x) < cost(x.map((value, k) => value + (k === i ? d : 0))));
      }
    }
  }
});
