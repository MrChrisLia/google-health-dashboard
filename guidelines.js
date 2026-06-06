// ───────────────────────────────────────────────────────────────────────────
// Evidence-based reference guidance per metric, drawn from public health
// authorities. Each entry compares the user's period-average (in display units)
// to a published range and returns a short recommendation + the source.
//
// IMPORTANT: this is general wellness information from population guidelines —
// NOT medical advice or diagnosis. Individual targets vary; users should
// consult a healthcare professional for personal guidance.
// ───────────────────────────────────────────────────────────────────────────

// Each guideline: target text, source {name,url}, and assess(value) → [level, msg]
// where level is "good" | "ok" | "low" (drives the badge colour).
const GUIDELINES = {
  steps: {
    target: "7,000–10,000 steps/day",
    source: { name: "WHO – Physical activity", url: "https://www.who.int/news-room/fact-sheets/detail/physical-activity" },
    assess: (v) =>
      v >= 7000 ? ["good", "In the range linked to substantially lower mortality risk."]
      : v >= 5000 ? ["ok", "Close — a 15–20 minute walk would get you to ~7,000."]
      : ["low", "Try to build up gradually toward 7,000+ steps a day."],
  },
  active: {
    target: "≥150 min/week (~21+ min/day) moderate activity",
    source: { name: "WHO – Physical activity guidelines (2020)", url: "https://www.who.int/news-room/fact-sheets/detail/physical-activity" },
    assess: (v) =>
      v >= 21 ? ["good", "Meets the WHO weekly moderate-activity target."]
      : v >= 10 ? ["ok", "Over halfway to the WHO target — add a brisk walk."]
      : ["low", "Aim for at least 150 active minutes per week."],
  },
  azm: {
    target: "≥150 Active Zone Min/week (~22/day)",
    source: { name: "American Heart Association", url: "https://www.heart.org/en/healthy-living/fitness/fitness-basics/aha-recs-for-physical-activity-in-adults" },
    assess: (v) =>
      v >= 22 ? ["good", "Meets the AHA moderate-intensity recommendation."]
      : v >= 11 ? ["ok", "About halfway to the AHA weekly target."]
      : ["low", "Work toward 150 Active Zone Minutes per week."],
  },
  sleep: {
    target: "7–9 hours/night (adults)",
    source: { name: "CDC – Sleep & sleep disorders", url: "https://www.cdc.gov/sleep/about/index.html" },
    assess: (v) =>
      v >= 7 && v <= 9 ? ["good", "Within the recommended range for adults."]
      : v > 9 ? ["ok", "Slightly above typical needs — usually fine if you feel rested."]
      : v >= 6 ? ["ok", "A little under the 7-hour minimum."]
      : ["low", "Below the recommended minimum — aim for 7+ hours."],
  },
  rhr: {
    target: "60–100 bpm (lower often = fitter)",
    source: { name: "American Heart Association", url: "https://www.heart.org/en/health-topics/high-blood-pressure/the-facts-about-high-blood-pressure/all-about-heart-rate-pulse" },
    assess: (v) =>
      v < 60 ? ["good", "Low resting rate — common in well-conditioned people (if you feel well)."]
      : v <= 80 ? ["good", "Within the healthy resting range."]
      : v <= 100 ? ["ok", "Upper end of normal — regular cardio can help lower it."]
      : ["low", "Above the typical resting range; consider discussing with a clinician."],
  },
  spo2: {
    target: "95–100%",
    source: { name: "Cleveland Clinic – Blood oxygen level", url: "https://my.clevelandclinic.org/health/diagnostics/22447-blood-oxygen-level" },
    assess: (v) =>
      v >= 95 ? ["good", "Within the normal range."]
      : v >= 92 ? ["ok", "Slightly low — worth monitoring."]
      : ["low", "Below normal; if persistent or symptomatic, seek medical advice."],
  },
  respiratory: {
    target: "12–20 breaths/min (resting, adults)",
    source: { name: "Johns Hopkins Medicine – Vital signs", url: "https://www.hopkinsmedicine.org/health/conditions-and-diseases/vital-signs-body-temperature-pulse-rate-respiration-rate-blood-pressure" },
    assess: (v) =>
      v >= 12 && v <= 20 ? ["good", "Within the normal resting range."]
      : ["ok", "Outside the typical 12–20 range — context matters (activity, sleep stage)."],
  },
  temp: {
    target: "≈36.1–37.2 °C",
    source: { name: "Mayo Clinic", url: "https://www.mayoclinic.org/first-aid/first-aid-fever/basics/art-20056685" },
    assess: (v) =>
      v >= 36.1 && v <= 37.2 ? ["good", "Within the normal range."]
      : v > 37.2 ? ["ok", "Slightly elevated."]
      : ["ok", "Slightly below typical."],
  },
};

const LEVEL_LABEL = { good: "On target", ok: "Heads up", low: "Needs attention" };

// Returns a recommendation object for a metric+value, or null if no guideline.
export function evaluateGuideline(metric, value) {
  const g = GUIDELINES[metric.key];
  if (!g || !Number.isFinite(value) || value <= 0) return null;
  const [level, message] = g.assess(value);
  return { level, label: LEVEL_LABEL[level], target: g.target, message, source: g.source };
}
