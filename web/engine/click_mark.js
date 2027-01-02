import { getPaopao, hexToRgb01, luminance } from './paopao_catalog.js';

const LIGHT_HALO = '#F4F4F1';
const DARK_HALO = '#222428';

export const MARK_COLOURS = [
  '#148495', '#2835A8', '#CD2620', '#5DA6EC',
  '#2B2B2E', '#E2711D', '#2E9150', '#7650C9',
  '#6684C4', '#C9933B',
];

function drawDragonPaw(ctx, x, y, size, press, ink) {
  const isLight = luminance(hexToRgb01(ink)) > 0.56;
  const halo = isLight ? DARK_HALO : LIGHT_HALO;
  const scale = size / 68;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale * (1 + 0.08 * press), scale * (1 - 0.16 * press));
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3.2, 4.4 / Math.max(scale, 0.3));
  ctx.strokeStyle = halo;
  ctx.fillStyle = ink;

  const parts = [
    [0, 6, 17, 13, 0],
    [-16, -13, 7.5, 10.5, -0.35],
    [0, -21, 8.2, 11.2, 0],
    [16, -13, 7.5, 10.5, 0.35],
  ];
  for (const [cx, cy, rx, ry, rot] of parts) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(1.6, size * 0.065), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawDot(ctx, x, y, size, press, ink) {
  const r = Math.max(3.5, size * 0.24);
  const ring = Math.max(1.5, r * 0.32);
  const isLight = luminance(hexToRgb01(ink)) > 0.56;
  const halo = isLight ? DARK_HALO : LIGHT_HALO;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1 + 0.08 * press, 1 - 0.16 * press);
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(0, 0, r - ring, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawArrowPreview(ctx, x, y, size, press) {
  const s = (size / 20) * (1 - 0.08 * press);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.lineWidth = 1.25;
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = DARK_HALO;
  ctx.beginPath();
  const pts = [[0.6, 0.6], [0.6, 16.4], [4.3, 12.9], [6.7, 18.4], [9.2, 17.3], [6.8, 11.9], [11.6, 11.6]];
  pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export const ClickMark = {
  colours: MARK_COLOURS,

  draw(ctx, { x, y, size = 24, press = 0, mark = 'own', paopao = 'dusk', ink = null }) {
    const color = ink || getPaopao(paopao).markColor;
    if (mark === 'own') drawArrowPreview(ctx, x, y, size, press);
    else if (mark === 'dot') drawDot(ctx, x, y, size, press, color);
    else drawDragonPaw(ctx, x, y, size, press, color);
  },
};
