import { PaopaoController, spineAxis } from './paopao_controller.js';
import { clamp, TAU } from './paopao_pose.js';

// Find a free place on the ring around the previous follower. Prefer the
// current bearing, but fold the line around obstacles and screen edges.
function slot(anchor, members, input, bounds, gap, ctrl, trailPoint) {
  let start = trailPoint ? Math.atan2(trailPoint.y - anchor.y, trailPoint.x - anchor.x)
    : ctrl ? Math.atan2(ctrl.posY - anchor.y, ctrl.posX - anchor.x)
    : Math.atan2(anchor.y - input.cursorY, anchor.x - input.cursorX);
  // Round a hairpin instead of steering straight through the preceding pet.
  if (ctrl && trailPoint) {
    const current = Math.atan2(ctrl.posY - anchor.y, ctrl.posX - anchor.x);
    const delta = Math.atan2(Math.sin(start - current), Math.cos(start - current));
    start = current + clamp(delta, -0.85, 0.85);
  }
  let best, score = Infinity;
  for (let k = 0; k < 24; k++) {
    const angle = start + TAU * k / 24;
    const x = clamp(anchor.x + gap * Math.cos(angle), bounds.minX, bounds.maxX);
    const y = clamp(anchor.y + gap * Math.sin(angle), bounds.minY, bounds.maxY);
    let cost = (1 - Math.cos(angle - start)) * gap * 0.15;
    for (const p of members) cost += Math.max(0, gap - Math.hypot(x - p.x, y - p.y));
    cost += Math.max(0, gap * 0.75 - Math.hypot(x - input.cursorX, y - input.cursorY));
    if (cost < score) { score = cost; best = { x, y }; }
    if (k === 0 && cost < 0.001) break;
  }
  return best;
}

// Sample by distance, so pauses and frame rate changes leave the line intact.
function trailSlots(trail, head, gap, count) {
  const last = trail.at(-1);
  if (!last || Math.hypot(head.x - last.x, head.y - last.y) >= gap / 24) {
    trail.push({ x: head.x, y: head.y });
  }
  const points = [];
  let from = head, remaining = gap;
  for (let i = trail.length - 1; i >= 0; i--) {
    const to = trail[i];
    const dx = to.x - from.x, dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    while (remaining <= length) {
      points.push({ x: from.x + dx * remaining / length, y: from.y + dy * remaining / length });
      if (points.length === count) {
        trail.splice(0, i);
        return points;
      }
      remaining += gap;
    }
    remaining -= length;
    from = to;
  }
  return points;
}

// Look ahead along the pointer's path before the leader reverses velocity.
function passingSide(head, next, input, bounds, gap) {
  const dx = input.cursorX - head.x, dy = input.cursorY - head.y;
  const length = Math.hypot(dx, dy);
  if (length < gap) return null;
  const ux = dx / length, uy = dy / length;
  const x = next.posX - head.x, y = next.posY - head.y;
  const ahead = x * ux + y * uy, lateral = y * ux - x * uy;
  if (ahead < 0 || ahead > length + gap || Math.abs(lateral) >= gap) return null;
  const room = sign => {
    const tx = head.x - sign * uy * gap, ty = head.y + sign * ux * gap;
    return Math.min(tx - bounds.minX, bounds.maxX - tx, ty - bounds.minY, bounds.maxY - ty);
  };
  let sign = lateral < 0 ? -1 : 1;
  if (room(sign) < 0 && room(-sign) > room(sign)) sign *= -1;
  return { x: head.x - sign * uy * gap, y: head.y + sign * ux * gap };
}

// Resolve the whole line together. Moving one follower out of a collision
// can close the gap on its other side, especially during a reversal.
export function capsuleDelta(dx, dy, a, b) {
  if (!a && !b) return { dx, dy };
  let best = Infinity, x = dx, y = dy;
  function closest(px, py, axis) {
    const t = clamp((px * axis.x + py * axis.y) / (axis.x ** 2 + axis.y ** 2), -1, 1);
    const rx = px - t * axis.x, ry = py - t * axis.y;
    const d = rx * rx + ry * ry;
    if (d < best) {
      best = d;
      x = rx;
      y = ry;
    }
  }
  if (a && b) {
    const det = Math.abs(a.x * b.y - b.x * a.y);
    if (det > 1e-8 && Math.abs(dx * b.y - dy * b.x) <= det &&
        Math.abs(dx * a.y - dy * a.x) <= det) return { dx: 0, dy: 0 };
    for (const sign of [-1, 1]) {
      closest(dx + sign * a.x, dy + sign * a.y, b);
      closest(dx + sign * b.x, dy + sign * b.y, a);
    }
  } else closest(dx, dy, a || b);
  return { dx: x, dy: y };
}

function separate(members, controllers, modes, head, bounds, gap, turn) {
  const roaming = modes.includes('roam');
  const axes = members.map((m, i) => m.paopao === 'longnian'
    ? spineAxis(controllers[i].facingYaw, gap / 0.72, m.pose.stretchAmt) : null);
  const radii = controllers.map((c, i) => {
    // Shu and Si have a larger projected body in preparePaopaoFrame.
    const large = ['shu', 'si'].includes(members[i].paopao);
    const radius = axes[i] ? gap / 0.72 * (0.19 + Math.abs(members[i].pose.spineBend) * 0.14)
      : gap * 0.5 * (roaming && large ? 0.345 / 0.32 : 1);
    return modes[i] === 'follow'
      ? radius + gap * turn * (0.145 + 0.035 * Math.abs(Math.sin(c.facingYaw)))
      : radius;
  });
  const follower = i => i > head && modes[i] === 'follow';
  const movable = i => modes[i] === 'roam' || follower(i);
  function push(i, nx, ny, distance) {
    const p = members[i], ctrl = controllers[i];
    ctrl.posX = p.x = clamp(p.x + nx * distance, bounds.minX, bounds.maxX);
    ctrl.posY = p.y = clamp(p.y + ny * distance, bounds.minY, bounds.maxY);
    if (distance < 0) return;
    const inward = Math.min(0, ctrl.velX * nx + ctrl.velY * ny);
    if (inward < 0 && modes[i] === 'roam') ctrl.avoidRoamContact(nx, ny, bounds, gap);
    ctrl.velX -= inward * nx;
    ctrl.velY -= inward * ny;
  }
  const elongated = axes.some(Boolean);
  for (let pass = 0; pass < (elongated ? 64 : roaming ? 40 : 16); pass++) {
    let clear = true;
    for (let i = members.length - 1; i > 0; i--) {
      let adjacent = follower(i);
      for (let j = i - 1; j >= 0; j--) {
        if (!movable(i) && !movable(j)) continue;
        const dx = members[i].x - members[j].x, dy = members[i].y - members[j].y;
        const centerDist = Math.hypot(dx, dy);
        // Limit how far a sharp bend can pull consecutive followers apart.
        const linked = adjacent && modes[j] === 'follow';
        if (linked) adjacent = false;
        // Reserve the last passes for clearance when constraints conflict.
        const clearance = radii[i] + radii[j];
        const pull = linked && pass < 12 && centerDist > gap * 1.65 + 0.1;
        const limit = pull ? gap * 1.65 : clearance;
        const delta = !pull && (axes[i] || axes[j]) ? capsuleDelta(dx, dy, axes[i], axes[j]) : null;
        const dist = delta ? Math.hypot(delta.dx, delta.dy) : centerDist;
        if (limit === clearance && dist >= clearance - 0.1) continue;
        clear = false;
        // Break symmetry after resizing several pets into the same corner.
        const angle = (i * 5 + j) * 2.4;
        const nx = dist > 1e-8 ? (delta?.dx ?? dx) / dist : Math.cos(angle);
        const ny = dist > 1e-8 ? (delta?.dy ?? dy) / dist : Math.sin(angle);
        const correction = (limit - dist) / (movable(i) && movable(j) ? 2 : 1);
        if (movable(i)) push(i, nx, ny, correction);
        if (movable(j)) push(j, -nx, -ny, correction);
      }
    }
    if (clear) break;
  }
  if (!roaming && !elongated) return;
  // A wall can block both corrections along the contact normal. Search for
  // the nearest clear direction only when the iterative solver is stuck.
  for (let i = 0; i < members.length; i++) {
    if (modes[i] !== 'roam' && !(elongated && follower(i))) continue;
    const p = members[i];
    const free = (x, y) => members.every((q, j) => {
      if (i === j) return true;
      const { dx, dy } = capsuleDelta(x - q.x, y - q.y, axes[i], axes[j]);
      return Math.hypot(dx, dy) >= radii[i] + radii[j] - 0.25;
    });
    if (free(p.x, p.y)) continue;
    search: for (let k = 1; k <= 24; k++) {
      for (let a = 0; a < 24; a++) {
        const nx = Math.cos(a * TAU / 24), ny = Math.sin(a * TAU / 24);
        const d = gap * k / 8;
        const x = clamp(p.x + nx * d, bounds.minX, bounds.maxX);
        const y = clamp(p.y + ny * d, bounds.minY, bounds.maxY);
        if (free(x, y)) {
          push(i, nx, ny, d);
          break search;
        }
      }
    }
  }
}

export function depthOrder(members) {
  return members.length < 2 ? members : [...members].sort((a, b) => a.y - b.y);
}

export class PaopaoTeam {
  constructor(leader) {
    this.controllers = [leader];
    this.listeners = new Map();
    this.ids = [];
    this.wave = null;
    this.bindController(leader, 0);
    this.modes = [];
    this.trail = [];
    this.turn = this.turnHold = 0;
    this.restAnchor = null;
    this.stillTime = 0;
    this.lastCursor = null;
  }

  _emit(event, data) {
    const listeners = this.listeners.get(event);
    if (listeners) for (const fn of listeners) fn(data);
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    const listeners = this.listeners.get(event);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  bindController(ctrl, slot) {
    for (const event of ['state', 'voice', 'hit']) {
      ctrl.on(event, data => {
        if (this.controllers[slot] !== ctrl) return;
        const listeners = this.listeners.get(event);
        if (listeners) for (const fn of listeners) fn({ ...data, slot, paopao: this.ids[slot] });
      });
    }
  }

  triggerDemo(clip, duration = 2.6, staggerSec = 0.08) {
    this.wave = { clip, duration, stagger: Math.max(0, staggerSec), next: 0, delay: 0 };
  }

  update(dt, input, cfg) {
    const wave = this.wave;
    if (wave) wave.delay -= dt;
    this.ids.length = cfg.teamCount;
    const members = [];
    const boxSize = cfg.boxSizePx || 204 * (cfg.sizePct ?? 100) / 100;
    const gap = boxSize * 0.72;
    let headIndex = -1;
    const slots = [];
    const obstacles = [];
    let points;
    this.controllers.length = this.modes.length = cfg.teamCount;
    const perchIndices = [];
    for (let i = 0; i < cfg.teamCount; i++) {
      const m = i && cfg.team[i].mode !== 'inherit' ? cfg.team[i].mode : cfg.behaviorMode;
      if (m === 'perch') perchIndices.push(i);
    }
    const ledge = input.ledge;
    const hasLedge = ledge && Number.isFinite(ledge.left) && Number.isFinite(ledge.right) && Number.isFinite(ledge.top)
      && ledge.right - ledge.left >= 80 && ledge.top >= 24 && ledge.top <= cfg.bounds.maxY;
    const perchSlots = new Map();
    let quiet = false;
    if (hasLedge && perchIndices.length) {
      const pad = Math.min((ledge.right - ledge.left) * 0.25, Math.max(28, boxSize * 0.24));
      const left = Math.max(ledge.left + pad, cfg.bounds.minX);
      const right = Math.min(ledge.right - pad, cfg.bounds.maxX);
      const span = right - left;
      const offsets = [];
      let previousRadius = 0;
      let packed = 0;
      for (const i of perchIndices) {
        const id = i ? cfg.team[i].paopao : cfg.paopao;
        const radius = id === 'longnian' ? boxSize * 0.19 + spineAxis(Math.PI / 2, boxSize).x
          : gap * (id === 'shu' || id === 'si' ? 0.5 : 0.46);
        const next = offsets.length ? packed + previousRadius + radius : 0;
        if (next > span) break;
        offsets.push(next);
        packed = next;
        previousRadius = radius;
      }
      const n = offsets.length;
      const center = (left + right) / 2;
      const extra = n > 1 ? Math.min(gap * 0.23, (span - packed) / n) : 0;
      const radius = n > 1 ? extra / 2 : span / 2;
      quiet = n > 1 && !wave && !cfg.offActions?.includes('rest');
      for (let k = 0; k < n; k++) {
        const i = perchIndices[k];
        const sleepX = center - packed / 2 + offsets[k];
        const homeX = sleepX + (k - (n - 1) / 2) * extra;
        const c = this.controllers[i];
        quiet &&= Boolean(c?._perchLedge) && !c._jumpDur && !c._demoTimer
          && Math.abs(c._perchLedge.top - ledge.top) <= 16
          && Math.abs((c._perchLedge.left + c._perchLedge.right) / 2 - homeX) <= 24
          && Math.hypot(input.cursorX - c.posX, input.cursorY - c.posY) > 155;
        perchSlots.set(i, {
          minX: homeX - radius, maxX: homeX + radius, homeX,
          grouped: n > 1, sleepX, index: k, count: n,
        });
      }
    }
    this.perchQuiet = quiet ? (this.perchQuiet || 0) + dt : 0;
    const gather = quiet && (this.perchQuiet >= 12 || [...perchSlots.keys()].some(i =>
      ['drowsy', 'lying', 'sleeping'].includes(this.controllers[i]._sleepStage)));
    for (let i = 0; i < cfg.teamCount; i++) {
      const pref = cfg.team[i];
      const paopao = i ? pref.paopao : cfg.paopao;
      this.ids[i] = paopao;
      const requested = i && pref.mode !== 'inherit' ? pref.mode : cfg.behaviorMode;
      const mode = requested === 'perch' && !perchSlots.has(i) ? 'roam' : requested;
      let ctrl = this.controllers[i];
      const anchor = members.at(-1);
      if (!ctrl) {
        const pos = slot(anchor, members, input, cfg.bounds, gap);
        ctrl = this.controllers[i] = new PaopaoController(pos.x, pos.y, i);
        this.bindController(ctrl, i);
      }
      if (mode !== this.modes[i]) {
        this.restAnchor = null;
        ctrl.onBehaviorModeChanged(mode, cfg.bounds);
        this.modes[i] = mode;
      }
      const follows = mode === 'follow';
      let teamTarget;
      if (follows && slots.length) {
        // Wait for a second follower so the single-pet path needs no history.
        points ??= trailSlots(this.trail, slots[0], gap, cfg.teamCount - headIndex - 1);
        const side = slots.length === 1 && passingSide(slots[0], ctrl, input, cfg.bounds, gap);
        if (slots.length === 1) {
          this.turnHold = side ? 0.65 : Math.max(0, this.turnHold - dt);
          const active = this.turnHold > 0;
          this.turn += (Number(active) - this.turn) * (1 - Math.exp(-dt * (active ? 22 : 6)));
        }
        // A folded trail can request an occupied slot forever. Once the
        // leader rests, keep the collision-resolved formation instead.
        if (this.stillTime > 0.85 && this.turn < 0.04) {
          teamTarget = { x: ctrl.posX, y: ctrl.posY };
          ctrl.velX = ctrl.velY = 0;
        } else teamTarget = slot(slots.at(-1), obstacles, input, cfg.bounds, gap, ctrl, side || points[slots.length - 1]);
        slots.push(teamTarget);
      }
      if (wave && wave.next === i && wave.delay <= 1e-9) {
        ctrl.triggerDemo(wave.clip, wave.duration, Math.max(0, dt + wave.delay));
        wave.next++;
        wave.delay += wave.stagger;
      }
      const out = ctrl.update(dt, input, {
        ...cfg, paopao, behaviorMode: mode, action: pref.action, teamTarget, perchSlot: perchSlots.get(i), perchGather: gather, perchQuiet: quiet,
      });
      if (follows && !slots.length) {
        headIndex = i;
        if (this.headIndex !== i) this.trail.length = 0;
        const rest = this.restAnchor;
        if (!rest || rest.gap !== gap || rest.count !== cfg.teamCount ||
            Math.hypot(out.x - rest.x, out.y - rest.y) > 0.75) {
          this.restAnchor = { x: out.x, y: out.y, gap, count: cfg.teamCount };
          this.stillTime = 0;
        } else this.stillTime += dt;
        slots.push(out);
      }
      if (!teamTarget && i && follows && members.some(p => Math.hypot(p.x - out.x, p.y - out.y) < gap * 0.86)) {
        const free = slot(anchor, members, input, cfg.bounds, gap, ctrl);
        const blend = 1 - Math.exp(-dt * 14);
        ctrl.posX = out.x += (free.x - out.x) * blend;
        ctrl.posY = out.y += (free.y - out.y) * blend;
      }
      obstacles.push(teamTarget ?? out);
      members.push({ ...out, paopao, slot: i });
    }
    if (members.length > 1 && (slots.length > 1 || this.modes.includes('roam'))) {
      separate(members, this.controllers, this.modes, headIndex, cfg.bounds, gap, slots.length > 1 ? this.turn : 0);
    }
    this._updateSocial(input, cfg, members, gap);
    this._updateCuddlePile(input, cfg, members, gap);
    this.lastCursor = { x: input.cursorX, y: input.cursorY };
    if (wave && wave.next >= cfg.teamCount && this.wave === wave) this.wave = null;
    this.headIndex = headIndex;
    if (slots.length < 2) {
      this.trail.length = 0;
      this.turn = this.turnHold = 0;
    }
    return members;
  }

  _updateSocial(input, cfg, members, gap) {
    if (this.wave) return;
    const off = cfg.offActions || [];
    if (off.includes('social')) return;
    const cursorMoved = this.lastCursor && Math.hypot(input.cursorX - this.lastCursor.x, input.cursorY - this.lastCursor.y) > 8;
    const cursorActive = cursorMoved || input.leftClicked || input.rightClicked || input.middleClicked || Math.abs(input.scrollDelta || 0) > 0.02;
    if (cursorActive) return;

    const range = 1.45 * gap;
    const autoMode = (i) => (this.modes[i] === 'roam' || this.modes[i] === 'stationary' || this.modes[i] === 'perch')
      && (cfg.team[i]?.action || 'auto') === 'auto';
    const farFromCursor = (m) => Math.hypot(m.x - input.cursorX, m.y - input.cursorY) > 155;
    const used = new Set();

    const triggerPair = (a, b, kindA, kindB, yawA, yawB) => {
      const ca = this.controllers[a], cb = this.controllers[b];
      ca.startSocial(kindA, 2.4, yawA);
      if (kindB) cb.startSocial(kindB, 2.4, yawB);
      else cb._socialCooldown = 18;
      used.add(a);
      used.add(b);
      this._emit('social', {
        slot: a, paopao: members[a].paopao, kind: kindA,
        partnerSlot: b, partnerPaopao: members[b].paopao,
        x: members[a].x, y: members[a].y,
      });
    };

    for (let i = 0; i < members.length; i++) {
      if (used.has(i) || !autoMode(i) || !farFromCursor(members[i])) continue;
      for (let j = i + 1; j < members.length; j++) {
        if (used.has(j) || !autoMode(j) || !farFromCursor(members[j])) continue;
        const dx = members[j].x - members[i].x, dy = members[j].y - members[i].y;
        if (Math.hypot(dx, dy) >= range) continue;
        const ci = this.controllers[i], cj = this.controllers[j];
        const pi = members[i].paopao, pj = members[j].paopao;
        const yawIJ = Math.atan2(dx, dy), yawJI = Math.atan2(-dx, -dy);

        const sleepy = (c) => c._sleepStage === 'drowsy' || c._sleepStage === 'lying' || c._sleepStage === 'sleeping';
        if (pi === 'shu' && ci.isSocialReady(this.modes[i]) && ci._sleepStage === 'awake' && sleepy(cj) && cj._socialCooldown <= 0) {
          triggerPair(i, j, 'shuCare', null, yawIJ, null);
          break;
        }
        if (pj === 'shu' && cj.isSocialReady(this.modes[j]) && cj._sleepStage === 'awake' && sleepy(ci) && ci._socialCooldown <= 0) {
          triggerPair(j, i, 'shuCare', null, yawJI, null);
          break;
        }
        if (!ci.isSocialReady(this.modes[i]) || !cj.isSocialReady(this.modes[j])) continue;
        if (ci._sleepStage !== 'awake' || cj._sleepStage !== 'awake') continue;

        const isNian = (p) => p === 'nian' || p === 'longnian';
        if (isNian(pi) && pj === 'dusk') {
          triggerPair(i, j, 'nianTease', 'duskShy', yawIJ, yawJI + 0.55);
          break;
        }
        if (isNian(pj) && pi === 'dusk') {
          triggerPair(j, i, 'nianTease', 'duskShy', yawJI, yawIJ + 0.55);
          break;
        }
        if (pi === 'si' && pj !== 'si') {
          triggerPair(i, j, 'siGreet', 'siblingNod', yawIJ, yawJI);
          break;
        }
        if (pj === 'si' && pi !== 'si') {
          triggerPair(j, i, 'siGreet', 'siblingNod', yawJI, yawIJ);
          break;
        }
      }
    }

    for (let i = 0; i < members.length; i++) {
      if (used.has(i) || !autoMode(i) || !farFromCursor(members[i])) continue;
      const p = members[i].paopao;
      if (p !== 'ling' && p !== 'wang') continue;
      const c = this.controllers[i];
      if (!c.isSocialReady(this.modes[i]) || c._sleepStage !== 'awake' || c._idleTimer < 2.2) continue;
      const hasNeighbor = members.some((m, j) => j !== i && Math.hypot(m.x - members[i].x, m.y - members[i].y) < range);
      if (hasNeighbor) continue;
      const kind = p === 'ling' ? 'lingSip' : 'wangPonder';
      c.startSocial(kind, 2.4, null);
      this._emit('social', { slot: i, paopao: p, kind, x: members[i].x, y: members[i].y });
    }
  }

  _updateCuddlePile(input, cfg, members, gap) {
    if (members.length < 2 || !this.modes.includes('roam')) return;
    if ((cfg.offActions || []).includes('rest')) return;
    const isSleepy = (c) => c._sleepStage === 'drowsy' || c._sleepStage === 'lying' || c._sleepStage === 'sleeping';
    const anchors = [];
    for (let i = 0; i < members.length; i++) {
      if (this.modes[i] !== 'roam') continue;
      if (isSleepy(this.controllers[i]) && Math.hypot(members[i].x - input.cursorX, members[i].y - input.cursorY) > 175) {
        anchors.push(i);
      }
    }
    if (!anchors.length) {
      for (const c of this.controllers) c._cuddleTarget = null;
      return;
    }
    anchors.sort((a, b) => (members[b].paopao === 'longnian' ? 1 : 0) - (members[a].paopao === 'longnian' ? 1 : 0));

    const axes = members.map((m, i) => m.paopao === 'longnian'
      ? spineAxis(this.controllers[i].facingYaw, gap / 0.72, m.pose.stretchAmt) : null);
    const radii = members.map((m, i) => {
      const large = ['shu', 'si'].includes(m.paopao);
      return axes[i] ? gap / 0.72 * (0.19 + Math.abs(m.pose.spineBend) * 0.14)
        : gap * 0.5 * (large ? 0.345 / 0.32 : 1);
    });
    const bounds = cfg.bounds;

    for (let i = 0; i < members.length; i++) {
      if (this.modes[i] !== 'roam') continue;
      const c = this.controllers[i];
      if (c._cuddleTarget || c._socialTimer > 0 || c._demoTimer > 0) continue;
      if (c._sleepStage === 'lying' || c._sleepStage === 'sleeping') continue;
      if (c._roamState !== 'pause' || (c._idleTimer < 2.8 && c._sleepStage !== 'drowsy')) continue;
      if (Math.hypot(members[i].x - input.cursorX, members[i].y - input.cursorY) <= 175) continue;

      const anchorIdx = anchors.find(a => a !== i && Math.hypot(members[a].x - members[i].x, members[a].y - members[i].y) < gap * 5.5);
      if (anchorIdx == null) continue;
      const anchor = members[anchorIdx];
      const dToAnchor = Math.hypot(anchor.x - members[i].x, anchor.y - members[i].y);
      const minSpacing = radii[anchorIdx] + radii[i] + 8;
      if (dToAnchor <= minSpacing + 18) continue;

      const candidates = [];
      const aAxis = axes[anchorIdx];
      if (aAxis) {
        const len = Math.hypot(aAxis.x, aAxis.y) || 1;
        const nx = -aAxis.y / len, ny = aAxis.x / len;
        for (const side of [-1, 1]) {
          for (const along of [0, -0.55, 0.55]) {
            candidates.push({
              x: clamp(anchor.x + aAxis.x * along + nx * side * (minSpacing + 4), bounds.minX, bounds.maxX),
              y: clamp(anchor.y + aAxis.y * along + ny * side * (minSpacing + 4), bounds.minY, bounds.maxY),
            });
          }
        }
      } else {
        for (let k = 0; k < 12; k++) {
          const ang = TAU * k / 12;
          candidates.push({
            x: clamp(anchor.x + Math.cos(ang) * (minSpacing + 4), bounds.minX, bounds.maxX),
            y: clamp(anchor.y + Math.sin(ang) * (minSpacing + 4), bounds.minY, bounds.maxY),
          });
        }
      }

      let best = null, bestDist = Infinity;
      for (const pt of candidates) {
        if (Math.hypot(pt.x - input.cursorX, pt.y - input.cursorY) < 175) continue;
        const clear = members.every((q, j) => {
          if (j === i) return true;
          const { dx, dy } = capsuleDelta(pt.x - q.x, pt.y - q.y, axes[i], axes[j]);
          return Math.hypot(dx, dy) >= radii[i] + radii[j] + 2;
        });
        if (!clear) continue;
        const dist = Math.hypot(pt.x - members[i].x, pt.y - members[i].y);
        if (dist < bestDist) {
          bestDist = dist;
          best = { x: pt.x, y: pt.y, yaw: Math.atan2(anchor.x - pt.x, anchor.y - pt.y) };
        }
      }
      if (best) c.setCuddleTarget(best);
    }
  }
}
