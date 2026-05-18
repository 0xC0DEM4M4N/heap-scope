# Polar Insight Dashboard

A Cloudflare Worker-powered dashboard that pulls data from the Polar AccessLink API and transforms it into actionable insights — the kind Polar Flow doesn't show you.

## What Makes This Different from Polar Flow

| Polar Flow | This Dashboard |
|-----------|----------------|
| Sleep score as a single number | Sleep score correlated with training load, HRV, and recovery debt |
| Nightly Recharge buried in menus | Morning readiness ring with personalised recommendation |
| Activity as a step bar chart | Recovery vs activity balance with debt tracking |
| Workouts as isolated events | Fitness trajectory with VO2max, resting HR, and pace trends |
| Heart rate zones per-workout only | Weekly zone distribution across all activities |
| No "form" or "freshness" concept | Training stress balance (load vs tolerance over time) |
| No sleep stage trends | Sleep architecture timeline (deep/REM/light/awake stacked) |

## Architecture

```
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────┐
│  Polar Watch    │────▶│  Polar Flow API  │────▶│  Cloudflare     │
│  (Vantage, etc) │     │  (AccessLink v3) │     │  Worker         │
└─────────────────┘     └──────────────────┘     │  + KV Storage   │
                                                  └────────┬────────┘
                                                           │
                                                  ┌────────▼────────┐
                                                  │  HTML Dashboard │
                                                  │  (Pages/static) │
                                                  └─────────────────┘
```

## Setup

### 1. Register Polar API App
1. Go to https://admin.polaraccesslink.com/
2. Create a new app
3. Note your `client_id` and `client_secret`
4. Set redirect URI to `https://your-worker.your-subdomain.workers.dev/auth/callback`

### 2. Deploy the Worker

```bash
# Install Wrangler
npm install -g wrangler

# Login to Cloudflare
wrangler login

# Create KV namespace for sessions
wrangler kv namespace create "SESSIONS"
# Copy the ID into wrangler.toml

# Set secrets
wrangler secret put POLAR_CLIENT_ID
wrangler secret put POLAR_CLIENT_SECRET
wrangler secret put REDIRECT_URI

# Deploy
wrangler deploy
```

### 3. Host the Dashboard

Option A: Cloudflare Pages (recommended)
```bash
# Create a Pages project and upload polar-dashboard.html
# Or use Wrangler:
wrangler pages deploy ./ --project-name=polar-dashboard
```

Option B: Any static host
Upload `polar-dashboard.html` and set `API_BASE` to your Worker URL.

## API Endpoints

### Auth
- `GET /auth/login` — Redirect to Polar OAuth
- `GET /auth/callback` — OAuth callback handler
- `GET /auth/status` — Check if authenticated
- `POST /auth/logout` — Clear session

### Data
- `GET /api/sleep?date=YYYY-MM-DD` — Sleep data
- `GET /api/nightly-recharge?date=YYYY-MM-DD` — HRV / recovery
- `GET /api/heart-rate?date=YYYY-MM-DD` — 24/7 HR samples
- `GET /api/activity?date=YYYY-MM-DD` — Daily activity
- `GET /api/exercises` — Workout list
- `GET /api/cardio-load` — Training load status

### Insights (NEW)
- `GET /api/readiness` — Today's readiness score (0-100) with breakdown
- `GET /api/trends?days=28` — Aggregated trends with analysis engine
- `POST /webhook/polar` — Real-time data push from Polar

## Data Retention

Polar only keeps recent data in the API:
- Exercises: 30 days
- Activity/Sleep/HRV: 28 days
- Physical info: No limit

**Important**: If you want historical trends, export data regularly or store it in your own database (D1, etc).

## The Insight Engine

The `/api/trends` endpoint runs several analyses:

1. **Readiness Score** — Weighted composite of sleep (40%), HRV (30%), load (20%), RHR (10%)
2. **Recovery Debt** — When training load exceeds tolerance over multiple days
3. **Sleep-Training Correlation** — Identifies if heavy training predicts poor sleep
4. **HRV Baseline Deviation** — Flags >10% drops below 7-day average
5. **Zone Distribution** — Weekly time-in-zone breakdown
6. **Fitness Fingerprint** — 4-week radar comparing current vs previous period

## Customisation

### Adding New Visualisations

The dashboard uses Chart.js. Add a new chart card to the HTML:

```html
<div class="chart-card">
  <h3>Your New Chart</h3>
  <div class="chart-wrapper">
    <canvas id="newChart"></canvas>
  </div>
</div>
```

Then add a render function in the script section:

```javascript
function renderNewChart(data) {
  const ctx = document.getElementById('newChart').getContext('2d');
  new Chart(ctx, { ... });
}
```

### Changing the Readiness Weights

Edit `calculateReadiness()` in the Worker:

```javascript
const readiness = Math.round(
  sleepScore * 0.40 +    // Change these weights
  hrvScore * 0.30 +
  loadScore * 0.20 +
  rhrScore * 0.10
);
```

## Tech Stack

- **Backend**: Cloudflare Workers (V8 isolates, edge-deployed)
- **Storage**: Workers KV (sessions, webhook events)
- **Frontend**: Vanilla HTML/JS + Chart.js
- **API**: Polar AccessLink v3

## License

MIT
