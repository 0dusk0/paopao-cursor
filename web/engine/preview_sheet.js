import { DEG2RAD, restPose } from './paopao_pose.js';
import { evalHappyHop, evalLongStretch, evalShock, evalSleep } from './paopao_clips.js';
import { PaopaoRig } from './paopao_rig.js';
import { hexToRgb01 } from './paopao_catalog.js';

export function buildPreviewPanels(paopao = 'dusk') {
  const anglePose = (yawDeg, elevDeg = 20) => {
    const p = restPose();
    p.yaw = yawDeg * DEG2RAD;
    return { pose: p, cameraElevDeg: elevDeg };
  };

  const happy = evalHappyHop(paopao === 'si' ? 0.20 : 0.22, paopao);
  happy.yaw = -34 * DEG2RAD;

  const longP = evalLongStretch(0.45, 0.35, paopao);
  longP.yaw = -28 * DEG2RAD;

  const shock = evalShock(0.25, 0.35, paopao);
  shock.yaw = -28 * DEG2RAD;

  const sleep = evalSleep(0.65, paopao);
  sleep.yaw = (paopao === 'dusk' ? -36 : -32) * DEG2RAD;

  return [
    { title: '正面 0°',    ...anglePose(0) },
    { title: '左前 3/4',   ...anglePose(-42) },
    { title: '左侧 90°',   ...anglePose(-90) },
    { title: '右侧 90°',   ...anglePose(90) },

    { title: '左后 3/4',   ...anglePose(-135) },
    { title: '背面 180°',  ...anglePose(180) },
    { title: '俯视 Top',   ...anglePose(0, 84), scale: paopao === 'longnian' ? 0.80 : undefined },
    { title: '右前 3/4',   ...anglePose(42) },

    { title: '开心蹦跳',   pose: happy, cameraElevDeg: 20 },
    { title: '拉长豆',     pose: longP, cameraElevDeg: 20 },
    { title: '眩晕',       pose: shock, cameraElevDeg: 20 },
    { title: paopao === 'dusk' ? '画卷小憩' : paopao === 'shu' ? '抱稻小憩' : paopao === 'si' ? '抱瓜小憩' : paopao === 'ling' ? '醉梦小憩' : paopao === 'wang' ? '棋盘小憩' : '酣睡抱枕', pose: sleep, cameraElevDeg: 20, scale: paopao === 'dusk' ? 0.90 : 1.0 },
  ];
}

export function renderPreviewSheetToCanvas(canvas, paopao = 'dusk', extraOpts = {}) {
  const cols = 4, rows = 3;
  const cellW = extraOpts.cellW || 280;
  const cellH = extraOpts.cellH || 280;
  canvas.width = cols * cellW;
  canvas.height = rows * cellH;
  const ctx = canvas.getContext('2d');
  const panels = buildPreviewPanels(paopao);

  const bgColors = ['#EDF0F4', '#E5E9EF'];
  panels.forEach((panel, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const ox = col * cellW;
    const oy = row * cellH;

    ctx.fillStyle = bgColors[(col + row) % 2];
    ctx.fillRect(ox, oy, cellW, cellH);

    PaopaoRig.draw(ctx, panel.pose, {
      ...extraOpts,
      paopao,
      x: ox + cellW * 0.5,
      y: oy + cellH * 0.69,
      width: cellW,
      height: cellH,
      dstWidth: cellW,
      dstHeight: cellH,
      scale: panel.scale != null ? panel.scale : extraOpts.scale,
      cameraElevDeg: panel.cameraElevDeg,
      stickerBorder: extraOpts.stickerBorder !== false,
      groundShadow: true,
      enableFx: true,
    });
  });

  return canvas;
}

export function renderPreviewSheetRGBA(paopao = 'dusk', extraOpts = {}) {
  const cols = 4, rows = 3;
  const cellW = extraOpts.cellW || 280;
  const cellH = extraOpts.cellH || 280;
  const W = cols * cellW;
  const H = rows * cellH;
  const out = new Uint8ClampedArray(W * H * 4);
  const cellBuf = new Uint8ClampedArray(cellW * cellH * 4);
  const panels = buildPreviewPanels(paopao);
  const bgEven = hexToRgb01('#EDF0F4');
  const bgOdd = hexToRgb01('#E5E9EF');

  panels.forEach((panel, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    PaopaoRig.renderToRGBA(panel.pose, {
      ...extraOpts,
      paopao,
      width: cellW,
      height: cellH,
      scale: panel.scale != null ? panel.scale : extraOpts.scale,
      cameraElevDeg: panel.cameraElevDeg,
      bgClearOpaque: true,
      bgColor: ((col + row) % 2 === 0) ? bgEven : bgOdd,
      stickerBorder: extraOpts.stickerBorder !== false,
      groundShadow: true,
      enableFx: true,
    }, cellBuf);

    for (let y = 0; y < cellH; y++) {
      const dstOff = ((row * cellH + y) * W + col * cellW) * 4;
      const srcOff = y * cellW * 4;
      out.set(cellBuf.subarray(srcOff, srcOff + cellW * 4), dstOff);
    }
  });

  return { width: W, height: H, data: out };
}
