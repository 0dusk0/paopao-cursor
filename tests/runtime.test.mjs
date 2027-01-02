import { shortcut, hideFullscreen, initDesktopControls } from '../web/app/desktop_controls.js';
import { normalizeSettings } from '../web/app/settings_store.js';
import { PaopaoWebGLRenderer, supportsDesktopShader } from '../web/engine/paopao_rig_gl.js';
import { restPose } from '../web/engine/paopao_pose.js';
import { PAOPAO_LIST } from '../web/engine/paopao_catalog.js';
import { ClickMark } from '../web/engine/click_mark.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createFrameGate, createTeamBudget } from '../web/app/frame_gate.js';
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
  let saved;
  const cfg = { enabled: true, paopao: 'shu', behaviorMode: 'stationary',
    stationaryPos: { x: 1830, y: 980 }, mark: 'dot' };
  globalThis.localStorage = { getItem: () => JSON.stringify(cfg), setItem(_, value) { saved = JSON.parse(value); } };
  globalThis.window = { addEventListener(k, fn) { handlers[k] = fn; }, innerWidth: 1920, innerHeight: 1080, __TAURI__: {
    event: { async listen(k, f) { handlers[k] = f; }, async emit() {} },
    core: { async invoke(k, p) { if (k === 'sync_runtime_flags') flags.push(p.enabled && !p.keepPointer); } },
  }};
  const canvas = () => ({ style: {}, getContext: () => ({ setTransform() {}, clearRect() {} }) });
  const pet = canvas();
  globalThis.document = { createElement: () => ({ getContext: () => null }), getElementById: id => id === 'paopao' ? pet : canvas() };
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
  handlers['pick-dock']({ payload: true });
  send({ buttons: 1, originX: -1920, x: -1100, y: 265 });
  send({ buttons: 0 });
  send({ buttons: 1 });
  const restored = normalizeSettings(saved);
  assert.deepEqual(restored.stationaryPos, { x: 820, y: 265, globalX: -1100, globalY: 265 });
  handlers['pick-dock']({ payload: true });
  handlers['pick-dock']({ payload: false });
  send({ buttons: 0 });
  send({ buttons: 1 });
  assert.deepEqual(saved.stationaryPos, restored.stationaryPos);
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

test('switching roles leaves the unchanged character thumbnails intact', () => {
  const source = readFileSync(new URL('../web/app/dashboard_app.js', import.meta.url), 'utf8');
  const draws = [];
  const avatar = { getContext: () => 'avatar' };
  const cards = PAOPAO_LIST.map(id => {
    const canvas = { getContext: () => id };
    return { dataset: { paopao: id }, classList: { toggle() {} }, querySelector: () => canvas };
  });
  const schedule = runInNewContext(
    source.slice(source.indexOf('const thumbnailKeys'), source.indexOf('function drawMarkPreviews')) + '\nscheduleThumbnails;',
    {
      $: () => avatar, $$: sel => sel.startsWith('#quick') ? cards : [],
      restPose, DEG2RAD: Math.PI / 180,
      renderOptsFor: (id, cfg) => ({ paopao: id, customCoat: cfg.customColors?.[id]?.coat }),
      PaopaoRig: { draw: ctx => draws.push(ctx) },
    });
  schedule({ paopao: 'shu' });
  assert.deepEqual(draws.splice(0), ['avatar', ...PAOPAO_LIST]);
  schedule({ paopao: 'nian' });
  schedule({ paopao: 'nian', volume: 0.1 });
  assert.deepEqual(draws.splice(0), ['avatar']);
  schedule({ paopao: 'nian', customColors: { wang: { coat: '#ff00aa' } } });
  assert.deepEqual(draws, ['wang']);
});

test('idle budget requires settled team, sleep runs at 15 Hz, input wakes on next frame', () => {
  const budget = createTeamBudget();
  const leader = new PaopaoController(50, 50);
  const other = new PaopaoController(150, 50);
  const team = [leader, other];
  budget.update(0, team);
  budget.update(1999, team);
  assert.equal(budget.cap(60), 60);
  other._charmVx = 0.01;
  budget.update(2000, team);
  assert.equal(budget.cap(60), 60);
  other._charmVx = 0;
  budget.update(2010, team);
  assert.equal(budget.cap(60), 24);
  leader.activeClip = 'sleep';
  budget.update(2020, team);
  assert.equal(budget.cap(60), 60);
  other.activeClip = 'sleep';
  budget.update(2030, team);
  const gate = createFrameGate();
  let count = 0;
  for (let i = 0; i <= 120; i++) if (gate(i * 1000 / 120, budget.cap(120))) count++;
  assert.equal(count, 16);
  budget.wake();
  assert.equal(budget.cap(120), 120);
  assert.equal(gate(1000 + 1000 / 120, budget.cap(120)), true);
  other._demoTimer = 1;
  budget.update(3200, team);
  assert.equal(budget.cap(30), 30);
});

test('desktop graphics supports hardware APIs and blocks software fallback', () => {
  const supports = name => supportsDesktopShader({ getExtension: () => ({}), getParameter: () => name });
  for (const name of ['Direct3D11', 'D3D11', 'OpenGL', 'Metal', 'Vulkan']) assert.ok(supports(name));
  for (const name of ['SwiftShader', 'llvmpipe', 'WARP', 'Microsoft Basic Render Driver']) assert.ok(!supports(name));
});

test('local WebGL surfaces poll before linking, reuse programs and recover from context loss', () => {
  let ready = false;
  let draws = 0;
  const sources = [], events = {};
  const gl = new Proxy({
    LINK_STATUS: 1,
    getExtension: name => name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 2 } : null,
    createProgram: () => ({}),
    shaderSource: (_, source) => sources.push(source),
    getProgramParameter(_, key) {
      if (!ready) assert.equal(key, 2);
      return ready;
    },
    getUniformLocation() { assert.ok(ready); },
    drawArrays() { draws++; },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  const canvas = {
    getContext(type, opts) {
      assert.equal(type, 'webgl');
      assert.equal(opts.preserveDrawingBuffer, false);
      return gl;
    },
    addEventListener(name, fn) { events[name] = fn; },
  };
  const renderer = new PaopaoWebGLRenderer(canvas);
  const pose = restPose();
  assert.equal(sources.length, 0);
  for (const [index, paopao] of PAOPAO_LIST.entries()) {
    const opts = { paopao, width: 306, height: 306 };
    ready = false;
    assert.equal(renderer.renderToCanvas(pose, opts), null);
    assert.equal(renderer.renderToCanvas(pose, opts), null);
    assert.ok(sources.at(-1).startsWith('#define PAOPAO_FIXED ' + index + '\n'));
    ready = true;
    assert.equal(renderer.renderToCanvas(pose, opts), canvas);
    assert.equal(renderer.renderToCanvas(pose, opts), canvas);
    assert.equal(canvas.width, 306);
    assert.equal(canvas.height, 306);
  }
  assert.equal(draws, 14);
  assert.equal(sources.length, 14);
  events.webglcontextlost({ preventDefault() {} });
  assert.equal(renderer.programs.size, 0);
  assert.equal(renderer.renderToCanvas(pose, {}), null);
  events.webglcontextrestored();
  assert.equal(renderer.renderToCanvas(pose, {}), canvas);
  renderer.dispose();
  events.webglcontextrestored();
  assert.equal(renderer.available, false);
});

test('dashboard cancels its stage while hidden or covered and restarts only once', () => {
  const source = readFileSync(new URL('../web/app/dashboard_app.js', import.meta.url), 'utf8');
  const frames = new Set();
  const sync = runInNewContext(
    source.slice(source.indexOf('let lastTs ='), source.indexOf('function stageLoop')) +
      '\n(hidden, drawer) => {document.hidden = hidden; activeDrawer = drawer; syncStage();};',
    {
      document: { addEventListener() {} }, performance, stageLoop() {}, audio: { syncLoop() {} },
      requestAnimationFrame() { const id = {}; frames.add(id); return id; },
      cancelAnimationFrame: id => frames.delete(id),
    });
  sync(false, null);
  sync(false, null);
  assert.equal(frames.size, 1);
  sync(false, 'drawer-sheet');
  assert.equal(frames.size, 0);
  sync(true, null);
  assert.equal(frames.size, 0);
  sync(false, 'drawer-viewer');
  assert.equal(frames.size, 1);
});

test('overlay draws seven local surfaces directly, falls back and disposes removed slots', async t => {
  const handlers = {}, targets = [];
  let tick, ready = false;
  const cfg = { teamCount: 7, mark: 'own', sizePct: 73, fpsCap: 120, behaviorMode: 'stationary',
    team: PAOPAO_LIST.map(paopao => ({ paopao, action: 'sleep' })) };
  globalThis.localStorage = { getItem: () => JSON.stringify(cfg), setItem() {} };
  globalThis.window = {
    innerWidth: 3840, innerHeight: 2160, devicePixelRatio: 2, addEventListener() {},
    __TAURI__: {
      event: { async listen(k, f) { handlers[k] = f; }, async emit() {} },
      core: { async invoke() {} },
    },
  };
  const canvas = () => ({ style: {}, before() {}, remove() {}, getContext: () => ({ clearRect() {} }) });
  globalThis.document = { createElement: canvas, getElementById: canvas };
  globalThis.requestAnimationFrame = f => { tick = f; };
  t.mock.method(PaopaoWebGLRenderer.prototype, '_init', function () {
    this.available = true;
    this.canvas = this.target;
    targets.push(this);
  });
  const draw = t.mock.method(PaopaoWebGLRenderer.prototype, 'renderToCanvas', function (_, opts) {
    assert.equal(opts.width, Math.round(204 * 0.73 * 2));
    assert.equal(opts.height, opts.width);
    assert.ok(opts.subpixelX >= 0 && opts.subpixelX < 2);
    return ready ? this.canvas : null;
  });
  const cpu = t.mock.method(PaopaoRig, 'draw', (_, __, opts) => assert.ok(opts.forceCPU));
  await import('../web/app/overlay_runtime.js?local');
  const send = x => handlers.input({ payload: { x, y: 440, width: 3840, height: 2160 } });
  send(600);
  const start = performance.now();
  tick(start);
  assert.equal(cpu.mock.callCount(), 7);
  ready = true;
  tick(start + 25);
  assert.equal(draw.mock.callCount(), 14);
  assert.equal(cpu.mock.callCount(), 7);
  for (let i = 4; i <= 120; i++) tick(start + i * 1000 / 120);
  const before = draw.mock.callCount();
  tick(start + 1009);
  assert.equal(draw.mock.callCount(), before);
  send(601);
  tick(start + 1017);
  assert.equal(draw.mock.callCount(), before + 7);
  handlers.tray_patch({ payload: { teamCount: 1 } });
  tick(start + 1050);
  assert.equal(targets.filter(r => r.disposed).length, 6);
});

test('pending programs animate using actual facing and gait, including backwards motion', t => {
  const original = globalThis.Image;
  t.after(() => {
    if (original) globalThis.Image = original;
    else delete globalThis.Image;
  });
  const frames = [];
  globalThis.Image = class { naturalWidth = 3744; };
  const ctx = { save() {}, restore() {}, globalAlpha: 1, drawImage(...args) { frames.push(args); } };
  for (const paopao of PAOPAO_LIST) {
    const sheet = readFileSync(new URL('../web/assets/warmup/' + paopao + '.webp', import.meta.url));
    assert.equal(sheet.toString('ascii', 8, 16), 'WEBPVP8X');
    assert.equal(sheet.readUIntLE(24, 3) + 1, 208 * 18);
    assert.equal(sheet.readUIntLE(27, 3) + 1, 208 * 8);
    const opts = { paopao, startup: true, forceCPU: true, live: true, width: 408, height: 408 };
    const draw = (yaw, phase, state = 'walk', fxPhase = 0) => {
      PaopaoRig.draw(ctx, { ...restPose(), yaw, fxPhase }, { ...opts, state, phase });
      return frames.at(-1).slice(1, 3);
    };
    assert.deepEqual(draw(0, 0), [0, 0]);
    assert.deepEqual(draw(Math.PI / 2, Math.PI), [6 * 208, 2 * 208]);
    assert.deepEqual(draw(-Math.PI / 2, -Math.PI / 2), [9 * 208, 6 * 208]);
    assert.notDeepEqual(draw(0, 0, 'idle', 0), draw(0, 0, 'idle', 1.2));
    assert.equal(frames.at(-1)[0], frames.at(-2)[0]);
    assert.deepEqual(frames.at(-1).slice(-4), [0, 0, 408, 408]);
    PaopaoRig.releaseMotion(paopao);
  }
});

test('equal local and echoed settings never refresh the UI twice', async () => {
  const store = (await import('../web/app/settings_store.js?dedupe')).createSettingsStore();
  let updates = 0;
  store.on(() => updates++);
  const next = store.now.paopao === 'si' ? 'shu' : 'si';
  store.set({ paopao: next });
  store.set({ paopao: next });
  store.set(structuredClone(store.now));
  assert.equal(updates, 1);
});

test('custom thumbnail jobs skip superseded settings without blanking visible cards', async t => {
  const oldWorker = globalThis.Worker, oldData = globalThis.ImageData;
  t.after(() => {
    if (oldWorker) globalThis.Worker = oldWorker;
    else delete globalThis.Worker;
    if (oldData) globalThis.ImageData = oldData;
    else delete globalThis.ImageData;
  });
  const sent = [], painted = [];
  let worker;
  globalThis.Worker = class {
    constructor() { worker = this; }
    postMessage(job) { sent.push(job); }
  };
  globalThis.ImageData = class { constructor(data) { this.data = data; } };
  const ctx = {
    canvas: { width: 112, height: 112 },
    clearRect() { painted.push('clear'); },
    putImageData(frame) { painted.push(frame.data[0]); },
  };
  const { PaopaoRig: rig } = await import('../web/engine/paopao_rig.js?jobs');
  for (const paopao of ['dusk', 'nian', 'si', 'wang']) {
    rig.draw(ctx, restPose(), { thumbnail: true, paopao, width: 112, height: 112, customCoat: '#ffaabb' });
  }
  assert.equal(sent.length, 1);
  worker.onmessage({ data: { id: sent[0].id, pixels: Uint8Array.of(1) } });
  assert.deepEqual(painted, []);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].opts.paopao, 'wang');
  worker.onmessage({ data: { id: sent[1].id, pixels: Uint8Array.of(2) } });
  assert.deepEqual(painted, ['clear', 2]);
});

test('legacy fullscreen settings, game filtering, capture defaults and app exceptions', () => {
  assert.equal(normalizeSettings().hideFromCapture, false);
  assert.equal(normalizeSettings({ hideInFullscreen: false }).fullscreenMode, 'off');
  assert.equal(normalizeSettings({ hideInFullscreen: true }).fullscreenMode, 'all');
  const game = { fullscreen: true, game: true, fullscreenApp: 'game.exe' };
  const cfg = normalizeSettings({ fullscreenMode: 'games', hideInFullscreen: false, hideFromCapture: true,
    fullscreenWhitelist: [' Player.EXE ', 'player.exe', null] });
  assert.equal(cfg.hideFromCapture, true);
  assert.equal(cfg.hideInFullscreen, true);
  assert.deepEqual(cfg.fullscreenWhitelist, ['player.exe']);
  assert.equal(hideFullscreen(cfg, game), true);
  assert.equal(hideFullscreen(cfg, { ...game, game: false }), false);
  assert.equal(hideFullscreen(cfg, { ...game, fullscreenApp: 'player.exe' }), false);
  assert.equal(hideFullscreen({ ...cfg, fullscreenMode: 'off' }, game), false);
});

test('recorder accepts only modified letters or digits and normalizes order', () => {
  assert.equal(shortcut({ code: 'KeyP', shiftKey: true, ctrlKey: true }), 'Ctrl+Shift+P');
  assert.equal(shortcut({ code: 'KeyD', shiftKey: true, altKey: true }), 'Alt+Shift+D');
  assert.equal(shortcut({ code: 'Digit4', metaKey: true }), 'Super+4');
  assert.equal(shortcut({ code: 'KeyP', shiftKey: true }), null);
  assert.equal(shortcut({ code: 'Escape', ctrlKey: true }), null);
});

test('GNOME arranges mixed monitors and preserves fractional scroll ticks', () => {
  const src = readFileSync(new URL('../linux-bridge/gnome-extension/extension.js', import.meta.url), 'utf8')
    .replace(/^import\s+.*$/gm, '').replace('export default class', 'class') + '\nPaopaoCursorExtension;';
  const monitors = [{ x: -1600, y: -90, width: 1600, height: 900 }, { x: 0, y: 0, width: 1920, height: 1080 }];
  const Ext = runInNewContext(src, { Extension: class {}, Main: { layoutManager: { monitors } },
    Clutter: { ScrollDirection: { UP: 0, DOWN: 1, SMOOTH: 4 } } });
  const ext = new Ext();
  const calls = [];
  ext._overlay = { move_resize_frame: (...args) => calls.push(args) };
  ext._call = (...args) => calls.push(args);
  ext._arrange();
  monitors.shift();
  ext._arrange();
  for (const dir of [0, 1, 2, 4]) ext._wheel({ get_scroll_direction: () => dir, get_scroll_delta: () => [0, -0.25] });
  assert.deepEqual(calls, [[false, -1600, -90, 3520, 1170], [false, 0, 0, 1920, 1080],
    ['Wheel', -1], ['Wheel', 1], ['Wheel', -0.25]]);
});

test('KWin uses configured shortcut and forwards exposed wheel events', () => {
  const code = readFileSync(new URL('../linux-bridge/kwin/paopao-cursor.js', import.meta.url), 'utf8');
  let key, wheel, message;
  runInNewContext(code, {
    toggleKey: 'Super+P', registerShortcut: (_, __, keys) => { key = keys; },
    QTimer: class { timeout = { connect() {} }; start() {} },
    workspace: { cursorPos: { x: 0, y: 0 }, cursorPosChanged: { connect() {} },
      mouseWheelChanged: { connect(fn) { wheel = fn; } },
      virtualScreenGeometry: { x: 0, y: 0, width: 800, height: 600 } },
    callDBus(...args) { message = args.slice(-2); }
  });
  assert.equal(key, 'Meta+P');
  wheel({ y: 60 });
  assert.deepEqual(message, ['Wheel', -0.5]);
});

test('desktop controls cancel recording and picking, and display registration failures', t => {
  const oldWindow = globalThis.window;
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => {
    globalThis.window = oldWindow;
    if (oldNavigator) Object.defineProperty(globalThis, 'navigator', oldNavigator);
    else delete globalThis.navigator;
  });
  const events = {}, nodes = {}, sent = [];
  globalThis.window = { addEventListener(k, f) { events[k] = f; } };
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Windows' }, configurable: true });
  const html = readFileSync(new URL('../web/dashboard.html', import.meta.url), 'utf8');
  const $ = selector => {
    const id = selector.split(' ')[0].slice(1);
    assert.ok(html.includes('id="' + id + '"'), id);
    return nodes[selector] ??= { parentElement: {}, closest() { return this.parentElement; } };
  };
  const store = {
    isTauri: true, now: normalizeSettings(), on(f) { this.refresh = f; },
    set(patch) { this.now = normalizeSettings({ ...this.now, ...patch }); this.refresh(); },
    listen(k, f) { events[k] = f; }, async emit(k, v) { sent.push([k, v]); }, async invoke() { return ''; }
  };
  initDesktopControls(store, $);
  const press = e => events.keydown({ preventDefault() {}, stopPropagation() {}, ...e });
  const key = $('#lbl-hotkey'), pick = $('#pick-dock');
  key.onclick();
  press({ key: 'Escape' });
  assert.equal(key.textContent, 'Alt+Shift+D');
  key.onclick();
  press({ code: 'KeyP', ctrlKey: true, shiftKey: true });
  assert.equal(store.now.hotkey, 'Ctrl+Shift+P');
  events['shortcut-error']();
  assert.equal(key.textContent, '注册失败');
  pick.onclick();
  assert.equal(pick.disabled, true);
  press({ key: 'Escape' });
  assert.equal(pick.disabled, false);
  pick.onclick();
  events['pick-ended']();
  assert.deepEqual(sent, [['pick-dock', true], ['pick-dock', false], ['pick-dock', true]]);
  assert.equal(pick.disabled, false);
  events['fullscreen-app']('player.exe');
  $('#allow-fullscreen').onclick();
  assert.deepEqual(store.now.fullscreenWhitelist, ['player.exe']);
  $('#allow-fullscreen').onclick();
  assert.deepEqual(store.now.fullscreenWhitelist, []);
  $('#opt-capture').checked = true;
  $('#opt-capture').onchange();
  assert.equal(store.now.hideFromCapture, true);
});
