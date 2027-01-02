import {
  smin, smax, sdEllipsoid, sdCap, sdSeg2D, sdBox2D,
  spineOffset, evalDuskWaistRelief, evalLongNianBackSpikes, evalLongNianSash, evalBody,
} from './body_sdf.js';
import { FaceExpr, PI, TAU, clamp, lerp, smoothstep } from './paopao_pose.js';
import { preparePaopaoFrame } from './paopao_frame.js';

const MAT_NONE  = 0;
const MAT_BODY  = 1;
const MAT_HORN  = 2;
const MAT_BEAD  = 3;
const MAT_SPIKE = 4;
const MAT_FOOT  = 5;
const MAT_TAIL  = 6;
const MAT_CORD  = 7;
const MAT_TAG   = 8;

const PART_MAT = [MAT_BODY, MAT_HORN, MAT_BEAD, MAT_SPIKE, MAT_FOOT, MAT_TAIL];

const BEAD13_C = new Float32Array(15);
const BEAD13_S = new Float32Array(15);
for (let i = 0; i < 15; i++) {
  const a = (i - 7) * (TAU / 13.0);
  BEAD13_C[i] = Math.cos(a);
  BEAD13_S[i] = Math.sin(a);
}

const BEAD9_C = new Float32Array(11);
const BEAD9_S = new Float32Array(11);
for (let i = 0; i < 11; i++) {
  const a = (i - 5) * (TAU / 9.0);
  BEAD9_C[i] = Math.cos(a);
  BEAD9_S[i] = Math.sin(a);
}

function sdCapT(px, py, pz, c) {
  const pax = px - c.a[0], pay = py - c.a[1], paz = pz - c.a[2];
  const h = clamp((pax * c.ba[0] + pay * c.ba[1] + paz * c.ba[2]) * c.inv, 0, 1);
  const dx = pax - c.ba[0] * h;
  const dy = pay - c.ba[1] * h;
  const dz = paz - c.ba[2] * h;
  return [Math.hypot(dx, dy, dz) - (c.ra + c.dr * h), h];
}

function sdDorsal(px, py, pz, s) {
  let d2Min = 1e12;
  let insideMin = 1e12;
  for (let i = 0; i < 3; i++) {
    const vx = pz - s.P[i][0];
    const vy = py - s.P[i][1];
    const ex = s.E[i][0], ey = s.E[i][1];
    const h = clamp((vx * ex + vy * ey) * s.inv[i], 0, 1);
    const qx = vx - ex * h, qy = vy - ey * h;
    const dd = qx * qx + qy * qy;
    if (dd < d2Min) d2Min = dd;
    const cross = s.sgn * (vx * ey - vy * ex);
    if (cross < insideMin) insideMin = cross;
  }
  const r = Math.sqrt(d2Min);
  const d2 = insideMin < 0 ? r : -r;
  const h = clamp((py - s.baseY) * s.invH, 0, 1);
  const wx = Math.abs(px) - (s.baseHalf + s.dHalf * h);
  const ox = Math.max(d2, 0), oy = Math.max(wx, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(d2, wx), 0) - s.bevel;
}

function sdTorusY(px, py, pz, R, r) {
  const qx = Math.hypot(px, pz) - R;
  return Math.hypot(qx, py) - r;
}

function sdRoundBox(px, py, pz, bx, by, bz, r) {
  const qx = Math.abs(px) - bx;
  const qy = Math.abs(py) - by;
  const qz = Math.abs(pz) - bz;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
    Math.min(Math.max(qx, qy, qz), 0) - r;
}

function sdBeadRing13(px, py, pz, ringR, beadR) {
  const ang = Math.atan2(pz, px) * (13.0 / TAU);
  const idx = clamp(Math.round(ang) + 7, 0, 14);
  const dx = px - ringR * BEAD13_C[idx];
  const dz = pz - ringR * BEAD13_S[idx];
  return Math.hypot(dx, py, dz) - beadR;
}

function sdBeadRing9(px, py, pz, ringR, beadR) {
  const ang = Math.atan2(pz, px) * (9.0 / TAU);
  const idx = clamp(Math.round(ang) + 5, 0, 10);
  const dx = px - ringR * BEAD9_C[idx];
  const dz = pz - ringR * BEAD9_S[idx];
  return Math.hypot(dx, py, dz) - beadR;
}

function sdTaperedSeg2D(px, py, ax, ay, bx, by, ra, rb) {
  const pax = px - ax, pay = py - ay;
  const bax = bx - ax, bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / Math.max(bax * bax + bay * bay, 1e-6), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h) - (ra + (rb - ra) * h);
}

function sdArc2D(px, py, cx, cy, r, a0, a1) {
  const a = Math.atan2(py - cy, px - cx);
  const ac = clamp(a, a0, a1);
  return Math.hypot(px - (cx + r * Math.cos(ac)), py - (cy + r * Math.sin(ac)));
}

function sdTriangle2D(px, py, ax, ay, bx, by, cx, cy) {
  const e0x = bx - ax, e0y = by - ay;
  const e1x = cx - bx, e1y = cy - by;
  const e2x = ax - cx, e2y = ay - cy;
  const v0x = px - ax, v0y = py - ay;
  const v1x = px - bx, v1y = py - by;
  const v2x = px - cx, v2y = py - cy;

  const t0 = clamp((v0x * e0x + v0y * e0y) / Math.max(e0x * e0x + e0y * e0y, 1e-6), 0, 1);
  const t1 = clamp((v1x * e1x + v1y * e1y) / Math.max(e1x * e1x + e1y * e1y, 1e-6), 0, 1);
  const t2 = clamp((v2x * e2x + v2y * e2y) / Math.max(e2x * e2x + e2y * e2y, 1e-6), 0, 1);

  const pq0x = v0x - e0x * t0, pq0y = v0y - e0y * t0;
  const pq1x = v1x - e1x * t1, pq1y = v1y - e1y * t1;
  const pq2x = v2x - e2x * t2, pq2y = v2y - e2y * t2;

  const s = (e0x * e2y - e0y * e2x) >= 0 ? 1 : -1;
  const d0 = pq0x * pq0x + pq0y * pq0y;
  const d1 = pq1x * pq1x + pq1y * pq1y;
  const d2 = pq2x * pq2x + pq2y * pq2y;
  const c0 = s * (v0x * e0y - v0y * e0x);
  const c1 = s * (v1x * e1y - v1y * e1x);
  const c2 = s * (v2x * e2y - v2y * e2x);
  const dMin = Math.min(d0, d1, d2);
  const cMin = Math.min(c0, c1, c2);
  return -Math.sqrt(dMin) * (cMin >= 0 ? 1 : -1);
}

function mulT3(m, x, y, z) {
  return [
    m[0][0] * x + m[0][1] * y + m[0][2] * z,
    m[1][0] * x + m[1][1] * y + m[1][2] * z,
    m[2][0] * x + m[2][1] * y + m[2][2] * z,
  ];
}

function evalHornPair(f, qx, qy, qz) {
  const cL = f.hornCapsL;
  const dL = smin(smin(sdCap(qx, qy, qz, cL[0]), sdCap(qx, qy, qz, cL[1]), 0.042), sdCap(qx, qy, qz, cL[2]), f.hornForkK);
  const cR = f.hornCapsR;
  const dR = smin(smin(sdCap(qx, qy, qz, cR[0]), sdCap(qx, qy, qz, cR[1]), 0.042), sdCap(qx, qy, qz, cR[2]), f.hornForkK);
  return dL < dR ? dL : dR;
}

function evalHornGradT(f, qx, qy, qz) {
  if (f.paopao.horns.gradient === 'green') {

    return clamp((qy - (f.hornBaseL[1] + 0.02)) / Math.max(f.hornTipL[1] - f.hornBaseL[1] - 0.04, 0.1), 0, 1);
  }
  const cL = f.hornCapsL, cR = f.hornCapsR;
  const [dL1, tL1] = sdCapT(qx, qy, qz, cL[0]);
  const [dL2, tL2] = sdCapT(qx, qy, qz, cL[1]);
  const dLMain = smin(dL1, dL2, 0.042);
  const tLMain = dL1 < dL2 ? tL1 * 0.54 : 0.54 + tL2 * 0.46;
  const [dLF, tLF] = sdCapT(qx, qy, qz, cL[2]);
  const dL = smin(dLMain, dLF, f.hornForkK);

  const [dR1, tR1] = sdCapT(qx, qy, qz, cR[0]);
  const [dR2, tR2] = sdCapT(qx, qy, qz, cR[1]);
  const dRMain = smin(dR1, dR2, 0.042);
  const tRMain = dR1 < dR2 ? tR1 * 0.54 : 0.54 + tR2 * 0.46;
  const [dRF, tRF] = sdCapT(qx, qy, qz, cR[2]);
  const dR = smin(dRMain, dRF, f.hornForkK);

  if (dL <= dR) {
    return dLF < dLMain - 0.015 ? (f.paopao.horns.gradient === 'blue' ? 0.0 : tLF) : tLMain;
  }
  return dRF < dRMain - 0.015 ? (f.paopao.horns.gradient === 'blue' ? 0.0 : tRF) : tRMain;
}

function evalFeet(f, qx, qy, qz) {
  let d = 1e6;
  for (let i = 0; i < 4; i++) {
    const c = f.footC[i], r = f.footR[i];
    const di = sdEllipsoid(qx - c[0], qy - c[1], qz - c[2], r[0], r[1], r[2]);
    if (di < d) d = di;
  }
  return d;
}

function evalTail(f, qx, qy, qz) {
  const pt = mulT3(f.tailBasis, qx - f.tailAnchor[0], qy - f.tailAnchor[1], qz - f.tailAnchor[2]);
  const px = pt[0], py = pt[1], pz = pt[2];
  const { blend, plume } = f.paopao.tail;
  let dSweep = smin(sdCap(px, py, pz, f.tailCap[0]), sdCap(px, py, pz, f.tailCap[1]), blend[0]);
  dSweep = smin(dSweep, sdCap(px, py, pz, f.tailCap[2]), blend[1]);
  if (!plume) return smin(dSweep, sdCap(px, py, pz, f.twinTailFlame), blend[2]);

  let d = smin(sdEllipsoid(px, py - 0.03, pz + 0.13, 0.175, 0.145, 0.165), dSweep, 0.065);
  d = smin(d, sdEllipsoid(px, py + 0.02, pz + 0.26, 0.135, 0.095, 0.110), 0.055);
  d = smin(d, sdEllipsoid(Math.abs(px) - 0.105, py - 0.060, pz + 0.18, 0.095, 0.105, 0.125), 0.055);
  if (f.twinTailFlame) {
    d = smin(d, sdCap(px, py, pz, f.twinTailFlame), blend[2]);
  }
  return d;
}

function evalTailSwirl(f, qx, qy, qz) {
  if (!f.paopao.tail.plume) return 0.0;
  const pt = mulT3(f.tailBasis, qx - f.tailAnchor[0], qy - f.tailAnchor[1], qz - f.tailAnchor[2]);
  const scx = pt[2] + 0.175, scy = pt[1] - 0.075;
  const sr = Math.hypot(scx, scy);
  const sa = Math.atan2(scy, scx);
  const spiralR = 0.028 + 0.020 * (sa + PI);
  const dSp = Math.min(Math.abs(sr - spiralR), Math.abs(sr - (spiralR + 0.125)));
  const sideVis = smoothstep(0.05, 0.12, Math.abs(pt[0]));
  const [swLo, swHi] = f.paopao.tail.swirl;

  return (1.0 - smoothstep(swLo, swHi, dSp)) *
    smoothstep(0.022, 0.048, sr) *
    (1.0 - smoothstep(0.125, 0.155, sr)) * sideVis;
}

function sdCapRaw(px, py, pz, ax, ay, az, ra, bx, by, bz, rb) {
  const pax = px - ax, pay = py - ay, paz = pz - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = clamp((pax * bax + pay * bay + paz * baz) / Math.max(bax * bax + bay * bay + baz * baz, 1e-6), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - (ra + (rb - ra) * h);
}

function evalLingGourd(f, qx, qy, qz) {
  const pt = mulT3(f.leftTagBasis, qx - f.leftTagAnchor[0], qy - f.leftTagAnchor[1], qz - f.leftTagAnchor[2]);
  const dUp = sdEllipsoid(pt[0], pt[1] - 0.080, pt[2], 0.075, 0.073, 0.075);
  const dLo = sdEllipsoid(pt[0], pt[1] + 0.104, pt[2], 0.108, 0.105, 0.108);
  return smin(dUp, dLo, 0.014);
}

function evalLingTassel(f, qx, qy, qz) {
  const a = f.knotCap.a, b = f.knotCap.b;
  const cx = a[0] + (b[0] - a[0]) * 0.20;
  const cy = a[1] + (b[1] - a[1]) * 0.20;
  const cz = a[2] + (b[2] - a[2]) * 0.20;
  const dCap = sdCapRaw(qx, qy, qz, a[0], a[1], a[2], 0.024, cx, cy, cz, 0.019);
  const dBand = sdEllipsoid(qx - cx, qy - cy, qz - cz, 0.027, 0.015, 0.027);
  const dCore = sdCapRaw(qx, qy, qz, cx, cy, cz, 0.019, b[0], b[1], b[2], 0.032);
  const d1 = sdCapRaw(qx, qy, qz, cx, cy, cz, 0.018, b[0] + 0.042, b[1] + 0.008, b[2] + 0.020, 0.022);
  const d2 = sdCapRaw(qx, qy, qz, cx, cy, cz, 0.018, b[0] - 0.042, b[1] + 0.008, b[2] - 0.020, 0.022);
  const d3 = sdCapRaw(qx, qy, qz, cx, cy, cz, 0.018, b[0] + 0.020, b[1] + 0.008, b[2] - 0.042, 0.022);
  const d4 = sdCapRaw(qx, qy, qz, cx, cy, cz, 0.018, b[0] - 0.020, b[1] + 0.008, b[2] + 0.042, 0.022);
  const dSkirt = smin(dCore, Math.min(Math.min(d1, d2), Math.min(d3, d4)), 0.016);
  return smin(Math.min(dCap, dBand), dSkirt, 0.010);
}

function evalWangTailStrap(f, qx, qy, qz) {
  const pc = mulT3(f.leftCordBasis, qx - f.leftCordCenter[0], qy - f.leftCordCenter[1], qz - f.leftCordCenter[2]);
  const radD = Math.abs(Math.hypot(pc[0], pc[2]) - 0.214) - 0.032;
  const widD = Math.abs(pc[1]) - 0.056;
  const dBand = Math.hypot(Math.max(radD, 0), Math.max(widD, 0)) + Math.min(Math.max(radD, widD), 0) - 0.009;
  const bx = pc[0] - 0.252, by = pc[1], bz = pc[2] + 0.012;
  const bq1 = Math.hypot(by * 1.12, bz * 0.88) - 0.050;
  const bq2 = Math.hypot((by + 0.018) * 1.15, (bz - 0.016) * 0.92) - 0.036;
  const dBuckle = Math.min(Math.hypot(bq1, bx) - 0.016, Math.hypot(bq2, bx - 0.006) - 0.013);
  return [dBand, dBuckle];
}

function evalWangTasselParts(f, qx, qy, qz) {
  const pt = mulT3(f.leftTagBasis, qx - f.leftTagAnchor[0], qy - f.leftTagAnchor[1], qz - f.leftTagAnchor[2]);
  const px = pt[0], py = pt[1], pz = pt[2];
  const dKnot = sdRoundBox(px - 0.004, py + 0.030, pz, 0.024, 0.038, 0.062, 0.014);
  const d1 = sdCapRaw(px, py, pz,  0.005, -0.040, -0.028, 0.021,  0.011, -0.405, -0.084, 0.017);
  const d2 = sdCapRaw(px, py, pz, -0.004, -0.040, -0.010, 0.022, -0.006, -0.440, -0.028, 0.018);
  const d3 = sdCapRaw(px, py, pz,  0.005, -0.040,  0.010, 0.022,  0.008, -0.435,  0.030, 0.018);
  const d4 = sdCapRaw(px, py, pz, -0.004, -0.040,  0.028, 0.021, -0.004, -0.392,  0.082, 0.017);
  const dStrands = Math.min(Math.min(d1, d2), Math.min(d3, d4));
  return [dKnot, dStrands];
}

function evalCord(f, qx, qy, qz) {
  if (f.paopao.ornament.kind === 'none') return 1e6;
  if (f.paopao.ornament.kind === 'stones') {
    const [dBand, dBuckle] = evalWangTailStrap(f, qx, qy, qz);
    return dBand < dBuckle ? dBand : dBuckle;
  }
  if (f.paopao.ornament.kind === 'gourd') {
    const pc = mulT3(f.leftCordBasis, qx - f.leftCordCenter[0], qy - f.leftCordCenter[1], qz - f.leftCordCenter[2]);
    const rLim = Math.hypot(pc[0], pc[1], pc[2]) - 0.78;
    const dSkin = evalBody(f, qx, qy, qz) - 0.008;
    const dP1 = (pc[1] - 0.05 * pc[2]) * 0.998;
    const dP2 = (pc[1] + 0.54 * pc[2]) * 0.880;
    const dLoopRear = Math.max((Math.hypot(dSkin, dP1) - 0.017) * 0.78, rLim);
    const dLoopFront = Math.max((Math.hypot(dSkin, dP2) - 0.017) * 0.78, rLim);
    const dLink = sdCap(qx, qy, qz, f.linkCordCap);
    const pt = mulT3(f.leftTagBasis, qx - f.leftTagAnchor[0], qy - f.leftTagAnchor[1], qz - f.leftTagAnchor[2]);
    const dWaist1 = sdTorusY(pt[0], pt[1] * 0.96 + pt[2] * 0.28, -pt[1] * 0.28 + pt[2] * 0.96, 0.075, 0.028);
    const dWaist2 = sdTorusY(pt[0], pt[1] * 0.96 - pt[2] * 0.28,  pt[1] * 0.28 + pt[2] * 0.96, 0.075, 0.027);
    const dWaist = smin(dWaist1, dWaist2, 0.008);
    const dStem1 = sdCapRaw(pt[0], pt[1], pt[2], 0.0, 0.144, 0.0, 0.014, 0.014, 0.194, -0.022, 0.010);
    const dStem2 = sdCapRaw(pt[0], pt[1], pt[2], 0.014, 0.194, -0.022, 0.010, 0.024, 0.214, -0.058, 0.014);
    const dStem = smin(dStem1, dStem2, 0.006);
    return Math.min(Math.min(dLoopRear, dLoopFront), Math.min(dLink, Math.min(dWaist, dStem)));
  }
  if (f.paopao.ornament.kind === 'double') return Math.min(sdCap(qx, qy, qz, f.knotCap), sdCap(qx, qy, qz, f.linkCordCap));
  if (f.paopao.ornament.kind === 'pendant') {
    return sdCap(qx, qy, qz, f.linkCordCap);
  }
  if (f.paopao.ornament.kind === 'knot') {
    const pc = mulT3(f.leftCordBasis, qx - f.leftCordCenter[0], qy - f.leftCordCenter[1], qz - f.leftCordCenter[2]);
    const dLoop = sdTorusY(pc[0], pc[1], pc[2], 0.182, 0.025);
    const dLink = sdCap(qx, qy, qz, f.linkCordCap);
    return Math.min(dLoop, dLink);
  }
  const pc = mulT3(f.leftCordBasis, qx - f.leftCordCenter[0], qy - f.leftCordCenter[1], qz - f.leftCordCenter[2]);
  return Math.min(sdTorusY(pc[0], pc[1], pc[2], 0.162, 0.022), sdCap(qx, qy, qz, f.linkCordCap));
}

function evalTag(f, qx, qy, qz) {
  if (f.paopao.ornament.kind === 'none') return 1e6;
  if (f.paopao.ornament.kind === 'gourd') {
    const dG = evalLingGourd(f, qx, qy, qz);
    const dT = evalLingTassel(f, qx, qy, qz);
    return dG < dT ? dG : dT;
  }
  if (f.paopao.ornament.kind === 'stones') {
    const [dKnot, dStrands] = evalWangTasselParts(f, qx, qy, qz);
    return smin(dKnot, dStrands, 0.012);
  }
  const pt = mulT3(f.leftTagBasis, qx - f.leftTagAnchor[0], qy - f.leftTagAnchor[1], qz - f.leftTagAnchor[2]);
  const halfY = f.paopao.ornament.length * 0.5;
  const halfZ = f.paopao.ornament.halfWidth;

  const py = pt[1] + halfY + 0.004;
  return sdRoundBox(pt[0], py, pt[2], 0.014, halfY, halfZ, 0.005);
}

function evalTagEdge(f, qx, qy, qz) {
  if (f.paopao.ornament.kind === 'gourd') {
    return evalLingTassel(f, qx, qy, qz) < evalLingGourd(f, qx, qy, qz) ? 1.0 : 0.0;
  }
  if (f.paopao.ornament.kind === 'stones') {
    const [dKnot, dStrands] = evalWangTasselParts(f, qx, qy, qz);
    return dKnot < dStrands ? 1.0 : 0.0;
  }
  const pt = mulT3(f.leftTagBasis, qx - f.leftTagAnchor[0], qy - f.leftTagAnchor[1], qz - f.leftTagAnchor[2]);
  const halfY = f.paopao.ornament.length * 0.5;
  const halfZ = f.paopao.ornament.halfWidth;

  const py = pt[1] + halfY + 0.004;
  const edgeY = (halfY + 0.005) - Math.abs(py);
  const edgeZ = (halfZ + 0.005) - Math.abs(pt[2]);
  return Math.min(edgeY, edgeZ);
}

function evalPart(f, part, qx, qy, qz) {
  let d;
  switch (part) {
    case 0: d = evalBody(f, qx, qy, qz); break;
    case 1: d = evalHornPair(f, qx, qy, qz); break;
    case 2:
      if (f.paopao.ornament.kind === 'none') {
        d = 1e6;
      } else if (f.paopao.ornament.kind === 'knot') {
        d = sdCap(qx, qy, qz, f.knotCap);
      } else if (f.paopao.ornament.kind === 'pendant') {
        const c = f.beadCenter;
        d = sdEllipsoid(qx - c[0], qy - c[1], qz - c[2], 0.088, 0.082, 0.088);
      } else if (f.paopao.ornament.kind === 'double') {
        const pb = mulT3(f.rightBeadBasis, qx - f.rightBeadCenter[0], qy - f.rightBeadCenter[1], qz - f.rightBeadCenter[2]);
        const dRing = sdBeadRing9(pb[0], pb[1], pb[2], 0.220, 0.068);
        const c = f.beadCenter;
        const dBlue = sdEllipsoid(qx - c[0], qy - c[1], qz - c[2], 0.076, 0.076, 0.076);
        d = Math.min(dRing, dBlue, sdTorusY(pb[0], pb[1], pb[2], 0.220, 0.012));
      } else if (f.paopao.ornament.kind === 'gourd') {
        const c = f.beadCenter;
        d = sdEllipsoid(qx - c[0], qy - c[1], qz - c[2], 0.066, 0.063, 0.066);
      } else if (f.paopao.ornament.kind === 'stones') {
        const pb = mulT3(f.rightBeadBasis, qx - f.rightBeadCenter[0], qy - f.rightBeadCenter[1], qz - f.rightBeadCenter[2]);
        d = Math.min(sdBeadRing13(pb[0], pb[1], pb[2], 0.232, 0.052), sdTorusY(pb[0], pb[1], pb[2], 0.232, 0.013));
      } else {
        const pb = mulT3(f.rightBeadBasis, qx - f.rightBeadCenter[0], qy - f.rightBeadCenter[1], qz - f.rightBeadCenter[2]);
        d = sdBeadRing13(pb[0], pb[1], pb[2], 0.182, 0.048);
      }
      break;
    case 3: {
      if (f.spineBend) qx -= spineOffset(f.spineBend, qz);
      d = sdDorsal(qx, qy, qz, f.spikes[0]);
      for (let i = 1; i < f.numSpikes; i++) {
        const di = sdDorsal(qx, qy, qz, f.spikes[i]);
        if (di < d) d = di;
      }
      if (f.paopao.dorsal.backRow) {
        const db = evalLongNianBackSpikes(f, qx, qy, qz);
        if (db < d) d = db;
      }
      break;
    }
    case 4: d = evalFeet(f, qx, qy, qz); break;
    case 5: d = evalTail(f, qx, qy, qz); break;
    default: d = Math.min(evalCord(f, qx, qy, qz), evalTag(f, qx, qy, qz)); break;
  }
  return d * f.scaleComp;
}

function evalSceneDist(f, partsMask, qx, qy, qz) {
  let best = 1e6;
  for (let i = 0; i < 7; i++) {
    if (partsMask & (1 << i)) {
      const d = evalPart(f, i, qx, qy, qz);
      if (d < best) best = d;
    }
  }
  return best;
}

function partOfMat(mat) {
  if (mat === MAT_HORN) return 1;
  if (mat === MAT_BEAD) return 2;
  if (mat === MAT_SPIKE) return 3;
  if (mat === MAT_FOOT) return 4;
  if (mat === MAT_TAIL) return 5;
  if (mat === MAT_CORD || mat === MAT_TAG) return 6;
  return 0;
}

function mixC(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function evalBodyAlbedo(f, px, py, pz, nx, ny, nz, aaWorld) {
  const face = f.paopao.face;
  const qx = px * f.invStXZ, qy = py * f.invSqY, qz = pz * f.invStXZ;
  const pal = f.paopao.palette;
  let col = f.customCoat ? f.customCoat.base : pal.bodyBase;
  let inkMask = 0.0;
  let accentMask = 0.0;

  const setCol = (target, alpha, isInk = false, isAccent = false) => {
    if (alpha <= 0.001) return;
    col = mixC(col, target, alpha);
    if (isInk) inkMask = Math.max(inkMask, alpha);
    if (isAccent) accentMask = Math.max(accentMask, alpha);
  };

  const qhx = qx - f.pHead[0], qhy = qy - f.pHead[1], qhz = qz - f.pHead[2];
  if (qhz > 0.14 && nz > 0.20) {
    const fx = qhx / f.headRad[0];
    let fy = qhy / f.headRad[1];
    const lookX = clamp(f.pose.lookX || 0, -0.06, 0.06);
    const lookY = clamp(f.pose.lookY || 0, -0.045, 0.045);
    const expr = f.pose.expr;
    if (expr === FaceExpr.Shock) {
      fy *= lerp(1.0, 1.0 / Math.max(f.invSqY, 0.65), 0.95) * 0.90;
    }
    const aa = Math.max(0.015, aaWorld * 2.1);
    const faceFade = smoothstep(0.20, 0.36, nz);

    if (face.style === 'kitten') {
      const sideX = fx >= 0 ? 0.625 : -0.625;
      const sx = fx - sideX;
      const sy = fy + 0.315;
      const dS1 = sdSeg2D(sx, sy, -0.068, -0.044, -0.014, 0.040) - 0.023;
      const dS2 = sdSeg2D(sx, sy,  0.016, -0.052,  0.070, 0.032) - 0.023;
      const slashA = (1.0 - smoothstep(-aa, aa, Math.min(dS1, dS2))) * lerp(0.88, 1.0, clamp(f.pose.blush, 0, 1)) * faceFade;
      if (f.pose.blush > 0.01) {
        const bx = (Math.abs(fx) - 0.64) / 0.18;
        const by = (fy + 0.33) / 0.10;
        const ba = (1.0 - smoothstep(0.40, 1.05, Math.hypot(bx, by))) * f.pose.blush * 0.42 * faceFade;
        setCol(pal.blush, ba);
      }
      setCol(pal.blush, slashA, false, true);
    } else if (f.pose.blush > 0.01) {
      const bx = (Math.abs(fx) - 0.60) / 0.17;
      const by = (fy + 0.28) / 0.095;
      const ba = (1.0 - smoothstep(0.42, 1.05, Math.hypot(bx, by))) * f.pose.blush * 0.54 * faceFade;
      setCol(pal.blush, ba);
    }

    const hasFangs = face.style === 'fangs';
    {
      let browY = face.browY;
      if (expr === FaceExpr.Happy) browY = hasFangs ? 0.45 : 0.43;
      if (expr === FaceExpr.Shock) browY = 0.46;
      if (expr === FaceExpr.Pounce) browY = 0.35;
      if (expr === FaceExpr.Sleep) browY = 0.29;
      else if (expr === FaceExpr.Default) browY = lerp(0.29, face.browY, f.pose.eyeOpen);

      let bx = Math.abs(fx - lookX * 0.32) - face.browX;
      let by = fy - lookY * 0.32 - browY;
      if (hasFangs && expr !== FaceExpr.Sleep && expr !== FaceExpr.Shock && expr !== FaceExpr.Happy) {
        const rx = bx * 0.956 + by * 0.292;
        const ry = -bx * 0.292 + by * 0.956;
        bx = rx; by = ry;
      }
      const rxR = face.browRx;
      const ryR = face.browRy;
      const dBrow = (Math.hypot(bx / rxR, by / ryR) - 1.0) * 0.092;
      const fillA = (1.0 - smoothstep(-aa, aa, dBrow)) * faceFade;
      const rimA = (1.0 - smoothstep(0.0, aa + 0.015, Math.abs(dBrow))) * faceFade;
      const tintBrow = f.paopao.coolAccent && f.customAccent;
      const browFill = tintBrow ? f.customAccent.base : pal.browFill;
      const browEdge = tintBrow ? f.customAccent.shad : pal.browEdge;
      setCol(browFill, fillA, face.style === 'kitten', true);
      if (face.style !== 'kitten') setCol(browEdge, rimA * 0.85, false, true);
    }

    const ax = Math.abs(fx);
    const fxL = fx - lookX;
    const ex = Math.abs(fxL) - face.eyeX;
    const ey = fy - lookY;

    if (expr === FaceExpr.Default) {
      const open01 = clamp(f.pose.eyeOpen, 0, 1);
      if (face.style === 'wink' && fxL < 0.0) {
        const exW = fxL + 0.45;
        const dWink = sdSeg2D(exW, ey, -0.172, -0.112, 0.172, -0.068) - 0.036;
        setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, dWink)) * faceFade, true);
      } else {
        const halfW = face.halfW;
        const botCapCenterY = face.bottom;
        const topOpenY = face.top;
        const topClosedY = -0.235;
        const curTopY = lerp(topClosedY, topOpenY, open01);
        const lidSlope = face.slope * open01;

        if (open01 > 0.08) {
          const capTopPad = face.capPad;
          const dCap = sdSeg2D(ex, ey, 0, topOpenY + capTopPad, 0, botCapCenterY) - halfW;
          const dClip = (ey - (curTopY + lidSlope * ex)) / Math.hypot(1.0, lidSlope);
          const dEyeShape = Math.max(dCap, dClip);
          const eyeFillA = (1.0 - smoothstep(-aa, aa, dEyeShape)) * faceFade;

          const whiteEye = face.style === 'split' && fxL < 0.0;
          let eyeCol;
          if (f.customEye) {
            eyeCol = whiteEye ? mixC(f.customEye, [0.96, 0.95, 0.92], 0.75) : f.customEye;
          } else {
            const gT = clamp((ey - (botCapCenterY - halfW)) / Math.max(topOpenY - (botCapCenterY - halfW), 0.1), 0, 1);
            eyeCol = whiteEye
              ? mixC(pal.eyeWhiteBot, pal.eyeWhiteTop, gT)
              : mixC(pal.eyeBot || pal.eyeFill, pal.eyeTop || pal.eyeFill, gT);
          }
          setCol(eyeCol, eyeFillA, false, true);

          if (face.style === 'kitten') {
            const dHi = Math.hypot(ex + 0.055, ey - (curTopY - 0.115)) - 0.042;
            const dGlint = (Math.abs(ex - 0.058) + Math.abs(ey - (botCapCenterY - 0.035))) * 0.707 - 0.028;
            const hiA = (1.0 - smoothstep(-aa * 0.7, aa * 0.7, dHi)) * eyeFillA * 0.48;
            const glA = (1.0 - smoothstep(-aa * 0.7, aa * 0.7, dGlint)) * eyeFillA * 0.28;
            setCol([0.96, 0.995, 1.0], Math.max(hiA, glA), false, true);
          } else {
            const dOutline = Math.abs(dEyeShape) - face.outline;
            const outA = (1.0 - smoothstep(-aa, aa, dOutline)) * faceFade;
            setCol(whiteEye ? pal.eyeGoldRim : pal.inkDark, outA, !whiteEye, whiteEye);
          }
        }

        const archAmt = lerp(face.lid.arch[0], face.lid.arch[1], open01);
        const arch = archAmt * (ex * ex) / (halfW * halfW);
        const lidInW = halfW + lerp(face.lid.inner[0], face.lid.inner[1], open01);
        const lidOutW = halfW + lerp(face.lid.outer[0], face.lid.outer[1], open01);
        const lidThick = lerp(0.032, face.lid.thickness, open01);
        const dLid = sdSeg2D(
          ex, ey - arch,
          -lidInW, curTopY + 0.008 - lidSlope * lidInW,
          lidOutW, curTopY + 0.008 + lidSlope * lidOutW
        ) - lidThick;
        setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, dLid)) * faceFade, true);
      }
    } else if (expr === FaceExpr.Blink) {
      const curve = 0.050 * (ex * ex) / (0.21 * 0.21);
      const dBar = sdSeg2D(ex, ey - curve, -0.23, -0.22, 0.23, -0.22) - 0.032;
      setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, dBar)) * faceFade, true);
    } else if (expr === FaceExpr.Happy) {
      const dArc = sdArc2D(ex, ey, 0, -0.27, 0.27, 0.30 * PI, 0.70 * PI) - 0.036;
      setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, dArc)) * faceFade, true);
    } else if (expr === FaceExpr.Pounce) {
      const dTop = sdSeg2D(ex, ey, -0.145, -0.07, 0.145, 0.08) - 0.030;
      const dBot = sdSeg2D(ex, ey, -0.145, -0.07, 0.145, -0.22) - 0.030;
      setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, Math.min(dTop, dBot))) * faceFade, true);
    } else if (expr === FaceExpr.Shock) {

      const eyeOff = face.style === 'kitten' ? 0.43 : 0.45;
      const sSign = fx >= 0 ? 1.0 : -1.0;
      const sx = fx - sSign * eyeOff;
      const sy = fy + 0.075;
      const sr = Math.hypot(sx, sy);
      const dDisc = sr - 0.212;
      setCol([0.99, 0.99, 0.98], (1.0 - smoothstep(-aa, aa, dDisc)) * faceFade * (face.style === 'pout' ? 0.92 : 0.72), false, true);
      const spinAng = Math.atan2(sy, sx) * sSign + (f.pose.fxPhase || 0) * 7.2;
      const pitchR = 0.074;
      const turns = sr / pitchR - spinAng / TAU;
      const frac = turns - Math.floor(turns);
      const dTurn = Math.abs(frac - 0.5) * pitchR;
      const dSp = Math.min(Math.max(dTurn - 0.019, sr - 0.194), sr - 0.022);
      setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, dSp)) * faceFade, true);
    } else if (expr === FaceExpr.Sleep) {
      const dArc = hasFangs
        ? sdArc2D(ex, ey, 0, -0.04, 0.205, -0.80 * PI, -0.20 * PI) - 0.034
        : sdArc2D(ex, ey, 0, -0.02, 0.24, -0.70 * PI, -0.30 * PI) - 0.032;
      setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, dArc)) * faceFade, true);
    }

    if (expr === FaceExpr.Happy) {
      const dTongue = Math.hypot(fx / 0.150, (fy + 0.39) / 0.165) - 1.0;
      const belowLip = 1.0 - smoothstep(-0.30 - aa, -0.30 + aa, fy);
      setCol(pal.tongue, (1.0 - smoothstep(-aa, aa, dTongue * 0.14)) * belowLip * faceFade, false, true);
      setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, Math.abs(dTongue * 0.14) - 0.022)) * belowLip * faceFade, true);
      const dW = sdArc2D(ax, fy, 0.100, -0.255, 0.100, -0.92 * PI, -0.08 * PI) - 0.025;
      setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, dW)) * faceFade, true);
      if (hasFangs || face.style === 'kitten') {
        const dFang = sdTriangle2D(fx, fy, 0.052, -0.338, 0.126, -0.332, 0.090, -0.440);
        setCol([1, 1, 1], (1.0 - smoothstep(-aa, aa, dFang)) * faceFade, false, true);
        setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, Math.abs(dFang) - 0.014)) * faceFade * 0.90, true);
      }
    } else if (expr === FaceExpr.Shock) {

      const mx = clamp(fx, -0.155, 0.155);
      const mPhase = (f.pose.fxPhase || 0) * 4.5;
      const my = -0.350 + 0.026 * Math.sin(mx * 23.0 + mPhase);
      const slope = 0.026 * 23.0 * Math.cos(mx * 23.0 + mPhase);
      const dWave = Math.hypot(fx - mx, (fy - my) / Math.hypot(1.0, slope * 0.65)) - 0.022;
      setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, dWave)) * faceFade, true);
    } else if (face.style === 'pout') {

      const dPout = sdArc2D(fx, fy, 0.0, -0.445, 0.098, 0.18 * PI, 0.82 * PI) - 0.024;
      setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, dPout)) * faceFade, true);
    } else if (face.style === 'split') {
      const dFrown = sdSeg2D(ax, fy, 0.0, -0.312, 0.078, -0.366) - 0.021;
      setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, dFrown)) * faceFade, true);
    } else {
      if (face.style === 'wink' && expr !== FaceExpr.Sleep) {
        const bx0 = fx + 0.155, by0 = fy + 0.285;
        const rx = bx0 * 0.900 - by0 * 0.436;
        const ry = bx0 * 0.436 + by0 * 0.900;
        const dBlep = (Math.hypot(rx / 0.066, ry / 0.052) - 1.0) * 0.054;
        setCol([0.957, 0.549, 0.490], (1.0 - smoothstep(-aa, aa, dBlep)) * faceFade, false, true);
        setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, Math.abs(dBlep) - 0.018)) * faceFade, true);
      }
      const dW = sdArc2D(ax, fy, 0.088, -0.292, 0.088, -0.92 * PI, -0.10 * PI) - 0.022;
      setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, dW)) * faceFade, true);
      if (hasFangs && expr === FaceExpr.Sleep) {
        const dLine = sdSeg2D(fx, fy, 0.125, -0.355, 0.145, -0.468) - 0.024;
        const dDrop = Math.hypot((fx - 0.148) / 0.056, (fy + 0.492) / 0.064) - 1.0;
        const dDrool = Math.min(dLine, dDrop * 0.056);
        setCol(pal.drool, (1.0 - smoothstep(-aa, aa, dDrool)) * faceFade * 0.95, false, true);
        const dSpec = Math.hypot(fx - 0.132, fy + 0.478) - 0.018;
        setCol([1, 1, 1], (1.0 - smoothstep(-aa, aa, dSpec)) * faceFade * 0.78, false, true);
        setCol(pal.inkDark, (1.0 - smoothstep(-aa, aa, Math.abs(dDrool) - 0.018)) * faceFade * 0.90, true);
      }
    }
  }

  if (f.paopao.marking === 'cloud') {
    const dPat = evalDuskWaistRelief(f, qx, qy, qz);
    if (dPat < 0.026) {
      const aa = Math.max(0.006, aaWorld * 1.35);
      const fadeY = smoothstep(0.08, 0.15, qy);
      const baseShadow = (1.0 - smoothstep(0.001, 0.022, dPat)) * smoothstep(-0.005, 0.003, dPat) * fadeY;
      setCol([0.13, 0.15, 0.18], baseShadow * 0.62);
      const strokeA = (1.0 - smoothstep(-aa, aa, dPat - 0.002)) * fadeY;
      if (strokeA > 0.005) {
        const topFlat = 1.0 - smoothstep(-0.015, -0.002, dPat);
        const ridgeCol = mixC(pal.waistFill, [0.98, 0.91, 0.75], topFlat * 0.34);
        setCol(ridgeCol, strokeA * 0.98, false, true);
      }
    }
  } else if (f.paopao.marking === 'flame') {
    const centerZ = lerp(-0.26, 0.03, f.longAmt);
    const centerY = lerp(0.44, 0.62, f.longAmt);
    const dz = qz - centerZ, dy = qy - centerY;
    const uLocal = dz * f.waistCos + dy * f.waistSin;
    const vLocal = -dz * f.waistSin + dy * f.waistCos;
    if (qy > 0.07 && uLocal < 0.36) {
      const u = uLocal - vLocal * lerp(0.20, 0.0, f.longAmt);
      const v = vLocal;
      if (Math.abs(u) < 0.175 && Math.abs(v) < 0.98) {
        const aa = Math.max(0.008, aaWorld * 1.40);
        const dSash = Math.max(Math.abs(u) - 0.145, Math.abs(v) - 0.95);
        const sashA = 1.0 - smoothstep(-aa, aa, dSash);
        if (sashA > 0.005) {
          const flankVis = smoothstep(0.28, 0.48, Math.abs(nx));
          let whiteCutA = 0.0;
          if (flankVis > 0.005 && Math.abs(v) < 0.22) {
            const dCut = Math.min(
              sdSeg2D(u, v, -0.092, -0.132, -0.092,  0.132),
              sdSeg2D(u, v, -0.092,  0.132,  0.092,  0.132),
              sdSeg2D(u, v,  0.092,  0.132,  0.092, -0.132),
              sdSeg2D(u, v,  0.092, -0.132, -0.030, -0.132),
              sdSeg2D(u, v, -0.030, -0.132, -0.030,  0.052),
              sdSeg2D(u, v, -0.030,  0.052,  0.036,  0.052),
              sdSeg2D(u, v,  0.036,  0.052,  0.036, -0.042)
            ) - 0.022;
            whiteCutA = (1.0 - smoothstep(-aa, aa, dCut)) * flankVis;
          }
          const sashBase = f.customAccent ? f.customAccent.base : pal.sashRed;
          const bodyBase = f.customCoat ? f.customCoat.base : pal.bodyBase;
          setCol(mixC(sashBase, bodyBase, whiteCutA), sashA, false, true);
        }
      }
    }
  } else if (f.paopao.marking === 'ribbons') {
    const centerZ = lerp(0.46, 0.14, f.longAmt);
    const centerY = lerp(0.47, 1.50, f.longAmt);
    const dz = qz - centerZ, dy = qy - centerY;
    const uLocal = dz * f.waistCos + dy * f.waistSin;
    const vLocal = -dz * f.waistSin + dy * f.waistCos;
    if (Math.abs(uLocal) < 0.21) {
      const halfW = 0.142;
      const x = -uLocal / halfW;
      const ax = Math.abs(qx - spineOffset(f.spineBend, qz));
      const s = (ax + Math.abs(vLocal) < 1e-5) ? 0.0 : Math.atan2(ax, vLocal) * 0.37;
      const y = (0.55 - s) / halfW;
      const dSash = evalLongNianSash(x, y) * halfW;
      const aa = Math.max(0.007, aaWorld * 1.35);
      const sashA = 1.0 - smoothstep(-aa, aa, dSash);
      if (sashA > 0.005) {
        const sashBase = f.customAccent ? f.customAccent.base : pal.sashRed;
        setCol(sashBase, sashA, false, true);
      }
    }
  } else if (f.paopao.marking === 'petals') {

    if (Math.abs(nx) > 0.42) {
      const centerZ = lerp(-0.19, 0.02, f.longAmt);
      const centerY = lerp(0.44, 0.62, f.longAmt);
      const dz = qz - centerZ, dy = qy - centerY;
      const u = dz * f.waistCos + dy * f.waistSin;
      const v = -dz * f.waistSin + dy * f.waistCos;
      if (Math.abs(u) < 0.16 && Math.abs(v) < 0.26) {
        const sideFade = smoothstep(0.42, 0.60, Math.abs(nx));
        const aa = Math.max(0.008, aaWorld * 1.35);
        const dDia1 = (Math.abs(u) + Math.abs(v)) * 0.707 - 0.068;
        const dDia2 = (Math.abs(u) + Math.abs(Math.abs(v) - 0.125)) * 0.707 - 0.042;
        const dAll = Math.min(dDia1, dDia2);
        const fillCol = f.customAccent ? f.customAccent.base : pal.waistFill;
        const edgeCol = f.customAccent ? f.customAccent.shad : pal.waistEdge;
        setCol(fillCol, (1.0 - smoothstep(-aa, aa, dAll)) * sideFade * 0.78, false, true);
        setCol(edgeCol, (1.0 - smoothstep(-aa, aa, Math.abs(dAll) - 0.008)) * sideFade * 0.55, false, true);
      }
    }
  } else if (f.paopao.marking === 'checks' && Math.abs(nx) > 0.34) {

    const centerZ = lerp(-0.15, 0.04, f.longAmt);
    const centerY = lerp(0.46, 0.66, f.longAmt);
    const dz = qz - centerZ, dy = qy - centerY;
    const u = dz * f.waistCos + dy * f.waistSin;
    const v = -dz * f.waistSin + dy * f.waistCos;
    const cell = 0.128, halfGrid = cell * 1.5;
    if (Math.abs(u) < halfGrid + 0.025 && Math.abs(v) < halfGrid + 0.025) {
      const sideFade = smoothstep(0.34, 0.54, Math.abs(nx));
      const aa = Math.max(0.008, aaWorld * 1.35);
      const halfBox = cell * 0.485;
      const cells = [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]];
      let minD = 1e6;
      for (let i = 0; i < 5; i++) {
        const cu = Math.abs(u - cells[i][0] * cell) - (halfBox - 0.009);
        const cv = Math.abs(v - cells[i][1] * cell) - (halfBox - 0.009);
        const dBox = Math.hypot(Math.max(cu, 0), Math.max(cv, 0)) + Math.min(Math.max(cu, cv), 0) - 0.009;
        if (dBox < minD) minD = dBox;
      }
      setCol(pal.checkFill, (1.0 - smoothstep(-aa, aa, minD)) * sideFade);
      setCol(pal.checkEdge, (1.0 - smoothstep(-aa, aa, Math.abs(minD) - 0.009)) * sideFade * 0.85);
    }
  } else if (f.paopao.marking === 'crest' && Math.abs(nx) > 0.42) {
    const centerZ = lerp(-0.15, 0.04, f.longAmt);
    const centerY = lerp(0.44, 0.64, f.longAmt);
    const dz = qz - centerZ, dy = qy - centerY;
    const u = dz * f.waistCos + dy * f.waistSin;
    const v = -dz * f.waistSin + dy * f.waistCos;
    if (Math.abs(u) < 0.27 && Math.abs(v) < 0.27) {
      const sideFade = smoothstep(0.42, 0.62, Math.abs(nx));
      const aa = Math.max(0.007, aaWorld * 1.35);
      const dH = sdSeg2D(u, v, -0.215, 0.0, 0.215, 0.0) - 0.017;
      const dV = sdSeg2D(u, v, 0.0, -0.220, 0.0, 0.220) - 0.017;
      const dHub = (Math.abs(u) + Math.abs(v)) * 0.7071 - 0.068;
      const dStar = smin(Math.min(dH, dV), dHub, 0.018);
      const dHole = 0.032 - Math.hypot(u, v);
      const dAll = Math.max(dStar, dHole);
      const fillCol = f.customAccent ? f.customAccent.base : pal.waistFill;
      const edgeCol = f.customAccent ? f.customAccent.shad : pal.waistEdge;
      setCol(fillCol, (1.0 - smoothstep(-aa, aa, dAll)) * sideFade * 0.94, false, true);
      setCol(edgeCol, (1.0 - smoothstep(-aa, aa, Math.abs(dAll) - 0.007)) * sideFade * 0.72, false, true);
    }
  }

  return { col, inkMask, accentMask };
}

function calcNormalPart(f, px, py, pz, mat, d0) {
  const e = 0.0035;
  const part = partOfMat(mat);
  const qx = px * f.invStXZ, qy = py * f.invSqY, qz = pz * f.invStXZ;
  const dx = evalPart(f, part, qx + e * f.invStXZ, qy, qz) - d0;
  const dy = evalPart(f, part, qx, qy + e * f.invSqY, qz) - d0;
  const dz = evalPart(f, part, qx, qy, qz + e * f.invStXZ) - d0;
  const l = Math.hypot(dx, dy, dz);
  return l > 1e-6 ? [dx / l, dy / l, dz / l] : [0, 1, 0];
}

function shadeHit(f, h, aaWorld) {
  const pal = f.paopao.palette;
  let base, lit, shad;
  let isGlossyBead = false;
  let keepUnshaded = 0.0;

  if (h.mat === MAT_BODY) {
    const res = evalBodyAlbedo(f, h.px, h.py, h.pz, h.nx, h.ny, h.nz, aaWorld);
    base = res.col;
    keepUnshaded = res.inkMask;
    if (keepUnshaded > 0.96) return base;
    if (f.paopao.material === 'ink') {

      const warmC = clamp((base[0] - base[2]) * 2.2, 0, 1);
      const bodyLit = f.customCoat ? f.customCoat.lit : pal.bodyLit;
      const bodyShad = f.customCoat ? f.customCoat.shad : pal.bodyShad;
      const baseLit = mixC(base, [1, 1, 1], 0.25);
      const baseShad = [base[0] * 0.72, base[1] * 0.74, base[2] * 0.78];
      lit = res.accentMask > 0.2 ? mixC(baseLit, [1, 0.96, 0.88], warmC * 0.25) : mixC(bodyLit, baseLit, 0.35);
      shad = res.accentMask > 0.2 ? baseShad : mixC(bodyShad, baseShad, 0.35);
    } else if (f.paopao.material === 'scarlet' || f.paopao.material === 'rose') {
      const redC = clamp((base[0] - base[2]) * 2.2, 0, 1);
      lit = mixC(mixC(base, [1, 1, 1], 0.35), pal.redLit, redC);
      shad = mixC([base[0] * 0.895, base[1] * 0.870, base[2] * 0.850], pal.redShad, redC * 0.80);
    } else if (f.paopao.material === 'ash') {
      lit = mixC(base, [1, 1, 1], 0.32);
      shad = [base[0] * 0.880, base[1] * 0.872, base[2] * 0.862];
    } else {
      lit = mixC(base, [1, 1, 1], 0.35);
      shad = [base[0] * 0.855, base[1] * 0.885, base[2] * 0.915];
    }
  } else if (h.mat === MAT_HORN) {
    if (f.paopao.horns.gradient === 'aqua') {
      const acc = f.customAccent;
      const tipGlow = smoothstep(0.55, 0.95, clamp(h.aux, 0, 1)) * 0.22;
      base = acc ? acc.base : mixC(pal.accentBase, pal.accentLit, tipGlow);
      lit = acc ? acc.lit : pal.accentLit;
      shad = acc ? acc.shad : pal.accentShad;
    } else if (f.paopao.horns.gradient === 'grey') {
      const tipGlow = smoothstep(0.55, 0.95, clamp(h.aux, 0, 1)) * 0.14;
      base = mixC(pal.hornBase, pal.hornLit, tipGlow);
      lit = pal.hornLit;
      shad = pal.hornShad;
    } else if (f.paopao.horns.gradient === 'red') {
      const acc = f.customAccent;
      const tipGlow = smoothstep(0.55, 0.95, clamp(h.aux, 0, 1)) * 0.25;
      base = acc ? acc.base : mixC(pal.redBase, [0.91, 0.35, 0.20], tipGlow);
      lit = acc ? acc.lit : pal.redLit;
      shad = acc ? acc.shad : pal.redShad;
    } else if (f.paopao.horns.gradient === 'green') {

      const g = smoothstep(0.24, 0.86, clamp(h.aux, 0, 1));
      const hiB = f.customAccent ? mixC(pal.hornHiBase, f.customAccent.shad, 0.55) : pal.hornHiBase;
      const hiL = f.customAccent ? mixC(pal.hornHiLit, f.customAccent.base, 0.55) : pal.hornHiLit;
      const hiS = f.customAccent ? mixC(pal.hornHiShad, f.customAccent.shad, 0.65) : pal.hornHiShad;
      base = mixC(pal.hornLoBase, hiB, g);
      lit  = mixC(pal.hornLoLit, hiL, g);
      shad = mixC(pal.hornLoShad, hiS, g);
    } else {
      const g = clamp(h.aux, 0, 1);
      if (g < 0.54) {
        base = pal.yelBase; lit = pal.yelLit; shad = pal.yelShad;
      } else if (g < 0.68) {
        const t = smoothstep(0.54, 0.68, g);
        base = mixC(pal.yelBase, pal.hornMid, t);
        lit = mixC(pal.yelLit, pal.hornBLit, t * 0.7);
        shad = mixC(pal.yelShad, pal.hornBShad, t * 0.6);
      } else {
        const t = smoothstep(0.68, 0.82, g);
        base = mixC(pal.hornMid, f.customAccent ? f.customAccent.base : pal.hornBlue, t);
        lit = mixC(pal.hornMid, f.customAccent ? f.customAccent.lit : pal.hornBLit, t);
        shad = f.customAccent ? f.customAccent.shad : pal.hornBShad;
      }
    }
  } else if (h.mat === MAT_BEAD) {
    if (f.paopao.ornament.kind === 'knot') {

      const qy = h.py * f.invSqY;
      const groove = 0.5 + 0.5 * Math.sin(qy * 215.0);
      base = mixC(pal.cordShad, pal.cordBase, 0.50 + 0.50 * groove);
      lit = pal.cordLit;
      shad = pal.cordShad;
    } else if (f.paopao.ornament.kind === 'double') {

      if (h.px < 0.0) {
        base = pal.beadBase; lit = pal.beadLit; shad = pal.beadShad;
      } else {
        base = pal.blueBase; lit = pal.blueLit; shad = pal.blueShad;
      }
      isGlossyBead = true;
    } else if (f.paopao.ornament.kind === 'stones') {
      const qx = h.px * f.invStXZ, qy = h.py * f.invSqY, qz = h.pz * f.invStXZ;
      const pb = mulT3(f.rightBeadBasis, qx - f.rightBeadCenter[0], qy - f.rightBeadCenter[1], qz - f.rightBeadCenter[2]);
      const ang = Math.atan2(pb[2], pb[0]);
      const k = ((Math.round(ang * (13.0 / TAU)) % 13) + 13) % 13;
      const isWhite = (k === 1 || k === 5 || k === 9) && sdBeadRing13(pb[0], pb[1], pb[2], 0.232, 0.052) <= sdTorusY(pb[0], pb[1], pb[2], 0.232, 0.013) + 0.004;
      if (isWhite) {
        base = pal.beadWhiteBase; lit = pal.beadWhiteLit; shad = pal.beadWhiteShad;
      } else {
        base = pal.beadBlackBase; lit = pal.beadBlackLit; shad = pal.beadBlackShad;
      }
      isGlossyBead = true;
    } else {
      base = pal.beadBase; lit = pal.beadLit; shad = pal.beadShad;
      isGlossyBead = f.paopao.ornament.kind !== 'gourd';
    }
  } else if (h.mat === MAT_CORD) {
    if (f.paopao.ornament.kind === 'gourd') {
      const braid = 0.5 + 0.5 * Math.sin((h.px + h.py + h.pz) * 115.0);
      base = mixC(pal.cordBase, pal.cordLit, braid * 0.22);
      lit = pal.cordLit;
      shad = pal.cordShad;
    } else if (f.paopao.ornament.kind === 'stones') {
      const qx = h.px * f.invStXZ, qy = h.py * f.invSqY, qz = h.pz * f.invStXZ;
      const [dBand, dBuckle] = evalWangTailStrap(f, qx, qy, qz);
      if (dBuckle < dBand + 0.004) {
        base = pal.buckleBase; lit = pal.buckleLit; shad = pal.buckleShad;
      } else {
        base = pal.strapBase; lit = pal.strapLit; shad = pal.strapShad;
      }
      isGlossyBead = true;
    } else if (f.paopao.ornament.kind === 'double') {
      base = pal.blueBase; lit = pal.blueLit; shad = pal.blueShad;
    } else {
      base = pal.cordBase; lit = pal.cordLit; shad = f.paopao.ornament.kind === 'pendant' ? pal.outline : pal.cordShad;
    }
  } else if (h.mat === MAT_TAG) {
    if (f.paopao.ornament.kind === 'knot') {

      const qx = h.px * f.invStXZ, qy = h.py * f.invSqY, qz = h.pz * f.invStXZ;
      const pt = mulT3(f.leftTagBasis, qx - f.leftTagAnchor[0], qy - f.leftTagAnchor[1], qz - f.leftTagAnchor[2]);
      const py = pt[1] + 0.209;
      const pz = pt[2];
      const splitW = Math.max(0.009, aaWorld * 1.35);
      const goldFrac = smoothstep(0.052 - splitW, 0.052 + splitW, py);
      base = mixC(pal.tagRedBase, pal.tagGoldBase, goldFrac);
      lit = mixC(pal.tagRedLit, pal.tagGoldLit, goldFrac);
      shad = mixC(pal.tagRedShad, pal.tagGoldShad, goldFrac);

      if (goldFrac > 0.1) {
        const d1 = sdSeg2D(pz, py, -0.052, 0.174,  0.048, 0.174);
        const d2 = sdSeg2D(pz, py,  0.048, 0.174, -0.048, 0.110);
        const d3 = sdSeg2D(pz, py, -0.048, 0.110,  0.050, 0.110);
        const d4 = sdSeg2D(pz, py,  0.050, 0.110, -0.015, 0.066);
        const dGlyph = Math.min(d1, d2, d3, d4) - 0.014;
        const gA = (1.0 - smoothstep(-splitW, splitW, dGlyph)) * goldFrac;
        base = mixC(base, pal.tagRedBase, gA);
        lit = mixC(lit, pal.tagRedLit, gA);
        shad = mixC(shad, pal.tagRedShad, gA);

        const dEye = Math.hypot(pz, py - 0.186) - 0.013;
        const eyeA = 1.0 - smoothstep(-splitW * 0.6, splitW * 0.6, dEye);
        base = mixC(base, [0.32, 0.18, 0.10], eyeA * 0.85);
      }

      const stitchW = Math.max(0.009, aaWorld * 1.15);
      const stitchA = 1.0 - smoothstep(0.0, stitchW, h.aux);
      base = mixC(base, [0.95, 0.94, 0.91], stitchA * 0.68);
    } else if (f.paopao.ornament.kind === 'pendant') {
      const qx = h.px * f.invStXZ, qy = h.py * f.invSqY, qz = h.pz * f.invStXZ;
      const pt = mulT3(f.leftTagBasis, qx - f.leftTagAnchor[0], qy - f.leftTagAnchor[1], qz - f.leftTagAnchor[2]);
      const py = pt[1] + 0.192;
      const pz = pt[2];
      const splitW = Math.max(0.010, aaWorld * 1.4);
      const goldFrac = smoothstep(0.052 - splitW, 0.052 + splitW, py);
      base = mixC(pal.redBase, pal.goldBase, goldFrac);
      lit = mixC(pal.redLit, pal.goldLit, goldFrac);
      shad = mixC(pal.redShad, pal.goldShad, goldFrac);

      if (goldFrac > 0.1) {
        const dSeal = Math.min(
          sdSeg2D(pz, py, -0.036, 0.146, 0.036, 0.146),
          sdSeg2D(pz, py, 0.0, 0.166, 0.0, 0.088),
          sdSeg2D(pz, py, -0.032, 0.104, 0.032, 0.104)
        ) - 0.010;
        const sA = (1.0 - smoothstep(-splitW, splitW, dSeal)) * goldFrac * 0.85;
        base = mixC(base, pal.redBase, sA);
        lit = mixC(lit, pal.redLit, sA);
      }
      const divLine = 1.0 - smoothstep(0.0, splitW * 1.15, Math.abs(py - 0.052));
      base = mixC(base, pal.outline, divLine * 0.55);
    } else if (f.paopao.ornament.kind === 'double') {

      const qx = h.px * f.invStXZ, qy = h.py * f.invSqY, qz = h.pz * f.invStXZ;
      const pt = mulT3(f.leftTagBasis, qx - f.leftTagAnchor[0], qy - f.leftTagAnchor[1], qz - f.leftTagAnchor[2]);
      const py = pt[1] + 0.189;
      const splitW = Math.max(0.009, aaWorld * 1.35);
      const blueFrac = smoothstep(0.096 - splitW, 0.096 + splitW, py);
      base = mixC(pal.tagYelBase, pal.blueBase, blueFrac);
      lit  = mixC(pal.tagYelLit,  pal.blueLit,  blueFrac);
      shad = mixC(pal.tagYelShad, pal.blueShad, blueFrac);
      const divLine = 1.0 - smoothstep(0.0, splitW * 1.25, Math.abs(py - 0.096));
      base = mixC(base, pal.outline, divLine * 0.78);
    } else if (f.paopao.ornament.kind === 'gourd') {
      if (h.aux < 0.5) {
        const qx = h.px * f.invStXZ, qy = h.py * f.invSqY, qz = h.pz * f.invStXZ;
        const pt = mulT3(f.leftTagBasis, qx - f.leftTagAnchor[0], qy - f.leftTagAnchor[1], qz - f.leftTagAnchor[2]);
        const rib = 0.5 + 0.5 * Math.cos(Math.atan2(pt[2], pt[0]) * 6.0);
        base = mixC(pal.gourdBase, pal.gourdLit, rib * 0.14);
        lit = pal.gourdLit;
        shad = pal.gourdShad;
      } else {
        const strand = 0.5 + 0.5 * Math.sin((h.px * 130.0 + h.pz * 130.0));
        base = mixC(pal.tasselBase, pal.tasselLit, strand * 0.28);
        lit = pal.tasselLit;
        shad = pal.tasselShad;
      }
    } else if (f.paopao.ornament.kind === 'stones') {
      if (h.aux > 0.5) {
        base = mixC(pal.tasselBase, pal.tasselLit, 0.20);
        lit = pal.tasselLit;
        shad = pal.tasselShad;
      } else {
        const qx = h.px * f.invStXZ, qy = h.py * f.invSqY, qz = h.pz * f.invStXZ;
        const pt = mulT3(f.leftTagBasis, qx - f.leftTagAnchor[0], qy - f.leftTagAnchor[1], qz - f.leftTagAnchor[2]);
        const rib = 0.5 + 0.5 * Math.sin(pt[2] * 92.0);
        base = mixC(pal.tasselShad, pal.tasselBase, 0.72 + 0.28 * rib);
        lit = pal.tasselLit;
        shad = pal.tasselShad;
      }
    } else {
      const qx = h.px * f.invStXZ, qy = h.py * f.invSqY, qz = h.pz * f.invStXZ;
      const pt = mulT3(f.leftTagBasis, qx - f.leftTagAnchor[0], qy - f.leftTagAnchor[1], qz - f.leftTagAnchor[2]);
      const py = pt[1] + 0.232;
      const hemW = Math.max(0.009, aaWorld * 1.3);
      const hemA = 1.0 - smoothstep(-hemW, hemW, Math.abs(py + 0.182) - 0.011);
      base = mixC(pal.tagBase, pal.yelBase, hemA * 0.80);
      lit  = mixC(pal.tagLit,  pal.yelLit,  hemA * 0.80);
      shad = mixC(pal.tagShad, pal.yelShad, hemA * 0.80);
    }
  } else if (h.mat === MAT_SPIKE || h.mat === MAT_FOOT) {
    if (f.paopao.material === 'ink' || f.paopao.material === 'sky') {
      const acc = f.customAccent;
      base = acc ? acc.base : pal.accentBase;
      lit = acc ? acc.lit : pal.accentLit;
      shad = acc ? acc.shad : pal.accentShad;
    } else if (f.paopao.material === 'scarlet' || f.paopao.material === 'rose') {
      const acc = f.customAccent;
      base = acc ? acc.base : pal.redBase;
      lit = acc ? acc.lit : pal.redLit;
      shad = acc ? acc.shad : pal.redShad;
    } else if (f.paopao.material === 'jade') {
      const acc = f.customAccent;
      base = acc ? acc.base : pal.greenBase;
      lit = acc ? acc.lit : pal.greenLit;
      shad = acc ? acc.shad : pal.greenShad;
    } else if (f.paopao.material === 'ash') {
      if (h.mat === MAT_SPIKE) {
        const acc = f.customAccent;
        base = acc ? acc.base : pal.spikeBase;
        lit = acc ? acc.lit : pal.spikeLit;
        shad = acc ? acc.shad : pal.spikeShad;
      } else {
        const qx = h.px * f.invStXZ, qy = h.py * f.invSqY, qz = h.pz * f.invStXZ;
        const d0 = sdEllipsoid(qx - f.footC[0][0], qy - f.footC[0][1], qz - f.footC[0][2], f.footR[0][0], f.footR[0][1], f.footR[0][2]);
        const d1 = sdEllipsoid(qx - f.footC[1][0], qy - f.footC[1][1], qz - f.footC[1][2], f.footR[1][0], f.footR[1][1], f.footR[1][2]);
        const d2 = sdEllipsoid(qx - f.footC[2][0], qy - f.footC[2][1], qz - f.footC[2][2], f.footR[2][0], f.footR[2][1], f.footR[2][2]);
        const d3 = sdEllipsoid(qx - f.footC[3][0], qy - f.footC[3][1], qz - f.footC[3][2], f.footR[3][0], f.footR[3][1], f.footR[3][2]);
        if (d0 <= Math.min(d1, Math.min(d2, d3)) + 1e-4) {
          base = pal.footGrayBase; lit = pal.footGrayLit; shad = pal.footGrayShad;
        } else {
          base = pal.footPeachBase; lit = pal.footPeachLit; shad = pal.footPeachShad;
        }
      }
    } else {
      base = pal.yelBase; lit = pal.yelLit; shad = pal.yelShad;
    }
  } else if (h.mat === MAT_TAIL) {
    const acc = f.customAccent;
    base = (acc && f.paopao.material !== 'ash') ? acc.base : ((f.paopao.material === 'ink' || f.paopao.material === 'sky') ? pal.accentBase : pal.tailBase);
    lit = (acc && f.paopao.material !== 'ash') ? acc.lit : ((f.paopao.material === 'ink' || f.paopao.material === 'sky') ? pal.accentLit : pal.tailLit);
    shad = (acc && f.paopao.material !== 'ash') ? acc.shad : ((f.paopao.material === 'ink' || f.paopao.material === 'sky') ? pal.accentShad : pal.tailShad);
    const swirl = (acc && f.paopao.material !== 'ash') ? acc.shad : ((f.paopao.material === 'ink' || f.paopao.material === 'sky') ? pal.accentSwirl : pal.tailSwirl);
    if (h.aux > 0.02) {
      base = mixC(base, swirl, h.aux * 0.88);
      lit = mixC(lit, shad, h.aux * 0.78);
    }
  } else {
    return pal.bodyBase;
  }

  let c;
  if (!f.lit) {
    c = base;
  } else {
    const ndl = h.nx * f.lightDirLocal[0] + h.ny * f.lightDirLocal[1] + h.nz * f.lightDirLocal[2];
    const wrap = clamp(ndl * 0.55 + 0.55, 0, 1);
    const shadeBand = lerp(wrap, smoothstep(0.18, 0.78, wrap), 0.45);
    const bellyAO = smoothstep(-0.85, 0.25, h.ny);
    const totalLit = clamp(shadeBand * h.ao * lerp(0.75, 1.0, bellyAO), 0, 1);

    c = totalLit < 0.68
      ? mixC(shad, base, totalLit / 0.68)
      : mixC(base, lit, (totalLit - 0.68) / 0.32);

    const ndv = clamp(-(h.ncx * h.rdcx + h.ncy * h.rdcy + h.ncz * h.rdcz), 0, 1);
    const rim = Math.pow(1.0 - ndv, 2.8) * smoothstep(-0.2, 0.7, h.ncy);
    c = mixC(c, lit, rim * (isGlossyBead ? 0.50 : f.paopao.material === 'ink' ? 0.28 : 0.22));

    if (isGlossyBead) {
      const hx = f.lightDirLocal[0] - h.rdlx;
      const hy = f.lightDirLocal[1] - h.rdly;
      const hz = f.lightDirLocal[2] - h.rdlz;
      const hl = Math.hypot(hx, hy, hz) || 1;
      const spec = Math.pow(clamp((h.nx * hx + h.ny * hy + h.nz * hz) / hl, 0, 1), 32.0);
      c = mixC(c, [1, 1, 1], spec * 0.95);
      c = mixC(c, pal.outline, smoothstep(0.42, 0.12, ndv) * 0.38);
    }
  }

  if (keepUnshaded > 0.001) {
    c = mixC(c, base, keepUnshaded);
  }

  if (h.mat === MAT_TAG && f.paopao.ornament.kind !== 'knot' && f.paopao.ornament.kind !== 'gourd' && f.paopao.ornament.kind !== 'stones') {
    const borderW = Math.max(0.010, aaWorld * 1.15);
    const tagRim = 1.0 - smoothstep(0.0, borderW, h.aux);
    c = mixC(c, pal.outline, tagRim * (f.paopao.ornament.kind === 'double' ? 0.78 : 0.62));
  }

  const seamWidth = Math.max(0.011, aaWorld * 1.25);
  if (h.seamDist < seamWidth && h.otherMat !== MAT_NONE && f.outlineScale > 0.05) {
    const n2 = calcNormalPart(f, h.px, h.py, h.pz, h.otherMat, h.otherDist);
    const ndot = h.nx * n2[0] + h.ny * n2[1] + h.nz * n2[2];
    if (ndot < 0.65) {
      const normSep = Math.max(Math.hypot(h.nx - n2[0], h.ny - n2[1], h.nz - n2[2]), 0.35);
      const trueSeam = h.seamDist / normSep;
      if (trueSeam < seamWidth) {
        const seamA = (1.0 - smoothstep(0.0, seamWidth, trueSeam)) * smoothstep(0.65, 0.25, ndot);
        c = mixC(c, pal.outline, seamA * 0.48 * Math.min(1, f.outlineScale));
      }
    }
  }
  return c;
}

function evalGroundShadow(f, cx, cy) {
  const plane = f.shadowPlane, shape = f.shadowShape;
  const w = 1 + cy * plane[1];
  if (w <= 0) return 0;
  const z = -cy * plane[0];
  const side = (cx * plane[2] - z * plane[3]) / w;
  const forward = (cx * plane[3] + z * plane[2]) / w;
  const r = Math.hypot(side * shape[0], (forward + shape[2]) * shape[1]);
  return (1 - smoothstep(0.35, 1.05, r)) * shape[3];
}

function evalTrail(f, cx, cy) {
  if (f.trailVis <= 0.01) return null;
  const dx = cx - f.trailAnchor[0], dy = cy - f.trailAnchor[1];
  const lx = dx * f.trailDir[0] + dy * f.trailDir[1];
  const ly = dx * f.trailPerp[0] + dy * f.trailPerp[1];
  const L = f.trailLenScale;
  const aa = f.invPxPerUnit * 1.4;
  const pal = f.paopao.palette;

  if (f.paopao.fx.trail === 'ink') {

    if (lx < -0.10 || lx > 1.05 * L + 0.08 || Math.abs(ly) > 0.48) return null;
    const ph = f.pose.fxPhase * 15.0;
    const w1 = 0.055 * Math.sin(lx * 7.5 - ph);
    const w2 = 0.032 * Math.cos(lx * 11.0 - ph * 1.25);
    const dInk = sdTaperedSeg2D(lx, ly - w1, 0.0, 0.0, 0.94 * L, 0.02 + w2, 0.175, 0.022);
    const dTeal = sdTaperedSeg2D(lx, ly - w1 * 0.8, 0.04, 0.035, 0.80 * L, 0.05 + w2, 0.105, 0.014);
    const dGold = sdTaperedSeg2D(lx, ly - w1 * 1.15, 0.08, -0.045, 0.68 * L, -0.03 - w2 * 0.6, 0.048, 0.008);
    let dDrops = 1e5;
    for (let i = 0; i < 4; i++) {
      const u = (f.pose.fxPhase * 2.1 + i * 0.25) % 1.0;
      const sx = lerp(0.42, 0.96, u) * L;
      const sy = ((i & 1) ? 0.21 : -0.19) + 0.05 * Math.sin(u * TAU + i * 1.6);
      const sr = lerp(0.046, 0.016, u);
      const dd = Math.hypot(lx - sx, ly - sy) - sr;
      if (dd < dDrops) dDrops = dd;
    }
    const dAll = Math.min(dInk, dDrops);
    const stickPad = f.stickerBorder ? 0.030 : 0.012;
    const outA = 1.0 - smoothstep(-aa, aa, dAll - stickPad);
    if (outA <= 0.01) return null;
    const invO = 1.0 / Math.max(outA, 1e-4);
    const inkA = 1.0 - smoothstep(-aa, aa, dAll);
    const tealA = 1.0 - smoothstep(-aa, aa, dTeal);
    const goldA = 1.0 - smoothstep(-aa, aa, dGold);
    let c = f.stickerBorder ? mixC(pal.sticker, [0.16, 0.20, 0.24], inkA * invO) : [0.16, 0.20, 0.24];
    c = mixC(c, pal.accentLit, tealA * invO * 0.92);
    c = mixC(c, pal.tagGoldLit, goldA * invO * 0.95);
    return { col: c, a: outA * f.trailVis * 0.94 };
  }

  if (f.paopao.fx.trail === 'sparks') {
    if (lx < -0.14 || lx > 1.04 * L + 0.08 || Math.abs(ly) > 0.52) return null;
    const ph = f.pose.fxPhase * 19.0;
    const s1 = Math.sin(ph), c1 = Math.cos(ph * 0.85);
    const s2 = Math.sin(ph * 1.35 + 1.1), c2 = Math.cos(ph * 1.20 + 0.6);
    const s3 = Math.sin(ph * 1.55 + 2.4);
    const dBelly = sdTaperedSeg2D(lx, ly, 0, 0, 0.46 * L, 0.01 + 0.025 * s1, 0.175, 0.242);
    const dLance = sdTaperedSeg2D(lx, ly, 0.38 * L, 0.01 + 0.02 * s1, (0.88 + 0.06 * s2) * L, 0.04 + 0.055 * c1, 0.210, 0.016);
    const dJet = smin(dBelly, dLance, 0.072);
    const dLicks = Math.min(
      sdTaperedSeg2D(lx, ly, 0.26 * L,  0.10, (0.65 + 0.06 * c2) * L,  0.31 + 0.045 * s2, 0.114, 0.014),
      sdTaperedSeg2D(lx, ly, 0.28 * L, -0.09, (0.68 + 0.05 * s1) * L, -0.25 + 0.040 * c2, 0.104, 0.014),
      sdTaperedSeg2D(lx, ly, 0.52 * L,  0.07, (0.90 + 0.06 * s3) * L,  0.22 + 0.045 * c1, 0.078, 0.012)
    );
    const dFlame = smin(dJet, dLicks, 0.046);
    const dMid = sdTaperedSeg2D(lx, ly, 0.02, 0, (0.76 + 0.05 * s2) * L, 0.025 + 0.035 * c1, 0.145, 0.018);
    const dGold = sdTaperedSeg2D(lx, ly, 0.04, 0, (0.63 + 0.04 * s1) * L, 0.01 + 0.02 * c1, 0.118, 0.016);
    const dHot = sdTaperedSeg2D(lx, ly, 0.06, 0, (0.45 + 0.025 * s2) * L, 0, 0.084, 0.014);

    let dSparks = 1e5;
    for (let i = 0; i < 4; i++) {
      const u = (f.pose.fxPhase * 2.4 + i * 0.25) % 1.0;
      const sx = lerp(0.54, 0.93, u) * L;
      const sy = ((i & 1) ? 0.23 : -0.19) + 0.045 * Math.sin(u * TAU + i * 1.7);
      const sr = lerp(0.050, 0.015, u);
      const ds = sdTaperedSeg2D(lx, ly, sx - sr * 0.85, sy, sx + sr * 0.85, sy + sr * 0.25, sr, sr * 0.55);
      if (ds < dSparks) dSparks = ds;
    }
    const dAll = Math.min(dFlame, dSparks);
    const stickPad = f.stickerBorder ? 0.034 : 0.015;
    const outA = 1.0 - smoothstep(-aa, aa, dAll - stickPad);
    if (outA <= 0.01) return null;
    const invO = 1.0 / Math.max(outA, 1e-4);
    let c = f.stickerBorder ? mixC(pal.sticker, pal.outline, (1.0 - smoothstep(-aa, aa, dAll - 0.015)) * invO) : pal.outline;
    c = mixC(c, [0.90, 0.20, 0.13], (1.0 - smoothstep(-aa, aa, dFlame)) * invO);
    c = mixC(c, [0.95, 0.31, 0.13], (1.0 - smoothstep(-aa, aa, dSparks)) * invO);
    c = mixC(c, [1.0, 0.51, 0.12], (1.0 - smoothstep(-aa, aa, dMid)) * invO);
    c = mixC(c, [1.0, 0.90, 0.34], (1.0 - smoothstep(-aa, aa, dGold)) * invO);
    c = mixC(c, [1.0, 0.98, 0.78], (1.0 - smoothstep(-aa, aa, dHot)) * invO);
    return { col: c, a: outA * f.trailVis };
  }

  if (f.paopao.fx.trail === 'blossom') {

    if (lx < -0.10 || lx > 1.06 * L + 0.08 || Math.abs(ly) > 0.48) return null;
    const ph = f.pose.fxPhase * 17.5;
    const w1 = 0.056 * Math.sin(lx * 8.2 - ph);
    const w2 = 0.032 * Math.cos(lx * 12.2 - ph * 1.3);
    const dCyan = sdTaperedSeg2D(lx, ly - w1, 0.0, 0.0, 0.96 * L, 0.02 + w2, 0.178, 0.022);
    const dInk = sdTaperedSeg2D(lx, ly - w1 * 0.95, 0.03, -0.020, 0.84 * L, -0.01 + w2 * 0.9, 0.092, 0.014);
    const dGreen = sdTaperedSeg2D(lx, ly - w1 * 0.82, 0.05, 0.052, 0.76 * L, 0.06 + w2, 0.072, 0.012);
    const dGold = sdTaperedSeg2D(lx, ly - w1 * 1.15, 0.07, -0.058, 0.66 * L, -0.045 - w2 * 0.6, 0.036, 0.008);
    let dSparks = 1e5;
    for (let i = 0; i < 4; i++) {
      const u = (f.pose.fxPhase * 2.5 + i * 0.25) % 1.0;
      const sx = lerp(0.38, 0.98, u) * L;
      const sy = ((i & 1) ? 0.22 : -0.20) + 0.055 * Math.sin(u * TAU + i * 1.7);
      const sr = lerp(0.048, 0.018, u);
      const dd = (Math.abs(lx - sx) + Math.abs(ly - sy)) * 0.707 - sr;
      if (dd < dSparks) dSparks = dd;
    }
    const dAll = Math.min(dCyan, dSparks);
    const stickPad = f.stickerBorder ? 0.028 : 0.012;
    const outA = 1.0 - smoothstep(-aa, aa, dAll - stickPad);
    if (outA <= 0.01) return null;
    const invO = 1.0 / Math.max(outA, 1e-4);
    let c = f.stickerBorder ? mixC(pal.sticker, pal.eyeTop, (1.0 - smoothstep(-aa, aa, dAll)) * invO) : pal.eyeTop;
    c = mixC(c, [0.18, 0.21, 0.25], (1.0 - smoothstep(-aa, aa, dInk)) * invO * 0.88);
    c = mixC(c, pal.greenBase, (1.0 - smoothstep(-aa, aa, dGreen)) * invO * 0.94);
    c = mixC(c, pal.tagYelLit, (1.0 - smoothstep(-aa, aa, dGold)) * invO * 0.96);
    c = mixC(c, pal.tagYelBase, (1.0 - smoothstep(-aa, aa, dSparks)) * invO * 0.96);
    return { col: c, a: outA * f.trailVis * 0.95 };
  }

  if (f.paopao.fx.trail === 'waves') {
    if (lx < -0.10 || lx > 1.06 * L + 0.08 || Math.abs(ly) > 0.48) return null;
    const ph = f.pose.fxPhase * 15.5;
    const w1 = 0.056 * Math.sin(lx * 7.8 - ph);
    const w2 = 0.032 * Math.cos(lx * 11.4 - ph * 1.25);
    const dBlue = sdTaperedSeg2D(lx, ly - w1, 0.0, 0.0, 0.96 * L, 0.02 + w2, 0.176, 0.022);
    const dMist = sdTaperedSeg2D(lx, ly - w1 * 0.85, 0.04, 0.042, 0.82 * L, 0.05 + w2, 0.100, 0.015);
    const dLav = sdTaperedSeg2D(lx, ly - w1 * 1.12, 0.06, -0.048, 0.72 * L, -0.04 - w2 * 0.7, 0.064, 0.010);
    let dSparks = 1e5;
    for (let i = 0; i < 4; i++) {
      const u = (f.pose.fxPhase * 2.2 + i * 0.25) % 1.0;
      const sx = lerp(0.40, 0.98, u) * L;
      const sy = ((i & 1) ? 0.22 : -0.20) + 0.05 * Math.sin(u * TAU + i * 1.7);
      const sr = lerp(0.046, 0.016, u);
      const dd = (Math.abs(lx - sx) + Math.abs(ly - sy)) * 0.707 - sr;
      if (dd < dSparks) dSparks = dd;
    }
    const dAll = Math.min(dBlue, dSparks);
    const stickPad = f.stickerBorder ? 0.028 : 0.012;
    const outA = 1.0 - smoothstep(-aa, aa, dAll - stickPad);
    if (outA <= 0.01) return null;
    const invO = 1.0 / Math.max(outA, 1e-4);
    let c = f.stickerBorder ? mixC(pal.sticker, pal.accentBase, (1.0 - smoothstep(-aa, aa, dAll)) * invO) : pal.accentBase;
    c = mixC(c, pal.bodyLit, (1.0 - smoothstep(-aa, aa, dMist)) * invO * 0.90);
    c = mixC(c, pal.eyeTop, (1.0 - smoothstep(-aa, aa, dLav)) * invO * 0.88);
    c = mixC(c, pal.tasselLit, (1.0 - smoothstep(-aa, aa, dSparks)) * invO * 0.96);
    return { col: c, a: outA * f.trailVis * 0.94 };
  }

  if (f.paopao.fx.trail === 'stones') {
    if (lx < -0.10 || lx > 1.06 * L + 0.08 || Math.abs(ly) > 0.48) return null;
    const ph = f.pose.fxPhase * 15.0;
    const w1 = 0.052 * Math.sin(lx * 7.6 - ph);
    const w2 = 0.030 * Math.cos(lx * 11.2 - ph * 1.25);
    const dInk = sdTaperedSeg2D(lx, ly - w1, 0.0, 0.0, 0.94 * L, 0.02 + w2, 0.172, 0.022);
    const dPaper = sdTaperedSeg2D(lx, ly - w1 * 0.85, 0.04, 0.040, 0.80 * L, 0.05 + w2, 0.095, 0.015);
    const dGold = sdTaperedSeg2D(lx, ly - w1 * 1.15, 0.06, -0.044, 0.70 * L, -0.035 - w2 * 0.65, 0.046, 0.008);
    let dBlackStones = 1e5, dWhiteStones = 1e5;
    for (let i = 0; i < 4; i++) {
      const u = (f.pose.fxPhase * 2.1 + i * 0.25) % 1.0;
      const sx = lerp(0.40, 0.96, u) * L;
      const sy = ((i & 1) ? 0.22 : -0.20) + 0.048 * Math.sin(u * TAU + i * 1.7);
      const sr = lerp(0.052, 0.020, u);
      const dd = Math.hypot(lx - sx, ly - sy) - sr;
      if (i & 1) { if (dd < dWhiteStones) dWhiteStones = dd; }
      else { if (dd < dBlackStones) dBlackStones = dd; }
    }
    const dAll = Math.min(dInk, Math.min(dBlackStones, dWhiteStones));
    const stickPad = f.stickerBorder ? 0.028 : 0.012;
    const outA = 1.0 - smoothstep(-aa, aa, dAll - stickPad);
    if (outA <= 0.01) return null;
    const invO = 1.0 / Math.max(outA, 1e-4);
    let c = f.stickerBorder ? mixC(pal.sticker, [0.16, 0.16, 0.17], (1.0 - smoothstep(-aa, aa, dAll)) * invO) : [0.16, 0.16, 0.17];
    c = mixC(c, pal.bodyLit, (1.0 - smoothstep(-aa, aa, dPaper)) * invO * 0.90);
    c = mixC(c, pal.spikeLit, (1.0 - smoothstep(-aa, aa, dGold)) * invO * 0.96);
    c = mixC(c, pal.outline, (1.0 - smoothstep(-aa, aa, dWhiteStones - 0.012)) * invO * 0.85);
    c = mixC(c, pal.beadWhiteBase, (1.0 - smoothstep(-aa, aa, dWhiteStones)) * invO * 0.98);
    c = mixC(c, pal.beadBlackBase, (1.0 - smoothstep(-aa, aa, dBlackStones)) * invO * 0.98);
    return { col: c, a: outA * f.trailVis * 0.94 };
  }

  if (lx < 0 || lx > 0.98 * L || Math.abs(ly) > 0.34) return null;
  const ty = ly - 0.055 * Math.sin(lx * 7.5 - f.pose.fxPhase * 14.0);
  const halfBand = 0.23;
  if (Math.abs(ty) > halfBand) return null;
  const band = clamp(Math.floor(((ty + halfBand) / (2 * halfBand)) * 4), 0, 3);
  const PASTEL = [
    [0.596, 0.847, 0.961],
    [0.722, 0.902, 0.690],
    [0.984, 0.894, 0.510],
    [0.973, 0.659, 0.722],
  ];
  const fadeX = smoothstep(0.04, 0.20 * L, lx) * (1.0 - smoothstep(0.66 * L, 0.96 * L, lx));
  const fadeY = 1.0 - smoothstep(halfBand - 0.04, halfBand, Math.abs(ty));
  return { col: PASTEL[band], a: fadeX * fadeY * 0.85 * f.trailVis };
}

function evalSleepPillowBg(f, cx, cy) {
  if (f.pose.fxZzz <= 0.10) return null;
  const aa = f.invPxPerUnit * 1.4;
  const px = (cx - f.pillowCx) * f.pillowDir;
  const py = cy - f.pillowCy;
  const env = clamp(f.pose.fxZzz, 0, 1);
  const pal = f.paopao.palette;

  if (f.paopao.fx.sleep === 'scroll') {

    if (Math.abs(px) >= 1.25 || Math.abs(py) >= 0.68) return null;
    const cs = 0.978, sn = 0.208;
    const sx0 = px * cs - py * sn;
    const sy = px * sn + py * cs;

    const sx = sx0 / Math.max(0.75, 1.0 - sy * 0.16);

    const qx = Math.abs(sx - 0.17) - 0.77;
    const qy = Math.abs(sy + 0.02) - 0.25;
    const dSheet = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 0.020;

    const dRoll = sdTaperedSeg2D(sx, sy, 0.96, -0.24, 0.96, 0.20, 0.092, 0.092);
    const dRodF = sdTaperedSeg2D(sx, sy, 0.96, -0.36, 0.96, 0.32, 0.036, 0.036);
    const dRodB = sdTaperedSeg2D(sx, sy, -0.63, -0.35, -0.63, 0.31, 0.032, 0.032);
    const dWood = Math.min(dRodF, dRodB);
    const dAll = Math.min(dSheet, Math.min(dRoll, dWood));

    const stickA = (1.0 - smoothstep(-aa, aa, dAll - 0.036)) * env;
    if (stickA <= 0.01) return null;
    const invS = 1.0 / Math.max(stickA, 1e-4);
    const inkA = (1.0 - smoothstep(-aa, aa, dAll - 0.016)) * env;
    let c = mixC(pal.sticker, pal.outline, inkA * invS);

    const woodA = (1.0 - smoothstep(-aa, aa, dWood)) * env;
    if (woodA > 0.005) {
      const isCap = smoothstep(0.28, 0.31, Math.abs(sy + 0.02));
      const rodShade = smoothstep(-0.04, 0.04, (sx > 0 ? sx - 0.96 : sx + 0.63));
      const woodCol = mixC([0.20, 0.16, 0.14], [0.38, 0.31, 0.26], rodShade);
      const capCol = mixC(pal.accentShad, pal.accentLit, rodShade);
      c = mixC(c, mixC(woodCol, capCol, isCap), woodA * invS);
    }

    const sheetA = (1.0 - smoothstep(-aa, aa, dSheet)) * env;
    if (sheetA > 0.005) {
      const ix = Math.abs(sx - 0.14) - 0.68;
      const iy = Math.abs(sy + 0.02) - 0.195;
      const dInner = Math.hypot(Math.max(ix, 0), Math.max(iy, 0)) + Math.min(Math.max(ix, iy), 0);
      const paperMask = 1.0 - smoothstep(-aa, aa, dInner);
      const trimLine = 1.0 - smoothstep(0.0, aa + 0.009, Math.abs(dInner));

      const silkShade = smoothstep(-0.28, 0.24, sy);
      let sCol = mixC([0.78, 0.72, 0.57], [0.89, 0.84, 0.70], silkShade);

      if (paperMask > 0.01) {

        let pCol = mixC([0.92, 0.88, 0.78], [0.97, 0.94, 0.87], smoothstep(-0.20, 0.18, sy));

        const hFar = 0.02 + 0.095 * Math.sin(sx * 4.8 + 0.3) + 0.042 * Math.cos(sx * 9.8 - 0.5);
        const farA = (1.0 - smoothstep(-aa, aa, sy - hFar)) * smoothstep(-0.18, 0.06, sy);
        pCol = mixC(pCol, [0.54, 0.72, 0.74], farA * 0.65);

        const hMid = -0.065 + 0.095 * Math.sin(sx * 5.6 - 2.2) + 0.036 * Math.sin(sx * 11.8 + 0.3);
        const midA = 1.0 - smoothstep(-aa, aa, sy - hMid);
        const midShade = smoothstep(hMid - 0.11, hMid, sy);
        pCol = mixC(pCol, mixC([0.09, 0.42, 0.48], [0.20, 0.65, 0.72], midShade), midA * 0.88);

        const hNear = -0.150 + 0.052 * Math.cos(sx * 7.4 + 0.2) + 0.020 * Math.sin(sx * 15.5);
        const nearA = 1.0 - smoothstep(-aa, aa, sy - hNear);
        pCol = mixC(pCol, [0.17, 0.21, 0.25], nearA * 0.88);

        const sealD = Math.max(Math.abs(sx - 0.73) - 0.036, Math.abs(sy - 0.085) - 0.036);
        const sealA = 1.0 - smoothstep(-aa * 0.7, aa * 0.7, sealD);
        pCol = mixC(pCol, [0.84, 0.18, 0.15], sealA * 0.96);

        const rollCast = smoothstep(0.75, 0.87, sx);
        pCol = mixC(pCol, [0.68, 0.63, 0.54], rollCast * 0.42);
        sCol = mixC(sCol, pCol, paperMask);
      }
      sCol = mixC(sCol, [0.58, 0.49, 0.34], trimLine * 0.72);
      c = mixC(c, sCol, sheetA * invS);
    }

    const rollInk = (1.0 - smoothstep(-aa, aa, dRoll - 0.014)) * env;
    const rollA = (1.0 - smoothstep(-aa, aa, dRoll)) * env;
    if (rollInk > 0.005) {
      c = mixC(c, pal.outline, rollInk * invS * 0.88);
      if (rollA > 0.005) {
        const cylLight = smoothstep(-0.085, 0.055, -(sx - 0.96));
        let rCol = mixC([0.75, 0.70, 0.58], [0.96, 0.93, 0.86], cylLight);
        const tieA = 1.0 - smoothstep(-aa, aa, Math.abs(sy + 0.02) - 0.024);
        rCol = mixC(rCol, pal.accentBase, tieA * 0.90);
        c = mixC(c, rCol, rollA * invS);
      }
    }
    return { col: c, a: stickA };
  }

  if (Math.abs(px) >= 0.56 || Math.abs(py) >= 0.46) return null;

  if (f.paopao.fx.sleep === 'flower') {

    const qx = px - 0.06, qy = py + 0.02;
    const dMid  = (Math.hypot(qx / 0.125, qy / 0.172) - 1.0) * 0.125;
    const dSide = (Math.hypot((Math.abs(qx) - 0.104) / 0.122, qy / 0.158) - 1.0) * 0.122;
    const dPump = smin(dMid, dSide, 0.032);
    const dStem = Math.min(
      sdTaperedSeg2D(qx, qy, 0.00, 0.145, 0.032, 0.235, 0.034, 0.024),
      sdTaperedSeg2D(qx, qy, 0.032, 0.235, 0.095, 0.268, 0.024, 0.015)
    );
    const dVine = sdTaperedSeg2D(qx, qy, -0.015, 0.165, -0.082, 0.215, 0.015, 0.010);
    const dGreen = Math.min(dStem, dVine);
    const dAll = Math.min(dPump, dGreen);

    const stickA = (1.0 - smoothstep(-aa, aa, dAll - 0.038)) * env;
    if (stickA <= 0.01) return null;
    const invS = 1.0 / Math.max(stickA, 1e-4);
    let c = mixC(pal.sticker, pal.outline, (1.0 - smoothstep(-aa, aa, dAll - 0.017)) * env * invS);

    const pumpA = (1.0 - smoothstep(-aa, aa, dPump)) * env;
    if (pumpA > 0.005) {
      const shadeY = smoothstep(-0.16, 0.13, qy);
      let oCol = mixC([0.78, 0.32, 0.07], [0.97, 0.56, 0.14], shadeY);

      const rib1 = Math.abs(Math.abs(qx) - (0.084 - 0.10 * qy * qy));
      const rib2 = Math.abs(Math.abs(qx) - (0.165 - 0.14 * qy * qy));
      const ribA = (1.0 - smoothstep(0.004, 0.018, Math.min(rib1, rib2))) * (1.0 - smoothstep(0.12, 0.165, Math.abs(qy)));
      oCol = mixC(oCol, [0.64, 0.23, 0.05], ribA * 0.72);

      const hi = 1.0 - smoothstep(0.0, 0.060, Math.hypot((qx + 0.04) / 0.85, (qy - 0.065) / 1.15));
      oCol = mixC(oCol, [1.0, 0.82, 0.42], hi * 0.60);
      c = mixC(c, oCol, pumpA * invS);
    }

    const greenInk = (1.0 - smoothstep(-aa, aa, dGreen - 0.013)) * env;
    const greenA = (1.0 - smoothstep(-aa, aa, dGreen)) * env;
    if (greenInk > 0.005) {
      c = mixC(c, pal.outline, greenInk * invS * 0.85);
      const sCol = mixC([0.22, 0.48, 0.18], [0.46, 0.74, 0.30], smoothstep(0.14, 0.26, qy));
      c = mixC(c, sCol, greenA * invS);
    }
    return { col: c, a: stickA };
  }

  if (f.paopao.fx.sleep === 'cushion') {

    const qx = px - 0.04, qy = py + 0.02;

    const dStem1 = sdTaperedSeg2D(qx, qy, -0.12, -0.15,  0.00,  0.06, 0.024, 0.018);
    const dStem2 = sdTaperedSeg2D(qx, qy, -0.10, -0.16,  0.08,  0.02, 0.022, 0.016);
    const dStalk = Math.min(dStem1, dStem2);

    const dLeaf1 = smin(
      sdTaperedSeg2D(qx, qy, -0.07, -0.08, -0.16,  0.05, 0.026, 0.020),
      sdTaperedSeg2D(qx, qy, -0.16,  0.05, -0.20,  0.16, 0.020, 0.007),
      0.025
    );
    const dLeaf2 = smin(
      sdTaperedSeg2D(qx, qy, -0.04, -0.11,  0.11, -0.08, 0.024, 0.018),
      sdTaperedSeg2D(qx, qy,  0.11, -0.08,  0.23, -0.02, 0.018, 0.007),
      0.025
    );
    const dLeaf = Math.min(dLeaf1, dLeaf2);

    let dGrain = 1e5;
    const grains = [

      [-0.01,  0.09, 0.044],
      [ 0.04,  0.16, 0.048],
      [ 0.11,  0.19, 0.050],
      [ 0.18,  0.17, 0.048],
      [ 0.23,  0.12, 0.044],
      [ 0.26,  0.06, 0.038],
      [ 0.10,  0.12, 0.042],

      [ 0.07,  0.04, 0.044],
      [ 0.14,  0.06, 0.046],
      [ 0.20,  0.02, 0.044],
      [ 0.24, -0.04, 0.038],
      [ 0.15, -0.02, 0.040],
    ];
    for (let i = 0; i < grains.length; i++) {
      const dg = Math.hypot(qx - grains[i][0], qy - grains[i][1]) - grains[i][2];
      dGrain = smin(dGrain, dg, 0.022);
    }

    const dTie = sdTaperedSeg2D(qx, qy, -0.11, -0.08, -0.02, -0.12, 0.026, 0.026);
    const dAll = Math.min(Math.min(dStalk, dLeaf), Math.min(dGrain, dTie));

    const stickA = (1.0 - smoothstep(-aa, aa, dAll - 0.038)) * env;
    if (stickA <= 0.01) return null;
    const invS = 1.0 / Math.max(stickA, 1e-4);
    let c = mixC(pal.sticker, pal.outline, (1.0 - smoothstep(-aa, aa, dAll - 0.016)) * env * invS);

    const leafA = (1.0 - smoothstep(-aa, aa, dLeaf)) * env;
    if (leafA > 0.005) {
      const lCol = mixC([0.24, 0.56, 0.22], [0.52, 0.82, 0.36], smoothstep(-0.14, 0.16, qy));
      c = mixC(c, lCol, leafA * invS);
    }
    const stalkA = (1.0 - smoothstep(-aa, aa, dStalk)) * env;
    if (stalkA > 0.005) {
      const stCol = mixC([0.52, 0.64, 0.24], [0.86, 0.78, 0.34], smoothstep(-0.15, 0.06, qy));
      c = mixC(c, stCol, stalkA * invS);
    }

    const grainInk = (1.0 - smoothstep(-aa, aa, dGrain - 0.013)) * env;
    const grainA = (1.0 - smoothstep(-aa, aa, dGrain)) * env;
    if (grainInk > 0.005) {
      c = mixC(c, pal.outline, grainInk * invS * 0.82);
      if (grainA > 0.005) {
        const seedPat = 0.5 + 0.5 * Math.sin(qx * 58.0 + qy * 34.0) * Math.sin(qy * 56.0 - qx * 28.0);
        const shade = smoothstep(-0.06, 0.20, qy);
        let gCol = mixC([0.82, 0.56, 0.08], [0.99, 0.86, 0.28], shade);
        gCol = mixC(gCol, [1.0, 0.96, 0.66], seedPat * 0.48);
        gCol = mixC(gCol, [0.70, 0.45, 0.06], (1.0 - seedPat) * 0.26);
        c = mixC(c, gCol, grainA * invS);
      }
    }

    const tieInk = (1.0 - smoothstep(-aa, aa, dTie - 0.012)) * env;
    const tieA = (1.0 - smoothstep(-aa, aa, dTie)) * env;
    if (tieInk > 0.005) {
      c = mixC(c, pal.outline, tieInk * invS * 0.85);
      const tCol = mixC(pal.tagShad, pal.tagLit, smoothstep(-0.14, -0.06, qy));
      c = mixC(c, tCol, tieA * invS);
    }
    return { col: c, a: stickA };
  }

  if (f.paopao.fx.sleep === 'jar') {
    const qx = px - 0.05, qy = py + 0.02;
    const dBelly = (Math.hypot(qx / 0.175, (qy + 0.03) / 0.160) - 1.0) * 0.160;
    const dNeck = sdTaperedSeg2D(qx, qy, 0.0, 0.10, 0.0, 0.195, 0.095, 0.078);
    const dRim = sdTaperedSeg2D(qx, qy, -0.072, 0.205, 0.072, 0.205, 0.030, 0.030);
    const dJar = smin(smin(dBelly, dNeck, 0.032), dRim, 0.018);
    const dCap = (Math.hypot(qx / 0.105, (qy - 0.215) / 0.056) - 1.0) * 0.056;
    const dAll = Math.min(dJar, dCap);
    const stickA = (1.0 - smoothstep(-aa, aa, dAll - 0.038)) * env;
    if (stickA <= 0.01) return null;
    const invS = 1.0 / Math.max(stickA, 1e-4);
    let c = mixC(pal.sticker, pal.outline, (1.0 - smoothstep(-aa, aa, dAll - 0.016)) * env * invS);

    const jarA = (1.0 - smoothstep(-aa, aa, dJar)) * env;
    if (jarA > 0.005) {
      const shadeX = smoothstep(-0.16, 0.12, -qx);
      const shadeY = smoothstep(-0.18, 0.16, qy);
      let jCol = mixC([0.52, 0.31, 0.17], [0.84, 0.56, 0.32], clamp(shadeX * 0.55 + shadeY * 0.45, 0, 1));
      const hi = 1.0 - smoothstep(0.0, 0.068, Math.hypot((qx + 0.062) / 0.78, (qy - 0.020) / 1.15));
      jCol = mixC(jCol, [0.98, 0.84, 0.64], hi * 0.58);
      const dDia = (Math.abs(qx - 0.01) + Math.abs(qy + 0.03)) * 0.707 - 0.072;
      const diaA = 1.0 - smoothstep(-aa, aa, dDia);
      const diaRim = 1.0 - smoothstep(-aa, aa, Math.abs(dDia) - 0.010);
      jCol = mixC(jCol, [0.86, 0.22, 0.18], diaA * 0.96);
      jCol = mixC(jCol, [0.96, 0.84, 0.42], diaRim * 0.90);
      const dGly = Math.min(
        sdSeg2D(qx, qy, -0.025, -0.005, 0.045, -0.005),
        Math.min(
          sdSeg2D(qx, qy, 0.010, -0.005, 0.010, -0.060),
          sdSeg2D(qx, qy, -0.020, -0.042, 0.040, -0.042)
        )
      ) - 0.010;
      jCol = mixC(jCol, [0.16, 0.14, 0.14], (1.0 - smoothstep(-aa, aa, dGly)) * diaA * 0.92);
      c = mixC(c, jCol, jarA * invS);
    }

    const capA = (1.0 - smoothstep(-aa, aa, dCap)) * env;
    if (capA > 0.005) {
      const capCol = mixC([0.72, 0.15, 0.14], [0.92, 0.28, 0.24], smoothstep(0.17, 0.26, qy));
      c = mixC(c, capCol, capA * invS);
    }
    const dTie = sdTaperedSeg2D(qx, qy, -0.088, 0.168, 0.088, 0.168, 0.018, 0.018);
    const tieA = (1.0 - smoothstep(-aa, aa, dTie)) * env;
    if (tieA > 0.005) {
      c = mixC(c, pal.tasselLit, tieA * invS);
    }
    return { col: c, a: stickA };
  }

  if (f.paopao.fx.sleep === 'board') {
    // Cozy miniature wooden Go board with black & white Go stones.
    const qx0 = px - 0.04, qy0 = py + 0.02;
    const cs = 0.966, sn = 0.259;
    const qx = qx0 * cs - qy0 * sn;
    const qy = (qx0 * sn + qy0 * cs) * 1.18;
    const bx = Math.abs(qx) - 0.245, by = Math.abs(qy) - 0.200;
    const dBoard = Math.hypot(Math.max(bx, 0), Math.max(by, 0)) + Math.min(Math.max(bx, by), 0) - 0.024;
    const stickA = (1.0 - smoothstep(-aa, aa, dBoard - 0.038)) * env;
    if (stickA <= 0.01) return null;
    const invS = 1.0 / Math.max(stickA, 1e-4);
    let c = mixC(pal.sticker, pal.outline, (1.0 - smoothstep(-aa, aa, dBoard - 0.016)) * env * invS);

    const boardA = (1.0 - smoothstep(-aa, aa, dBoard)) * env;
    if (boardA > 0.005) {
      const shade = smoothstep(-0.20, 0.20, qy);
      let bCol = mixC([0.74, 0.54, 0.30], [0.92, 0.76, 0.48], shade);
      const gx = Math.abs(qx) - 0.180, gy = Math.abs(qy) - 0.144;
      if (gx < 0.012 && gy < 0.012) {
        const lineX = Math.abs(((qx + 0.180) % 0.090 + 0.090) % 0.090 - 0.045);
        const lineY = Math.abs(((qy + 0.144) % 0.072 + 0.072) % 0.072 - 0.036);
        const dLine = Math.min(Math.abs(lineX - 0.045), Math.abs(lineY - 0.036));
        const gridA = (1.0 - smoothstep(0.003, 0.011, dLine)) * (1.0 - smoothstep(0.0, 0.010, Math.max(gx, gy)));
        bCol = mixC(bCol, [0.22, 0.16, 0.10], gridA * 0.72);
      }
      const stones = [
        [-0.090,  0.072, 0],
        [ 0.000,  0.000, 1],
        [ 0.090,  0.072, 1],
        [ 0.000, -0.072, 0],
        [-0.090, -0.072, 1],
      ];
      for (let i = 0; i < stones.length; i++) {
        const stx = qx - stones[i][0], sty = qy - stones[i][1];
        const ds = Math.hypot(stx, sty) - 0.042;
        const rimA = 1.0 - smoothstep(-aa, aa, ds - 0.009);
        const fillA = 1.0 - smoothstep(-aa, aa, ds);
        if (rimA > 0.005) {
          bCol = mixC(bCol, pal.outline, rimA * 0.85);
          if (fillA > 0.005) {
            const hi = 1.0 - smoothstep(0.0, 0.022, Math.hypot(stx + 0.012, sty - 0.014));
            const sCol = stones[i][2] === 0
              ? mixC([0.11, 0.12, 0.14], [0.58, 0.60, 0.64], hi * 0.85)
              : mixC([0.82, 0.81, 0.77], [1.0, 1.0, 0.99], clamp(0.45 + hi * 0.65, 0, 1));
            bCol = mixC(bCol, sCol, fillA);
          }
        }
      }
      c = mixC(c, bCol, boardA * invS);
    }
    return { col: c, a: stickA };
  }

  const dPod = smin(
    sdTaperedSeg2D(px, py, -0.25, -0.05, -0.01, -0.06, 0.054, 0.138),
    sdTaperedSeg2D(px, py, -0.01, -0.06,  0.16,  0.01, 0.138, 0.148),
    0.058
  );
  const dGreen = Math.min(
    sdTaperedSeg2D(px, py, 0.14,  0.03, 0.20,  0.10, 0.044, 0.015),
    sdTaperedSeg2D(px, py, 0.16,  0.00, 0.24,  0.02, 0.050, 0.018),
    sdTaperedSeg2D(px, py, 0.15, -0.03, 0.21, -0.08, 0.040, 0.015),
    sdTaperedSeg2D(px, py, 0.21,  0.03, 0.33,  0.13, 0.025, 0.016)
  );
  const dAll = Math.min(dPod, dGreen);
  const stickA = (1.0 - smoothstep(-aa, aa, dAll - 0.038)) * env;
  if (stickA <= 0.01) return null;
  const invS = 1.0 / Math.max(stickA, 1e-4);
  let c = mixC(pal.sticker, pal.outline, (1.0 - smoothstep(-aa, aa, dAll - 0.017)) * env * invS);
  const hi = 1.0 - smoothstep(0.0, 0.050, sdSeg2D(px, py, -0.08, -0.01, 0.08, 0.05));
  const redCol = mixC(mixC([0.72, 0.12, 0.10], [0.88, 0.18, 0.14], smoothstep(-0.14, 0.08, py)), [0.98, 0.49, 0.41], hi * 0.55);
  c = mixC(c, redCol, (1.0 - smoothstep(-aa, aa, dPod)) * env * invS);
  c = mixC(c, pal.outline, (1.0 - smoothstep(-aa, aa, dGreen - 0.014)) * env * invS * 0.85);
  c = mixC(c, [0.23, 0.62, 0.28], (1.0 - smoothstep(-aa, aa, dGreen)) * env * invS);
  return { col: c, a: stickA };
}

function sdWangGaoMeZiText(px, py) {
  const s = 0.135;
  const r = 0.095;
  let d = 1e5;

  // 搞 (left-center)
  if (Math.abs(px + 0.32) < 0.19) {
    const gx = (px + 0.32) / s;
    const gy = py / s;
    let dg = Math.min(
      Math.min(
        sdSeg2D(gx, gy, -0.90, 0.42, -0.34, 0.42),
        sdSeg2D(gx, gy, -0.60, 0.88, -0.60, -0.82)
      ),
      Math.min(
        sdSeg2D(gx, gy, -0.60, -0.82, -0.80, -0.68),
        sdSeg2D(gx, gy, -0.92, -0.10, -0.32, 0.16)
      )
    );
    dg = Math.min(dg, Math.min(
      sdSeg2D(gx, gy, 0.34, 0.92, 0.42, 0.72),
      sdSeg2D(gx, gy, -0.14, 0.64, 0.92, 0.64)
    ));
    dg = Math.min(dg, Math.abs(sdBox2D(gx - 0.39, gy - 0.30, 0.30, 0.14, 0.0)));
    dg = Math.min(dg, Math.min(
      Math.min(
        sdSeg2D(gx, gy, -0.08, -0.06, 0.86, -0.06),
        sdSeg2D(gx, gy, -0.08, -0.06, -0.08, -0.84)
      ),
      Math.min(
        sdSeg2D(gx, gy, 0.86, -0.06, 0.86, -0.84),
        sdSeg2D(gx, gy, 0.86, -0.84, 0.68, -0.74)
      )
    ));
    dg = Math.min(dg, Math.abs(sdBox2D(gx - 0.39, gy + 0.45, 0.21, 0.16, 0.0)));
    d = Math.min(d, (dg - r) * s);
  }

  // 么 (center)
  if (Math.abs(px - 0.02) < 0.17) {
    const gx = (px - 0.02) / s;
    const gy = py / s;
    const dm = Math.min(
      Math.min(
        sdSeg2D(gx, gy, 0.05, 0.86, -0.52, 0.12),
        sdSeg2D(gx, gy, 0.26, 0.32, -0.54, -0.66)
      ),
      Math.min(
        sdSeg2D(gx, gy, -0.54, -0.66, 0.58, -0.54),
        sdSeg2D(gx, gy, 0.34, -0.18, 0.68, -0.78)
      )
    );
    d = Math.min(d, (dm - r) * s);
  }

  // 子 (right)
  if (Math.abs(px - 0.34) < 0.17) {
    const gx = (px - 0.34) / s;
    const gy = py / s;
    const dz = Math.min(
      Math.min(
        sdSeg2D(gx, gy, -0.56, 0.72, 0.52, 0.72),
        sdSeg2D(gx, gy, 0.52, 0.72, 0.02, 0.24)
      ),
      Math.min(
        Math.min(
          sdSeg2D(gx, gy, 0.02, 0.24, 0.02, -0.78),
          sdSeg2D(gx, gy, 0.02, -0.78, -0.28, -0.62)
        ),
        sdSeg2D(gx, gy, -0.78, -0.02, 0.78, -0.02)
      )
    );
    d = Math.min(d, (dz - r) * s);
  }

  return d;
}

function evalForegroundFx(f, cx, cy) {
  const aa = f.invPxPerUnit * 1.4;
  const pal = f.paopao.palette;

  if (f.pose.fxShock > 0.05) {
    if (f.paopao.fx.shock === 'stones') {
      const env = f.pose.fxShock;
      const wob = 0.022 * Math.sin((f.pose.fxPhase || 0) * 8.5) * env;
      const sc = lerp(0.86, 1.0, smoothstep(0.0, 0.22, env));
      const bx = (cx - (0.04 + wob * 0.5)) / sc;
      const by = (cy - (1.46 + f.pose.bounceY + wob)) / sc;
      if (Math.abs(bx) < 0.70 && Math.abs(by) < 0.46) {
        const dBox = sdBox2D(bx, by, 0.56, 0.22, 0.11);
        const dTail = sdTriangle2D(bx, by, -0.14, -0.18, 0.04, -0.18, -0.09, -0.35);
        const dBub = smin(dBox, dTail, 0.020) * sc;
        const outerA = (1.0 - smoothstep(-aa, aa, dBub - 0.032)) * env;
        if (outerA > 0.01) {
          const invO = 1.0 / Math.max(outerA, 1e-4);
          const inkA = (1.0 - smoothstep(-aa, aa, dBub - 0.015)) * env;
          const fillA = (1.0 - smoothstep(-aa, aa, dBub)) * env;
          let c = mixC(pal.sticker, pal.outline, inkA * invO);
          if (fillA > 0.005) {
            let bCol = mixC([0.965, 0.955, 0.925], [0.996, 0.992, 0.978], smoothstep(-0.20, 0.20, by));
            const dText = sdWangGaoMeZiText(bx, by) * sc;
            const textA = 1.0 - smoothstep(-aa * 0.85, aa * 0.85, dText);
            bCol = mixC(bCol, pal.inkDark, textA);
            c = mixC(c, bCol, fillA * invO);
          }
          return { col: c, a: outerA };
        }
      }
    } else {
      const px = cx, py = cy - (1.24 + f.pose.bounceY);
      if (Math.abs(px) < 0.64 && Math.abs(py) < 0.34) {
        const env = f.pose.fxShock;
        const rx = 0.43, ry = 0.125;
        const k0 = Math.hypot(px / rx, py / ry);
        const k1 = Math.hypot(px / (rx * rx), py / (ry * ry));
        const dRing = Math.abs(k0 * (k0 - 1.0) / Math.max(k1, 1e-4)) - 0.012;

        let dStars = 1e5;
        const spin = (f.pose.fxPhase || 0) * 5.2;
        for (let i = 0; i < 3; i++) {
          const a = spin + i * (TAU / 3.0);
          const sx = Math.abs(px - rx * Math.cos(a));
          const sy = Math.abs(py - ry * Math.sin(a));
          const sz = lerp(0.068, 0.112, 0.5 - 0.5 * Math.sin(a));
          const ds = Math.min((sx + sy - sz) * 0.707, Math.min(Math.max(sx - sz * 0.28, sy - sz), Math.max(sy - sz * 0.28, sx - sz)));
          if (ds < dStars) dStars = ds;
        }
        const dAll = Math.min(dRing, dStars);
        const outerA = (1.0 - smoothstep(-aa, aa, dAll - 0.030)) * env;
        if (outerA > 0.01) {
          const invO = 1.0 / Math.max(outerA, 1e-4);
          const inkA = (1.0 - smoothstep(-aa, aa, dAll - 0.013)) * env;
          const ringA = (1.0 - smoothstep(-aa, aa, dRing)) * env;
          const starA = (1.0 - smoothstep(-aa, aa, dStars)) * env;
          let c = mixC(pal.sticker, pal.outline, inkA * invO);
          const ringCol = f.paopao.fx.shock === 'aqua' ? pal.accentLit : f.paopao.fx.shock === 'ice' ? pal.eyeTop : f.paopao.fx.shock === 'sky' ? pal.accentLit : [1.0, 0.88, 0.36];
          const starCol = f.paopao.fx.shock === 'aqua' ? pal.tagGoldLit : f.paopao.fx.shock === 'ice' ? pal.tagYelLit : f.paopao.fx.shock === 'sky' ? pal.tasselLit : [1.0, 0.88, 0.30];
          c = mixC(c, ringCol, ringA * invO * 0.90);
          c = mixC(c, starCol, starA * invO);
          return { col: c, a: outerA };
        }
      }
    }
  }

  if (f.pose.fxHearts > 0.05) {
    for (let i = 0; i < 2; i++) {
      const ph = (f.pose.fxPhase * 0.75 + i * 0.5) % 1.0;
      const env = Math.sin(ph * PI) * f.pose.fxHearts;
      if (env <= 0.01) continue;
      if (f.paopao.fx.happy === 'ink') {
        const hx = (i === 0 ? 0.84 : -0.78) + 0.05 * Math.sin(ph * TAU);
        const hy = 1.26 + ph * 0.40;
        const hs = lerp(0.160, 0.265, Math.sin(ph * PI));
        const dx = cx - hx, dy = cy - hy;
        if (Math.abs(dx) > hs * 1.35 + 0.05 || Math.abs(dy) > hs * 1.35 + 0.05) continue;
        const dir = i === 0 ? -1.0 : 1.0;
        const ang = (i === 0 ? -1.0 : 1.0) * (0.04 + 0.08 * Math.sin(ph * TAU * 1.5));
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const px = ((dx * ca + dy * sa) * dir) / Math.max(hs, 0.01);
        const py = (-dx * sa + dy * ca) / Math.max(hs, 0.01);

        const dDome = (Math.hypot((px - 0.17) / 0.56, (py - 0.34) / 0.43) - 1.0) * 0.43;
        const dSnout = sdTaperedSeg2D(px, py, 0.24, 0.28, 0.58, 0.02, 0.34, 0.20);
        const dHead = smin(dDome, dSnout, 0.13);
        const dTorso = sdTaperedSeg2D(px, py, 0.05, 0.22, 0.01, -0.34, 0.39, 0.36);
        const dBack = sdTaperedSeg2D(px, py, -0.06, 0.18, -0.38, -0.40, 0.34, 0.20);
        const dTail = sdTaperedSeg2D(px, py, -0.34, -0.36, -0.76, -0.52, 0.18, 0.045);
        const dBody = smin(smin(smin(dHead, dTorso, 0.12), dBack, 0.14), dTail, 0.10);

        const dLegF1 = sdTaperedSeg2D(px, py,  0.30, -0.34,  0.26, -0.75, 0.100, 0.084);
        const dLegF2 = sdTaperedSeg2D(px, py, -0.07, -0.28, -0.07, -0.77, 0.118, 0.095);
        const dLegB1 = sdTaperedSeg2D(px, py, -0.35, -0.34, -0.35, -0.73, 0.108, 0.088);
        const dLegB2 = sdTaperedSeg2D(px, py, -0.54, -0.38, -0.55, -0.66, 0.090, 0.074);
        const dLegs = Math.min(Math.min(dLegF1, dLegF2), Math.min(dLegB1, dLegB2));
        const dSil = smin(dBody, dLegs, 0.042);
        const dAll = dSil * hs;
        const outA = (1.0 - smoothstep(-aa, aa, dAll - 0.028)) * env;
        if (outA > 0.01) {
          const invO = 1.0 / Math.max(outA, 1e-4);
          const aaN = aa / Math.max(hs, 0.01);
          const inkA = (1.0 - smoothstep(-aa, aa, dAll - 0.013)) * env;
          let c = mixC(pal.sticker, pal.outline, inkA * invO);

          const bodyA = (1.0 - smoothstep(-aaN, aaN, dSil)) * env;
          if (bodyA > 0.005) {
            let bCol = mixC([0.07, 0.10, 0.13], [0.22, 0.26, 0.31], smoothstep(-0.35, 0.65, py));
            const gloss = (1.0 - smoothstep(0.0, 0.24, Math.hypot((px - 0.34) / 1.15, (py - 0.54) / 0.65))) * 0.48;
            bCol = mixC(bCol, [0.46, 0.52, 0.58], gloss);

            const backLegA = (1.0 - smoothstep(-aaN, aaN, dLegB2)) * smoothstep(-0.40, -0.54, py);
            bCol = mixC(bCol, [0.24, 0.30, 0.36], backLegA * 0.65);

            const spineZone = smoothstep(-0.56, -0.25, py) * (1.0 - smoothstep(0.06, 0.32, px + (py - 0.15) * 0.68));
            const spineBlue = smoothstep(-0.22, -0.06, dSil) * (1.0 - smoothstep(-0.04, 0.02, dSil)) * spineZone;
            const spineRed = smoothstep(-0.11, -0.01, dSil) * spineZone;
            bCol = mixC(bCol, [0.24, 0.72, 0.90], spineBlue * 0.92);
            bCol = mixC(bCol, [0.86, 0.39, 0.33], spineRed * 0.85);

            const jawCurve = 0.02 - 0.26 * Math.pow(px - 0.26, 2) - 0.22 * Math.max(0, 0.14 - px);
            const inChest = (1.0 - smoothstep(-aaN * 1.2, aaN * 1.2, py - jawCurve))
              * smoothstep(-0.02 - aaN, 0.08 + aaN, px)
              * smoothstep(-0.60, -0.44, py);
            if (inChest > 0.005) {
              const jawShad = smoothstep(-0.22, 0.01, py);
              let chCol = mixC([0.95, 0.96, 0.97], [0.64, 0.70, 0.75], jawShad * 0.72);
              const dSt1 = sdTaperedSeg2D(px, py, 0.13, -0.28, 0.34, -0.27, 0.018, 0.040);
              const dSt2 = sdTaperedSeg2D(px, py, 0.14, -0.40, 0.32, -0.39, 0.016, 0.036);
              const dSt3 = sdTaperedSeg2D(px, py, 0.16, -0.51, 0.26, -0.50, 0.014, 0.022);
              const dStripes = Math.min(dSt1, Math.min(dSt2, dSt3));
              chCol = mixC(chCol, [0.26, 0.68, 0.88], (1.0 - smoothstep(-aaN, aaN, dStripes)) * 0.95);
              bCol = mixC(bCol, chCol, inChest);
            }

            const frontFarLegMask = (1.0 - smoothstep(-aaN, aaN, dLegF1)) * (1.0 - smoothstep(-0.36, -0.24, py));
            bCol = mixC(bCol, [0.09, 0.12, 0.16], frontFarLegMask);

            const dDrip1 = sdTaperedSeg2D(px, py, 0.12, 0.01, 0.12, -0.28, 0.042, 0.017);
            const dDrip2 = sdTaperedSeg2D(px, py, 0.31, -0.01, 0.31, -0.14, 0.030, 0.014);
            const dDrip3 = sdTaperedSeg2D(px, py, 0.04, -0.01, 0.04, -0.10, 0.022, 0.012);
            const dDrool = Math.min(dDrip1, Math.min(dDrip2, dDrip3));
            const droolRim = (1.0 - smoothstep(-aaN, aaN, dDrool - 0.022)) * (1.0 - smoothstep(-aaN, aaN, py - (jawCurve + 0.02)));
            const droolIn = (1.0 - smoothstep(-aaN, aaN, dDrool)) * (1.0 - smoothstep(-aaN, aaN, py - (jawCurve + 0.02)));
            bCol = mixC(bCol, [0.54, 0.64, 0.72], droolRim * 0.65);
            bCol = mixC(bCol, [0.92, 0.97, 1.00], droolIn * 0.92);

            const dJawLine = Math.abs(py - jawCurve) - 0.022;
            const jawLineA = (1.0 - smoothstep(-aaN, aaN, dJawLine)) * smoothstep(-0.02, 0.07, px) * (1.0 - smoothstep(0.48, 0.58, px));
            bCol = mixC(bCol, [0.06, 0.08, 0.10], jawLineA * 0.85);

            const dEye0 = Math.hypot(px - 0.18, py - 0.37) - 0.105;
            const dEye1 = Math.hypot(px - 0.37, py - 0.31) - 0.048;
            const dEye2 = Math.hypot(px - 0.01, py - 0.41) - 0.032;
            const dEyes = Math.min(dEye0, Math.min(dEye1, dEye2));
            const glowA = (1.0 - smoothstep(-0.02, 0.075, dEyes)) * 0.78;
            const eyeA = 1.0 - smoothstep(-aaN, aaN, dEyes);
            bCol = mixC(bCol, [0.94, 0.56, 0.24], glowA);
            bCol = mixC(bCol, [0.98, 0.99, 1.00], eyeA);

            const dWisp = smin(
              sdTaperedSeg2D(px, py, -0.16, -0.52, -0.34, -0.44, 0.085, 0.068),
              sdTaperedSeg2D(px, py, -0.32, -0.44, -0.46, -0.28, 0.062, 0.022),
              0.05
            );
            const wispRim = 1.0 - smoothstep(-aaN, aaN, dWisp - 0.020);
            const wispIn = 1.0 - smoothstep(-aaN, aaN, dWisp);
            bCol = mixC(bCol, [0.54, 0.60, 0.64], wispRim * 0.62);
            bCol = mixC(bCol, [0.90, 0.93, 0.95], wispIn * 0.92);

            c = mixC(c, bCol, bodyA * invO);
          }
          return { col: c, a: outA };
        }
      } else if (f.paopao.fx.happy === 'petals') {
        const hx = (i === 0 ? 0.76 : -0.72) + 0.06 * Math.sin(ph * TAU);
        const hy = 1.22 + ph * 0.42;
        const hs = lerp(0.125, 0.208, Math.sin(ph * PI));
        const dx = cx - hx, dy = cy - hy;
        if (Math.abs(dx) > hs * 1.25 + 0.05 || Math.abs(dy) > hs * 1.25 + 0.05) continue;
        const rot = (i === 0 ? 1.0 : -1.0) * (ph * 1.15) + i * 0.62;
        const ca = Math.cos(rot), sa = Math.sin(rot);
        const px = (dx * ca + dy * sa) / Math.max(hs, 0.01);
        const py = (-dx * sa + dy * ca) / Math.max(hs, 0.01);

        let dMin = 1e5, dSec = 1e5;
        let dFil = 1e5, dDot = 1e5;
        for (let k = 0; k < 5; k++) {
          const ap = k * (TAU / 5.0) + 0.5 * PI;
          const dp = Math.hypot(px - 0.50 * Math.cos(ap), py - 0.50 * Math.sin(ap)) - 0.47;
          if (dp < dMin) { dSec = dMin; dMin = dp; }
          else if (dp < dSec) { dSec = dp; }

          const as = (k + 0.5) * (TAU / 5.0) + 0.5 * PI;
          const cs = Math.cos(as), ss = Math.sin(as);
          const df = sdSeg2D(px, py, 0.12 * cs, 0.12 * ss, 0.37 * cs, 0.37 * ss) - 0.024;
          if (df < dFil) dFil = df;
          const dd = Math.hypot(px - 0.41 * cs, py - 0.41 * ss) - 0.072;
          if (dd < dDot) dDot = dd;
        }
        const dFlower = dMin * hs;
        const outA = (1.0 - smoothstep(-aa, aa, dFlower - 0.028)) * env;
        if (outA > 0.01) {
          const invO = 1.0 / Math.max(outA, 1e-4);
          const aaN = aa / Math.max(hs, 0.01);
          const inkA = (1.0 - smoothstep(-aa, aa, dFlower - 0.013)) * env;
          let c = mixC(pal.sticker, pal.outline, inkA * invO);

          const flA = (1.0 - smoothstep(-aa, aa, dFlower)) * env;
          if (flA > 0.005) {
            const r = Math.hypot(px, py);
            let fCol = mixC([0.82, 0.17, 0.30], [0.95, 0.42, 0.55], smoothstep(0.18, 0.62, r));
            fCol = mixC(fCol, [1.00, 0.74, 0.80], smoothstep(0.62, 0.96, r));

            const seam = dSec - dMin;
            const creaseA = (1.0 - smoothstep(0.0, 0.11, seam)) * smoothstep(0.16, 0.34, r) * (1.0 - smoothstep(0.64, 0.84, r));
            fCol = mixC(fCol, [0.64, 0.11, 0.23], creaseA * 0.52);

            const calyxA = 1.0 - smoothstep(-aaN, aaN, r - 0.23);
            fCol = mixC(fCol, [0.66, 0.11, 0.22], calyxA * 0.55);

            const filA = 1.0 - smoothstep(-aaN, aaN, dFil);
            fCol = mixC(fCol, [0.99, 0.86, 0.46], filA * 0.92);

            const coreA = 1.0 - smoothstep(-aaN, aaN, r - 0.155);
            fCol = mixC(fCol, [0.94, 0.66, 0.15], coreA);

            const dotRimA = 1.0 - smoothstep(-aaN, aaN, dDot - 0.024);
            fCol = mixC(fCol, [0.76, 0.46, 0.08], dotRimA * 0.75);
            const dotA = 1.0 - smoothstep(-aaN, aaN, dDot);
            fCol = mixC(fCol, [1.00, 0.95, 0.56], dotA);

            c = mixC(c, fCol, flA * invO);
          }
          return { col: c, a: outA };
        }
      } else if (f.paopao.fx.happy === 'fire') {
        const hx = (i === 0 ? 0.66 : -0.62) + 0.08 * Math.sin(ph * TAU);
        const hy = 1.14 + ph * 0.46;
        const hs = lerp(0.078, 0.132, Math.sin(ph * PI));
        const px = (cx - hx) / Math.max(hs, 0.01), py = (cy - hy) / Math.max(hs, 0.01);
        const dFlame = smin(Math.hypot(px, py + 0.15) - 0.72, sdTriangle2D(px, py, -0.62, 0.05, 0.62, 0.05, 0.06, 1.18), 0.25) * hs;
        const dCore = (Math.hypot(px / 0.42, (py + 0.22) / 0.55) - 1.0) * hs * 0.45;
        const outA = (1.0 - smoothstep(-aa, aa, dFlame - 0.028)) * env;
        if (outA > 0.01) {
          const invO = 1.0 / Math.max(outA, 1e-4);
          let c = mixC(pal.sticker, pal.outline, (1.0 - smoothstep(-aa, aa, dFlame - 0.013)) * env * invO);
          c = mixC(c, [0.88, 0.23, 0.15], (1.0 - smoothstep(-aa, aa, dFlame)) * env * invO);
          c = mixC(c, [0.99, 0.88, 0.41], (1.0 - smoothstep(-aa, aa, dCore)) * env * invO);
          return { col: c, a: outA };
        }
      } else if (f.paopao.fx.happy === 'waves') {
        const hx = (i === 0 ? 0.72 : -0.68) + 0.07 * Math.sin(ph * TAU);
        const hy = 1.20 + ph * 0.42;
        const hs = lerp(0.115, 0.185, Math.sin(ph * PI));
        const dx = cx - hx, dy = cy - hy;
        if (Math.abs(dx) > hs * 1.25 + 0.05 || Math.abs(dy) > hs * 1.25 + 0.05) continue;
        const rot = (i === 0 ? -0.25 : 0.25) + 0.22 * Math.sin(ph * TAU);
        const ca = Math.cos(rot), sa = Math.sin(rot);
        const px = (dx * ca + dy * sa) / Math.max(hs, 0.01);
        const py = (-dx * sa + dy * ca) / Math.max(hs, 0.01);
        const dMoon = Math.max(Math.hypot(px, py) - 0.74, -(Math.hypot(px - 0.34, py - 0.22) - 0.62));
        const sx = Math.abs(px - 0.36), sy = Math.abs(py - 0.22);
        const sz = 0.28;
        const dStar = Math.min((sx + sy - sz) * 0.707, Math.min(Math.max(sx - sz * 0.26, sy - sz), Math.max(sy - sz * 0.26, sx - sz)));
        const dAll = Math.min(dMoon, dStar) * hs;
        const outA = (1.0 - smoothstep(-aa, aa, dAll - 0.028)) * env;
        if (outA > 0.01) {
          const invO = 1.0 / Math.max(outA, 1e-4);
          const inkA = (1.0 - smoothstep(-aa, aa, dAll - 0.013)) * env;
          let c = mixC(pal.sticker, pal.outline, inkA * invO);
          const moonA = (1.0 - smoothstep(-aa, aa, dMoon * hs)) * env;
          if (moonA > 0.005) {
            const mCol = mixC(pal.accentBase, pal.tasselLit, smoothstep(-0.65, 0.65, py));
            c = mixC(c, mCol, moonA * invO);
          }
          const starA = (1.0 - smoothstep(-aa, aa, dStar * hs)) * env;
          if (starA > 0.005) {
            c = mixC(c, [1.0, 0.94, 0.56], starA * invO);
          }
          return { col: c, a: outA };
        }
      } else if (f.paopao.fx.happy === 'stones') {
        // Floating glossy black & white Go stones with golden star accents.
        const hx = (i === 0 ? 0.80 : -0.72) + 0.06 * Math.sin(ph * TAU);
        const hy = 1.24 + ph * 0.42;
        const hs = lerp(0.110, 0.175, Math.sin(ph * PI));
        const dx = cx - hx, dy = cy - hy;
        if (Math.abs(dx) > hs * 1.25 + 0.05 || Math.abs(dy) > hs * 1.25 + 0.05) continue;
        const px = dx / Math.max(hs, 0.01), py = dy / Math.max(hs, 0.01);
        const dStone = (Math.hypot(px / 0.78, py / 0.68) - 1.0) * 0.68;
        const spx = Math.abs(px - (i === 0 ? 0.56 : -0.56)), spy = Math.abs(py - 0.52);
        const sz = 0.28;
        const dStar = Math.min((spx + spy - sz) * 0.707, Math.min(Math.max(spx - sz * 0.26, spy - sz), Math.max(spy - sz * 0.26, spx - sz)));
        const dAll = Math.min(dStone, dStar) * hs;
        const outA = (1.0 - smoothstep(-aa, aa, dAll - 0.028)) * env;
        if (outA > 0.01) {
          const invO = 1.0 / Math.max(outA, 1e-4);
          const inkA = (1.0 - smoothstep(-aa, aa, dAll - 0.013)) * env;
          let c = mixC(pal.sticker, pal.outline, inkA * invO);
          const stoneA = (1.0 - smoothstep(-aa, aa, dStone * hs)) * env;
          if (stoneA > 0.005) {
            const hi = 1.0 - smoothstep(0.0, 0.48, Math.hypot(px + 0.24, py - 0.24));
            const sCol = i === 0
              ? mixC([0.11, 0.12, 0.14], [0.58, 0.60, 0.64], hi * 0.88)
              : mixC([0.82, 0.80, 0.76], [1.0, 1.0, 0.99], clamp(0.45 + hi * 0.65, 0, 1));
            c = mixC(c, sCol, stoneA * invO);
          }
          const starA = (1.0 - smoothstep(-aa, aa, dStar * hs)) * env;
          if (starA > 0.005) {
            c = mixC(c, pal.spikeLit, starA * invO);
          }
          return { col: c, a: outA };
        }
      } else {
        const hx = (i === 0 ? 0.66 : -0.62) + 0.08 * Math.sin(ph * TAU);
        const hy = 1.14 + ph * 0.46;
        const hs = lerp(0.06, 0.11, Math.sin(ph * PI));
        const px = Math.abs(cx - hx) / Math.max(hs, 0.01), py = (cy - hy) / Math.max(hs, 0.01);
        let dHeart;
        if (py + px > 1.0) {
          dHeart = Math.hypot(px - 0.25, py - 0.75) - 0.353;
        } else {
          const m = 0.5 * Math.max(px + py, 0);
          dHeart = Math.min(Math.hypot(px, py - 1.0), Math.hypot(px - m, py - m)) * (px - py > 0 ? 1 : -1);
        }
        dHeart *= hs;
        const outA = (1.0 - smoothstep(-aa, aa, dHeart - 0.025)) * env;
        if (outA > 0.01) {
          const inA = (1.0 - smoothstep(-aa, aa, dHeart)) * env;
          return { col: mixC(pal.sticker, [0.94, 0.48, 0.55], inA / Math.max(outA, 1e-4)), a: outA };
        }
      }
    }
  }

  if (f.pose.fxZzz > 0.05) {
    for (let i = 0; i < 2; i++) {
      const ph = (f.pose.fxPhase * 0.42 + i * 0.5) % 1.0;
      const s = lerp(0.060, 0.115, ph);
      const zx = -0.34 - ph * 0.30 + 0.05 * Math.sin(ph * TAU);
      const zy = 1.12 + ph * 0.46;
      const zpx = cx - zx, zpy = cy - zy;
      const dz = Math.min(
        sdSeg2D(zpx, zpy, -s, s, s, s),
        sdSeg2D(zpx, zpy, s, s, -s, -s),
        sdSeg2D(zpx, zpy, -s, -s, s, -s)
      ) - s * 0.24;
      const env = Math.sin(ph * PI) * f.pose.fxZzz;
      const outA = (1.0 - smoothstep(-aa, aa, dz - 0.026)) * env;
      if (outA > 0.01) {
        const inA = (1.0 - smoothstep(-aa, aa, dz)) * env;
        const zCol = f.paopao.fx.zzz;
        return { col: mixC(pal.sticker, zCol, inA / Math.max(outA, 1e-4)), a: outA };
      }
    }
  }

  if (f.pose.fxSpark > 0.05) {
    const sx = Math.abs(cx - 0.50), sy = Math.abs(cy - (1.04 + f.pose.bounceY));
    const sz = 0.14 * f.pose.fxSpark;
    const d = Math.min((sx + sy - sz) * 0.707, Math.min(Math.max(sx - sz * 0.28, sy - sz), Math.max(sy - sz * 0.28, sx - sz)));
    const outA = (1.0 - smoothstep(-aa, aa, d - 0.025)) * f.pose.fxSpark;
    if (outA > 0.01) {
      const inA = (1.0 - smoothstep(-aa, aa, d)) * f.pose.fxSpark;
      const spCol = f.paopao.fx.happy === 'ink' ? pal.accentLit : (f.paopao.fx.happy === 'fire') ? [0.99, 0.88, 0.41] : f.paopao.fx.happy === 'petals' ? pal.tagYelLit : f.paopao.fx.happy === 'waves' ? pal.tasselLit : f.paopao.fx.happy === 'stones' ? pal.spikeLit : pal.yelLit;
      return { col: mixC(pal.sticker, spCol, inA / Math.max(outA, 1e-4)), a: outA };
    }
  }

  if ((f.pose.spinnerAlpha || 0) > 0.05) {
    const spx = cx, spy = cy - (1.28 + f.pose.bounceY);
    const r = Math.hypot(spx, spy);
    if (r < 0.28) {
      const ang = Math.atan2(spy, spx);
      let bestA = 0, bestCol = [1, 1, 1];
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        const dSpoke = sdSeg2D(spx, spy, Math.cos(a) * 0.075, Math.sin(a) * 0.075, Math.cos(a) * 0.165, Math.sin(a) * 0.165) - 0.022;
        const sa = (1.0 - smoothstep(-aa, aa, dSpoke)) * f.pose.spinnerAlpha;
        if (sa > bestA) {
          bestA = sa;
          const phase = ((k / 8) - (f.pose.spinnerPhase || 0) + 2) % 1;
          const bright = 0.25 + 0.75 * Math.pow(1 - phase, 1.5);
          bestCol = f.paopao.fx.happy === 'ink' ? mixC([0.2, 0.25, 0.28], pal.accentLit, bright) : [bright, bright, bright];
        }
      }
      if (bestA > 0.01) return { col: bestCol, a: bestA };
    }
  }

  return null;
}

function traceSingleRay(f, rdcx, rdcy, rdcz, tNear, tFar, partsMask, pad) {
  const m = f.camToLocal;
  const rdlx = rdcx * m[0][0] + rdcy * m[1][0] + rdcz * m[2][0];
  const rdly = rdcx * m[0][1] + rdcy * m[1][1] + rdcz * m[2][1];
  const rdlz = rdcx * m[0][2] + rdcy * m[1][2] + rdcz * m[2][2];
  const dx = rdlx * f.invStXZ;
  const dy = rdly * f.invSqY;
  const dz = rdlz * f.invStXZ;
  const dQLen = Math.hypot(dx, dy, dz);
  const stepK = 0.92 / (f.scaleComp * Math.max(dQLen, 1e-4));
  const ox = f.camOriginQ[0], oy = f.camOriginQ[1], oz = f.camOriginQ[2];

  let t = tNear, minD = 1e6, tMin = tNear, hit = false;
  for (let s = 0; s < 56; s++) {
    const d = evalSceneDist(f, partsMask, ox + dx * t, oy + dy * t, oz + dz * t);
    if (d < minD) { minD = d; tMin = t; }
    if (d < 0.0028) { hit = true; break; }
    t += Math.max(d * stepK, 0.006);
    if (t > tFar) break;
  }

  if (!hit && pad > 0 && minD < pad * 1.25) {
    let stepR = Math.max(minD * 0.70, 0.012);
    for (let r = 0; r < 2; r++) {
      const tL = Math.max(tMin - stepR, tNear);
      const tR = Math.min(tMin + stepR, tFar);
      const dL = evalSceneDist(f, partsMask, ox + dx * tL, oy + dy * tL, oz + dz * tL);
      if (dL < minD) { minD = dL; tMin = tL; }
      const dR = evalSceneDist(f, partsMask, ox + dx * tR, oy + dy * tR, oz + dz * tR);
      if (dR < minD) { minD = dR; tMin = tR; }
      stepR *= 0.45;
    }
    if (minD < 0.0028) { hit = true; t = tMin; }
  }

  if (!hit) return { hit: false, minDist: minD, tMin };

  const px = f.camOriginLocal[0] + rdlx * t;
  const py = f.camOriginLocal[1] + rdly * t;
  const pz = f.camOriginLocal[2] + rdlz * t;
  const qx = px * f.invStXZ, qy = py * f.invSqY, qz = pz * f.invStXZ;

  let bestD = 1e6, bestMat = MAT_NONE;
  let secondD = 1e6, secondMat = MAT_NONE;
  const consider = (d, mat) => {
    if (d < bestD) {
      if (bestMat !== MAT_NONE && bestMat !== mat) { secondD = bestD; secondMat = bestMat; }
      bestD = d; bestMat = mat;
    } else if (mat !== bestMat && d < secondD) {
      secondD = d; secondMat = mat;
    }
  };
  for (let i = 0; i < 6; i++) {
    if (partsMask & (1 << i)) consider(evalPart(f, i, qx, qy, qz), PART_MAT[i]);
  }
  if (partsMask & (1 << 6)) {
    const dc = evalCord(f, qx, qy, qz) * f.scaleComp;
    const dt = evalTag(f, qx, qy, qz) * f.scaleComp;
    if (dc < dt) consider(dc, MAT_CORD); else consider(dt, MAT_TAG);
  }

  const nLoc = calcNormalPart(f, px, py, pz, bestMat, bestD);
  const lm = f.localToCam;
  const ncx = lm[0][0] * nLoc[0] + lm[1][0] * nLoc[1] + lm[2][0] * nLoc[2];
  const ncy = lm[0][1] * nLoc[0] + lm[1][1] * nLoc[1] + lm[2][1] * nLoc[2];
  const ncz = lm[0][2] * nLoc[0] + lm[1][2] * nLoc[1] + lm[2][2] * nLoc[2];
  const nl = Math.hypot(ncx, ncy, ncz) || 1;

  let aux = 0;
  if (bestMat === MAT_HORN) aux = evalHornGradT(f, qx, qy, qz);
  else if (bestMat === MAT_TAIL) aux = evalTailSwirl(f, qx, qy, qz);
  else if (bestMat === MAT_TAG) aux = evalTagEdge(f, qx, qy, qz);

  let ao = 1.0;
  const seamDist = Math.max(0, secondD - bestD);
  if (seamDist < 0.22 && secondMat !== MAT_NONE) {
    const aqX = (px + nLoc[0] * 0.065) * f.invStXZ;
    const aqY = (py + nLoc[1] * 0.065) * f.invSqY;
    const aqZ = (pz + nLoc[2] * 0.065) * f.invStXZ;
    const aoD = evalSceneDist(f, partsMask, aqX, aqY, aqZ);
    ao = clamp(0.50 + 0.50 * clamp(aoD / 0.065, 0, 1), 0.54, 1.0);
  }

  return {
    hit: true,
    minDist: 0,
    tHit: t,
    mat: bestMat,
    otherMat: secondMat,
    seamDist,
    otherDist: secondD,
    px, py, pz,
    nx: nLoc[0], ny: nLoc[1], nz: nLoc[2],
    ncx: ncx / nl, ncy: ncy / nl, ncz: ncz / nl,
    rdcx, rdcy, rdcz,
    rdlx, rdly, rdlz,
    aux,
    ao,
  };
}

export function renderPaopaoCPU(pose, opts, outRGBA) {
  const f = preparePaopaoFrame(pose, opts);
  const W = f.width, H = f.height;
  const out = outRGBA || new Uint8ClampedArray(W * H * 4);
  const pal = f.paopao.palette;
  const aa2x = opts.aa !== false;

  if (f.bgClearOpaque) {
    const br = Math.round(f.bgColor[0] * 255);
    const bg = Math.round(f.bgColor[1] * 255);
    const bb = Math.round(f.bgColor[2] * 255);
    for (let i = 0; i < W * H * 4; i += 4) {
      out[i] = br; out[i + 1] = bg; out[i + 2] = bb; out[i + 3] = 255;
    }
  } else {
    out.fill(0);
  }

  const camDist = f.camDist;
  const allR = f.allSphereRad + f.outlinePadWorld * 1.25 + 3.0 * f.invPxPerUnit;
  const allOcX = -f.allSphereCam[0], allOcY = -f.allSphereCam[1], allOcZ = camDist - f.allSphereCam[2];
  const allC = allOcX * allOcX + allOcY * allOcY + allOcZ * allOcZ - allR * allR;
  const partOcX = new Float64Array(7);
  const partOcY = new Float64Array(7);
  const partOcZ = new Float64Array(7);
  const partC = new Float64Array(7);
  for (let i = 0; i < 7; i++) {
    const ocx = -f.partSphCam[i][0], ocy = -f.partSphCam[i][1], ocz = camDist - f.partSphCam[i][2];
    const pr = f.partPadRad[i] + 0.04;
    partOcX[i] = ocx; partOcY[i] = ocy; partOcZ[i] = ocz;
    partC[i] = ocx * ocx + ocy * ocy + ocz * ocz - pr * pr;
  }
  const inkEdge = f.inkPx;
  const stickEdge = f.inkPx + f.stickerPx;
  const fxActive = f.enableFx && (
    f.trailVis > 0.01 || f.pose.fxZzz > 0.05 || f.pose.fxHearts > 0.05 ||
    f.pose.fxShock > 0.05 || f.pose.fxSpark > 0.05 || (f.pose.spinnerAlpha || 0) > 0.05
  );

  for (let py = 0; py < H; py++) {
    const cy = (f.centerY - (py + 0.5)) * f.invPxPerUnit;
    for (let px = 0; px < W; px++) {
      const cx = ((px + 0.5) - f.centerX) * f.invPxPerUnit;

      let r = 0, g = 0, b = 0, a = 0;
      const blendOver = (col, alpha) => {
        if (alpha <= 0.001) return;
        const na = alpha + a * (1 - alpha);
        if (na > 1e-5) {
          r = (col[0] * alpha + r * a * (1 - alpha)) / na;
          g = (col[1] * alpha + g * a * (1 - alpha)) / na;
          b = (col[2] * alpha + b * a * (1 - alpha)) / na;
          a = na;
        }
      };

      if (f.groundShadow) {
        const sa = evalGroundShadow(f, cx, cy);
        if (sa > 0.002) blendOver([0.05, 0.06, 0.08], sa);
      }

      if (fxActive) {
        const tr = evalTrail(f, cx, cy);
        if (tr) blendOver(tr.col, tr.a);
        const pil = evalSleepPillowBg(f, cx, cy);
        if (pil) blendOver(pil.col, pil.a);
      }

      const rInvL = 1.0 / Math.hypot(cx, cy, camDist);
      const rdcx = cx * rInvL, rdcy = cy * rInvL, rdcz = -camDist * rInvL;
      const allB = allOcX * rdcx + allOcY * rdcy + allOcZ * rdcz;
      if (allB * allB - allC > 0) {
        let partsMask = 0;
        let tNear = 1e6, tFar = 0;
        for (let i = 0; i < 7; i++) {
          const pb = partOcX[i] * rdcx + partOcY[i] * rdcy + partOcZ[i] * rdcz;
          const disc = pb * pb - partC[i];
          if (disc > 0) {
            partsMask |= (1 << i);
            const hc = Math.sqrt(disc);
            const t0 = Math.max(0.2, -pb - hc);
            const t1 = -pb + hc;
            if (t0 < tNear) tNear = t0;
            if (t1 > tFar) tFar = t1;
          }
        }
        if (partsMask && tFar > tNear) {
          const h = traceSingleRay(f, rdcx, rdcy, rdcz, tNear, tFar, partsMask, f.reachWorld);
          if (h.hit) {
            const aaDepth = f.invPxPerUnit * (-rdcz * h.tHit / camDist);
            let col = shadeHit(f, h, aaDepth);

            if (aa2x && h.mat === MAT_BODY && (h.nz > 0.18 || Math.abs(h.nx) > 0.22)) {
              const eps = aaDepth * 0.28;
              let accR = col[0], accG = col[1], accB = col[2];
              const m = f.camToLocal;
              const oxs = [-eps, eps, -eps, eps], oys = [-eps, -eps, eps, eps];
              let samples = 1;
              for (let k = 0; k < 4; k++) {
                const sub = {
                  ...h,
                  px: h.px + m[0][0] * oxs[k] + m[1][0] * oys[k],
                  py: h.py + m[0][1] * oxs[k] + m[1][1] * oys[k],
                  pz: h.pz + m[0][2] * oxs[k] + m[1][2] * oys[k],
                };
                const sc = shadeHit(f, sub, aaDepth * 0.7);
                accR += sc[0]; accG += sc[1]; accB += sc[2]; samples++;
              }
              col = [accR / samples, accG / samples, accB / samples];
            }
            blendOver(col, 1.0);
          } else {
            const mdPx = h.minDist * f.pxPerUnit * (camDist / Math.max(-rdcz * h.tMin, 0.5));
            if (mdPx < stickEdge + 1.0) {
              if (f.stickerBorder) {
                const stickA = 1.0 - smoothstep(stickEdge - 0.65, stickEdge + 0.65, mdPx);
                const inkA = f.outlineScale > 0.05 ? (1.0 - smoothstep(inkEdge - 0.65, inkEdge + 0.65, mdPx)) : 0;
                if (stickA > 0.005) {
                  blendOver(mixC(pal.sticker, pal.outline, inkA / Math.max(stickA, 1e-4)), stickA);
                }
              } else if (f.outlineScale > 0.05) {
                const inkA = 1.0 - smoothstep(inkEdge - 0.65, inkEdge + 0.65, mdPx);
                if (inkA > 0.005) blendOver(pal.outline, inkA);
              }
            }
          }
        }
      }

      if (fxActive) {
        const fg = evalForegroundFx(f, cx, cy);
        if (fg) blendOver(fg.col, fg.a);
      }

      const finalA = a * f.masterAlpha;
      const idx = (py * W + px) * 4;
      if (f.bgClearOpaque) {
        out[idx]     = Math.round(clamp(r * finalA + f.bgColor[0] * (1 - finalA), 0, 1) * 255);
        out[idx + 1] = Math.round(clamp(g * finalA + f.bgColor[1] * (1 - finalA), 0, 1) * 255);
        out[idx + 2] = Math.round(clamp(b * finalA + f.bgColor[2] * (1 - finalA), 0, 1) * 255);
        out[idx + 3] = 255;
      } else if (finalA > 0.001) {
        out[idx]     = Math.round(clamp(r, 0, 1) * 255);
        out[idx + 1] = Math.round(clamp(g, 0, 1) * 255);
        out[idx + 2] = Math.round(clamp(b, 0, 1) * 255);
        out[idx + 3] = Math.round(clamp(finalA, 0, 1) * 255);
      }
    }
  }

  return out;
}
