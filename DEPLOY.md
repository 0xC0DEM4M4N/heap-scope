# Polar.is — Cloudflare Pages

## Local Development

```bash
# No longer needed — project root is now the app root
npm install

# Create .dev.vars with your Polar client secret:
echo "POLAR_CLIENT_SECRET=your_secret_here" > .dev.vars

# Run local dev server (serves at http://localhost:8788)
npx wrangler pages dev . --kv POLAR_SESSIONS --port 8788
```

The local dev server will:
- Serve static files from the current directory
- Run Functions in `functions/` directory
- Use a local KV store (persisted to `.wrangler/state/`)
- Hot-reload on file changes

**Note:** For OAuth to work locally, add `http://localhost:8788/auth/callback` as a redirect URI in your Polar app settings at https://admin.polaraccesslink.com.

## Deploy to Production

### Prerequisites
- Cloudflare account
- Wrangler CLI installed: `npm install -g wrangler`
- Logged in: `wrangler login`

### Step 1: Create KV Namespace
```bash
wrangler kv:namespace create "POLAR_SESSIONS"
```
Copy the returned namespace ID and update `wrangler.toml`:
```toml
[[kv_namespaces]]
binding = "POLAR_SESSIONS"
id = "your_namespace_id_here"
```

### Step 2: Set Secret
```bash
wrangler secret put POLAR_CLIENT_SECRET
# Paste your Polar client secret when prompted
```

### Step 3: Update Variables
Edit `wrangler.toml` and set:
- `POLAR_CLIENT_ID` — your Polar OAuth client ID
- `REDIRECT_URI` — must match Polar app settings (e.g. `https://polaris-6hn.pages.dev/auth/callback`)

### Step 4: Deploy
```bash
npx wrangler pages deploy . --project-name=polaris --branch=main
```

### Step 5: Update Polar App Redirect URI
Go to https://admin.polaraccesslink.com and add your production callback URL:
```
https://polaris-6hn.pages.dev/auth/callback
```

## File Structure
```

├── index.html              → Landing page (served at /)
├── dashboard.html          → Dashboard app (served at /dashboard)
├── functions/
│   ├── api/[[path]].js     → API proxy (/api/*)
│   └── auth/[[path]].js    → OAuth flow (/auth/*)
├── _headers                → HTTP headers config
├── wrangler.toml           → Wrangler config
├── .dev.vars               → Local secrets (gitignored)
├── .gitignore
├── package.json
└── DEPLOY.md               → This file
```
