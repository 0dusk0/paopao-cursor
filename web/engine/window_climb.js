import { PI, clamp, lerp, smoothstep } from './paopao_pose.js';

export function planClimb(ledge, slot, bounds, size, startX, long) {
  if (!Number.isFinite(ledge.bottom)) return null;
  const rise = Math.min(ledge.bottom - ledge.top, bounds.maxY - ledge.top, size * 1.65);
  if (rise < Math.max(48, size * 0.36)) return null;
  const offset = size * (long ? 0.36 : 0.21);
  const left = ledge.left - offset >= bounds.minX;
  const right = ledge.right + offset <= bounds.maxX;
  if (!left && !right) return null;
  const { index = 0, count = 1 } = slot || {};
  const split = count === 1 ? Number(startX <= (ledge.left + ledge.right) / 2) : Math.ceil(count / 2);
  const side = left && (!right || index < split) ? -1 : 1;
  const rank = side < 0 ? (right ? split : count) - index - 1 : index - (left ? split : 0);
  const steps = clamp(Math.round(rise / (size * 0.24)), 3, 8);
  const approach = 0.42;
  const ascent = steps * 0.19;
  const delay = rank * (ascent + 0.22);
  return { side, offset, rise, steps, delay, approach, ascent, duration: delay + approach + ascent + 0.46 };
}

export function climbFrame(plan, elapsed, start, end, ledge) {
  const { side, offset, rise, steps, delay, approach, ascent } = plan;
  const t = elapsed - delay;
  const x = (side < 0 ? ledge.left : ledge.right) + side * offset;
  const y = end.y + rise;
  if (t < approach) {
    const u = clamp(t / approach, 0, 1);
    const f = smoothstep(0, 1, u);
    return { x: lerp(start.x, x, f), y: lerp(start.y, y, f), bounce: 0.22 * Math.sin(u * PI) };
  }
  if (t < approach + ascent) {
    const progress = (t - approach) * steps / ascent;
    const step = Math.floor(progress);
    const phase = progress - step;
    const lift = smoothstep(0.12, 0.88, phase);
    return {
      x: x - side * offset * 0.10 * Math.sin(PI * phase),
      y: end.y + rise * (1 - (step + lift) / steps),
      bounce: 0, grip: Math.sin(progress * PI), side,
    };
  }
  const u = clamp((t - approach - ascent) / 0.46, 0, 1);
  return { x: lerp(x, end.x, smoothstep(0, 1, u)), y: end.y, bounce: 0.32 * Math.sin(u * PI) };
}

export function climbPose(pose, { side, grip }) {
  pose.pitch = -0.32;
  pose.roll = side * (0.19 + 0.07 * grip);
  pose.squashY = 1 + 0.055 * Math.abs(grip);
  pose.footFL = [0, 0.10 + 0.08 * grip, 0.08];
  pose.footFR = [0, 0.10 - 0.08 * grip, 0.08];
  pose.footBL = [0, 0.04 - 0.04 * grip, 0.02];
  pose.footBR = [0, 0.04 + 0.04 * grip, 0.02];
  pose.tailWag = grip * 0.24;
}
