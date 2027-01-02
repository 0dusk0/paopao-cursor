import { evalBody, spineOffset } from './body_sdf.js';
import { DEG2RAD, PI, clamp, lerp, smoothstep } from './paopao_pose.js';
import { getPaopao, deriveShadingTriad, hexToRgb01 } from './paopao_catalog.js';

export function v3(x, y, z) { return [x, y, z]; }
export function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
export function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
export function mul3s(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
export function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
export function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
export function len3(a) { return Math.hypot(a[0], a[1], a[2]); }
export function norm3(a) {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
}
export function lerp3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function matRotX(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [[1, 0, 0], [0, c, s], [0, -s, c]];
}
export function matRotY(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [[c, 0, -s], [0, 1, 0], [s, 0, c]];
}
export function matRotZ(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [[c, s, 0], [-s, c, 0], [0, 0, 1]];
}
export function matMulV(m, v) {
  return [
    m[0][0] * v[0] + m[1][0] * v[1] + m[2][0] * v[2],
    m[0][1] * v[0] + m[1][1] * v[1] + m[2][1] * v[2],
    m[0][2] * v[0] + m[1][2] * v[1] + m[2][2] * v[2],
  ];
}
export function matMul(a, b) {
  return [matMulV(a, b[0]), matMulV(a, b[1]), matMulV(a, b[2])];
}
export function matTranspose(m) {
  return [
    [m[0][0], m[1][0], m[2][0]],
    [m[0][1], m[1][1], m[2][1]],
    [m[0][2], m[1][2], m[2][2]],
  ];
}
export function basisFromAxis(yAxis, hintZ = [0, 0, 1]) {
  const up = norm3(yAxis);
  let ref = hintZ;
  if (Math.abs(dot3(up, ref)) > 0.95) ref = [1, 0, 0];
  const right = norm3(cross3(up, ref));
  const fwd = norm3(cross3(right, up));
  return [right, up, fwd];
}

function makeCapsule(a, b, ra, rb) {
  const ba = sub3(b, a);
  const inv = 1 / Math.max(dot3(ba, ba), 1e-6);
  return { a, b, ba, inv, ra, dr: rb - ra, rb };
}

function makeDorsal(a, b, c, baseHalf, apexHalf, bevel) {
  const P = [a, b, c];
  const E = [
    [b[0] - a[0], b[1] - a[1]],
    [c[0] - b[0], c[1] - b[1]],
    [a[0] - c[0], a[1] - c[1]],
  ];
  const inv = E.map((e) => 1 / Math.max(e[0] * e[0] + e[1] * e[1], 1e-6));
  const sgn = (E[0][0] * E[2][1] - E[0][1] * E[2][0]) >= 0 ? 1 : -1;
  const baseY = Math.min(a[1], b[1]);
  const invH = 1 / Math.max(c[1] - baseY, 1e-4);
  return { P, E, inv, sgn, baseY, invH, baseHalf, dHalf: apexHalf - baseHalf, bevel };
}

export function preparePaopaoFrame(pose, opts = {}) {
  const paopao = getPaopao(opts.paopao || 'dusk');
  const paopaoIdx = paopao.index;
  const isDusk = paopaoIdx === 0;
  const isShu  = paopaoIdx === 1;
  const isNian = paopaoIdx === 2;
  const isSi   = paopaoIdx === 3;
  const isLing = paopaoIdx === 4;
  const isLongNian = paopaoIdx === 5;
  const isWang = paopaoIdx === 6;

  const width = Math.max(16, Math.round(opts.width || 204));
  const height = Math.max(16, Math.round(opts.height || 204));
  const scale = opts.scale == null ? 1.0 : opts.scale;
  const cameraElevDeg = opts.cameraElevDeg == null ? 20.0 : opts.cameraElevDeg;
  const masterAlpha = opts.masterAlpha == null ? 1.0 : clamp(opts.masterAlpha, 0, 1);
  const outlineScale = opts.outlineScale == null ? 1.0 : clamp(opts.outlineScale, 0, 2.0);
  const stickerBorder = opts.stickerBorder !== false;
  const groundShadow = opts.groundShadow !== false;
  const enableFx = opts.enableFx !== false;
  const lit = opts.lit !== false;

  const longAmt = clamp(pose.stretchAmt || 0, 0, 1);

  const unitFactor = isLongNian ? 0.225 : (isShu || isSi) ? 0.345 : 0.32;
  let baseUnit = Math.min(width, height) * unitFactor * scale;
  if (longAmt > 0.01) baseUnit *= lerp(1.0, isLongNian ? 0.78 : 0.75, longAmt);
  const pxPerUnit = Math.max(16.0, baseUnit);
  const invPxPerUnit = 1.0 / pxPerUnit;

  const centerX = width * 0.50 + (opts.subpixelX || 0);
  const centerY = height * lerp(isLongNian ? 0.66 : 0.69, isLongNian ? 0.83 : 0.81, longAmt) + (opts.subpixelY || 0);

  const elev = cameraElevDeg * DEG2RAD;
  const camRot = matRotX(elev);
  const camDist = opts.camDist == null ? 5.8 : clamp(opts.camDist, 3.0, 40.0);
  const yaw = pose.yaw + (pose.swayYaw || 0);
  const charToWorld = matMul(matMul(matRotY(yaw), matRotX(-pose.pitch)), matRotZ(pose.roll));
  const localToCam = matMul(camRot, charToWorld);
  const camToLocal = matTranspose(localToCam);
  const rootOffsetCam = matMulV(camRot, [0, pose.bounceY, 0]);
  const camOriginLocal = matMulV(camToLocal, sub3([0, 0, camDist], rootOffsetCam));
  const rayDirLocal = norm3(matMulV(camToLocal, [0, 0, -1]));
  const lightCam = norm3([-0.40, 0.72, 0.57]);
  const lightDirLocal = norm3(matMulV(camToLocal, lightCam));

  const sqY = clamp(pose.squashY, 0.65, 1.45);
  const stXZ = clamp(pose.stretchXZ, 0.70, 1.40);
  const invSqY = 1.0 / sqY;
  const invStXZ = 1.0 / stXZ;
  const scaleComp = Math.min(sqY, stXZ);
  const camOriginQ = [camOriginLocal[0] * invStXZ, camOriginLocal[1] * invSqY, camOriginLocal[2] * invStXZ];

  const wag = pose.tailWag || 0;
  const tLift = pose.tailLift || 0;
  const headRad = isSi ? [0.542, 0.486, 0.494] : isLongNian ? [0.538, 0.490, 0.485] : [0.522, 0.470, 0.486];
  const p0Norm = isSi ? [0, 0.49, 0.19] : isLongNian ? [0, 0.475, 0.96] : [0, 0.48, 0.22];
  const p1Norm = isSi ? [0, 0.48, -0.05] : isLongNian ? [0, 0.455, 0.00] : [0, 0.47, -0.05];
  const p2Norm = isSi
    ? [wag * 0.12, 0.45 + tLift * 0.08, -0.30]
    : isLongNian
      ? [wag * 0.095, 0.442 + tLift * 0.025, -1.26]
      : [wag * 0.12, 0.44 + tLift * 0.07, -0.35];
  const p3Norm = isSi
    ? [wag * 0.27, 0.50 + tLift * 0.22, -0.58]
    : isLongNian
      ? [wag * 0.42, 0.950 + tLift * 0.22, -1.54]
      : [wag * 0.28, 0.48 + tLift * 0.20, -0.65];

  const p0Long = isLongNian ? [0, 1.88, 0.22] : [0, 1.46, 0.14];
  const p1Long = isLongNian ? [0, 1.14, 0.06] : [0, 0.92, 0.10];
  const p2Long = isLongNian ? [wag * 0.08, 0.44, -0.26] : [wag * 0.08, 0.41, -0.02];
  const p3Long = isLongNian ? [wag * 0.24, 0.44 + tLift * 0.12, -0.78] : [wag * 0.24, 0.28 + tLift * 0.12, -0.54];

  const spineBend = isLongNian ? clamp(pose.spineBend || 0, -0.38, 0.38) * (1 - longAmt) : 0;
  const bendPoint = p => spineBend ? [p[0] + spineOffset(spineBend, p[2]), p[1], p[2]] : p;
  const restHead = lerp3(p0Norm, p0Long, longAmt);
  const pHead = bendPoint(restHead);
  const restMid = lerp3(p1Norm, p1Long, longAmt);
  const restRump = lerp3(p2Norm, p2Long, longAmt);
  const restTail = lerp3(p3Norm, p3Long, longAmt);
  const pMid = bendPoint(restMid);
  const pRump = bendPoint(restRump);
  const pTailTip = bendPoint(restTail);

  let waistCos = 1.0, waistSin = 0.0;
  if (longAmt > 1e-4) {
    const spZ = isLongNian ? lerp(0.96, 0.16, longAmt) : lerp(0.30, 0.12, longAmt);
    const spY = isLongNian ? lerp(0.01, 0.74, longAmt) : lerp(0.03, 0.51, longAmt);
    const baseRot = isLongNian ? Math.atan2(0.01, 0.96) : Math.atan2(0.03, 0.30);
    const waistRot = Math.atan2(spY, spZ) - baseRot;
    waistCos = Math.cos(waistRot);
    waistSin = Math.sin(waistRot);
  }

  const hw = pose.hornWiggle || 0;
  const hRefNorm = isLongNian ? [0, 0.48, 0.22] : p0Norm;
  const hOff = add3(sub3(pHead, hRefNorm), [0, isSi ? 0.034 : 0.026, isSi ? -0.035 : -0.022]);
  let hornBaseL, hornMidL, hornTipL, hornFwdL;
  let hornBaseR, hornMidR, hornTipR, hornFwdR;
  let hornCapsL, hornCapsR, hornForkK;

  if (isDusk) {
    hornBaseL = add3(hOff, [ 0.25, 0.72, 0.26]);
    hornMidL  = add3(hOff, [ 0.43 + hw * 0.14, 0.92, 0.15]);
    hornTipL  = add3(hOff, [ 0.56 + hw * 0.22, 1.13, 0.05]);
    hornFwdL  = add3(hOff, [ 0.48 + hw * 0.12, 1.00, 0.45]);

    hornBaseR = add3(hOff, [-0.25, 0.72, 0.26]);
    hornMidR  = add3(hOff, [-0.43 + hw * 0.14, 0.92, 0.15]);
    hornTipR  = add3(hOff, [-0.56 + hw * 0.22, 1.13, 0.05]);
    hornFwdR  = add3(hOff, [-0.48 + hw * 0.12, 1.00, 0.45]);
    hornForkK = 0.048;
    hornCapsL = [
      makeCapsule(hornBaseL, hornMidL, 0.178, 0.122),
      makeCapsule(hornMidL, hornTipL, 0.122, 0.038),
      makeCapsule(lerp3(hornBaseL, hornMidL, 0.18), hornFwdL, 0.136, 0.036),
    ];
    hornCapsR = [
      makeCapsule(hornBaseR, hornMidR, 0.178, 0.122),
      makeCapsule(hornMidR, hornTipR, 0.122, 0.038),
      makeCapsule(lerp3(hornBaseR, hornMidR, 0.18), hornFwdR, 0.136, 0.036),
    ];
  } else if (isNian || isLongNian) {
    hornBaseL = add3(hOff, [ 0.25, 0.72, 0.26]);
    hornMidL  = add3(hOff, [ 0.42 + hw * 0.14, 0.93, 0.16]);
    hornTipL  = add3(hOff, [ 0.54 + hw * 0.24, 1.14, 0.06]);
    hornFwdL  = add3(hOff, [ 0.49 + hw * 0.12, 1.03, 0.47]);

    hornBaseR = add3(hOff, [-0.25, 0.72, 0.26]);
    hornMidR  = add3(hOff, [-0.42 + hw * 0.14, 0.93, 0.16]);
    hornTipR  = add3(hOff, [-0.54 + hw * 0.24, 1.14, 0.06]);
    hornFwdR  = add3(hOff, [-0.49 + hw * 0.12, 1.03, 0.47]);
    hornForkK = 0.042;
    hornCapsL = [
      makeCapsule(hornBaseL, hornMidL, 0.172, 0.112),
      makeCapsule(hornMidL, hornTipL, 0.112, 0.032),
      makeCapsule(lerp3(hornBaseL, hornMidL, 0.16), hornFwdL, 0.132, 0.030),
    ];
    hornCapsR = [
      makeCapsule(hornBaseR, hornMidR, 0.172, 0.112),
      makeCapsule(hornMidR, hornTipR, 0.112, 0.032),
      makeCapsule(lerp3(hornBaseR, hornMidR, 0.16), hornFwdR, 0.132, 0.030),
    ];
  } else if (isSi) {

    hornBaseL = add3(hOff, [ 0.26, 0.70, 0.25]);
    hornMidL  = add3(hOff, [ 0.43 + hw * 0.14, 0.90, 0.18]);
    hornTipL  = add3(hOff, [ 0.52 + hw * 0.22, 1.08, 0.10]);
    hornFwdL  = add3(hOff, [ 0.44 + hw * 0.10, 0.95, 0.44]);

    hornBaseR = add3(hOff, [-0.26, 0.70, 0.25]);
    hornMidR  = add3(hOff, [-0.43 + hw * 0.14, 0.90, 0.18]);
    hornTipR  = add3(hOff, [-0.52 + hw * 0.22, 1.08, 0.10]);
    hornFwdR  = add3(hOff, [-0.44 + hw * 0.10, 0.95, 0.44]);
    hornForkK = 0.055;
    hornCapsL = [
      makeCapsule(hornBaseL, hornMidL, 0.168, 0.128),
      makeCapsule(hornMidL, hornTipL, 0.128, 0.048),
      makeCapsule(lerp3(hornBaseL, hornMidL, 0.40), hornFwdL, 0.128, 0.056),
    ];
    hornCapsR = [
      makeCapsule(hornBaseR, hornMidR, 0.168, 0.128),
      makeCapsule(hornMidR, hornTipR, 0.128, 0.048),
      makeCapsule(lerp3(hornBaseR, hornMidR, 0.40), hornFwdR, 0.128, 0.056),
    ];
  } else if (isLing) {
    hornBaseL = add3(hOff, [ 0.25, 0.72, 0.26]);
    hornMidL  = add3(hOff, [ 0.43 + hw * 0.14, 0.92, 0.16]);
    hornTipL  = add3(hOff, [ 0.56 + hw * 0.22, 1.13, 0.07]);
    hornFwdL  = add3(hOff, [ 0.48 + hw * 0.12, 0.99, 0.45]);

    hornBaseR = add3(hOff, [-0.25, 0.72, 0.26]);
    hornMidR  = add3(hOff, [-0.43 + hw * 0.14, 0.92, 0.16]);
    hornTipR  = add3(hOff, [-0.56 + hw * 0.22, 1.13, 0.07]);
    hornFwdR  = add3(hOff, [-0.48 + hw * 0.12, 0.99, 0.45]);
    hornForkK = 0.052;
    hornCapsL = [
      makeCapsule(hornBaseL, hornMidL, 0.180, 0.126),
      makeCapsule(hornMidL, hornTipL, 0.126, 0.042),
      makeCapsule(lerp3(hornBaseL, hornMidL, 0.22), hornFwdL, 0.138, 0.044),
    ];
    hornCapsR = [
      makeCapsule(hornBaseR, hornMidR, 0.180, 0.126),
      makeCapsule(hornMidR, hornTipR, 0.126, 0.042),
      makeCapsule(lerp3(hornBaseR, hornMidR, 0.22), hornFwdR, 0.138, 0.044),
    ];
  } else if (isWang) {
    hornBaseL = add3(hOff, [ 0.25, 0.71, 0.24]);
    hornMidL  = add3(hOff, [ 0.44 + hw * 0.14, 0.92, 0.14]);
    hornTipL  = add3(hOff, [ 0.59 + hw * 0.22, 1.15, 0.03]);
    hornFwdL  = add3(hOff, [ 0.46 + hw * 0.11, 0.87, 0.47]);

    hornBaseR = add3(hOff, [-0.25, 0.71, 0.24]);
    hornMidR  = add3(hOff, [-0.44 + hw * 0.14, 0.92, 0.14]);
    hornTipR  = add3(hOff, [-0.59 + hw * 0.22, 1.15, 0.03]);
    hornFwdR  = add3(hOff, [-0.46 + hw * 0.11, 0.87, 0.47]);
    hornForkK = 0.048;
    hornCapsL = [
      makeCapsule(hornBaseL, hornMidL, 0.172, 0.124),
      makeCapsule(hornMidL, hornTipL, 0.124, 0.042),
      makeCapsule(lerp3(hornBaseL, hornMidL, 0.34), hornFwdL, 0.134, 0.044),
    ];
    hornCapsR = [
      makeCapsule(hornBaseR, hornMidR, 0.172, 0.124),
      makeCapsule(hornMidR, hornTipR, 0.124, 0.042),
      makeCapsule(lerp3(hornBaseR, hornMidR, 0.34), hornFwdR, 0.134, 0.044),
    ];
  } else {
    hornBaseL = add3(hOff, [ 0.24, 0.74, 0.28]);
    hornMidL  = add3(hOff, [ 0.41 + hw * 0.15, 0.94, 0.24]);
    hornTipL  = add3(hOff, [ 0.54 + hw * 0.26, 1.13, 0.18]);
    hornFwdL  = add3(hOff, [ 0.38 + hw * 0.10, 0.95, 0.46]);

    hornBaseR = add3(hOff, [-0.24, 0.74, 0.28]);
    hornMidR  = add3(hOff, [-0.41 + hw * 0.15, 0.94, 0.24]);
    hornTipR  = add3(hOff, [-0.54 + hw * 0.26, 1.13, 0.18]);
    hornFwdR  = add3(hOff, [-0.38 + hw * 0.10, 0.95, 0.46]);
    hornForkK = 0.068;
    hornCapsL = [
      makeCapsule(hornBaseL, hornMidL, 0.158, 0.104),
      makeCapsule(hornMidL, hornTipL, 0.104, 0.028),
      makeCapsule(lerp3(hornBaseL, hornMidL, 0.32), hornFwdL, 0.110, 0.036),
    ];
    hornCapsR = [
      makeCapsule(hornBaseR, hornMidR, 0.158, 0.104),
      makeCapsule(hornMidR, hornTipR, 0.104, 0.028),
      makeCapsule(lerp3(hornBaseR, hornMidR, 0.32), hornFwdR, 0.110, 0.036),
    ];
  }

  const charmSwingX = clamp(pose.charmSwingX || 0, -0.45, 0.92);
  const charmSwingZ = clamp(pose.charmSwingZ || 0, -0.85, 0.98);
  const charmTwist  = clamp(pose.charmTwist  || 0, -0.72, 0.72);

  const beadJiggle  = clamp(pose.beadJiggle  || 0, 0.0, 0.075);

  // Si wears the loop around the lower horn, below the fork; Wang wears Go beads around the left horn base.
  const rHornDir = norm3(sub3(hornMidR, hornBaseR));
  const lHornDir = norm3(sub3(hornMidL, hornBaseL));
  const beadHornDir = isWang ? lHornDir : rHornDir;
  const beadHornBase = isWang ? hornBaseL : hornBaseR;
  const rTiltAxis = norm3(add3(beadHornDir, [charmSwingX * (isWang ? 0.08 : 0.10), 0, -charmSwingZ * (isWang ? 0.06 : 0.08)]));
  const rightBeadBasis = basisFromAxis(rTiltAxis, [0, 0, 1]);
  const rightBeadCenter = add3(beadHornBase, mul3s(beadHornDir, (isWang ? 0.115 : isSi ? 0.185 : 0.172) + beadJiggle * (isWang ? 0.65 : 1.0)));

  let leftCordBasis = basisFromAxis(lHornDir, [0, 0, 1]);
  let leftCordCenter = add3(hornBaseL, mul3s(lHornDir, isDusk ? 0.176 : 0.175));

  const minOut = lerp(isShu ? 0.28 : isSi ? 0.24 : 0.22, 0.14, longAmt);
  const restOut = isShu ? 0.42 : isSi ? 0.34 : isWang ? 0.26 : isDusk ? 0.30 : 0.30;
  const restBack = isShu ? 0.24 : isSi ? 0.06 : isWang ? 0.04 : 0.07;
  const swayOut = clamp(lerp(restOut, 0.20, longAmt) + charmSwingX * 0.72, minOut, 1.15);
  const swayBack = clamp(restBack + charmSwingZ, -0.75, 1.12);

  const tagDown = norm3([
    Math.sin(swayOut),
    -Math.cos(swayOut) * Math.cos(swayBack),
    -Math.cos(swayOut) * Math.sin(swayBack),
  ]);
  const tagWidthZ0 = norm3(cross3(tagDown, [1, 0, 0]));
  const tagNormal0 = norm3(cross3(tagWidthZ0, tagDown));

  const baseYaw = isDusk ? 0.34 : isSi ? 0.38 : isNian ? 0.30 : isWang ? 0.26 : 0.08;
  const twistAng = baseYaw + charmTwist * 0.65;
  const ct = Math.cos(twistAng), st = Math.sin(twistAng);
  const tagNormal = norm3(add3(mul3s(tagNormal0, ct), mul3s(tagWidthZ0, st)));
  const tagWidthZ = norm3(sub3(mul3s(tagWidthZ0, ct), mul3s(tagNormal0, st)));

  let leftTagBasis = [tagNormal, mul3s(tagDown, -1), tagWidthZ];
  let leftTagAnchor, beadCenter, linkCordCap, knotCap;

  if (isDusk) {
    const pivot = add3(add3(hornBaseL, mul3s(lHornDir, 0.15)), [0.225, -0.045, 0.028]);
    beadCenter = add3(pivot, mul3s(tagDown, 0.042));
    const knotTop = sub3(beadCenter, mul3s(tagDown, 0.038));
    const knotBot = add3(beadCenter, mul3s(tagDown, 0.038));
    knotCap = makeCapsule(knotTop, knotBot, 0.042, 0.040);
    leftTagAnchor = add3(knotBot, mul3s(tagDown, 0.058));
    linkCordCap = makeCapsule(knotBot, add3(leftTagAnchor, mul3s(tagDown, 0.022)), 0.017, 0.015);
  } else if (isNian) {
    beadCenter = add3(add3(hornBaseL, mul3s(lHornDir, 0.15 + beadJiggle * 0.40)), [0.215, -0.035, 0.020]);
    leftTagAnchor = add3(beadCenter, mul3s(tagDown, 0.125));
    linkCordCap = makeCapsule(beadCenter, add3(leftTagAnchor, mul3s(tagDown, 0.022)), 0.016, 0.014);
    knotCap = linkCordCap;
  } else if (isSi) {
    beadCenter = add3(add3(hornBaseL, mul3s(lHornDir, 0.15 + beadJiggle * 0.35)), [0.252, -0.050, 0.028]);
    leftTagAnchor = add3(beadCenter, mul3s(tagDown, 0.110));
    linkCordCap = makeCapsule(beadCenter, add3(leftTagAnchor, mul3s(tagDown, 0.020)), 0.022, 0.018);
    knotCap = makeCapsule(lerp3(hornBaseL, hornMidL, 0.55), beadCenter, 0.019, 0.016);
  } else if (isWang) {
    leftTagAnchor = add3(rightBeadCenter, [0.220, -0.056, 0.030]);
    beadCenter = rightBeadCenter;
    linkCordCap = makeCapsule(rightBeadCenter, leftTagAnchor, 0.014, 0.014);
    knotCap = linkCordCap;
  } else {
    leftTagAnchor = add3(leftCordCenter, [0.168, -0.028, -0.020]);
    beadCenter = rightBeadCenter;
    linkCordCap = makeCapsule(leftCordCenter, leftTagAnchor, 0.013, 0.013);
    knotCap = linkCordCap;
  }

  const flNorm = add3(isLongNian ? [ 0.31, 0.064,  0.84] : [ 0.30, 0.066,  0.20], pose.footFL);
  const frNorm = add3(isLongNian ? [-0.31, 0.064,  0.84] : [-0.30, 0.066,  0.20], pose.footFR);
  const blNorm = add3(isLongNian ? [ 0.29, 0.064, -1.14] : [ 0.24, 0.064, -0.21], pose.footBL);
  const brNorm = add3(isLongNian ? [-0.29, 0.064, -1.14] : [-0.24, 0.064, -0.21], pose.footBR);

  const flLong = isLongNian ? [ 0.30, 1.38, 0.50] : isShu ? [ 0.23, 1.09, 0.46] : [ 0.30, 0.99, 0.43];
  const frLong = isLongNian ? [-0.30, 1.38, 0.50] : isShu ? [-0.23, 1.09, 0.46] : [-0.30, 0.99, 0.43];
  const blLong = isLongNian ? [ 0.26, 0.066, -0.14] : [ 0.25, 0.066, 0.12];
  const brLong = isLongNian ? [-0.26, 0.066, -0.14] : [-0.25, 0.066, 0.12];

  const footC = [
    lerp3(flNorm, flLong, longAmt),
    lerp3(frNorm, frLong, longAmt),
    lerp3(blNorm, blLong, longAmt),
    lerp3(brNorm, brLong, longAmt),
  ].map(bendPoint);
  const footR = isSi
    ? [
        [0.120, 0.080, 0.136],
        [0.120, 0.080, 0.136],
        [0.104, 0.074, 0.120],
        [0.104, 0.074, 0.120],
      ]
    : isLongNian
      ? [
          [0.144, 0.086, 0.154],
          [0.144, 0.086, 0.154],
          [0.135, 0.082, 0.146],
          [0.135, 0.082, 0.146],
        ]
      : [
          [0.124, 0.074, 0.132],
          [0.124, 0.074, 0.132],
          [0.108, 0.070, 0.116],
          [0.108, 0.070, 0.116],
        ];

  // Keep the walking feet at their authored heights even as the torso leans
  // and bobs. Project each ellipsoid onto world up, then shift along that axis.
  const grounding = clamp(pose.walkGrounding || 0, 0, 1);
  if (grounding > 0) {
    const ux = charToWorld[0][1], uy = charToWorld[1][1], uz = charToWorld[2][1];
    for (let i = 0; i < footC.length; i++) {
      const c = footC[i], r = footR[i];
      const height = pose.bounceY + (ux * c[0] + uz * c[2]) * stXZ + uy * c[1] * sqY;
      const radius = Math.hypot(ux * r[0] * stXZ, uy * r[1] * sqY, uz * r[2] * stXZ);
      const dy = (c[1] - r[1] - (height - radius)) * grounding;
      c[0] += dy * ux * invStXZ;
      c[1] += dy * uy * invSqY;
      c[2] += dy * uz * invStXZ;
    }
  }

  const rHeadCap = isSi ? 0.492 : isLongNian ? 0.465 : 0.476;
  const rMid = lerp(isSi ? 0.490 : isLongNian ? 0.443 : 0.476, isSi ? 0.468 : isLongNian ? 0.445 : 0.458, longAmt);
  const rRump = lerp(isSi ? 0.382 : isLongNian ? 0.408 : 0.358, isSi ? 0.415 : isLongNian ? 0.410 : 0.405, longAmt);
  const rTailEnd = isSi ? 0.155 : isLongNian ? 0.116 : 0.145;
  const bodyCap = [
    makeCapsule(restHead, restMid, rHeadCap, rMid),
    makeCapsule(restMid, restRump, rMid, rRump),
    makeCapsule(restRump, restTail, lerp(rRump, isLongNian ? 0.355 : 0.310, longAmt), rTailEnd),
  ];

  const tailAnchor = pTailTip;
  const tailBackDir = norm3(sub3(pTailTip, pRump));
  const tFwd = mul3s(tailBackDir, -1);
  const tRight = norm3(cross3([0, 1, 0], tFwd));
  const tUp = norm3(cross3(tFwd, tRight));
  const tailBasis = [tRight, tUp, tFwd];

  const body = { spineBend, restHead, pHead, headRad, bodyCap, isSi, isDusk, isLongNian, longAmt, waistCos, waistSin };
  if (isLing) {
    // The cuff sits where the blue tail emerges from the rump.
    const tailAxis = mul3s(tFwd, -1);
    leftCordCenter = add3(tailAnchor, matMulV(tailBasis, [0, 0.012, -0.112]));
    leftCordBasis = [tRight, tailAxis, cross3(tRight, tailAxis)];
    const attach = add3(leftCordCenter, mul3s(tRight, 0.197));

    const gOut = clamp(0.36 + longAmt * 0.36 + charmSwingX * 0.44 - wag * 0.12, 0.22, 0.96);
    const gBack = clamp(0.18 + charmSwingZ * 0.78 - wag * 0.30, -0.60, 1.05);
    const gDown = norm3([
      Math.sin(gOut),
      -Math.cos(gOut) * Math.cos(gBack),
      -Math.cos(gOut) * Math.sin(gBack),
    ]);
    const gSideZ0 = norm3(cross3(gDown, [1, 0, 0]));
    const gNorm0 = norm3(cross3(gSideZ0, gDown));
    const gTw = 0.22 + charmTwist * 0.55;
    const cg = Math.cos(gTw), sg = Math.sin(gTw);
    const gNorm = norm3(add3(mul3s(gNorm0, cg), mul3s(gSideZ0, sg)));
    const gSideZ = norm3(sub3(mul3s(gSideZ0, cg), mul3s(gNorm0, sg)));

    leftTagBasis = [gNorm, mul3s(gDown, -1), gSideZ];
    leftTagAnchor = add3(attach, matMulV(tailBasis, [0.105, 0.040, -0.040]));
    // Test the entire gourd and pendant, including the inner side of a tail turn.
    const lobes = [[0.052, 0.072], [0.102, 0.087], [0.178, 0.104], [0.320, 0.052]];
    for (let pass = 0; pass < 4; pass++) {
      let clearance = Infinity;
      for (const [along, radius] of lobes) {
        const center = add3(leftTagAnchor, mul3s(gDown, along));
        clearance = Math.min(clearance, evalBody(body, ...center) - radius,
          dot3(sub3(center, tailAnchor), tRight) - 0.21 - radius);
      }
      if (clearance >= 0.012) break;
      leftTagAnchor = add3(leftTagAnchor, mul3s(tRight, (0.012 - clearance) * 1.15));
    }

    const gourdWaist = add3(leftTagAnchor, mul3s(gDown, 0.102));
    linkCordCap = makeCapsule(attach, gourdWaist, 0.016, 0.015);
    beadCenter = add3(leftTagAnchor, mul3s(gDown, 0.320));
    const tasStart = add3(beadCenter, mul3s(gDown, 0.040));
    const tasDir = norm3([
      0.34 + charmSwingX * 0.38 - wag * 0.20 + charmTwist * 0.24,
      -0.64 + Math.abs(charmSwingZ) * 0.14,
      -0.71 - charmSwingZ * 0.48,
    ]);
    const tasTip = add3(tasStart, mul3s(tasDir, 0.280));
    // Sweep the silk back as it approaches the ground, without a pose threshold.
    const lift = Math.max(0, 0.062 - tasTip[1]);
    tasTip[1] += lift;
    tasTip[2] -= lift * 0.55;
    knotCap = makeCapsule(tasStart, tasTip, 0.026, 0.030);
  } else if (isLongNian) {
    // No bead, cord, or charm on the bolster plush.
  } else {
    if (isWang) {
      // Black leather collar strap sits snugly around the white tail stem before the dark forked fin.
      const tailAxis = mul3s(tFwd, -1);
      leftCordCenter = add3(tailAnchor, matMulV(tailBasis, [0, 0.008, 0.012]));
      leftCordBasis = [tRight, tailAxis, cross3(tRight, tailAxis)];
    }
    const length = isDusk ? 0.410 : isNian ? 0.376 : isSi ? 0.370 : isWang ? 0.440 : 0.456;
    const halfWidth = isDusk ? 0.072 : isNian ? 0.066 : isSi ? 0.068 : isWang ? 0.082 : 0.070;
    for (let pass = 0; pass < 3; pass++) {
      let clearance = Infinity;
      for (let i = 0; i <= 8; i++) {
        const along = 0.004 + length * i / 8;
        for (let j = -1; j <= 1; j++) {
          const edge = halfWidth * j;
          const x = leftTagAnchor[0] + tagDown[0]*along + tagWidthZ[0]*edge - tagNormal[0]*0.014;
          const y = leftTagAnchor[1] + tagDown[1]*along + tagWidthZ[1]*edge - tagNormal[1]*0.014;
          const z = leftTagAnchor[2] + tagDown[2]*along + tagWidthZ[2]*edge - tagNormal[2]*0.014;
          clearance = Math.min(clearance, evalBody(body, x, y, z));
        }
      }
      if (clearance >= 0.014) break;
      leftTagAnchor[0] += (0.014 - clearance) * 1.25;
    }
    linkCordCap = makeCapsule(linkCordCap.a, add3(leftTagAnchor, mul3s(tagDown, 0.020)),
      linkCordCap.ra, linkCordCap.rb);
    if (isNian || isShu || isWang) knotCap = linkCordCap;
  }

  let tailCap, twinTailFlame;
  if (isShu) {
    tailCap = [
      makeCapsule([0, 0.05, -0.14], [0, 0.16, -0.32], 0.135, 0.095),
      makeCapsule([0, 0.16, -0.32], [0, 0.30, -0.39], 0.095, 0.048),
      makeCapsule([0, 0.30, -0.39], [0, 0.34, -0.29], 0.048, 0.022),
    ];
    twinTailFlame = null;
  } else if (isSi) {

    tailCap = [
      makeCapsule([0, 0.06, -0.12], [0, 0.22, -0.28], 0.148, 0.114),
      makeCapsule([0, 0.22, -0.28], [0, 0.42, -0.33], 0.114, 0.062),
      makeCapsule([0, 0.40, -0.33], [0, 0.46, -0.20], 0.062, 0.032),
    ];
    twinTailFlame = makeCapsule([0, 0.18, -0.16], [0, 0.38, -0.17], 0.095, 0.034);
  } else if (isLongNian) {
    tailCap = [
      makeCapsule([0, 0.00, -0.02], [0, -0.10, -0.18], 0.112, 0.044),
      makeCapsule([0, 0.02, -0.04], [0,  0.18, -0.23], 0.122, 0.088),
      makeCapsule([0, 0.18, -0.23], [0,  0.47, -0.26], 0.088, 0.022),
    ];
    twinTailFlame = makeCapsule([0, 0.03, -0.01], [0, 0.21, -0.02], 0.084, 0.020);
  } else if (isWang) {
    tailCap = [
      makeCapsule([0, 0.01, -0.20], [0, 0.14, -0.40], 0.118, 0.126),
      makeCapsule([0, 0.14, -0.40], [0, 0.45, -0.44], 0.122, 0.030),
      makeCapsule([0, -0.04, -0.27], [0, 0.06, -0.42], 0.088, 0.058),
    ];
    twinTailFlame = makeCapsule([0, 0.09, -0.19], [0, 0.30, -0.24], 0.100, 0.030);
  } else {
    tailCap = [
      makeCapsule([0, 0.05, -0.13], [0, 0.16, -0.30], 0.142, 0.102),
      makeCapsule([0, 0.16, -0.30], [0, 0.34, -0.40], 0.102, 0.044),
      makeCapsule([0, 0.30, -0.38], [0, 0.43, -0.44], 0.046, 0.016),
    ];
    twinTailFlame = makeCapsule([0, 0.11, -0.16], [0, 0.31, -0.21], 0.088, 0.020);
  }

  const numSpikes = (isShu || isSi || isLongNian || isWang) ? 3 : 4;
  const tris = [];
  if (isLongNian) {
    if (longAmt < 0.02) {
      tris.push([[1.10, 0.75], [0.80, 0.76], [0.95, 1.12]]);
      tris.push([[0.89, 0.76], [0.64, 0.77], [0.76, 1.07]]);
      tris.push([[0.70, 0.78], [0.48, 0.79], [0.59, 1.01]]);
    } else {
      const L = longAmt;
      const arc = Math.sin(L * PI);
      const dzArc = -0.14 * arc;
      const dyArc =  0.14 * arc;
      tris.push([
        [lerp(1.10, -0.10, L) + dzArc * 0.45, lerp(0.75, 2.02, L) + dyArc * 0.45],
        [lerp(0.80, -0.18, L) + dzArc * 0.45, lerp(0.76, 1.72, L) + dyArc * 0.45],
        [lerp(0.95, -0.48, L) + dzArc,        lerp(1.12, 1.88, L) + dyArc],
      ]);
      tris.push([
        [lerp(0.89, -0.16, L) + dzArc * 0.45, lerp(0.76, 1.80, L) + dyArc * 0.45],
        [lerp(0.64, -0.22, L) + dzArc * 0.45, lerp(0.77, 1.54, L) + dyArc * 0.45],
        [lerp(0.76, -0.44, L) + dzArc,        lerp(1.07, 1.66, L) + dyArc],
      ]);
      tris.push([
        [lerp(0.70, -0.20, L) + dzArc * 0.45, lerp(0.78, 1.60, L) + dyArc * 0.45],
        [lerp(0.48, -0.24, L) + dzArc * 0.45, lerp(0.79, 1.40, L) + dyArc * 0.45],
        [lerp(0.59, -0.39, L) + dzArc,        lerp(1.01, 1.50, L) + dyArc],
      ]);
    }
  } else if (longAmt < 0.02) {
    if (isWang) {
      tris.push([[ 0.26, 0.72], [-0.08, 0.74], [ 0.09, 1.18]]);
      tris.push([[ 0.02, 0.74], [-0.34, 0.67], [-0.15, 1.17]]);
      tris.push([[-0.22, 0.68], [-0.56, 0.54], [-0.41, 1.04]]);
    } else {
      const s0ApexY = isSi ? 1.09 : isDusk ? 1.11 : 1.16;
      const s1ApexY = isSi ? 1.11 : isDusk ? 1.13 : 1.18;
      const s2ApexY = isSi ? 0.99 : isDusk ? 1.02 : 1.05;
      tris.push([[ 0.27, 0.72], [-0.05, 0.75], [ 0.09, s0ApexY]]);
      tris.push([[ 0.06, 0.75], [-0.28, 0.70], [-0.12, s1ApexY]]);
      tris.push([[-0.16, 0.70], [-0.50, 0.58], [-0.36, s2ApexY]]);
      if (numSpikes > 3) {
        tris.push([[-0.38, 0.60], [-0.63, 0.48], [-0.54, 0.84]]);
      }
    }
  } else {
    const L = longAmt;
    const arc = Math.sin(L * PI);
    const dzArc = -0.17 * arc;
    const dyArc =  0.17 * arc;
    const s0ApexY = isSi ? 1.09 : isDusk ? 1.11 : 1.16;
    const s1ApexY = isSi ? 1.11 : isDusk ? 1.13 : 1.18;
    const s2ApexY = isSi ? 0.99 : isDusk ? 1.02 : 1.05;
    tris.push([
      [lerp( 0.27, -0.22, L) + dzArc * 0.45, lerp(0.79, 1.42, L) + dyArc * 0.45],
      [lerp(-0.05, -0.25, L) + dzArc * 0.45, lerp(0.80, 1.08, L) + dyArc * 0.45],
      [lerp( 0.09, -0.56, L) + dzArc,        lerp(s0ApexY, 1.24, L) + dyArc],
    ]);
    tris.push([
      [lerp( 0.06, -0.24, L) + dzArc * 0.45, lerp(0.80, 1.12, L) + dyArc * 0.45],
      [lerp(-0.28, -0.28, L) + dzArc * 0.45, lerp(0.72, 0.74, L) + dyArc * 0.45],
      [lerp(-0.12, -0.60, L) + dzArc,        lerp(s1ApexY, 0.92, L) + dyArc],
    ]);
    tris.push([
      [lerp(-0.16, -0.27, L) + dzArc * 0.45, lerp(0.72, 0.78, L) + dyArc * 0.45],
      [lerp(-0.50, -0.32, L) + dzArc * 0.45, lerp(0.60, 0.42, L) + dyArc * 0.45],
      [lerp(-0.36, -0.58, L) + dzArc,        lerp(s2ApexY, 0.58, L) + dyArc],
    ]);
    if (numSpikes > 3) {
      tris.push([
        [lerp(-0.38, -0.24, L) + dzArc * 0.40, lerp(0.60, 0.46, L) + dyArc * 0.40],
        [lerp(-0.63, -0.44, L) + dzArc * 0.40, lerp(0.48, 0.24, L) + dyArc * 0.40],
        [lerp(-0.54, -0.54, L) + dzArc * 0.85, lerp(0.84, 0.34, L) + dyArc * 0.85],
      ]);
    }
  }
  const spikes = [
    makeDorsal(tris[0][0], tris[0][1], tris[0][2], isSi ? 0.088 : (isShu || isWang) ? 0.076 : 0.068, isSi ? 0.016 : isWang ? 0.014 : 0.008, isSi ? 0.024 : isWang ? 0.022 : 0.020),
    makeDorsal(tris[1][0], tris[1][1], tris[1][2], isSi ? 0.088 : (isShu || isWang) ? 0.078 : 0.070, isSi ? 0.016 : isWang ? 0.014 : 0.008, isSi ? 0.024 : isWang ? 0.022 : 0.020),
    makeDorsal(tris[2][0], tris[2][1], tris[2][2], isSi ? 0.076 : (isShu || isWang) ? 0.070 : 0.060, isSi ? 0.014 : isWang ? 0.012 : 0.008, isSi ? 0.022 : isWang ? 0.020 : 0.019),
  ];
  if (numSpikes > 3) {
    spikes.push(makeDorsal(tris[3][0], tris[3][1], tris[3][2], 0.048, 0.007, 0.016));
  }

  const rayScaledLen = len3([rayDirLocal[0] * invStXZ, rayDirLocal[1] * invSqY, rayDirLocal[2] * invStXZ]);
  const stepScale = 1.0 / ((1 + Math.abs(spineBend)) * scaleComp * Math.max(rayScaledLen, 1e-4));

  const toCam = (pLoc) => add3(matMulV(localToCam, [pLoc[0] * stXZ, pLoc[1] * sqY, pLoc[2] * stXZ]), rootOffsetCam);
  const projCam = (pCam) => {
    const k = camDist / Math.max(0.5, camDist - pCam[2]);
    return [pCam[0] * k, pCam[1] * k];
  };

  const trailAncCam = toCam(add3(lerp3(pMid, pRump, 0.90), [0, -0.04, 0]));
  const trailAnchor = projCam(trailAncCam);
  const trailTipCam = toCam(add3(lerp3(pMid, pRump, 0.90), [0, -0.06, -0.75]));
  const trailTip2D = projCam(trailTipCam);
  const backCam = matMulV(localToCam, [0, -0.04, -1]);
  const tdX = trailTip2D[0] - trailAnchor[0];
  const tdY = trailTip2D[1] - trailAnchor[1];
  const tdLen = Math.hypot(tdX, tdY);
  const backLen = Math.hypot(backCam[0], backCam[1]);
  const trailDir = tdLen > 1e-4 ? [tdX / tdLen, tdY / tdLen] : [0, -1];
  const trailPerp = [-trailDir[1], trailDir[0]];
  const trailLenScale = lerp(0.68, 1.0, clamp(backLen, 0, 1));
  const trailVis = smoothstep(-0.92, -0.74, backCam[2]) * clamp(pose.fxTrail || 0, 0, 1);

  const maxScale = Math.max(sqY, stXZ);

  const smallK = Math.min(width, height) < 140
    ? clamp(Math.min(width, height) / 156.0, 0.35, 1.0) * 0.75
    : 1.0;
  const inkPx = Math.max(1.25 * smallK, 1.55 * (pxPerUnit / 72.0)) * outlineScale;
  const stickerPx = stickerBorder ? Math.max(2.0 * smallK, 2.75 * (pxPerUnit / 72.0)) : 0.0;
  const outlinePadPx = inkPx + stickerPx + 2.0;
  const outlinePadWorld = outlinePadPx * invPxPerUnit;
  const reachWorld = Math.max(inkPx + stickerPx + 0.85, 1.25) * invPxPerUnit;

  const footCenter = [
    (footC[0][0] + footC[1][0] + footC[2][0] + footC[3][0]) * 0.25,
    (footC[0][1] + footC[1][1] + footC[2][1] + footC[3][1]) * 0.25,
    (footC[0][2] + footC[1][2] + footC[2][2] + footC[3][2]) * 0.25,
  ];
  let footMaxR = 0;
  for (let i = 0; i < 4; i++) {
    const rEll = Math.max(footR[i][0], footR[i][1], footR[i][2]);
    footMaxR = Math.max(footMaxR, len3(sub3(footC[i], footCenter)) + rEll);
  }

  const part2Cam = isSi
    ? toCam(add3(hOff, [0, 0.78, 0.24]))
    : toCam((isShu || isWang) ? rightBeadCenter : beadCenter);
  const part2Rad = isSi ? 0.94 * maxScale : isLing ? 0.14 * maxScale : (isWang ? 0.42 : isShu ? 0.34 : 0.24) * maxScale;

  const wangTasselMid = add3(leftTagAnchor, mul3s(tagDown, 0.22));
  const part6Center = isLing
    ? lerp3(leftCordCenter, knotCap.b, 0.45)
    : isWang
      ? lerp3(wangTasselMid, leftCordCenter, 0.50)
      : add3(leftTagAnchor, mul3s(tagDown, 0.19));
  const wangPart6Rad = isWang ? (len3(sub3(wangTasselMid, leftCordCenter)) * 0.5 + 0.46) : 0.66;

  const partSphCam = [
    toCam(isLongNian ? lerp3([0, 0.48, 0.00], [0, 1.12, -0.14], longAmt) : lerp3([0, 0.46, -0.06], [0, 0.85, -0.04], longAmt)),
    toCam(add3(hOff, [0, 0.96, 0.30])),
    part2Cam,
    toCam(isLongNian ? lerp3([0, 0.94, 0.04], [0, 1.18, -0.38], longAmt) : lerp3(isShu || isSi || isWang ? [0, 0.88, -0.10] : [0, 0.82, -0.18], [0, 0.94, -0.34], longAmt)),
    toCam(footCenter),
    toCam(add3(tailAnchor, matMulV(tailBasis, isShu ? [0, 0.14, -0.22] : isLongNian ? [0, 0.12, -0.15] : [0, 0.22, -0.24]))),
    toCam(part6Center),
  ];
  const partSphRad = [
    (isLongNian ? lerp(1.85, 1.62, longAmt) + Math.abs(spineBend) * 0.32 : lerp(0.98, 1.34, longAmt)) * maxScale,
    (isShu ? 0.74 : 0.88) * maxScale,
    isLongNian ? 0.01 : part2Rad,
    (isLongNian ? lerp(1.58, 1.34, longAmt) + Math.abs(spineBend) * 0.32 : lerp(isShu || isSi || isWang ? 0.62 : 0.80, 0.96, longAmt)) * maxScale,
    (footMaxR + 0.05) * maxScale,
    (isShu ? 0.50 : isWang ? 0.72 : 0.64) * maxScale,
    isLongNian ? 0.01 : (isLing ? 0.68 : isWang ? wangPart6Rad : 0.66) * maxScale,
  ];
  const partPadRad = partSphRad.map((r, i) => (isLongNian && (i === 2 || i === 6)) ? 0.0 : r + outlinePadWorld);
  let zBackAll = 1e6;
  for (let i = 0; i < 7; i++) {
    if (isLongNian && (i === 2 || i === 6)) continue;
    zBackAll = Math.min(zBackAll, partSphCam[i][2] - partPadRad[i]);
  }

  const allSphereCam = toCam(isLongNian ? lerp3([0, 0.56, -0.02], [0, 1.12, -0.14], longAmt) : lerp3([0, 0.56, -0.08], [0, 0.90, -0.04], longAmt));
  const allSphereRad = (isLongNian ? lerp(2.34, 2.08, longAmt) : lerp(1.56, 1.80, longAmt)) * maxScale;

  const faceFwdCam = matMulV(localToCam, [0, 0, 1]);
  const pillowDir = faceFwdCam[0] < 0 ? -1.0 : 1.0;
  let pillowCx, pillowCy;
  if (isDusk) {
    const base2D = projCam(toCam([0, 0.05, 0.04]));
    pillowCx = base2D[0] + pillowDir * 0.04;
    pillowCy = base2D[1] - 0.02;
  } else {
    const cheekZ = isLongNian ? 1.24 : 0.48;
    const cheek2D = projCam(toCam([pillowDir > 0 ? 0.35 : -0.35, 0.20, cheekZ]));
    pillowCx = cheek2D[0] + pillowDir * 0.14;
    pillowCy = cheek2D[1] - 0.10;
  }

  // Invert the camera projection on the ground plane. Keep a narrow contact
  // shadow at grazing angles, where the plane would collapse to a line.
  const sinElev = Math.max(0.12, Math.sin(elev));
  const lift = clamp(pose.bounceY, 0, 0.6);
  const size = (1 - lift * 0.42) * stXZ;
  // cy = -z sin(elev) / (1 - z cos(elev) / camDist), so w = 1 - cy cot(elev) / camDist.
  const shadowPlane = [1 / sinElev, -Math.cos(elev) / (camDist * sinElev),
    Math.cos(yaw), Math.sin(yaw)];
  const shadowShape = isLongNian
    ? [1 / (size * lerp(0.62, 0.52, longAmt)),
       1 / (size * lerp(1.75, 0.72, longAmt)), 0.02 * (1 - longAmt), 0.24 - lift * 0.14]
    : [1 / (size * lerp(0.61, 0.50, longAmt)),
       1 / (size * lerp(0.79, 0.48, longAmt)), 0.08 * (1 - longAmt), 0.24 - lift * 0.14];

  const customCoat = opts.customCoat ? deriveShadingTriad(opts.customCoat, !(isNian || isLongNian || isWang)) : null;
  const customAccent = opts.customAccent ? deriveShadingTriad(opts.customAccent, isDusk || isSi || isLing) : null;
  const customEye = opts.customEye ? hexToRgb01(opts.customEye) : null;

  return {
    paopao,
    paopaoIdx,
    isDusk,
    isShu,
    isNian,
    isSi,
    isLing,
    isLongNian,
    isWang,
    pose,
    width,
    height,
    scale,
    masterAlpha,
    outlineScale,
    stickerBorder,
    groundShadow,
    shadowPlane,
    shadowShape,
    enableFx,
    lit,
    longAmt,
    pxPerUnit,
    invPxPerUnit,
    centerX,
    centerY,
    localToCam,
    camToLocal,
    camDist,
    camOriginLocal,
    camOriginQ,
    rootOffsetCam,
    rayDirLocal,
    lightDirLocal,
    sqY,
    stXZ,
    invSqY,
    invStXZ,
    scaleComp,
    stepScale,
    headRad,
    spineBend,
    restHead,
    pHead,
    pMid,
    pRump,
    pTailTip,
    waistCos,
    waistSin,
    hornBaseL,
    hornMidL,
    hornTipL,
    hornFwdL,
    hornBaseR,
    hornMidR,
    hornTipR,
    hornFwdR,
    hornCapsL,
    hornCapsR,
    hornForkK,
    rightBeadBasis,
    rightBeadCenter,
    leftCordBasis,
    leftCordCenter,
    leftTagBasis,
    leftTagAnchor,
    beadCenter,
    linkCordCap,
    knotCap,
    footC,
    footR,
    bodyCap,
    tailAnchor,
    tailBasis,
    tailCap,
    twinTailFlame,
    numSpikes,
    spikes,
    trailAnchor,
    trailDir,
    trailPerp,
    trailLenScale,
    trailVis,
    inkPx,
    stickerPx,
    outlinePadPx,
    outlinePadWorld,
    reachWorld,
    partSphCam,
    partSphRad,
    partPadRad,
    zBackAll,
    allSphereCam,
    allSphereRad,
    pillowCx,
    pillowCy,
    pillowDir,
    customCoat,
    customAccent,
    customEye,
    bgClearOpaque: !!opts.bgClearOpaque,
    bgColor: opts.bgColor || hexToRgb01('#EAEAEA'),
  };
}
