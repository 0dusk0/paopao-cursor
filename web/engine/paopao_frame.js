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
  const { body: shape, horns, ornament, tail, dorsal } = paopao;
  const { flexible } = shape;
  const noCharm = ornament.kind === 'none';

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

  const unitFactor = shape.unit;
  let baseUnit = Math.min(width, height) * unitFactor * scale;
  if (longAmt > 0.01) baseUnit *= lerp(1.0, shape.stretchScale, longAmt);
  const pxPerUnit = Math.max(16.0, baseUnit);
  const invPxPerUnit = 1.0 / pxPerUnit;

  const centerX = width * 0.50 + (opts.subpixelX || 0);
  const centerY = height * lerp(...shape.centerY, longAmt) + (opts.subpixelY || 0);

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
  const { headRad, head: p0Norm, mid: p1Norm } = shape;
  const tailPoint = ([swing, height, z, lift]) => [wag * swing, height + tLift * lift, z];
  const p2Norm = tailPoint(shape.rump);
  const p3Norm = tailPoint(shape.tip);
  const [p0Long, p1Long] = shape.stretch;
  const p2Long = tailPoint(shape.stretch[2]);
  const p3Long = tailPoint(shape.stretch[3]);

  const spineBend = flexible ? clamp(pose.spineBend || 0, -0.38, 0.38) * (1 - longAmt) : 0;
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
    const spZ = lerp(...shape.waistZ, longAmt);
    const spY = lerp(...shape.waistY, longAmt);
    const baseRot = Math.atan2(shape.waistY[0], shape.waistZ[0]);
    const waistRot = Math.atan2(spY, spZ) - baseRot;
    waistCos = Math.cos(waistRot);
    waistSin = Math.sin(waistRot);
  }

  const hw = pose.hornWiggle || 0;
  const hRefNorm = horns.reference ?? p0Norm;
  const hOff = add3(sub3(pHead, hRefNorm), horns.offset);
  const hornPoint = (p, side, weight = 0) => add3(hOff, [side * p[0] + hw * weight, p[1], p[2]]);
  const hornBaseL = hornPoint(horns.base, 1), hornBaseR = hornPoint(horns.base, -1);
  const hornMidL = hornPoint(horns.mid, 1, horns.wiggle[0]), hornMidR = hornPoint(horns.mid, -1, horns.wiggle[0]);
  const hornTipL = hornPoint(horns.tip, 1, horns.wiggle[1]), hornTipR = hornPoint(horns.tip, -1, horns.wiggle[1]);
  const hornFwdL = hornPoint(horns.fork, 1, horns.wiggle[2]), hornFwdR = hornPoint(horns.fork, -1, horns.wiggle[2]);
  const hornForkK = horns.blend;
  const hornCaps = (base, mid, tip, fork) => [
    makeCapsule(base, mid, ...horns.radii[0]),
    makeCapsule(mid, tip, ...horns.radii[1]),
    makeCapsule(lerp3(base, mid, horns.branch), fork, ...horns.radii[2]),
  ];
  const hornCapsL = hornCaps(hornBaseL, hornMidL, hornTipL, hornFwdL);
  const hornCapsR = hornCaps(hornBaseR, hornMidR, hornTipR, hornFwdR);

  const charmSwingX = clamp(pose.charmSwingX || 0, -0.45, 0.92);
  const charmSwingZ = clamp(pose.charmSwingZ || 0, -0.85, 0.98);
  const charmTwist  = clamp(pose.charmTwist  || 0, -0.72, 0.72);

  const beadJiggle  = clamp(pose.beadJiggle  || 0, 0.0, 0.075);

  // Si wears the loop around the lower horn, below the fork; Wang wears Go beads around the left horn base.
  const rHornDir = norm3(sub3(hornMidR, hornBaseR));
  const lHornDir = norm3(sub3(hornMidL, hornBaseL));
  const onLeft = ornament.beadSlot === 'leftHorn';
  const beadHornDir = onLeft ? lHornDir : rHornDir;
  const beadHornBase = onLeft ? hornBaseL : hornBaseR;
  const rTiltAxis = norm3(add3(beadHornDir, [charmSwingX * (onLeft ? 0.08 : 0.10), 0, -charmSwingZ * (onLeft ? 0.06 : 0.08)]));
  const rightBeadBasis = basisFromAxis(rTiltAxis, [0, 0, 1]);
  const rightBeadCenter = add3(beadHornBase, mul3s(beadHornDir, ornament.beadOffset + beadJiggle * (onLeft ? 0.65 : 1.0)));

  let leftCordBasis = basisFromAxis(lHornDir, [0, 0, 1]);
  let leftCordCenter = add3(hornBaseL, mul3s(lHornDir, ornament.cordOffset));

  const minOut = lerp(ornament.minOut, 0.14, longAmt);
  const { restOut, restBack } = ornament;
  const swayOut = clamp(lerp(restOut, 0.20, longAmt) + charmSwingX * 0.72, minOut, 1.15);
  const swayBack = clamp(restBack + charmSwingZ, -0.75, 1.12);

  const tagDown = norm3([
    Math.sin(swayOut),
    -Math.cos(swayOut) * Math.cos(swayBack),
    -Math.cos(swayOut) * Math.sin(swayBack),
  ]);
  const tagWidthZ0 = norm3(cross3(tagDown, [1, 0, 0]));
  const tagNormal0 = norm3(cross3(tagWidthZ0, tagDown));

  const baseYaw = ornament.yaw;
  const twistAng = baseYaw + charmTwist * 0.65;
  const ct = Math.cos(twistAng), st = Math.sin(twistAng);
  const tagNormal = norm3(add3(mul3s(tagNormal0, ct), mul3s(tagWidthZ0, st)));
  const tagWidthZ = norm3(sub3(mul3s(tagWidthZ0, ct), mul3s(tagNormal0, st)));

  let leftTagBasis = [tagNormal, mul3s(tagDown, -1), tagWidthZ];
  let leftTagAnchor, beadCenter, linkCordCap, knotCap;

  if (ornament.kind === 'knot') {
    const pivot = add3(add3(hornBaseL, mul3s(lHornDir, 0.15)), [0.225, -0.045, 0.028]);
    beadCenter = add3(pivot, mul3s(tagDown, 0.042));
    const knotTop = sub3(beadCenter, mul3s(tagDown, 0.038));
    const knotBot = add3(beadCenter, mul3s(tagDown, 0.038));
    knotCap = makeCapsule(knotTop, knotBot, 0.042, 0.040);
    leftTagAnchor = add3(knotBot, mul3s(tagDown, 0.058));
    linkCordCap = makeCapsule(knotBot, add3(leftTagAnchor, mul3s(tagDown, 0.022)), 0.017, 0.015);
  } else if (ornament.kind === 'pendant') {
    beadCenter = add3(add3(hornBaseL, mul3s(lHornDir, 0.15 + beadJiggle * 0.40)), [0.215, -0.035, 0.020]);
    leftTagAnchor = add3(beadCenter, mul3s(tagDown, 0.125));
    linkCordCap = makeCapsule(beadCenter, add3(leftTagAnchor, mul3s(tagDown, 0.022)), 0.016, 0.014);
    knotCap = linkCordCap;
  } else if (ornament.kind === 'double') {
    beadCenter = add3(add3(hornBaseL, mul3s(lHornDir, 0.15 + beadJiggle * 0.35)), [0.252, -0.050, 0.028]);
    leftTagAnchor = add3(beadCenter, mul3s(tagDown, 0.110));
    linkCordCap = makeCapsule(beadCenter, add3(leftTagAnchor, mul3s(tagDown, 0.020)), 0.022, 0.018);
    knotCap = makeCapsule(lerp3(hornBaseL, hornMidL, 0.55), beadCenter, 0.019, 0.016);
  } else if (ornament.kind === 'stones') {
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

  const foot = (origin, raised, side, offset) => bendPoint(lerp3(
    add3([side * origin[0], origin[1], origin[2]], offset),
    [side * raised[0], raised[1], raised[2]], longAmt));
  const footC = [
    foot(shape.frontFoot, shape.frontUp, 1, pose.footFL),
    foot(shape.frontFoot, shape.frontUp, -1, pose.footFR),
    foot(shape.backFoot, shape.backUp, 1, pose.footBL),
    foot(shape.backFoot, shape.backUp, -1, pose.footBR),
  ];
  const footR = [shape.frontRadius, shape.frontRadius, shape.backRadius, shape.backRadius];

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

  const rHeadCap = shape.headRadius;
  const rMid = lerp(...shape.midRadius, longAmt);
  const rRump = lerp(...shape.rumpRadius, longAmt);
  const rTailEnd = shape.tipRadius;
  const bodyCap = [
    makeCapsule(restHead, restMid, rHeadCap, rMid),
    makeCapsule(restMid, restRump, rMid, rRump),
    makeCapsule(restRump, restTail, lerp(rRump, shape.tailRoot, longAmt), rTailEnd),
  ];

  const tailAnchor = pTailTip;
  const tailBackDir = norm3(sub3(pTailTip, pRump));
  const tFwd = mul3s(tailBackDir, -1);
  const tRight = norm3(cross3([0, 1, 0], tFwd));
  const tUp = norm3(cross3(tFwd, tRight));
  const tailBasis = [tRight, tUp, tFwd];

  const body = { paopao, spineBend, restHead, pHead, headRad, bodyCap, longAmt, waistCos, waistSin };
  if (ornament.tagSlot === 'tail') {
    const tailAxis = mul3s(tFwd, -1);
    const hipBase = lerp3(pRump, pTailTip, lerp(0.74, 0.72, longAmt));
    leftCordCenter = add3(hipBase, matMulV(tailBasis, [0, -0.010, 0.010]));
    leftCordBasis = [tRight, tailAxis, cross3(tRight, tailAxis)];
    let rLo = 0.12, rHi = 0.48;
    for (let k = 0; k < 12; k++) {
      const mid = (rLo + rHi) * 0.5;
      const probe = add3(leftCordCenter, mul3s(tRight, mid));
      if (evalBody(body, ...probe) < 0.008) rLo = mid; else rHi = mid;
    }
    const attach = add3(leftCordCenter, mul3s(tRight, rHi));

    const gPitch = clamp(0.30 + charmSwingZ * 0.28 - wag * 0.14, -0.15, 0.70);
    const gYaw = clamp(0.20 + charmSwingX * 0.32 + charmTwist * 0.22, -0.35, 0.72);
    const gAxisUp = norm3(add3(
      add3(mul3s(tFwd, Math.cos(gPitch) * Math.cos(gYaw)), mul3s(tUp, Math.sin(gPitch))),
      mul3s(tRight, Math.sin(gYaw) * 0.62)
    ));
    const gNorm0 = norm3(cross3(gAxisUp, tUp));
    const gNorm = dot3(gNorm0, tRight) >= 0 ? gNorm0 : mul3s(gNorm0, -1);
    const gSide = norm3(cross3(gNorm, gAxisUp));

    leftTagBasis = [gNorm, gAxisUp, gSide];
    leftTagAnchor = add3(attach, matMulV(tailBasis, [0.102, -0.012, 0.025]));
    const lobes = [[0.080, 0.075], [0.0, 0.102], [-0.104, 0.108]];
    for (let pass = 0; pass < 4; pass++) {
      let clearance = Infinity;
      for (const [along, radius] of lobes) {
        const center = add3(leftTagAnchor, mul3s(gAxisUp, along));
        clearance = Math.min(clearance, evalBody(body, ...center) - radius);
      }
      if (clearance >= 0.012) break;
      leftTagAnchor = add3(leftTagAnchor, mul3s(tRight, (0.012 - clearance) * 1.15));
    }

    linkCordCap = makeCapsule(attach, leftTagAnchor, 0.017, 0.020);

    const dropDir = norm3([
      clamp(0.14 + charmSwingX * 0.36 + longAmt * 0.18, -0.25, 0.62),
      -1.0,
      clamp(-0.06 - charmSwingZ * 0.44 - wag * 0.18, -0.58, 0.42),
    ]);
    beadCenter = add3(leftTagAnchor, add3(add3(mul3s(dropDir, 0.124), mul3s(gAxisUp, 0.028)), mul3s(gNorm, 0.032)));
    for (let pass = 0; pass < 3; pass++) {
      const bc = evalBody(body, ...beadCenter) - 0.066;
      if (bc >= 0.012) break;
      beadCenter = add3(beadCenter, mul3s(tRight, (0.012 - bc) * 1.15));
    }
    const tasStart = add3(beadCenter, mul3s(dropDir, 0.052));
    const tasDir = norm3([
      clamp(0.15 + charmSwingX * 0.46 + charmTwist * 0.18, -0.35, 0.72),
      -1.0,
      clamp(-0.08 - charmSwingZ * 0.56 - wag * 0.22, -0.72, 0.48),
    ]);
    const tasTip = add3(tasStart, mul3s(tasDir, 0.285));
    const lift = Math.max(0, 0.042 - tasTip[1]);
    tasTip[1] += lift;
    tasTip[2] -= lift * 0.45;
    tasTip[0] += lift * 0.30;
    knotCap = makeCapsule(tasStart, tasTip, 0.024, 0.064);
  } else if (!noCharm) {
    if (ornament.kind === 'stones') {
      // Black leather collar strap sits snugly around the white tail stem before the dark forked fin.
      const tailAxis = mul3s(tFwd, -1);
      leftCordCenter = add3(tailAnchor, matMulV(tailBasis, [0, 0.008, 0.012]));
      leftCordBasis = [tRight, tailAxis, cross3(tRight, tailAxis)];
    }
    const { length, halfWidth } = ornament;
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
    if (ornament.kind !== 'knot' && ornament.kind !== 'double') knotCap = linkCordCap;
  }

  const tailCap = tail.capsules.map(cap => makeCapsule(...cap));
  const twinTailFlame = tail.fork ? makeCapsule(...tail.fork) : null;
  const numSpikes = dorsal.rest.length;
  const arc = dorsal.arc * Math.sin(longAmt * PI);
  const spikes = dorsal.rest.map((rest, i) => {
    if (longAmt < 0.02) return makeDorsal(...rest, ...dorsal.widths[i]);
    const points = dorsal.start[i].map(([z, y], j) => {
      const target = dorsal.end[i][j];
      const lift = arc * (j === 2 ? (i === 3 ? 0.85 : 1) : (i === 3 ? 0.40 : 0.45));
      return [lerp(z, target[0], longAmt) - lift, lerp(y, target[1], longAmt) + lift];
    });
    return makeDorsal(...points, ...dorsal.widths[i]);
  });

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

  const part2Cam = ornament.beadSlot === 'both'
    ? toCam(add3(hOff, [0, 0.78, 0.24]))
    : toCam(ornament.beadSlot === 'rightHorn' || ornament.beadSlot === 'leftHorn' ? rightBeadCenter : beadCenter);
  const part2Rad = ornament.beadRadius * maxScale;

  const tasselMid = add3(leftTagAnchor, mul3s(tagDown, 0.22));
  const part6Center = ornament.kind === 'gourd'
    ? lerp3(leftCordCenter, knotCap.b, 0.34)
    : ornament.kind === 'stones'
      ? lerp3(tasselMid, leftCordCenter, 0.50)
      : add3(leftTagAnchor, mul3s(tagDown, 0.19));
  const tagRadius = ornament.tagRadius + (ornament.kind === 'stones' ? len3(sub3(tasselMid, leftCordCenter)) * 0.5 : 0);

  const partSphCam = [
    toCam(flexible ? lerp3([0, 0.48, 0.00], [0, 1.12, -0.14], longAmt) : lerp3([0, 0.46, -0.06], [0, 0.85, -0.04], longAmt)),
    toCam(add3(hOff, [0, 0.96, 0.30])),
    part2Cam,
    toCam(flexible ? lerp3([0, 0.94, 0.04], [0, 1.18, -0.38], longAmt) : lerp3(numSpikes === 3 ? [0, 0.88, -0.10] : [0, 0.82, -0.18], [0, 0.94, -0.34], longAmt)),
    toCam(footCenter),
    toCam(add3(tailAnchor, matMulV(tailBasis, tail.center))),
    toCam(part6Center),
  ];
  const partSphRad = [
    (flexible ? lerp(1.85, 1.62, longAmt) + Math.abs(spineBend) * 0.32 : lerp(0.98, 1.34, longAmt)) * maxScale,
    horns.radius * maxScale,
    noCharm ? 0.01 : part2Rad,
    (flexible ? lerp(1.58, 1.34, longAmt) + Math.abs(spineBend) * 0.32 : lerp(numSpikes === 3 ? 0.62 : 0.80, 0.96, longAmt)) * maxScale,
    (footMaxR + 0.05) * maxScale,
    tail.radius * maxScale,
    noCharm ? 0.01 : tagRadius * maxScale,
  ];
  const partPadRad = partSphRad.map((r, i) => (noCharm && (i === 2 || i === 6)) ? 0.0 : r + outlinePadWorld);
  let zBackAll = 1e6;
  for (let i = 0; i < 7; i++) {
    if (noCharm && (i === 2 || i === 6)) continue;
    zBackAll = Math.min(zBackAll, partSphCam[i][2] - partPadRad[i]);
  }

  const allSphereCam = toCam(flexible ? lerp3([0, 0.56, -0.02], [0, 1.12, -0.14], longAmt) : lerp3([0, 0.56, -0.08], [0, 0.90, -0.04], longAmt));
  const allSphereRad = (flexible ? lerp(2.34, 2.08, longAmt) : lerp(1.56, 1.80, longAmt)) * maxScale;

  const faceFwdCam = matMulV(localToCam, [0, 0, 1]);
  const pillowDir = faceFwdCam[0] < 0 ? -1.0 : 1.0;
  let pillowCx, pillowCy;
  if (paopao.fx.sleep === 'scroll') {
    const base2D = projCam(toCam([0, 0.05, 0.04]));
    pillowCx = base2D[0] + pillowDir * 0.04;
    pillowCy = base2D[1] - 0.02;
  } else {
    const cheekZ = flexible ? 1.24 : 0.48;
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
  const shadowShape = flexible
    ? [1 / (size * lerp(0.62, 0.52, longAmt)),
       1 / (size * lerp(1.75, 0.72, longAmt)), 0.02 * (1 - longAmt), 0.24 - lift * 0.14]
    : [1 / (size * lerp(0.61, 0.50, longAmt)),
       1 / (size * lerp(0.79, 0.48, longAmt)), 0.08 * (1 - longAmt), 0.24 - lift * 0.14];

  const customCoat = opts.customCoat ? deriveShadingTriad(opts.customCoat, paopao.coolCoat) : null;
  const customAccent = opts.customAccent ? deriveShadingTriad(opts.customAccent, paopao.coolAccent) : null;
  const customEye = opts.customEye ? hexToRgb01(opts.customEye) : null;

  return {
    paopao,
    paopaoIdx,
    isDusk: paopao.id === 'dusk',
    isShu: paopao.id === 'shu',
    isNian: paopao.id === 'nian',
    isSi: paopao.id === 'si',
    isLing: paopao.id === 'ling',
    isLongNian: paopao.id === 'longnian',
    isWang: paopao.id === 'wang',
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
