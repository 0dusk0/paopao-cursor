import { planClimb, climbFrame, climbPose } from './window_climb.js';
import { getPaopao } from './paopao_catalog.js';
import { PI, TAU, clamp, lerp, smoothstep, wrapAngle, restPose, PoseInertializer } from './paopao_pose.js';
import {
  CLIPS, walkFreq, evalIdle, evalWalkPhase, evalRun, evalSkidBrake, evalBrakeSettle,
  evalDrowsy, evalLieDown, evalSleep, evalWakeUp, evalHappyHop, evalClickBounce,
  evalDragPush, evalScrollRollContinuous, evalLongStretch, evalShock, evalNod, evalLoading, evalSocial,
} from './paopao_clips.js';

export const BehaviorMode = Object.freeze({
  Follow: 'follow',
  FreeRoam: 'roam',
  Stationary: 'stationary',
  Perch: 'perch',
});

export function spineAxis(yaw, boxSize, stretch = 0) {
  const half = boxSize * 0.225 * lerp(1.12, 0.24, stretch);
  return { x: half * Math.sin(yaw), y: half * Math.cos(yaw) * Math.sin(20 * PI / 180) };
}

// The origin is at the feet. Approximate the silhouette along the cursor
// direction in CSS pixels, leaving a small clear area around the hotspot.
function followRadius(distance, boxSize, nx, ny, axis) {
  if (axis) {
    const support = Math.abs(axis.x * nx + axis.y * ny);
    return Math.max(distance, (0.19 - 0.11 * ny) * boxSize + support + 8);
  }
  const reach = (48 - 44 * ny + 6 * ny * ny) * boxSize / 204;
  return Math.max(distance, reach + 8);
}

export class PaopaoController {
  constructor(x = 400, y = 400, slot = 0) {
    this.posX = x;
    this.posY = y;
    this.velX = 0;
    this.velY = 0;
    this.facingYaw = 0.42;
    this.activeClip = 'idle';
    this.prevClip = 'idle';
    this.currentPose = restPose();
    this.currentPose.yaw = this.facingYaw;

    this._inertial = new PoseInertializer();
    this._listeners = { state: new Set(), hit: new Set(), voice: new Set() };
    this._time = 0;
    this._lastCurX = x;
    this._lastCurY = y;
    this._smoothCurX = x;
    this._smoothCurY = y;
    this._lastSignX = 0;
    this._shakeEnergy = 0;
    this._petEnergy = 0;
    this._idleTimer = 0;
    this._chaseTime = 0;
    this._closeTimer = 0;
    this._dragHoldTimer = 0;
    this._turnDirLock = 0;
    this._yawVel = 0;
    this._bend = this._bendVelocity = 0;
    this._walkPhase = 0;
    this._runPhase = 0;
    this._zoomingLatch = false;
    this._wasMoving = false;
    this._peakMoveSpeed = 0;
    this._sleepStage = 'awake';
    this._stageTimer = 0;

    this._clickTimer = 0; this._clickDur = 0.5;
    this._scrollVel = 0; this._scrollPhase = 0; this._scrollAmp = 0; this._scrollDirSmooth = 1;
    this._shockTimer = 0; this._shockDur = 1.45;
    this._happyTimer = 0;
    this._brakeTimer = 0; this._brakeDur = 0.38; this._brakeStrength = 0;
    this._demoClip = null; this._demoTimer = 0; this._demoDur = 2.4;
    this._socialKind = null; this._socialTimer = 0; this._socialDur = 2.4; this._socialYaw = null; this._socialCooldown = 0;
    this._cuddleTarget = null;
    this._climb = null;
    this._perchLedge = null;
    this._jumpStart = null; this._jumpEnd = null; this._jumpT = 0; this._jumpDur = 0; this._jumpArc = 0;
    this._blinkTimer = 2.5; this._blinkDur = 0;

    this._roamState = 'pause';
    this._roamTimer = 0.8;
    this._roamTargetX = x;
    this._roamTargetY = y;
    this._roamLookYaw = this.facingYaw;
    this._roamStrollCount = 0;
    this._roamCooldown = 0;
    this._rng = 0x517cc1b7 ^ Math.imul(slot, 0x9e3779b9);

    this._prevVelX = 0;
    this._prevVelY = 0;
    this._prevYaw = this.facingYaw;
    this._prevBounceY = 0;
    this._charmX = 0;
    this._charmVx = 0;
    this._charmZ = 0;
    this._charmVz = 0;
    this._charmTw = 0;
    this._charmVtw = 0;
    this._beadY = 0;
    this._beadVy = 0;
    this._leanRoll = 0;
    this._leanVroll = 0;
    this._leanPitch = 0;
    this._leanVpitch = 0;
    this._lookX = 0;
    this._lookY = 0;
  }

  on(evt, fn) {
    if (this._listeners[evt]) this._listeners[evt].add(fn);
    return () => this._listeners[evt]?.delete(fn);
  }

  _emit(evt, payload) {
    if (!this._listeners[evt]) return;
    for (const fn of this._listeners[evt]) fn(payload);
  }

  _rand01() {
    let x = this._rng | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this._rng = x;
    return (x >>> 0) / 4294967296;
  }

  reset(x, y) {
    this.posX = x - 56;
    this.posY = y + 24;
    this.velX = this.velY = 0;
    this._lastCurX = this._smoothCurX = x;
    this._lastCurY = this._smoothCurY = y;
    this._idleTimer = this._chaseTime = this._closeTimer = this._dragHoldTimer = 0;
    this._turnDirLock = 0;
    this._yawVel = 0;
    this._bend = this._bendVelocity = 0;
    this._walkPhase = 0;
    this._runPhase = 0;
    this._leanRoll = this._leanVroll = 0;
    this._leanPitch = this._leanVpitch = 0;
    this._lookX = this._lookY = 0;
    this._scrollVel = this._scrollPhase = this._scrollAmp = 0;
    this._zoomingLatch = this._wasMoving = false;
    this._peakMoveSpeed = 0;
    this._sleepStage = 'awake';
    this._stageTimer = 0;
    this._socialKind = null; this._socialTimer = 0; this._socialYaw = null;
    this._cuddleTarget = null;
    this._climb = null;
    this._perchLedge = null;
    this._jumpDur = 0;
    this.currentPose = restPose();
    this.currentPose.yaw = this.facingYaw;
    this._inertial.reset(this.currentPose);
  }

  setPosition(x, y) {
    this.posX = x;
    this.posY = y;
    this.velX = this.velY = 0;
    this._chaseTime = this._closeTimer = this._dragHoldTimer = 0;
    this._zoomingLatch = this._wasMoving = false;
    this._peakMoveSpeed = 0;
    this._turnDirLock = 0;
  }

  avoidRoamContact(nx, ny, bounds, gap) {
    if (this._roamState !== 'stroll') return;
    const dx = this._roamTargetX - this.posX, dy = this._roamTargetY - this.posY;
    // Only redirect head-on approaches. Glancing contacts already slide.
    if (dx * nx + dy * ny >= -0.85 * Math.hypot(dx, dy)) return;
    for (const side of [1, -1]) {
      const x = clamp(this.posX - side * ny * gap, bounds.minX, bounds.maxX);
      const y = clamp(this.posY + side * nx * gap, bounds.minY, bounds.maxY);
      if (Math.hypot(x - this.posX, y - this.posY) < gap * 0.4) continue;
      this._roamTargetX = x;
      this._roamTargetY = y;
      return;
    }
  }

  onBehaviorModeChanged(nextMode, bounds) {
    this._chaseTime = this._closeTimer = this._dragHoldTimer = 0;
    this._zoomingLatch = false;
    this._turnDirLock = 0;
    this.cancelSocial();
    this._cuddleTarget = null;
    this._climb = null;
    this._perchLedge = null;
    this._jumpDur = 0;
    if (bounds && nextMode !== BehaviorMode.Follow) {
      this.posX = clamp(this.posX, bounds.minX, bounds.maxX);
      this.posY = clamp(this.posY, bounds.minY, bounds.maxY);
    }
    if (nextMode === BehaviorMode.FreeRoam || nextMode === BehaviorMode.Perch) {
      this.velX = this.velY = 0;
      this._wasMoving = false;
      this._wakeIfSleeping();
      this._idleTimer = 0;
      this._roamState = 'pause';
      this._roamTimer = 0.35;
      this._roamCooldown = 0;
      this._roamStrollCount = 0;
      this._roamLookYaw = this.facingYaw;
    } else if (nextMode === BehaviorMode.Stationary) {
      this.velX = this.velY = 0;
      this._wasMoving = false;
      this._wakeIfSleeping();
      this._idleTimer = 0;
      if (Math.abs(this.facingYaw) > 1.75) {
        this.facingYaw = this.facingYaw >= 0 ? 0.35 : -0.35;
      }
    }
  }

  triggerDemo(clip, duration = 2.6, delay = 0) {
    this._wakeIfSleeping();
    this.cancelSocial();
    this._cuddleTarget = null;
    this._demoClip = clip;
    this._demoDur = clip === 'sleep' ? Math.max(5, duration) : duration;
    this._demoTimer = this._demoDur + delay;
    this._idleTimer = 0;
    if (clip === 'happyHop' || clip === 'nod' || clip === 'longStretch') {
      this._emit('voice', { loud: false });
    } else if (clip === 'shock') {
      this._emit('voice', { loud: true });
    }
  }

  startSocial(kind, duration = 2.4, targetYaw = null) {
    this._socialKind = kind;
    this._socialDur = duration;
    this._socialTimer = duration;
    this._socialYaw = targetYaw;
    this._cuddleTarget = null;
    this.velX = this.velY = 0;
    if (kind === 'nianTease' || kind === 'siGreet') {
      this._emit('voice', { loud: false });
    }
  }

  cancelSocial() {
    if (this._socialTimer > 0) this._socialCooldown = Math.max(this._socialCooldown, 6);
    this._socialKind = null;
    this._socialTimer = 0;
    this._socialYaw = null;
  }

  isSocialReady(mode) {
    return (mode === BehaviorMode.FreeRoam || mode === BehaviorMode.Stationary || (mode === BehaviorMode.Perch && this._jumpDur <= 0))
      && (mode === BehaviorMode.Stationary || this._roamState === 'pause')
      && this._idleTimer >= 0.8
      && this._socialTimer <= 0 && this._socialCooldown <= 0
      && this._demoTimer <= 0 && this._clickTimer <= 0 && this._shockTimer <= 0
      && this._happyTimer <= 0 && this._scrollAmp < 0.02 && this._dragHoldTimer <= 0
      && Math.hypot(this.velX, this.velY) < 12;
  }

  setCuddleTarget(pos) {
    this._cuddleTarget = { x: pos.x, y: pos.y, yaw: pos.yaw ?? null };
    this._roamTargetX = pos.x;
    this._roamTargetY = pos.y;
    this._roamState = 'stroll';
    if (this._sleepStage === 'drowsy') {
      this._sleepStage = 'awake';
      this._stageTimer = 0;
    }
  }

  _wakeIfSleeping() {
    if (this._sleepStage === 'sleeping' || this._sleepStage === 'lying') {
      this._sleepStage = 'waking';
      this._stageTimer = 0;
    } else if (this._sleepStage === 'drowsy') {
      this._sleepStage = 'awake';
      this._stageTimer = 0;
    }
  }

  _steerFacing(desiredYaw, omega, dt) {
    let diff = wrapAngle(desiredYaw - this.facingYaw);
    if (this._turnDirLock === 0 && Math.abs(diff) > 2.35) {
      this._turnDirLock = Math.sign(diff);
    }
    if (Math.abs(diff) < 1.8) this._turnDirLock = 0;
    if (diff * this._turnDirLock < 0) diff += this._turnDirLock * TAU;
    const w = clamp(omega * 1.15, 3.0, 22.0);
    const sub = Math.ceil(dt * 120);
    const h = dt / sub;
    for (let s = 0; s < sub; s++) {
      const acc = diff * (w * w) - this._yawVel * (1.92 * w);
      this._yawVel = clamp(this._yawVel + acc * h, -16, 16);
      const step = this._yawVel * h;
      this.facingYaw = wrapAngle(this.facingYaw + step);
      diff -= step;
    }
  }

  // Exact critically damped step. Limit the spring displacement rather than
  // clipping the velocity, so a long chase eases into braking continuously.
  _followStep(dx, dy, omega, maxSpeed, dt, bounds) {
    const scale = Math.min(1, 2 * maxSpeed / (omega * Math.max(1e-6, Math.hypot(dx, dy))));
    dx *= scale;
    dy *= scale;
    const decay = Math.exp(-omega * dt);
    const v = dt * decay;
    const k = 1 - decay - omega * v;
    const x = this.posX + k * dx + v * this.velX;
    const y = this.posY + k * dy + v * this.velY;
    this.posX = clamp(x, bounds.minX, bounds.maxX);
    this.posY = clamp(y, bounds.minY, bounds.maxY);
    this.velX = x === this.posX ? (decay - omega * v) * this.velX + omega * omega * v * dx : 0;
    this.velY = y === this.posY ? (decay - omega * v) * this.velY + omega * omega * v * dy : 0;
  }

  _advanceSleep(dt, allowRest, lateNight = false) {
    if (!allowRest) {
      this._sleepStage = 'awake';
      this._stageTimer = 0;
      return;
    }
    const threshold = lateNight ? 6.5 * 0.75 : 6.5;
    if (this._sleepStage === 'awake' && this._idleTimer > threshold) {
      this._sleepStage = 'drowsy';
      this._stageTimer = 0;
    } else if (this._sleepStage === 'drowsy') {
      this._stageTimer += dt;
      if (this._stageTimer >= 2.4) {
        this._sleepStage = 'lying';
        this._stageTimer = 0;
      }
    } else if (this._sleepStage === 'lying') {
      this._stageTimer += dt;
      if (this._stageTimer >= 1.15) {
        this._sleepStage = 'sleeping';
        this._stageTimer = 0;
      }
    }
  }

  _stepRoam(dt, input, bounds, paopao, allowRest, distToRawCur, lateNight = false) {
    let moving = false;
    this.posX = clamp(this.posX, bounds.minX, bounds.maxX);
    this.posY = clamp(this.posY, bounds.minY, bounds.maxY);
    this._roamTargetX = clamp(this._roamTargetX, bounds.minX, bounds.maxX);
    this._roamTargetY = clamp(this._roamTargetY, bounds.minY, bounds.maxY);
    this._dragHoldTimer = 0;
    this._roamCooldown = Math.max(0, this._roamCooldown - dt);
    const curTooClose = distToRawCur < 155;
    if (curTooClose && this._roamCooldown <= 0) {
      this._wakeIfSleeping();
      this.cancelSocial();
      this._cuddleTarget = null;
      const fx = this.posX - input.cursorX, fy = this.posY - input.cursorY;
      const fl = Math.hypot(fx, fy) || 1;
      this._roamTargetX = clamp(this.posX + (fx / fl) * (200 + this._rand01() * 140), bounds.minX, bounds.maxX);
      this._roamTargetY = clamp(this.posY + (fy / fl) * (160 + this._rand01() * 120), bounds.minY, bounds.maxY);
      this._roamState = 'stroll';
      this._roamCooldown = 0.9;
      this._idleTimer = 0;
    }

    if (this._roamState === 'stroll') {
      const dx = this._roamTargetX - this.posX, dy = this._roamTargetY - this.posY;
      const d = Math.hypot(dx, dy);
      if (d > 10) {
        const spd = clamp(d * 2.1, 75, curTooClose ? 220 : 145);
        const alpha = 1 - Math.exp(-dt * 8.0);
        this.velX = lerp(this.velX, (dx / d) * spd, alpha);
        this.velY = lerp(this.velY, (dy / d) * spd, alpha);
        this.posX = clamp(this.posX + this.velX * dt, bounds.minX, bounds.maxX);
        this.posY = clamp(this.posY + this.velY * dt, bounds.minY, bounds.maxY);
        moving = true;
        this._idleTimer = 0;
        this._steerFacing(Math.atan2(this.velX, this.velY), 9.0, dt);
      } else {
        this.velX *= 0.5; this.velY *= 0.5;
        this._roamState = 'pause';
        this._roamStrollCount++;
        const isSi = paopao === 'si';
        if (this._cuddleTarget) {
          const look = this._cuddleTarget.yaw;
          this._cuddleTarget = null;
          this._roamTimer = 15.0 + this._rand01() * 6.0;
          this._roamLookYaw = look != null ? look : (this._rand01() - 0.5) * 1.1;
          this._idleTimer = Math.max(this._idleTimer, 6.2);
        } else {
          this._roamTimer = (this._roamStrollCount % (isSi ? 4 : 3) === 0)
            ? (isSi ? 10.5 : 14.0) + this._rand01() * 6.0
            : (isSi ? 1.15 : 2.2) + this._rand01() * (isSi ? 1.6 : 3.0);
          this._roamLookYaw = (this._rand01() - 0.5) * (isSi ? 1.85 : 1.4);
        }
      }
    } else {
      this.velX *= Math.exp(-dt * 10);
      this.velY *= Math.exp(-dt * 10);
      this._idleTimer += dt;
      this._roamTimer -= dt;
      if (this._sleepStage === 'awake') this._steerFacing(this._roamLookYaw, 2.2, dt);
      this._advanceSleep(dt, allowRest, lateNight);
      if (this._roamTimer <= 0) {
        this._wakeIfSleeping();
        const pad = 40;
        for (let tries = 0; tries < 6; tries++) {
          const tx = lerp(bounds.minX + pad, bounds.maxX - pad, this._rand01());
          const ty = lerp(bounds.minY + pad, bounds.maxY - pad, this._rand01());
          if (Math.hypot(tx - input.cursorX, ty - input.cursorY) > 190 && Math.hypot(tx - this.posX, ty - this.posY) > 120) {
            this._roamTargetX = tx;
            this._roamTargetY = ty;
            break;
          }
        }
        this._roamState = 'stroll';
      }
    }
    return moving;
  }

  update(dtRaw, input, cfg = {}) {
    const dt = clamp(dtRaw, 0.001, 0.05);
    this._time += dt;
    const animT = this._time % 86400;

    const paopao = cfg.paopao || 'dusk';
    const behavior = cfg.behaviorMode || BehaviorMode.Follow;
    const speedMode = cfg.speedMode || 'turbo';
    const followDist = clamp(cfg.followDistPx || 56, 30, 400);
    const bounds = cfg.bounds || { minX: 80, minY: 110, maxX: 1200, maxY: 720 };
    const off = cfg.offActions || [];
    const actionOn = (id) => !off.includes(id);

    const cdx = input.cursorX - this._lastCurX;
    const cdy = input.cursorY - this._lastCurY;
    const cDist = Math.hypot(cdx, cdy);
    const cSpeed = cDist / dt;
    this._lastCurX = input.cursorX;
    this._lastCurY = input.cursorY;

    // Win32 identifies the window even across large moves and DPI changes.
    // Carry the local walking target and social pose with the slot before hit testing.
    const prevSlot = this._perchLedge;
    const sameWindow = behavior === BehaviorMode.Perch && input.ledge?.id != null
      && prevSlot?.id === input.ledge.id && cfg.perchSlot;
    if (sameWindow) {
      const dx = cfg.perchSlot.homeX - prevSlot.homeX;
      if (!this._jumpDur) {
        this.posX += dx;
        this.posY = input.ledge.top;
        this._roamTargetX += dx;
      }
      prevSlot.left = cfg.perchSlot.minX;
      prevSlot.right = cfg.perchSlot.maxX;
      prevSlot.top = input.ledge.top;
      prevSlot.homeX = cfg.perchSlot.homeX;
    }
    const distToRawCur = Math.hypot(input.cursorX - this.posX, input.cursorY - this.posY);
    const isFollow = behavior === BehaviorMode.Follow;
    const nearPet = distToRawCur < 120;

    if (Math.abs(cdx) > 4.0) {
      const sign = cdx > 0 ? 1 : -1;
      if (this._lastSignX !== 0 && sign !== this._lastSignX) {
        if (actionOn('shake') && cSpeed > 1500 && (isFollow || distToRawCur < 155)) {
          this._shakeEnergy += 1.0;
        } else if (actionOn('purr') && cSpeed > 170 && cSpeed < 980 && distToRawCur < 135) {
          this._petEnergy += 0.65;
        }
      }
      this._lastSignX = sign;
    }
    this._shakeEnergy = Math.max(0, this._shakeEnergy - dt * 2.4);
    this._petEnergy = Math.max(0, this._petEnergy - dt * 1.1);

    const hit = point => isFollow || (point
      ? Math.hypot(point.x - this.posX, point.y - this.posY) < 120 : nearPet);
    const left = input.leftClicked && hit(input.leftPoint);
    const right = input.rightClicked && hit(input.rightPoint);
    const middle = input.middleClicked && hit(input.middlePoint);
    const scroll = input.scrollDelta && hit(input.wheelPoint);
    if (this._demoClip === 'sleep' &&
        (left || right || middle || scroll || ((isFollow || nearPet) && cDist > 4 && this._demoTimer < this._demoDur))) {
      this._demoTimer = 0;
      this._demoClip = null;
    }
    if (actionOn('click') && (left || right)) {
      this._wakeIfSleeping();
      this.cancelSocial();
      this._cuddleTarget = null;
      this._clickTimer = this._clickDur = 0.50;
      this._idleTimer = 0;
      this._emit('hit', { side: right ? 'right' : 'left' });
    }
    if (middle && actionOn('stretch')) {
      this.triggerDemo('longStretch', 2.8);
    }
    if (scroll && actionOn('scroll') && Math.abs(input.scrollDelta) > 0.02) {
      this._wakeIfSleeping();
      this.cancelSocial();
      this._cuddleTarget = null;
      const clampedDelta = clamp(input.scrollDelta, -2.0, 2.0);
      this._scrollVel = clamp(this._scrollVel + clampedDelta * 9.5, -13.5, 13.5);
      this._idleTimer = 0;
    }
    if (actionOn('shake') && this._shakeEnergy >= 4.0 && this._shockTimer <= 0) {
      this._wakeIfSleeping();
      this.cancelSocial();
      this._cuddleTarget = null;
      this._shockTimer = this._shockDur = 1.45;
      this._shakeEnergy = 0;
      this._idleTimer = 0;
      this._emit('voice', { loud: true });
    }
    if (actionOn('purr') && this._petEnergy >= 3.0 && this._happyTimer <= 0) {
      this._wakeIfSleeping();
      this.cancelSocial();
      this._cuddleTarget = null;
      this._happyTimer = 2.0;
      this._petEnergy = 0;
      this._idleTimer = 0;
      this._emit('voice', { loud: false });
    }
    if (this._socialTimer > 0 && nearPet && cDist > 10) {
      this.cancelSocial();
    }
    if (this._socialCooldown > 0) this._socialCooldown = Math.max(0, this._socialCooldown - dt);

    const curFilterRate = lerp(16, 52, smoothstep(45, 320, cSpeed));
    const curAlpha = 1 - Math.exp(-dt * curFilterRate);
    this._smoothCurX = lerp(this._smoothCurX, input.cursorX, curAlpha);
    this._smoothCurY = lerp(this._smoothCurY, input.cursorY, curAlpha);

    let moving = false;
    let backingUp = false;
    let zooming = false;
    let skidding = false;
    let skidIntensity = 0;
    let jumpBounce = 0;
    let gripFrame;

    if (this._socialTimer > 0 && behavior === BehaviorMode.Perch && this._perchLedge && input.ledge) {
      const l = input.ledge;
      const home = cfg.perchSlot?.homeX;
      if (l.id !== this._perchLedge.id || Math.abs(l.top - this._perchLedge.top) > 16 || l.right < this._perchLedge.left || l.left > this._perchLedge.right
          || home < this._perchLedge.left - 24 || home > this._perchLedge.right + 24) {
        this.cancelSocial();
      }
    }
    if (this._demoClip === 'sleep' && this._demoTimer > 0) {
      this.velX = this.velY = 0;
    } else if (this._socialTimer > 0) {
      this.velX = this.velY = 0;
      this._dragHoldTimer = 0;
      if (this._socialYaw != null) this._steerFacing(this._socialYaw, 7.5, dt);
    } else if (behavior === BehaviorMode.Follow) {
      // Team slots already include spacing. Keep gestures tied to the real pointer.
      const target = cfg.teamTarget;
      const toX = (target?.x ?? this._smoothCurX) - this.posX;
      const toY = (target?.y ?? this._smoothCurY) - this.posY;
      const dist = Math.hypot(toX, toY);
      const nx = dist > 0.5 ? toX / dist : Math.sin(this.facingYaw);
      const ny = dist > 0.5 ? toY / dist : Math.cos(this.facingYaw);
      const boxSize = cfg.boxSizePx || 204;
      const desired = target ? 0 : followRadius(followDist, boxSize, nx, ny,
        paopao === 'longnian' ? spineAxis(this.facingYaw, boxSize, this.currentPose.stretchAmt) : null);
      const excess = dist - desired;

      if (input.leftDown && actionOn('drag')) {
        if (cDist > 0.5 || excess > 2.0) this._dragHoldTimer = 0.28;
        else this._dragHoldTimer = Math.max(0, this._dragHoldTimer - dt);
      } else {
        this._dragHoldTimer = 0;
      }

      // Let a passing pointer or a deliberate drag cross the pet without a dodge.
      const tolerance = 0.75;
      this._closeTimer = excess < -tolerance && !input.leftDown ? this._closeTimer + dt : 0;
      const retreat = this._closeTimer >= 0.10;
      const chase = excess > tolerance;
      // Approach the edge of the tolerance band continuously, even at 1 px/s.
      const radius = desired + (retreat ? -tolerance : tolerance);
      let dx = 0, dy = 0;
      if (target) {
        dx = toX;
        dy = toY;
      } else if (chase || retreat) {
        let tx = this._smoothCurX - nx * radius;
        let ty = this._smoothCurY - ny * radius;
        // Slide along the edge when the desired retreat would leave the screen.
        if (retreat && (tx < bounds.minX || tx > bounds.maxX)) {
          tx = clamp(tx, bounds.minX, bounds.maxX);
          const room = Math.sqrt(Math.max(0, radius ** 2 - (tx - this._smoothCurX) ** 2));
          const down = this._smoothCurY + room, up = this._smoothCurY - room;
          ty = (down <= bounds.maxY && ny <= 0) || up < bounds.minY ? down : up;
        }
        if (retreat && (ty < bounds.minY || ty > bounds.maxY)) {
          ty = clamp(ty, bounds.minY, bounds.maxY);
          const room = Math.sqrt(Math.max(0, radius ** 2 - (ty - this._smoothCurY) ** 2));
          const right = this._smoothCurX + room, left = this._smoothCurX - room;
          tx = (right <= bounds.maxX && nx <= 0) || left < bounds.minX ? right : left;
        }
        dx = clamp(tx, bounds.minX, bounds.maxX) - this.posX;
        dy = clamp(ty, bounds.minY, bounds.maxY) - this.posY;
      }
      const gap = Math.hypot(dx, dy);
      const speed = Math.hypot(this.velX, this.velY);
      const forward = this.velX * nx + this.velY * ny;
      backingUp = retreat || (!chase && forward < 0);
      skidding = chase && gap > 24 && speed > 340 && forward < -0.25 * speed;
      if (skidding) skidIntensity = clamp((speed - 280) / 560, 0.3, 1.0);
      this._chaseTime = chase && !skidding && gap > 1
        ? Math.min(3.5, this._chaseTime + dt) : Math.max(0, this._chaseTime - dt * 3.5);
      const turbo = speedMode === 'turbo';
      const boost = turbo ? smoothstep(0.20, 0.85, this._chaseTime) * smoothstep(70, 270, gap) : 0;
      const limit = target ? (turbo ? 1400 : 600) : retreat ? 240 : turbo ? lerp(640, 1150, boost) : 480;
      const omega = target ? 26 : skidding ? 10 : retreat ? 13 : turbo ? 17 : 14;
      this._followStep(dx, dy, omega, limit, dt, bounds);

      const spd = Math.hypot(this.velX, this.velY);
      moving = spd > (this._wasMoving ? 7 : 14);
      if (moving) {
        this._wakeIfSleeping();
        this._idleTimer = 0;
        this._peakMoveSpeed = Math.max(this._peakMoveSpeed, spd);
        if (turbo && spd > 460 && gap > 110) this._zoomingLatch = true;
        if (!turbo || !chase || spd < 300 || gap < 48) this._zoomingLatch = false;
        zooming = this._zoomingLatch && !skidding;
        if (!skidding) {
          const yaw = backingUp ? Math.atan2(nx, ny) : Math.atan2(this.velX, this.velY);
          this._steerFacing(yaw, zooming ? 16 : 12, dt);
        }
      } else {
        this._zoomingLatch = false;
        if (this._wasMoving && this._peakMoveSpeed > 180) {
          this._brakeTimer = this._brakeDur = 0.36;
          this._brakeStrength = clamp((this._peakMoveSpeed - 150) / 500, 0.35, 1.0);
        }
        this._peakMoveSpeed = 0;
        this._idleTimer += dt;
        if (dist > 2 && this._sleepStage === 'awake') {
          this._steerFacing(Math.atan2(nx, ny), 6, dt);
        }
      }
      this._wasMoving = moving;
      if (!moving && this._dragHoldTimer <= 0) this._advanceSleep(dt, actionOn('rest'), !!cfg.lateNight);
    } else if (behavior === BehaviorMode.FreeRoam) {
      moving = this._stepRoam(dt, input, bounds, paopao, actionOn('rest'), distToRawCur, !!cfg.lateNight);
    } else if (behavior === BehaviorMode.Perch) {
      const ledge = input.ledge;
      const boxSize = cfg.boxSizePx || 204;
      const hasLedge = ledge && Number.isFinite(ledge.left) && Number.isFinite(ledge.right) && Number.isFinite(ledge.top)
        && ledge.right - ledge.left >= 80 && ledge.top >= 24 && ledge.top <= bounds.maxY;
      if (!hasLedge) {
        this._climb = null;
        this._perchLedge = null;
        this._jumpDur = 0;
        moving = this._stepRoam(dt, input, bounds, paopao, actionOn('rest'), distToRawCur, !!cfg.lateNight);
      } else {
        this._dragHoldTimer = 0;
        const pad = Math.min((ledge.right - ledge.left) * 0.25, Math.max(28, boxSize * 0.24));
        const rawMin = Math.min(ledge.left + pad, (ledge.left + ledge.right) * 0.5);
        const rawMax = Math.max(ledge.right - pad, (ledge.left + ledge.right) * 0.5);
        const slotMin = cfg.perchSlot ? cfg.perchSlot.minX : rawMin;
        const slotMax = cfg.perchSlot ? cfg.perchSlot.maxX : rawMax;
        const lMin = clamp(Math.min(slotMin, slotMax), bounds.minX, bounds.maxX);
        const lMax = clamp(Math.max(slotMin, slotMax), lMin, bounds.maxX);
        const ledgeY = clamp(ledge.top, 24, bounds.maxY);
        const homeX = clamp(cfg.perchSlot?.homeX ?? this.posX, lMin, lMax);
        const prev = this._perchLedge;
        const plan = cfg.windowClimb === true && (!sameWindow || this._climb)
          ? planClimb(ledge, cfg.perchSlot, bounds, boxSize, this.posX, paopao === 'longnian') : null;
        if (sameWindow && this._climb) {
          // Keep elapsed progress. If the wall is blocked, finish with a short jump.
          if (!plan || plan.side !== this._climb.side) {
            this._climb = null;
            this._jumpStart = { x: this.posX, y: this.posY };
            this._jumpT = 0;
            this._jumpDur = 0.35;
          } else this._climb.rise = plan.rise;
        }
        const shifted = !prev || prev.id !== ledge.id || (!sameWindow && (
          (this._climb && (!plan || plan.side !== this._climb.side || Math.abs(plan.rise - this._climb.rise) > 16))
          || (this._jumpDur > 0 && Math.abs(homeX - this._jumpEnd.x) > 24)
          || Math.abs(ledgeY - prev.top) > 16
          || homeX < prev.left - 24 || homeX > prev.right + 24
          || (this._jumpDur <= 0 && Math.abs(this.posY - ledgeY) > 16)));
        if (shifted) {
          this._wakeIfSleeping();
          this.cancelSocial();
          this._cuddleTarget = null;
          const dist = Math.hypot(homeX - this.posX, ledgeY - this.posY);
          this._jumpStart = { x: this.posX, y: this.posY };
          this._jumpEnd = { x: homeX, y: ledgeY };
          this._jumpT = 0;
          this._climb = plan;
          this._jumpDur = plan?.duration ?? clamp(0.32 + dist / 1800, 0.32, 0.65);
          this._jumpArc = clamp(0.20 + dist / 2200, 0.20, 0.44);
          this._roamTargetX = homeX;
          this._roamTargetY = ledgeY;
        }
        this._perchLedge = { left: lMin, right: lMax, top: ledgeY, homeX, id: ledge.id };

        if (this._jumpDur > 0) {
          this._jumpT += dt;
          const u = clamp(this._jumpT / this._jumpDur, 0, 1);
          const s = smoothstep(0, 1, u);
          this._jumpEnd = { x: homeX, y: ledgeY };
          const frame = this._climb && climbFrame(this._climb, this._jumpT, this._jumpStart, this._jumpEnd, ledge);
          const nx = frame?.x ?? lerp(this._jumpStart.x, homeX, s);
          const ny = frame?.y ?? lerp(this._jumpStart.y, ledgeY, s);
          if (frame?.side) gripFrame = frame;
          this.velX = (nx - this.posX) / dt;
          this.velY = (ny - this.posY) / dt;
          this.posX = nx;
          this.posY = ny;
          jumpBounce = frame?.bounce ?? Math.sin(u * PI) * this._jumpArc;
          this._idleTimer = 0;
          this._steerFacing(gripFrame ? -gripFrame.side * PI / 2 : Math.atan2(this._jumpEnd.x - this._jumpStart.x, Math.max(24, Math.abs(this._jumpEnd.y - this._jumpStart.y))), 11, dt);
          if (u >= 1) {
            this._climb = null;
            this._jumpDur = 0;
            this.posX = clamp(this._jumpEnd.x, lMin, lMax);
            this.posY = ledgeY;
            this.velX = this.velY = 0;
            this._roamState = 'pause';
            this._roamTimer = 1.4 + this._rand01() * 2.4;
          }
        } else {
          this.posY = ledgeY;
          const span = lMax - lMin;
          if (!cfg.perchSlot?.grouped) this.posX = clamp(this.posX, lMin, lMax);
          const grouped = cfg.perchSlot?.grouped;
          if (grouped && !cfg.perchQuiet && this._sleepStage !== 'awake') {
            this._wakeIfSleeping();
            this._idleTimer = 0;
          }
          const target = cfg.perchGather && grouped ? cfg.perchSlot.sleepX : clamp(this.posX, lMin, lMax);
          if (grouped && (cfg.perchGather || Math.abs(target - this.posX) > 0.5)) {
            const dx = target - this.posX;
            this.velY = 0;
            this._roamState = 'pause';
            if (Math.abs(dx) > 0.5) {
              const step = dx * (1 - Math.exp(-dt * 6));
              this.posX += step;
              this.velX = step / dt;
              moving = true;
              this._steerFacing(Math.sign(dx) * PI / 2, 9, dt);
            } else {
              this.posX = target;
              this.velX = 0;
              this._idleTimer += dt;
              this._advanceSleep(dt, actionOn('rest'), !!cfg.lateNight);
            }
          } else if (span < 16) {
            this.posX = (lMin + lMax) * 0.5;
            this.velX = this.velY = 0;
            this._roamState = 'pause';
            this._idleTimer += dt;
            if (nearPet && this._sleepStage === 'awake') {
              const lx = input.cursorX - this.posX, ly = input.cursorY - this.posY;
              this._steerFacing(clamp(Math.atan2(lx, Math.max(ly, 24)), -1.1, 1.1), 4.0, dt);
            } else if (this._sleepStage === 'awake') {
              this._steerFacing(clamp(this._roamLookYaw, -0.7, 0.7), 2.2, dt);
            }
            this._advanceSleep(dt, actionOn('rest'), !!cfg.lateNight);
          } else if (this._roamState === 'stroll') {
            this._roamTargetX = clamp(this._roamTargetX, lMin, lMax);
            const dx = this._roamTargetX - this.posX;
            const d = Math.abs(dx);
            if (d > 6) {
              const spd = clamp(d * 1.9, 55, 115);
              this.velX = lerp(this.velX, Math.sign(dx) * spd, 1 - Math.exp(-dt * 8.0));
              this.velY = 0;
              this.posX = clamp(this.posX + this.velX * dt, lMin, lMax);
              moving = true;
              this._idleTimer = 0;
              this._steerFacing(this.velX >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 9.0, dt);
            } else {
              this.velX = this.velY = 0;
              this._roamState = 'pause';
              this._roamStrollCount++;
              this._roamTimer = (this._roamStrollCount % 3 === 0)
                ? 11.0 + this._rand01() * 6.0
                : 2.0 + this._rand01() * 2.8;
              this._roamLookYaw = (this._rand01() - 0.5) * 1.2;
            }
          } else {
            this.velX *= Math.exp(-dt * 10);
            this.velY = 0;
            this._idleTimer += dt;
            this._roamTimer -= dt;
            if (nearPet && this._sleepStage === 'awake') {
              const lx = input.cursorX - this.posX, ly = input.cursorY - this.posY;
              this._steerFacing(clamp(Math.atan2(lx, Math.max(ly, 24)), -1.1, 1.1), 4.0, dt);
            } else if (this._sleepStage === 'awake') {
              this._steerFacing(this._roamLookYaw, 2.2, dt);
            }
            this._advanceSleep(dt, actionOn('rest'), !!cfg.lateNight);
            if (this._roamTimer <= 0) {
              this._wakeIfSleeping();
              this._roamTargetX = lerp(lMin, lMax, this._rand01());
              this._roamState = 'stroll';
            }
          }
        }
      }
    } else {

      this.velX = this.velY = 0;
      this._dragHoldTimer = 0;
      this._idleTimer += dt;
      if (nearPet && this._sleepStage === 'awake') {
        const lx = input.cursorX - this.posX, ly = input.cursorY - this.posY;
        this._steerFacing(clamp(Math.atan2(lx, Math.max(ly, 24)), -1.1, 1.1), 4.0, dt);
      }
      this._advanceSleep(dt, actionOn('rest'), !!cfg.lateNight);
    }

    if (this._sleepStage === 'waking') {
      this._stageTimer += dt;
      if (this._stageTimer >= 0.72) {
        this._sleepStage = 'awake';
        this._stageTimer = 0;
      }
    }

    this._blinkTimer -= dt;
    let eyeOpen = 1.0;
    if (this._blinkTimer <= 0) {
      this._blinkDur = 0.14;
      this._blinkTimer = 2.6 + this._rand01() * 3.4;
    }
    if (this._blinkDur > 0) {
      this._blinkDur = Math.max(0, this._blinkDur - dt);
      eyeOpen = 1.0 - Math.sin((this._blinkDur / 0.14) * PI);
    }

    if (this._clickTimer > 0) this._clickTimer = Math.max(0, this._clickTimer - dt);
    this._scrollVel *= Math.exp(-dt * 4.4);
    if (Math.abs(this._scrollVel) < 0.14) this._scrollVel = 0;
    this._scrollPhase = (this._scrollPhase + this._scrollVel * dt) % (TAU * 100);
    const tgtScrollAmp = clamp(Math.abs(this._scrollVel) / 3.8, 0, 1);
    const scrollRise = tgtScrollAmp > this._scrollAmp ? 15.0 : 6.5;
    this._scrollAmp = lerp(this._scrollAmp, tgtScrollAmp, 1 - Math.exp(-dt * scrollRise));
    if (this._scrollAmp < 0.02) {
      this._scrollAmp = 0;
      if (this._scrollVel === 0) this._scrollPhase = 0;
    }
    if (Math.abs(this._scrollVel) > 0.3) {
      this._scrollDirSmooth = lerp(this._scrollDirSmooth, Math.sign(this._scrollVel), 1 - Math.exp(-dt * 10.0));
    }
    if (this._shockTimer > 0) this._shockTimer = Math.max(0, this._shockTimer - dt);
    if (this._happyTimer > 0) this._happyTimer = Math.max(0, this._happyTimer - dt);
    if (this._brakeTimer > 0) this._brakeTimer = Math.max(0, this._brakeTimer - dt);
    if (this._demoTimer > 0) {
      this._demoTimer = Math.max(0, this._demoTimer - dt);
      if (this._demoTimer === 0) {
        if (this._demoClip === 'sleep') {
          this._sleepStage = 'sleeping';
          this._idleTimer = 12;
        }
        this._demoClip = null;
      }
    }
    if (this._socialTimer > 0) {
      this._socialTimer = Math.max(0, this._socialTimer - dt);
      if (this._socialTimer === 0) {
        this._socialKind = null;
        this._socialYaw = null;
        this._socialCooldown = 18;
      }
    }

    let clip = 'idle';
    let targetPose;
    const spd = Math.hypot(this.velX, this.velY);
    const speed01 = clamp(spd / 420, 0, 1);
    const species = getPaopao(paopao);
    if (moving) {
      const wStep = dt * walkFreq(speed01) * species.motion.walk * (backingUp ? -1 : 1);
      this._walkPhase = (this._walkPhase + wStep) % (TAU * 100);
      if (zooming) {
        this._runPhase = (this._runPhase + dt * species.motion.run) % (TAU * 100);
      } else {
        this._runPhase = (this._walkPhase * 2.0) % (TAU * 100);
      }
    }

    if (this._shockTimer > 0) {
      clip = 'shock';
      targetPose = evalShock(1 - this._shockTimer / this._shockDur, animT, paopao);
    } else if (this._demoClip && this._demoTimer > 0) {
      clip = this._demoClip;
      const u = 1 - this._demoTimer / this._demoDur;
      const elapsed = this._demoDur - this._demoTimer;
      if (clip === 'happyHop') targetPose = evalHappyHop(elapsed, paopao, elapsed * 7);
      else if (clip === 'sleep') {
        if (elapsed < 2.4) {
          clip = 'drowsy';
          targetPose = evalDrowsy(elapsed / 2.4, elapsed, paopao);
        } else if (elapsed < 3.55) {
          clip = 'lieDown';
          targetPose = evalLieDown((elapsed - 2.4) / 1.15, elapsed);
        } else targetPose = evalSleep(elapsed, paopao);
      } else if (clip === 'longStretch') targetPose = evalLongStretch(u, animT, paopao);
      else if (clip === 'nod') targetPose = evalNod(u, animT, paopao);
      else if (clip === 'shock') targetPose = evalShock(u, animT, paopao);
      else if (clip === 'run') targetPose = evalRun(animT, paopao);
      else if (clip === 'clickBounce') targetPose = evalClickBounce(u, animT, paopao);
      else if (clip === 'loading') targetPose = evalLoading(animT, paopao);
      else targetPose = evalIdle(animT, eyeOpen, paopao);
    } else if (gripFrame) {
      clip = 'climb';
      targetPose = restPose();
      climbPose(targetPose, gripFrame);
    } else if (this._clickTimer > 0) {
      clip = 'clickBounce';
      targetPose = evalClickBounce(1 - this._clickTimer / this._clickDur, animT, paopao);
    } else if (this._scrollAmp > 0.025) {
      clip = 'scrollRoll';
      targetPose = evalScrollRollContinuous(this._scrollPhase, this._scrollAmp, this._scrollDirSmooth, animT, paopao);
    } else if (this._dragHoldTimer > 0) {
      clip = 'dragPush';
      targetPose = evalDragPush(animT);
    } else if (this._happyTimer > 0) {
      clip = 'happyHop';
      targetPose = evalHappyHop(animT, paopao);
    } else if (cfg.action && cfg.action !== 'auto' && CLIPS[cfg.action]?.loop) {
      clip = cfg.action;
      if (clip === 'walk') targetPose = evalWalkPhase(animT * TAU / CLIPS.walk.duration, animT, 0.65, 1, paopao);
      else if (clip === 'run') targetPose = evalRun(animT, paopao);
      else if (clip === 'happyHop') targetPose = evalHappyHop(animT, paopao);
      else if (clip === 'sleep') targetPose = evalSleep(animT, paopao);
      else if (clip === 'loading') targetPose = evalLoading(animT, paopao);
      else targetPose = evalIdle(animT, eyeOpen, paopao);
    } else if (this._socialKind && this._socialTimer > 0) {
      clip = 'social';
      targetPose = evalSocial(this._socialKind, 1 - this._socialTimer / this._socialDur, animT, paopao);
    } else if (skidding) {
      clip = 'skidBrake';
      targetPose = evalSkidBrake(skidIntensity, animT);
    } else if (zooming) {
      clip = 'run';
      targetPose = evalRun(animT, paopao, this._runPhase);
    } else if (moving) {
      clip = 'walk';
      targetPose = evalWalkPhase(this._walkPhase, animT, speed01, smoothstep(10, 85, spd), paopao);
    } else if (this._brakeTimer > 0) {
      clip = 'brakeSettle';
      targetPose = evalBrakeSettle(1 - this._brakeTimer / this._brakeDur, this._brakeStrength, animT);
    } else if (this._sleepStage === 'waking') {
      clip = 'wakeUp';
      targetPose = evalWakeUp(clamp(this._stageTimer / 0.72, 0, 1), animT, paopao);
    } else if (this._sleepStage === 'sleeping') {
      clip = 'sleep';
      targetPose = evalSleep(animT, paopao);
    } else if (this._sleepStage === 'lying') {
      clip = 'lieDown';
      targetPose = evalLieDown(clamp(this._stageTimer / 1.15, 0, 1), animT);
    } else if (this._sleepStage === 'drowsy') {
      clip = 'drowsy';
      targetPose = evalDrowsy(clamp(this._stageTimer / 2.4, 0, 1), animT, !!cfg.lateNight);
    } else if (input.busy && actionOn('busy')) {
      clip = 'loading';
      targetPose = evalLoading(animT, paopao);
    } else {
      clip = 'idle';
      targetPose = evalIdle(animT, eyeOpen, paopao);
    }

    targetPose.yaw = this.facingYaw;
    if (jumpBounce > 0) targetPose.bounceY += jumpBounce;

    if (clip !== this.activeClip) {
      this.prevClip = this.activeClip;
      this.activeClip = clip;
      const dur = (clip === 'shock' || clip === 'clickBounce')
        ? 0.09
        : (clip === 'sleep' || clip === 'lieDown' || clip === 'drowsy')
          ? 0.24
          : 0.19;
      this._inertial.transition(dur);
      this._emit('state', { state: clip, prev: this.prevClip });
    }

    this.currentPose = this._inertial.apply(targetPose, dt);
    this.currentPose.yaw = this.facingYaw;

    const accX = clamp((this.velX - this._prevVelX) / dt, -4500, 4500);
    const accY = clamp((this.velY - this._prevVelY) / dt, -4500, 4500);
    const yawVel = clamp(wrapAngle(this.facingYaw - this._prevYaw) / dt, -18, 18);
    const bounceVel = clamp((this.currentPose.bounceY - this._prevBounceY) / dt, -8, 8);
    this._prevVelX = this.velX;
    this._prevVelY = this.velY;
    this._prevYaw = this.facingYaw;
    this._prevBounceY = this.currentPose.bounceY;

    const sinY = Math.sin(this.facingYaw);
    const cosY = Math.cos(this.facingYaw);
    const fwdSpd = this.velX * sinY + this.velY * cosY;
    const sideSpd = this.velX * cosY - this.velY * sinY;
    const fwdAcc = accX * sinY + accY * cosY;
    const sideAcc = accX * cosY - accY * sinY;

    const windBack = clamp(fwdSpd / 520, -0.35, 0.72) + clamp(fwdAcc / 2600, -0.55, 0.55);
    const lateralFlare = clamp(-sideAcc / 2800 - sideSpd / 1100 + Math.abs(yawVel) * 0.048, -0.45, 0.60);
    const targetX = clamp((this.currentPose.charmSwingX || 0) + lateralFlare * species.motion.swing, -0.82, 0.85);
    const targetZ = clamp((this.currentPose.charmSwingZ || 0) + windBack * species.motion.swing, -0.78, 0.92);
    const targetTw = clamp((this.currentPose.charmTwist || 0) + yawVel * 0.052 + sideSpd / 1450, -0.68, 0.68);
    const targetBead = clamp((this.currentPose.beadJiggle || 0) + Math.max(0, -bounceVel * 0.015), -0.02, 0.068);

    const bankTarget = clamp(-yawVel * 0.026 - sideAcc / 16000, -0.14, 0.14);
    const accelLeanTarget = clamp(-fwdAcc / 18000, -0.09, 0.09);

    const sub = Math.ceil(dt * 120);
    const h = dt / sub;
    const longBody = species.body.flexible;
    const wave = moving ? 0.055 * Math.sin(this._walkPhase + animT * 2) : 0;
    const bendTarget = clamp(yawVel * 0.055 + wave, -0.38, 0.38);
    if (!longBody) this._bend = this._bendVelocity = 0;
    const kCharm = 76.0, dCharm = 7.6;
    for (let s = 0; s < sub; s++) {
      if (longBody) {
        this._bendVelocity += ((bendTarget - this._bend) * 110 - 14 * this._bendVelocity) * h;
        this._bend = clamp(this._bend + this._bendVelocity * h, -0.38, 0.38);
        if (Math.abs(this._bend) >= 0.38) this._bendVelocity = 0;
      }
      this._charmVx += ((targetX - this._charmX) * kCharm - this._charmVx * dCharm) * h;
      this._charmX = clamp(this._charmX + this._charmVx * h, -0.90, 0.92);

      this._charmVz += ((targetZ - this._charmZ) * 70.0 - this._charmVz * 7.0) * h;
      this._charmZ = clamp(this._charmZ + this._charmVz * h, -0.85, 0.98);

      this._charmVtw += ((targetTw - this._charmTw) * 60.0 - this._charmVtw * 6.5) * h;
      this._charmTw = clamp(this._charmTw + this._charmVtw * h, -0.72, 0.72);

      this._beadVy += ((targetBead - this._beadY) * 145.0 - this._beadVy * 11.5) * h;
      this._beadY = clamp(this._beadY + this._beadVy * h, -0.03, 0.08);

      this._leanVroll += ((bankTarget - this._leanRoll) * 64.0 - this._leanVroll * 12.5) * h;
      this._leanRoll = clamp(this._leanRoll + this._leanVroll * h, -0.16, 0.16);

      this._leanVpitch += ((accelLeanTarget - this._leanPitch) * 56.0 - this._leanVpitch * 12.0) * h;
      this._leanPitch = clamp(this._leanPitch + this._leanVpitch * h, -0.11, 0.11);
    }

    const gdx = input.cursorX - this.posX;
    const gdy = input.cursorY - this.posY;
    const gDist = Math.hypot(gdx, gdy);
    let tgtLookX = this.currentPose.lookX || 0;
    let tgtLookY = this.currentPose.lookY || 0;
    if (this._sleepStage === 'awake' && gDist > 8) {
      const localRight = gdx * cosY - gdy * sinY;
      tgtLookX += clamp(localRight / 240, -0.048, 0.048);
      tgtLookY += clamp(-gdy / 360, -0.032, 0.032);
    }
    const lookAlpha = 1 - Math.exp(-dt * 11.0);
    this._lookX = lerp(this._lookX, clamp(tgtLookX, -0.055, 0.055), lookAlpha);
    this._lookY = lerp(this._lookY, clamp(tgtLookY, -0.042, 0.042), lookAlpha);

    this.currentPose.roll = clamp(this.currentPose.roll + this._leanRoll, -0.55, 0.55);
    this.currentPose.pitch = clamp(this.currentPose.pitch + this._leanPitch, -0.55, 0.55);
    this.currentPose.lookX = this._lookX;
    this.currentPose.lookY = this._lookY;
    this.currentPose.spineBend = this._bend;
    this.currentPose.charmSwingX = this._charmX;
    this.currentPose.charmSwingZ = this._charmZ;
    this.currentPose.charmTwist = this._charmTw;
    this.currentPose.beadJiggle = this._beadY;

    return {
      x: this.posX,
      y: this.posY,
      state: this.activeClip,
      phase: this._demoClip || cfg.action && cfg.action !== 'auto' ? undefined :
        this.activeClip === 'run' ? this._runPhase : this._walkPhase,
      pose: this.currentPose,
      sleeping: this._sleepStage === 'sleeping',
    };
  }
}
