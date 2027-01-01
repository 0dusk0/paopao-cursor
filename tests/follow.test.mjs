import test from 'node:test';
import assert from 'node:assert/strict';
import { PaopaoController } from '../web/engine/paopao_controller.js';

function simulate(ctrl, hz, seconds, cursor, cfg = {}) {
  const frames = [];
  for (let i = 0; i < hz * seconds; i++) {
    const input = typeof cursor === 'function' ? cursor(i / hz) : cursor;
    frames.push(ctrl.update(1 / hz, input, cfg));
  }
  return frames;
}

test('follow settles to the requested distance from either side at different frame rates', () => {
  for (const hz of [30, 60, 120]) {
    for (const distance of [56, 120, 340]) {
      for (const start of [160, 870]) {
        const cursor = { cursorX: 900, cursorY: 350 };
        const frames = simulate(new PaopaoController(start, 350), hz, 3, cursor, { followDistPx: distance });
        for (const { x, y, state } of frames.slice(-hz / 2)) {
          assert.ok(Math.abs(900 - x - distance) < 1);
          assert.equal(y, 350);
          assert.equal(state, 'idle');
        }
      }
    }
  }
});

test('a slow, integer-pixel cursor does not repeatedly interrupt walking', () => {
  for (const hz of [30, 60, 120]) {
    const frames = simulate(new PaopaoController(400, 350), hz, 4,
      t => ({ cursorX: 600 + Math.round(t * 12), cursorY: 350 }));
    for (let i = hz * 2; i < frames.length; i++) {
      assert.equal(frames[i].state, 'walk');
      const dx = frames[i].x - frames[i - 1].x;
      assert.ok(dx > 0 && dx < 16 / hz);
    }
  }
});

test('upward follow leaves room for the head and scales with CSS size', () => {
  const cursor = { cursorX: 500, cursorY: 200 };
  for (const [boxSizePx, minGap] of [[82, 55], [204, 100], [408, 200]]) {
    const out = simulate(new PaopaoController(500, 600), 60, 3, cursor, { boxSizePx }).at(-1);
    assert.ok(out.y - cursor.cursorY >= minGap && out.y - cursor.cursorY < minGap + 12);
  }
});

test('dragging suppresses retreat and a blocked edge does not keep walking', () => {
  const ctrl = new PaopaoController(400, 350);
  const cursor = { cursorX: 400, cursorY: 350 };
  const held = simulate(ctrl, 60, 1, { ...cursor, leftDown: true });
  assert.ok(held.every(f => f.x === 400 && f.y === 350));
  const out = simulate(ctrl, 60, 2, cursor).at(-1);
  assert.ok(Math.hypot(out.x - 400, out.y - 350) > 54);
  const edge = simulate(ctrl, 60, 3, { cursorX: 0, cursorY: 0 }).at(-1);
  assert.ok(Math.hypot(edge.x - 80, edge.y - 110) < 1e-6);
  assert.equal(edge.state, 'idle');
});
