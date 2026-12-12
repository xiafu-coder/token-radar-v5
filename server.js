// Dev server: serves out/ as the web root so the dashboard's ../data.js
// reference resolves exactly like it does in the grader's /output layout.
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, 'out');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/' ) p = '/dashboard/index.html';
  const file = path.join(root, p);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
}).listen(3111, '127.0.0.1', () => console.log('serving out/ on http://127.0.0.1:3111/dashboard/index.html'));
