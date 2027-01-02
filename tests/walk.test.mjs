import test from 'node:test';
import assert from 'node:assert/strict';
import { PAOPAO_LIST } from '../web/engine/paopao_catalog.js';
import { CLIPS, evalWalkPhase } from '../web/engine/paopao_clips.js';
import { preparePaopaoFrame } from '../web/engine/paopao_frame.js';
import { restPose, TAU } from '../web/engine/paopao_pose.js';

// With zero camera elevation, camera Y is world height.
function sole(frame, i) {
  const c = frame.footC[i], r = frame.footR[i];
  const up = frame.localToCam.map((axis, j) => axis[1] * (j === 1 ? frame.sqY : frame.stXZ));
  const center = frame.rootOffsetCam[1] + c.reduce((y, x, j) => y + up[j] * x, 0);
  return center - Math.hypot(...r.map((x, j) => up[j] * x));
}

for (const paopao of PAOPAO_LIST) {
  test(paopao + ' swings diagonal pairs forward and keeps supporting soles grounded', () => {
    const opts = { paopao, cameraElevDeg: 0 };
    const rest = preparePaopaoFrame(restPose(), opts);
    for (const speed of [0, 0.5, 1]) {
      let previous;
      for (let k = 0; k <= 64; k++) {
        const pose = evalWalkPhase(TAU * k / 64, 0, speed, 1, paopao);
        pose.yaw = 1.2;
        pose.roll += 0.06;
        pose.pitch -= 0.04;
        const frame = preparePaopaoFrame(pose, opts);
        const feet = [pose.footFL, pose.footFR, pose.footBL, pose.footBR];
        for (const [i, foot] of feet.entries()) {
          const swing = (i === 0 || i === 3) === (k <= 32);
          if (previous) assert.ok((foot[2] - previous[i][2]) * (swing ? 1 : -1) > 0);
          const lift = sole(frame, i) - sole(rest, i);
          if (swing && k % 32) assert.ok(lift > 0);
          else assert.ok(Math.abs(lift) < 1e-8);
        }
        for (const i of [0, 1]) {
          const gap = frame.footC[i][2] - frame.footC[i + 2][2];
          assert.ok(gap > frame.footR[i][2] + frame.footR[i + 2][2]);
        }
        previous = feet;
      }
    }
  });
}

test('braking and settling keep all four soles at their resting heights', () => {
  for (const paopao of PAOPAO_LIST) {
    const opts = { paopao, cameraElevDeg: 0 };
    const rest = preparePaopaoFrame(restPose(), opts);
    for (const clip of [CLIPS.skidBrake, CLIPS.brakeSettle]) {
      for (let k = 0; k <= clip.frames; k++) {
        const pose = clip.pose(k / clip.frames, paopao);
        pose.roll += 0.08;
        const frame = preparePaopaoFrame(pose, opts);
        for (let i = 0; i < 4; i++) assert.ok(Math.abs(sole(frame, i) - sole(rest, i)) < 1e-8);
      }
    }
  }
});

test('run and hop previews close the pose loop with a smooth landing', () => {
  for (const paopao of PAOPAO_LIST) {
    for (const clip of [CLIPS.run, CLIPS.happyHop]) {
      const start = clip.pose(0, paopao), end = clip.pose(1, paopao);
      for (const key of Object.keys(start)) {
        if (key === 'fxPhase') continue;
        const a = [start[key]].flat(), b = [end[key]].flat();
        assert.ok(a.every((x, i) => Math.abs(x - b[i]) < 1e-9), paopao + '/' + key);
      }
      assert.ok(Math.abs(clip.pose(1e-5, paopao).bounceY - start.bounceY) < 1e-7);
    }
  }
});
