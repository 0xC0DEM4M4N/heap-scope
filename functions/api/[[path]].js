// ═══════════════════════════════════════════════════════════════════════════════
//  Polar.is API — Cloudflare Pages Function
//  Proxies all /api/* requests to Polar Accesslink API v3
//  ═══════════════════════════════════════════════════════════════════════════════

const POLAR_BASE = 'https://www.polaraccesslink.com';

// ─── Helper: parse cookies from request ──────────────────────────────────────
function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  header.split(';').forEach(c => {
    const [k, v] = c.trim().split('=');
    if (k) cookies[k] = v ? decodeURIComponent(v) : '';
  });
  return cookies;
}

// ─── Helper: set cookie string ───────────────────────────────────────────────
function cookieStr(name, value, opts = {}) {
  let str = `${name}=${encodeURIComponent(value)}`;
  if (opts.httpOnly) str += '; HttpOnly';
  if (opts.secure) str += '; Secure';
  if (opts.sameSite) str += `; SameSite=${opts.sameSite}`;
  if (opts.maxAge) str += `; Max-Age=${Math.round(opts.maxAge / 1000)}`;
  if (opts.path) str += `; Path=${opts.path}`;
  return str;
}

// ─── Helper: forward request to Polar API ────────────────────────────────────
async function polarRequest(method, polarPath, token, body) {
  const url = POLAR_BASE + polarPath;
  const headers = {
    'Authorization': `Bearer ${token}`,
    'Accept': 'application/json',
  };
  if (body && method !== 'GET') {
    headers['Content-Type'] = 'application/json';
  }

  // Debug: log what we're sending
  console.log(`Polar API: ${method} ${url}`);
  console.log(`Token (first 20): ${token?.slice(0, 20)}...`);

  const res = await fetch(url, {
    method,
    headers,
    body: body && method !== 'GET' ? JSON.stringify(body) : undefined,
  });

  // Polar returns HTML on 401 instead of JSON
  const contentType = res.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    data = await res.json().catch(() => null);
  } else {
    const text = await res.text().catch(() => '');
    data = { error: text || `Polar API ${res.status}` };
  }

  if (!res.ok) {
    const errMsg = typeof data?.error === 'string' ? data.error : (typeof data?.message === 'string' ? data.message : JSON.stringify(data?.error || data?.message || data || `Polar API ${res.status}`));
    const err = new Error(errMsg);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

// ─── Auth middleware: resolve token from header or cookie ────────────────────
async function resolveToken(request, env) {
  // 1. Try Authorization header
  const auth = request.headers.get('authorization');
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    console.log(`Resolved token from header (len=${token.length}): ${token.slice(0, 20)}...`);
    return token;
  }

  // 2. Try session cookie
  const cookies = parseCookies(request.headers.get('cookie'));
  const sessionId = cookies.polar_session;
  if (sessionId) {
    const sessionJson = await env.POLAR_SESSIONS.get(sessionId);
    if (sessionJson) {
      const session = JSON.parse(sessionJson);
      return session.token;
    }
  }

  return null;
}

// ─── Main handler ────────────────────────────────────────────────────────────
export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname; // e.g. /api/sleep

  // Debug endpoint: echo back the token we received
  if (path === '/api/echo') {
    const token = await resolveToken(request, env);
    return new Response(JSON.stringify({
      tokenReceived: !!token,
      tokenPrefix: token ? token.slice(0, 20) + '...' : null,
      tokenLength: token ? token.length : 0,
      authHeader: request.headers.get('authorization'),
    }), { headers: { 'Content-Type': 'application/json' } });
  }
  // Map our API paths to Polar's v3 paths
  const pathMap = {
    '/api/register': '/v3/users',
    '/api/user-info': '/v3/users',
    '/api/sleep': '/v3/users/sleep',
    '/api/nightly-recharge': '/v3/users/nightly-recharge',
    '/api/heart-rate': '/v3/users/continuous-heart-rate',
    '/api/activity': '/v3/users/activities',
    '/api/activity-samples': '/v3/users/activities/samples',
    '/api/exercises': '/v3/users/exercise-transactions',
    '/api/cardio-load': '/v3/users/cardio-load',
  };
  let polarPath = pathMap[path] || ('/v3' + path.replace('/api', ''));

  // Handle endpoints that use query-based dates in Polar API v3
  // Polar v3 doesn't support ?from=&to= range queries; it returns last 28 days by default
  if (path === '/api/heart-rate') {
    const dateParam = url.searchParams.get('date');
    if (dateParam) {
      // Polar continuous heart rate expects ?from=YYYY-MM-DD&to=YYYY-MM-DD
      // Polar's 'to' is exclusive, so we set it to the day after 'from'
      const cleanDate = dateParam.includes('-') ? dateParam : `${dateParam.slice(0, 4)}-${dateParam.slice(4, 6)}-${dateParam.slice(6, 8)}`;
      const nextDate = new Date(cleanDate + 'T00:00:00');
      nextDate.setDate(nextDate.getDate() + 1);
      const toDate = nextDate.toISOString().split('T')[0];
      url.searchParams.delete('date');
      url.searchParams.set('from', cleanDate);
      url.searchParams.set('to', toDate);
    }
  }
  // Strip from/to query params for endpoints that don't support them
  if (['/api/sleep', '/api/nightly-recharge', '/api/activity', '/api/activity-samples'].includes(path)) {
    // Polar v3 returns last 28 days by default; from/to are not supported
    url.searchParams.delete('from');
    url.searchParams.delete('to');
  }

  // Resolve token
  const token = await resolveToken(request, env);
  if (!token) {
    return new Response(JSON.stringify({ error: 'Missing authentication. Please log in.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    let body = undefined;
    if (request.method !== 'GET') {
      try { body = await request.json(); } catch { /* no body */ }
    }
    // Convert camelCase to kebab-case for Polar API compatibility
    if (body && body.memberId !== undefined) {
      body = { ...body, 'member-id': body.memberId };
      delete body.memberId;
    }
    // Handle 409 Conflict (already registered) as success
    if (path === '/api/register' && body) {
      try {
        const data = await polarRequest(request.method, polarPath, token, body);
        return new Response(JSON.stringify({ registered: true, ...data }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      } catch (err) {
        if (err.status === 409) {
          return new Response(JSON.stringify({ registered: true, alreadyExists: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        throw err;
      }
    }
    const data = await polarRequest(request.method, polarPath + url.search, token, body);
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (err) {
    const msg = typeof err.message === 'string' ? err.message : JSON.stringify(err.message || err.data || err);
    return new Response(JSON.stringify({ error: msg }), {
      status: err.status || 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
