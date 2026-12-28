# PhoneFarm

Run the app and its API locally with Node.js 22 or later:

```sh
npm install
npm run dev
```

Open http://localhost:3000. The API and frontend are served together.

## GitHub Pages

After merging the Pages workflow, select **GitHub Actions** as the Pages source in repository settings and run the workflow. Pages serves only the interface, not the PhoneFarm server. To use devices, scraping, and live analytics, run the server separately and enter its base URL in **Bridge**.

For cross-origin access, start the server with `PHONEFARM_ALLOWED_ORIGIN` set to comma-separated exact origins allowed to call `/api/*`, for example:

```sh
PHONEFARM_ALLOWED_ORIGIN=https://domaintechhub.github.io,http://localhost:5173 npm run dev
```

When building the GitHub Pages frontend, set `VITE_API_BASE` to your Render backend URL (or enter the Render URL inside **Bridge** settings in the app).

Only allow an origin you trust: anyone using that frontend can control the server's devices and API. A remotely hosted backend should use HTTPS and appropriate network access controls; the server does not provide authentication.

## How real data flows

- **Real visits & GA4 hits** come only from **real browsers** (for example, your local desktop PhoneFarm launching isolated real Chromium phones) visiting `https://www.thirdplacecoffee.online` with consent accepted.
- **Simulated devices** in this hosted web dashboard are preview viewports labeled **Simulated** and do **not** send real GA4 traffic or Search Console clicks.
- **This hosted dashboard** (GitHub Pages frontend → Render Node backend) uses a read-only Google Cloud service account to fetch and display real GA4 and Search Console numbers. The device registry is persisted to SQLite (`PHONEFARM_DB_PATH`, defaulting to `./data/phonefarm.db`), which resets on free-tier ephemeral Render redeploys unless attached to a persistent disk.

## Google Analytics 4 & Search Console (Read-Only API)

The **Analytics** and **Search Console** panels read real, read-only data from Google via server-side endpoints in `server.ts`. No Google credentials are ever exposed to the browser, and these endpoints never fabricate visits, clicks, or impressions.

### Environment variables (Render Dashboard & server)

Set these on the **backend server only** (never as `VITE_*` client variables). All three Google secret/property keys are declared with `sync: false` in `render.yaml`:

- `GOOGLE_SERVICE_ACCOUNT_JSON` — Full Google Cloud service account JSON key (raw JSON or base64-encoded). Recommended for Render.
- `GOOGLE_APPLICATION_CREDENTIALS` — Alternative path to a service account JSON key file on disk (fallback when `GOOGLE_SERVICE_ACCOUNT_JSON` is unset).
- `GA4_PROPERTY_ID` — **Numeric** GA4 Property ID (digits only, e.g. `123456789`). Do **not** use the `G-MDJCEGSXER` Measurement ID. Find it in Google Analytics → **Admin → Property settings → Property details**.
- `GSC_SITE_URL` — Exact verified Search Console property identifier, either a URL-prefix property (`https://www.thirdplacecoffee.online/`) or a domain property (`sc-domain:thirdplacecoffee.online`).
- `PHONEFARM_ALLOWED_ORIGIN` — Comma-separated allowed frontend origins (defaults to `https://domaintechhub.github.io,http://localhost:5173` in `render.yaml`).

### One-time Google Cloud & property setup

1. In Google Cloud Console, enable both APIs:
   - **Google Analytics Data API**
   - **Google Search Console API**
2. Create a **Service Account** and download a JSON key.
3. Add the service account's `client_email` to both properties (read-only access):
   - **GA4:** Admin → Property access management → add as **Viewer**.
   - **Search Console:** Settings → Users and permissions → add as **Restricted user**.
4. Set `GOOGLE_SERVICE_ACCOUNT_JSON`, `GA4_PROPERTY_ID`, and `GSC_SITE_URL` in Render Dashboard and redeploy.

### Server endpoints & caching

- `GET /api/google/status` — Safe connection status (no secrets): `configured`, `ga4Configured`, `gscConfigured`, `missingEnvVars[]`, `validationErrors[]`, `ga4PropertyId`, `gscSiteUrl`, `serviceAccountEmail`, and `lastError` per endpoint.
- `GET /api/google/ga4/realtime` — GA4 Data API `runRealtimeReport` (`activeUsers`, `screenPageViews`, `eventCount`; broken down by `country` and `unifiedScreenName`). Cached for **20s**.
- `GET /api/google/ga4/report` — GA4 Data API `runReport` for the last 28 days (`activeUsers`, `sessions`, `screenPageViews`, `eventCount`, daily trend, top countries and top pages). Cached for **60s**.
- `GET /api/google/gsc/performance?rowLimit=100` — Search Console API `searchAnalytics.query` for the last 3 months (`query`, `page`, `country`, `device`, `rowLimit` up to `100`, plus exact totals for clicks, impressions, CTR, and average position). Cached for **60s**.
- `GET /api/devices` (alias of `GET /api/sessions`) — Returns the real server device registry (no invented counts).

If credentials or property env vars are missing or invalid, endpoints return HTTP **503** with a JSON reason, hint, and `missingEnvVars` list — and the UI displays the **Connect Google to see live data** setup checklist instead of fake zeros.

### Data latency notes

- **GA4 Realtime** only reflects activity from the **last 30 minutes**.
- **Google Search Console** data typically **lags 1–3 days** and is never realtime.
- These panels are strictly read-only and cannot create clicks or inflate counts.

### Verification

```sh
curl -i http://localhost:3000/api/google/status
curl -i http://localhost:3000/api/google/ga4/realtime
curl -i http://localhost:3000/api/google/ga4/report
curl -i "http://localhost:3000/api/google/gsc/performance?rowLimit=100"
curl -i http://localhost:3000/api/devices
```

Run the pure mapper, status, CORS, and validator unit tests (no credentials required):

```sh
npx tsx scripts/test-google-mappers.ts
```

When credentials are configured on Render, compare totals against:
- `https://analytics.google.com` (Realtime last 30 min & Reports last 28 days)
- `https://search.google.com/search-console` (Performance → Search results → Last 3 months, Web)


