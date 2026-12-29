// A small line plot on a canvas, cheap enough to redraw on every frame.
import { colors } from './colors.js';
import { clamp } from './vec.js';

const MARGIN = { top: 12, right: 14, bottom: 40, left: 48 };
const HEIGHT = 220;

function ticks(min, max, count) {
  const rough = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999);
  const result = [];
  for (let i = Math.ceil(min / step - 1e-9); i * step <= max + step * 1e-9; i++) {
    result.push(Number((i * step).toPrecision(12)));
  }
  return result;
}

const format = (value) => String(Number(value.toPrecision(3)));

/**
 * Creates a plot inside `element`: a legend, a canvas and a hover readout.
 *
 * `render({ series, x, y, limits, cursor })` draws it:
 *   series  [{ name, points: [[x, y], ...], color?, dash? }], at most four
 *   x, y    [min, max]; both are found from the data when left out
 *   limits  [{ value, label? }]  dashed horizontal lines
 *   cursor  x position of a vertical line, such as the current time
 *
 * `title`, `xLabel` and `yLabel` should name the quantity and its unit. Never put two
 * units on one plot; use two plots.
 */
export function createPlot(element, { title, xLabel, yLabel, height = HEIGHT }) {
  element.classList.add('plot');
  const heading = document.createElement('h4');
  heading.textContent = title;
  const legend = document.createElement('p');
  legend.className = 'plot-legend';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${title}: ${yLabel} against ${xLabel}`);
  canvas.style.height = `${height}px`;
  element.append(heading, legend, canvas);

  const ctx = canvas.getContext('2d');
  let data = { series: [] };
  let hover = null;
  let queued = false;
  let legendKey = '';

  const seriesColor = (series, i) => series.color ?? colors.series[i];

  function updateLegend(at) {
    const items = data.series.map((series, i) => {
      let value = '';
      if (at !== null && series.points.length > 0) {
        const nearest = series.points.reduce((a, b) =>
          Math.abs(b[0] - at) < Math.abs(a[0] - at) ? b : a,
        );
        value = ` ${format(nearest[1])}`;
      }
      return [series.name + value, seriesColor(series, i)];
    });
    const key = JSON.stringify(items);
    if (key === legendKey) return;
    legendKey = key;
    legend.replaceChildren(
      ...items.map(([text, color]) => {
        const item = document.createElement('span');
        item.textContent = text;
        item.style.setProperty('--color', color);
        return item;
      }),
    );
  }

  function range(axis, pad) {
    let min = Infinity;
    let max = -Infinity;
    for (const { points } of data.series) {
      for (const point of points) {
        if (!Number.isFinite(point[axis])) continue;
        min = Math.min(min, point[axis]);
        max = Math.max(max, point[axis]);
      }
    }
    if (axis === 1) {
      for (const { value } of data.limits ?? []) {
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
    }
    if (min > max) return [0, 1];
    const margin = (max - min) * pad || Math.abs(max) * 0.1 || 1;
    return pad ? [min - margin, max + margin] : max > min ? [min, max] : [min, min + 1];
  }

  function paint() {
    queued = false;
    const width = canvas.clientWidth;
    if (!width) return;
    const ratio = devicePixelRatio;
    if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio);
    if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const [x0, x1] = data.x ?? range(0, 0);
    const [y0, y1] = data.y ?? range(1, 0.08);
    const right = width - MARGIN.right;
    const bottom = height - MARGIN.bottom;
    const px = (x) => MARGIN.left + ((x - x0) / (x1 - x0)) * (right - MARGIN.left);
    const py = (y) => bottom - ((y - y0) / (y1 - y0)) * (bottom - MARGIN.top);

    const stroke = (points, color, lineWidth, dash = []) => {
      ctx.beginPath();
      points.forEach((point) => ctx.lineTo(...point));
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.setLineDash(dash);
      ctx.stroke();
      ctx.setLineDash([]);
    };

    ctx.font = "12px 'Rubik Variable', system-ui, sans-serif";
    ctx.fillStyle = colors.soft;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (const y of ticks(y0, y1, 6)) {
      stroke(
        [
          [MARGIN.left, py(y)],
          [right, py(y)],
        ],
        y === 0 ? '#c3c8d0' : colors.grid,
        1,
      );
      ctx.fillText(format(y), MARGIN.left - 8, py(y));
    }
    ctx.textAlign = 'center';
    for (const x of ticks(x0, x1, width < 400 ? 4 : 6)) ctx.fillText(format(x), px(x), bottom + 12);
    ctx.fillText(xLabel, (MARGIN.left + right) / 2, bottom + 30);

    ctx.save();
    ctx.beginPath();
    ctx.rect(MARGIN.left, MARGIN.top - 2, right - MARGIN.left, bottom - MARGIN.top + 4);
    ctx.clip();
    ctx.lineJoin = 'round';
    for (const { value, label } of data.limits ?? []) {
      stroke(
        [
          [MARGIN.left, py(value)],
          [right, py(value)],
        ],
        colors.bad,
        1.5,
        [6, 4],
      );
      if (label) {
        ctx.fillStyle = colors.bad;
        ctx.textAlign = 'right';
        const above = py(value) > MARGIN.top + 16;
        ctx.fillText(label, right - 4, py(value) + (above ? -9 : 10));
      }
    }
    data.series.forEach((series, i) => {
      const points = series.points
        .filter((point) => Number.isFinite(point[1]))
        .map(([x, y]) => [px(x), py(clamp(y, -1e9, 1e9))]);
      stroke(points, seriesColor(series, i), 2, series.dash);
    });
    const at =
      hover === null
        ? (data.cursor ?? null)
        : x0 + ((hover - MARGIN.left) / (right - MARGIN.left)) * (x1 - x0);
    if (at !== null)
      stroke(
        [
          [px(at), MARGIN.top],
          [px(at), bottom],
        ],
        colors.ink,
        1,
      );
    ctx.restore();
    updateLegend(at);
  }

  const redraw = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(paint);
  };

  const onHover = (event) => {
    const x = event.clientX - canvas.getBoundingClientRect().left;
    hover = clamp(x, MARGIN.left, canvas.clientWidth - MARGIN.right);
    redraw();
  };
  canvas.addEventListener('pointermove', onHover);
  canvas.addEventListener('pointerdown', onHover);
  canvas.addEventListener('pointerleave', () => {
    hover = null;
    redraw();
  });
  new ResizeObserver(redraw).observe(canvas);
  document.fonts?.ready.then(redraw);

  // The y label sits beside the title, where it can be read without turning.
  const unit = document.createElement('span');
  unit.textContent = yLabel;
  heading.append(' ', unit);

  return {
    render(next) {
      data = next;
      redraw();
    },
  };
}
