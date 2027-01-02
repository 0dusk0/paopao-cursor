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

const arch = process.argv.includes('--arch');
const deb = !arch || process.argv.includes('--deb');
const artifacts = [];
const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'paopao-linux-'));
process.on('exit', () => fs.rmSync(staging, { recursive: true, force: true }));
fs.mkdirSync(DIST, { recursive: true });

const portableDir = path.join(staging, 'PaopaoCursor-linux-x64');
fs.mkdirSync(portableDir, { recursive: true });
fs.copyFileSync(BIN, path.join(portableDir, 'PaopaoCursor'));
fs.chmodSync(path.join(portableDir, 'PaopaoCursor'), 0o755);
fs.cpSync(path.join(ROOT, 'linux-bridge'), path.join(portableDir, 'linux-bridge'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'README.md'), path.join(portableDir, 'README.md'));
fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(portableDir, 'LICENSE'));
fs.copyFileSync(path.join(ROOT, 'ASSETS_LICENSE.md'), path.join(portableDir, 'ASSETS_LICENSE.md'));

const tarOut = path.join(DIST, 'PaopaoCursor-linux-x64-portable.tar.gz');
execFileSync('tar', ['-czf', tarOut, '-C', staging, 'PaopaoCursor-linux-x64']);
artifacts.push(path.basename(tarOut));

const pkgRoot = path.join(staging, 'root');
fs.mkdirSync(pkgRoot);
fs.chmodSync(pkgRoot, 0o755);
fs.mkdirSync(path.join(pkgRoot, 'DEBIAN'), { recursive: true, mode: 0o755 });
fs.chmodSync(path.join(pkgRoot, 'DEBIAN'), 0o755);
fs.mkdirSync(path.join(pkgRoot, 'usr', 'bin'), { recursive: true, mode: 0o755 });
fs.mkdirSync(path.join(pkgRoot, 'usr', 'share', 'applications'), { recursive: true, mode: 0o755 });
fs.mkdirSync(path.join(pkgRoot, 'usr', 'share', 'icons', 'hicolor', '128x128', 'apps'), { recursive: true, mode: 0o755 });
fs.mkdirSync(path.join(pkgRoot, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps'), { recursive: true, mode: 0o755 });
fs.mkdirSync(path.join(pkgRoot, 'usr', 'share', 'paopao-cursor'), { recursive: true, mode: 0o755 });

fs.copyFileSync(BIN, path.join(pkgRoot, 'usr', 'bin', 'paopao-cursor'));
fs.chmodSync(path.join(pkgRoot, 'usr', 'bin', 'paopao-cursor'), 0o755);
fs.copyFileSync(path.join(ROOT, 'src-tauri', 'icons', '128x128.png'), path.join(pkgRoot, 'usr', 'share', 'icons', 'hicolor', '128x128', 'apps', 'paopao-cursor.png'));
fs.copyFileSync(path.join(ROOT, 'src-tauri', 'icons', 'icon.png'), path.join(pkgRoot, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps', 'paopao-cursor.png'));
fs.cpSync(path.join(ROOT, 'linux-bridge'), path.join(pkgRoot, 'usr', 'share', 'paopao-cursor', 'linux-bridge'), { recursive: true });

fs.writeFileSync(path.join(pkgRoot, 'usr', 'share', 'applications', 'paopao-cursor.desktop'), `[Desktop Entry]
Name=Paopao Cursor
Comment=Paopao Cursor
Exec=/usr/bin/paopao-cursor
Icon=paopao-cursor
Terminal=false
Type=Application
Categories=Utility;
`);

fs.mkdirSync(path.join(pkgRoot, 'usr/share/licenses/paopao-cursor'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(pkgRoot, 'usr/share/licenses/paopao-cursor/LICENSE'));
fs.copyFileSync(path.join(ROOT, 'ASSETS_LICENSE.md'), path.join(pkgRoot, 'usr/share/licenses/paopao-cursor/ASSETS_LICENSE.md'));

if (arch) {
  execFileSync('tar', ['-cf', path.join(staging, 'payload.tar'), '-C', pkgRoot, 'usr']);
  const hash = execFileSync('sha256sum', ['payload.tar'], {cwd: staging, encoding: 'utf8'}).split(' ')[0];
  fs.writeFileSync(path.join(staging, 'PKGBUILD'), `pkgname=paopao-cursor
pkgver=${PKG_VER}
pkgrel=1
pkgdesc='Desktop cursor companion with a native Hyprland overlay'
arch=('x86_64')
url='https://github.com/0dusk0/paopao-cursor'
license=('GPL-3.0-only' 'custom:ASSETS_LICENSE')
depends=('gtk3' 'webkit2gtk-4.1' 'gtk-layer-shell' 'dbus' 'libayatana-appindicator')
options=('!strip' '!debug')
source=('payload.tar')
sha256sums=('${hash}')

package() {
  cp -a usr "$pkgdir/"
}
`);
  execFileSync('makepkg', ['--nodeps', '--force'], {
    cwd: staging, stdio: 'inherit',
    env: { ...process.env, PKGDEST: DIST, PKGEXT: '.pkg.tar.zst', BUILDDIR: staging, SRCDEST: staging },
  });
  artifacts.push(`paopao-cursor-${PKG_VER}-1-x86_64.pkg.tar.zst`);
}

if (deb) {
  const binKb = Math.ceil(fs.statSync(BIN).size / 1024);
  fs.writeFileSync(path.join(pkgRoot, 'DEBIAN', 'control'), `Package: paopao-cursor
Version: ${PKG_VER}
Section: utils
Priority: optional
Architecture: amd64
Installed-Size: ${binKb + 256}
Depends: libgtk-3-0, libwebkit2gtk-4.1-0, libayatana-appindicator3-1 | libappindicator3-1
Recommends: libgtk-layer-shell0
Maintainer: 0dusk0
Description: Paopao Cursor
`);
  fs.chmodSync(path.join(pkgRoot, 'DEBIAN', 'control'), 0o644);

  const debOut = path.join(DIST, 'PaopaoCursor-linux-x64.deb');
  execFileSync('dpkg-deb', ['--build', '--root-owner-group', pkgRoot, debOut]);
  artifacts.push(path.basename(debOut));
}

const sha = execFileSync('sha256sum', artifacts, { cwd: DIST, encoding: 'utf8' });
fs.writeFileSync(path.join(DIST, 'SHA256SUMS.txt'), sha);
console.log(sha.trim());
