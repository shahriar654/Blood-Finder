const handleRequest = require('../server');

module.exports = (req, res) => {
  const requestUrl = String(req.url || '');
  const query = requestUrl.includes('?') ? requestUrl.slice(requestUrl.indexOf('?')) : '';
  req.url = `/api/donors${query}`;
  return handleRequest(req, res);
};
