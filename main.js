// ───────────────────────────────────────────────────────────────────────────
// Controller: wires the DOM, OAuth flow, tabs, refresh, and the drill-down
// modal together. Pure data lives in metrics.js / api.js; drawing in charts.js.
// ───────────────────────────────────────────────────────────────────────────
import { METRICS, metricInTab, scaled, demoSeries, fullName } from "./metrics.js";
import {
  setAccessToken, getAccessToken, fetchSeries, loadProfileData, loadDevicesData, loadLatestSleep, loadActivities,
  loadSleepScores,
} from "./api.js";
import { drawModalChart, destroyModalChart, sparkline, drawSleepScoreChart, drawSleepDurationChart } from "./charts.js";
import { evaluateGuideline } from "./guidelines.js";
import { renderSleepDetail, demoSleep, sleepScore, clock } from "./sleep.js";

const CFG = window.HEALTH_CONFIG;
const DEMO = !CFG.CLIENT_ID;
const TOKEN_STORE = "ghd_token"; // localStorage key (shared across tabs)

let tokenClient = null;
let activeTab = "today";
let loading = false;
const hasData = new Set();   // metric keys that returned data
let seriesByKey = {};        // last fetched series, keyed by metric
let lastDays = 7;            // current range, for chart labels
let latestSleep = null;     // most recent sleep session, for the Sleep detail panel
let activities = [];        // recent exercise sessions, for the Fitness tab
let sleepScores = null;     // per-day sleep scores (0–100), for the score trend chart

/* ─── DOM ──────────────────────────────────────────────────────────────────*/
const $ = (id) => document.getElementById(id);
const els = {
  connect: $("connect-btn"), disconnect: $("disconnect-btn"), refresh: $("refresh-btn"), theme: $("theme-btn"),
  status: $("status-pill"), banner: $("banner"),
  profileRow: $("profile-row"), profileName: $("profile-name"), profileSub: $("profile-sub"), avatar: $("avatar"),
  cards: $("cards"), range: $("range-select"), devices: $("devices"),
  toast: $("toast"), empty: $("empty-state"), tabs: $("tabs"),
  sleepDetail: $("sleep-detail"), activitiesPanel: $("activities-panel"), sleepSummary: $("sleep-summary"),
  modal: $("metric-modal"), modalClose: $("modal-close"), modalCanvas: $("modal-canvas"),
  modalTitle: $("modal-title"), modalValue: $("modal-value"), modalIcon: $("modal-icon"),
  modalSub: $("modal-sub"), modalReco: $("modal-reco"),
};

/* ─── Boot ─────────────────────────────────────────────────────────────────*/
window.addEventListener("DOMContentLoaded", () => {
  renderCardShells();
  els.connect.addEventListener("click", onConnect);
  els.disconnect.addEventListener("click", onDisconnect);
  els.refresh.addEventListener("click", () => refresh(Number(els.range.value)));
  els.range.addEventListener("change", () => refresh(Number(els.range.value)));
  els.theme.textContent = document.documentElement.dataset.theme === "dark" ? "☀️" : "🌙";
  els.theme.addEventListener("click", toggleTheme);
  els.tabs.addEventListener("click", (e) => {
    const tab = e.target.closest(".tab")?.dataset.tab;
    if (tab) applyTab(tab);
  });
  els.cards.addEventListener("click", (e) => {
    const card = e.target.closest(".card");
    if (card && !card.classList.contains("skeleton")) openModal(card.id.replace("card-", ""));
  });
  els.modalClose.addEventListener("click", closeModal);
  els.modal.addEventListener("click", (e) => { if (e.target === els.modal) closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });
  applyTab("today");

  if (DEMO) {
    setStatus("demo");
    els.connect.textContent = "Preview demo";
    enterDashboard({ name: "Demo User", sub: "Sample data · no account connected" });
    refresh(7);
  } else {
    els.banner.hidden = true;
    initTokenClient();
    restoreSession(); // reuse a still-valid token so code edits don't force re-auth
  }
});

/* ─── Token persistence (localStorage → survives reloads & tabs) ────────────*/
function saveToken(token, expiresInSec) {
  const expiresAt = Date.now() + (Number(expiresInSec) || 3600) * 1000;
  try { localStorage.setItem(TOKEN_STORE, JSON.stringify({ token, expiresAt })); } catch {}
}
function restoreSession() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(TOKEN_STORE) || "null"); } catch {}
  if (!saved || saved.expiresAt < Date.now() + 30000) return; // gone or about to expire
  setAccessToken(saved.token);
  onAuthenticated();
}
function clearToken() {
  try { localStorage.removeItem(TOKEN_STORE); } catch {}
}

// Mirror connect/disconnect from other tabs into this one.
window.addEventListener("storage", (e) => {
  if (e.key !== TOKEN_STORE || DEMO) return;
  if (e.newValue) restoreSession();
  else if (getAccessToken()) handleExpired();
});

/* ─── OAuth (Google Identity Services) ──────────────────────────────────────*/
function initTokenClient() {
  if (!window.google || !google.accounts?.oauth2) {
    return setTimeout(initTokenClient, 150); // gsi script still loading
  }
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CFG.CLIENT_ID,
    scope: CFG.SCOPES,
    callback: (resp) => {
      if (resp.error) return toast(`Auth failed: ${resp.error}`);
      setAccessToken(resp.access_token);
      saveToken(resp.access_token, resp.expires_in);
      console.log("%cGranted scopes:", "color:#1a73e8;font-weight:bold", resp.scope);
      if (!/googlehealth\.settings\.readonly/.test(resp.scope || "")) {
        console.warn("settings.readonly was NOT granted → pairedDevices will 403.");
      }
      onAuthenticated();
    },
  });
}

function onConnect() {
  if (DEMO) return toast("Demo mode — add your CLIENT_ID in config.js to connect for real.");
  tokenClient.requestAccessToken({ prompt: getAccessToken() ? "" : "consent" });
}

function onDisconnect() {
  const token = getAccessToken();
  if (token && window.google) google.accounts.oauth2.revoke(token, () => {});
  setAccessToken(null);
  clearToken();
  resetToLoggedOut();
  toast("Disconnected.");
}

// Wipe all fetched data and return the UI to the pre-login (Connect) state.
function resetToLoggedOut() {
  closeModal();
  seriesByKey = {};
  hasData.clear();
  latestSleep = null;
  activities = [];
  sleepScores = null;
  els.sleepDetail.hidden = true; els.sleepDetail.innerHTML = "";
  els.sleepSummary.hidden = true; els.sleepSummary.innerHTML = "";
  els.activitiesPanel.hidden = true; els.activitiesPanel.innerHTML = "";
  renderCardShells();        // clears stale values/sparklines back to blank cards
  els.devices.innerHTML = "";
  setStatus("idle");
  els.connect.hidden = false;
  els.disconnect.hidden = true;
  els.refresh.hidden = true;
  els.profileRow.hidden = true;
  applyTab(activeTab);       // no data → all cards hidden, showing the Connect prompt
}

// Shared post-auth setup, whether the token came fresh or from cache.
async function onAuthenticated() {
  setStatus("live");
  els.connect.hidden = true;
  els.disconnect.hidden = false;
  els.refresh.hidden = false;
  enterDashboard(await loadProfileData());
  loadDevicesData().then(renderDevices);
  refresh(Number(els.range.value));
}

// Cached token expired → drop it and ask the user to reconnect (one click).
function handleExpired() {
  setAccessToken(null);
  clearToken();
  resetToLoggedOut();
  toast("Session expired — click Connect to reauthorize.");
}

/* ─── Data orchestration ────────────────────────────────────────────────────*/
async function refresh(days) {
  if (DEMO) {
    latestSleep = demoSleep();
    activities = demoActivities();
    sleepScores = demoSleepScores(days);
    renderAll(demoSeries(days), days);
    updateSleepPanel();
    renderActivities();
    return;
  }
  if (!getAccessToken()) return;

  setCardsLoading(true);
  els.refresh.disabled = true;
  let expired = false;
  try {
    const results = await Promise.all(
      METRICS.map((m) =>
        fetchSeries(m, days)
          .then((series) => [m.key, series])
          .catch((e) => {
            if (/\b401\b/.test(e.message)) expired = true;
            console.warn(m.key, e.message);
            return [m.key, null];
          })
      )
    );
    renderAll(Object.fromEntries(results), days);
    loadLatestSleep().then((s) => { latestSleep = s; updateSleepPanel(); });
    loadSleepScores(days).then((sc) => { sleepScores = sc; updateSleepPanel(); });
    loadActivities().then((a) => { activities = a; renderActivities(); });
    if (expired) handleExpired();
  } catch (e) {
    toast(`Couldn't load data: ${e.message}`);
  } finally {
    setCardsLoading(false);
    els.refresh.disabled = false;
  }
}

/* ─── Rendering ─────────────────────────────────────────────────────────────*/
function renderCardShells() {
  els.cards.innerHTML = METRICS.map(
    (m) => `
    <div class="card skeleton" id="card-${m.key}" title="${fullName(m)}" style="--card-accent:${m.accent};--card-tint:${m.tint}">
      <div class="label"><span class="icon">${m.icon}</span>${m.label}<span class="card-badge" hidden></span></div>
      <div class="value">—<span class="unit">${m.unit}</span></div>
      <div class="delta">—</div>
      <div class="spark"></div>
    </div>`
  ).join("");
}

function setCardsLoading(on) {
  loading = on;
  METRICS.forEach((m) => $(`card-${m.key}`)?.classList.toggle("skeleton", on));
  applyTab(activeTab);
}

// Switch the visible tab: highlight it, then show only that tab's cards/panels.
function applyTab(tab) {
  activeTab = tab;
  els.tabs.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));

  let shown = 0;
  METRICS.forEach((m) => {
    const card = $(`card-${m.key}`);
    if (!card) return;
    // Sleep tab has its own summary cards — hide the grid sleep metric card.
    const inTab = metricInTab(m, tab) && !(tab === "sleep" && m.key === "sleep");
    const visible = inTab && (loading || hasData.has(m.key));
    card.hidden = !visible;
    if (visible && !loading) shown++;
  });

  // Sleep summary + detail → Sleep tab; recent activities → Fitness tab.
  const sleepData = latestSleep || seriesByKey.sleep;
  els.sleepSummary.hidden = !(tab === "sleep" && sleepData);
  els.sleepDetail.hidden = !(tab === "sleep" && latestSleep);
  els.activitiesPanel.hidden = !(tab === "fitness" && activities.length);
  if (!els.sleepSummary.hidden) requestAnimationFrame(() => {});

  // Panels count as content, so the empty note shouldn't show when they're up.
  const hasPanel = (tab === "sleep" && sleepData) || (tab === "fitness" && activities.length);

  // Body prompt: connect message when logged out, "no data" when connected.
  if (!getAccessToken() && !DEMO) {
    els.empty.textContent = "Connect your Google account to view your health data.";
    els.empty.hidden = false;
  } else {
    els.empty.textContent = "No health data found in this view yet.";
    els.empty.hidden = loading || shown > 0 || hasPanel;
  }
}

function renderAll(byKey, days) {
  hasData.clear();
  seriesByKey = byKey;
  lastDays = days;
  METRICS.forEach((m) => {
    const series = byKey[m.key];
    const card = $(`card-${m.key}`);
    if (!card || !series) return;
    hasData.add(m.key);

    const latest = series[series.length - 1]?.value ?? 0;
    const prev = series[series.length - 2]?.value ?? 0;
    card.querySelector(".value").innerHTML = `${m.fmt(latest)}<span class="unit">${m.unit}</span>`;
    const delta = card.querySelector(".delta");
    const diff = latest - prev;
    const pct = prev ? Math.round((diff / prev) * 100) : 0;
    delta.className = "delta " + (diff > 0 ? "up" : diff < 0 ? "down" : "");
    delta.textContent = prev ? `${diff >= 0 ? "▲" : "▼"} ${Math.abs(pct)}% vs prev day` : "today";
    card.querySelector(".spark").innerHTML = sparkline(m, series);

    // Guideline status badge (On target / Heads up / Needs attention).
    const nonZero = series.map((d) => scaled(m, d.value)).filter((v) => v > 0);
    const avg = nonZero.length ? nonZero.reduce((a, b) => a + b, 0) / nonZero.length : 0;
    const g = evaluateGuideline(m, avg);
    const badge = card.querySelector(".card-badge");
    if (g) { badge.hidden = false; badge.textContent = g.label; badge.className = `card-badge cb-${g.level}`; }
    else { badge.hidden = true; }
  });
  setCardsLoading(false); // clears loading + re-applies the active tab filter
}

// Compact device chips for the header; full battery/sync detail on hover.
// ─── Recent activities (Fitness tab) ───────────────────────────────────────
function renderActivities() {
  if (!activities.length) { els.activitiesPanel.innerHTML = ""; }
  else {
    els.activitiesPanel.innerHTML = `<div class="panel-head"><h2>Recent activities</h2></div>` +
      activities.slice(0, 8).map((a) => {
        const dist = a.distanceMm ? `${(a.distanceMm / 1e6).toFixed(2)} km` : "";
        const meta = [clock(a.startTime, a.offset), `${Math.round(a.durationMin)} min`, dist].filter(Boolean).join(" · ");
        const stat = a.calories ? `<b>${Math.round(a.calories)}</b><span>cal</span>`
          : a.azm ? `<b>${a.azm}</b><span>AZM</span>` : "";
        return `<div class="act-row"><span class="act-icon">🏃</span>
          <div class="act-main"><div class="act-name">${a.name}</div>
            <div class="act-meta">${dayLabel(a.startTime)} · ${meta}</div></div>
          <div class="act-stat">${stat}</div></div>`;
      }).join("");
  }
  applyTab(activeTab);
}

function dayLabel(iso) {
  if (!iso) return "";
  const day = new Date(iso); day.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today - day) / 86400000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function demoActivities() {
  const base = Date.now() - 86400000;
  return [
    { name: "Walk", startTime: new Date(base + 19.6 * 3600000).toISOString(), offset: "0s", durationMin: 12, distanceMm: 610000, calories: 48, azm: 0 },
    { name: "Walk", startTime: new Date(base + 13.6 * 3600000).toISOString(), offset: "0s", durationMin: 20, distanceMm: 1370000, calories: 96, azm: 2 },
    { name: "Run", startTime: new Date(base + 12.9 * 3600000).toISOString(), offset: "0s", durationMin: 18, distanceMm: 1170000, calories: 142, azm: 4 },
  ];
}

// Render the sleep summary (score + duration graph) and the "Last night" detail,
// then let applyTab gate their visibility.
function updateSleepPanel() {
  if (latestSleep) renderSleepDetail(els.sleepDetail, latestSleep);
  else { els.sleepDetail.hidden = true; els.sleepDetail.innerHTML = ""; }
  renderSleepSummary();
  applyTab(activeTab);
}

// Top-of-tab sleep summary: two Fitbit-style cards — Sleep Score (with line
// chart + quality bands) and Sleep Duration (clean orange line chart).
function renderSleepSummary() {
  const series = seriesByKey.sleep;
  if (!latestSleep && !series) { els.sleepSummary.hidden = true; els.sleepSummary.innerHTML = ""; return; }

  const score = latestSleep ? sleepScore(latestSleep) : null;
  // Latest hours: prefer the series last value, fall back to the parsed sleep session.
  const latestHours = series
    ? series[series.length - 1]?.value / 60
    : (score ? score.hours : 0);
  const goalMet = latestHours >= 8;
  const levelLabels = { good: "Good", ok: "Fair", low: "Poor" };

  // ── Sleep Score card ──
  const scoreChartHTML = sleepScores
    ? `<div class="sc-chart"><canvas id="ss-score-chart"></canvas></div>`
    : `<div class="sc-chart sc-chart-empty"><span class="muted">Sync a few more nights for score trend</span></div>`;
  const scoreHTML = score
    ? `<div class="sleep-card">
        <div class="sc-top-row">
          <div class="sc-label">Sleep score</div>
          <div class="sc-pill sc-${score.level}">${levelLabels[score.level]}</div>
        </div>
        <div class="sc-big-num">${score.score}</div>
        ${scoreChartHTML}
      </div>`
    : "";

  // ── Sleep Duration card (always rendered once we have any sleep data) ──
  const sleepMetric = METRICS.find((m) => m.key === "sleep");
  const durGuide = evaluateGuideline(sleepMetric, latestHours);
  const guideHTML = durGuide
    ? `<div class="sc-guide sc-guide-${durGuide.level}">${durGuide.message}<span class="sc-guide-src"> · <a href="${durGuide.source.url}" target="_blank" rel="noopener">${durGuide.source.name}</a></span></div>`
    : "";
  const durChart = series
    ? `<div class="sc-chart"><canvas id="ss-dur-chart"></canvas></div>`
    : `<div class="sc-chart sc-chart-empty"><span class="muted">No trend data yet — sync a few more nights</span></div>`;
  const durHTML = `<div class="sleep-card">
      <div class="sc-top-row">
        <div class="sc-label">Sleep duration</div>
        <div class="sc-pill ${goalMet ? "sc-good" : "sc-low"}">${goalMet ? "Goal met" : "Goal not met"}</div>
      </div>
      <div class="sc-big-num">${fmtHours(latestHours)}</div>
      ${durChart}
      ${guideHTML}
    </div>`;

  els.sleepSummary.innerHTML = scoreHTML + durHTML;

  // Draw the charts after the canvases are in the DOM.
  if (sleepScores && score) drawSleepScoreChart($("ss-score-chart"), sleepScores);
  if (series) drawSleepDurationChart($("ss-dur-chart"), series);
}

function fmtHours(h) {
  const hrs = Math.floor(h);
  const mins = Math.round((h - hrs) * 60);
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

// Plausible demo sleep scores (0–100) for the score trend chart.
function demoSleepScores(days) {
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(Date.now() - (days - 1 - i) * 86400000).toISOString().slice(0, 10);
    const score = 70 + Math.round(Math.sin(i * 1.5 + 1) * 18); // 52–88 range
    return { day, value: score };
  });
}

function renderDevices(list) {
  els.devices.innerHTML = list.map((d) =>
    `<span class="device" title="${d.sub}"><span class="d-icon">${d.icon || "⌚"}</span><span class="d-name">${d.name}</span></span>`
  ).join("");
}

/* ─── Drill-down modal ──────────────────────────────────────────────────────*/
function openModal(key) {
  const m = METRICS.find((x) => x.key === key);
  const series = seriesByKey[key];
  if (!m || !series) return;

  els.modal.style.setProperty("--card-accent", m.accent);
  els.modal.style.setProperty("--card-tint", m.tint);
  els.modalIcon.textContent = m.icon;
  els.modalTitle.textContent = fullName(m);
  const latest = series[series.length - 1]?.value ?? 0;
  els.modalValue.innerHTML = `${m.fmt(latest)}<span class="unit">${m.unit}</span>`;

  const values = series.map((d) => scaled(m, d.value));
  const nonZero = values.filter((v) => v > 0);
  const avg = nonZero.length ? nonZero.reduce((a, b) => a + b, 0) / nonZero.length : 0;
  els.modalSub.textContent = `${lastDays}-day average: ${avg ? avg.toFixed(m.unit === "" ? 0 : 1) : "—"} ${m.unit}`.trim();

  renderReco(m, avg);
  drawModalChart(els.modalCanvas, m, series, values);
  els.modal.hidden = false;
}

// Cited, guideline-based recommendation for the metric's period average.
function renderReco(m, avg) {
  const g = evaluateGuideline(m, avg);
  if (!g) { els.modalReco.hidden = true; els.modalReco.innerHTML = ""; return; }
  els.modalReco.hidden = false;
  els.modalReco.innerHTML = `
    <div class="reco-head">
      <span class="reco-badge reco-${g.level}">${g.label}</span>
      <span class="reco-target">Recommended: ${g.target}</span>
    </div>
    <p class="reco-msg">${g.message}</p>
    <p class="reco-src">Source: <a href="${g.source.url}" target="_blank" rel="noopener">${g.source.name}</a>
      · General wellness guidance, not medical advice.</p>`;
}

function closeModal() {
  if (els.modal.hidden) return;
  els.modal.hidden = true;
  destroyModalChart();
}

/* ─── Small UI helpers ──────────────────────────────────────────────────────*/
function enterDashboard({ name, sub }) {
  els.profileRow.hidden = false;
  els.profileName.textContent = name;
  els.profileSub.textContent = sub;
  els.avatar.textContent = (name || "U").trim().charAt(0).toUpperCase();
}

function setStatus(state) {
  const map = {
    idle: ["Not connected", "pill pill-idle"],
    live: ["● Live", "pill pill-live"],
    demo: ["Demo data", "pill pill-demo"],
  };
  const [text, cls] = map[state] || map.idle;
  els.status.textContent = text;
  els.status.className = cls;
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("ghd_theme", next); } catch {}
  els.theme.textContent = next === "dark" ? "☀️" : "🌙";
}

let toastTimer = null;
function toast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (els.toast.hidden = true), 4500);
}
