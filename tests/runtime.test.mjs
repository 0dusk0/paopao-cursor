import { ClickMark } from '../web/engine/click_mark.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createFrameGate } from '../web/app/frame_gate.js';
import { PaopaoRig } from '../web/engine/paopao_rig.js';
import { PaopaoController } from '../web/engine/paopao_controller.js';

test('frame budgets across refresh rates, pause and cap changes', () => {
  for (const hz of [60, 75, 90, 120, 144, 165, 240]) {
    for (const cap of [30, 60, 120]) {
      const render = createFrameGate();
      let count = 0;
      for (let i = 0; i < 10 * hz; i++) count += Number(render(i * 1000 / hz, cap));
      assert.equal(count, 10 * Math.min(cap, hz), hz + '/' + cap);
      assert.ok(render(20000, cap));
      assert.ok(!render(20001, cap));
      assert.ok(render(20002, cap === 30 ? 60 : 30));
    }
  }
});

test('browser event and invalid snapshots preserve settings, valid updates still propagate', async () => {
  const channels = [];
  globalThis.BroadcastChannel = class extends EventTarget {
    constructor() { super(); channels.push(this); }
    postMessage(data) {
      for (const target of channels) if (target !== this) {
        const msg = new MessageEvent('message', { data: structuredClone(data) });
        target.onmessage(msg);
        target.dispatchEvent(msg);
      }
    }
  };
  globalThis.localStorage = { getItem: () => '{}', setItem() {} };
  const a = (await import('../web/app/settings_store.js?a')).createSettingsStore();
  const b = (await import('../web/app/settings_store.js?b')).createSettingsStore();
  a.set({ paopao: 'shu', behaviorMode: 'stationary', customColors: { shu: { coat: '#aa55aa' } } });
  const before = structuredClone(a.now);
  let received = 0;
  const off = await b.listen('dock', p => { assert.equal(p.corner, 'br'); received++; });
  await a.emit('dock', { corner: 'br' });
  off();
  await a.emit('dock', { corner: 'br' });
  channels[0].postMessage({ now: {} });
  assert.equal(received, 1);
  assert.deepEqual(b.now, before);
});

test('first input restores saved dock, fullscreen, overview and pause release cursor', async t => {
  const handlers = {}, flags = [];
  const cfg = { enabled: true, paopao: 'shu', behaviorMode: 'stationary',
    stationaryPos: { x: 1830, y: 980 }, mark: 'dot' };
  globalThis.localStorage = { getItem: () => JSON.stringify(cfg), setItem() {} };
  globalThis.window = { innerWidth: 1920, innerHeight: 1080,
    addEventListener(k, f) { handlers[k] = f; }, __TAURI__: {
    event: { async listen(k, f) { handlers[k] = f; }, async emit() {} },
    core: { async invoke(k, p) { if (k === 'sync_runtime_flags') flags.push(p.enabled && !p.keepPointer); } },
  }};
  const canvas = () => ({ style: {}, getContext: () => ({ setTransform() {}, clearRect() {} }) });
  const pet = canvas();
  globalThis.document = { getElementById: id => id === 'paopao' ? pet : canvas() };
  let tick;
  globalThis.requestAnimationFrame = f => { tick = f; };
  t.mock.method(ClickMark, 'draw', () => {});
  t.mock.method(PaopaoRig, 'draw', () => {});
  await import('../web/app/overlay_runtime.js');
  const send = p => handlers.input({ payload: { x: 600, y: 400, width: 1920, height: 1080, ...p } });
  send({});
  send({ fullscreen: true });
  tick(performance.now() + 20);
  assert.equal(pet.style.transform, 'translate3d(1728px, 839px, 0)');
  send({ fullscreen: true });
  send({});
  send({ covered: true });
  send({});
  handlers.hotkey({});
  send({});
  assert.deepEqual(flags, [false, true, false, true, false, true, false]);
  let now = performance.now() + 100;
  for (let i = 0; i < 20 && tick; i++) {
    const frame = tick;
    tick = null;
    frame(now += 50);
  }
  assert.equal(tick, null, 'pause stops scheduling frames after fade-out');
  handlers.resize();
  send({ wheel: 1 });
  assert.equal(tick, null);
  handlers.hotkey({});
  assert.equal(typeof tick, 'function');
  PaopaoRig.draw.mock.mockImplementation(() => { throw new Error('render failed'); });
  assert.throws(() => tick(now + 100), /render failed/);
  send({});
  assert.deepEqual(flags.slice(-2), [true, false]);
  assert.equal(pet.style.opacity, '0');
});

test('wheel input triggers rolling at fixed cursor coordinates in either direction', () => {
  for (const scrollDelta of [-1, 1]) {
    const ctrl = new PaopaoController(400, 300);
    const out = ctrl.update(1 / 60, { cursorX: 400, cursorY: 300, scrollDelta },
      { behaviorMode: 'follow', offActions: [], paopao: 'dusk' });
    assert.equal(out.state, 'scrollRoll');
  }
});

test('KWin preserves unknown buttons and maps Qt right/middle buttons', () => {
  const code = readFileSync(new URL('../linux-bridge/kwin/paopao-cursor.js', import.meta.url), 'utf8');
  for (const [qt, mask] of [[undefined, -1], [0, 0], [1, 1], [2, 4], [4, 2], [7, 7]]) {
    let message;
    runInNewContext(code, {
      QTimer: class { timeout = { connect() {} }; start() {} },
      workspace: { mouseButtons: qt, cursorPos: {x: 10, y: 20}, cursorPosChanged: {connect() {}},
        virtualScreenGeometry: { x: 0, y: 0, width: 800, height: 600 } },
      callDBus(...args) { message = args.at(-1); }
    });
    assert.equal(Number(message.split(' ')[7]), mask);
  }
});

test('KWin releases its script after the desktop app exits', () => {
  const timers = [], calls = [];
  const code = readFileSync(new URL('../linux-bridge/kwin/paopao-cursor.js', import.meta.url), 'utf8');
  runInNewContext(code, {
    QTimer: class {
      constructor() { timers.push(this); }
      timeout = { connect: fn => { this.tick = fn; } };
      start() { this.active = true; }
      stop() { this.active = false; }
    },
    workspace: { cursorPos: {x: 0, y: 0}, cursorPosChanged: {connect() {}},
      virtualScreenGeometry: { x: 0, y: 0, width: 800, height: 600 } },
    callDBus(...args) { calls.push(args); }
  });
  const beat = timers.find(t => t.interval === 500);
  beat.tick();
  calls.at(-1).at(-1)(true);
  assert.equal(calls.at(-1)[3], 'At');
  beat.tick();
  calls.at(-1).at(-1)(false);
  assert.equal(beat.active, false);
  assert.deepEqual(calls.at(-1).slice(-2), ['unloadScript', 'paopao-cursor']);
});

test('GNOME extension swaps Mutter Wayland right/middle masks and keeps X11 order', () => {
  const src = readFileSync(new URL('../linux-bridge/gnome-extension/extension.js', import.meta.url), 'utf8')
    .replace(/^import\s+.*$/gm, '')
    .replace('export default class PaopaoCursorExtension', 'class PaopaoCursorExtension')
    + '\nPaopaoCursorExtension;';
  const check = (Meta, cases) => {
    for (const [mods, expected] of cases) {
      let sent;
      const Ext = runInNewContext(src, {
        Clutter: {}, Gio: {}, GLib: {}, Meta, Shell: { ActionMode: { NORMAL: 1 } },
        Main: { actionMode: 1, layoutManager: { uiGroup: { get_children: () => [] } } },
        Extension: class {},
        global: {
          get_pointer: () => [100, 200, mods],
          screen_width: 1920,
          screen_height: 1080,
          display: { focus_window: null },
          stage: { get_actor_at_pos: () => null },
          top_window_group: null,
        },
      });
      const ext = new Ext();
      ext._tracker = {};
      ext._told = '';
      ext._call = (what, text) => { if (what === 'At') sent = text; };
      ext._tell();
      assert.equal(Number(sent.split(' ')[7]), expected);
    }
  };
  const waylandCases = [[0, 0], [0x100, 1], [0x200, 4], [0x400, 2], [0x700, 7]];
  check({}, waylandCases);
  check({ is_wayland_compositor: () => true }, waylandCases);
  check({ is_wayland_compositor: () => false }, [[0, 0], [0x100, 1], [0x200, 2], [0x400, 4], [0x700, 7]]);
});
