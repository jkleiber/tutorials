import './site.js';
import 'katex/dist/katex.min.css';
import { colors } from './lib/colors.js';
import { bindControls, setGoal } from './lib/controls.js';
import { createLoop } from './lib/loop.js';
import { createPlot } from './lib/plot.js';
import { createStage } from './lib/stage.js';
import { add, clamp, scale } from './lib/vec.js';
import {
  battery,
  batteryVoltage,
  elevator,
  launch,
  lift,
  motorPoint,
  motors,
  settle,
  statorAtSupply,
  torqueAt,
} from './dc-motors-math.js';
import { createPlayer } from './play-time.js';

const [blue, orange, , amber] = colors.series;
const toRpm = (speed) => (speed * 60) / (2 * Math.PI);
const fromRpm = (rpm) => (rpm * 2 * Math.PI) / 60;
const span = (from, to, count, f) =>
  Array.from({ length: count + 1 }, (_, i) => {
    const x = from + ((to - from) * i) / count;
    return [x, f(x)];
  });
const LIMITS = elevator.limits;
const QUANTITIES = [
  ['voltage', 'Voltage', 'V'],
  ['stator', 'Stator current', 'A'],
  ['supply', 'Supply current', 'A'],
];

// Where the voltage goes.
{
  const section = document.querySelector('#volts-demo');
  const motor = motors.kraken;
  const readout = section.querySelector('[data-readout]');
  const button = section.querySelector('[data-play]');
  let angle = 0;
  let state;
  const stage = createStage(section.querySelector('canvas'), {
    bounds: [0, 12, -1.6, 6],
    draw(stage) {
      const { voltage } = controls.values;
      const center = [6, 3.9];
      stage.disc(center, 1.8, { fill: colors.grid });
      stage.disc(center, 1.35, { fill: colors.surface, stroke: colors.obstacle });
      for (let i = 0; i < 6; i++) {
        const a = angle + (i * Math.PI) / 3;
        const tip = add(center, scale([Math.cos(a), Math.sin(a)], 1.2));
        stage.line([center, tip], { stroke: i ? colors.obstacle : colors.accent, width: 5 });
      }
      stage.circle(center, 7, { fill: colors.ink });
      // One bar for the voltage: part drives current, the rest matches the back-EMF.
      const drop = state.stator * motor.resistance;
      const bar = (from, to, fill) =>
        stage.polygon(
          [
            [from, 0],
            [to, 0],
            [to, 1],
            [from, 1],
          ],
          { fill },
        );
      bar(0, 12, colors.grid);
      bar(0, drop, orange);
      bar(drop, voltage, blue);
      stage.text([0, 0], `Orange: current, ${drop.toFixed(1)} V`, {
        align: 'left',
        offset: [0, 16],
      });
      stage.text([12, 0], `Blue: speed, ${(voltage - drop).toFixed(1)} V`, {
        align: 'right',
        offset: [0, 16],
      });
    },
  });
  const loop = createLoop(section, (seconds) => {
    angle += state.speed * seconds * 0.02; // slow motion
    stage.redraw();
  });
  const label = () => (button.textContent = loop.playing ? 'Pause' : 'Play');
  button.addEventListener('click', () => {
    if (loop.playing) loop.pause();
    else loop.play();
    label();
  });
  function update({ voltage, load }) {
    state = settle(motor, voltage, load);
    readout.textContent =
      `${state.stalled ? 'Stalled' : `${toRpm(state.speed).toFixed(0)} rpm`}, ` +
      `drawing ${state.stator.toFixed(0)} A.` +
      (state.stalled ? ' The load is too heavy for this voltage.' : '');
    stage.redraw();
  }
  const controls = bindControls(section.querySelector('form'), (values, name) => {
    if (!name) {
      loop.pause();
      label();
      angle = 0;
    }
    update(values);
  });
  update(controls.values);
}

// The torque-speed line.
{
  const section = document.querySelector('#curve-demo');
  const motor = motors.kraken;
  const readout = section.querySelector('[data-readout]');
  const torque = createPlot(section.querySelector('[data-plot="torque"]'), {
    title: 'Torque',
    xLabel: 'Speed (rpm)',
    yLabel: 'N·m',
  });
  const power = createPlot(section.querySelector('[data-plot="power"]'), {
    title: 'Power',
    xLabel: 'Speed (rpm)',
    yLabel: 'W',
  });
  function update({ voltage, speed }) {
    const top = motor.kv * voltage;
    const line = (volts) =>
      span(0, toRpm(motor.kv * volts), 60, (rpm) => torqueAt(motor, volts, fromRpm(rpm)));
    const output = (w) => torqueAt(motor, voltage, w) * w;
    const heat = (w) => (torqueAt(motor, voltage, w) / motor.kt) ** 2 * motor.resistance;
    const at = Math.min(speed, toRpm(top));
    torque.render({
      series: [
        { name: `At ${voltage.toFixed(1)} V`, points: line(voltage) },
        { name: 'At 12 V', points: line(12), color: colors.obstacle, dash: [6, 4] },
      ],
      x: [0, 6200],
      y: [0, 7.5],
      cursor: at,
    });
    power.render({
      series: [
        {
          name: 'Turning the shaft',
          points: span(0, toRpm(top), 60, (rpm) => output(fromRpm(rpm))),
        },
        {
          name: 'Heat',
          points: span(0, toRpm(top), 60, (rpm) => heat(fromRpm(rpm))),
          dash: [6, 4],
        },
      ],
      x: [0, 6200],
      y: [0, 4600],
      cursor: at,
    });
    const w = fromRpm(at);
    readout.textContent =
      `At ${at.toFixed(0)} rpm the motor can give ${torqueAt(motor, voltage, w).toFixed(2)} N·m: ` +
      `${output(w).toFixed(0)} W to the shaft and ${heat(w).toFixed(0)} W of heat.`;
  }
  const controls = bindControls(section.querySelector('form'), update);
  update(controls.values);
}

// Gearing and rotor inertia.
{
  const section = document.querySelector('#gear-demo');
  const CURRENT = 60; // A
  const motor = motors.kraken;
  const readout = section.querySelector('[data-readout]');
  const names = [
    ['force', 'Pull on the cart', 'Cart speed (m/s)', 'N'],
    ['mass', 'Mass the motor feels', 'Gear ratio', 'kg'],
    ['acceleration', 'Acceleration from rest', 'Gear ratio', 'm/s²'],
  ];
  const plots = Object.fromEntries(
    names.map(([key, title, xLabel, yLabel]) => [
      key,
      createPlot(section.querySelector(`[data-plot="${key}"]`), { title, xLabel, yLabel }),
    ]),
  );
  function update({ ratio, load }) {
    const pull = (r) => {
      const gearing = r / elevator.drum;
      const top = (motor.kv * 12) / gearing;
      return span(0, top, 80, (v) => {
        const limit = motor.kt * CURRENT;
        return Math.min(torqueAt(motor, 12, v * gearing), limit) * gearing;
      });
    };
    const at = (r) => launch({ motor, ratio: r, load, current: CURRENT });
    plots.force.render({
      series: [
        { name: `Ratio ${ratio}`, points: pull(ratio) },
        { name: 'Ratio 5', points: pull(5), color: colors.obstacle, dash: [6, 4] },
      ],
      x: [0, 6],
      y: [0, 1600],
    });
    plots.mass.render({
      series: [
        { name: 'Load', points: span(1, 25, 1, () => load) },
        { name: 'Spinning rotor', points: span(1, 25, 60, (r) => at(r).rotor), dash: [6, 4] },
      ],
      x: [1, 25],
      y: [0, 80],
      cursor: ratio,
    });
    plots.acceleration.render({
      series: [{ name: 'Acceleration', points: span(1, 25, 96, (r) => at(r).acceleration) }],
      x: [1, 25],
      cursor: ratio,
    });
    const now = at(ratio);
    const equal = 'as much as the load';
    const share = now.rotor / load;
    readout.textContent =
      `The rotor feels like ${now.rotor.toFixed(1)} kg on the cart, ` +
      `${Math.abs(share - 1) < 0.06 ? equal : `${share.toFixed(1)} times the load`}. ` +
      `The cart speeds up at ${now.acceleration.toFixed(0)} m/s².`;
  }
  const controls = bindControls(section.querySelector('form'), update);
  update(controls.values);
}

// Stator and supply current.
{
  const section = document.querySelector('#currents-demo');
  const motor = motors.kraken;
  const readout = section.querySelector('[data-readout]');
  const plot = createPlot(section.querySelector('[data-plot="currents"]'), {
    title: 'Current',
    xLabel: 'Speed (rpm)',
    yLabel: 'A',
  });
  function update({ stator, speed }) {
    // Past this speed, 12 V can't drive the full current any more.
    const full = motor.kv * (12 - stator * motor.resistance);
    const top = motor.kv * 12;
    const statorAt = (w) => Math.min(stator, (12 - w / motor.kv) / motor.resistance);
    const point = (w) => motorPoint(motor, statorAt(w) * motor.kt, w);
    const curve = (key) => span(0, toRpm(top), 120, (rpm) => point(fromRpm(rpm))[key]);
    plot.render({
      series: [
        { name: 'Stator', points: curve('stator') },
        { name: 'Supply', points: curve('supply'), dash: [7, 4] },
      ],
      x: [0, 6200],
      y: [0, 130],
      cursor: speed,
    });
    const now = point(Math.min(fromRpm(speed), top));
    readout.textContent =
      `At ${speed.toFixed(0)} rpm the controller applies ${now.voltage.toFixed(1)} V. ` +
      `${now.stator.toFixed(0)} A goes round in the motor, and ${now.supply.toFixed(0)} A comes ` +
      `out of the battery.${fromRpm(speed) > full ? ' All 12 V are in use, so the current drops.' : ''}`;
  }
  const controls = bindControls(section.querySelector('form'), update);
  update(controls.values);
}

// Battery sag.
{
  const section = document.querySelector('#battery-demo');
  const CUTOFF = 7; // V, an example
  const readout = section.querySelector('[data-readout]');
  const plot = createPlot(section.querySelector('[data-plot="battery"]'), {
    title: 'Battery voltage',
    xLabel: 'Total supply current (A)',
    yLabel: 'V',
  });
  function update({ motorCount, each }) {
    const total = motorCount * each;
    const voltage = batteryVoltage(total);
    plot.render({
      series: [{ name: 'Voltage', points: span(0, 480, 1, batteryVoltage) }],
      limits: [{ value: CUTOFF, label: 'Controller cuts power' }],
      x: [0, 480],
      y: [0, 14],
      cursor: total,
    });
    readout.textContent =
      `${total} A in total. The battery drops from ${battery.open} V to ${voltage.toFixed(1)} V` +
      `${voltage < CUTOFF ? ', and the robot browns out.' : '.'}`;
  }
  const controls = bindControls(section.querySelector('form'), update);
  update(controls.values);
}

/** Round steps for an axis that ends at `max`. */
function axisTicks(max) {
  const power = 10 ** Math.floor(Math.log10(max / 4));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= max / 4.5);
  return Array.from({ length: Math.floor(max / step + 1e-9) }, (_, i) =>
    Number(((i + 1) * step).toPrecision(6)),
  );
}

const CHART = { bounds: [-0.22, 1.72, -0.27, 1.14], width: 1.65 };

/**
 * A torque-speed chart with the region inside all three limits shaded. `to` turns a
 * [speed, torque] of the motor's shaft into a point of the stage, `from` turns it back.
 */
function motorChart(motor, { speed: peakSpeed = 0, stator: peakStator = 0 } = {}) {
  const speedMax = Math.max(motor.freeSpeed * 1.1, peakSpeed * 1.05);
  const torqueMax = motor.kt * Math.max(115, peakStator * 1.08);
  const to = ([speed, torque]) => [(speed / speedMax) * CHART.width, torque / torqueMax];
  const from = ([x, y]) => [(x / CHART.width) * speedMax, y * torqueMax];
  const speeds = span(0, speedMax, 120, (speed) => speed).map(([speed]) => speed);
  const lines = {
    voltage: speeds.map((speed) => [speed, torqueAt(motor, LIMITS.voltage, speed)]),
    stator: speeds.map((speed) => [speed, motor.kt * LIMITS.stator]),
    supply: speeds.map((speed) => [speed, motor.kt * statorAtSupply(motor, LIMITS.supply, speed)]),
  };

  function draw(stage) {
    const { ctx } = stage;
    const inside = speeds.map((speed, i) => [
      speed,
      Math.max(0, Math.min(...Object.values(lines).map((line) => line[i][1]))),
    ]);
    stage.polygon([[0, 0], ...inside.map(to)], { fill: '#e7f5ea' });
    for (const tick of axisTicks(toRpm(speedMax))) {
      const [x] = to([fromRpm(tick), 0]);
      stage.line(
        [
          [x, 0],
          [x, 1.05],
        ],
        { stroke: colors.grid, width: 1 },
      );
      stage.text([x, 0], String(tick), { size: 12, color: colors.soft, offset: [0, 12] });
    }
    for (const tick of axisTicks(torqueMax)) {
      const [, y] = to([0, tick]);
      stage.line(
        [
          [0, y],
          [CHART.width, y],
        ],
        { stroke: colors.grid, width: 1 },
      );
      stage.text([0, y], String(tick), {
        size: 12,
        color: colors.soft,
        align: 'right',
        offset: [-6, 0],
      });
    }
    ctx.save();
    ctx.beginPath();
    const [left, top] = stage.px([0, 1.05]);
    const [right, bottom] = stage.px([CHART.width, 0]);
    ctx.rect(left, top, right - left, bottom - top);
    ctx.clip();
    stage.line(lines.voltage.map(to), { stroke: blue, width: 2.5 });
    stage.line(lines.stator.map(to), { stroke: amber, width: 2.5, dash: [9, 5] });
    stage.line(lines.supply.map(to), { stroke: colors.accent, width: 2.5, dash: [3, 5] });
    ctx.restore();
    stage.line(
      [
        [0, 1.05],
        [0, 0],
        [CHART.width, 0],
      ],
      { stroke: colors.obstacle, width: 1.5 },
    );
    stage.text([0, 1.05], 'Torque (N·m)', { size: 12, align: 'left', offset: [6, -4] });
    stage.text([CHART.width, 0], 'Speed (rpm)', { size: 12, align: 'right', offset: [0, 28] });
  }
  return { to, from, draw };
}

/** Fills a table row per quantity: value, limit and whether it fits. */
function fillTable(table, point) {
  QUANTITIES.forEach(([key, , unit], i) => {
    const [value, , state] = table.tBodies[0].rows[i].querySelectorAll('td');
    const over = Math.abs(point[key]) > LIMITS[key];
    value.textContent = `${point[key].toFixed(1)} ${unit}`;
    state.textContent = over ? 'Over' : 'OK';
    state.style.color = over ? colors.bad : colors.good;
  });
}

// A free operating point.
{
  const section = document.querySelector('#point-demo');
  const START = [0.5, 0.5]; // as fractions of the chart
  const readout = section.querySelector('[data-readout]');
  const table = section.querySelector('table');
  let spot = [...START];
  let chart;
  const stage = createStage(section.querySelector('canvas'), {
    bounds: CHART.bounds,
    handles: [
      {
        position: () => spot,
        move([x, y]) {
          spot = [clamp(x, 0, CHART.width), clamp(y, 0, 1.05)];
          update();
        },
      },
    ],
    draw: (stage) => chart.draw(stage),
  });
  function update() {
    const { motor: name, ratio, count } = controls.values;
    const motor = motors[name];
    chart = motorChart(motor);
    const [speed, torque] = chart.from(spot);
    fillTable(table, motorPoint(motor, torque, speed));
    readout.textContent =
      `Each motor gives ${torque.toFixed(2)} N·m at ${toRpm(speed).toFixed(0)} rpm. After the ` +
      `gearbox: ${(torque * ratio * count).toFixed(1)} N·m at ${(toRpm(speed) / ratio).toFixed(0)} rpm.`;
    stage.redraw();
  }
  const controls = bindControls(section.querySelector('form'), (_, name) => {
    if (!name) spot = [...START];
    update();
  });
  update();
}

// The main demo.
{
  const TARGET = 1; // s
  const LOAD = 14; // kg
  const section = document.querySelector('#elevator-demo');
  const goal = section.querySelector('.goal');
  const readout = section.querySelector('[data-readout]');
  const table = section.querySelector('table');
  const plots = QUANTITIES.map(([key, title, yLabel]) =>
    createPlot(section.querySelector(`[data-plot="${key}"]`), {
      title,
      xLabel: 'Time (s)',
      yLabel,
      height: 190,
    }),
  );
  let run;
  let chart;
  const sampleAt = (time) =>
    run.samples[Math.round((time / controls.values.duration) * (run.samples.length - 1))];

  const picture = createStage(section.querySelector('[data-elevator]'), {
    bounds: [-0.75, 0.75, -0.12, 1.42],
    draw(stage) {
      const { height } = sampleAt(player.time);
      const { load } = controls.values;
      for (const x of [-0.3, 0.3]) {
        stage.line(
          [
            [x, 0],
            [x, 1.35],
          ],
          { stroke: colors.obstacle, width: 6 },
        );
      }
      stage.line(
        [
          [-0.5, -0.02],
          [0.5, -0.02],
        ],
        { stroke: colors.ink, width: 5 },
      );
      stage.line(
        [
          [0.3, 1],
          [0.42, 1],
        ],
        { stroke: colors.accent, width: 3 },
      );
      stage.text([0.42, 1], 'Goal', {
        align: 'left',
        offset: [5, 0],
        color: colors.accent,
        weight: 600,
      });
      stage.line(
        [
          [0, 1.35],
          [0, height + 0.05],
        ],
        { stroke: colors.soft, width: 2 },
      );
      stage.line(
        [
          [-0.3, 1.35],
          [0.3, 1.35],
        ],
        { stroke: colors.obstacle, width: 6 },
      );
      stage.circle([0, 1.35], 9, { fill: colors.surface, stroke: colors.ink });
      stage.polygon(
        [
          [-0.28, height],
          [0.28, height],
          [0.28, height + 0.05],
          [-0.28, height + 0.05],
        ],
        { fill: blue },
      );
      const size = 0.05 + load * 0.004;
      stage.polygon(
        [
          [-size, height + 0.05],
          [size, height + 0.05],
          [size, height + 0.05 + size * 1.6],
          [-size, height + 0.05 + size * 1.6],
        ],
        { fill: orange },
      );
    },
  });

  const graph = createStage(section.querySelector('[data-chart]'), {
    bounds: CHART.bounds,
    handles: [
      {
        position() {
          const { speed, torque } = sampleAt(player.time);
          return chart.to([speed, torque]);
        },
        move([x, y]) {
          let best = Infinity;
          let time = 0;
          for (const sample of run.samples) {
            const [sx, sy] = chart.to([sample.speed, sample.torque]);
            const distance = Math.hypot(sx - x, sy - y);
            if (distance < best) [best, time] = [distance, sample.time];
          }
          player.seek(time);
        },
      },
    ],
    draw(stage) {
      chart.draw(stage);
      stage.line(
        run.samples.map(({ speed, torque }) => chart.to([speed, torque])),
        { stroke: colors.ink, width: 2 },
      );
    },
  });

  function show(time) {
    plots.forEach((plot, i) => {
      const [key, name] = QUANTITIES[i];
      plot.render({
        series: [{ name, points: run.samples.map((sample) => [sample.time, sample[key]]) }],
        limits: [{ value: LIMITS[key], label: 'Limit' }],
        x: [0, controls.values.duration],
        y: [
          Math.min(0, ...run.samples.map((sample) => sample[key])) * 1.1,
          Math.max(LIMITS[key], run.peaks[key]) * 1.15,
        ],
        cursor: time,
      });
    });
    fillTable(table, sampleAt(time));
    picture.redraw();
    graph.redraw();
  }

  function report() {
    const { duration, load, count } = controls.values;
    const over = QUANTITIES.filter(([key]) => run.peaks[key] > LIMITS[key]).map(
      ([key, name, unit]) =>
        `${name.toLowerCase()} reaches ${run.peaks[key].toFixed(1)} of ${LIMITS[key]} ${unit}`,
    );
    let message;
    if (over.length) {
      message = `over the limit: ${over.join(', ')}.`;
    } else if (duration >= TARGET) {
      message = `within every limit, but lift it in under ${TARGET} s.`;
    } else if (load < LOAD) message = `within every limit, but lift at least ${LOAD} kg.`;
    else if (count > 1) message = 'within every limit, but use only one motor.';
    else message = `up in ${duration.toFixed(2)} s, within every limit.`;
    setGoal(goal, !over.length && duration < TARGET && load >= LOAD && count === 1, message);
  }

  function update({ motor: name, ratio, count, load, duration }) {
    const motor = motors[name];
    run = lift({ motor, ratio, count, load }, duration);
    chart = motorChart(motor, {
      speed: Math.max(...run.samples.map(({ speed }) => speed)),
      stator: run.peaks.stator,
    });
    readout.textContent =
      `Peaks per motor: ${run.peaks.voltage.toFixed(1)} V, ${run.peaks.stator.toFixed(0)} A ` +
      `stator, ${run.peaks.supply.toFixed(1)} A supply.`;
    report();
  }
  const controls = bindControls(section.querySelector('form'), (values) => {
    update(values);
    player.seek();
  });
  update(controls.values);
  const player = createPlayer(section, { duration: () => controls.values.duration, show });
  show(0);
}
