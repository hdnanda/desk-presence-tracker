/**
 * server.js - Lightweight local server for Desk Presence Tracker PWA
 * PWAs require http://localhost or HTTPS for Service Workers and installability.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const PORT = process.env.PORT || 3000;
const DIR = __dirname;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav'
};

const server = http.createServer((req, res) => {
  // ActivityWatch Reverse Proxy to avoid CORS friction
  if (req.url.startsWith('/api/aw/')) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': '*'
      });
      return res.end();
    }

    const awPath = req.url.replace('/api/aw/', '/api/0/');
    const options = {
      hostname: '127.0.0.1',
      port: 5600,
      path: awPath,
      method: req.method,
      headers: { ...req.headers, host: '127.0.0.1:5600' }
    };

    const proxyReq = http.request(options, (proxyRes) => {
      const responseHeaders = { ...proxyRes.headers };
      responseHeaders['access-control-allow-origin'] = '*';
      responseHeaders['access-control-allow-methods'] = 'GET, POST, OPTIONS';
      responseHeaders['access-control-allow-headers'] = '*';
      res.writeHead(proxyRes.statusCode, responseHeaders);
      proxyRes.pipe(res);
    });

    proxyReq.on('error', (err) => {
      res.writeHead(502, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(JSON.stringify({ error: 'ActivityWatch server unreachable', detail: err.message }));
    });

    req.pipe(proxyReq);
    return;
  }

  let reqPath = req.url.split('?')[0];
  if (reqPath === '/' || reqPath === '') reqPath = '/index.html';

  const filePath = path.join(DIR, reqPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404 Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  // No-cache headers during development to ensure Service Worker updates smoothly
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': 'no-cache'
  });

  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, 'localhost', () => {
  const url = `http://localhost:${PORT}`;
  console.log(`====================================================`);
  console.log(` Desk Presence Tracker PWA is running!`);
  console.log(` URL: ${url}`);
  console.log(` Press Ctrl+C in this window to stop the server.`);
  console.log(`====================================================`);

  // Open default browser on Windows if not running in automated/headless mode
  if (!process.env.NO_OPEN) {
    exec(`start ${url}`);
  }
});
