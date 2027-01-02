import { getPaopao } from './paopao_catalog.js';
import { FaceExpr, PI, TAU, clamp, lerp, smoothstep, restPose } from './paopao_pose.js';

export function walkFreq(speed01) {
  return lerp(5.8, 10.5, speed01);
}

export function evalIdle(t, eyeOpen = 1, paopao = 'dusk') {
  const p = restPose();
  if (paopao === 'nian' || paopao === 'longnian') {
    const breath = Math.sin(t * 2.5);
    p.pitch = paopao === 'longnian' ? (0.025 + 0.010 * Math.sin(t * 1.4)) : (0.055 + 0.020 * Math.sin(t * 1.4));
    p.roll = 0.028 * Math.sin(t * 1.9);
    p.squashY = 1.0 + 0.036 * breath;
    p.stretchXZ = 1.0 - 0.020 * breath;
    p.tailWag = 0.24 * Math.sin(t * 2.6);
    p.tailLift = 0.14 + 0.06 * Math.sin(t * 2.5 - 0.4);
    p.hornWiggle = 0.032 * Math.sin(t * 1.8);
    p.charmSwingX = 0.06 * Math.sin(t * 1.9 - 0.6);
    p.charmSwingZ = 0.05 * Math.sin(t * 2.5 - 0.8);
    p.charmTwist = 0.07 * Math.sin(t * 1.6);
  } else if (paopao === 'si') {
    const breath = Math.sin(t * 3.2);
    const miniHop = Math.pow(Math.max(0, Math.sin(t * 2.15)), 8);
    const tap = Math.sin(t * 4.3);
    p.bounceY = 0.058 * miniHop;
    p.pitch = 0.052 + 0.036 * Math.sin(t * 2.15) + 0.04 * miniHop;
    p.roll = 0.078 * Math.sin(t * 2.55);
    p.swayYaw = 0.12 * Math.sin(t * 2.55 - 0.48);
    p.squashY = 1.0 + 0.048 * breath + 0.065 * miniHop;
    p.stretchXZ = 1.0 - 0.026 * breath - 0.032 * miniHop;
    p.footFL = [0, 0.024 * Math.max(0, tap) + 0.030 * miniHop, 0.025 * Math.max(0, tap)];
    p.footFR = [0, 0.024 * Math.max(0, -tap) + 0.030 * miniHop, 0.025 * Math.max(0, -tap)];
    p.tailWag = 0.36 * Math.sin(t * 3.8);
    p.tailLift = 0.16 + 0.08 * Math.sin(t * 3.2 - 0.4) + 0.08 * miniHop;
    p.hornWiggle = 0.054 * Math.sin(t * 2.75);
    p.charmSwingX = 0.13 * Math.sin(t * 2.55 - 0.65) + 0.10 * miniHop;
    p.charmSwingZ = 0.09 * Math.sin(t * 3.2 - 0.85) + 0.08 * miniHop;
    p.charmTwist = 0.13 * Math.sin(t * 2.3);
    p.beadJiggle = 0.012 * Math.max(0, Math.sin(t * 3.2 - 0.4)) + 0.018 * miniHop;
    p.lookX = 0.022 * Math.sin(t * 1.35);
    p.lookY = 0.010 * Math.cos(t * 1.7);
    p.blush = 0.42;
  } else if (paopao === 'dusk') {
    const breath = Math.sin(t * 1.9);
    p.pitch = -0.02 + 0.015 * Math.sin(t * 1.1);
    p.roll = 0.024 * Math.sin(t * 0.95);
    p.squashY = 1.0 + 0.030 * breath;
    p.stretchXZ = 1.0 - 0.017 * breath;
    p.tailWag = 0.16 * Math.sin(t * 1.45);
    p.tailLift = 0.06 + 0.04 * Math.sin(t * 1.9 - 0.5);
    p.hornWiggle = 0.022 * Math.sin(t * 1.2);
    p.charmSwingX = 0.055 * Math.sin(t * 0.95 - 0.7);
    p.charmSwingZ = 0.04 * Math.sin(t * 1.5 - 0.6);
    p.charmTwist = 0.06 * Math.sin(t * 1.1);
  } else if (paopao === 'ling') {
    const breath = Math.sin(t * 2.0);
    p.pitch = 0.025 + 0.018 * Math.sin(t * 1.15);
    p.roll = 0.036 * Math.sin(t * 1.15);
    p.squashY = 1.0 + 0.032 * breath;
    p.stretchXZ = 1.0 - 0.018 * breath;
    p.swayYaw = 0.032 * Math.sin(t * 1.15 - 0.5);
    p.tailWag = 0.18 * Math.sin(t * 1.75) + 0.04 * Math.sin(t * 0.85);
    p.tailLift = 0.09 + 0.05 * Math.sin(t * 2.0 - 0.5);
    p.hornWiggle = 0.026 * Math.sin(t * 1.35);
    p.charmSwingX = 0.09 * Math.sin(t * 1.75 - 0.65);
    p.charmSwingZ = 0.07 * Math.sin(t * 2.0 - 0.75);
    p.charmTwist = 0.08 * Math.sin(t * 1.4);
  } else if (paopao === 'wang') {
    const breath = Math.sin(t * 1.85);
    p.pitch = -0.015 + 0.014 * Math.sin(t * 1.05);
    p.roll = 0.022 * Math.sin(t * 0.92);
    p.squashY = 1.0 + 0.028 * breath;
    p.stretchXZ = 1.0 - 0.016 * breath;
    p.tailWag = 0.15 * Math.sin(t * 1.4);
    p.tailLift = 0.07 + 0.04 * Math.sin(t * 1.85 - 0.45);
    p.hornWiggle = 0.020 * Math.sin(t * 1.15);
    p.charmSwingX = 0.060 * Math.sin(t * 0.92 - 0.72);
    p.charmSwingZ = 0.045 * Math.sin(t * 1.45 - 0.65);
    p.charmTwist = 0.065 * Math.sin(t * 1.08);
    p.beadJiggle = 0.004 * Math.max(0, Math.sin(t * 1.85 - 0.55));
  } else {
    const breath = Math.sin(t * 2.2);
    p.squashY = 1.0 + 0.032 * breath;
    p.stretchXZ = 1.0 - 0.018 * breath;
    p.tailWag = 0.14 * Math.sin(t * 1.8);
    p.tailLift = 0.04 * Math.sin(t * 2.2 - 0.5);
    p.hornWiggle = 0.025 * Math.sin(t * 1.4);
    p.charmSwingX = 0.065 * Math.sin(t * 1.5 - 0.6);
    p.charmSwingZ = 0.05 * Math.sin(t * 2.2 - 0.8);
    p.charmTwist = 0.06 * Math.sin(t * 1.3);
    p.beadJiggle = 0.004 * Math.max(0, Math.sin(t * 2.2 - 0.6));
  }
  p.expr = FaceExpr.Default;
  p.eyeOpen = eyeOpen;
  p.fxPhase = t;
  return p;
}

export function evalWalkPhase(phase, t, speed01 = 0.65, amp = 1.0, paopao = 'dusk') {
  const p = restPose();
  const a = clamp(amp, 0, 1);
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const nian = paopao === 'nian' || paopao === 'longnian';
  const isLong = paopao === 'longnian';
  const si = paopao === 'si';
  const dusk = paopao === 'dusk';
  const ling = paopao === 'ling';
  const wang = paopao === 'wang';

  const rise = s * s;
  p.walkGrounding = 1;
  if (isLong) p.swayYaw = 0.045 * Math.sin(phase - 0.42) * a;
  if (ling) p.swayYaw = 0.065 * Math.sin(phase - 0.34) * a;
  if (si) p.swayYaw = 0.14 * Math.sin(phase - 0.48) * a;
  p.roll = (si ? 0.105 : ling ? 0.068 : nian ? 0.062 : (dusk || wang) ? 0.046 : 0.052) * s * a;
  p.bounceY = (si ? 0.035 : nian ? 0.030 : 0.024) * lerp(0.65, 1, speed01) * rise * a;
  p.pitch = -(si ? 0.044 : isLong ? 0.022 : nian ? 0.040 : 0.030) * (1 - 0.45 * rise) * a;
  p.squashY = 1.0 + (si ? 0.092 : nian ? 0.072 : 0.058) * (rise - 0.5) * a;
  p.stretchXZ = 1.0 - 0.5 * (p.squashY - 1);

  const stepZ = (si ? 0.075 : isLong ? 0.116 : nian ? 0.079 : 0.074) * lerp(0.78, 1, speed01) * a;
  const lift = (si ? 0.080 : nian ? 0.072 : 0.065) * rise * a;
  p.footFL = [0, s > 0 ? lift : 0, -c * stepZ];
  p.footBR = [0, s > 0 ? lift : 0, -c * stepZ];
  p.footFR = [0, s < 0 ? lift : 0,  c * stepZ];
  p.footBL = [0, s < 0 ? lift : 0,  c * stepZ];

  p.tailWag = (si ? -0.50 : isLong ? -0.56 : nian ? -0.42 : ling ? -0.38 : (dusk || wang) ? -0.34 : -0.32) * Math.sin(phase - (isLong ? 1.05 : 0.65)) * lerp(0.35, 1.0, a);
  p.tailLift = ((si ? 0.21 : nian ? 0.16 : ling ? 0.13 : (dusk || wang) ? 0.11 : 0.08) + (si ? 0.11 : nian ? 0.09 : 0.06) * Math.abs(s)) * a;
  p.hornWiggle = (si ? 0.074 : nian ? 0.055 : 0.045) * s * a;

  const lag = phase - (ling ? 1.36 : 0.85);
  const lagS = Math.sin(lag);
  const lagC = Math.cos(lag);
  const charmK = si ? 1.24 : ling ? 0.86 : 1.0;
  p.charmSwingX = (0.14 + 0.12 * speed01) * lagS * a * charmK + 0.07 * a;
  p.charmSwingZ = (0.16 + 0.24 * speed01) * a * charmK + 0.10 * Math.abs(lagC) * a;
  p.charmTwist = 0.16 * lagS * a * charmK;
  p.beadJiggle = (si ? 0.025 : 0.018) * Math.max(0, -Math.sin(phase - 0.55)) * a;

  if (si) p.blush = 0.45;
  p.expr = FaceExpr.Default;
  p.eyeOpen = 1.0;
  p.fxPhase = t;
  return p;
}

// Round the velocity reversal on landing without flattening the airborne arc.
function hopArc(phase) {
  const s = Math.sin(phase);
  return (Math.sqrt(s * s + 0.0225) - 0.15) / (Math.sqrt(1.0225) - 0.15);
}

export function evalRun(t, paopao = 'dusk', phaseOverride = null) {
  const p = restPose();
  const nian = paopao === 'nian' || paopao === 'longnian';
  const isLong = paopao === 'longnian';
  const si = paopao === 'si';
  const dusk = paopao === 'dusk';
  const wang = paopao === 'wang';
  const ph = phaseOverride != null ? phaseOverride : t * getPaopao(paopao).motion.previewRun;
  const hop = hopArc(ph * 0.5);
  p.bounceY = (si ? 0.16 : nian ? 0.15 : (dusk || wang) ? 0.14 : 0.12) + (si ? 0.19 : nian ? 0.17 : 0.14) * hop;
  p.pitch = (si ? -0.16 : isLong ? -0.08 : nian ? -0.15 : -0.12) + (si ? 0.16 : isLong ? 0.08 : nian ? 0.14 : 0.11) * Math.sin(ph * 0.5);
  p.roll = (si ? 0.148 : nian ? 0.12 : 0.09) * Math.sin(ph * 0.5);
  p.squashY = (si ? 0.91 : 0.93) + (si ? 0.13 : nian ? 0.10 : 0.08) * hop;
  p.stretchXZ = (si ? 1.10 : 1.08) - (si ? 0.055 : 0.04) * hop;

  const f1 = Math.sin(ph), f2 = Math.cos(ph);
  p.footFL = [ 0.03, 0.06 + (si ? 0.06 : 0.05) * f1,  0.10 * f2];
  p.footFR = [-0.03, 0.06 - (si ? 0.06 : 0.05) * f1, -0.10 * f2];
  p.footBL = [ 0.02, 0.07 - (si ? 0.06 : 0.05) * f1, -0.11 + 0.06 * f2];
  p.footBR = [-0.02, 0.07 + (si ? 0.06 : 0.05) * f1, -0.11 - 0.06 * f2];

  p.tailWag = (si ? 0.44 : nian ? 0.34 : 0.28) * Math.sin(ph * 0.5 - 0.5);
  p.tailLift = (si ? 0.14 : nian ? 0.04 : dusk ? 0.02 : -0.06) + (si ? 0.12 : 0.09) * hop;
  if (isLong) {
    const stride = ph * 0.5;
    p.roll = 0.073 * Math.sin(stride);
    p.stretchXZ = 1.065 - 0.065 * hop;
    p.tailWag = 0.48 * Math.sin(stride - 1.1);
    p.tailLift = 0.14 + 0.13 * Math.sin(stride - 0.7);
  }

  p.charmSwingX = (si ? 0.32 : 0.26) + 0.15 * Math.sin(ph * 0.5 - 0.9);
  p.charmSwingZ = (si ? 0.68 : 0.62) + 0.16 * Math.sin(ph - 0.7);
  p.charmTwist = 0.28 * Math.sin(ph * 0.5 - 0.5);
  p.beadJiggle = (si ? 0.032 : 0.026) * Math.abs(Math.cos(ph * 0.5 - 0.4));

  if (paopao === 'ling') {
    const stride = ph * 0.5;
    p.tailLift = 0.14 + 0.08 * hopArc(stride - 0.35);
    p.tailWag = 0.32 * Math.sin(stride - 0.65);
    p.charmSwingX = 0.17 + 0.12 * Math.sin(stride - 1.35);
    p.charmSwingZ = 0.46 + 0.12 * Math.sin(ph - 1.15);
    p.charmTwist = 0.18 * Math.sin(stride - 1.60);
  }
  p.expr = (dusk || wang) ? FaceExpr.Default : FaceExpr.Happy;
  if (si) p.blush = 0.65;
  p.eyeOpen = 1.0;
  p.fxTrail = 1.0;
  p.fxPhase = t;
  return p;
}

export function evalSkidBrake(intensity01, t) {
  const p = restPose();
  const k = clamp(intensity01, 0.25, 1.0);
  p.walkGrounding = 1;
  p.pitch = 0.20 * k;
  p.squashY = lerp(1.0, 0.85, k);
  p.stretchXZ = lerp(1.0, 1.12, k);
  p.footFL = [ 0.04 * k, 0, 0.13 * k];
  p.footFR = [-0.04 * k, 0, 0.13 * k];
  p.footBL = [ 0.03 * k, 0, 0.07 * k];
  p.footBR = [-0.03 * k, 0, 0.07 * k];
  p.tailLift = 0.22 * k;
  p.tailWag = Math.sin(t * 14.0) * 0.12 * k;

  p.charmSwingX = 0.22 * k;
  p.charmSwingZ = -0.42 * k + 0.08 * Math.sin(t * 18.0);
  p.charmTwist = -0.22 * k;
  p.beadJiggle = 0.022 * k;
  p.expr = FaceExpr.Pounce;
  p.eyeOpen = 1.0;
  p.fxPhase = t;
  return p;
}

export function evalBrakeSettle(u, strength, t) {
  const p = restPose();
  const damp = Math.exp(-u * 4.2);
  const osc = Math.sin(u * PI * 2.5) * damp * strength;
  const lean = Math.sin(u * PI) * damp * strength;
  p.walkGrounding = 1;
  p.pitch = -0.14 * lean + 0.05 * osc;
  p.squashY = 1.0 - 0.11 * lean + 0.06 * osc;
  p.stretchXZ = 1.0 + 0.08 * lean - 0.04 * osc;
  p.footFL = [0, 0, 0.07 * lean];
  p.footFR = [0, 0, 0.07 * lean];
  p.tailLift = 0.18 * lean;
  p.tailWag = 0.22 * osc;
  p.charmSwingX = 0.14 * osc;
  p.charmSwingZ = -0.34 * Math.sin(u * PI * 2.2) * damp * strength;
  p.charmTwist = 0.20 * osc;
  p.beadJiggle = 0.018 * Math.max(0, osc);
  p.expr = FaceExpr.Default;
  p.eyeOpen = 1.0;
  p.fxPhase = t;
  return p;
}

export function evalDrowsy(u, t, gentle = false) {
  const p = restPose();
  const breath = Math.sin(t * (gentle ? 1.45 : 1.8));
  const nod1 = Math.sin(smoothstep(0.10, 0.50, u) * PI);
  const nod2 = Math.sin(smoothstep(0.55, 0.95, u) * PI);
  const k = gentle ? 0.72 : 1.0;
  const droop = (nod1 * 0.11 + nod2 * 0.15) * k;
  p.pitch = -droop;
  p.roll = (gentle ? 0.032 : 0.045) * Math.sin(u * TAU);
  p.squashY = lerp(1.0, 0.94, u) - droop * 0.35 + (gentle ? 0.020 : 0.025) * breath;
  p.stretchXZ = lerp(1.0, 1.04, u) + droop * 0.20;
  p.tailWag = lerp(0.12, 0.04, u) * Math.sin(t * (gentle ? 1.05 : 1.3));
  p.tailLift = lerp(0.02, -0.05, u);
  p.charmSwingX = (gentle ? 0.036 : 0.05) * Math.sin(u * TAU - 0.6);
  p.charmSwingZ = -droop * 0.65;
  p.expr = FaceExpr.Default;
  p.eyeOpen = clamp(lerp(0.72, 0.12, u) - nod1 * 0.35 * k - nod2 * 0.35 * k, 0.05, 0.85);
  p.fxPhase = t;
  return p;
}

export function evalLieDown(u, t) {
  const p = restPose();
  const s = smoothstep(0.0, 1.0, u);
  const wiggle = Math.sin(u * PI * 3.0) * (1.0 - smoothstep(0.45, 0.90, u));
  const settleDip = Math.sin(u * PI) * 0.05;
  p.roll = 0.11 * wiggle;
  p.pitch = lerp(-0.08, -0.04, s) - 0.06 * Math.sin(u * PI);
  p.squashY = lerp(0.95, 0.87, s) - settleDip;
  p.stretchXZ = lerp(1.03, 1.08, s) + settleDip * 0.7;
  p.footFL = [-0.03 * s, 0.025 * s, -0.025 * s];
  p.footFR = [ 0.03 * s, 0.025 * s, -0.025 * s];
  p.footBL = [-0.02 * s, 0.025 * s,  0.025 * s];
  p.footBR = [ 0.02 * s, 0.025 * s,  0.025 * s];
  p.tailWag = 0.10 * wiggle;
  p.tailLift = lerp(-0.03, -0.08, s);
  p.charmSwingX = 0.18 * wiggle + 0.05 * s;
  p.charmSwingZ = 0.08 * Math.sin(u * PI);
  p.expr = u > 0.72 ? FaceExpr.Sleep : FaceExpr.Default;
  p.eyeOpen = lerp(0.20, 0.0, smoothstep(0.0, 0.65, u));
  p.fxZzz = smoothstep(0.75, 1.0, u) * 0.6;
  p.fxPhase = t;
  return p;
}

export function evalSleep(t, paopao = 'dusk') {
  const p = restPose();
  const nian = paopao === 'nian' || paopao === 'longnian';
  const dusk = paopao === 'dusk';
  const si = paopao === 'si';
  const ling = paopao === 'ling';
  const wang = paopao === 'wang';
  const breath = Math.sin(t * (nian ? 1.35 : (dusk || wang) ? 1.30 : ling ? 1.25 : 1.45));
  p.squashY = 0.87 + 0.038 * breath;
  p.stretchXZ = 1.08 - 0.022 * breath;
  p.pitch = paopao === 'longnian' ? -0.02 : -0.04;
  p.roll = (nian || dusk || si || ling || wang ? -0.082 : -0.070) + 0.015 * breath;
  p.footFL = [-0.03, 0.025, -0.025];
  p.footFR = [ 0.03, 0.025, -0.025];
  p.footBL = [-0.02, 0.025,  0.025];
  p.footBR = [ 0.02, 0.025,  0.025];
  p.tailWag = (nian ? 0.09 : 0.06) * Math.sin(t * 0.9);
  p.tailLift = -0.08;
  p.charmSwingX = 0.04 * breath;
  p.charmSwingZ = 0.03 * Math.sin(t * 1.1);
  if (si) p.blush = 0.30;
  p.expr = FaceExpr.Sleep;
  p.eyeOpen = 0.0;
  p.fxZzz = 1.0;
  p.fxPhase = t;
  return p;
}

export function evalWakeUp(u, t, paopao = 'dusk') {
  const p = restPose();
  if (paopao === 'nian' || paopao === 'longnian' || paopao === 'si') {
    const crouch = Math.sin(smoothstep(0.0, 0.25, u) * PI);
    const hop = Math.sin(smoothstep(0.20, 0.85, u) * PI);
    p.bounceY = (paopao === 'si' ? 0.20 : 0.24) * hop;
    p.pitch = (paopao === 'longnian' ? 0.55 : 1.0) * (-0.10 * crouch + 0.20 * hop);
    p.roll = 0.08 * Math.sin(u * TAU) * hop;
    p.squashY = lerp(0.87, 1.0, smoothstep(0.0, 0.3, u)) - 0.10 * crouch + 0.13 * hop;
    p.stretchXZ = lerp(1.08, 1.0, smoothstep(0.0, 0.3, u)) + 0.08 * crouch - 0.06 * hop;
    p.footFL = [ 0.03 * hop, 0.07 * hop, 0.10 * hop];
    p.footFR = [-0.03 * hop, 0.07 * hop, 0.10 * hop];
    p.tailLift = 0.30 * hop;
    p.tailWag = 0.36 * Math.sin(u * TAU * 1.5);
    p.hornWiggle = 0.10 * hop;
    p.charmSwingX = 0.32 * hop * Math.sin(u * PI * 2.5);
    p.charmSwingZ = 0.26 * hop;
    p.beadJiggle = 0.038 * hop;
    if (paopao === 'si') p.blush = 0.45;
    p.expr = u < 0.22 ? FaceExpr.Sleep : u < 0.65 ? FaceExpr.Happy : FaceExpr.Default;
    p.eyeOpen = u < 0.22 ? 0 : u < 0.65 ? 0.8 : lerp(0.8, 1, smoothstep(0.65, 0.88, u));
    p.fxSpark = hop * 0.95;
    p.fxPhase = t;
    return p;
  }
  const stretch = Math.sin(smoothstep(0.0, 0.52, u) * PI);
  const hop = Math.sin(smoothstep(0.45, 0.92, u) * PI);
  p.bounceY = (paopao === 'dusk' ? 0.10 : 0.14) * hop;
  p.pitch = 0.16 * stretch + 0.08 * hop;
  p.roll = paopao === 'dusk' ? 0.09 * Math.sin(u * PI * 2.0) * (1 - u * 0.4) : 0;
  p.squashY = lerp(0.87, 1.0, smoothstep(0.0, 0.5, u)) + 0.10 * stretch + 0.06 * hop;
  p.stretchXZ = lerp(1.08, 1.0, smoothstep(0.0, 0.5, u)) - 0.05 * stretch;
  p.footFL = [0, 0.04 * hop, 0.08 * stretch];
  p.footFR = [0, 0.04 * hop, 0.08 * stretch];
  p.tailLift = 0.22 * stretch + 0.10 * hop;
  p.tailWag = 0.25 * Math.sin(u * TAU);
  p.hornWiggle = 0.08 * hop;
  p.charmSwingX = 0.22 * hop + 0.12 * Math.sin(u * TAU);
  p.charmSwingZ = 0.18 * stretch + 0.20 * hop;
  p.beadJiggle = 0.025 * hop;
  if (u < 0.35) { p.expr = FaceExpr.Sleep; p.eyeOpen = 0; }
  else if (u < 0.65) { p.expr = paopao === 'dusk' ? FaceExpr.Default : FaceExpr.Happy; p.eyeOpen = 0.45; }
  else { p.expr = FaceExpr.Default; p.eyeOpen = smoothstep(0.62, 0.88, u); }
  p.fxSpark = hop * 0.7;
  p.fxPhase = t;
  return p;
}

export function evalHappyHop(t, paopao = 'dusk', phaseOverride = null) {
  const p = restPose();
  const nian = paopao === 'nian' || paopao === 'longnian';
  const isLong = paopao === 'longnian';
  const si = paopao === 'si';
  const dusk = paopao === 'dusk';
  const wang = paopao === 'wang';
  const ph = phaseOverride ?? t * getPaopao(paopao).motion.hop;
  const arc = hopArc(ph);
  p.bounceY = (si ? 0.085 : nian ? 0.07 : 0.05) + (si ? 0.29 : nian ? 0.26 : (dusk || wang) ? 0.19 : 0.22) * arc;
  p.pitch = (si ? 0.30 : isLong ? 0.14 : nian ? 0.30 : (dusk || wang) ? 0.20 : 0.26) + (si ? 0.13 : isLong ? 0.06 : 0.10) * arc;
  if (si) p.swayYaw = 0.40 * Math.sin(ph * 0.5 - 0.48);
  p.roll = (si ? 0.225 : nian ? 0.12 : (dusk || wang) ? 0.09 : 0.07) * Math.sin(ph * 0.5);
  p.squashY = lerp(si ? 0.83 : nian ? 0.86 : 0.88, si ? 1.15 : nian ? 1.12 : 1.09, arc);
  p.stretchXZ = lerp(si ? 1.11 : nian ? 1.08 : 1.07, si ? 0.92 : nian ? 0.94 : 0.95, arc);
  const kick = Math.sin(ph * 2.0);
  p.footFL = [ 0.015, (si ? 0.09 : nian ? 0.07 : 0.05) * arc,  0.07 + (si ? 0.055 : nian ? 0.04 : 0.03) * kick];
  p.footFR = [-0.015, (si ? 0.09 : nian ? 0.07 : 0.05) * arc,  0.07 - (si ? 0.055 : nian ? 0.04 : 0.03) * kick];
  p.footBL = [ 0.015, (si ? 0.07 : 0.05) * arc, -0.02 - (si ? 0.035 : 0.02) * kick];
  p.footBR = [-0.015, (si ? 0.07 : 0.05) * arc, -0.02 + (si ? 0.035 : 0.02) * kick];
  p.tailWag = (si ? 0.58 : nian ? 0.48 : dusk ? 0.38 : 0.36) * Math.sin(ph);
  p.tailLift = (si ? 0.30 : nian ? 0.24 : 0.16) + (si ? 0.14 : 0.11) * arc;
  p.hornWiggle = (si ? 0.12 : nian ? 0.09 : 0.07) * arc;

  const lagArc = Math.abs(Math.sin(ph - 0.65));
  p.charmSwingX = (si ? 0.36 : 0.28) * lagArc + (si ? 0.18 : 0.14) * Math.sin(ph * 0.5 - 0.5);
  p.charmSwingZ = (si ? 0.28 : 0.24) * lagArc;
  p.charmTwist = 0.22 * Math.sin(ph - 0.4);
  p.beadJiggle = (si ? 0.046 : 0.036) * Math.abs(Math.cos(ph - 0.35));

  p.expr = FaceExpr.Happy;
  p.eyeOpen = 1.0;
  p.blush = si ? 0.85 : dusk ? 0.62 : 0.45;
  p.fxHearts = 1.0;
  p.fxPhase = t;
  return p;
}

export function evalClickBounce(u, t, paopao = 'dusk') {
  const p = restPose();
  const nian = paopao === 'nian' || paopao === 'longnian';
  const isLong = paopao === 'longnian';
  const si = paopao === 'si';
  const peak = Math.sin(clamp(u, 0, 1) * PI);
  const squish = Math.sin(clamp(u, 0, 1) * TAU);
  p.bounceY = (nian || si ? 0.28 : 0.24) * peak;
  p.pitch = (isLong ? -0.12 : nian ? -0.22 : -0.18) * peak + (isLong ? 0.08 : nian ? 0.15 : 0.14) * Math.max(0, squish);
  p.roll = nian ? 0.11 * peak : si ? 0.09 * peak : (paopao === 'dusk' ? -0.07 * peak : 0);
  p.squashY = 1.0 + (nian ? 0.19 : 0.16) * peak - 0.14 * Math.max(0, -squish);
  p.stretchXZ = 1.0 - 0.08 * peak + 0.10 * Math.max(0, -squish);
  const pawY = (nian ? 0.13 : 0.12) * peak;
  const pawZ = (nian ? 0.19 : 0.18) * peak;
  p.footFL = [ 0.04 * peak, pawY, pawZ];
  p.footFR = [-0.04 * peak, pawY, pawZ];
  p.footBL = [ 0.02 * peak, 0.04 * peak, -0.06 * peak];
  p.footBR = [-0.02 * peak, 0.04 * peak, -0.06 * peak];
  p.tailLift = (nian ? 0.36 : 0.28) * peak;
  p.tailWag = (nian ? 0.42 : 0.30) * Math.sin(u * TAU);

  const lag = Math.sin(clamp(u - 0.12, 0, 1) * PI);
  p.charmSwingX = 0.34 * lag;
  p.charmSwingZ = 0.26 * Math.sin(u * TAU - 0.4);
  p.charmTwist = 0.25 * Math.sin(u * TAU);
  p.beadJiggle = 0.038 * lag;
  if (si) p.blush = 0.50;
  p.expr = FaceExpr.Pounce;
  p.eyeOpen = 1.0;
  p.fxSpark = peak;
  p.fxPhase = t;
  return p;
}

export function evalDragPush(t) {
  const p = restPose();
  const w = Math.sin(t * 11.0);
  p.pitch = -0.16;
  p.roll = 0.06 * w;
  p.squashY = 0.90 + 0.03 * Math.abs(w);
  p.stretchXZ = 1.08;
  p.footFL = [ 0.02, 0.06, 0.15 + 0.03 * w];
  p.footFR = [-0.02, 0.06, 0.15 - 0.03 * w];
  p.footBL = [ 0.02, 0.01, -0.08 - 0.03 * w];
  p.footBR = [-0.02, 0.01, -0.08 + 0.03 * w];
  p.tailLift = 0.30;
  p.tailWag = 0.22 * w;
  p.charmSwingX = 0.18 + 0.12 * Math.sin(t * 11.0 - 0.7);
  p.charmSwingZ = 0.32 + 0.08 * w;
  p.charmTwist = 0.15 * w;
  p.expr = FaceExpr.Pounce;
  p.eyeOpen = 1.0;
  p.fxPhase = t;
  return p;
}

export function evalScrollRoll(u, dir, t, paopao = 'dusk') {
  const p = restPose();
  const s = Math.sin(clamp(u, 0, 1) * PI);
  const env = s * s;
  const w = Math.sin(clamp(u, 0, 1) * TAU);
  const si = paopao === 'si';
  const isLong = paopao === 'longnian';
  p.bounceY = (si ? 0.17 : 0.14) * s;
  p.pitch = dir * (si ? 0.38 : isLong ? 0.20 : 0.34) * w * s;
  p.roll = (si ? 0.08 : 0.05) * Math.sin(clamp(u, 0, 1) * TAU * 0.5) * dir;
  p.squashY = 1.0 - 0.12 * env;
  p.stretchXZ = 1.0 + 0.09 * env;
  p.tailLift = 0.24 * s;
  p.tailWag = 0.22 * w;
  p.charmSwingX = 0.26 * s;
  p.charmSwingZ = -dir * 0.40 * Math.sin(clamp(u, 0, 1) * TAU - 0.45) * s;
  p.charmTwist = 0.16 * w;
  p.beadJiggle = 0.028 * s;
  if (si) p.blush = 0.48;
  p.expr = FaceExpr.Pounce;
  p.eyeOpen = 1.0;
  p.fxPhase = t;
  return p;
}

export function evalScrollRollContinuous(phase, amp, dirSmooth, t, paopao = 'dusk') {
  const p = restPose();
  const a = clamp(amp, 0, 1);
  const w = Math.sin(phase);
  const c = Math.cos(phase);
  const hop = 0.5 - 0.5 * Math.cos(phase * 2.0);
  const si = paopao === 'si';
  const isLong = paopao === 'longnian';
  p.bounceY = (si ? 0.16 : 0.13) * hop * a;
  p.pitch = (si ? 0.36 : isLong ? 0.19 : 0.32) * w * a;
  p.roll = (si ? 0.08 : 0.05) * c * a * dirSmooth;
  p.squashY = 1.0 - 0.11 * (1.0 - hop) * a + 0.06 * hop * a;
  p.stretchXZ = 1.0 + 0.08 * (1.0 - hop) * a - 0.03 * hop * a;
  p.footFL = [ 0.015 * a, 0.045 * hop * a,  0.07 * w * a];
  p.footFR = [-0.015 * a, 0.045 * hop * a, -0.07 * w * a];
  p.footBL = [ 0.01 * a,  0.035 * hop * a, -0.05 * w * a];
  p.footBR = [-0.01 * a,  0.035 * hop * a,  0.05 * w * a];
  p.tailLift = (0.18 + 0.10 * hop) * a;
  p.tailWag = 0.24 * Math.sin(phase - 0.4) * a;
  p.charmSwingX = (0.20 + 0.12 * hop) * a;
  p.charmSwingZ = -0.38 * Math.sin(phase - 0.55) * a;
  p.charmTwist = 0.16 * Math.sin(phase - 0.3) * a;
  p.beadJiggle = 0.026 * hop * a;
  if (si) p.blush = 0.48;
  p.expr = a > 0.30 ? FaceExpr.Pounce : FaceExpr.Default;
  p.eyeOpen = 1.0;
  p.fxPhase = t;
  return p;
}

export function evalLongStretch(u, t, paopao = 'dusk') {
  const p = restPose();
  const nian = paopao === 'nian' || paopao === 'longnian';
  const dusk = paopao === 'dusk';
  const si = paopao === 'si';
  const ling = paopao === 'ling';
  const wang = paopao === 'wang';
  const antic = Math.sin(smoothstep(0.0, 0.12, u) * PI);
  const rise = smoothstep(0.08, 0.28, u);
  const fall = 1.0 - smoothstep(0.74, 0.94, u);
  const land = Math.sin(smoothstep(0.88, 1.0, u) * PI);
  const amt = rise * fall;
  const sway = Math.sin(t * (si ? 6.0 : 4.5)) * (si ? 0.105 : nian ? 0.075 : 0.06) * amt;
  p.stretchAmt = amt;
  p.roll = sway;
  if (nian || dusk || si || ling || wang) {
    p.pitch = (si ? -0.06 : -0.085) * amt;
    p.eyeOpen = lerp(1.0, (dusk || wang) ? 0.90 : 0.96, amt);
    p.tailLift = (si ? 0.22 : 0.14) * amt;
  }
  p.squashY = 1.0 - 0.12 * antic - 0.09 * land + (si ? 0.06 : 0.04) * Math.sin(t * (si ? 7.5 : 6.0)) * amt;
  p.stretchXZ = 1.0 + 0.08 * antic + 0.06 * land;
  p.tailWag = (si ? 0.34 : nian ? 0.22 : 0.14) * Math.sin(t * (si ? 4.8 : 3.0));
  p.charmSwingX = 0.16 * Math.sin(t * 4.5 - 0.7) * amt + 0.14 * land;
  p.charmSwingZ = 0.10 * Math.sin(t * 3.8) * amt;
  p.charmTwist = 0.18 * Math.sin(t * 4.5 - 0.4) * amt;
  p.beadJiggle = 0.025 * land;
  if (si) p.blush = 0.35;
  p.expr = FaceExpr.Default;
  if (!nian && !dusk && !si && !ling && !wang) p.eyeOpen = 1.0;
  p.fxSpark = smoothstep(0.14, 0.28, u) * (1.0 - smoothstep(0.28, 0.50, u));
  p.fxPhase = t;
  return p;
}

export function evalShock(u, t, paopao = 'dusk') {
  const p = restPose();
  const nian = paopao === 'nian' || paopao === 'longnian';
  const isLong = paopao === 'longnian';
  const si = paopao === 'si';
  const decay = 1.0 - smoothstep(0.76, 1.0, u);
  const swayPh = t * (si || nian ? 8.8 : 7.6);
  const wobX = Math.sin(swayPh) * decay;
  const wobZ = Math.cos(swayPh) * decay;
  const bob = Math.abs(Math.sin(swayPh * 0.5)) * decay;
  p.bounceY = 0.045 * bob;
  p.squashY = lerp(1.0, 0.90, decay) + 0.04 * wobZ;
  p.stretchXZ = lerp(1.0, 1.08, decay) - 0.02 * wobZ;
  p.roll = (si || nian ? 0.21 : 0.17) * wobX;
  p.pitch = (isLong ? 0.08 : (si || nian ? 0.14 : 0.11)) * wobZ - (isLong ? 0.03 : 0.05) * decay;
  p.footFL = [ 0.04 * decay, 0.03 * Math.max(0, wobX),  0.04 * wobZ];
  p.footFR = [-0.04 * decay, 0.03 * Math.max(0, -wobX), -0.04 * wobZ];
  p.footBL = [ 0.04 * decay, 0, -0.03 * decay];
  p.footBR = [-0.04 * decay, 0, -0.03 * decay];
  p.tailLift = 0.14 * decay + 0.08 * wobZ;
  p.tailWag = 0.34 * Math.sin(swayPh - 0.6) * decay;
  p.hornWiggle = 0.07 * wobX;
  p.charmSwingX = (0.24 + 0.20 * Math.sin(swayPh - 0.55)) * decay;
  p.charmSwingZ = 0.28 * Math.cos(swayPh - 0.55) * decay;
  p.charmTwist = 0.26 * Math.sin(swayPh - 0.4) * decay;
  p.beadJiggle = 0.028 * Math.abs(wobX);
  if (si) p.blush = 0.55 * decay;
  p.expr = FaceExpr.Shock;
  p.eyeOpen = 1.0;
  p.fxShock = decay;
  p.fxPhase = t;
  return p;
}
export const evalDizzy = evalShock;

export function evalNod(u, t, paopao = 'dusk') {
  const p = restPose();
  if (paopao === 'nian' || paopao === 'longnian' || paopao === 'si') {
    const s2 = Math.abs(Math.sin(clamp(u, 0, 1) * PI * 2.0));
    p.pitch = (paopao === 'longnian' ? 0.55 : 1.0) * (-0.20 * s2 + 0.09 * (1 - s2));
    p.squashY = 1.0 - 0.10 * s2;
    p.stretchXZ = 1.0 + 0.06 * s2;
    p.footFL = [-0.02, 0.05 * s2, 0.04];
    p.footFR = [ 0.02, 0.05 * s2, 0.04];
    p.tailLift = 0.24 * s2 + 0.10;
    p.tailWag = 0.22 * Math.sin(u * TAU);
    p.charmSwingX = 0.14 * s2;
    p.charmSwingZ = -0.26 * Math.sin(clamp(u, 0, 1) * PI * 2.0 - 0.4);
    p.beadJiggle = 0.022 * s2;
    if (paopao === 'si') p.blush = 0.42;
    p.expr = FaceExpr.Default;
    p.eyeOpen = 0.78 - 0.22 * s2;
    p.fxSpark = s2 * 0.45;
    p.fxPhase = t;
    return p;
  }
  const nod = Math.sin(clamp(u, 0, 1) * PI);
  p.pitch = (paopao === 'dusk' ? -0.15 : -0.18) * nod + 0.05 * (1 - nod);
  p.squashY = 1.0 - 0.10 * nod;
  p.stretchXZ = 1.0 + 0.05 * nod;
  p.footFL = [-0.03, 0.04 * nod, 0.03];
  p.footFR = [ 0.03, 0.04 * nod, 0.03];
  p.tailLift = 0.12 * nod;
  p.charmSwingZ = -0.24 * Math.sin(clamp(u - 0.1, 0, 1) * PI);
  p.beadJiggle = 0.016 * nod;
  p.expr = FaceExpr.Default;
  p.eyeOpen = 1.0 - (paopao === 'dusk' ? 0.45 : 0.35) * nod;
  p.fxPhase = t;
  return p;
}

export function evalLoading(t, paopao = 'dusk') {
  const p = evalIdle(t, 0.85, paopao);
  p.roll += 0.08 * Math.sin(t * 2.2);
  p.charmSwingX += 0.14 * Math.sin(t * 2.2 - 0.65);
  p.spinnerAlpha = 1.0;
  p.spinnerPhase = (t * 0.9) % 1.0;
  return p;
}

export function evalSocial(kind, u, t, paopao = 'dusk') {
  const env = smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.86, 1.0, u));
  if (kind === 'nianTease') {
    const p = evalHappyHop(t, paopao, t * 10.6);
    p.bounceY *= 0.85 * env;
    p.fxHearts = 0.85 * env;
    return p;
  }
  if (kind === 'duskShy') {
    const p = evalIdle(t, 0.88, paopao);
    p.roll = 0.16 * env + 0.03 * Math.sin(t * 3.0) * env;
    p.pitch = -0.05 * env;
    p.swayYaw = 0.22 * env;
    p.lookX = -0.04 * env;
    p.blush = 0.55 * env;
    p.tailWag = 0.26 * Math.sin(t * 4.0) * env;
    return p;
  }
  if (kind === 'shuCare') {
    const p = evalNod(u, t, paopao);
    p.pitch *= 0.72;
    p.blush = 0.35 * env;
    p.fxHearts = 0.9 * env;
    p.eyeOpen = lerp(0.85, 0.55, Math.sin(clamp(u, 0, 1) * PI));
    return p;
  }
  if (kind === 'lingSip') {
    const p = evalIdle(t, 0.65, paopao);
    const sway = Math.sin(t * 2.6);
    p.roll = 0.12 * Math.sin(t * 2.2) * env;
    p.swayYaw = 0.09 * sway * env;
    p.tailWag = 0.44 * sway * env;
    p.tailLift = 0.18 * env;
    p.charmSwingX = 0.42 * Math.sin(t * 2.6 - 0.5) * env;
    p.charmSwingZ = 0.22 * Math.cos(t * 2.2) * env;
    p.charmTwist = 0.24 * sway * env;
    p.blush = 0.38 * env;
    return p;
  }
  if (kind === 'wangPonder') {
    const p = evalIdle(t, 0.72, paopao);
    p.pitch = (-0.11 * Math.sin(clamp(u, 0, 1) * PI) - 0.04 * Math.sin(clamp(u, 0, 1) * PI * 2.0)) * env;
    p.hornWiggle = 0.065 * Math.sin(t * 11.0) * env;
    p.beadJiggle = 0.036 * Math.abs(Math.sin(t * 11.0)) * env;
    p.tailWag = 0.08 * Math.sin(t * 1.6);
    return p;
  }
  if (kind === 'siGreet') {
    const p = restPose();
    const s = Math.sin(t * 9.5);
    const hop = hopArc(t * 5.6);
    p.bounceY = 0.14 * hop * env;
    p.pitch = (0.14 + 0.08 * hop) * env;
    p.roll = 0.12 * s * env;
    p.swayYaw = 0.18 * s * env;
    p.squashY = 1.0 + 0.09 * (hop - 0.4) * env;
    p.stretchXZ = 1.0 - 0.05 * (hop - 0.4) * env;
    p.footFL = [0.02, 0.07 * Math.max(0, s) * env, 0.06 * Math.max(0, s) * env];
    p.footFR = [-0.02, 0.07 * Math.max(0, -s) * env, 0.06 * Math.max(0, -s) * env];
    p.tailWag = 0.52 * s * env;
    p.tailLift = (0.24 + 0.08 * hop) * env;
    p.charmSwingX = 0.28 * s * env;
    p.charmSwingZ = 0.20 * hop * env;
    p.beadJiggle = 0.032 * hop * env;
    p.expr = FaceExpr.Happy;
    p.eyeOpen = 1.0;
    p.blush = 0.62 * env;
    p.fxSpark = 0.55 * hop * env;
    p.fxPhase = t;
    return p;
  }
  return evalNod(u, t, paopao);
}

export const CLIPS = Object.freeze({
  idle:        { label: '待机',   en: 'Idle',        duration: 3.2, loop: true,  frames: 32, pose: (u, b) => evalIdle(u * 3.2, 1.0 - Math.exp(-Math.pow((u - 0.42) / 0.035, 2)), b) },
  walk:        { label: '小碎步', en: 'Walk',        duration: 0.8, loop: true,  frames: 16, pose: (u, b) => evalWalkPhase(u * TAU, u * 0.8, 0.65, 1.0, b) },
  run:         { label: '冲刺',   en: 'Zoomie',      duration: 0.8, loop: true,  frames: 16, pose: (u, b) => evalRun(u * 0.8, b, u * TAU * 2) },
  skidBrake:   { label: '急停',   en: 'Skid',        duration: 0.7, loop: true,  frames: 14, pose: (u, b) => evalSkidBrake(0.85, u * 0.7) },
  brakeSettle: { label: '缓冲',   en: 'Settle',      duration: 0.5, loop: false, frames: 12, pose: (u, b) => evalBrakeSettle(u, 0.9, u * 0.5) },
  drowsy:      { label: '犯困',   en: 'Drowsy',      duration: 2.4, loop: false, frames: 28, pose: (u, b) => evalDrowsy(u, u * 2.4) },
  lieDown:     { label: '趴下',   en: 'Lie down',    duration: 1.2, loop: false, frames: 24, pose: (u, b) => evalLieDown(u, u * 1.2) },
  sleep:       { label: '睡觉',   en: 'Sleep',       duration: 3.2, loop: true,  frames: 32, pose: (u, b) => evalSleep(u * 3.2, b) },
  wakeUp:      { label: '醒来',   en: 'Wake up',     duration: 0.8, loop: false, frames: 20, pose: (u, b) => evalWakeUp(u, u * 0.8, b) },
  happyHop:    { label: '开心',   en: 'Happy',       duration: 1.8, loop: true,  frames: 24, pose: (u, b) => evalHappyHop(u / 0.75, b, u * TAU * 2) },
  clickBounce: { label: '扑跳',   en: 'Click',       duration: 0.55, loop: false, frames: 16, pose: (u, b) => evalClickBounce(u, u * 0.55, b) },
  dragPush:    { label: '拖拽',   en: 'Drag',        duration: 1.0, loop: true,  frames: 16, pose: (u, b) => evalDragPush(u * 1.0) },
  scrollRoll:  { label: '翻滚',   en: 'Scroll',      duration: 0.5, loop: false, frames: 14, pose: (u, b) => evalScrollRoll(u, 1, u * 0.5, b) },
  longStretch: { label: '拉长豆', en: 'Long Stretch',   duration: 2.8, loop: false, frames: 36, pose: (u, b) => evalLongStretch(u, u * 2.8, b) },
  shock:       { label: '眩晕',   en: 'Dizzy',       duration: 1.5, loop: false, frames: 24, pose: (u, b) => evalShock(u, u * 1.5, b) },
  nod:         { label: '点头',   en: 'Nod',         duration: 0.9, loop: false, frames: 18, pose: (u, b) => evalNod(u, u * 0.9, b) },
  loading:     { label: '忙碌',   en: 'Busy',        duration: 2.4, loop: true,  frames: 24, pose: (u, b) => evalLoading(u * 2.4, b) },
});

export const CLIP_KEYS = Object.keys(CLIPS);
