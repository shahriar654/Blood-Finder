const http = require('http');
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

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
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
    if (!result.success || result.action !== expectedAction) {
      return { status: 403, message: 'Human verification failed. Please try again.' };
    }
    return null;
  } catch {
    console.error('Turnstile Siteverify request failed.');
    return { status: 503, message: 'Human verification is temporarily unavailable. Please try again shortly.' };
  }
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
    const donor = await readBody(req);
    if (['name', 'phone', 'bloodGroup', 'district'].some(key => !String(donor[key] || '').trim())) {
      return json(res, 400, { message: 'Please complete all required fields.' });
    }
    const verificationError = await verifyTurnstile(donor.turnstileToken, 'donor_registration');
    if (verificationError) return json(res, verificationError.status, { message: verificationError.message });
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
    const request = await readBody(req);
    if (['patientArea', 'bloodGroup', 'hospital', 'contact'].some(key => !String(request[key] || '').trim())) {
      return json(res, 400, { message: 'Please complete all required fields.' });
    }
    const verificationError = await verifyTurnstile(request.turnstileToken, 'urgent_request');
    if (verificationError) return json(res, verificationError.status, { message: verificationError.message });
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
