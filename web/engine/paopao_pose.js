export const PI = Math.PI;
export const TAU = Math.PI * 2;
export const DEG2RAD = Math.PI / 180;

export const FaceExpr = Object.freeze({
  Default: 0,
  Blink: 1,
  Happy: 2,
  Pounce: 3,
  Shock: 4,
  Sleep: 5,
});

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function lerpAngle(a, b, t) {
  return wrapAngle(a + wrapAngle(b - a) * t);
}

export function restPose() {
  return {
    yaw: 0,
    swayYaw: 0,
    pitch: 0,
    roll: 0,
    bounceY: 0,
    walkGrounding: 0,
    squashY: 1,
    stretchXZ: 1,
    stretchAmt: 0,
    tailWag: 0,
    tailLift: 0,
    hornWiggle: 0,

    spineBend: 0,
    charmSwingX: 0,
    charmSwingZ: 0,
    charmTwist: 0,
    beadJiggle: 0,
    footFL: [0, 0, 0],
    footFR: [0, 0, 0],
    footBL: [0, 0, 0],
    footBR: [0, 0, 0],
    expr: FaceExpr.Default,
    eyeOpen: 1,
    lookX: 0,
    lookY: 0,
    blush: 0,
    fxZzz: 0,
    fxHearts: 0,
    fxShock: 0,
    fxSpark: 0,
    fxTrail: 0,
    fxPhase: 0,
    spinnerAlpha: 0,
    spinnerPhase: 0,
  };
}

export function clonePose(p) {
  return {
    ...p,
    footFL: [p.footFL[0], p.footFL[1], p.footFL[2]],
    footFR: [p.footFR[0], p.footFR[1], p.footFR[2]],
    footBL: [p.footBL[0], p.footBL[1], p.footBL[2]],
    footBR: [p.footBR[0], p.footBR[1], p.footBR[2]],
  };
}

export function lerpPose(a, b, t) {
  return {
    yaw: lerpAngle(a.yaw, b.yaw, t),
    swayYaw: lerp(a.swayYaw, b.swayYaw, t),
    pitch: lerp(a.pitch, b.pitch, t),
    roll: lerp(a.roll, b.roll, t),
    walkGrounding: lerp(a.walkGrounding, b.walkGrounding, t),
    bounceY: lerp(a.bounceY, b.bounceY, t),
    squashY: lerp(a.squashY, b.squashY, t),
    stretchXZ: lerp(a.stretchXZ, b.stretchXZ, t),
    stretchAmt: lerp(a.stretchAmt, b.stretchAmt, t),
    tailWag: lerp(a.tailWag, b.tailWag, t),
    tailLift: lerp(a.tailLift, b.tailLift, t),
    hornWiggle: lerp(a.hornWiggle, b.hornWiggle, t),
    spineBend: lerp(a.spineBend || 0, b.spineBend || 0, t),
    charmSwingX: lerp(a.charmSwingX || 0, b.charmSwingX || 0, t),
    charmSwingZ: lerp(a.charmSwingZ || 0, b.charmSwingZ || 0, t),
    charmTwist: lerp(a.charmTwist || 0, b.charmTwist || 0, t),
    beadJiggle: lerp(a.beadJiggle || 0, b.beadJiggle || 0, t),
    footFL: [
      lerp(a.footFL[0], b.footFL[0], t),
      lerp(a.footFL[1], b.footFL[1], t),
      lerp(a.footFL[2], b.footFL[2], t),
    ],
    footFR: [
      lerp(a.footFR[0], b.footFR[0], t),
      lerp(a.footFR[1], b.footFR[1], t),
      lerp(a.footFR[2], b.footFR[2], t),
    ],
    footBL: [
      lerp(a.footBL[0], b.footBL[0], t),
      lerp(a.footBL[1], b.footBL[1], t),
      lerp(a.footBL[2], b.footBL[2], t),
    ],
    footBR: [
      lerp(a.footBR[0], b.footBR[0], t),
      lerp(a.footBR[1], b.footBR[1], t),
      lerp(a.footBR[2], b.footBR[2], t),
    ],
    expr: b.expr,
    eyeOpen: lerp(a.eyeOpen, b.eyeOpen, t),
    lookX: lerp(a.lookX, b.lookX, t),
    lookY: lerp(a.lookY, b.lookY, t),
    blush: lerp(a.blush, b.blush, t),
    fxZzz: lerp(a.fxZzz, b.fxZzz, t),
    fxHearts: lerp(a.fxHearts, b.fxHearts, t),
    fxShock: lerp(a.fxShock, b.fxShock, t),
    fxSpark: lerp(a.fxSpark, b.fxSpark, t),
    fxTrail: lerp(a.fxTrail, b.fxTrail, t),
    fxPhase: b.fxPhase,
    spinnerAlpha: lerp(a.spinnerAlpha || 0, b.spinnerAlpha || 0, t),
    spinnerPhase: b.spinnerPhase || 0,
  };
}

const SCALAR_KEYS = [
  'swayYaw', 'pitch', 'roll', 'bounceY', 'walkGrounding', 'squashY', 'stretchXZ', 'stretchAmt',
  'tailWag', 'tailLift', 'hornWiggle',
  'spineBend', 'charmSwingX', 'charmSwingZ', 'charmTwist', 'beadJiggle',
  'eyeOpen', 'lookX', 'lookY', 'blush',
  'fxZzz', 'fxHearts', 'fxShock', 'fxSpark', 'fxTrail', 'spinnerAlpha',
];
const FOOT_KEYS = ['footFL', 'footFR', 'footBL', 'footBR'];
const N_CH = SCALAR_KEYS.length + FOOT_KEYS.length * 3;

function packChannels(pose, out) {
  let k = 0;
  for (let i = 0; i < SCALAR_KEYS.length; i++) {
    out[k++] = pose[SCALAR_KEYS[i]] || 0;
  }
  for (let i = 0; i < FOOT_KEYS.length; i++) {
    const f = pose[FOOT_KEYS[i]];
    out[k++] = f[0];
    out[k++] = f[1];
    out[k++] = f[2];
  }
}

export class PoseInertializer {
  constructor() {
    this.prevOut = new Float64Array(N_CH);
    this.prevVel = new Float64Array(N_CH);
    this.offX = new Float64Array(N_CH);
    this.offV = new Float64Array(N_CH);
    this.cur = new Float64Array(N_CH);
    this.initialized = false;
    this.active = null;
  }

  reset(pose) {
    packChannels(pose, this.prevOut);
    this.prevVel.fill(0);
    this.offX.fill(0);
    this.offV.fill(0);
    this.initialized = true;
    this.active = null;
  }

  transition(dur = 0.16) {
    this.active = { dur: Math.max(0.05, dur), t: 0, fresh: true };
  }

  apply(targetPose, dt) {
    const safeDt = Math.max(0.001, Math.min(0.05, dt));
    packChannels(targetPose, this.cur);

    if (!this.initialized) {
      this.prevOut.set(this.cur);
      this.initialized = true;
      return clonePose(targetPose);
    }

    if (this.active && this.active.fresh) {
      const invDur = 1.0 / this.active.dur;
      for (let i = 0; i < N_CH; i++) {
        this.offX[i] = this.prevOut[i] - this.cur[i];

        const maxV = Math.abs(this.offX[i]) * (3.2 * invDur) + 2.8;
        this.offV[i] = clamp(this.prevVel[i], -maxV, maxV);
      }
      this.active.fresh = false;
    }

    const velAlpha = 1.0 - Math.exp(-safeDt * 24.0);
    const out = clonePose(targetPose);
    if (this.active) {
      this.active.t += safeDt;
      const u = Math.min(1, this.active.t / this.active.dur);
      const u3 = u * u * u;
      const u4 = u3 * u;
      const u5 = u4 * u;
      const h00 = 1 - 10 * u3 + 15 * u4 - 6 * u5;
      const h10 = (u - 6 * u3 + 8 * u4 - 3 * u5) * this.active.dur;

      let k = 0;
      for (let i = 0; i < SCALAR_KEYS.length; i++, k++) {
        const val = this.cur[k] + this.offX[k] * h00 + this.offV[k] * h10;
        const rawV = (val - this.prevOut[k]) / safeDt;
        this.prevVel[k] = lerp(this.prevVel[k], rawV, velAlpha);
        this.prevOut[k] = val;
        out[SCALAR_KEYS[i]] = val;
      }
      for (let i = 0; i < FOOT_KEYS.length; i++) {
        const fk = FOOT_KEYS[i];
        const f = out[fk];
        for (let j = 0; j < 3; j++, k++) {
          const val = this.cur[k] + this.offX[k] * h00 + this.offV[k] * h10;
          const rawV = (val - this.prevOut[k]) / safeDt;
          this.prevVel[k] = lerp(this.prevVel[k], rawV, velAlpha);
          this.prevOut[k] = val;
          f[j] = val;
        }
      }
      if (u >= 1) this.active = null;
    } else {
      for (let i = 0; i < N_CH; i++) {
        const rawV = (this.cur[i] - this.prevOut[i]) / safeDt;
        this.prevVel[i] = lerp(this.prevVel[i], rawV, velAlpha);
        this.prevOut[i] = this.cur[i];
      }
    }

    out.squashY = clamp(out.squashY, 0.65, 1.45);
    out.stretchXZ = clamp(out.stretchXZ, 0.70, 1.40);
    out.stretchAmt = clamp(out.stretchAmt, 0, 1);
    out.spineBend = clamp(out.spineBend, -0.38, 0.38);
    out.charmSwingX = clamp(out.charmSwingX, -0.95, 0.95);
    out.charmSwingZ = clamp(out.charmSwingZ, -0.90, 1.05);
    out.charmTwist = clamp(out.charmTwist, -0.75, 0.75);
    out.beadJiggle = clamp(out.beadJiggle, -0.05, 0.09);
    out.eyeOpen = clamp(out.eyeOpen, 0, 1);
    out.blush = clamp(out.blush, 0, 1);
    out.fxZzz = clamp(out.fxZzz, 0, 1);
    out.fxHearts = clamp(out.fxHearts, 0, 1);
    out.fxShock = clamp(out.fxShock, 0, 1);
    out.fxSpark = clamp(out.fxSpark, 0, 1);
    out.fxTrail = clamp(out.fxTrail, 0, 1);
    out.spinnerAlpha = clamp(out.spinnerAlpha, 0, 1);
    return out;
  }
}
