import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(ROOT, 'web');
const DEPLOY_DIR = path.join(ROOT, 'deploy');
const OUT_DIR = path.join(ROOT, 'dist-web');

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

fs.cpSync(WEB_DIR, OUT_DIR, { recursive: true });
fs.cpSync(DEPLOY_DIR, OUT_DIR, { recursive: true });

// Add a back-to-demo pill in the deployed dashboard without touching web/ (used by Tauri).
const dashPath = path.join(OUT_DIR, 'dashboard.html');
if (fs.existsSync(dashPath)) {
  const html = fs.readFileSync(dashPath, 'utf8');
  const marker = '<button type="button" class="pill-btn" id="btn-sheet">';
  const backLink = '<a class="pill-btn" href="./" style="display:inline-flex;align-items:center;text-decoration:none">← 快速体验</a>\n    ';
  if (html.includes(marker) && !html.includes('href="./"')) {
    fs.writeFileSync(dashPath, html.replace(marker, backLink + marker), 'utf8');
  }
}

let files = 0;
let bytes = 0;
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else {
      files += 1;
      bytes += fs.statSync(full).size;
    }
  }
}
walk(OUT_DIR);

console.log(`Built dist-web/ (${files} files, ${(bytes / 1024 / 1024).toFixed(2)} MB)`);
