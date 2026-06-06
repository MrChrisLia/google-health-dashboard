// ───────────────────────────────────────────────────────────────────────────
// Google Health API — frontend configuration
//
// 1. Paste your OAuth 2.0 Web Client ID below (see README.md → "Setup").
// 2. While CLIENT_ID is empty, the app runs in DEMO MODE with sample data so
//    you can see the UI immediately.
// ───────────────────────────────────────────────────────────────────────────

window.HEALTH_CONFIG = {
  // From Google Cloud Console → Credentials → OAuth 2.0 Client IDs (Web).
  // Looks like: 1234567890-abcdefg.apps.googleusercontent.com
  CLIENT_ID: "652987548190-fj238q689rji3bhgbdklvhas5j79ilug.apps.googleusercontent.com",

  // Base URL for the Google Health REST API.
  API_BASE: "https://health.googleapis.com/v4",

  // OAuth scopes. These are the read scopes for the data this dashboard shows.
  // IMPORTANT: confirm the exact scope strings on the Cloud Console
  // "Data access" screen (search "Google Health API") and adjust if needed.
  SCOPES: [
    "https://www.googleapis.com/auth/googlehealth.profile.readonly",
    "https://www.googleapis.com/auth/googlehealth.settings.readonly",
    "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
    "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly",
    "https://www.googleapis.com/auth/googlehealth.sleep.readonly",
    "https://www.googleapis.com/auth/googlehealth.nutrition.readonly",
    "https://www.googleapis.com/auth/googlehealth.location.readonly",
  ].join(" "),
};
