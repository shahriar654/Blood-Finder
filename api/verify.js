module.exports = async (req, res) => {
  try {
    const handleRequest = require('../server');
    const requestUrl = String(req.url || '');
    const query = requestUrl.includes('?') ? requestUrl.slice(requestUrl.indexOf('?')) : '';
    req.url = `/api/verify${query}`;
    return await handleRequest(req, res);
  } catch {
    console.error('Entry verification handler failed before completing the request.');
    if (res.headersSent) return res.end();
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ message: 'The verification service could not start. Please try again later.' }));
  }
};
