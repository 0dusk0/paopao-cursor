import test from 'node:test';
import assert from 'node:assert/strict';
import { supportsDesktopShader } from '../web/engine/paopao_rig_gl.js';

test('Windows accepts hardware renderers and rejects software adapters', () => {
  const gl = name => ({
    getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }),
    getParameter: () => name,
  });
  assert.equal(supportsDesktopShader(gl('ANGLE (NVIDIA, Vulkan 1.4, NVIDIA)')), true);
  assert.equal(supportsDesktopShader(gl('ANGLE (AMD, Vulkan 1.3, Radeon)')), true);
  for (const driver of ['Vulkan SwiftShader', 'Vulkan llvmpipe', 'WARP', '']) {
    assert.equal(supportsDesktopShader(gl(driver)), false);
  }
  assert.equal(supportsDesktopShader({ getExtension: () => null }), false);
});
