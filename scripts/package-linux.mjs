import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BIN = path.join(ROOT, 'src-tauri', 'target', 'release', 'paopao-cursor');
const DIST = path.join(ROOT, 'dist');
const PKG_VER = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '1.0.0';

if (!fs.existsSync(BIN)) {
  console.error('Release binary missing. Run `cargo build --release` inside src-tauri first.');
  process.exit(1);
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

const portableDir = path.join(DIST, 'PaopaoCursor-linux-x64');
fs.mkdirSync(portableDir, { recursive: true });
fs.copyFileSync(BIN, path.join(portableDir, 'PaopaoCursor'));
fs.chmodSync(path.join(portableDir, 'PaopaoCursor'), 0o755);
fs.cpSync(path.join(ROOT, 'linux-bridge'), path.join(portableDir, 'linux-bridge'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'README.md'), path.join(portableDir, 'README.md'));
fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(portableDir, 'LICENSE'));

const tarOut = path.join(DIST, 'PaopaoCursor-linux-x64-portable.tar.gz');
execFileSync('tar', ['-czf', tarOut, '-C', DIST, 'PaopaoCursor-linux-x64']);
fs.rmSync(portableDir, { recursive: true, force: true });

const debRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'paopao-deb-'));
fs.chmodSync(debRoot, 0o755);
fs.mkdirSync(path.join(debRoot, 'DEBIAN'), { recursive: true, mode: 0o755 });
fs.chmodSync(path.join(debRoot, 'DEBIAN'), 0o755);
fs.mkdirSync(path.join(debRoot, 'usr', 'bin'), { recursive: true, mode: 0o755 });
fs.mkdirSync(path.join(debRoot, 'usr', 'share', 'applications'), { recursive: true, mode: 0o755 });
fs.mkdirSync(path.join(debRoot, 'usr', 'share', 'icons', 'hicolor', '128x128', 'apps'), { recursive: true, mode: 0o755 });
fs.mkdirSync(path.join(debRoot, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps'), { recursive: true, mode: 0o755 });
fs.mkdirSync(path.join(debRoot, 'usr', 'share', 'paopao-cursor'), { recursive: true, mode: 0o755 });

fs.copyFileSync(BIN, path.join(debRoot, 'usr', 'bin', 'paopao-cursor'));
fs.chmodSync(path.join(debRoot, 'usr', 'bin', 'paopao-cursor'), 0o755);
fs.copyFileSync(path.join(ROOT, 'src-tauri', 'icons', '128x128.png'), path.join(debRoot, 'usr', 'share', 'icons', 'hicolor', '128x128', 'apps', 'paopao-cursor.png'));
fs.copyFileSync(path.join(ROOT, 'src-tauri', 'icons', 'icon.png'), path.join(debRoot, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps', 'paopao-cursor.png'));
fs.cpSync(path.join(ROOT, 'linux-bridge'), path.join(debRoot, 'usr', 'share', 'paopao-cursor', 'linux-bridge'), { recursive: true });

fs.writeFileSync(path.join(debRoot, 'usr', 'share', 'applications', 'paopao-cursor.desktop'), `[Desktop Entry]
Name=Paopao Cursor
Comment=Paopao Cursor
Exec=/usr/bin/paopao-cursor
Icon=paopao-cursor
Terminal=false
Type=Application
Categories=Utility;
`);

const binKb = Math.ceil(fs.statSync(BIN).size / 1024);
fs.writeFileSync(path.join(debRoot, 'DEBIAN', 'control'), `Package: paopao-cursor
Version: ${PKG_VER}
Section: utils
Priority: optional
Architecture: amd64
Installed-Size: ${binKb + 256}
Depends: libgtk-3-0, libwebkit2gtk-4.1-0 | libwebkit2gtk-4.0-37, libayatana-appindicator3-1 | libappindicator3-1
Maintainer: 0dusk0
Description: Paopao Cursor
`);
fs.chmodSync(path.join(debRoot, 'DEBIAN', 'control'), 0o644);

const debOut = path.join(DIST, 'PaopaoCursor-linux-x64.deb');
execFileSync('dpkg-deb', ['--build', '--root-owner-group', debRoot, debOut]);
fs.rmSync(debRoot, { recursive: true, force: true });

const sha = execFileSync('sha256sum', ['PaopaoCursor-linux-x64-portable.tar.gz', 'PaopaoCursor-linux-x64.deb'], { cwd: DIST, encoding: 'utf8' });
fs.writeFileSync(path.join(DIST, 'SHA256SUMS.txt'), sha);
console.log(sha.trim());
