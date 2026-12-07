const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

function loadEnvironment() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([^#=]+?)\s*=\s*(.*?)\s*$/);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}

loadEnvironment();
const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const supabaseSecret = process.env.SUPABASE_SECRET_KEY;
const donorColumns = 'id,name,phone,blood_group,district,subdistrict,last_donation,available,created_at';
const requestColumns = 'id,patient_area,blood_group,hospital,contact,status,created_at';
const VERIFICATION_COOKIE = 'bloodlink_verified';
const VERIFICATION_SESSION_SECONDS = 4 * 60 * 60;

function json(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  let parsedBody;
  try {
    parsedBody = req.body;
  } catch {
    return Promise.reject(new Error('Invalid JSON'));
  }
  if (parsedBody !== undefined) {
    if (parsedBody && typeof parsedBody === 'object' && !Buffer.isBuffer(parsedBody)) {
      return Promise.resolve(parsedBody);
    }
    if (parsedBody === null) return Promise.resolve({});
    const raw = Buffer.isBuffer(parsedBody) ? parsedBody.toString('utf8') : String(parsedBody);
    try {
      return Promise.resolve(JSON.parse(raw || '{}'));
    } catch {
      return Promise.reject(new Error('Invalid JSON'));
    }
  }
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(body || '{}'));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
  });
}

async function db(endpoint, options = {}) {
  const response = await fetch(`${supabaseUrl}/rest/v1/${endpoint}`, {
    ...options,
    headers: {
      apikey: supabaseSecret,
      Authorization: `Bearer ${supabaseSecret}`,
      ...options.headers
    }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || body.hint || 'Supabase request failed.');
  return body;
}

async function verifyTurnstile(token, expectedAction) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return { status: 503, message: 'Human verification is not configured. Add TURNSTILE_SECRET_KEY to the server environment.' };
  if (typeof token !== 'string' || !token.trim() || token.length > 2048) {
    return { status: 400, message: 'Please complete the human-verification check and try again.' };
  }

  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, response: token.trim() })
    });
    if (!response.ok) throw new Error('Siteverify returned an unsuccessful response.');
    const result = await response.json();
    const errorCodes = Array.isArray(result['error-codes']) ? result['error-codes'] : [];
    if (errorCodes.includes('invalid-input-secret') || errorCodes.includes('missing-input-secret')) {
      console.error('Turnstile rejected the configured server secret:', errorCodes.join(', '));
      return { status: 503, message: 'Human verification is misconfigured. Check that TURNSTILE_SECRET_KEY belongs to the same Cloudflare widget as TURNSTILE_SITE_KEY and is set for this Vercel environment, then redeploy.' };
    }
    if (!result.success || result.action !== expectedAction) {
      if (errorCodes.length) console.warn('Turnstile validation rejected a token:', errorCodes.join(', '));
      return { status: 403, message: 'Human verification failed. Please try again.' };
    }
    return null;
  } catch {
    console.error('Turnstile Siteverify request failed.');
    return { status: 503, message: 'Human verification is temporarily unavailable. Please try again shortly.' };
  }
}

function hasSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  const host = String(req.headers.host || '').split(',')[0].trim().toLowerCase();
  try {
    const parsedOrigin = new URL(origin);
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    const expectedProto = forwardedProto || (process.env.VERCEL === '1' ? 'https' : '');
    return parsedOrigin.host.toLowerCase() === host && (!expectedProto || parsedOrigin.protocol === `${expectedProto}:`);
  } catch {
    return false;
  }
}

function getVerificationCookie(req) {
  const prefix = `${VERIFICATION_COOKIE}=`;
  const cookies = String(req.headers.cookie || '').split(';');
  const match = cookies.map(cookie => cookie.trim()).find(cookie => cookie.startsWith(prefix));
  return match ? match.slice(prefix.length) : '';
}

function hasValidVerificationSession(req) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return false;
  const value = getVerificationCookie(req);
  const [expiryText, signature, extra] = value.split('.');
  if (!/^\d+$/.test(expiryText || '') || !signature || extra !== undefined) return false;
  const expiry = Number(expiryText);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(expiry) || expiry <= now || expiry > now + VERIFICATION_SESSION_SECONDS) return false;
  try {
    const expected = crypto.createHmac('sha256', secret).update(expiryText).digest();
    const supplied = Buffer.from(signature, 'base64url');
    return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  } catch {
    return false;
  }
}

function createVerificationCookie(req) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return null;
  const expiryText = String(Math.floor(Date.now() / 1000) + VERIFICATION_SESSION_SECONDS);
  const signature = crypto.createHmac('sha256', secret).update(expiryText).digest('base64url');
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const secure = forwardedProto === 'https' || process.env.VERCEL === '1';
  return `${VERIFICATION_COOKIE}=${expiryText}.${signature}; Max-Age=${VERIFICATION_SESSION_SECONDS}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
}

async function verification(req, res) {
  if (req.method === 'GET') {
    return json(res, 200, { verified: hasValidVerificationSession(req) }, { 'Cache-Control': 'no-store' });
  }
  if (req.method !== 'POST') return json(res, 405, { message: 'Method not allowed.' }, { Allow: 'GET, POST' });
  if (!hasSameOrigin(req)) return json(res, 403, { message: 'Verification must be completed from this website.' });

  const body = await readBody(req);
  const verificationError = await verifyTurnstile(body.turnstileToken, 'platform_entry');
  if (verificationError) return json(res, verificationError.status, { message: verificationError.message }, { 'Cache-Control': 'no-store' });

  const cookie = createVerificationCookie(req);
  if (!cookie) return json(res, 503, { message: 'Could not create a verification session. Please try again.' });
  return json(res, 200, { verified: true }, { 'Cache-Control': 'no-store', 'Set-Cookie': cookie });
}

function mapDonor(row) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    bloodGroup: row.blood_group,
    district: row.district,
    subdistrict: row.subdistrict || '',
    lastDonation: row.last_donation || '',
    available: row.available
  };
}

function mapRequest(row) {
  return {
    id: row.id,
    patientArea: row.patient_area,
    bloodGroup: row.blood_group,
    hospital: row.hospital,
    contact: row.contact,
    status: row.status,
    createdAt: row.created_at
  };
}

async function donors(req, res, url) {
  if (req.method === 'GET') {
    const params = new URLSearchParams({
      select: donorColumns,
      available: 'eq.true',
      order: 'created_at.desc'
    });
    if (url.searchParams.get('bloodGroup')) params.set('blood_group', `eq.${url.searchParams.get('bloodGroup')}`);
    if (url.searchParams.get('district')) params.set('district', `eq.${url.searchParams.get('district')}`);
    if (url.searchParams.get('subdistrict')) params.set('subdistrict', `eq.${url.searchParams.get('subdistrict')}`);
    return json(res, 200, (await db(`donors?${params}`)).map(mapDonor));
  }

  if (req.method === 'POST') {
    if (!hasSameOrigin(req)) return json(res, 403, { message: 'This submission must come from this website.' });
    if (!hasValidVerificationSession(req)) return json(res, 403, { message: 'Your verification session is missing or expired. Reload the page to verify, then submit again.' });
    const donor = await readBody(req);
    if (['name', 'phone', 'bloodGroup', 'district'].some(key => !String(donor[key] || '').trim())) {
      return json(res, 400, { message: 'Please complete all required fields.' });
    }
    const records = await db('donors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({
        name: donor.name.trim(),
        phone: donor.phone.trim(),
        blood_group: donor.bloodGroup,
        district: donor.district,
        subdistrict: donor.subdistrict || null,
        last_donation: donor.lastDonation || null,
        available: true
      })
    });
    return json(res, 201, mapDonor(records[0]));
  }

  return json(res, 405, { message: 'Method not allowed.' });
}

async function requests(req, res) {
  if (req.method === 'GET') {
    const params = new URLSearchParams({
      select: requestColumns,
      status: 'eq.open',
      order: 'created_at.desc'
    });
    return json(res, 200, (await db(`requests?${params}`)).map(mapRequest));
  }

  if (req.method === 'POST') {
    if (!hasSameOrigin(req)) return json(res, 403, { message: 'This submission must come from this website.' });
    if (!hasValidVerificationSession(req)) return json(res, 403, { message: 'Your verification session is missing or expired. Reload the page to verify, then submit again.' });
    const request = await readBody(req);
    if (['patientArea', 'bloodGroup', 'hospital', 'contact'].some(key => !String(request[key] || '').trim())) {
      return json(res, 400, { message: 'Please complete all required fields.' });
    }
    const records = await db('requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({
        patient_area: request.patientArea.trim(),
        blood_group: request.bloodGroup,
        hospital: request.hospital.trim(),
        contact: request.contact.trim(),
        status: 'open'
      })
    });
    return json(res, 201, mapRequest(records[0]));
  }

  return json(res, 405, { message: 'Method not allowed.' });
}

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/api/config') {
    if (req.method !== 'GET') return json(res, 405, { message: 'Method not allowed.' });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || '' }));
  }
  if (url.pathname === '/api/verify') {
    try {
      return await verification(req, res);
    } catch {
      return json(res, 400, { message: 'The verification request could not be processed. Please try again.' }, { 'Cache-Control': 'no-store' });
    }
  }
  if (url.pathname === '/api/donors' || url.pathname === '/api/requests') {
    if (!supabaseUrl || !supabaseSecret) {
      return json(res, 500, { message: 'Supabase is not configured. Add SUPABASE_URL and SUPABASE_SECRET_KEY to the server environment.' });
    }
    try {
      return url.pathname === '/api/donors'
        ? await donors(req, res, url)
        : await requests(req, res);
    } catch (error) {
      console.error('Supabase error:', error.message);
      return json(res, 502, { message: 'Unable to reach the database. Please try again.' });
    }
  }

  const requested = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const filePath = path.resolve(PUBLIC_DIR, `.${path.sep}${requested}`);
  const relativePath = path.relative(PUBLIC_DIR, filePath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const types = {
      '.html': 'text/html',
      '.css': 'text/css',
      '.js': 'application/javascript',
      '.svg': 'image/svg+xml'
    };
    res.writeHead(200, {
      'Content-Type': `${types[path.extname(filePath)] || 'application/octet-stream'}; charset=utf-8`
    });
    res.end(content);
  });
}

module.exports = handleRequest;

if (require.main === module) {
  http.createServer(handleRequest).listen(PORT, () => console.log(`Blood Finder running at http://localhost:${PORT}`));
}
