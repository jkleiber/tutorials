// Contour maps of a function of two unknowns, shared by the optimization tutorials.
// `contourLines` has no DOM code; `createContourMap` draws on a stage (see lib/stage.js).
import { colors } from './lib/colors.js';
import { clamp } from './lib/vec.js';

/** Values of `f([x, y])` on a grid of `columns` x `rows` cells, one row after another. */
function sample(f, [xMin, xMax, yMin, yMax], columns, rows) {
  const values = new Float64Array((columns + 1) * (rows + 1));
  for (let j = 0, i = 0; j <= rows; j++) {
    const y = yMin + ((yMax - yMin) * j) / rows;
    for (let k = 0; k <= columns; k++) values[i++] = f([xMin + ((xMax - xMin) * k) / columns, y]);
  }
  return values;
}

/** Line segments [[x, y], [x, y]] along which `f` equals `level` (marching squares). */
export function contourLines(f, bounds, level, columns = 90, rows = 60) {
  return linesFrom(sample(f, bounds, columns, rows), bounds, level, columns, rows);
}

function linesFrom(values, [xMin, xMax, yMin, yMax], level, columns, rows) {
  const width = (xMax - xMin) / columns;
  const height = (yMax - yMin) / rows;
  const segments = [];
  for (let j = 0; j < rows; j++) {
    for (let k = 0; k < columns; k++) {
      // Corners counterclockwise from the bottom left, and where the level crosses each edge.
      const corners = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
      const v = corners.map(([dx, dy]) => values[(j + dy) * (columns + 1) + k + dx] - level);
      const crossings = [];
      for (let e = 0; e < 4; e++) {
        const next = (e + 1) % 4;
        if (v[e] > 0 === v[next] > 0) continue;
        const t = v[e] / (v[e] - v[next]);
        const [ax, ay] = corners[e];
        const [bx, by] = corners[next];
        crossings.push([
          xMin + (k + ax + (bx - ax) * t) * width,
          yMin + (j + ay + (by - ay) * t) * height,
        ]);
      }
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        segments.push([crossings[i], crossings[i + 1]]);
      }
    }
  }
  return segments;
}

const LOW = [178, 208, 242];
const HIGH = [255, 255, 255];
const BITMAP_WIDTH = 360;

/**
 * A shaded contour map: the lower the value, the bluer. `draw(stage)` draws it, and
 * `update(f)` changes the function. `forbidden(point)`, if given, is positive where points
 * are not allowed; that area is hatched and outlined.
 */
export function createContourMap({ f, bounds, levels, forbidden }) {
  const [xMin, xMax, yMin, yMax] = bounds;
  const columns = 120;
  const rows = Math.round((columns * (yMax - yMin)) / (xMax - xMin));
  const bitmap = document.createElement('canvas');
  bitmap.width = BITMAP_WIDTH;
  bitmap.height = Math.round((BITMAP_WIDTH * (yMax - yMin)) / (xMax - xMin));
  const edge = forbidden ? contourLines(forbidden, bounds, 0, columns, rows) : [];
  let lines = [];

  function update(next) {
    const { width, height } = bitmap;
    const ctx = bitmap.getContext('2d');
    const image = ctx.createImageData(width, height);
    for (let j = 0, i = 0; j < height; j++) {
      for (let k = 0; k < width; k++, i += 4) {
        const point = [
          xMin + ((k + 0.5) / width) * (xMax - xMin),
          yMax - ((j + 0.5) / height) * (yMax - yMin),
        ];
        const value = next(point);
        let band = 0;
        while (band < levels.length && value > levels[band]) band++;
        const t = band / levels.length;
        for (let c = 0; c < 3; c++) image.data[i + c] = LOW[c] + (HIGH[c] - LOW[c]) * t;
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    const values = sample(next, bounds, columns, rows);
    lines = levels.flatMap((level) => linesFrom(values, bounds, level, columns, rows));
  }
  update(f);

  function strokeAll(stage, segments, color, width) {
    const { ctx } = stage;
    ctx.beginPath();
    for (const [a, b] of segments) {
      ctx.moveTo(...stage.px(a));
      ctx.lineTo(...stage.px(b));
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function hatch(stage) {
    const gap = 9 / stage.scale; // between hatch lines
    const step = 3 / stage.scale; // along them
    const segments = [];
    for (let c = xMin - yMax; c < xMax - yMin; c += gap) {
      let from = null;
      let last = null;
      for (let y = Math.max(yMin, xMin - c); y <= Math.min(yMax, xMax - c); y += step) {
        const point = [y + c, y];
        if (forbidden(point) > 0) {
          from ??= point;
          last = point;
        } else if (from) {
          segments.push([from, last]);
          from = null;
        }
      }
      if (from) segments.push([from, last]);
    }
    stage.ctx.globalAlpha = 0.45;
    strokeAll(stage, segments, colors.bad, 1);
    stage.ctx.globalAlpha = 1;
    strokeAll(stage, edge, colors.bad, 2);
  }

  return {
    update,
    draw(stage) {
      const [x, y] = stage.px([xMin, yMax]);
      const [right, bottom] = stage.px([xMax, yMin]);
      stage.ctx.drawImage(bitmap, x, y, right - x, bottom - y);
      strokeAll(stage, lines, '#7fa3cc', 1);
      if (forbidden) hatch(stage);
    },
  };
}

/** Axes for a map of joint angles: elbow across, shoulder up, in degrees. */
export function drawAngleAxes(stage) {
  const [xMin, xMax, yMin, yMax] = stage.bounds;
  const small = { size: 12, color: colors.soft };
  const quarter = Math.PI / 2;
  for (const turn of [-1, 0, 1]) {
    stage.text([turn * quarter, yMin], `${turn * 90}°`, { ...small, offset: [0, -10] });
    if (turn * quarter > yMin && turn * quarter < yMax)
      stage.text([xMin, turn * quarter], `${turn * 90}°`, {
        ...small,
        align: 'left',
        offset: [5, 0],
      });
  }
  stage.text([xMax, yMin], 'elbow →', { ...small, align: 'right', offset: [-6, -10] });
  stage.text([xMin, yMax], '↑ shoulder', { ...small, align: 'left', offset: [5, 12] });
}

/** A run on the map: a line with a dot at each point. Off-map points are cut off by the edge. */
export function drawPath(stage, path, { color, dash = [], dots = true, square = false } = {}) {
  const points = path.map((p) => p.map((value) => clamp(value, -50, 50)));
  stage.line(points, { stroke: colors.surface, width: 5, alpha: 0.7 });
  stage.line(points, { stroke: color, width: 2.5, dash });
  if (!dots) return;
  for (const point of points) {
    if (!square) {
      stage.circle(point, 3.5, { fill: color });
      continue;
    }
    const [x, y] = stage.px(point);
    stage.ctx.fillStyle = color;
    stage.ctx.fillRect(x - 3, y - 3, 6, 6);
  }
}
