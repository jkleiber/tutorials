// The arm of the optimization tutorials, drawn beside its contour map.
import { armPoints } from './lib/arm.js';
import { colors } from './lib/colors.js';
import { ARM } from './gauss-newton-math.js';

export const VIEW_BOUNDS = [-1.9, 1.9, -0.45, 1.95];

export const poseOf = ([elbow, shoulder]) => [shoulder, elbow]; // map point to joint angles
export const mapPoint = ([shoulder, elbow]) => [elbow, shoulder];

/** The bench, the target, the elbow's clearance line and, if given, a wall at x = `wall`. */
export function drawScene(stage, { wall, clearanceLabel = true } = {}) {
  const [xMin, xMax, yMin, yMax] = stage.bounds;
  if (wall !== undefined) {
    stage.polygon(
      [
        [wall, 0],
        [xMax, 0],
        [xMax, yMax],
        [wall, yMax],
      ],
      { fill: '#f7dede' },
    );
    stage.line(
      [
        [wall, 0],
        [wall, yMax],
      ],
      { stroke: colors.bad, width: 3 },
    );
    stage.text([wall, yMax], 'keep out', {
      size: 13,
      align: 'left',
      color: colors.bad,
      offset: [8, 14],
    });
  }
  stage.polygon(
    [
      [xMin, 0],
      [xMax, 0],
      [xMax, yMin],
      [xMin, yMin],
    ],
    { fill: '#d5d9df' },
  );
  stage.text([xMin, yMin / 2], 'bench', { size: 13, align: 'left', offset: [10, 0] });
  stage.line(
    [
      [xMin, ARM.clearance],
      [wall ?? xMax, ARM.clearance],
    ],
    { stroke: colors.soft, width: 1.5, dash: [6, 5] },
  );
  if (clearanceLabel) {
    stage.text([xMin, ARM.clearance], 'elbow stays above', {
      size: 12,
      align: 'left',
      color: colors.soft,
      offset: [8, -11],
    });
  }
  const [x, y] = ARM.target;
  const d = 7 / stage.scale;
  for (const s of [1, -1]) {
    stage.line(
      [
        [x - d, y - s * d],
        [x + d, y + s * d],
      ],
      { stroke: colors.accent, width: 3 },
    );
  }
  stage.text(ARM.target, 'target', {
    size: 13,
    color: colors.accent,
    align: 'left',
    offset: [11, 0],
  });
}

export function drawArm(stage, q, style) {
  stage.arm(armPoints(q, ARM.lengths), style);
}
