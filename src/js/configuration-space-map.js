// Draws the map of a two-joint arm: one axis per joint, in degrees, with the poses
// that hit an obstacle filled in. Shared by the tutorials about planning.
import { ARM, LIMITS, blockedCells, clampPose } from './configuration-space-math.js';
import { armPoints } from './lib/arm.js';
import { colors } from './lib/colors.js';
import { createStage } from './lib/stage.js';
import { degrees, radians } from './lib/vec.js';

/** Cells of the blocked map: 2 degrees each. */
export const MAP_GRID = { columns: 170, rows: 150 };

// Free, first link hits, second link hits.
const SHADES = [null, [124, 131, 143], [196, 201, 209]];

export const toMap = (pose) => pose.map(degrees);
export const fromMap = (point) => clampPose(point.map(radians));

/**
 * A stage whose handles, pointer and drawing all use poses in radians.
 * `draw(map)` draws on top of the blocked regions, axes and joint limits.
 * `map.line` and `map.marker` take poses; `map.stage` takes degrees.
 */
export function createPoseMap(canvas, { draw, handles = [], pointer }) {
  const image = document.createElement('canvas');
  image.width = MAP_GRID.columns;
  image.height = MAP_GRID.rows;
  const imageContext = image.getContext('2d');
  const [[left, right], [bottom, top]] = LIMITS.map((range) => range.map(degrees));

  const stage = createStage(canvas, {
    bounds: [left - 55, right + 10, bottom - 48, top + 32],
    handles: handles.map((handle) => ({
      ...handle,
      position: () => toMap(handle.position()),
      move: (point) => handle.move(fromMap(point)),
    })),
    pointer: pointer && {
      start: (point) => pointer.start?.(fromMap(point)),
      move: (point) => pointer.move?.(fromMap(point)),
      end: () => pointer.end?.(),
    },
    draw() {
      const { ctx } = stage;
      const [x0, y0] = stage.px([left, top]);
      const [x1, y1] = stage.px([right, bottom]);
      ctx.drawImage(image, x0, y0, x1 - x0, y1 - y0);
      const label = { color: colors.soft, size: 12 };
      const axis = { stroke: '#d3d7dd', width: 1 };
      for (const angle of [-100, 0, 100]) {
        stage.line([[angle, bottom], [angle, top]], axis); // prettier-ignore
        stage.line([[left, angle], [right, angle]], axis); // prettier-ignore
        stage.text([angle, bottom], `${angle}°`, { ...label, offset: [0, 12] });
        stage.text([left, angle], `${angle}°`, { ...label, align: 'right', offset: [-6, 0] });
      }
      stage.text([0, bottom], 'Shoulder angle', { ...label, offset: [0, 28] });
      stage.text([left, top], 'Elbow angle', { ...label, align: 'left', offset: [0, -13] });
      draw(map);
      // Joint limits: a wall on every side.
      const corners = [[left, bottom], [right, bottom], [right, top], [left, top]]; // prettier-ignore
      stage.polygon(corners, { fill: undefined, stroke: colors.ink, width: 3 });
    },
  });

  const map = {
    stage,
    redraw: stage.redraw,
    /** The blocked cells last shown, as `blockedCells` returns them. */
    cells: blockedCells([], MAP_GRID),
    /** Works out the blocked poses again. `added` only adds obstacles, which is quicker. */
    update(obstacles, { added = false } = {}) {
      map.cells = blockedCells(obstacles, { ...MAP_GRID, cells: added ? map.cells : undefined });
      const pixels = imageContext.createImageData(MAP_GRID.columns, MAP_GRID.rows);
      map.cells.forEach((cell, i) => {
        if (cell) pixels.data.set([...SHADES[cell], 255], i * 4);
      });
      imageContext.putImageData(pixels, 0, 0);
      stage.redraw();
    },
    line: (poses, style) => stage.line(poses.map(toMap), style),
    /** A labelled dot, for the start and the goal. */
    marker(pose, label, color) {
      stage.circle(toMap(pose), 12, { fill: color, stroke: colors.surface, width: 2 });
      stage.text(toMap(pose), label, {
        color: colors.ink,
        size: 14,
        weight: 600,
        offset: [0, -22],
      });
    },
    cross(pose) {
      drawCross(stage, toMap(pose));
    },
  };
  return map;
}

/** A red cross where something was hit. */
export function drawCross(stage, point) {
  const { ctx } = stage;
  const [x, y] = stage.px(point);
  for (const [stroke, width] of [
    [colors.surface, 7],
    [colors.bad, 3.5],
  ]) {
    // prettier-ignore
    ctx.beginPath();
    ctx.moveTo(x - 8, y - 8);
    ctx.lineTo(x + 8, y + 8);
    ctx.moveTo(x + 8, y - 8);
    ctx.lineTo(x - 8, y + 8);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

/** Draws the arm in a room, with links as thick as the collision checks assume. */
export function drawArm(stage, pose, { color = colors.series[0], alpha = 1, label } = {}) {
  const points = armPoints(pose, ARM.lengths);
  stage.arm(points, { color, alpha, width: Math.max(4, 2 * ARM.radius * stage.scale) });
  if (label) stage.text(points.at(-1), label, { weight: 600, offset: [0, -18] });
}

export function drawObstacles(stage, obstacles) {
  for (const { center, radius } of obstacles) {
    stage.disc(center, radius, { fill: colors.obstacle, stroke: colors.soft, width: 1 });
  }
}

/** Room that fits every pose of the arm. */
export const ROOM = [-2, 2, -2, 2];
