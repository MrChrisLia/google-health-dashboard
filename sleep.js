// ───────────────────────────────────────────────────────────────────────────
// "Last night" sleep detail: a per-stage hypnogram, stage breakdown, and sleep
// quality metrics — built from a single sleep data point's stages + summary.
// ───────────────────────────────────────────────────────────────────────────

const STAGES = {
  AWAKE:    { label: "Awake",  color: "#ea4335" },
  REM:      { label: "REM",    color: "#8ab4f8" },
  LIGHT:    { label: "Light",  color: "#4285f4" },
  DEEP:     { label: "Deep",   color: "#a142f4" },
  ASLEEP:   { label: "Asleep", color: "#4285f4" },
  RESTLESS: { label: "Restless", color: "#34a853" },
};
const ORDER = ["AWAKE", "REM", "LIGHT", "DEEP", "ASLEEP", "RESTLESS"];
const n = (x) => { const v = Number(x); return Number.isFinite(v) ? v : 0; };

function hm(min) {
  min = Math.round(min);
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

// Shift a UTC timestamp by the recorded offset and format the sleeper's clock.
export function clock(iso, offsetSec) {
  const t = new Date(iso).getTime() + n(String(offsetSec).replace(/s$/, "")) * 1000;
  const d = new Date(t);
  let h = d.getUTCHours();
  const m = String(d.getUTCMinutes()).padStart(2, "0");
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}

// Reduce a raw sleep data point into the structure the view needs.
function parse(sleep) {
  const stages = (sleep.stages || []).filter((s) => s.startTime && s.endTime);
  if (!stages.length) return null;
  const start = Math.min(...stages.map((s) => new Date(s.startTime).getTime()));
  const end = Math.max(...stages.map((s) => new Date(s.endTime).getTime()));
  const span = end - start || 1;
  const offset = sleep.interval?.startUtcOffset || stages[0]?.startUtcOffset || "0s";

  // Per-stage minutes: prefer the summary, else sum the segments.
  const totals = {};
  for (const ss of sleep.summary?.stagesSummary || []) totals[ss.type] = n(ss.minutes);
  if (!Object.keys(totals).length) {
    for (const s of stages) {
      const min = (new Date(s.endTime) - new Date(s.startTime)) / 60000;
      totals[s.type] = (totals[s.type] || 0) + min;
    }
  }

  const types = ORDER.filter((t) => stages.some((s) => s.type === t));
  const sum = sleep.summary || {};
  const asleep = n(sum.minutesAsleep) || Object.entries(totals).filter(([t]) => t !== "AWAKE").reduce((a, [, m]) => a + m, 0);
  const inBed = n(sum.minutesInSleepPeriod) || (span / 60000);

  return {
    start, end, span, offset, stages, types, totals,
    asleep, inBed,
    toFallAsleep: n(sum.minutesToFallAsleep),
    awake: n(sum.minutesAwake) || totals.AWAKE || 0,
    restless: totals.RESTLESS || 0,
    efficiency: inBed ? (asleep / inBed) * 100 : 0,
  };
}

// Single connected hypnogram (SVG): stacked stage lanes with rounded segment
// bars and vertical connectors at transitions, mimicking the Fitbit view.
function hypnogramSVG(d) {
  const W = 720, padL = 132, padR = 12, top = 16, barH = 20, laneGap = 34;
  const order = ["AWAKE", "REM", "LIGHT", "DEEP", "ASLEEP", "RESTLESS"].filter((t) => d.types.includes(t));
  const H = top + order.length * laneGap + 4;
  const laneY = {};
  order.forEach((t, i) => (laneY[t] = top + i * laneGap));
  const plotW = W - padL - padR;
  const x = (ms) => padL + ((ms - d.start) / d.span) * plotW;
  const cy = (t) => laneY[t] + barH / 2;

  const bg = order.map((t) =>
    `<rect class="hyp-lane" x="${padL}" y="${laneY[t]}" width="${plotW}" height="${barH}" rx="${barH / 2}"/>
     <text class="hyp-name" x="8" y="${laneY[t] + barH / 2 + 4}" font-size="12">${STAGES[t].label}</text>
     <text class="hyp-min" x="${padL - 14}" y="${laneY[t] + barH / 2 + 4}" font-size="11" text-anchor="end">${hm(d.totals[t] || 0)}</text>`
  ).join("");

  const segs = d.stages.filter((s) => laneY[s.type] !== undefined);
  let connectors = "";
  for (let i = 0; i < segs.length - 1; i++) {
    const a = segs[i], b = segs[i + 1];
    const bx = x(new Date(a.endTime).getTime());
    const y1 = cy(a.type), y2 = cy(b.type);
    if (y1 !== y2) {
      connectors += `<rect x="${(bx - 1.5).toFixed(1)}" y="${Math.min(y1, y2).toFixed(1)}" width="3" height="${Math.abs(y2 - y1).toFixed(1)}" rx="1.5" fill="${STAGES[b.type].color}" opacity="0.8"/>`;
    }
  }
  const bars = segs.map((s) => {
    const sx = x(new Date(s.startTime).getTime());
    const w = Math.max(x(new Date(s.endTime).getTime()) - sx, 3);
    return `<rect x="${sx.toFixed(1)}" y="${laneY[s.type]}" width="${w.toFixed(1)}" height="${barH}" rx="${barH / 2}" fill="${STAGES[s.type].color}"/>`;
  }).join("");

  return `<svg class="hyp-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${bg}${connectors}${bars}</svg>`;
}

// Stage breakdown as coloured % chips (REM / Deep / Light / Awake …).
function stageChips(d) {
  const total = Object.values(d.totals).reduce((a, b) => a + b, 0) || 1;
  return `<div class="stage-chips">${d.types.map((t) => {
    const pct = Math.round(((d.totals[t] || 0) / total) * 100);
    return `<span class="stage-chip"><span class="hyp-dot" style="background:${STAGES[t].color}"></span>${STAGES[t].label} <b>${pct}%</b></span>`;
  }).join("")}</div>`;
}

// Restlessness strip: green ticks for restless moments (RESTLESS segments, or
// brief awakenings when the tracker doesn't emit explicit restless stages).
function restlessStrip(d) {
  let segs = d.stages.filter((s) => s.type === "RESTLESS");
  if (!segs.length) segs = d.stages.filter((s) => s.type === "AWAKE" && (new Date(s.endTime) - new Date(s.startTime)) / 60000 <= 5);
  if (!segs.length) return "";
  const totalMin = segs.reduce((a, s) => a + (new Date(s.endTime) - new Date(s.startTime)) / 60000, 0);
  const ticks = segs.map((s) => {
    const left = ((new Date(s.startTime).getTime() - d.start) / d.span) * 100;
    return `<span class="rest-tick" style="left:${left.toFixed(2)}%"></span>`;
  }).join("");
  return `<div class="rest-row">
    <div class="rest-head">Restlessness · ${hm(totalMin)} · ${segs.length} ${segs.length === 1 ? "moment" : "moments"}</div>
    <div class="rest-track">${ticks}</div>
  </div>`;
}

// A sleep-quality row with value and an in-range/heads-up badge.
function quality(name, valueText, level) {
  const labels = { good: "In range", ok: "Heads up", low: "Out of range", none: "" };
  const badge = level === "none" ? "" : `<span class="sq-badge sq-${level}">${labels[level]}</span>`;
  return `<div class="sq-row"><span class="sq-name">${name} · <b>${valueText}</b></span>${badge}</div>`;
}

// Estimated sleep score. Tries to use a score from the API payload first
// (some trackers attach a computed score), then falls back to a composite
// tuned to track Fitbit scores: duration (65%), efficiency (25%), deep+REM (10%).
export function sleepScore(sleep) {
  // Check for a score already in the payload (Fitbit / third-party).
  const apiScore = sleep?.score ?? sleep?.sleepScore ?? sleep?.analysis?.score
    ?? sleep?.sleepAnalysis?.score ?? sleep?.qualityScore;
  if (apiScore != null && Number.isFinite(Number(apiScore))) {
    const s = Number(apiScore);
    return { score: Math.round(Math.max(0, Math.min(100, s))),
      level: s >= 80 ? "good" : s >= 60 ? "ok" : "low",
      hours: (sleep?.summary?.minutesAsleep ? Number(sleep.summary.minutesAsleep) : 0) / 60 };
  }

  const d = parse(sleep);
  if (!d) return null;
  const h = d.asleep / 60;
  // Steeper penalty for deviating from 8 h (divisor 2 instead of 4).
  const durScore = 100 - (Math.min(Math.abs(h - 8), 6) / 2) * 45;
  const effScore = Math.max(0, Math.min(100, ((d.efficiency - 70) / 25) * 100));
  const drShare = d.asleep ? ((d.totals.DEEP || 0) + (d.totals.REM || 0)) / d.asleep : 0;
  const restScore = Math.max(0, Math.min(100, ((drShare - 0.25) / 0.25) * 100));
  const score = Math.max(0, Math.min(100, Math.round(0.65 * durScore + 0.25 * effScore + 0.10 * restScore)));
  return { score, level: score >= 80 ? "good" : score >= 60 ? "ok" : "low", hours: h };
}

// The score ring block (SVG donut + label) for the sleep summary panel.
export function sleepScoreHTML(sleep) {
  const s = sleepScore(sleep);
  if (!s) return "";
  const color = s.level === "good" ? "#34a853" : s.level === "ok" ? "#fbbc04" : "#ea4335";
  const C = 2 * Math.PI * 52;
  const off = C * (1 - s.score / 100);
  return `<div class="ss-score">
    <svg class="ss-ring" viewBox="0 0 120 120">
      <circle class="ss-track-ring" cx="60" cy="60" r="52" fill="none" stroke-width="10"/>
      <circle cx="60" cy="60" r="52" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round"
        stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 60 60)"/>
      <text class="ss-num" x="60" y="62" text-anchor="middle">${s.score}</text>
      <text class="ss-den" x="60" y="80" text-anchor="middle">/ 100</text>
    </svg>
    <div class="ss-meta"><div class="ss-title">${{ good: "Good", ok: "Fair", low: "Poor" }[s.level]}</div>
      <div class="ss-est">estimated · ${hm(s.hours * 60)} asleep</div></div>
  </div>`;
}

export function renderSleepDetail(container, sleep) {
  const d = parse(sleep);
  if (!d) { container.hidden = true; container.innerHTML = ""; return; }
  container.hidden = false;

  const effLevel = d.efficiency >= 85 ? "good" : d.efficiency >= 75 ? "ok" : "low";
  const fallLevel = d.toFallAsleep <= 20 ? "good" : d.toFallAsleep <= 40 ? "ok" : "low";

  container.innerHTML = `
    <div class="panel-head">
      <h2>Last night</h2>
      <span class="muted">${clock(new Date(d.start).toISOString(), d.offset)}–${clock(new Date(d.end).toISOString(), d.offset)}
        · asleep ${hm(d.asleep)} of ${hm(d.inBed)} in bed</span>
    </div>
    <div class="hypnogram">${hypnogramSVG(d)}</div>
    <div class="hyp-axis">
      <span>${clock(new Date(d.start).toISOString(), d.offset)}</span>
      <span>${clock(new Date(d.start + d.span / 2).toISOString(), d.offset)}</span>
      <span>${clock(new Date(d.end).toISOString(), d.offset)}</span>
    </div>
    ${stageChips(d)}
    ${restlessStrip(d)}
    <div class="sleep-quality">
      ${quality("Time to fall asleep", hm(d.toFallAsleep), d.toFallAsleep ? fallLevel : "none")}
      ${quality("Sleep efficiency", `${Math.round(d.efficiency)}%`, effLevel)}
      ${quality("Awake", hm(d.awake), "none")}
      ${d.restless ? quality("Restlessness", hm(d.restless), "none") : ""}
    </div>
    <p class="muted" style="margin:12px 0 0">Sleep stages from your tracker via the Google Health API.</p>`;
}

// ─── Demo night (synthetic stages so the panel renders without an account) ──
export function demoSleep() {
  const end = new Date(); end.setHours(7, 5, 0, 0);
  let t = new Date(end); t.setHours(t.getHours() - 7, 44);
  const seq = [["LIGHT",18],["DEEP",42],["LIGHT",30],["REM",24],["LIGHT",36],["DEEP",26],["AWAKE",4],
               ["LIGHT",40],["REM",35],["LIGHT",28],["DEEP",17],["REM",38],["LIGHT",31],["AWAKE",1],["REM",20]];
  const stages = [];
  for (const [type, min] of seq) {
    const s = new Date(t), e = new Date(t.getTime() + min * 60000);
    stages.push({ type, startTime: s.toISOString(), endTime: e.toISOString(), startUtcOffset: "0s" });
    t = e;
  }
  const totals = {};
  for (const s of stages) totals[s.type] = (totals[s.type] || 0) + (new Date(s.endTime) - new Date(s.startTime)) / 60000;
  return {
    interval: { startTime: stages[0].startTime, startUtcOffset: "0s" },
    stages,
    summary: {
      minutesAsleep: String(Math.round(Object.entries(totals).filter(([k]) => k !== "AWAKE").reduce((a, [, m]) => a + m, 0))),
      minutesInSleepPeriod: String(Math.round((new Date(stages.at(-1).endTime) - new Date(stages[0].startTime)) / 60000)),
      minutesToFallAsleep: "15", minutesAwake: String(Math.round(totals.AWAKE || 0)),
      stagesSummary: Object.entries(totals).map(([type, minutes]) => ({ type, minutes: String(Math.round(minutes)) })),
    },
  };
}
