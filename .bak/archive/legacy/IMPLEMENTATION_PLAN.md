# Polar Insight Dashboard — Complete Implementation Plan

## Overview
Build a Cloudflare Worker-powered dashboard that pulls data from the Polar AccessLink API and transforms it into actionable insights — the kind Polar Flow doesn't show you. The system auto-archives data to overcome Polar's 28-day retention limit.

---

## Architecture

```
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────┐
│  Polar Watch    │────▶│  Polar Flow API  │────▶│  Cloudflare     │
│  (Vantage, etc) │     │  (AccessLink v3) │     │  Worker         │
└─────────────────┘     └──────────────────┘     │  + KV (sessions)│
                                                   │  + D1 (archive) │
                                                   └────────┬────────┘
                                                            │
                                                   ┌────────▼────────┐
                                                   │  HTML Dashboard │
                                                   │  (Pages/static) │
                                                   └─────────────────┘
```

---

## Phase 1: Backend (Cloudflare Worker)

### 1.1 Project Structure
```
polar-worker/
├── src/
│   └── index.js          # Main worker entry
├── wrangler.toml         # Config
└── schema.sql            # D1 database schema
```

### 1.2 Dependencies
- None (pure native fetch + Cloudflare APIs)
- `nodejs_compat` flag for crypto.randomUUID

### 1.3 Wrangler Configuration
```toml
name = "polar-insight-api"
main = "src/index.js"
compatibility_date = "2026-05-08"
compatibility_flags = ["nodejs_compat"]

[[kv_namespaces]]
binding = "SESSIONS"
id = "your-kv-namespace-id"

[[d1_databases]]
binding = "DB"
database_name = "polar-archive"
database_id = "your-d1-database-id"

[vars]
POLAR_BASE = "https://www.polaraccesslink.com"
FRONTEND_URL = "https://your-frontend-url.pages.dev"
```

### 1.4 Secrets (set via CLI)
```bash
wrangler secret put POLAR_CLIENT_ID
wrangler secret put POLAR_CLIENT_SECRET
wrangler secret put REDIRECT_URI
```

### 1.5 Database Schema (D1)
```sql
-- schema.sql
CREATE TABLE daily_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    date TEXT NOT NULL,
    sleep_score INTEGER,
    total_sleep INTEGER,
    deep_sleep INTEGER,
    rem_sleep INTEGER,
    light_sleep INTEGER,
    sleep_heart_rate INTEGER,
    hrv_rmssd REAL,
    ans_charge REAL,
    steps INTEGER,
    active_time INTEGER,
    calories INTEGER,
    load_value REAL,
    tolerance REAL,
    cardio_load_status INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, date)
);

CREATE TABLE exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    exercise_id TEXT NOT NULL,
    date TEXT NOT NULL,
    sport TEXT,
    duration INTEGER,
    distance REAL,
    calories INTEGER,
    avg_hr INTEGER,
    max_hr INTEGER,
    avg_speed REAL,
    zones_json TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, exercise_id)
);

CREATE TABLE webhook_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id TEXT NOT NULL,
    event_type TEXT,
    payload TEXT,
    received_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_snapshots_user_date ON daily_snapshots(user_id, date);
CREATE INDEX idx_exercises_user_date ON exercises(user_id, date);
```

### 1.6 Core API Endpoints

#### Auth
| Method | Path | Description |
|--------|------|-------------|
| GET | `/auth/login` | Redirect to Polar OAuth |
| GET | `/auth/callback` | OAuth callback handler |
| GET | `/auth/status` | Check authentication state |
| POST | `/auth/logout` | Clear session |

#### Raw Data (pass-through to Polar)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/sleep?date=YYYY-MM-DD` | Sleep data |
| GET | `/api/nightly-recharge?date=YYYY-MM-DD` | HRV / recovery |
| GET | `/api/heart-rate?date=YYYY-MM-DD` | 24/7 HR samples |
| GET | `/api/activity?date=YYYY-MM-DD` | Daily activity |
| GET | `/api/exercises` | Workout list |
| GET | `/api/cardio-load` | Training load status |
| POST | `/api/register` | Register user with Polar |

#### Insights (aggregated)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/readiness` | Today's readiness score (0-100) |
| GET | `/api/trends?days=28` | Full trend analysis with narrative insights |

#### Webhooks
| Method | Path | Description |
|--------|------|-------------|
| POST | `/webhook/polar` | Receive real-time sync events |

#### Archive
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/archive/sync` | Pull latest data from Polar and store in D1 |
| GET | `/api/archive/range?start=&end=` | Query archived data by date range |

### 1.7 Readiness Algorithm
```
Readiness Score (0-100) =
  Sleep Score × 0.40
  + HRV Ratio × 0.30
  + Load Score × 0.20
  + RHR Ratio × 0.10

Where:
  HRV Ratio = (today's HRV / 7-day baseline) × 100
  Load Score = 85 if productive, 40 if overreaching, 70 if maintaining, 50 if detraining
  RHR Ratio = (baseline RHR / today's RHR) × 100

Status:
  ≥ 80 = green → "Go hard — intervals, long run, push it"
  60-79 = yellow → "Moderate day — steady state, technique work"
  < 60 = red → "Recovery day — easy movement, rest, or active recovery"
```

### 1.8 Insight Engine Logic
1. **HRV Drop Detection**: If today's HRV < 90% of 7-day baseline → flag
2. **Load Exceedance**: If yesterday's load > 120% of tolerance → flag
3. **Sleep Quality**: If sleep score < 60 or deep sleep < 15% → flag
4. **Pattern Detection**: If ≥3 heavy training days preceded poor sleep → suggest moving intense sessions earlier
5. **Recovery Debt**: Cumulative days where load > tolerance

### 1.9 Auto-Archive Strategy
- **Webhook-triggered**: When Polar pushes a new sync event, immediately pull and archive
- **Scheduled fallback**: Cron trigger every 6 hours to pull missing data
- **First-time sync**: On auth, pull last 28 days and backfill D1

---

## Phase 2: Frontend (HTML Dashboard)

### 2.1 Tech Stack
- Vanilla HTML/JS (no framework dependency)
- Chart.js 4.x for all visualisations
- CSS Grid for responsive layout
- Dark theme (matches Polar Flow aesthetic)

### 2.2 Dashboard Sections

#### Top Row: Readiness + Insights
| Component | Description |
|-----------|-------------|
| **Readiness Ring** | Radial gauge (0-100) with colour-coded status |
| **Breakdown Grid** | 4 mini-cards: Sleep, HRV, Load, RHR sub-scores |
| **Insights Panel** | Narrative cards: "Why you feel like crap" + recommendation |

#### Chart Grid (responsive, 2-col desktop, 1-col mobile)
| Chart | Type | Data Source |
|-------|------|-------------|
| **Recovery Debt Timeline** | Stacked bar + line | `/api/trends` → recoveryDebt |
| **Sleep Architecture** | Stacked bar | `/api/trends` → sleepArchitecture |
| **Sleep-Training Correlation** | Scatter plot | `/api/trends` → sleepTrainingCorr |
| **HRV Trend with Baseline** | Line with shaded zone | `/api/trends` → dailyData.hrv |
| **Zone Distribution** | Doughnut + grid | `/api/trends` → zoneDistribution |
| **Fitness Fingerprint** | Radar (2 datasets) | `/api/trends` → fitnessTrend |
| **Circadian Rhythm** | Area line (24h) | `/api/heart-rate` (mocked if unavailable) |
| **Training Load Waterfall** | Bar + cumulative line | `/api/trends` → dailyData.load |

### 2.3 Key Visualisation Details

#### Recovery Debt Timeline
- Green bars = recovery surplus (tolerance > load)
- Red bars = recovery debt (load > tolerance)
- Blue line = tolerance trend
- X-axis: last 30 days

#### Sleep Architecture
- Stacked bars: Deep (blue) / REM (purple) / Light (cyan) / Awake (orange)
- Y-axis: hours
- 28-day view

#### HRV Trend
- HRV line with colour-coded segments (green = above baseline, red = below)
- Shaded "normal zone" (±10% of 7-day baseline)
- Baseline line (dashed grey)

#### Fitness Fingerprint (Radar)
- 6 axes: VO2max, Resting HR, Pace/Speed, Recovery Speed, Sleep Consistency, Training Frequency
- Solid line = last 4 weeks
- Dashed line = previous 4 weeks

### 2.4 Configuration
```javascript
const API_BASE = 'https://polar-insight-api.your-subdomain.workers.dev';
// Set this to your deployed Worker URL
```

---

## Phase 3: Deployment

### 3.1 Prerequisites
1. Polar developer account: https://admin.polaraccesslink.com/
2. Cloudflare account (free tier sufficient)
3. Wrangler CLI installed

### 3.2 Step-by-Step

```bash
# 1. Install Wrangler
npm install -g wrangler
wrangler login

# 2. Create D1 database
wrangler d1 create polar-archive
# Copy database_id into wrangler.toml

# 3. Apply schema
wrangler d1 execute polar-archive --file=./schema.sql

# 4. Create KV namespace
wrangler kv namespace create "SESSIONS"
# Copy id into wrangler.toml

# 5. Set secrets
wrangler secret put POLAR_CLIENT_ID
wrangler secret put POLAR_CLIENT_SECRET
wrangler secret put REDIRECT_URI

# 6. Deploy Worker
wrangler deploy

# 7. Deploy Dashboard (Cloudflare Pages)
# Create Pages project, upload polar-dashboard.html
# Or use: wrangler pages deploy ./ --project-name=polar-dashboard

# 8. Update CORS
# Set FRONTEND_URL in wrangler.toml to your Pages URL
# Redeploy: wrangler deploy
```

### 3.3 Polar App Registration
- Create app at https://admin.polaraccesslink.com/
- Set redirect URI to `https://your-worker.your-subdomain.workers.dev/auth/callback`
- Copy client_id and client_secret to Wrangler secrets

---

## Phase 4: Data Strategy

### 4.1 Polar API Retention Limits
| Data Type | Retention |
|-----------|-----------|
| Exercises | 30 days |
| Activity / Sleep / HRV / HR | 28 days |
| Cardio Load | 28 days |
| Physical Info | No limit |

### 4.2 Archive Strategy
- **New data**: Webhook auto-captures on sync
- **Backfill**: On first auth, pull last 28 days into D1
- **Ongoing**: Cron job every 6 hours pulls any gaps
- **Historical queries**: Dashboard queries D1 for ranges beyond 28 days

### 4.3 D1 Query Patterns
```sql
-- 90-day trend
SELECT date, sleep_score, hrv_rmssd, load_value 
FROM daily_snapshots 
WHERE user_id = ? AND date >= date('now', '-90 days')
ORDER BY date;

-- Weekly averages
SELECT strftime('%Y-%W', date) as week,
       AVG(sleep_score) as avg_sleep,
       AVG(hrv_rmssd) as avg_hrv,
       SUM(load_value) as total_load
FROM daily_snapshots
WHERE user_id = ? AND date >= date('now', '-180 days')
GROUP BY week;
```

---

## Phase 5: Differentiators vs Polar Flow

| Polar Flow | Your Dashboard |
|-----------|---------------|
| Sleep score = single number | **Correlated** with training load, HRV, recovery debt |
| Nightly Recharge buried in menus | **Morning briefing** with readiness ring + recommendation |
| Activity = step bar chart | **Recovery vs activity balance** with debt tracking |
| Workouts = isolated events | **Fitness trajectory** over months (via archive) |
| HR zones = per-workout only | **Weekly distribution** across all activities |
| No "form" concept | **Training stress balance** (load vs tolerance) |
| No sleep stage trends | **Sleep architecture timeline** |
| No narrative insights | **"Why do I feel like crap?"** engine |
| 28-day data only | **Unlimited historical trends** (via D1 archive) |

---

## Phase 6: Future Enhancements

| Feature | Effort | Impact |
|---------|--------|--------|
| Strava integration (overlay training load) | Medium | High |
| PDF/CSV export for coaches | Low | Medium |
| Mobile-optimised layout | Low | High |
| Push notifications (low readiness alert) | Medium | Medium |
| AI narrative generation (GPT-style insights) | Medium | High |
| Social/family sharing (compare readiness) | High | Low |
| Apple Health / Garmin import | High | Medium |

---

## File Checklist

- [ ] `src/index.js` — Worker code (auth + API + insights + archive)
- [ ] `wrangler.toml` — Worker config
- [ ] `schema.sql` — D1 database schema
- [ ] `polar-dashboard.html` — Frontend dashboard
- [ ] `README.md` — Documentation

---

## Key Decisions Made

1. **Vanilla JS over React** — Simpler deployment, no build step, works anywhere
2. **D1 over KV for archive** — SQL queries enable complex aggregations
3. **Chart.js over D3** — Faster to implement, sufficient for all chart types
4. **Worker + Pages separate** — Clean separation of API vs static assets
5. **Webhook + cron dual strategy** — Ensures no data gaps if webhooks fail
