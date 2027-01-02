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
    const gap = (cfg.boxSizePx || 204 * (cfg.sizePct ?? 100) / 100) * 0.72;
    let headIndex = -1;
    const slots = [];
    const obstacles = [];
    let points;
    this.controllers.length = this.modes.length = cfg.teamCount;
    for (let i = 0; i < cfg.teamCount; i++) {
      const pref = cfg.team[i];
      const paopao = i ? pref.paopao : cfg.paopao;
      this.ids[i] = paopao;
      const mode = i && pref.mode !== 'inherit' ? pref.mode : cfg.behaviorMode;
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
        ...cfg, paopao, behaviorMode: mode, action: pref.action, teamTarget,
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
    if (wave && wave.next >= cfg.teamCount && this.wave === wave) this.wave = null;
    this.headIndex = headIndex;
    if (slots.length < 2) {
      this.trail.length = 0;
      this.turn = this.turnHold = 0;
    }
    return members;
  }
}
