// A canvas with world coordinates (y up), draggable handles and drawing helpers.
import { colors } from './colors.js';
import { clamp, distance, normalize, perp, sub } from './vec.js';

const HIT_RADIUS = 24; // CSS pixels: comfortable for a finger

/**
 * @param {HTMLCanvasElement} canvas  give it an `aria-label` that describes the drawing
 * @param {object} options
 * @param {[number, number, number, number]} options.bounds  [xMin, xMax, yMin, yMax]; sets the
 *   canvas's aspect ratio, so x and y always share one scale
 * @param {(stage) => void} options.draw  draws everything; called by `stage.redraw()` and on resize
 * @param {Array<{ position: () => number[], move: (point: number[]) => void, enabled?: () => boolean }>}
 *   [options.handles]  draggable points. `move` updates your state; a redraw follows.
 *   With the canvas focused, arrow keys move the selected handle and N selects the next one.
 * @param {{ start?, move?, end? }} [options.pointer]  receives world points for drags that
 *   don't begin on a handle, for freehand drawing. Return false from `start` to ignore one.
 */
export function createStage(canvas, { bounds, draw, handles = [], pointer }) {
  const [xMin, xMax, yMin, yMax] = bounds;
  const ctx = canvas.getContext('2d');
  let scale = 1; // CSS pixels per world unit
  let queued = false;
  let selected = 0;
  let dragging = null;

  const px = ([x, y]) => [(x - xMin) * scale, (yMax - y) * scale];
  const world = ([x, y]) => [x / scale + xMin, yMax - y / scale];
  const inside = ([x, y]) => [clamp(x, xMin, xMax), clamp(y, yMin, yMax)];

  function paint() {
    queued = false;
    const ratio = canvas.width / (canvas.clientWidth || 1);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    ctx.lineCap = ctx.lineJoin = 'round';
    draw(stage);
    handles.forEach((handle, i) => {
      if (handle.enabled && !handle.enabled()) return;
      const focused = i === selected && canvas.matches(':focus-visible');
      const active = handle === dragging || focused;
      stage.circle(handle.position(), active ? 10 : 8, {
        fill: colors.surface,
        stroke: colors.accent,
        width: active ? 4 : 2.5,
      });
    });
  }

  function redraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(paint);
  }

  function resize() {
    if (!canvas.clientWidth) return;
    scale = canvas.clientWidth / (xMax - xMin);
    canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
    canvas.height = Math.round((canvas.width * (yMax - yMin)) / (xMax - xMin));
    paint();
  }

  /** Strokes and/or fills the current path. Widths are in CSS pixels. */
  function finish({ fill, stroke, width = 2, dash = [], alpha = 1 }) {
    ctx.save();
    ctx.globalAlpha = alpha;
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Points are in world coordinates. Style: { fill, stroke, width, dash, alpha }.
  const stage = {
    canvas,
    ctx,
    bounds,
    px,
    world,
    redraw,
    get scale() {
      return scale;
    },
    /** Open path through `points`. */
    line(points, style = {}) {
      ctx.beginPath();
      points.forEach((point) => ctx.lineTo(...px(point)));
      finish({ stroke: colors.ink, ...style });
    },
    polygon(points, style = {}) {
      ctx.beginPath();
      points.forEach((point) => ctx.lineTo(...px(point)));
      ctx.closePath();
      finish({ fill: colors.obstacle, ...style });
    },
    /** Circle with a radius in CSS pixels, for markers and joints. */
    circle(center, radius, style = {}) {
      ctx.beginPath();
      ctx.arc(...px(center), radius, 0, 2 * Math.PI);
      finish(Object.keys(style).length ? style : { fill: colors.ink });
    },
    /** Circle with a radius in world units, for shapes and obstacles. */
    disc(center, radius, style = {}) {
      stage.circle(center, radius * scale, { fill: colors.obstacle, ...style });
    },
    arrow(from, to, style = {}) {
      const { stroke = colors.ink, width = 2.5, alpha = 1 } = style;
      const a = px(from);
      const b = px(to);
      const length = distance(a, b);
      if (length < 1) return;
      const head = Math.min(6 + width * 2, length);
      const direction = normalize(sub(b, a));
      const side = perp(direction);
      const neck = [b[0] - direction[0] * head, b[1] - direction[1] * head];
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...neck);
      finish({ ...style, fill: undefined, stroke, width });
      ctx.beginPath();
      ctx.moveTo(...b);
      ctx.lineTo(neck[0] + side[0] * head * 0.45, neck[1] + side[1] * head * 0.45);
      ctx.lineTo(neck[0] - side[0] * head * 0.45, neck[1] - side[1] * head * 0.45);
      ctx.closePath();
      finish({ fill: stroke, alpha });
    },
    /** `offset` is in CSS pixels, y down. */
    text(
      point,
      text,
      { color = colors.ink, size = 14, align = 'center', offset = [0, 0], weight = 400 } = {},
    ) {
      const [x, y] = px(point);
      ctx.fillStyle = color;
      ctx.font = `${weight} ${size}px 'Rubik Variable', system-ui, sans-serif`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      // A halo keeps labels readable over lines.
      ctx.strokeStyle = colors.surface;
      ctx.lineWidth = 4;
      ctx.strokeText(text, x + offset[0], y + offset[1]);
      ctx.fillText(text, x + offset[0], y + offset[1]);
    },
    /** Grid lines every `spacing` world units, with darker axes through zero. */
    grid(spacing = 1) {
      for (let x = Math.ceil(xMin / spacing) * spacing; x <= xMax; x += spacing) {
        const axis = Math.abs(x) < spacing / 1e3;
        stage.line(
          [
            [x, yMin],
            [x, yMax],
          ],
          { stroke: axis ? '#c3c8d0' : colors.grid, width: 1 },
        );
      }
      for (let y = Math.ceil(yMin / spacing) * spacing; y <= yMax; y += spacing) {
        const axis = Math.abs(y) < spacing / 1e3;
        stage.line(
          [
            [xMin, y],
            [xMax, y],
          ],
          { stroke: axis ? '#c3c8d0' : colors.grid, width: 1 },
        );
      }
    },
    /** A planar arm through `points` (see arm.js). */
    arm(points, { color = colors.series[0], width = 10, alpha = 1 } = {}) {
      stage.line(points, { stroke: color, width, alpha });
      points.slice(0, -1).forEach((point) => {
        stage.circle(point, width * 0.6, {
          fill: colors.surface,
          stroke: colors.ink,
          width: 2,
          alpha,
        });
      });
      stage.circle(points.at(-1), width * 0.5, { fill: colors.ink, alpha });
    },
  };

  function eventPoint(event) {
    const box = canvas.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  }

  function handleAt(point) {
    let best = null;
    let bestDistance = HIT_RADIUS;
    for (const handle of handles) {
      if (handle.enabled && !handle.enabled()) continue;
      const d = distance(px(handle.position()), point);
      if (d < bestDistance) [best, bestDistance] = [handle, d];
    }
    return best;
  }

  const toWorld = (event) => inside(world(eventPoint(event)));

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const handle = handleAt(eventPoint(event));
    if (handle) {
      dragging = handle;
      selected = handles.indexOf(handle);
    } else if (pointer && pointer.start?.(toWorld(event)) !== false) {
      dragging = pointer;
    } else return;
    canvas.setPointerCapture(event.pointerId);
    redraw();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (dragging) {
      dragging.move?.(toWorld(event));
      redraw();
    } else {
      canvas.style.cursor = handleAt(eventPoint(event)) ? 'grab' : pointer ? 'crosshair' : '';
    }
  });
  const release = () => {
    if (!dragging) return;
    if (dragging === pointer) pointer.end?.();
    dragging = null;
    redraw();
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  // Let the page scroll on touch unless the finger lands on something draggable.
  canvas.addEventListener(
    'touchstart',
    (event) => {
      if (pointer || handleAt(eventPoint(event.touches[0]))) event.preventDefault();
    },
    { passive: false },
  );

  if (handles.length > 0) {
    canvas.tabIndex = 0;
    canvas.addEventListener('focus', redraw);
    canvas.addEventListener('blur', redraw);
    canvas.addEventListener('keydown', (event) => {
      const usable = handles.filter((handle) => !handle.enabled || handle.enabled());
      if (usable.length === 0) return;
      if (event.key === 'n' || event.key === 'N') {
        const next = (usable.indexOf(handles[selected]) + 1) % usable.length;
        selected = handles.indexOf(usable[next]);
        return redraw();
      }
      const direction = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, 1],
        ArrowDown: [0, -1],
      }[event.key];
      if (!direction) return;
      event.preventDefault();
      if (!usable.includes(handles[selected])) selected = handles.indexOf(usable[0]);
      const step = ((xMax - xMin) / 100) * (event.shiftKey ? 5 : 1);
      const [x, y] = handles[selected].position();
      handles[selected].move(inside([x + direction[0] * step, y + direction[1] * step]));
      redraw();
    });
  }

  canvas.style.aspectRatio = `${xMax - xMin} / ${yMax - yMin}`;
  new ResizeObserver(resize).observe(canvas);
  document.fonts?.ready.then(redraw);

  return stage;
}
