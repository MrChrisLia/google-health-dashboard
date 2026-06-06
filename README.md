# Health Dashboard — Google Health API frontend

A pure frontend website (no backend, no build step) that connects to the
**Google Health API** (`health.googleapis.com/v4`, the successor to the Fitbit
Web API) and shows your steps, heart rate, calories, distance, active minutes,
and sleep.

It uses **Google Identity Services** to do OAuth 2.0 entirely in the browser —
no client secret, no server.

## Run it

It's static files, but OAuth needs a real `http(s)://` origin (not `file://`):

```bash
cd "Google Health"
python3 -m http.server 5173
# open http://localhost:5173
```

Out of the box it runs in **demo mode** with sample data so you can see the UI
right away. To pull *your* data, do the setup below.

## Setup (≈5 minutes)

1. **Create / pick a Google Cloud project** → https://console.cloud.google.com/
2. **Enable the API**: APIs & Services → Library → search **"Google Health API"**
   → Enable. (Direct: https://console.cloud.google.com/apis/library/health.googleapis.com)
3. **Configure consent screen**: APIs & Services → OAuth consent screen.
   - User type: External. Add yourself under **Test users** while in testing.
   - Under **Data access / Scopes**, add the Google Health read scopes
     (activity & fitness, health metrics, sleep, etc).
4. **Create credentials**: APIs & Services → Credentials → **Create credentials**
   → **OAuth client ID** → Application type **Web application**.
   - **Authorized JavaScript origins**: add `http://localhost:5173`
     (and your production origin later).
   - Copy the **Client ID** (looks like `…-….apps.googleusercontent.com`).
5. **Paste it** into [`config.js`](config.js) → `CLIENT_ID`.
6. Reload the page → click **Connect Google Health** → approve → your data loads.

## Notes & caveats

- **Scopes**: the exact scope strings are confirmed on the Cloud Console "Data
  access" screen. The defaults in `config.js` are the read scopes for the data
  this dashboard shows — adjust them there if the console lists different
  strings. A metric showing `n/a` usually means its scope wasn't granted.
- **Browser-only token flow**: this uses the OAuth *implicit/token* flow, which
  yields a short-lived access token and **no refresh token**. That's correct for
  a frontend-only app — you re-click Connect when the token expires. If you need
  long-lived/offline access, add a small backend to do the auth-code exchange
  (`POST https://oauth2.googleapis.com/token`) and keep the client secret server-side.
- **Data shapes**: `app.js` defensively parses data point values
  (`extractValue`) because bundles nest values differently. If a metric reads
  wrong, check the response in DevTools → Network and tweak that function.

## Files

| File | Purpose |
|------|---------|
| `index.html` | Markup + CDN scripts (Google Identity Services, Chart.js) |
| `config.js`  | Your `CLIENT_ID`, API base URL, OAuth scopes |
| `app.js`     | OAuth flow, API calls, aggregation, rendering, demo data |
| `styles.css` | Dark dashboard theme |
