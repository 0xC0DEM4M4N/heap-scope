require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const express = require('express');
const cors = require('cors');
const https = require('https');
const path = require('path');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');

const app = express();
const PORT = 3001;
const POLAR_BASE = 'https://www.polaraccesslink.com';

// ─── OAuth Configuration ──────────────────────────────────────────────────────
// Get these from Polar's developer portal after registering your app:
// https://admin.polaraccesslink.com/
const POLAR_CLIENT_ID = process.env.POLAR_CLIENT_ID;
const POLAR_CLIENT_SECRET = process.env.POLAR_CLIENT_SECRET;
const REDIRECT_URI = process.env.REDIRECT_URI || 'http://localhost:3001/auth/callback';

app.use(cors({
  origin: 'http://localhost:3001',
  credentials: true,
}));
app.use(express.json());
app.use(cookieParser());

// Simple in-memory session store (use Redis or similar in production)
const sessions = {};

// Serve static assets from public (but not index.html — we handle routes manually)
app.use(express.static(path.join(__dirname, 'public'), { index: false }));

// ─── Helper: forward a request to Polar and return parsed JSON ───────────────
function polarRequest(method, polarPath, token, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(POLAR_BASE + polarPath);
    const opts = {
      hostname: url.hostname,
      path: url.pathname + url.search,
      method,
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/json',
        'Content-Type': 'application/json',
      },
    };

    const req = https.request(opts, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        const statusCode = res.statusCode;
        let parsed;
        try { parsed = data ? JSON.parse(data) : null; } catch { parsed = data; }
        if (statusCode >= 200 && statusCode < 300) {
          resolve({ statusCode, data: parsed });
        } else {
          reject({ statusCode, data: parsed || data });
        }
      });
    });

    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

// ─── Auth middleware ──────────────────────────────────────────────────────────
function requireToken(req, res, next) {
  // Try to get token from Authorization header first (for API calls)
  let token = null;
  const auth = req.headers['authorization'];
  if (auth && auth.startsWith('Bearer ')) {
    token = auth.slice(7);
  }
  
  // Fall back to session cookie (for UI)
  if (!token && req.cookies.polar_session) {
    const session = sessions[req.cookies.polar_session];
    if (session && session.token) {
      token = session.token;
    }
  }
  
  if (!token) {
    return res.status(401).json({ error: 'Missing authentication. Please log in.' });
  }
  req.token = token;
  next();
}

// ─── Routes ──────────────────────────────────────────────────────────────────

// OAuth: Redirect to Polar login
app.get('/auth/login', (req, res) => {
  const state = crypto.randomBytes(16).toString('hex');
  const scope = 'accesslink.readwrite';
  const authUrl = `${POLAR_BASE}/oauth2/authorization?client_id=${POLAR_CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&response_type=code&scope=${scope}&state=${state}`;
  
  // Store state in session to verify in callback
  const sessionId = crypto.randomBytes(16).toString('hex');
  sessions[sessionId] = { state };
  res.cookie('_oauth_session', sessionId, { httpOnly: true, maxAge: 3600000 });
  
  res.redirect(authUrl);
});

// OAuth: Handle callback from Polar
app.get('/auth/callback', async (req, res) => {
  const { code, state, error } = req.query;
  
  if (error) {
    return res.send(`<html><body><h1>Authentication Error</h1><p>${error}</p><a href="/">Back to Dashboard</a></body></html>`);
  }
  
  const sessionId = req.cookies._oauth_session;
  const session = sessionId ? sessions[sessionId] : null;
  
  if (!session || session.state !== state) {
    return res.status(400).send('Invalid state parameter. Session may have expired.');
  }
  
  try {
    // Exchange authorization code for access token
    const tokenResponse = await new Promise((resolve, reject) => {
      const postData = JSON.stringify({
        grant_type: 'authorization_code',
        code,
        client_id: POLAR_CLIENT_ID,
        client_secret: POLAR_CLIENT_SECRET,
        redirect_uri: REDIRECT_URI,
      });
      
      const opts = {
        hostname: 'www.polaraccesslink.com',
        path: '/oauth2/token',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': postData.length,
        },
      };
      
      const req = https.request(opts, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch {
            reject(new Error('Failed to parse token response'));
          }
        });
      });
      
      req.on('error', reject);
      req.write(postData);
      req.end();
    });
    
    if (tokenResponse.error) {
      return res.status(400).send(`<html><body><h1>Token Exchange Failed</h1><p>${tokenResponse.error_description || tokenResponse.error}</p><a href="/">Back to Dashboard</a></body></html>`);
    }
    
    // Store token in session
    const polarSessionId = crypto.randomBytes(16).toString('hex');
    sessions[polarSessionId] = {
      token: tokenResponse.access_token,
      refreshToken: tokenResponse.refresh_token,
      expiresAt: Date.now() + (tokenResponse.expires_in * 1000),
    };
    
    // Set secure session cookie
    res.cookie('polar_session', polarSessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: tokenResponse.expires_in * 1000,
    });
    
    // Clean up OAuth session
    res.clearCookie('_oauth_session');
    
    // Redirect back to dashboard
    res.redirect('/');
  } catch (err) {
    console.error('OAuth error:', err);
    res.status(500).send(`<html><body><h1>Authentication Failed</h1><p>${err.message}</p><a href="/">Back to Dashboard</a></body></html>`);
  }
});

// Check authentication status
app.get('/auth/status', (req, res) => {
  const sessionId = req.cookies.polar_session;
  const session = sessionId ? sessions[sessionId] : null;
  
  if (session && session.token) {
    return res.json({ authenticated: true });
  }
  res.json({ authenticated: false });
});

// Logout
app.post('/auth/logout', (req, res) => {
  const sessionId = req.cookies.polar_session;
  if (sessionId) {
    delete sessions[sessionId];
    res.clearCookie('polar_session');
  }
  res.json({ logged_out: true });
});


app.post('/api/register', requireToken, async (req, res) => {
  const memberId = req.body.memberId || 'polar-dashboard-user';
  try {
    const result = await polarRequest('POST', '/v3/users', req.token, { 'member-id': memberId });
    res.json({ registered: true, ...result.data });
  } catch (err) {
    if (err.statusCode === 409) {
      return res.json({ registered: true, alreadyExists: true });
    }
    res.status(err.statusCode || 500).json({ error: err.data || 'Registration failed' });
  }
});

// Sleep – last 28 days or specific date
app.get('/api/sleep', requireToken, async (req, res) => {
  const { date } = req.query;
  const path = date ? `/v3/users/sleep/${date}` : '/v3/users/sleep';
  try {
    const result = await polarRequest('GET', path, req.token);
    res.json(result.data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.data });
  }
});

// Nightly recharge / HRV
app.get('/api/nightly-recharge', requireToken, async (req, res) => {
  const { date } = req.query;
  const path = date ? `/v3/users/nightly-recharge/${date}` : '/v3/users/nightly-recharge';
  try {
    const result = await polarRequest('GET', path, req.token);
    res.json(result.data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.data });
  }
});

// Continuous heart rate for a date
app.get('/api/heart-rate', requireToken, async (req, res) => {
  const { date } = req.query;
  if (!date) return res.status(400).json({ error: 'date query param required (YYYY-MM-DD)' });
  try {
    const result = await polarRequest('GET', `/v3/users/continuous-heart-rate/${date}`, req.token);
    res.json(result.data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.data });
  }
});

// Activity – specific date or all from last 28 days
// Correct endpoint: GET /v3/users/activities or /v3/users/activities/{date}
app.get('/api/activity', requireToken, async (req, res) => {
  const { date } = req.query;
  if (date) {
    try {
      const result = await polarRequest('GET', `/v3/users/activities/${date}?steps=true`, req.token);
      // Single-date returns one object; wrap in array for consistent shape
      const item = result.data;
      res.json({ activities: item ? [item] : [] });
    } catch (err) {
      // 204 No Content comes through as a rejection with null data
      res.json({ activities: [] });
    }
    return;
  }
  // No date: fetch all from last 28 days in one call
  try {
    const result = await polarRequest('GET', '/v3/users/activities?steps=true', req.token);
    const arr = Array.isArray(result.data) ? result.data : [];
    res.json({ activities: arr });
  } catch (err) {
    res.json({ activities: [] });
  }
});

// Exercises
app.get('/api/exercises', requireToken, async (req, res) => {
  try {
    const result = await polarRequest('GET', '/v3/exercises', req.token);
    res.json(result.data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.data });
  }
});

// Cardio load
app.get('/api/cardio-load', requireToken, async (req, res) => {
  try {
    const result = await polarRequest('GET', '/v3/users/cardio-load/', req.token);
    res.json(result.data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.data });
  }
});

// Landing page at root
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'landing.html'));
});

// Dashboard app
app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Catch-all: return landing page for any unmatched route
app.get('/{*path}', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'landing.html'));
});

app.listen(PORT, () => {
  console.log(`\nPolar Dashboard running → http://localhost:${PORT}\n`);
});