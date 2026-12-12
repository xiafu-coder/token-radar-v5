const http = require('http');
const fs = require('fs');
const path = require('path');

const port = 3000;

const server = http.createServer((req, res) => {
  let filePath;
  
  // Map requests to the correct directories
  if (req.url === '/' || req.url === '/index.html') {
    filePath = path.join(__dirname, 'dashboard', 'index.html');
  } else if (req.url === '/app.css') {
    filePath = path.join(__dirname, 'dashboard', 'app.css');
  } else if (req.url === '/app.js') {
    filePath = path.join(__dirname, 'dashboard', 'app.js');
  } else if (req.url === '/data.js') {
    filePath = path.join(__dirname, 'out', 'data.js');
  } else {
    filePath = path.join(__dirname, 'dashboard', req.url);
  }
  
  const extname = path.extname(filePath);
  let contentType = 'text/html';
  
  switch (extname) {
    case '.js':
      contentType = 'text/javascript';
      break;
    case '.css':
      contentType = 'text/css';
      break;
    case '.json':
      contentType = 'application/json';
      break;
    case '.png':
      contentType = 'image/png';
      break;
    case '.jpg':
      contentType = 'image/jpg';
      break;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      console.error(`Error reading ${filePath}:`, err.code);
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/html' });
        res.end('<h1>404 Not Found</h1><p>The requested resource was not found.</p>');
      } else {
        res.writeHead(500);
        res.end(`Server Error: ${err.code}`);
      }
    } else {
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    }
  });
});

server.listen(port, () => {
  console.log(`Server running at http://localhost:${port}/`);
});