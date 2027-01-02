import test from 'node:test';
import assert from 'node:assert/strict';
import { updatePointerPosition } from '../web/app/pointer_position.js';

test('virtual desktop coordinates follow WebView resizing without new mouse input', () => {
  const p = { x: -960, y: 120, originX: -1920, originY: -240, width: 4800, height: 1800 };
  const input = { scrollDelta: 0 };
  updatePointerPosition(input, p, { innerWidth: 4800, innerHeight: 1800 });
  assert.deepEqual(input, { cursorX: 960, cursorY: 360, scrollDelta: 0 });
  updatePointerPosition(input, p, { innerWidth: 3200, innerHeight: 1200, devicePixelRatio: 1.5 });
  assert.deepEqual(input, { cursorX: 640, cursorY: 240, scrollDelta: 0 });
});

test('without screen bounds use the pointer backend scale before the viewport scale', () => {
  const input = {};
  updatePointerPosition(input, { x: 100, y: 60, dpr: 1.25 }, { devicePixelRatio: 2 });
  assert.deepEqual(input, { cursorX: 80, cursorY: 48 });
});

test('Retina and external displays share logical points across a negative origin', () => {
  const desktop = { originX: -1440, originY: -120, width: 3360, height: 1200 };
  const input = {};
  for (const devicePixelRatio of [1, 2]) {
    for (const x of [-1440, -1, 0, 1919]) {
      updatePointerPosition(input, { ...desktop, x, y: 200, dpr: 1 },
        { innerWidth: 3360, innerHeight: 1200, devicePixelRatio });
      assert.equal(input.cursorX, x + 1440);
      assert.equal(input.cursorY, 320);
    }
  }
});

test('window ledge coordinates project with negative virtual desktop origins', () => {
  const input = {};
  updatePointerPosition(
    input,
    { x: -500, y: 300, originX: -1920, originY: -120, width: 3840, height: 1200, ledge: [-1200, -400, 180] },
    { innerWidth: 3840, innerHeight: 1200 }
  );
  assert.deepEqual(input.ledge, { left: 720, right: 1520, top: 300 });
  updatePointerPosition(
    input,
    { x: -500, y: 300, originX: -1920, originY: -120, width: 3840, height: 1200 },
    { innerWidth: 3840, innerHeight: 1200 }
  );
  assert.equal(input.ledge, null);
});

test('window bottom projects with multi-monitor offset and fractional scale', () => {
  const input = {};
  updatePointerPosition(input, { x: 0, y: 0, originX: -1800, originY: -300, width: 3600, height: 1500,
    ledge: [-1500, -600, -60, 540] }, { innerWidth: 2400, innerHeight: 1000 });
  assert.deepEqual(input.ledge, { left: 200, right: 800, top: 160, bottom: 560 });
});
