import { PI, TAU, clamp, lerp, smoothstep, wrapAngle, restPose, PoseInertializer } from './paopao_pose.js';
import {
  walkFreq, evalIdle, evalWalkPhase, evalRun, evalSkidBrake, evalBrakeSettle,
  evalDrowsy, evalLieDown, evalSleep, evalWakeUp, evalHappyHop, evalClickBounce,
  evalDragPush, evalScrollRollContinuous, evalLongStretch, evalShock, evalNod, evalLoading,
} from './paopao_clips.js';

export const BehaviorMode = Object.freeze({
  Follow: 'follow',
  FreeRoam: 'roam',
  Stationary: 'stationary',
});

export class PaopaoController {
  constructor(x = 400, y = 400) {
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
    this._blinkTimer = 2.5; this._blinkDur = 0;

    this._roamState = 'pause';
    this._roamTimer = 0.8;
    this._roamTargetX = x;
    this._roamTargetY = y;
    this._roamLookYaw = this.facingYaw;
    this._roamStrollCount = 0;
    this._roamCooldown = 0;
    this._rng = 0x517cc1b7;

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

  onBehaviorModeChanged(nextMode, bounds) {
    this._chaseTime = this._closeTimer = this._dragHoldTimer = 0;
    this._zoomingLatch = false;
    this._turnDirLock = 0;
    if (bounds && nextMode !== BehaviorMode.Follow) {
      this.posX = clamp(this.posX, bounds.minX, bounds.maxX);
      this.posY = clamp(this.posY, bounds.minY, bounds.maxY);
    }
    if (nextMode === BehaviorMode.FreeRoam) {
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

  triggerDemo(clip, duration = 2.6) {
    if (clip === 'sleep') {
      this._demoClip = null;
      this._demoTimer = 0;
      this._idleTimer = 6.8;
      this._sleepStage = 'drowsy';
      this._stageTimer = 0;
      return;
    }
    this._wakeIfSleeping();
    this._demoClip = clip;
    this._demoTimer = duration;
    this._demoDur = duration;
    this._idleTimer = 0;
    if (clip === 'happyHop' || clip === 'nod' || clip === 'longStretch') {
      this._emit('voice', { loud: false });
    } else if (clip === 'shock') {
      this._emit('voice', { loud: true });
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
      this._turnDirLock = this.facingYaw >= 0 ? -1 : 1;
    }
    if (this._turnDirLock !== 0) {
      if (diff * this._turnDirLock < 0) diff += this._turnDirLock * TAU;
      if (Math.abs(diff) < 0.45) this._turnDirLock = 0;
    }
    const w = clamp(omega * 1.15, 3.0, 22.0);
    const sub = dt > 0.016 ? 2 : 1;
    const h = dt / sub;
    for (let s = 0; s < sub; s++) {
      const acc = diff * (w * w) - this._yawVel * (1.92 * w);
      this._yawVel = clamp(this._yawVel + acc * h, -16, 16);
      const step = this._yawVel * h;
      this.facingYaw = wrapAngle(this.facingYaw + step);
      diff -= step;
    }
  }

  _advanceSleep(dt, allowRest) {
    if (!allowRest) {
      this._sleepStage = 'awake';
      this._stageTimer = 0;
      return;
    }
    if (this._sleepStage === 'awake' && this._idleTimer > 6.5) {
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

    const allowClickReact = isFollow || nearPet;
    if (allowClickReact && actionOn('click') && (input.leftClicked || input.rightClicked)) {
      this._wakeIfSleeping();
      this._clickTimer = this._clickDur = 0.50;
      this._idleTimer = 0;
      this._emit('hit', { side: input.rightClicked ? 'right' : 'left' });
    }
    if (allowClickReact && actionOn('stretch') && input.middleClicked) {
      this.triggerDemo('longStretch', 2.8);
    }
    if (allowClickReact && actionOn('scroll') && Math.abs(input.scrollDelta || 0) > 0.02) {
      this._wakeIfSleeping();
      const clampedDelta = clamp(input.scrollDelta, -2.0, 2.0);
      this._scrollVel = clamp(this._scrollVel + clampedDelta * 9.5, -13.5, 13.5);
      this._idleTimer = 0;
    }
    if (actionOn('shake') && this._shakeEnergy >= 4.0 && this._shockTimer <= 0) {
      this._wakeIfSleeping();
      this._shockTimer = this._shockDur = 1.45;
      this._shakeEnergy = 0;
      this._idleTimer = 0;
      this._emit('voice', { loud: true });
    }
    if (actionOn('purr') && this._petEnergy >= 3.0 && this._happyTimer <= 0) {
      this._wakeIfSleeping();
      this._happyTimer = 2.0;
      this._petEnergy = 0;
      this._idleTimer = 0;
      this._emit('voice', { loud: false });
    }

    const curFilterRate = lerp(16, 52, smoothstep(45, 320, cSpeed));
    const curAlpha = 1 - Math.exp(-dt * curFilterRate);
    this._smoothCurX = lerp(this._smoothCurX, input.cursorX, curAlpha);
    this._smoothCurY = lerp(this._smoothCurY, input.cursorY, curAlpha);

    let moving = false;
    let zooming = false;
    let skidding = false;
    let skidIntensity = 0;

    if (behavior === BehaviorMode.Follow) {
      const stopRadius = followDist;
      const keepOutRadius = followDist >= 90 ? Math.max(0, followDist - 40) : 0;
      const toX = this._smoothCurX - this.posX;
      const toY = this._smoothCurY - this.posY;
      const dist = Math.hypot(toX, toY);
      const excess = Math.max(0, dist - stopRadius);

      if (input.leftDown && actionOn('drag')) {
        if (cDist > 0.5 || excess > 2.0) this._dragHoldTimer = 0.28;
        else this._dragHoldTimer = Math.max(0, this._dragHoldTimer - dt);
      } else {
        this._dragHoldTimer = 0;
      }

      const tooClose = keepOutRadius > 0 && dist < keepOutRadius && !input.leftDown;
      if (tooClose) {
        this._closeTimer += dt;
        const away = keepOutRadius - dist;
        if (away > 1.5 && this._closeTimer > 0.08) {
          this._wakeIfSleeping();
          let ax = -toX, ay = -toY;
          if (dist < 1e-3) {
            ax = this.posX >= (bounds.minX + bounds.maxX) * 0.5 ? -1 : 1;
            ay = 0.35;
          }
          const al = Math.hypot(ax, ay) || 1;
          ax /= al; ay /= al;
          const sidestepSpd = clamp(away * 3.0, 48, 220);
          const alpha = 1 - Math.exp(-dt * 9.5);
          this.velX = lerp(this.velX, ax * sidestepSpd, alpha);
          this.velY = lerp(this.velY, ay * sidestepSpd, alpha);
          this.posX = clamp(this.posX + this.velX * dt, bounds.minX, bounds.maxX);
          this.posY = clamp(this.posY + this.velY * dt, bounds.minY, bounds.maxY);
          const spd = Math.hypot(this.velX, this.velY);
          if (spd > 10) {
            moving = true;
            this._idleTimer = 0;
            this._steerFacing(Math.atan2(this.velX, this.velY), 10.5, dt);
          }
        }
      } else {
        this._closeTimer = 0;
        if (excess > 2.5) {
          this._wakeIfSleeping();
          this._idleTimer = 0;
          const nx = toX / dist, ny = toY / dist;
          const curSpd = Math.hypot(this.velX, this.velY);
          const dotDir = curSpd > 1e-3 ? (this.velX * nx + this.velY * ny) / curSpd : 1.0;

          if (curSpd > 340 && dotDir < -0.25 && excess > 24) {
            skidding = true;
            skidIntensity = clamp((curSpd - 280) / 560, 0.3, 1.0);
            this._chaseTime = Math.max(0, this._chaseTime - dt * 4.0);
            const decel = 1 - Math.exp(-dt * 12.0);
            this.velX = lerp(this.velX, nx * 80, decel);
            this.velY = lerp(this.velY, ny * 80, decel);
          } else {
            this._chaseTime = Math.min(3.5, this._chaseTime + dt);
            const turboBoost = speedMode === 'turbo'
              ? 1.0 + 1.85 * smoothstep(0.32, 1.35, this._chaseTime) * smoothstep(95, 290, excess)
              : 1.0;
            const targetSpd = clamp(excess * 3.8 * turboBoost, 32, speedMode === 'turbo' ? 1150 : 480);
            const accel = 1 - Math.exp(-dt * (speedMode === 'turbo' ? 11.5 : 8.5));
            this.velX = lerp(this.velX, nx * targetSpd, accel);
            this.velY = lerp(this.velY, ny * targetSpd, accel);
          }

          this.posX = clamp(this.posX + this.velX * dt, bounds.minX, bounds.maxX);
          this.posY = clamp(this.posY + this.velY * dt, bounds.minY, bounds.maxY);

          const spd = Math.hypot(this.velX, this.velY);
          this._peakMoveSpeed = Math.max(this._peakMoveSpeed, spd);
          moving = spd > 14;
          if (speedMode === 'turbo') {
            if (!this._zoomingLatch && spd > 460 && excess > 110) this._zoomingLatch = true;
            if (this._zoomingLatch && (spd < 300 || excess < 48)) this._zoomingLatch = false;
            zooming = this._zoomingLatch && !skidding;
          }
          if (!skidding && spd > 12) {
            this._steerFacing(Math.atan2(this.velX, this.velY), zooming ? 16.0 : 12.0, dt);
          }
        } else {
          this._chaseTime = Math.max(0, this._chaseTime - dt * 3.5);
          this._zoomingLatch = false;
          const damp = Math.exp(-dt * 14.0);
          this.velX *= damp;
          this.velY *= damp;
          if (this._wasMoving && this._peakMoveSpeed > 180) {
            this._brakeTimer = this._brakeDur = 0.36;
            this._brakeStrength = clamp((this._peakMoveSpeed - 150) / 500, 0.35, 1.0);
          }
          this._peakMoveSpeed = 0;
          this._idleTimer += dt;
          if (cDist > 1.5 && this._sleepStage === 'awake') {
            const lookYaw = Math.atan2(toX, toY);
            this._steerFacing(lookYaw, 4.5, dt);
          }
        }
      }
      this._wasMoving = moving;
      if (!moving && this._dragHoldTimer <= 0) this._advanceSleep(dt, actionOn('rest'));
    } else if (behavior === BehaviorMode.FreeRoam) {
      this._dragHoldTimer = 0;
      this._roamCooldown = Math.max(0, this._roamCooldown - dt);
      const curTooClose = distToRawCur < 155;
      if (curTooClose && this._roamCooldown <= 0) {
        this._wakeIfSleeping();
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
          this._roamTimer = (this._roamStrollCount % (isSi ? 4 : 3) === 0)
            ? (isSi ? 10.5 : 14.0) + this._rand01() * 6.0
            : (isSi ? 1.15 : 2.2) + this._rand01() * (isSi ? 1.6 : 3.0);
          this._roamLookYaw = (this._rand01() - 0.5) * (isSi ? 1.85 : 1.4);
        }
      } else {
        this.velX *= Math.exp(-dt * 10);
        this.velY *= Math.exp(-dt * 10);
        this._idleTimer += dt;
        this._roamTimer -= dt;
        if (this._sleepStage === 'awake') this._steerFacing(this._roamLookYaw, 2.2, dt);
        this._advanceSleep(dt, actionOn('rest'));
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
    } else {

      this.velX = this.velY = 0;
      this._dragHoldTimer = 0;
      this._idleTimer += dt;
      if (nearPet && this._sleepStage === 'awake') {
        const lx = input.cursorX - this.posX, ly = input.cursorY - this.posY;
        this._steerFacing(clamp(Math.atan2(lx, Math.max(ly, 24)), -1.1, 1.1), 4.0, dt);
      }
      this._advanceSleep(dt, actionOn('rest'));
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
      if (this._demoTimer === 0) this._demoClip = null;
    }

    let clip = 'idle';
    let targetPose;
    const spd = Math.hypot(this.velX, this.velY);
    const speed01 = clamp(spd / 420, 0, 1);
    const paopaoPace = paopao === 'si' ? 1.14 : paopao === 'nian' ? 1.06 : 1.0;
    if (moving) {
      const wStep = dt * walkFreq(speed01) * paopaoPace;
      this._walkPhase = (this._walkPhase + wStep) % (TAU * 100);
      if (zooming) {
        this._runPhase = (this._runPhase + dt * (paopao === 'si' ? 17.4 : paopao === 'nian' ? 16.0 : 15.0)) % (TAU * 100);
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
      if (clip === 'happyHop') targetPose = evalHappyHop(animT, paopao);
      else if (clip === 'longStretch') targetPose = evalLongStretch(u, animT, paopao);
      else if (clip === 'nod') targetPose = evalNod(u, animT, paopao);
      else if (clip === 'shock') targetPose = evalShock(u, animT, paopao);
      else if (clip === 'run') targetPose = evalRun(animT, paopao);
      else if (clip === 'clickBounce') targetPose = evalClickBounce(u, animT, paopao);
      else if (clip === 'loading') targetPose = evalLoading(animT, paopao);
      else targetPose = evalIdle(animT, eyeOpen, paopao);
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
      targetPose = evalDrowsy(clamp(this._stageTimer / 2.4, 0, 1), animT);
    } else if (input.busy && actionOn('busy')) {
      clip = 'loading';
      targetPose = evalLoading(animT, paopao);
    } else {
      clip = 'idle';
      targetPose = evalIdle(animT, eyeOpen, paopao);
    }

    targetPose.yaw = this.facingYaw;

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

    const siBonus = paopao === 'si' ? 1.15 : 1.0;
    const windBack = clamp(fwdSpd / 520, -0.35, 0.72) + clamp(fwdAcc / 2600, -0.55, 0.55);
    const lateralFlare = clamp(-sideAcc / 2800 - sideSpd / 1100 + Math.abs(yawVel) * 0.048, -0.45, 0.60);
    const targetX = clamp((this.currentPose.charmSwingX || 0) + lateralFlare * siBonus, -0.82, 0.85);
    const targetZ = clamp((this.currentPose.charmSwingZ || 0) + windBack * siBonus, -0.78, 0.92);
    const targetTw = clamp((this.currentPose.charmTwist || 0) + yawVel * 0.052 + sideSpd / 1450, -0.68, 0.68);
    const targetBead = clamp((this.currentPose.beadJiggle || 0) + Math.max(0, -bounceVel * 0.015), -0.02, 0.068);

    const bankTarget = clamp(-yawVel * 0.026 - sideAcc / 16000, -0.14, 0.14);
    const accelLeanTarget = clamp(-fwdAcc / 18000, -0.09, 0.09);

    const sub = dt > 0.016 ? 2 : 1;
    const h = dt / sub;
    const kCharm = 76.0, dCharm = 7.6;
    for (let s = 0; s < sub; s++) {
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
    this.currentPose.charmSwingX = this._charmX;
    this.currentPose.charmSwingZ = this._charmZ;
    this.currentPose.charmTwist = this._charmTw;
    this.currentPose.beadJiggle = this._beadY;

    return {
      x: this.posX,
      y: this.posY,
      state: this.activeClip,
      pose: this.currentPose,
      sleeping: this._sleepStage === 'sleeping',
    };
  }
}
