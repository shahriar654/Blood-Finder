module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET');
    return res.end(JSON.stringify({ message: 'Method not allowed.' }));
  }
  res.statusCode = 200;
  return res.end(JSON.stringify({ turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || '' }));
};
