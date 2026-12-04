const handleRequest = require('../server');

module.exports = async (req, res) => {
  try {
    const requestUrl = String(req.url || '');
    const query = requestUrl.includes('?') ? requestUrl.slice(requestUrl.indexOf('?')) : '';
    req.url = `/api/donors${query}`;
    return await handleRequest(req, res);
  } catch {
    console.error('Donor API handler failed before completing the request.');
    if (res.headersSent) return res.end();
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ message: 'The donor service could not process the request. Please try again later.' }));
  }
};
