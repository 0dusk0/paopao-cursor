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
