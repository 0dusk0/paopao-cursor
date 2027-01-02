import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import { DEG2RAD, TAU, lerpPose, smoothstep, restPose } from '../web/engine/paopao_pose.js';
import {
  evalIdle, evalWalkPhase, evalRun, evalHappyHop, evalClickBounce,
  evalScrollRoll, evalLongStretch, evalShock, evalSleep,
} from '../web/engine/paopao_clips.js';
import { PaopaoRig } from '../web/engine/paopao_rig.js';
import { hexToRgb01 } from '../web/engine/paopao_catalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function buildNineGridFrame(paopao, u) {
  const isDusk = paopao === 'dusk';
  const isNian = paopao === 'nian' || paopao === 'longnian';
  const isSi   = paopao === 'si';
  const isLing = paopao === 'ling';
  const isWang = paopao === 'wang';

  const turn = restPose();
  turn.yaw = (paopao === 'longnian' ? -72 : -34) * DEG2RAD + u * TAU;
  const b1 = Math.sin(u * TAU);
  turn.squashY = 1.0 + 0.032 * b1;
  turn.stretchXZ = 1.0 - 0.018 * b1;
  turn.tailWag = 0.22 * Math.sin(u * TAU * 2.0);
  turn.tailLift = 0.08 + 0.05 * b1;
  turn.charmSwingX = 0.14 + 0.09 * Math.sin(u * TAU * 2.0 - 0.5);
  turn.charmSwingZ = 0.10 * Math.cos(u * TAU * 2.0);
  turn.charmTwist = 0.12 * Math.sin(u * TAU);
  turn.beadJiggle = 0.012 * Math.max(0, b1);
  if (isSi) turn.blush = 0.42;

  const idlePeriod = isSi ? (TAU / 2.15) : isNian ? (TAU / 2.5) : isDusk ? (TAU / 1.9) : isWang ? (TAU / 1.85) : isLing ? (TAU / 2.0) : (TAU / 2.2);
  const eyeBlink = 1.0 - Math.exp(-Math.pow((u - 0.46) / 0.045, 2));
  let idle = evalIdle(u * idlePeriod, eyeBlink, paopao);
  if (u > 0.80) {
    const idleWrap = evalIdle((u - 1.0) * idlePeriod, eyeBlink, paopao);
    idle = lerpPose(idle, idleWrap, smoothstep(0.80, 1.0, u));
  }
  idle.yaw = -24 * DEG2RAD + 0.10 * Math.sin(u * TAU);
  idle.lookX = 0.045 * Math.sin(u * TAU);
  idle.lookY = 0.018 * Math.sin(u * TAU * 2.0);

  const walk = evalWalkPhase(u * TAU * 2.0, u * 1.6, 0.72, 1.0, paopao);
  walk.yaw = (paopao === 'longnian' ? -68 : -48) * DEG2RAD;

  const run = evalRun(u * 1.6, paopao, u * TAU * 4.0);
  run.yaw = -56 * DEG2RAD;
  run.fxPhase = u * (isNian ? (1.0 / 2.4) : (isDusk || isWang) ? (1.0 / 2.1) : isSi ? (1.0 / 2.5) : isLing ? (1.0 / 2.2) : 0.45) * 2.0;

  const hopFreq = isSi ? 8.6 : isNian ? 7.8 : (isDusk || isWang) ? 6.4 : 6.8;
  const happy = evalHappyHop(u * (TAU * 2.0 / hopFreq), paopao);
  happy.yaw = -34 * DEG2RAD;
  happy.fxPhase = u * (1.0 / 0.75);

  const act = u < 0.5
    ? evalClickBounce(u * 2.0, u * 1.6, paopao)
    : evalScrollRoll((u - 0.5) * 2.0, 1, u * 1.6, paopao);
  act.yaw = -32 * DEG2RAD;

  const longP = evalLongStretch(u, u * 2.8, paopao);
  longP.yaw = -28 * DEG2RAD;

  const shock = evalShock(u, u * 1.5, paopao);
  shock.yaw = -28 * DEG2RAD;

  const sleepFreq = isNian ? 1.35 : (isDusk || isWang) ? 1.30 : isLing ? 1.25 : 1.45;
  const sleep = evalSleep(u * (TAU / sleepFreq), paopao);
  sleep.yaw = (isDusk ? -36 : -32) * DEG2RAD;
  sleep.fxPhase = u * (1.0 / 0.42);

  return [
    { pose: turn,  scale: 1.0 },
    { pose: idle,  scale: 1.0 },
    { pose: walk,  scale: 1.0 },
    { pose: run,   scale: 0.94 },
    { pose: happy, scale: 0.98 },
    { pose: act,   scale: 1.0 },
    { pose: longP, scale: 1.0 },
    { pose: shock, scale: 1.0 },
    { pose: sleep, scale: isDusk ? 0.90 : 1.0 },
  ];
}

function renderGridFrameRGBA(paopao, u, cellSize) {
  const cols = 3, rows = 3;
  const W = cols * cellSize;
  const H = rows * cellSize;
  const out = new Uint8ClampedArray(W * H * 4);
  const cellBuf = new Uint8ClampedArray(cellSize * cellSize * 4);
  const bgEven = hexToRgb01('#EDF0F4');
  const bgOdd  = hexToRgb01('#E5E9EF');
  const panels = buildNineGridFrame(paopao, u);

  for (let idx = 0; idx < 9; idx++) {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const panel = panels[idx];
    PaopaoRig.renderToRGBA(panel.pose, {
      paopao,
      width: cellSize,
      height: cellSize,
      scale: panel.scale,
      cameraElevDeg: paopao === 'longnian' ? 10 : 20,
      bgClearOpaque: true,
      bgColor: ((col + row) % 2 === 0) ? bgEven : bgOdd,
      stickerBorder: true,
      groundShadow: true,
      enableFx: true,
      aa: true,
    }, cellBuf);

    for (let y = 0; y < cellSize; y++) {
      const dstOff = ((row * cellSize + y) * W + col * cellSize) * 4;
      const srcOff = y * cellSize * 4;
      out.set(cellBuf.subarray(srcOff, srcOff + cellSize * 4), dstOff);
    }
  }

  const lr = 214, lg = 220, lb = 228;
  for (let c = 1; c < cols; c++) {
    const x = c * cellSize;
    for (let y = 0; y < H; y++) {
      const off = (y * W + x) * 4;
      out[off] = lr; out[off + 1] = lg; out[off + 2] = lb; out[off + 3] = 255;
    }
  }
  for (let r = 1; r < rows; r++) {
    const y = r * cellSize;
    for (let x = 0; x < W; x++) {
      const off = (y * W + x) * 4;
      out[off] = lr; out[off + 1] = lg; out[off + 2] = lb; out[off + 3] = 255;
    }
  }
  return out;
}

function encodeGifWithFfmpeg(frames, width, height, fps, outPath) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const ff = spawn('ffmpeg', [
      '-hide_banner', '-loglevel', 'error',
      '-f', 'rawvideo',
      '-pix_fmt', 'rgba',
      '-s', `${width}x${height}`,
      '-r', String(fps),
      '-i', 'pipe:0',
      '-vf', 'split[s0][s1];[s0]palettegen=max_colors=256:stats_mode=full:reserve_transparent=0[p];[s1][p]paletteuse=dither=sierra2_4a',
      '-loop', '0',
      '-y', outPath,
    ]);
    let stderr = '';
    ff.stderr.on('data', (d) => (stderr += d.toString()));
    ff.on('error', reject);
    ff.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${stderr}`));
    });
    for (const buf of frames) {
      ff.stdin.write(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength));
    }
    ff.stdin.end();
  });
}

if (!isMainThread) {
  const { paopao, frameIndices, totalFrames, cellSize } = workerData;
  const results = [];
  for (const idx of frameIndices) {
    const rgba = renderGridFrameRGBA(paopao, idx / totalFrames, cellSize);
    results.push({ idx, buffer: rgba.buffer });
  }
  parentPort.postMessage(results, results.map((r) => r.buffer));
} else {
  const args = process.argv.slice(2);
  const ALL_PAOPAOS = ['dusk', 'shu', 'nian', 'si', 'ling', 'longnian', 'wang'];
  const requested = args.filter((a) => ALL_PAOPAOS.includes(a));
  const paopaos = requested.length ? requested : ALL_PAOPAOS;
  const cellSize = Number(process.env.GIF_CELL || 180);
  const totalFrames = Number(process.env.GIF_FRAMES || 40);
  const fps = Number(process.env.GIF_FPS || 25);
  const numWorkers = Math.min(totalFrames, Math.max(1, Math.min(os.cpus().length, 8)));

  const renderPaopaoGif = async (paopao) => {
    const t0 = Date.now();
    const buckets = Array.from({ length: numWorkers }, () => []);
    for (let i = 0; i < totalFrames; i++) buckets[i % numWorkers].push(i);

    const frames = new Array(totalFrames);
    await Promise.all(buckets.map((frameIndices) => new Promise((resolve, reject) => {
      const w = new Worker(__filename, {
        workerData: { paopao, frameIndices, totalFrames, cellSize },
      });
      w.on('message', (list) => {
        for (const item of list) frames[item.idx] = new Uint8Array(item.buffer);
      });
      w.on('error', reject);
      w.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`worker exit ${code}`))));
    })));

    const W = cellSize * 3;
    const H = cellSize * 3;
    const outPath = path.join(ROOT, 'docs', `grid_${paopao}.gif`);
    await encodeGifWithFfmpeg(frames, W, H, fps, outPath);
    const kb = Math.round(fs.statSync(outPath).size / 1024);
    console.log(`Wrote ${path.relative(ROOT, outPath)} (${W}x${H}, ${totalFrames}f @ ${fps}fps, ${kb} KB) in ${Date.now() - t0}ms`);
  };

  (async () => {
    for (const paopao of paopaos) {
      await renderPaopaoGif(paopao);
    }
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
