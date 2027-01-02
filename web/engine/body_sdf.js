import { clamp, lerp, smoothstep } from './paopao_pose.js';

export function smin(a, b, k) {
  const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1);
  return b + (a - b) * h - k * h * (1 - h);
}

export function smax(a, b, k) {
  return -smin(-a, -b, k);
}

export function sdEllipsoid(px, py, pz, rx, ry, rz) {
  const ax = px / rx, ay = py / ry, az = pz / rz;
  const k0 = Math.hypot(ax, ay, az);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  const k1 = Math.hypot(ax / rx, ay / ry, az / rz);
  return k0 * (k0 - 1.0) / Math.max(k1, 1e-12);
}

export function sdCap(px, py, pz, c) {
  const pax = px - c.a[0], pay = py - c.a[1], paz = pz - c.a[2];
  const h = clamp((pax * c.ba[0] + pay * c.ba[1] + paz * c.ba[2]) * c.inv, 0, 1);
  const dx = pax - c.ba[0] * h;
  const dy = pay - c.ba[1] * h;
  const dz = paz - c.ba[2] * h;
  return Math.hypot(dx, dy, dz) - (c.ra + c.dr * h);
}

export function sdSeg2D(px, py, ax, ay, bx, by) {
  const pax = px - ax, pay = py - ay;
  const bax = bx - ax, bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / Math.max(bax * bax + bay * bay, 1e-6), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

export function sdBox2D(px, py, bx, by, r = 0.0) {
  const qx = Math.abs(px) - (bx - r);
  const qy = Math.abs(py) - (by - r);
  return Math.hypot(Math.max(qx, 0.0), Math.max(qy, 0.0)) + Math.min(Math.max(qx, qy), 0.0) - r;
}

export function evalDuskWaistRelief(f, qx, qy, qz) {
  if (qy < 0.08) return 1.0;
  const centerZ = lerp(-0.23, 0.04, f.longAmt);
  const centerY = lerp(0.44, 0.74, f.longAmt);
  const dz = qz - centerZ, dy = qy - centerY;
  const uLocal = dz * f.waistCos + dy * f.waistSin;
  if (Math.abs(uLocal) > 0.34) return 1.0;
  const vLocal = -dz * f.waistSin + dy * f.waistCos;
  const u = uLocal + vLocal * lerp(0.08, 0.0, f.longAmt);
  if (Math.abs(u) > 0.22) return 1.0;
  const ax = Math.abs(qx);
  const s = (ax + Math.abs(vLocal) < 1e-5) ? 0.0 : Math.atan2(ax, vLocal) * 0.48;
  if (s > 1.32) return 1.0;

  const sMid = 0.625;
  const a = 0.056;
  const p = a * 1.41421356;
  const w = 0.0245;
  const rc = 0.0045;
  const tCenter = 0.158;
  const t = Math.abs(s - sMid);
  const dt = t - tCenter;
  const xi  = (-u - dt) * 0.70710678;
  const eta = (-u + dt) * 0.70710678;

  const botStemS = lerp(1.22, 1.00, f.longAmt);
  const stemEnd = s < sMid ? (sMid - tCenter) : (botStemS - sMid - tCenter);
  let d = sdSeg2D(u, dt, 0.0, 2.0 * a, 0.0, stemEnd) - w;
  d = Math.min(d, sdBox2D(xi + p,       eta + 0.5 * w, w,           p + 0.5 * w, rc));
  d = Math.min(d, sdBox2D(xi,           eta + p,       p + w,       w,           rc));
  d = Math.min(d, sdBox2D(xi - p,       eta,           w,           p + w,       rc));
  d = Math.min(d, sdBox2D(xi - 0.5 * p, eta - p,       0.5 * p + w, w,           rc));
  d = Math.min(d, sdBox2D(xi,           eta - 0.5 * p, w,           0.5 * p + w, rc));
  return d;
}

export function spineOffset(bend, z) {
  const t = clamp(z, -1.54, 0.96);
  return bend * (0.72 * t * Math.abs(t) - 0.38 * t - 0.08);
}

export function evalLongNianBackSpikes(f, qx, qy, qz) {
  const L = f.longAmt;
  const sz0 = lerp(0.56, -0.20, L);
  const sy0 = lerp(0.90, 1.62, L);
  const sz1 = lerp(-1.26, -0.58, L);
  const sy1 = lerp(0.815, 0.42, L);
  const dz = sz1 - sz0, dy = sy1 - sy0;
  const segLen = Math.hypot(dz, dy);
  const tz = dz / segLen, ty = dy / segLen;
  const nz = ty, ny = -tz;
  const rz = qz - sz0, ry = qy - sy0;
  const t = rz * tz + ry * ty;
  const n = rz * nz + ry * ny;

  const numTeeth = 14.0;
  const pitch = segLen / numTeeth;
  const idx = clamp(Math.floor(t / pitch), 0.0, numTeeth - 1.0);
  const lt = t - (idx + 0.5) * pitch;

  const taper = 1.0 - 0.36 * smoothstep(9.0, 13.5, idx);
  const hTip = 0.120 * taper;
  const hBase = -0.055;
  const halfB = pitch * 0.68;

  const alt = Math.abs(lt);
  const dBot = hBase - n;
  const ex = halfB, ey = hBase - hTip;
  const eInv = 1.0 / Math.max(ex * ex + ey * ey, 1e-6);
  const vx = alt, vy = n - hTip;
  const hSeg = clamp((vx * ex + vy * ey) * eInv, 0.0, 1.0);
  const dx = vx - ex * hSeg, ddy = vy - ey * hSeg;
  const distSide = Math.hypot(dx, ddy);
  const sideSign = (vx * ey - vy * ex) >= 0.0 ? 1.0 : -1.0;
  let d2;
  if (dBot > 0.0 && alt <= halfB) {
    d2 = dBot;
  } else if (sideSign > 0.0 && dBot <= 0.0) {
    d2 = -Math.min(distSide, -dBot);
  } else {
    d2 = distSide;
  }

  const hFrac = clamp((n - hBase) / Math.max(hTip - hBase, 1e-4), 0.0, 1.0);
  const wx = Math.abs(qx) - lerp(0.044, 0.008, hFrac);
  return Math.hypot(Math.max(d2, 0.0), Math.max(wx, 0.0)) + Math.min(Math.max(d2, wx), 0.0) - 0.013;
}

export function evalLongNianSash(x, y) {
  const s2 = 0.70710678;
  const dy = y - 0.04;
  const xi = (x + dy) * s2;
  const eta = (x - dy) * s2;

  const dTop1 = Math.abs(eta + 2.15) - 0.22;
  const dTop2 = Math.abs(eta + 1.33) - 0.33;

  const dDiaTL = sdBox2D(xi - 0.02, eta + 0.45, 0.70, 0.23, 0.0);
  const dDiaTR = sdBox2D(xi - 0.48, eta + 0.03, 0.24, 0.65, 0.0);
  const dDiaBL = sdBox2D(xi + 0.45, eta + 0.08, 0.23, 0.60, 0.0);
  const dDiaIB = sdBox2D(xi + 0.31, eta - 0.33, 0.37, 0.19, 0.0);
  const dDiaIT = sdBox2D(xi + 0.10, eta - 0.24, 0.16, 0.28, 0.0);
  const dDia = Math.min(dDiaTL, Math.min(dDiaTR, Math.min(dDiaBL, Math.min(dDiaIB, dDiaIT))));

  const dVert = Math.max(sdBox2D(x - 0.77, y + 0.96, 0.23, 1.24, 0.0), xi - 0.72);
  let dLowDiag = Math.max(Math.abs(xi + 1.32) - 0.26, -(y + 2.35));
  dLowDiag = Math.max(dLowDiag, y + 0.36);
  const dLowHoriz = Math.max(sdBox2D(x - 0.48, y + 2.11, 0.56, 0.24, 0.0), -(xi + 1.58));
  let dMidFrame = Math.max(Math.min(dVert, Math.min(dLowDiag, dLowHoriz)), (x - y - 3.12) * s2);
  dMidFrame = Math.max(dMidFrame, -(y + 2.35));

  let dBotDiag = Math.max(Math.abs(xi + 2.04) - 0.21, -(y + 2.98));
  dBotDiag = Math.max(dBotDiag, y + 1.50);
  const dBotHoriz = Math.max(sdBox2D(x - 0.42, y + 2.77, 0.62, 0.21, 0.0), -(xi + 2.25));
  const dBot = Math.max(Math.min(dBotDiag, dBotHoriz), -(y + 2.98));

  const d = Math.min(dTop1, Math.min(dTop2, Math.min(dDia, Math.min(dMidFrame, dBot))));
  return Math.max(d, Math.abs(x) - 0.98);
}

export function evalBody(f, qx, qy, qz) {
  const frontZ = f.paopao.body.flexible ? (qz - 0.74) : qz;
  const frontW = smoothstep(-0.35, 0.35, frontZ) * (1.0 - f.longAmt);
  const cheekW = 1.0 + f.paopao.body.cheek * smoothstep(0.60, 0.10, qy) * frontW;
  const sx = (f.spineBend ? qx - spineOffset(f.spineBend, qz) : qx) / cheekW;
  const head = f.restHead || f.pHead;
  const hr = f.headRad;
  let d = smin(
    sdEllipsoid(sx - head[0], qy - f.pHead[1], qz - f.pHead[2], hr[0], hr[1], hr[2]),
    sdCap(sx, qy, qz, f.bodyCap[0]),
    0.19
  );
  d = smin(d, sdCap(sx, qy, qz, f.bodyCap[1]), 0.19);
  d = smin(d, sdCap(sx, qy, qz, f.bodyCap[2]), f.paopao.body.flexible ? 0.21 : 0.16);
  if (f.longAmt < 0.95) {
    d = lerp(smax(d, 0.052 - qy, 0.13), d, f.longAmt);
  }
  if (f.paopao.body.relief && d < 0.06 && qy > 0.08) {
    const dPat = evalDuskWaistRelief(f, qx, qy, qz);
    if (dPat < 0.024) {
      const fadeY = smoothstep(0.08, 0.15, qy);
      const relief = (1.0 - smoothstep(-0.004, 0.020, dPat)) * fadeY;
      d -= relief * 0.017;
    }
  }
  return d * (f.paopao.body.relief ? 0.86 : 0.94);
}
