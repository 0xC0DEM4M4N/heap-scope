// ═══════════════════════════════════════════════════════════════════════════════
//  Polar.is Auth — Cloudflare Pages Function
//  OAuth2 login, callback, status, logout
//  ═══════════════════════════════════════════════════════════════════════════════

const POLAR_AUTH_URL = 'https://flow.polar.com/oauth2/authorization';
const POLAR_TOKEN_URL = 'https://polarremote.com/v2/oauth2/token';

// ─── Helper: parse cookies ───────────────────────────────────────────────────
function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  header.split(';').forEach((c) => {
    const [k, v] = c.trim().split('=');
    if (k) cookies[k] = v ? decodeURIComponent(v) : '';
  });
  return cookies;
}

function cookieStr(name, value, opts = {}) {
  let str = `${name}=${encodeURIComponent(value)}`;
  if (opts.httpOnly) str += '; HttpOnly';
  if (opts.secure) str += '; Secure';
  if (opts.sameSite) str += `; SameSite=${opts.sameSite}`;
  if (opts.maxAge) str += `; Max-Age=${Math.round(opts.maxAge / 1000)}`;
  if (opts.path) str += `; Path=${opts.path}`;
  return str;
}

// Helper: determine if request is from localhost (dev) — used to adjust cookie secure flag
function isLocalhost(request) {
  const url = new URL(request.url);
  return url.hostname === 'localhost' || url.hostname === '127.0.0.1';
}

// ─── Helper: base64url encode ────────────────────────────────────────────────
function base64url(buffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// ─── Helper: generate random state ───────────────────────────────────────────
async function randomState() {
  const buf = crypto.getRandomValues(new Uint8Array(32));
  return base64url(buf);
}

// ─── Helper: exchange code for token ─────────────────────────────────────────
async function exchangeCode(code, env) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: env.REDIRECT_URI,
  });

  const auth = btoa(`${env.POLAR_CLIENT_ID}:${env.POLAR_CLIENT_SECRET}`);

  const res = await fetch(POLAR_TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: body.toString(),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Token exchange failed: ${err}`);
  }

  return res.json();
}

// ─── Main handler ────────────────────────────────────────────────────────────
export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const action = url.pathname.replace('/auth/', '');

  // ── /auth/login ───────────────────────────────────────────────────────────
  if (action === 'login') {
    const state = await randomState();

    // Store state in KV with 10-min TTL
    await env.POLAR_SESSIONS.put(`state:${state}`, '1', { expirationTtl: 600 });

    const redirectUrl = new URL(POLAR_AUTH_URL);
    redirectUrl.searchParams.set('client_id', env.POLAR_CLIENT_ID);
    redirectUrl.searchParams.set('response_type', 'code');
    redirectUrl.searchParams.set('scope', 'accesslink.read_all');
    redirectUrl.searchParams.set('redirect_uri', env.REDIRECT_URI);
    redirectUrl.searchParams.set('state', state);

    return new Response(null, {
      status: 302,
      headers: {
        Location: redirectUrl.toString(),
        'Cache-Control': 'no-store',
      },
    });
  }

  // ── /auth/callback ────────────────────────────────────────────────────────
  if (action === 'callback') {
    try {
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      const error = url.searchParams.get('error');

      if (error) {
        return new Response(`OAuth error: ${error}`, { status: 400 });
      }

      if (!code || !state) {
        return new Response('Missing code or state', { status: 400 });
      }

      // Verify state
      const stateKey = `state:${state}`;
      const stateValid = await env.POLAR_SESSIONS.get(stateKey);
      if (!stateValid) {
        const isDev = isLocalhost(request);
        return new Response(
          `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Auth Error</title>
<style>body{font-family:system-ui,sans-serif;background:#0c0c14;color:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
.card{background:#13131e;border:1px solid rgba(255,255,255,0.07);border-radius:16px;padding:32px;max-width:420px;text-align:center}
h1{margin:0 0 12px;font-size:20px;color:#f87171}
p{margin:0 0 16px;color:rgba(255,255,255,0.55);font-size:14px;line-height:1.5}
.code{background:#1a1a28;padding:12px;border-radius:8px;font-family:monospace;font-size:12px;color:rgba(255,255,255,0.7);text-align:left;overflow-wrap:break-word}
.btn{display:inline-block;margin-top:16px;padding:10px 20px;background:#5DCAA5;color:#0c0c14;text-decoration:none;border-radius:999px;font-size:13px;font-weight:500}
</style></head><body>
<div class="card"><h1>Invalid or expired state</h1>
<p>The OAuth state token is missing or has expired. This usually happens when:</p>
<ul style="text-align:left;color:rgba(255,255,255,0.55);font-size:13px;line-height:1.6;margin-bottom:16px">
<li>The login request took longer than 10 minutes</li>
<li>The dev server was restarted between login and callback</li>
<li>The callback URL doesn't match the server that created the state</li>
</ul>
${isDev ? '<p><strong>Running locally?</strong> Make sure your Polar app redirect URI includes:</p><div class="code">http://localhost:8080/auth/callback</div>' : ''}
<a class="btn" href="/dashboard">Back to Dashboard</a>
</div></body></html>`,
          { status: 403, headers: { 'Content-Type': 'text/html' } }
        );
      }
      await env.POLAR_SESSIONS.delete(stateKey);

      // Exchange code for token
      const tokenData = await exchangeCode(code, env);

      // Create session
      const sessionId = await randomState();
      const session = {
        token: tokenData.access_token,
        user: tokenData.x_user_id || null,
        userId: tokenData.x_user_id || null,
        createdAt: Date.now(),
        gdprConsent: true,
        consentDate: new Date().toISOString(),
      };

      await env.POLAR_SESSIONS.put(sessionId, JSON.stringify(session), {
        expirationTtl: 2592000, // 30 days
      });

      // Also store consent record separately for audit
      const consentKey = `consent:${tokenData.x_user_id || sessionId}`;
      await env.POLAR_SESSIONS.put(
        consentKey,
        JSON.stringify({
          consented: true,
          date: new Date().toISOString(),
          method: 'oauth',
          version: '1.0',
        }),
        { expirationTtl: 31536000 },
      ); // 1 year

      // Create default profile if none exists
      const userId = tokenData.x_user_id;
      if (userId) {
        const profileKey = `profile:${userId}`;
        const existing = await env.POLAR_SESSIONS.get(profileKey);
        if (!existing) {
          await env.POLAR_SESSIONS.put(profileKey, JSON.stringify({
            name: 'Polar User',
            avatar: '🧑',
            colorFrom: '#5DCAA5',
            colorTo: '#1D9E75',
            userId: userId,
            createdAt: new Date().toISOString(),
          }), { expirationTtl: 31536000 });
        }
      }

      // Redirect to dashboard with session cookie
      return new Response(null, {
        status: 302,
        headers: {
          Location: '/dashboard',
          'Set-Cookie': cookieStr('polar_session', sessionId, {
            httpOnly: true,
            secure: !isLocalhost(request),
            sameSite: 'Lax',
            maxAge: 2592000000,
            path: '/',
          }),
          'Cache-Control': 'no-store',
        },
      });
    } catch (err) {
      return new Response(`Auth callback error: ${err.message || err}`, {
        status: 500,
      });
    }
  }

  // ── /auth/status ──────────────────────────────────────────────────────────
  if (action === 'status') {
    const cookies = parseCookies(request.headers.get('cookie'));
    const sessionId = cookies.polar_session;

    if (!sessionId) {
      return new Response(JSON.stringify({ loggedIn: false }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const sessionJson = await env.POLAR_SESSIONS.get(sessionId);
    if (!sessionJson) {
      return new Response(JSON.stringify({ loggedIn: false }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const session = JSON.parse(sessionJson);
    // Fetch profile if available
    let profile = null;
    if (session.user) {
      const profileJson = await env.POLAR_SESSIONS.get(`profile:${session.user}`);
      if (profileJson) profile = JSON.parse(profileJson);
    }
    return new Response(
      JSON.stringify({
        loggedIn: true,
        user: session.user,
        userId: session.user,
        profile,
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }

  // ── /auth/delete-account ────────────────────────────────────────────────
  if (action === 'delete-account') {
    const cookies = parseCookies(request.headers.get('cookie'));
    const sessionId = cookies.polar_session;

    if (sessionId) {
      const sessionJson = await env.POLAR_SESSIONS.get(sessionId);
      if (sessionJson) {
        const session = JSON.parse(sessionJson);
        // Delete consent record
        if (session.user) {
          await env.POLAR_SESSIONS.delete(`consent:${session.user}`);
        }
      }
      await env.POLAR_SESSIONS.delete(sessionId);
    }

    return new Response(JSON.stringify({ deleted: true }), {
      headers: {
        'Content-Type': 'application/json',
        'Set-Cookie': cookieStr('polar_session', '', {
          httpOnly: true,
          secure: !isLocalhost(request),
          sameSite: 'Lax',
          maxAge: 0,
          path: '/',
        }),
      },
    });
  }

  // ── /auth/profile ────────────────────────────────────────────────────────
  if (action === 'profile') {
    const cookies = parseCookies(request.headers.get('cookie'));
    const sessionId = cookies.polar_session;

    if (!sessionId) {
      return new Response(JSON.stringify({ error: 'Not authenticated' }), {
        status: 401, headers: { 'Content-Type': 'application/json' },
      });
    }

    const sessionJson = await env.POLAR_SESSIONS.get(sessionId);
    if (!sessionJson) {
      return new Response(JSON.stringify({ error: 'Session expired' }), {
        status: 401, headers: { 'Content-Type': 'application/json' },
      });
    }

    const session = JSON.parse(sessionJson);
    const userId = session.user;
    if (!userId) {
      return new Response(JSON.stringify({ error: 'No user ID' }), {
        status: 400, headers: { 'Content-Type': 'application/json' },
      });
    }

    const profileKey = `profile:${userId}`;

    if (request.method === 'GET') {
      const profileJson = await env.POLAR_SESSIONS.get(profileKey);
      if (!profileJson) {
        return new Response(JSON.stringify({ name: 'Polar User', avatar: '🧑', userId }), {
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(profileJson, {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (request.method === 'POST') {
      try {
        const body = await request.json();
        const profile = {
          name: (body.name || 'Polar User').trim().slice(0, 50),
          avatar: (body.avatar || '🧑').trim().slice(0, 2),
          colorFrom: (body.colorFrom || '#5DCAA5').trim().slice(0, 7),
          colorTo: (body.colorTo || '#1D9E75').trim().slice(0, 7),
          userId,
          updatedAt: new Date().toISOString(),
        };
        await env.POLAR_SESSIONS.put(profileKey, JSON.stringify(profile), {
          expirationTtl: 31536000,
        });
        return new Response(JSON.stringify(profile), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: 'Invalid profile data' }), {
          status: 400, headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405, headers: { 'Content-Type': 'application/json' },
    });
  }

  // ── /auth/logout ──────────────────────────────────────────────────────────
  if (action === 'logout') {
    const cookies = parseCookies(request.headers.get('cookie'));
    const sessionId = cookies.polar_session;

    if (sessionId) {
      const sessionJson = await env.POLAR_SESSIONS.get(sessionId);
      if (sessionJson) {
        const session = JSON.parse(sessionJson);
        // Delete consent record too
        if (session.user) {
          await env.POLAR_SESSIONS.delete(`consent:${session.user}`);
        }
      }
      await env.POLAR_SESSIONS.delete(sessionId);
    }

    return new Response(JSON.stringify({ loggedIn: false }), {
      headers: {
        'Content-Type': 'application/json',
        'Set-Cookie': cookieStr('polar_session', '', {
          httpOnly: true,
          secure: !isLocalhost(request),
          sameSite: 'Lax',
          maxAge: 0,
          path: '/',
        }),
      },
    });
  }

  return new Response('Not found', { status: 404 });
}
