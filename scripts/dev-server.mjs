import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const USE_DIST = process.argv.includes('--dist');
const WEB_ROOT = path.resolve(__dirname, '..', USE_DIST ? 'dist-web' : 'web');
const PORT = Number(process.env.PORT || 1420);
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const defaultPage = USE_DIST ? '/index.html' : '/dashboard.html';
  let rel = urlPath === '/' ? defaultPage : urlPath;
  const fullPath = path.resolve(WEB_ROOT, '.' + rel);

  if (!fullPath.startsWith(WEB_ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found: ' + rel);
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(fullPath).pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  if (USE_DIST) {
    console.log(`Paopao Cursor deploy preview listening at http://${HOST}:${PORT}/`);
    console.log(`Dashboard available at                   http://${HOST}:${PORT}/dashboard.html`);
  } else {
    console.log(`Paopao Cursor dev server listening at http://${HOST}:${PORT}/dashboard.html`);
    console.log(`Overlay preview available at         http://${HOST}:${PORT}/overlay.html`);
  }
});
