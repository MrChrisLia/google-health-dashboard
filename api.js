// ───────────────────────────────────────────────────────────────────────────
// Google Health API access: OAuth token state, the fetch helper, and the
// per-metric data fetchers. Returns plain data — rendering lives in main.js.
// ───────────────────────────────────────────────────────────────────────────
import { num } from "./metrics.js";
import { sleepScore } from "./sleep.js";

const CFG = window.HEALTH_CONFIG;

// The current browser access token (set by the auth flow in main.js).
let accessToken = null;
export function setAccessToken(t) { accessToken = t; }
export function getAccessToken() { return accessToken; }

// Authenticated request against the Health API. Throws with the status + body
// on failure so callers can detect 401 (expired) vs other errors.
// Module-private: only the fetchers/loaders below use it.
async function api(path, { params, method = "GET", body } = {}) {
  const url = new URL(`${CFG.API_BASE}${path}`);
  if (params) Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${res.status} ${res.statusText} — ${text.slice(0, 300)}`);
  }
  return res.json();
}

// ─── Date helpers ──────────────────────────────────────────────────────────
function civilDate(d) {
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}
function dayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function dayKeyFromCivil(c) {
  const d = c?.date || {};
  return `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
}
function dayKeyFromDate(d) {
  if (!d) return null;
  return `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
}

// Compute the sleeper's local calendar date from an interval, honouring the
// UTC offset. Uses the END time so sleep is assigned to the wake-up day
// (matching Fitbit's convention), not the day you fell asleep.
// All date arithmetic is in UTC to avoid browser-timezone interference.
function localDayFromInterval(iv) {
  if (iv?.civilStartTime) return dayKeyFromCivil(iv.civilStartTime);
  const iso = iv?.endTime || iv?.startTime;
  if (!iso) return null;
  const offStr = iv.endUtcOffset || iv.startUtcOffset || "0s";
  const off = Number(String(offStr).replace(/s$/, "")) || 0;
  const d = new Date(new Date(iso).getTime() + off * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

// The single data-type payload on a raw dataPoint (everything except dataSource).
function innerPayload(p) {
  for (const k in p) if (k !== "dataSource") return p[k];
  return null;
}

// Build a zero-filled [{day, value}] series for the last `days` days, then
// overlay whatever the API returned (keyed by yyyy-mm-dd).
function buildSeries(byDay, days) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const key = dayKey(new Date(Date.now() - i * 86400000));
    out.push({ day: key, value: byDay.get(key) ?? 0 });
  }
  return out;
}

// ─── Per-kind fetchers (each returns a series, or null when there's no data) ─
// Reconciling dailyRollUp endpoint: one value per day across all sources.
async function fetchRollupSeries(metric, days) {
  const span = Math.min(days, metric.maxDays);
  const end = new Date();
  const endExclusive = new Date(end.getTime() + 86400000);
  const start = new Date(end.getTime() - (span - 1) * 86400000);

  const data = await api(`/users/me/dataTypes/${metric.id}/dataPoints:dailyRollUp`, {
    method: "POST",
    body: {
      range: { start: { date: civilDate(start) }, end: { date: civilDate(endExclusive) } },
      windowSizeDays: 1,
      // windowSizeDays * pageSize must not exceed the data type's max range.
      pageSize: span,
    },
  });

  const byDay = new Map();
  for (const p of data.rollupDataPoints || []) {
    const rollup = p[metric.rollupKey];
    if (!rollup) continue;
    byDay.set(dayKeyFromCivil(p.civilStartTime), metric.pick(rollup) ?? 0);
  }
  return byDay.size ? buildSeries(byDay, days) : null;
}

// Pre-aggregated daily types (RHR, HRV, SpO2, VO2 max…): one point per day,
// each carrying a `.date`. Fetched newest-first; no filter needed.
async function fetchDailySeries(metric, days) {
  const data = await api(`/users/me/dataTypes/${metric.id}/dataPoints`, {
    params: { pageSize: 1000 },
  });
  const byDay = new Map();
  for (const p of data.dataPoints || []) {
    const inner = innerPayload(p);
    const key = dayKeyFromDate(inner?.date);
    if (!key) continue;
    const value = metric.pick(inner);
    if (value == null || Number.isNaN(Number(value))) continue;
    byDay.set(key, Number(value));
  }
  return byDay.size ? buildSeries(byDay, days) : null;
}

// Minutes asleep for a sleep session: prefer the summary, else sum the
// non-awake stage durations (summary.minutesAsleep isn't always populated).
function sleepMinutes(s) {
  const m = num(s?.summary?.minutesAsleep);
  if (m) return m;
  return (s?.stages || [])
    .filter((x) => x.type !== "AWAKE" && x.startTime && x.endTime)
    .reduce((a, x) => a + (new Date(x.endTime) - new Date(x.startTime)) / 60000, 0);
}

// Sessions (sleep, exercise): no rollup / not filterable. Fetch recent sessions
// (~1/day) and reduce per day — sleep sums minutes asleep, exercise counts bouts.
async function fetchSessionSeries(metric, days) {
  const data = await api(`/users/me/dataTypes/${metric.id}/dataPoints`, {
    params: { pageSize: 1000 },
  });
  const byDay = new Map();
  for (const p of data.dataPoints || []) {
    // Access the session payload by its typed key — innerPayload() can grab the
    // wrong field when the API includes top-level startTime/endTime keys.
    const s = p[metric.id];  // p.sleep  or  p.exercise
    if (!s) continue;
    const key = localDayFromInterval(s?.interval);
    if (!key) continue;
    const add = metric.id === "sleep" ? sleepMinutes(s) : 1;
    if (!add) continue;
    byDay.set(key, (byDay.get(key) || 0) + add);
  }
  return byDay.size ? buildSeries(byDay, days) : null;
}

// Dispatch to the right fetcher for a metric's kind.
export function fetchSeries(metric, days) {
  if (metric.kind === "daily") return fetchDailySeries(metric, days);
  if (metric.kind === "session") return fetchSessionSeries(metric, days);
  return fetchRollupSeries(metric, days);
}

// Most recent sleep session with stage data (for the "Last night" detail view).
export async function loadLatestSleep() {
  try {
    const d = await api(`/users/me/dataTypes/sleep/dataPoints`, { params: { pageSize: 50 } });
    const sleeps = (d.dataPoints || []).map((p) => p.sleep).filter(Boolean)
      .sort((a, b) => new Date(b.interval?.startTime || 0) - new Date(a.interval?.startTime || 0));
    // Prefer the most recent main sleep that has stage segments.
    return sleeps.find((s) => !s.metadata?.nap && s.stages?.length) || sleeps.find((s) => s.stages?.length) || null;
  } catch {
    return null;
  }
}

// Recent exercise sessions (for the Fitness "Recent activities" list).
export async function loadActivities() {
  try {
    const d = await api(`/users/me/dataTypes/exercise/dataPoints`, { params: { pageSize: 50 } });
    const durMin = (x) => num(String(x ?? "").replace(/s$/, "")) / 60;
    return (d.dataPoints || []).map((p) => p.exercise).filter(Boolean)
      .sort((a, b) => new Date(b.interval?.startTime || 0) - new Date(a.interval?.startTime || 0))
      .map((e) => {
        const ms = e.metricsSummary || {};
        return {
          name: e.displayName || titleCase(e.exerciseType) || "Workout",
          startTime: e.interval?.startTime,
          offset: e.interval?.startUtcOffset || "0s",
          durationMin: durMin(e.activeDuration) || (e.interval?.endTime ? (new Date(e.interval.endTime) - new Date(e.interval.startTime)) / 60000 : 0),
          distanceMm: num(ms.distanceMillimeters),
          calories: num(ms.caloriesKcal),
          azm: num(ms.activeZoneMinutes),
          avgHr: num(ms.averageHeartRateBeatsPerMinute),
        };
      });
  } catch {
    return [];
  }
}

function titleCase(s) {
  return String(s || "").replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

// ─── Profile & devices ─────────────────────────────────────────────────────
export async function loadProfileData() {
  try {
    const p = await api(`/users/me/profile`);
    return { name: p.displayName || p.fullName || "Connected", sub: "Google Health API · live data" };
  } catch {
    return { name: "Connected", sub: "Google Health API · live data" };
  }
}

export async function loadDevicesData() {
  try {
    const d = await api(`/users/me/pairedDevices`);
    return (d.pairedDevices || []).map((x) => ({
      // deviceVersion carries the device name (e.g. "Fitbit Air", "MobileTrack").
      name: prettyDevice(x),
      sub: deviceSub(x),
      // MobileTrack is the phone step-tracking pseudo-device, not a wearable.
      icon: /mobiletrack/i.test(x.deviceVersion || "") ? "📱" : "⌚",
    }));
  } catch {
    return [];
  }
}

function prettyDevice(x) {
  if (x.deviceVersion) return x.deviceVersion;
  const type = (x.deviceType || "Device").replace(/_/g, " ").toLowerCase();
  return type.charAt(0).toUpperCase() + type.slice(1);
}

function deviceSub(x) {
  const bits = [];
  if (x.deviceType) bits.push(x.deviceType.toLowerCase());
  if (Number.isFinite(x.batteryLevel)) bits.push(`🔋 ${x.batteryLevel}%`);
  else if (x.batteryStatus && x.batteryStatus !== "Empty") bits.push(`🔋 ${x.batteryStatus.toLowerCase()}`);
  if (x.lastSyncTime) bits.push(`synced ${timeAgo(x.lastSyncTime)}`);
  return bits.join(" · ");
}

function timeAgo(iso) {
  const secs = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (secs < 3600) return `${Math.round(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.round(secs / 3600)}h ago`;
  return `${Math.round(secs / 86400)}d ago`;
}

// ─── Sleep score series (0–100 per day) ────────────────────────────────────
// Fetches recent sleep sessions with full stage data, computes a sleep score
// for each, and returns a {day, value} series for the selected range.
export async function loadSleepScores(days) {
  try {
    const data = await api(`/users/me/dataTypes/sleep/dataPoints`, {
      params: { pageSize: 100 },
    });
    const byDay = new Map();
    for (const p of data.dataPoints || []) {
      const s = p.sleep;
      if (!s) continue;
      const key = localDayFromInterval(s?.interval);
      if (!key) continue;
      const sc = sleepScore(s);
      if (!sc || sc.score == null) continue;
      // Keep the best score per day (in case of naps + main sleep).
      const existing = byDay.get(key);
      if (!existing || sc.score > existing) byDay.set(key, sc.score);
    }
    return byDay.size ? buildSeries(byDay, days) : null;
  } catch {
    return null;
  }
}
