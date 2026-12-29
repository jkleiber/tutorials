// Symmetric positive definite systems with a banded matrix, and "arrow" systems: a band
// with one more unknown that touches everything. No DOM code, no dependencies.
//
//   const system = createArrow(size, bandwidth);   // all zeros
//   addTo(system.band, row, column, value);        // lower triangle, column <= row
//   system.border[row] += ...; system.corner += ...; system.rhs[row] += ...; system.rhsCorner += ...
//   const solution = solveArrow(system, { damping: 1e-3, cornerFloor: 1 });
//   if (solution) use(solution.x, solution.corner);  // null: not positive definite
//
// Without the extra unknown: `solveBand(band, rhs)`, or `factorBand` once and then
// `substitute` for each right-hand side.
//
// Every function that does arithmetic takes an optional counter, `{ operations: 0 }`. It adds one
// for each multiply-and-add, division and square root that it really does.

/**
 * The lower triangle of a symmetric `size` x `size` matrix whose entries are zero further than
 * `bandwidth` from the diagonal. Entry (row, column) is data[row * (bandwidth + 1) + column - row + bandwidth].
 */
export function createBand(size, bandwidth) {
  return { size, bandwidth, data: new Float64Array(size * (bandwidth + 1)) };
}

const indexOf = ({ bandwidth }, row, column) => row * (bandwidth + 1) + column - row + bandwidth;

/** Any entry of the symmetric matrix, on either side of the diagonal. */
export function entry(band, row, column) {
  const [low, high] = row < column ? [row, column] : [column, row];
  return high - low > band.bandwidth ? 0 : band.data[indexOf(band, high, low)];
}

/** Adds to entry (row, column) of the lower triangle: row - bandwidth <= column <= row. */
export function addTo(band, row, column, value) {
  if (column > row || row - column > band.bandwidth) {
    throw new RangeError(`(${row}, ${column}) is outside the lower band`);
  }
  band.data[indexOf(band, row, column)] += value;
}

/** The band of a full matrix, given as an array of rows. */
export function bandFrom(matrix, bandwidth) {
  const band = createBand(matrix.length, bandwidth);
  for (let i = 0; i < band.size; i++) {
    for (let j = Math.max(0, i - bandwidth); j <= i; j++) addTo(band, i, j, matrix[i][j]);
  }
  return band;
}

/**
 * Cholesky factorization: the lower triangular L, also a band, with L * transpose(L) = band.
 * Null if the matrix isn't positive definite. The input is not changed. `onCell(row, column)`
 * is called after each entry, in the order they are worked out.
 */
export function factorBand(band, counter = { operations: 0 }, onCell) {
  const { size, bandwidth } = band;
  const factor = { size, bandwidth, data: band.data.slice() };
  const { data } = factor;
  for (let i = 0; i < size; i++) {
    const first = Math.max(0, i - bandwidth);
    const rowI = indexOf(factor, i, 0); // data[rowI + k] is entry (i, k)
    for (let j = first; j <= i; j++) {
      const rowJ = indexOf(factor, j, 0);
      let sum = data[rowI + j];
      for (let k = Math.max(first, j - bandwidth); k < j; k++) {
        sum -= data[rowI + k] * data[rowJ + k];
        counter.operations++;
      }
      if (j < i) data[rowI + j] = sum / data[rowJ + j];
      else if (sum > 0) data[rowI + i] = Math.sqrt(sum);
      else return null;
      counter.operations++;
      onCell?.(i, j);
    }
  }
  return factor;
}

/** Solves L * transpose(L) * x = rhs: forward, then backward. Returns a new array. */
export function substitute(factor, rhs, counter = { operations: 0 }) {
  const { size, bandwidth, data } = factor;
  const x = Float64Array.from(rhs);
  for (let i = 0; i < size; i++) {
    const row = indexOf(factor, i, 0);
    for (let k = Math.max(0, i - bandwidth); k < i; k++) {
      x[i] -= data[row + k] * x[k];
      counter.operations++;
    }
    x[i] /= data[row + i];
    counter.operations++;
  }
  for (let i = size - 1; i >= 0; i--) {
    const row = indexOf(factor, i, 0);
    x[i] /= data[row + i];
    counter.operations++;
    for (let k = Math.max(0, i - bandwidth); k < i; k++) {
      x[k] -= data[row + k] * x[i];
      counter.operations++;
    }
  }
  return x;
}

/** Solves band * x = rhs. Null if the matrix isn't positive definite. */
export function solveBand(band, rhs, counter) {
  const factor = factorBand(band, counter);
  return factor && substitute(factor, rhs, counter);
}

/**
 * An arrow system, all zeros:
 *
 *   | band    border |   | x |   | rhs       |
 *   | border' corner | * | t | = | rhsCorner |
 */
export function createArrow(size, bandwidth) {
  return {
    band: createBand(size, bandwidth),
    border: new Float64Array(size),
    corner: 0,
    rhs: new Float64Array(size),
    rhsCorner: 0,
  };
}

/**
 * Solves an arrow system with a Schur complement. Returns { x, corner } with `corner` the
 * unknown t, or null if the (damped) matrix isn't positive definite. The input is not changed.
 *
 * As in swoop, damping adds `damping * (entry + floor)` to each entry of the diagonal.
 * `diagonalFloor` is one number for the whole band or an array with one for each row.
 */
export function solveArrow(
  { band, border, corner, rhs, rhsCorner },
  { damping = 0, diagonalFloor = 0, cornerFloor = 0 } = {},
  counter = { operations: 0 },
) {
  let damped = band;
  if (damping > 0) {
    damped = { ...band, data: band.data.slice() };
    for (let i = 0; i < band.size; i++) {
      const floor = typeof diagonalFloor === 'number' ? diagonalFloor : diagonalFloor[i];
      damped.data[indexOf(band, i, i)] += damping * (entry(band, i, i) + floor);
      counter.operations++;
    }
  }
  const factor = factorBand(damped, counter);
  if (!factor) return null;

  const byRhs = substitute(factor, rhs, counter);
  const byBorder = substitute(factor, border, counter);
  let pivot = corner + damping * (corner + cornerFloor);
  let remainder = rhsCorner;
  for (let i = 0; i < band.size; i++) {
    pivot -= border[i] * byBorder[i];
    remainder -= border[i] * byRhs[i];
    counter.operations += 2;
  }
  if (!(pivot > 0)) return null;

  const t = remainder / pivot;
  counter.operations++;
  const x = byRhs.map((value, i) => value - t * byBorder[i]);
  counter.operations += band.size;
  return { x, corner: t };
}

// ---- For the demos ----

/** A positive definite test matrix with ones in the whole band. */
export function sampleBand(size, bandwidth) {
  const band = createBand(size, bandwidth);
  for (let i = 0; i < size; i++) {
    for (let j = Math.max(0, i - bandwidth); j < i; j++) addTo(band, i, j, 1);
    addTo(band, i, i, 2 * bandwidth + 1);
  }
  return band;
}

/** Counts a complete solve by doing it: { factor, substitute, total }. */
export function countSolve(size, bandwidth) {
  const counter = { operations: 0 };
  const factor = factorBand(sampleBand(size, bandwidth), counter);
  const forFactor = counter.operations;
  substitute(factor, new Float64Array(size).fill(1), counter);
  return {
    factor: forFactor,
    substitute: counter.operations - forFactor,
    total: counter.operations,
  };
}

/** The cells of the factor in order, each with the operations done once it is known. */
export function traceFactor(size, bandwidth) {
  const counter = { operations: 0 };
  const cells = [];
  factorBand(sampleBand(size, bandwidth), counter, (row, column) =>
    cells.push({ row, column, operations: counter.operations }),
  );
  return cells;
}

/**
 * Which entries of the factor are not zero. `linked(i, j)` says whether the matrix has an entry
 * there, for i > j. Returns rows of 'entry', 'fill' (zero in the matrix, but not in the
 * factor) or null for the lower triangle, and the operations it takes when zeros are skipped.
 */
export function fillIn(size, linked) {
  const cells = Array.from({ length: size }, (_, i) =>
    Array.from({ length: i + 1 }, (_, j) => (i === j || linked(i, j) ? 'entry' : null)),
  );
  let operations = 0;
  for (let i = 0; i < size; i++) {
    for (let j = 0; j <= i; j++) {
      for (let k = 0; k < j; k++) {
        if (!cells[i][k] || !cells[j][k]) continue;
        operations++;
        cells[i][j] ??= 'fill';
      }
      if (cells[i][j]) operations++;
    }
  }
  return { cells, operations };
}

/** The furthest that two linked unknowns are apart in `order`. Links are pairs of names. */
export const bandwidthOf = (order, links) =>
  Math.max(...links.map(([a, b]) => Math.abs(order.indexOf(a) - order.indexOf(b))));

const DIFFERENCES = [[1], [-1, 1], [1, -2, 1], [-1, 3, -3, 1]];

/**
 * The path x that stays near `wished` but bends little: it minimizes the sum of
 * (x - wished)^2 plus `weight` times the squared differences of the given order (1 to 3).
 */
export function smoothSystem(wished, order, weight) {
  const band = createBand(wished.length, order);
  wished.forEach((_, i) => addTo(band, i, i, 1));
  const pattern = DIFFERENCES[order];
  for (let start = 0; start + order < wished.length; start++) {
    for (let a = 0; a <= order; a++) {
      for (let b = 0; b <= a; b++) {
        addTo(band, start + a, start + b, weight * pattern[a] * pattern[b]);
      }
    }
  }
  return { band, rhs: Float64Array.from(wished) };
}
