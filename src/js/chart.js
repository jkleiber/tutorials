import ApexCharts from 'apexcharts/line';
import 'apexcharts/features/legend';

// Colour-blind-safe order; keep the sequence when adding series.
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600'];

/** Live line chart. `push` adds one value per series; `reset` clears them. */
export function createChart(element, { title, names, duration, updateMs }) {
  let series;
  const clear = () => {
    series = names.map((name) => ({ name, data: [] }));
  };
  clear();

  const chart = new ApexCharts(element, {
    series,
    colors: COLORS,
    chart: {
      type: 'line',
      height: 300,
      fontFamily: 'inherit',
      foreColor: '#5c6370',
      animations: {
        enabled: true,
        easing: 'linear',
        dynamicAnimation: { speed: updateMs },
      },
      toolbar: { show: false },
      zoom: { enabled: false },
    },
    title: { text: title, align: 'left', style: { fontWeight: 500, color: '#1d2129' } },
    dataLabels: { enabled: false },
    stroke: { curve: 'smooth', width: 2 },
    markers: { size: 0 },
    grid: { borderColor: '#e6e8ec', padding: { right: 16 } },
    xaxis: {
      type: 'numeric',
      min: 0,
      max: duration,
      tickAmount: 5,
      labels: { formatter: (value) => Number(value).toFixed(0) },
    },
    yaxis: {
      min: -50,
      max: 50,
      tickAmount: 4,
      labels: { formatter: (value) => value.toFixed(0) },
    },
    tooltip: {
      x: { formatter: (value) => `${value.toFixed(1)} s` },
      y: { formatter: (value) => value?.toFixed(2) },
    },
    legend: { show: true, showForSingleSeries: true },
  });
  chart.render();

  return {
    reset: clear,
    push(x, values) {
      values.forEach((y, i) => series[i].data.push({ x, y }));
      chart.updateSeries(series);
    },
  };
}
