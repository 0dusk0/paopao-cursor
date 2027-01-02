import { TAU } from './paopao_pose.js';

export const directions = 8;
export const walkFrames = 12;
export const idleFrames = 6;
export const frameSize = 208;

export function warmupCell(pose, state, phase) {
  const yaw = pose.yaw + (pose.swayYaw || 0);
  const direction = Math.round(yaw * directions / TAU);
  const row = (direction % directions + directions) % directions;
  const moving = state === 'walk' || state === 'run' || state === 'skidBrake';
  const cycle = moving && Number.isFinite(phase) ? phase / TAU : (pose.fxPhase || 0) / (moving ? 0.65 : 2.4);
  const frame = Math.floor((cycle - Math.floor(cycle)) * (moving ? walkFrames : idleFrames));
  return { row, column: moving ? frame : walkFrames + frame };
}
