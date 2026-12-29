// Draws frames and shows matrices and coordinates. Shared by the kinematics tutorials.
import '../styles/frame-view.css';
import { apply } from './coordinate-frames-math.js';
import { colors } from './lib/colors.js';

/** A number with fixed digits, and never "-0.00". */
export const fixed = (value, digits = 2) => {
  const text = value.toFixed(digits);
  return Number(text) === 0 ? (0).toFixed(digits) : text;
};

export const coordinates = (point, digits = 2) =>
  `(${point.map((value) => fixed(value, digits)).join(', ')})`;

/** Draws the axes of a planar pose. The x axis is thick and the y axis thin. */
export function drawFrame(
  stage,
  pose,
  {
    name = '',
    color = colors.ink,
    length = 1,
    alpha = 1,
    nameOffset = [-14, 14],
    axes = true,
  } = {},
) {
  const y = apply(pose, [0, length]);
  const x = apply(pose, [length, 0]);
  stage.arrow(pose.position, y, { stroke: color, width: 1.75, alpha });
  stage.arrow(pose.position, x, { stroke: color, width: 3.5, alpha });
  if (axes) {
    const past = length + 15 / stage.scale;
    stage.text(apply(pose, [past, 0]), 'x', { color, size: 13 });
    stage.text(apply(pose, [0, past]), 'y', { color, size: 13 });
  }
  if (name) stage.text(pose.position, name, { color, offset: nameOffset, weight: 600, size: 15 });
}

/** Fills `element` with a table drawn as a matrix. */
export function showMatrix(element, rows, digits = 2) {
  const table = document.createElement('table');
  table.className = 'matrix';
  for (const row of rows) {
    const tr = table.insertRow();
    for (const value of row) tr.insertCell().textContent = fixed(value, digits);
  }
  element.replaceChildren(table);
}

/** Writes values into the cells of an existing table: one list per row of its body. */
export function fillTable(table, rows, digits = 2) {
  rows.forEach((values, i) => {
    const cells = table.tBodies[0].rows[i].querySelectorAll('td');
    values.forEach((value, j) => {
      cells[j].textContent = typeof value === 'number' ? fixed(value, digits) : value;
    });
  });
}
