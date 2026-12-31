import { PaopaoWebGLRenderer } from './paopao_rig_gl.js';
import { renderPaopaoCPU } from './paopao_rig_cpu.js';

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
  get backend() {
    return getGL() ? 'webgl-3d-sdf' : 'cpu-3d-sdf';
  },

  draw(ctx, pose, opts = {}) {
    const boxW = Math.max(32, Math.round(opts.width || opts.boxSize || ctx.canvas.width || 204));
    const boxH = Math.max(32, Math.round(opts.height || opts.boxSize || ctx.canvas.height || 204));
    const dstW = opts.dstWidth || boxW;
    const dstH = opts.dstHeight || boxH;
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
      subpixelX: (opts.subpixelX || 0) + subX,
      subpixelY: (opts.subpixelY || 0) + subY,
    };

    const gl = !opts.forceCPU ? getGL() : null;
    if (gl) {
      const glCanvas = gl.renderToCanvas(pose, renderOpts);
      if (glCanvas) {
        ctx.drawImage(glCanvas, 0, 0, boxW, boxH, dstX, dstY, dstW, dstH);
        return;
      }
    }

    if (!cpuCanvas && typeof document !== 'undefined') {
      cpuCanvas = document.createElement('canvas');
      cpuCtx = cpuCanvas.getContext('2d');
    }
    if (cpuCanvas) {
      if (cpuCanvas.width !== boxW || cpuCanvas.height !== boxH) {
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
