import './site.js';
import 'katex/dist/katex.min.css';
import {
  area,
  circleDistance,
  judgePush,
  outline,
  pointDistance,
  separation,
  shadow,
  shapeDistance,
} from './collision-shapes-math.js';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createPlot } from './lib/plot.js';
import { createStage } from './lib/stage.js';
import {
  add,
  clamp,
  degrees,
  distance,
  dot,
  lerp,
  normalize,
  perp,
  radians,
  rotate,
  scale,
  sub,
} from './lib/vec.js';

const [COLOR_A, COLOR_B] = colors.series;
const cm = (value) => `${value.toFixed(1)} cm`;
const cell = (root, name) => root.querySelector(`[data-value="${name}"]`);

/** Draws a shape, with its name on the side facing away from the other one. */
function drawShape(stage, shape, color, name, other) {
  stage.polygon(outline(shape), { fill: color, alpha: 0.25 });
  stage.polygon(outline(shape), { fill: undefined, stroke: color, width: 2.5 });
  if (!name) return;
  const [x, y] = rotate(normalize(sub(shape.center, other.center)), 0.9);
  stage.text(shape.center, name, { color, weight: 600, size: 16, offset: [x * 22, -y * 22] });
}

/** The line between the closest points, with the signed distance beside it. */
function drawGap(stage, { value, normal, pointA, pointB }, avoid = []) {
  const color = value < 0 ? colors.bad : colors.good;
  stage.line([pointA, pointB], { stroke: color, width: 3 });
  stage.circle(pointA, 4, { fill: color });
  stage.circle(pointB, 4, { fill: color });
  // On the side with more room: away from the edge of the drawing and the points in `avoid`.
  const middle = lerp(pointA, pointB, 0.5);
  const [, , yMin, yMax] = stage.bounds;
  const room = (side) => {
    const label = add(middle, scale(side, 6));
    return Math.min(label[1] - yMin, yMax - label[1], ...avoid.map((p) => distance(p, label)));
  };
  const up = perp(normal);
  const side = room(up) >= room(scale(up, -1)) ? up : scale(up, -1);
  const away = 20 + 20 * Math.abs(side[0]);
  stage.text(middle, cm(value), {
    color,
    weight: 600,
    offset: [side[0] * away, -side[1] * away],
  });
}

/** Draws an axis beside the shapes, and the shadow that each of them casts on it. */
function drawShadows(stage, a, b, axis, gap) {
  const side = perp(axis);
  const [shadowA, shadowB] = [shadow(a, axis), shadow(b, axis)];
  const ends = [Math.min(shadowA[0], shadowB[0]), Math.max(shadowA[1], shadowB[1])];
  // As far to one side of the shapes as the drawing has room for.
  const [xMin, xMax, yMin, yMax] = stage.bounds;
  const fits = (offset) =>
    ends.every((end) => {
      const [x, y] = add(scale(axis, end), scale(side, offset));
      return x > xMin + 1.5 && x < xMax - 1.5 && y > yMin + 1.5 && y < yMax - 1.5;
    });
  const middle = dot(add(a.center, b.center), side) / 2;
  let away = middle;
  for (let offset = -45; offset <= 45; offset += 0.5) {
    if (fits(offset) && Math.abs(offset - middle) > Math.abs(away - middle)) away = offset;
  }
  const at = (along, across = 0) => add(scale(axis, along), scale(side, away + across));

  stage.line([at(-80), at(80)], { stroke: colors.soft, width: 1 });
  for (const [shape, ends, color, across] of [
    [a, shadowA, COLOR_A, 0.6],
    [b, shadowB, COLOR_B, -0.6],
  ]) {
    for (const end of ends) {
      // From the furthest point of the shape down to the axis.
      const edge = outline(shape).reduce((best, point) =>
        Math.abs(dot(point, axis) - end) < Math.abs(dot(best, axis) - end) ? point : best,
      );
      stage.line([edge, at(end)], { stroke: color, width: 1, dash: [3, 4] });
    }
    stage.line([at(ends[0], across), at(ends[1], across)], { stroke: color, width: 6 });
  }
  const inner = [Math.max(shadowA[0], shadowB[0]), Math.min(shadowA[1], shadowB[1])];
  stage.line([at(inner[0]), at(inner[1])], {
    stroke: gap > 0 ? colors.good : colors.bad,
    width: 3,
  });
}

const centerHandle = (shape, moved = () => {}) => ({
  position: () => shape.center,
  move: (point) => {
    shape.center = point;
    moved();
  },
});

// Wrapping a part in one rounded box.
{
  const demo = document.querySelector('#wrap-demo');
  const PART = [
    [-13, -3.5],
    [-9, -5.5],
    [-4, -4.5],
    [11, -2.5],
    [13, 0],
    [11, 2.5],
    [-4, 4.5],
    [-9, 5.5],
    [-13, 3.5],
  ];
  const partArea =
    PART.reduce((sum, [x, y], i) => {
      const [nextX, nextY] = PART[(i + 1) % PART.length];
      return sum + x * nextY - nextX * y;
    }, 0) / 2;

  const controls = bindControls(demo.querySelector('form'), update);
  const stage = createStage(demo.querySelector('canvas'), {
    bounds: [-20, 20, -12, 12],
    draw(s) {
      const { x, y, radius } = controls.values;
      const shape = { center: [0, 0], angle: 0, half: [x, y], radius };
      s.grid(5);
      s.polygon(outline(shape), { fill: COLOR_A, alpha: 0.18 });
      s.polygon(PART, { fill: colors.obstacle });
      s.circle([-9, 0], 7, { fill: colors.surface });
      s.circle([10, 0], 5, { fill: colors.surface });
      s.polygon(outline(shape), { fill: undefined, stroke: COLOR_A, width: 2.5 });
      s.polygon(outline({ ...shape, radius: 0 }), {
        fill: undefined,
        stroke: colors.ink,
        width: 2,
        dash: [5, 5],
      });
      if (x + y === 0) s.circle([0, 0], 4);
      for (const point of PART) {
        if (pointDistance(point, shape) > 1e-9)
          s.circle(point, 6, { stroke: colors.bad, width: 3 });
      }
    },
  });

  function update() {
    const { x, y, radius } = controls.values;
    const shape = { center: [0, 0], angle: 0, half: [x, y], radius };
    const sides = (x > 0) + (y > 0);
    let kind = ['Circle (a sphere in 3D)', 'Capsule', 'Box with round corners'][sides];
    if (radius === 0) kind = ['Point', 'Line', 'Box'][sides];
    const covered = PART.every((point) => pointDistance(point, shape) <= 1e-9);
    const extra = Math.round((area(shape) / partArea - 1) * 100);
    cell(demo, 'kind').textContent = kind;
    cell(demo, 'covered').textContent = covered ? 'Yes' : 'No, see the red rings';
    cell(demo, 'extra').textContent = covered
      ? `${extra}% larger than the part`
      : 'Not covered yet';
    stage.redraw();
  }
  update();
}

// The gap between two circles, with a margin.
{
  const demo = document.querySelector('#gap-demo');
  const start = [
    [-9, 1],
    [9, -2],
  ];
  const a = { center: start[0], angle: 0, half: [0, 0], radius: 5 };
  const b = { center: start[1], angle: 0, half: [0, 0], radius: 7 };
  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) [a.center, b.center] = start;
    update();
  });
  const stage = createStage(demo.querySelector('canvas'), {
    bounds: [-26, 26, -16, 16],
    handles: [centerHandle(a, update), centerHandle(b, update)],
    draw(s) {
      const { margin } = controls.values;
      const result = shapeDistance(a, b);
      s.grid(5);
      if (margin > 0) {
        s.polygon(outline(b, margin), { fill: undefined, stroke: colors.soft, dash: [6, 5] });
      }
      drawShape(s, a, COLOR_A, 'A', b);
      drawShape(s, b, COLOR_B, 'B', a);
      s.arrow(result.pointB, add(result.pointB, scale(result.normal, 6)), { width: 2 });
      drawGap(s, result);
    },
  });

  function update() {
    const { radiusA, radiusB, margin } = controls.values;
    a.radius = radiusA;
    b.radius = radiusB;
    const centers = distance(a.center, b.center);
    const value = circleDistance(a.center, a.radius, b.center, b.radius);
    cell(demo, 'centers').textContent = cm(centers);
    cell(demo, 'value').textContent = cm(value);
    cell(demo, 'slack').textContent = cm(value - margin);
    cell(demo, 'verdict').textContent =
      value < 0 ? 'Overlapping' : value < margin ? 'Clear, but too close' : 'Clear, with margin';
    stage.redraw();
  }
  update();
}

// Shadows on an axis of the reader's choice.
{
  const demo = document.querySelector('#shadow-demo');
  const start = [-7, 5];
  const a = { center: start, angle: radians(25), half: [8, 4], radius: 0 };
  const b = { center: [8, -3], angle: radians(-20), half: [7, 5], radius: 0 };
  const controls = bindControls(demo.querySelector('form'), (_, name) => {
    if (!name) a.center = start;
    update();
  });
  const direction = (angle) => [Math.cos(radians(angle)), Math.sin(radians(angle))];
  const stage = createStage(demo.querySelector('canvas'), {
    bounds: [-30, 30, -22, 22],
    handles: [centerHandle(a, update)],
    draw(s) {
      const axis = direction(controls.values.direction);
      drawShadows(s, a, b, axis, separation(a, b, axis));
      drawShape(s, a, COLOR_A, 'A', b);
      drawShape(s, b, COLOR_B, 'B', a);
    },
  });
  const plot = createPlot(demo.querySelector('[data-plot]'), {
    title: 'Gap between the shadows',
    xLabel: 'direction of the axis (degrees)',
    yLabel: 'cm',
  });

  function update() {
    const angle = controls.values.direction;
    const gap = separation(a, b, direction(angle));
    const curve = Array.from({ length: 181 }, (_, i) => [i, separation(a, b, direction(i))]);
    const values = curve.map(([, value]) => value);
    // A stem from far below up to the curve, at each direction in `angles`.
    const stems = (angles) =>
      angles
        .sort((p, q) => p - q)
        .flatMap((x) => [
          [x, separation(a, b, direction(x))],
          [x, -1e5],
        ]);
    const sides = (shape) => [0, 90].map((turn) => (degrees(shape.angle) + turn + 180) % 180);
    plot.render({
      series: [
        { name: 'Any direction', points: curve, color: colors.ink },
        { name: 'Your axis', points: stems([angle]), color: colors.accent },
        { name: "A's sides", points: stems(sides(a)), color: COLOR_A, dash: [8, 4] },
        { name: "B's sides", points: stems(sides(b)), color: COLOR_B, dash: [3, 4] },
      ],
      x: [0, 180],
      y: [Math.min(...values) - 2, Math.max(...values, 0) + 2],
    });
    cell(demo, 'shadows').textContent =
      gap > 0 ? `Apart by ${cm(gap)}: the boxes cannot touch` : `Overlap by ${cm(-gap)}: no proof`;
    cell(demo, 'value').textContent = cm(shapeDistance(a, b).value);
    stage.redraw();
  }
  update();
}

// The main demo: two shapes, the four candidate axes and the shortest push.
{
  const demo = document.querySelector('#distance-demo');
  const form = demo.querySelector('form');
  const pushButton = demo.querySelector('[data-push]');
  const goal = demo.querySelector('.goal');
  const MIN_DEPTH = 3;
  const HALVES = { box: [8, 5], capsule: [8, 0], circle: [0, 0] };
  const RADII = { box: 0, capsule: 3, circle: 6 };
  const AXIS_NAMES = ["A's long side", "A's short side", "B's long side", "B's short side"];
  const start = { a: [-13, 5], b: [10, -4] };
  const a = { center: start.a, angle: 0, half: HALVES.box, radius: 0 };
  const b = { center: start.b, angle: 0, half: HALVES.box, radius: 0 };
  let push = null; // { from, depth, reached, moved }

  const controls = bindControls(form, (_, name) => {
    if (!name) {
      a.center = start.a;
      b.center = start.b;
    }
    push = null;
    update();
  });
  const bothBoxes = () => controls.values.shapeA === 'box' && controls.values.shapeB === 'box';

  /** A small handle that turns a shape. */
  const turnHandle = (shape, name) => ({
    enabled: () => controls.values[name === 'angleA' ? 'shapeA' : 'shapeB'] !== 'circle',
    position: () => add(shape.center, rotate([shape.half[0] + 6, 0], shape.angle)),
    move: (point) => {
      const [x, y] = sub(point, shape.center);
      push = null;
      controls.set({ [name]: Math.round(degrees(Math.atan2(y, x))) });
      update();
    },
  });

  const stage = createStage(demo.querySelector('[data-scene]'), {
    bounds: [-32, 32, -24, 24],
    handles: [
      centerHandle(a, update),
      centerHandle(b, () => {
        push = null;
        update();
      }),
      turnHandle(a, 'angleA'),
      turnHandle(b, 'angleB'),
    ],
    draw(s) {
      const result = shapeDistance(a, b);
      const { value, normal, pointB, axes, best } = result;
      if (bothBoxes()) drawShadows(s, a, b, axes[best].axis, axes[best].separation);
      for (const [shape, color] of [
        [a, COLOR_A],
        [b, COLOR_B],
      ]) {
        if (shape.half[0] === 0) continue;
        const handle = add(shape.center, rotate([shape.half[0] + 6, 0], shape.angle));
        s.line([shape.center, handle], { stroke: color, width: 1.5, dash: [2, 4] });
      }
      drawShape(s, a, COLOR_A, 'A', b);
      drawShape(s, b, COLOR_B, 'B', a);
      if (push) {
        s.polygon(outline({ ...a, center: push.from }), {
          fill: undefined,
          stroke: COLOR_A,
          width: 1.5,
          dash: [5, 5],
        });
        s.arrow(push.from, a.center, { stroke: colors.ink });
      }
      // The answer stays hidden while the reader is pushing.
      if (!push || value >= 0) {
        s.arrow(pointB, add(pointB, scale(normal, 7)), { stroke: colors.ink, width: 2 });
        const turns = [a, b]
          .filter((shape) => shape.half[0] > 0)
          .map((shape) => add(shape.center, rotate([shape.half[0] + 6, 0], shape.angle)));
        drawGap(s, result, turns);
      }
    },
  });

  const strips = createStage(demo.querySelector('[data-strips]'), {
    bounds: [0, 60, 0, 44],
    draw(s) {
      if (!bothBoxes()) {
        s.text([30, 22], 'Choose two boxes to see their shadows', { color: colors.soft });
        return;
      }
      const { axes, best } = shapeDistance(a, b);
      const middle = scale(add(a.center, b.center), 0.5);
      axes.forEach(({ axis, separation: gap }, i) => {
        const y = 44 - i * 11;
        const color = gap > 0 ? colors.good : colors.bad;
        const x = (along) => clamp(30 + (along - dot(middle, axis)) * 0.68, 0.5, 59.5);
        if (i === best) {
          s.polygon(
            [
              [0, y],
              [60, y],
              [60, y - 11],
              [0, y - 11],
            ],
            { fill: '#f1f2f5' },
          );
        }
        s.text([1, y - 2.4], `${AXIS_NAMES[i]}${i === best ? ' (best)' : ''}`, {
          align: 'left',
          size: 13,
          weight: i === best ? 600 : 400,
        });
        s.text([59, y - 2.4], `${gap > 0 ? 'gap' : 'overlap'} ${cm(Math.abs(gap))}`, {
          align: 'right',
          size: 13,
          weight: 600,
          color,
        });
        const [shadowA, shadowB] = [shadow(a, axis), shadow(b, axis)];
        const bar = (ends, height, style) =>
          s.line(
            ends.map((end) => [x(end), y - height]),
            { width: 6, ...style },
          );
        bar(shadowA, 5.6, { stroke: COLOR_A });
        bar(shadowB, 8.8, { stroke: COLOR_B });
        const inner = [Math.max(shadowA[0], shadowB[0]), Math.min(shadowA[1], shadowB[1])];
        bar(inner, 7.2, { stroke: color, width: 3 });
      });
    },
  });

  pushButton.addEventListener('click', () => {
    push = { from: a.center, depth: -shapeDistance(a, b).value, reached: false };
    update();
  });

  function report(value) {
    if (!bothBoxes()) return [false, 'choose Box for both shapes.'];
    if (!push) {
      return value > -MIN_DEPTH
        ? [false, `overlap the boxes by at least ${MIN_DEPTH} cm, then press Start the push.`]
        : [false, 'the boxes overlap. Read the shadows, then press Start the push.'];
    }
    const moved = distance(push.from, a.center);
    const verdict = judgePush({ depth: push.depth, moved, value });
    if (verdict.reached && !push.reached) Object.assign(push, { reached: true, moved });
    if (push.reached) {
      return [
        true,
        `the boxes came apart after ${cm(push.moved)}. The shortest possible push was ${cm(push.depth)}.`,
      ];
    }
    return verdict.separated
      ? [
          false,
          `apart, but ${cm(moved)} is further than needed. Bring A back towards its dashed outline and try another way.`,
        ]
      : [false, `drag A until the boxes come apart. Pushed ${cm(moved)} so far.`];
  }

  function update() {
    const { shapeA, shapeB, angleA, angleB } = controls.values;
    Object.assign(a, { angle: radians(angleA), half: HALVES[shapeA], radius: RADII[shapeA] });
    Object.assign(b, { angle: radians(angleB), half: HALVES[shapeB], radius: RADII[shapeB] });
    const { value, normal } = shapeDistance(a, b);
    pushButton.disabled = !bothBoxes() || value > -MIN_DEPTH;
    setGoal(goal, ...report(value));
    const hidden = push && value < 0;
    cell(demo, 'value').textContent = hidden ? 'Hidden during a push' : cm(value);
    cell(demo, 'normal').textContent = hidden
      ? 'Hidden during a push'
      : `${Math.round(degrees(Math.atan2(normal[1], normal[0])))}°`;
    stage.redraw();
    strips.redraw();
  }
  update();
}
