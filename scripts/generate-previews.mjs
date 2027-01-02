import { QUICK_MOVES } from '../web/app/quick_moves.js';
import { CLIPS } from '../web/engine/paopao_clips.js';
import { PAOPAO_LIST } from '../web/engine/paopao_catalog.js';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { renderPreviewSheetRGBA } from '../web/engine/preview_sheet.js';
import { PaopaoRig } from '../web/engine/paopao_rig.js';
import { DEG2RAD, restPose } from '../web/engine/paopao_pose.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePNG(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, rowOff + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function writePNG(filePath, width, height, rgba) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, encodePNG(width, height, rgba));
  console.log(`Wrote ${path.relative(ROOT, filePath)} (${width}x${height})`);
}

const args = process.argv.slice(2);
const onlyIcons = args.includes('--icons-only');
const ALL_PAOPAOS = ['dusk', 'shu', 'nian', 'si', 'ling', 'longnian', 'wang'];
const requestedPaopaos = args.filter((a) => ALL_PAOPAOS.includes(a));
const paopaos = requestedPaopaos.length ? requestedPaopaos : ALL_PAOPAOS;
const cellSize = Number(process.env.CELL_SIZE || 240);

if (args.includes('--thumbnails-only')) {
  const width = 160 * (2 + QUICK_MOVES.length);
  const height = 140 * PAOPAO_LIST.length;
  const atlas = Buffer.alloc(width * height * 4);
  for (const [row, paopao] of PAOPAO_LIST.entries()) {
    function draw(col, pose, w, h, yaw, scale, x, y, groundShadow) {
      pose.yaw = yaw * DEG2RAD;
      const rgba = PaopaoRig.renderToRGBA(pose, { paopao, width: w, height: h, scale, groundShadow,
        subpixelX: x - Math.floor(x), subpixelY: y - Math.floor(y) });
      for (let k = 0; k < h; k++) {
        atlas.set(rgba.subarray(k * w * 4, (k + 1) * w * 4), ((row * 140 + k) * width + col * 160) * 4);
      }
    }
    draw(0, restPose(), 104, 104, -24, 1.15, 0, 72 - 104 * 0.69, false);
    draw(1, restPose(), 112, 112, -30, 1.08, 0, 78 - 112 * 0.69, true);
    QUICK_MOVES.forEach((mv, i) => draw(i + 2, CLIPS[mv.id].pose(mv.u, paopao),
      160, 140, -32, 0.96, 0, 100 - 140 * 0.69, true));
  }
  writePNG(path.join(ROOT, 'web/assets/thumbnails.png'), width, height, atlas);
  process.exit(0);
}

if (!onlyIcons) {
  for (const paopao of paopaos) {
    const t0 = Date.now();
    const { width, height, data } = renderPreviewSheetRGBA(paopao, { cellW: cellSize, cellH: cellSize });
    writePNG(path.join(ROOT, 'docs', `preview_${paopao}.png`), width, height, data);
    console.log(`  rendered ${paopao} 12-panel sheet in ${Date.now() - t0}ms`);
  }
}

const iconPose = restPose();
iconPose.yaw = -24 * DEG2RAD;
iconPose.pitch = 0.04;

for (const [name, size] of [
  ['src-tauri/icons/32x32.png', 32],
  ['src-tauri/icons/128x128.png', 128],
  ['src-tauri/icons/128x128@2x.png', 256],
  ['src-tauri/icons/icon.png', 512],
]) {

  const rgba = PaopaoRig.renderToRGBA(iconPose, {
    paopao: 'dusk',
    width: size,
    height: size,
    scale: 1.18,
    cameraElevDeg: 18,
    stickerBorder: true,
    groundShadow: false,
    enableFx: false,
    aa: size <= 256,
  });
  writePNG(path.join(ROOT, name), size, size, rgba);
}
