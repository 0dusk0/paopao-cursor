import test from 'node:test';
import assert from 'node:assert/strict';
import { restPose } from '../web/engine/paopao_pose.js';
import { PaopaoRig } from '../web/engine/paopao_rig.js';

test('ground shadow follows camera elevation, perspective and heading', () => {
  function shadow(yaw, cameraElevDeg, camDist) {
    const pose = restPose();
    pose.yaw = yaw;
    pose.bounceY = 1; // Separate the silhouette from the ground.
    const pixels = new Uint8ClampedArray(200 * 200 * 4);
    PaopaoRig.renderToRGBA(pose, { width: 200, height: 200, cameraElevDeg, camDist,
      groundShadow: true, bgClearOpaque: false }, pixels);
    return (x, y) => pixels[((138 + y) * 200 + 100 + x) * 4 + 3];
  }
  const front = shadow(0, 25, 5.8);
  const side = shadow(Math.PI / 2, 25, 5.8);
  assert.ok(side(24, 0) > front(24, 0));
  assert.ok(front(0, 8) > shadow(0, 10, 5.8)(0, 8));
  assert.ok(shadow(0, 25, 3)(0, 9) > shadow(0, 25, 40)(0, 9));
});
