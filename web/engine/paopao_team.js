import { PaopaoController } from './paopao_controller.js';
import { clamp, TAU } from './paopao_pose.js';

// Find a free place on the ring around the previous follower. Prefer the
// current bearing, but fold the line around obstacles and screen edges.
function slot(anchor, members, input, bounds, gap, ctrl) {
  const start = ctrl ? Math.atan2(ctrl.posY - anchor.y, ctrl.posX - anchor.x)
    : Math.atan2(anchor.y - input.cursorY, anchor.x - input.cursorX);
  let best, score = Infinity;
  for (let k = 0; k < 24; k++) {
    const angle = start + TAU * k / 24;
    const x = clamp(anchor.x + gap * Math.cos(angle), bounds.minX, bounds.maxX);
    const y = clamp(anchor.y + gap * Math.sin(angle), bounds.minY, bounds.maxY);
    let cost = (1 - Math.cos(angle - start)) * gap * 0.15;
    for (const p of members) cost += Math.max(0, gap - Math.hypot(x - p.x, y - p.y));
    cost += Math.max(0, gap * 0.75 - Math.hypot(x - input.cursorX, y - input.cursorY));
    if (cost < score) { score = cost; best = { x, y }; }
    if (score < 0.001) break;
  }
  return best;
}

export class PaopaoTeam {
  constructor(leader) {
    this.controllers = [leader];
    this.modes = [];
  }

  update(dt, input, cfg) {
    const members = [];
    const gap = cfg.boxSizePx * 0.65;
    this.controllers.length = this.modes.length = cfg.teamCount;
    for (let i = 0; i < cfg.teamCount; i++) {
      const pref = cfg.team[i];
      const paopao = i ? pref.paopao : cfg.paopao;
      const mode = i && pref.mode !== 'inherit' ? pref.mode : cfg.behaviorMode;
      let ctrl = this.controllers[i];
      const anchor = members.at(-1);
      if (!ctrl) {
        const pos = slot(anchor, members, input, cfg.bounds, gap);
        ctrl = this.controllers[i] = new PaopaoController(pos.x, pos.y, i);
      }
      if (mode !== this.modes[i]) {
        ctrl.onBehaviorModeChanged(mode, cfg.bounds);
        this.modes[i] = mode;
      }
      // Only chain consecutive followers. An independently roaming or parked
      // teammate should not divert the next follower away from the pointer.
      const chain = i && mode === 'follow' && this.modes[i - 1] === 'follow';
      const target = chain ? { ...input, cursorX: anchor.x, cursorY: anchor.y } : input;
      const out = ctrl.update(dt, target, {
        ...cfg, paopao, behaviorMode: mode, action: pref.action,
        followDistPx: chain ? gap : cfg.followDistPx,
      });
      if (i && mode !== 'stationary' && members.some(p => Math.hypot(p.x - out.x, p.y - out.y) < gap * 0.86)) {
        const free = slot(anchor, members, input, cfg.bounds, gap, ctrl);
        const blend = 1 - Math.exp(-dt * 14);
        ctrl.posX = out.x += (free.x - out.x) * blend;
        ctrl.posY = out.y += (free.y - out.y) * blend;
      }
      members.push({ ...out, paopao });
    }
    return members;
  }
}
