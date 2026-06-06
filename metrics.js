// ───────────────────────────────────────────────────────────────────────────
// Metric catalog + pure helpers. No DOM, no network — just the definitions of
// what we pull and how we format/categorise it.
// ───────────────────────────────────────────────────────────────────────────

// Google brand colour pairs: [accent, light tint].
const COLORS = {
  blue:   ["#1a73e8", "#e8f0fe"], red:    ["#ea4335", "#fce8e6"],
  amber:  ["#e37400", "#fef7e0"], green:  ["#188038", "#e6f4ea"],
  purple: ["#a142f4", "#f3e8fd"], teal:   ["#12a4af", "#e0f7f8"],
  pink:   ["#d01884", "#fce4ec"], indigo: ["#3f51b5", "#e8eaf6"],
};
const round = (v) => Math.round(v).toLocaleString();
const dp1   = (v) => v.toFixed(1);

// Build a metric config object with its colour pair expanded.
function m(key, id, label, icon, unit, color, kind, cfg) {
  const [accent, tint] = COLORS[color];
  return { key, id, label, icon, unit, accent, tint, kind, ...cfg };
}

// Parse the int64-as-string values the API returns (e.g. "9").
export function num(x) { const n = Number(x); return Number.isFinite(n) ? n : 0; }
// Parse a google-duration string like "3600s" into seconds.
function durSecs(x) { return num(String(x ?? "").replace(/s$/, "")); }

// Active minutes are split by activity level; sum everything except sedentary.
function pickActiveMinutes(v) {
  const levels = v.activeMinutesRollupByActivityLevel || [];
  return levels
    .filter((l) => !/SEDENTARY/i.test(l.activityLevel || ""))
    .reduce((sum, l) => sum + num(l.activeMinutesSum), 0);
}

// The full catalog this dashboard can pull. Three `kind`s:
//   "rollup"  → POST dataPoints:dailyRollUp (reconciles all sources into 1/day);
//               needs rollupKey (field on DailyRollupDataPoint) + pick().
//   "daily"   → GET dataPoints for a pre-aggregated daily type (has a .date).
//   "session" → GET dataPoints of sessions, reduced per day (sleep, exercise).
// `pick` always returns a number; `fmt` formats it for display.
// Cards with no data for the account auto-hide, so listing everything is safe.
export const METRICS = [
  // ── Activity ──────────────────────────────────────────────────────────
  m("steps", "steps", "Steps", "👟", "", "blue", "rollup", {
    rollupKey: "steps", maxDays: 90, pick: (v) => num(v.countSum), fmt: round }),
  m("distance", "distance", "Distance", "📍", "km", "green", "rollup", {
    rollupKey: "distance", maxDays: 90, pick: (v) => num(v.millimetersSum), fmt: (v) => (v / 1e6).toFixed(2) }),
  m("floors", "floors", "Floors", "🏢", "", "amber", "rollup", {
    rollupKey: "floors", maxDays: 90, pick: (v) => num(v.countSum), fmt: round }),
  m("elevation", "altitude", "Elevation gain", "⛰️", "m", "green", "rollup", {
    rollupKey: "altitude", maxDays: 90, pick: (v) => num(v.gainMillimetersSum), fmt: (v) => round(v / 1000) }),
  m("active", "active-minutes", "Active minutes", "⚡", "min", "blue", "rollup", {
    rollupKey: "activeMinutes", maxDays: 14, pick: pickActiveMinutes, fmt: round }),
  m("azm", "active-zone-minutes", "Active Zone min", "💪", "AZM", "pink", "rollup", {
    rollupKey: "activeZoneMinutes", maxDays: 90, fmt: round,
    pick: (v) => num(v.sumInFatBurnHeartZone) + num(v.sumInCardioHeartZone) + num(v.sumInPeakHeartZone) }),
  m("calories", "total-calories", "Calories", "🔥", "kcal", "amber", "rollup", {
    rollupKey: "totalCalories", maxDays: 14, pick: (v) => v.kcalSum ?? 0, fmt: round }),
  m("activeEnergy", "active-energy-burned", "Energy burned", "🔆", "kcal", "amber", "rollup", {
    rollupKey: "activeEnergyBurned", maxDays: 90, pick: (v) => v.kcalSum ?? 0, fmt: round }),
  m("sedentary", "sedentary-period", "Sedentary", "🪑", "min", "indigo", "rollup", {
    rollupKey: "sedentaryPeriod", maxDays: 90, pick: (v) => durSecs(v.durationSum), fmt: (v) => round(v / 60) }),
  m("exercise", "exercise", "Workouts", "🏋️", "", "pink", "session", { fmt: round }),
  m("swim", "swim-lengths-data", "Swim strokes", "🏊", "", "teal", "rollup", {
    rollupKey: "swimLengthsData", maxDays: 90, pick: (v) => num(v.strokeCountSum), fmt: round }),

  // ── Heart & cardio fitness ────────────────────────────────────────────
  m("heart", "heart-rate", "Heart rate", "❤️", "bpm", "red", "rollup", {
    rollupKey: "heartRate", maxDays: 14, pick: (v) => v.beatsPerMinuteAvg ?? 0, fmt: Math.round }),
  m("rhr", "daily-resting-heart-rate", "Resting HR", "💗", "bpm", "red", "daily", {
    pick: (v) => num(v.beatsPerMinute), fmt: Math.round }),
  m("hrv", "daily-heart-rate-variability", "HRV", "📈", "ms", "purple", "daily", {
    pick: (v) => v.averageHeartRateVariabilityMilliseconds, fmt: Math.round }),
  m("vo2", "daily-vo2-max", "Cardio fitness", "🫁", "VO₂", "teal", "daily", {
    pick: (v) => v.vo2Max, fmt: dp1 }),

  // ── Body & health metrics ─────────────────────────────────────────────
  m("spo2", "daily-oxygen-saturation", "Blood oxygen", "🩸", "%", "indigo", "daily", {
    pick: (v) => v.averagePercentage, fmt: dp1 }),
  m("respiratory", "daily-respiratory-rate", "Respiratory rate", "🌬️", "br/min", "teal", "daily", {
    pick: (v) => v.breathsPerMinute, fmt: dp1 }),
  m("weight", "weight", "Weight", "⚖️", "kg", "indigo", "rollup", {
    rollupKey: "weight", maxDays: 90, pick: (v) => v.weightGramsAvg ?? 0, fmt: (v) => (v / 1000).toFixed(1) }),
  m("bodyFat", "body-fat", "Body fat", "📉", "%", "amber", "rollup", {
    rollupKey: "bodyFat", maxDays: 90, pick: (v) => v.bodyFatPercentageAvg ?? 0, fmt: dp1 }),
  m("glucose", "blood-glucose", "Blood glucose", "🍬", "mg/dL", "pink", "rollup", {
    rollupKey: "bloodGlucose", maxDays: 90, pick: (v) => v.bloodGlucoseMilligramsPerDeciliterAvg ?? 0, fmt: round }),
  m("temp", "core-body-temperature", "Body temp", "🌡️", "°C", "red", "rollup", {
    rollupKey: "coreBodyTemperature", maxDays: 90, pick: (v) => v.temperatureCelsiusAvg ?? 0, fmt: dp1 }),
  m("skinTemp", "daily-sleep-temperature-derivations", "Skin temp (var)", "❄️", "°C", "teal", "daily", {
    pick: (v) => v.nightlyTemperatureCelsius, fmt: (v) => (v >= 0 ? "+" : "") + v.toFixed(1) }),

  // ── Sleep & nutrition ─────────────────────────────────────────────────
  m("sleep", "sleep", "Sleep", "😴", "h", "purple", "session", { fmt: (v) => (v / 60).toFixed(1) }),
  m("hydration", "hydration-log", "Hydration", "💧", "L", "blue", "rollup", {
    rollupKey: "hydrationLog", maxDays: 90, pick: (v) => num(v.amountConsumed?.millilitersSum), fmt: (v) => (v / 1000).toFixed(1) }),
  m("food", "nutrition-log", "Food energy", "🍽️", "kcal", "green", "rollup", {
    rollupKey: "nutritionLog", maxDays: 90, pick: (v) => v.energy?.kcalSum ?? 0, fmt: round }),
];

// ─── Tabs / categories ─────────────────────────────────────────────────────
// Which tab each metric lives under. (SpO2 / HRV / respiratory / skin-temp are
// Fitbit's sleep-derived vitals, so they group with Sleep.)
const TAB_OF = {
  // Fitness — activity & movement
  steps: "fitness", distance: "fitness", floors: "fitness", elevation: "fitness",
  active: "fitness", calories: "fitness", sedentary: "fitness", exercise: "fitness", swim: "fitness",
  // Sleep — the "Last night" detail panel carries the stage breakdown
  sleep: "sleep",
  // Health — mirrors the app's Health tab (HR, cardio, RHR, HRV, SpO2, AZM, weight, energy …)
  heart: "health", vo2: "health", rhr: "health", hrv: "health", spo2: "health",
  azm: "health", weight: "health", activeEnergy: "health", respiratory: "health",
  bodyFat: "health", glucose: "health", temp: "health", skinTemp: "health",
  hydration: "health", food: "health",
};
// "Today" is a curated cross-section headline view.
const TODAY_KEYS = ["steps", "active", "calories", "sleep", "rhr", "spo2"];

export function metricInTab(metric, tab) {
  return tab === "today" ? TODAY_KEYS.includes(metric.key) : TAB_OF[metric.key] === tab;
}

// Spelled-out names for metrics whose label/unit uses an acronym. Shown in the
// drill-down modal title and as a card tooltip; others fall back to the label.
const FULL_NAMES = {
  heart: "Average heart rate",
  rhr: "Resting heart rate",
  hrv: "Heart rate variability (HRV)",
  vo2: "VO₂ max — maximal oxygen uptake",
  azm: "Active Zone Minutes (AZM)",
  spo2: "Blood oxygen saturation (SpO₂)",
};
export function fullName(metric) {
  return FULL_NAMES[metric.key] || metric.label;
}

// ─── Charting helpers ──────────────────────────────────────────────────────
// Vitals look better as a line; cumulative activity as bars.
export const LINE_KEYS = new Set(["heart", "rhr", "hrv", "vo2", "spo2", "respiratory", "weight", "bodyFat", "glucose", "temp", "skinTemp"]);
// Convert a raw value into the numeric the metric's fmt() displays (e.g. mm→km).
export function scaled(metric, v) { return Number(String(metric.fmt(v)).replace(/[+,]/g, "")); }

// ─── Demo data ─────────────────────────────────────────────────────────────
// Plausible per-metric base values in the SAME raw units the live code uses
// (distance in mm, sleep in minutes, weight in grams, etc).
const DEMO_BASE = {
  steps: 8200, distance: 6200000, floors: 12, elevation: 36000, active: 42,
  azm: 28, calories: 2200, activeEnergy: 760, sedentary: 36000, exercise: 1,
  swim: 0, heart: 68, rhr: 58, hrv: 42, vo2: 41, spo2: 96, respiratory: 15.5,
  weight: 74000, bodyFat: 18.5, glucose: 95, temp: 36.6, skinTemp: 0.2,
  sleep: 440, hydration: 1800, food: 1900,
};
export function demoSeries(days) {
  const out = {};
  METRICS.forEach((metric) => {
    const base = DEMO_BASE[metric.key] ?? 50;
    const wobble = base * 0.08;
    out[metric.key] = Array.from({ length: days }, (_, i) => {
      const day = new Date(Date.now() - (days - 1 - i) * 86400000).toISOString().slice(0, 10);
      const seed = Math.sin(i * 1.3 + metric.key.length) * 0.5 + 0.5;
      return { day, value: base + (seed - 0.5) * wobble };
    });
  });
  return out;
}
