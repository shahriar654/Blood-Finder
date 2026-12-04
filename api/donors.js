module.exports = async (req, res) => {
  try {
    const handleRequest = require('../server');
    const requestUrl = String(req.url || '');
    const query = requestUrl.includes('?') ? requestUrl.slice(requestUrl.indexOf('?')) : '';
    req.url = `/api/donors${query}`;
    return await handleRequest(req, res);
  } catch (error) {
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    const secret = process.env.SUPABASE_SECRET_KEY;
    console.error('Donor API handler failed:', secret ? detail.split(secret).join('[redacted]') : detail);
    if (res.headersSent) return res.end();
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ message: 'The donor service failed inside its serverless function. Check the Vercel function logs.' }));
  }
};
