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

export function evalDuskWaistRelief(f, qx, qy, qz) {
  if (qy < 0.08) return 1.0;
  const centerZ = lerp(-0.27, 0.04, f.longAmt);
  const centerY = lerp(0.44, 0.74, f.longAmt);
  const dz = qz - centerZ, dy = qy - centerY;
  const uLocal = dz * f.waistCos + dy * f.waistSin;
  if (Math.abs(uLocal) > 0.30) return 1.0;
  const vLocal = -dz * f.waistSin + dy * f.waistCos;
  const u = uLocal - vLocal * lerp(0.20, 0.0, f.longAmt);
  if (Math.abs(u) > 0.16) return 1.0;
  const ax = Math.abs(qx);
  const s = (ax + Math.abs(vLocal) < 1e-5) ? 0.0 : Math.atan2(ax, vLocal) * 0.48;
  if (s < 0.10 || s > 1.02) return 1.0;
  let d = sdSeg2D(u, s, -0.082, 0.16,  0.082, 0.16);
  d = Math.min(d, sdSeg2D(u, s,  0.082, 0.16,  0.082, 0.47));
  d = Math.min(d, sdSeg2D(u, s,  0.082, 0.47, -0.082, 0.47));
  d = Math.min(d, sdSeg2D(u, s, -0.082, 0.47, -0.082, 0.25));
  d = Math.min(d, sdSeg2D(u, s, -0.082, 0.25,  0.012, 0.25));
  d = Math.min(d, sdSeg2D(u, s,  0.012, 0.25,  0.012, 0.37));
  d = Math.min(d, sdSeg2D(u, s, -0.082, 0.47, -0.082, 0.57));
  d = Math.min(d, sdSeg2D(u, s, -0.082, 0.57,  0.082, 0.57));
  d = Math.min(d, sdSeg2D(u, s,  0.082, 0.57,  0.082, 0.92));
  d = Math.min(d, sdSeg2D(u, s,  0.082, 0.92, -0.082, 0.92));
  d = Math.min(d, sdSeg2D(u, s, -0.082, 0.92, -0.082, 0.67));
  d = Math.min(d, sdSeg2D(u, s, -0.082, 0.67,  0.012, 0.67));
  d = Math.min(d, sdSeg2D(u, s,  0.012, 0.67,  0.012, 0.81));
  return d - 0.019;
}

export function evalBody(f, qx, qy, qz) {
  const frontW = smoothstep(-0.35, 0.35, qz) * (1.0 - f.longAmt);
  const cheekW = 1.0 + (f.isSi ? 0.098 : 0.085) * smoothstep(0.60, 0.10, qy) * frontW;
  const sx = qx / cheekW;
  const hr = f.headRad;
  let d = smin(
    sdEllipsoid(sx - f.pHead[0], qy - f.pHead[1], qz - f.pHead[2], hr[0], hr[1], hr[2]),
    sdCap(sx, qy, qz, f.bodyCap[0]),
    0.19
  );
  d = smin(d, sdCap(sx, qy, qz, f.bodyCap[1]), 0.19);
  d = smin(d, sdCap(sx, qy, qz, f.bodyCap[2]), 0.16);
  if (f.longAmt < 0.95) {
    d = lerp(smax(d, 0.052 - qy, 0.13), d, f.longAmt);
  }
  if (f.isDusk && d < 0.06 && qy > 0.08) {
    const dPat = evalDuskWaistRelief(f, qx, qy, qz);
    if (dPat < 0.024) {
      const fadeY = smoothstep(0.08, 0.15, qy);
      const relief = (1.0 - smoothstep(-0.004, 0.020, dPat)) * fadeY;
      d -= relief * 0.017;
    }
  }
  return d * (f.isDusk ? 0.86 : 0.94);
}
