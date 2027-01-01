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
  globalThis.window = { addEventListener(k, fn) { handlers[k] = fn; }, innerWidth: 1920, innerHeight: 1080, __TAURI__: {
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
  assert.equal(tick, undefined, 'no rendering before the first desktop sample');
  window.innerWidth = 800;
  window.innerHeight = 600;
  send({});
  assert.equal(typeof tick, 'function');
  window.innerWidth = 1920;
  window.innerHeight = 1080;
  handlers.resize();
  assert.deepEqual(flags, [false], 'keep system cursor through loading');
  tick(performance.now() + 20);
  send({ fullscreen: true });
  tick(performance.now() + 50);
  assert.equal(pet.style.transform, 'translate3d(1728px, 839px, 0)');
  send({ fullscreen: true });
  send({});
  send({ covered: true });
  send({});
  handlers.hotkey({});
  send({});
  assert.deepEqual(flags, [false, true, false, true, false, true, false]);
  handlers.hotkey({});
  PaopaoRig.draw.mock.mockImplementation(() => { throw new Error('render failed'); });
  assert.throws(() => tick(performance.now() + 150), /render failed/);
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

test('native KWin arranges only the matching overlay, before or after script load', () => {
  const code = readFileSync(new URL('../linux-bridge/kwin/paopao-cursor.js', import.meta.url), 'utf8');
  const overlay = { pid: 61, caption: 'Paopao Overlay' };
  const other = { pid: 62, caption: overlay.caption };
  const dashboard = { pid: 61, caption: 'Dashboard' };
  let added;
  const geometry = { x: -800, y: 0, width: 2400, height: 900 };
  runInNewContext(code, {
    overlayPid: 61,
    QTimer: class { timeout = { connect() {} }; start() {} },
    workspace: {
      cursorPos: { x: 100, y: 50 }, cursorPosChanged: { connect() {} },
      virtualScreenGeometry: geometry,
      windowList: () => [overlay, other, dashboard],
      windowAdded: { connect(fn) { added = fn; } },
    },
    callDBus() {},
  });
  assert.equal(overlay.frameGeometry, geometry);
  assert.equal(other.keepAbove, undefined);
  assert.equal(dashboard.keepAbove, undefined);
  const late = { pid: 61, caption: overlay.caption };
  added(late);
  assert.equal(late.keepAbove, true);
});

test('dashboard draws one thumbnail per frame and discards stale preview jobs', () => {
  const source = readFileSync(new URL('../web/app/dashboard_app.js', import.meta.url), 'utf8');
  const frames = [], draws = [];
  const canvas = { getContext: () => ({ clearRect() {} }) };
  const card = { dataset: { paopao: 'dusk' }, classList: { toggle() {} }, querySelector: () => canvas };
  const schedule = runInNewContext(
    source.slice(source.indexOf('let thumbnailKey'), source.indexOf('function drawMarkPreviews')) + '\nscheduleThumbnails;',
    {
      requestAnimationFrame: fn => frames.push(fn),
      $: () => canvas, $$: sel => sel.startsWith('#quick') ? [card] : [],
      restPose: () => ({}), DEG2RAD: Math.PI / 180,
      renderOptsFor: (id, cfg) => ({ selected: cfg.paopao }),
      PaopaoRig: { draw: (_, __, opts) => draws.push(opts.selected) },
    });
  schedule({ paopao: 'shu' });
  frames.shift()();
  assert.deepEqual(draws, []);
  frames.shift()();
  assert.deepEqual(draws, ['shu']);
  schedule({ paopao: 'nian' });
  schedule({ paopao: 'nian', volume: 0.1 });
  assert.equal(frames.length, 1);
  while (frames.length) frames.shift()();
  assert.deepEqual(draws, ['shu', 'nian', 'nian']);
  schedule({ paopao: 'nian', volume: 0.9 });
  assert.equal(frames.length, 0);
});
