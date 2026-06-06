// ───────────────────────────────────────────────────────────────────────────
// Rendering: the drill-down modal chart (Chart.js) and the inline-SVG card
// sparklines. `Chart` is the global from the CDN.
// ───────────────────────────────────────────────────────────────────────────
import { LINE_KEYS, scaled } from "./metrics.js";

let modalChart = null;

// Axis styling that follows the current light/dark theme.
function axis() {
  const dark = document.documentElement.dataset.theme === "dark";
  return {
    tick: { color: dark ? "#9aa0a6" : "#5f6368", font: { family: "Roboto" } },
    grid: dark ? "#2a2f3a" : "#e8eaed",
  };
}

// ─── Drill-down modal chart ────────────────────────────────────────────────
export function drawModalChart(canvas, metric, series, values) {
  const isLine = LINE_KEYS.has(metric.key);
  const labels = series.map((d) => d.day.slice(5));
  if (modalChart) modalChart.destroy();
  modalChart = new Chart(canvas, {
    type: isLine ? "line" : "bar",
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: isLine ? metric.tint : metric.accent,
        borderColor: metric.accent,
        hoverBackgroundColor: metric.accent,
        borderRadius: 6,
        maxBarThickness: 40,
        borderWidth: isLine ? 2 : 0,
        fill: isLine,
        tension: 0.35,
        pointRadius: isLine ? 2 : 0,
        pointBackgroundColor: metric.accent,
      }],
    },
    options: {
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (ctx) => ` ${ctx.formattedValue} ${metric.unit}`.trimEnd() } },
      },
      scales: {
        x: { grid: { display: false }, ticks: { ...axis().tick, maxRotation: 0, autoSkipPadding: 12 } },
        y: { grid: { color: axis().grid }, border: { display: false }, ticks: axis().tick, beginAtZero: !isLine },
      },
    },
  });
}

export function destroyModalChart() {
  if (modalChart) { modalChart.destroy(); modalChart = null; }
}

// Shared weekday-label helper for the sleep charts.
function weekLabels(series) {
  return series.map((d) => {
    const date = new Date(d.day + "T00:00:00");
    return date.toLocaleDateString("en-US", { weekday: "narrow" });
  });
}

// ─── Sleep Score chart ─────────────────────────────────────────────────────
// Clean line chart plotting 0–100 sleep scores — no bands.
let sleepScoreChart = null;
export function drawSleepScoreChart(canvas, series) {
  const scores = series.map((d) => d.value);
  const labels = weekLabels(series);
  const N = scores.length - 1;

  if (sleepScoreChart) sleepScoreChart.destroy();

  sleepScoreChart = new Chart(canvas, {
    type: "line",
    data: {
      labels,
      datasets: [{
        data: scores,
        borderColor: "#4fc3f7",
        backgroundColor: "rgba(79,195,247,0.08)",
        borderWidth: 2,
        fill: true,
        tension: 0.35,
        pointRadius: (ctx) => ctx.dataIndex === N ? 5 : 2.5,
        pointBackgroundColor: (ctx) => ctx.dataIndex === N ? "#fff" : "#4fc3f7",
        pointBorderColor: (ctx) => ctx.dataIndex === N ? "#4fc3f7" : "transparent",
        pointBorderWidth: (ctx) => ctx.dataIndex === N ? 2.5 : 0,
        pointHoverRadius: 6,
      }],
    },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { display: false },
        tooltip: { callbacks: { label: (ctx) => ` ${ctx.formattedValue}` } } },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { ...axis().tick, font: { ...axis().tick.font, size: 10 } },
        },
        y: {
          grid: { display: false },
          border: { display: false },
          ticks: { ...axis().tick, font: { ...axis().tick.font, size: 10 }, stepSize: 20 },
          min: 0,
          max: 100,
        },
      },
      layout: { padding: { top: 6, bottom: 4 } },
    },
  });
}

// ─── Sleep Duration chart ──────────────────────────────────────────────────
// Clean orange line chart, no bands — just the trend with the last point highlighted.
let sleepDurChart = null;
export function drawSleepDurationChart(canvas, series) {
  const hours = series.map((d) => +(d.value / 60).toFixed(2));
  const labels = weekLabels(series);
  const N = hours.length - 1;
  const dataMax = Math.max(...hours, 1);
  const yMax = Math.max(6, Math.ceil(dataMax * 1.2));

  if (sleepDurChart) sleepDurChart.destroy();

  sleepDurChart = new Chart(canvas, {
    type: "line",
    data: {
      labels,
      datasets: [{
        data: hours,
        borderColor: "#d69e2e",
        backgroundColor: "rgba(214,158,46,0.07)",
        borderWidth: 2,
        fill: true,
        tension: 0.35,
        pointRadius: (ctx) => ctx.dataIndex === N ? 5 : 2.5,
        pointBackgroundColor: (ctx) => ctx.dataIndex === N ? "#fff" : "#d69e2e",
        pointBorderColor: (ctx) => ctx.dataIndex === N ? "#d69e2e" : "transparent",
        pointBorderWidth: (ctx) => ctx.dataIndex === N ? 2.5 : 0,
        pointHoverRadius: 6,
      }],
    },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { display: false },
        tooltip: { callbacks: { label: (ctx) => { const h = Math.floor(ctx.parsed.y), m = Math.round((ctx.parsed.y - h) * 60); return ` ${h}h ${m}m`; } } } },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { ...axis().tick, font: { ...axis().tick.font, size: 10 } },
        },
        y: {
          grid: { display: false },
          border: { display: false },
          ticks: { ...axis().tick, font: { ...axis().tick.font, size: 10 }, callback: (v) => `${v}h`, stepSize: 2 },
          min: 0,
          max: yMax,
        },
      },
      layout: { padding: { top: 6, bottom: 4 } },
    },
    plugins: [{
      id: "durBands",
      beforeDraw(chart) {
        const { ctx, chartArea: { left, right, top, bottom } } = chart;
        const y = chart.scales.y;
        const greenTop = y.getPixelForValue(y.max), greenBot = y.getPixelForValue(8);
        const amberBot = y.getPixelForValue(6);
        // Green band (8 h+): goal hit
        ctx.fillStyle = (document.documentElement.dataset.theme === "dark")
          ? "rgba(52,168,83,0.12)" : "rgba(52,168,83,0.10)";
        ctx.fillRect(left, greenTop, right - left, Math.max(0, greenBot - greenTop));
        // Amber band (6–8 h): close
        ctx.fillStyle = (document.documentElement.dataset.theme === "dark")
          ? "rgba(251,188,4,0.10)" : "rgba(251,188,4,0.08)";
        ctx.fillRect(left, greenBot, right - left, Math.max(0, amberBot - greenBot));
        // Red zone (0–6 h): low
        ctx.fillStyle = (document.documentElement.dataset.theme === "dark")
          ? "rgba(234,67,53,0.08)" : "rgba(234,67,53,0.06)";
        ctx.fillRect(left, amberBot, right - left, Math.max(0, bottom - amberBot));
        // Baseline at 8 h
        ctx.strokeStyle = chart.scales.x.options.grid?.color || "rgba(128,128,128,0.15)";
        ctx.lineWidth = 0.5;
        ctx.beginPath(); ctx.moveTo(left, greenBot); ctx.lineTo(right, greenBot); ctx.stroke();
      },
    }],
  });
}

// ─── Card sparkline (inline SVG) ───────────────────────────────────────────
// Vector sparkline: renders crisply even when its card is hidden on another tab
// (no canvas-sizing pitfalls). Line for vitals, bars for cumulative metrics.
export function sparkline(metric, series) {
  const vals = series.map((d) => scaled(metric, d.value));
  // Uniform-scaling viewBox (~4:1) so dots stay round and bars undistorted.
  const W = 180, H = 44, P = 5;
  const svg = (inner) => `<svg class="spark-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${inner}</svg>`;

  if (LINE_KEYS.has(metric.key)) {
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
    const xy = vals.map((v, i) => [
      P + (i / (vals.length - 1 || 1)) * (W - 2 * P),
      H - P - ((v - lo) / span) * (H - 2 * P),
    ]);
    const pts = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    const area = `${P},${H - P} ${pts} ${W - P},${H - P}`;
    // Dots at each point (like the Google Health trend cards), unless too dense.
    const dots = vals.length <= 16
      ? xy.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="${metric.accent}"/>`).join("")
      : "";
    return svg(`<polyline points="${area}" fill="${metric.tint}" stroke="none"/>
      <polyline points="${pts}" fill="none" stroke="${metric.accent}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}`);
  }

  const hi = Math.max(...vals, 1);
  const step = (W - 2 * P) / vals.length;
  const bw = step * 0.62;
  const bars = vals.map((v, i) => {
    const bh = Math.max((v / hi) * (H - 2 * P), v > 0 ? 1.5 : 0);
    const x = P + i * step + (step - bw) / 2;
    return `<rect x="${x.toFixed(1)}" y="${(H - P - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="${metric.accent}"/>`;
  }).join("");
  return svg(bars);
}
