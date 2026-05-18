const https = require('https');
const http = require('http');

http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }

  const options = {
    hostname: 'www.polaraccesslink.com',
    path: req.url,
    method: req.method,
    headers: { ...req.headers, host: 'www.polaraccesslink.com' }
  };

  const proxy = https.request(options, r => {
    res.writeHead(r.statusCode, { ...r.headers, 'Access-Control-Allow-Origin': '*' });
    r.pipe(res);
  });
  req.pipe(proxy);
}).listen(3001, () => console.log('Proxy running on http://localhost:3001'));