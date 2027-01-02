import { PaopaoWebGLRenderer } from './paopao_rig_gl.js';
import { renderPaopaoCPU } from './paopao_rig_cpu.js';
import { getPaopao } from './paopao_catalog.js';
import { frameSize, warmupCell } from './warmup.js';

const motionSheets = new Map();
const lastReady = new WeakMap();
let thumbnailSheet;
let thumbnailWorker;
let jobId = 0;
let busy = false;
const pending = new Map();
const revisions = new WeakMap();

function sendNext() {
  if (busy || !thumbnailWorker) return;
  for (const [id, { ctx, pose, opts }] of pending) {
    if (revisions.get(ctx) !== id) {
      pending.delete(id);
      continue;
    }
    busy = true;
    thumbnailWorker.postMessage({ id, pose, opts });
    break;
  }
}

function paintThumbnail(ctx, pose, opts, x, y) {
  const id = ++jobId;
  revisions.set(ctx, id);
  const standard = opts.lit !== false && opts.outlineScale === 1 && opts.stickerBorder &&
    !opts.customCoat && !opts.customAccent && !opts.customEye;
  if (standard && typeof Image !== 'undefined' && Number.isInteger(opts.column)) {
    if (!thumbnailSheet) {
      thumbnailSheet = new Image();
      thumbnailSheet.src = new URL('../assets/thumbnails.png', import.meta.url).href;
    }
    const paint = () => {
      if (revisions.get(ctx) !== id) return;
      if (!thumbnailSheet.naturalWidth) return queueThumbnail(ctx, pose, opts, x, y, id);
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.drawImage(thumbnailSheet, opts.column * 160, getPaopao(opts.paopao).index * 140,
        opts.width, opts.height, x, y, opts.width, opts.height);
    };
    if (thumbnailSheet.complete) paint();
    else {
      const finish = () => {
        thumbnailSheet.removeEventListener('load', finish);
        thumbnailSheet.removeEventListener('error', finish);
        paint();
      };
      thumbnailSheet.addEventListener('load', finish);
      thumbnailSheet.addEventListener('error', finish);
    }
  } else queueThumbnail(ctx, pose, opts, x, y, id);
}

function replaceThumbnail(ctx, pose, opts) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  PaopaoRig.draw(ctx, pose, { ...opts, thumbnail: false, forceCPU: true, subpixelX: 0, subpixelY: 0 });
}

function queueThumbnail(ctx, pose, opts, x, y, id) {
  if (typeof Worker === 'undefined' || thumbnailWorker === null) return replaceThumbnail(ctx, pose, opts);
  if (!thumbnailWorker) {
    try {
      thumbnailWorker = new Worker(new URL('./thumbnail_worker.js', import.meta.url), { type: 'module' });
    } catch {
      thumbnailWorker = null;
      return replaceThumbnail(ctx, pose, opts);
    }
    thumbnailWorker.onmessage = ({ data: { id, pixels } }) => {
      const job = pending.get(id);
      pending.delete(id);
      busy = false;
      sendNext();
      if (!job) return;
      if (revisions.get(job.ctx) !== id) return;
      job.ctx.clearRect(0, 0, job.ctx.canvas.width, job.ctx.canvas.height);
      job.ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), job.opts.width, job.opts.height), job.x, job.y);
    };
    thumbnailWorker.onerror = () => {
      if (!thumbnailWorker) return;
      thumbnailWorker.terminate();
      thumbnailWorker = null;
      for (const [id, job] of pending) {
        if (revisions.get(job.ctx) === id) replaceThumbnail(job.ctx, job.pose, job.opts);
      }
      pending.clear();
    };
  }
  for (const [id, job] of pending) if (job.ctx === ctx) pending.delete(id);
  pending.set(id, { ctx, pose, opts, x, y });
  sendNext();
}

let sharedGL = null;
let cpuCanvas = null;
let cpuCtx = null;
let cpuImgData = null;

function getGL() {
  if (sharedGL === null) {
    sharedGL = new PaopaoWebGLRenderer();
  }
  return sharedGL.available ? sharedGL : null;
}

export const PaopaoRig = {
  warm(id) {
    const renderer = getGL();
    if (!renderer?.parallel) return;
    renderer.programFor(getPaopao(id).index);
  },

  prepareMotion(cfg, previous) {
    const ids = cfg.team.slice(0, cfg.teamCount).map((m, i) => i ? m.paopao : cfg.paopao);
    for (const id of motionSheets.keys()) if (!ids.includes(id)) motionSheets.delete(id);
    ids.forEach((id, i) => {
      if (previous[i] !== id) this.preload(id);
    });
  },

  preload(paopao) {
    if (typeof Image === 'undefined' || motionSheets.has(paopao)) return;
    const image = new Image();
    image.decoding = 'async';
    image.src = new URL('../assets/warmup/' + paopao + '.webp', import.meta.url).href;
    motionSheets.set(paopao, image);
  },

  loadingMotion(paopao) {
    const image = motionSheets.get(paopao);
    return image && !image.complete;
  },

  releaseMotion(paopao) {
    motionSheets.delete(paopao);
  },

  get backend() {
    return getGL() ? 'webgl-3d-sdf' : 'cpu-3d-sdf';
  },

  draw(ctx, pose, opts = {}) {
    const renderer = opts.forceCPU || opts.thumbnail ? null : getGL();
    const gl = renderer?.programFor(getPaopao(opts.paopao || 'dusk').index) ? renderer : null;
    const width = Math.max(32, Math.round(opts.width || opts.boxSize || ctx.canvas.width || 204));
    const height = Math.max(32, Math.round(opts.height || opts.boxSize || ctx.canvas.height || 204));
    const dstW = opts.dstWidth || width;
    const dstH = opts.dstHeight || height;
    // Bound CPU work for live animation only. Exports keep their full resolution.
    const scale = !gl && opts.live ? Math.min(1, 96 / Math.max(width, height)) : 1;
    const boxW = Math.round(width * scale);
    const boxH = Math.round(height * scale);
    const rawDstX = opts.x != null ? opts.x - dstW * 0.5 : 0;
    const rawDstY = opts.y != null ? opts.y - dstH * 0.69 : 0;
    const dstX = Math.floor(rawDstX);
    const dstY = Math.floor(rawDstY);
    const subX = (rawDstX - dstX) * (boxW / Math.max(dstW, 1));
    const subY = (rawDstY - dstY) * (boxH / Math.max(dstH, 1));

    const renderOpts = {
      ...opts,
      width: boxW,
      height: boxH,
      subpixelX: (opts.subpixelX || 0) * scale + subX,
      subpixelY: (opts.subpixelY || 0) * scale + subY,
    };

    if (opts.thumbnail) return paintThumbnail(ctx, pose, renderOpts, dstX, dstY);
    if (opts.startup || (opts.live && renderer?.isPending(getPaopao(opts.paopao).index))) {
      this.preload(opts.paopao);
      const image = motionSheets.get(opts.paopao);
      if (image?.naturalWidth) {
        ctx.save();
        ctx.globalAlpha *= opts.masterAlpha ?? 1;
        const { row, column } = warmupCell(pose, opts.state, opts.phase);
        ctx.drawImage(image, column * frameSize, row * frameSize, frameSize, frameSize, rawDstX + (opts.subpixelX || 0), rawDstY + (opts.subpixelY || 0), dstW, dstH);
        ctx.restore();
        return;
      }
      if (image && !image.complete) {
        const previous = lastReady.get(opts.slot || ctx);
        if (previous && previous !== opts.paopao && renderer?.available) {
          this.draw(ctx, pose, { ...opts, paopao: previous, startup: false });
        }
        return;
      }
    }

    if (gl) {
      const glCanvas = gl.renderToCanvas(pose, renderOpts);
      if (glCanvas) {
        if (opts.live) {
          lastReady.set(opts.slot || ctx, opts.paopao);
          this.releaseMotion(opts.paopao);
        }
        ctx.drawImage(glCanvas, 0, 0, boxW, boxH, dstX, dstY, dstW, dstH);
        return;
      }
    }

    if (!cpuCanvas && typeof document !== 'undefined') {
      cpuCanvas = document.createElement('canvas');
      cpuCtx = cpuCanvas.getContext('2d');
    }
    if (cpuCanvas) {
      if (!cpuImgData || cpuCanvas.width !== boxW || cpuCanvas.height !== boxH) {
        cpuCanvas.width = boxW;
        cpuCanvas.height = boxH;
        cpuImgData = cpuCtx.createImageData(boxW, boxH);
      }
      renderPaopaoCPU(pose, renderOpts, cpuImgData.data);
      cpuCtx.putImageData(cpuImgData, 0, 0);
      ctx.drawImage(cpuCanvas, 0, 0, boxW, boxH, dstX, dstY, dstW, dstH);
    }
  },

  renderToRGBA(pose, opts = {}, outBuf = null) {
    return renderPaopaoCPU(pose, opts, outBuf);
  },
};
