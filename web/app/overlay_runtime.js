import { PaopaoTeam } from '../engine/paopao_team.js';
import { createFrameGate } from './frame_gate.js';
import { updatePointerPosition } from './pointer_position.js';
import { PaopaoRig } from '../engine/paopao_rig.js';
import { PaopaoController } from '../engine/paopao_controller.js';
import { PaopaoAudioEngine } from '../engine/audio_engine.js';
import { ClickMark } from '../engine/click_mark.js';
import { PAOPAO_LIST } from '../engine/paopao_catalog.js';
import { createSettingsStore } from './settings_store.js';

const store = createSettingsStore();
const paopaoCanvas = document.getElementById('paopao');
const markCanvas = document.getElementById('mark');
const canvases = [paopaoCanvas];
const markCtx = markCanvas.getContext('2d');

const isTauri = store.isTauri;
const windowsDesktop = isTauri && /Windows/i.test(globalThis.navigator?.userAgent);
if (!isTauri) {
  document.body.classList.add('browser-preview');
  const btn = document.getElementById('hud-paopao');
  if (btn) {
    btn.onclick = () => {
      const idx = (PAOPAO_LIST.indexOf(store.now.paopao) + 1) % PAOPAO_LIST.length;
      store.set({ paopao: PAOPAO_LIST[idx] });
    };
  }
}

const audio = new PaopaoAudioEngine('./assets/audio');
const controller = new PaopaoController(window.innerWidth * 0.5, window.innerHeight * 0.5);

const team = new PaopaoTeam(controller);
controller.on('state', ({ state, prev }) => {
  if (store.now.enabled) audio.onStateChange(state, prev);
});
controller.on('hit', ({ side }) => {
  if (store.now.enabled) audio.playPaw(side);
});
controller.on('voice', ({ loud }) => {
  if (store.now.enabled) audio.playVoice(loud);
});

const input = {
  cursorX: window.innerWidth * 0.5,
  cursorY: window.innerHeight * 0.5,
  leftDown: false,
  leftClicked: false,
  rightClicked: false,
  middleClicked: false,
  scrollDelta: 0,
  busy: false,
  textCursor: false,
  fullscreen: false,
  covered: false,
};

let prevButtons = 0;
let lastClickMs = -1e9;
let curOpacity = 1.0;
let lastFrameMs = performance.now();
const shouldRender = createFrameGate();
let gotFirstInput = false;
let renderFailed = false;
let suspended = false;
function isHidden(cfg) {
  return !cfg.enabled || input.covered || (cfg.hideInFullscreen && input.fullscreen);
}

function resumeIfVisible(cfg) {
  if (!suspended || isHidden(cfg)) return;
  suspended = false;
  lastFrameMs = performance.now();
  requestAnimationFrame(tick);
}
let lastFlags = '';
let arrowKey = '';
let nativeArrow = false;
let arrowQueue = Promise.resolve();

// Only update the native cursor when its appearance or visibility changes.
function syncArrow(cfg, enabled) {
  if (!windowsDesktop) return;
  const ink = cfg.markInk?.[cfg.mark] || null;
  const size = Math.min(42, Math.round(28 * Math.sqrt(cfg.sizePct / 100) * cfg.markSize));
  const key = enabled && cfg.mark !== 'own' ? JSON.stringify([cfg.mark, cfg.paopao, ink, size]) : '';
  if (key === arrowKey) return;
  arrowKey = key;
  arrowQueue = arrowQueue.then(async () => {
    if (key !== arrowKey) return;
    let pixels = null;
    if (key) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 48;
      const ctx = canvas.getContext('2d');
      ClickMark.draw(ctx, { x: 24, y: 24, size, mark: cfg.mark, paopao: cfg.paopao, ink });
      pixels = Array.from(ctx.getImageData(0, 0, 48, 48).data);
    }
    nativeArrow = await store.invoke('set_windows_arrow', { pixels });
  }).catch(() => { nativeArrow = false; });
}

function syncCursor(cfg) {
  if (!isTauri) return;
  const flags = {
    enabled: !renderFailed && gotFirstInput && cfg.enabled && !input.covered && !(cfg.hideInFullscreen && input.fullscreen),
    keepPointer: cfg.mark === 'own',
    hotkey: cfg.hotkey,
  };
  syncArrow(cfg, flags.enabled);
  const key = JSON.stringify(flags);
  if (key === lastFlags) return;
  lastFlags = key;
  store.invoke('sync_runtime_flags', flags).catch(() => {
    if (lastFlags === key) lastFlags = '';
  });
}
let lastMarkKey = '';

function syncSettingsToRuntime(cfg) {
  resumeIfVisible(cfg);
  audio.setConfig({ enabled: cfg.sound, volume: cfg.volume, paopao: cfg.paopao });
  restoreDock(cfg);
  syncCursor(cfg);
}

function restoreDock(cfg) {
  if (cfg.behaviorMode !== 'stationary' || !cfg.stationaryPos) return;
  const { x, y } = cfg.stationaryPos;
  const b = getBounds();
  controller.setPosition(Math.min(b.maxX, Math.max(b.minX, x)), Math.min(b.maxY, Math.max(b.minY, y)));
}

function getBounds() {
  const padX = Math.max(70, 90 * (store.now.sizePct / 100));
  const padY = Math.max(80, 100 * (store.now.sizePct / 100));
  return {
    minX: padX,
    minY: padY,
    maxX: Math.max(padX + 10, window.innerWidth - padX),
    maxY: Math.max(padY + 10, window.innerHeight - padY),
  };
}

store.on(syncSettingsToRuntime);
syncSettingsToRuntime(store.now);

store.listen('dock', (p) => {
  const b = getBounds();
  const map = {
    br: { x: b.maxX, y: b.maxY },
    bl: { x: b.minX, y: b.maxY },
    tr: { x: b.maxX, y: b.minY },
    tl: { x: b.minX, y: b.minY },
  };
  const pos = map[p?.corner] || p?.pos;
  if (pos) {
    store.set({ behaviorMode: 'stationary', stationaryPos: pos });
  }
});


if (isTauri) {
  let lastPointer;
  window.addEventListener('resize', () => {
    if (lastPointer) updatePointerPosition(input, lastPointer, window);
    restoreDock(store.now);
  });
  Promise.resolve(store.listen('input', (p) => {
    if (!p) return;
    lastPointer = p;
    updatePointerPosition(input, p, window);
    if (!gotFirstInput) {
      gotFirstInput = true;
      controller.reset(input.cursorX, input.cursorY);
      restoreDock(store.now);
    }
    input.textCursor = !!p.textCursor;
    input.fullscreen = !!p.fullscreen;
    input.covered = !!p.covered;
    input.busy = !!p.busy;
    syncCursor(store.now);
    resumeIfVisible(store.now);

    const btns = p.buttons | 0;
    const leftDown = (btns & 1) !== 0;
    const midDown = (btns & 2) !== 0;
    const rightDown = (btns & 4) !== 0;
    const prevLeft = (prevButtons & 1) !== 0;
    const prevMid = (prevButtons & 2) !== 0;
    const prevRight = (prevButtons & 4) !== 0;
    input.leftDown = leftDown;
    if (suspended) {
      prevButtons = btns;
      return;
    }
    if (leftDown && !prevLeft) { input.leftClicked = true; lastClickMs = performance.now(); }
    if (midDown && !prevMid) { input.middleClicked = true; lastClickMs = performance.now(); }
    if (rightDown && !prevRight) { input.rightClicked = true; lastClickMs = performance.now(); }
    prevButtons = btns;

    if (p.wheel) input.scrollDelta = Math.max(-2.0, Math.min(2.0, input.scrollDelta + p.wheel));
  })).then(() => {
    store.invoke('overlay_ready').catch(() => {});
  }).catch(() => {});

  store.listen('demo', (p) => {
    if (p?.clip) controller.triggerDemo(p.clip, p.duration || 2.6);
  });

  store.listen('hotkey', () => {
    store.set({ enabled: !store.now.enabled });
  });
} else {

  window.addEventListener('pointermove', (e) => {
    input.cursorX = e.clientX;
    input.cursorY = e.clientY;
  });
  window.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#hud')) return;
    if (e.button === 0) { input.leftDown = true; input.leftClicked = true; lastClickMs = performance.now(); }
    else if (e.button === 1) { e.preventDefault(); input.middleClicked = true; lastClickMs = performance.now(); }
    else if (e.button === 2) { input.rightClicked = true; lastClickMs = performance.now(); }
  });
  window.addEventListener('pointerup', (e) => {
    if (e.button === 0) input.leftDown = false;
  });
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('wheel', (e) => {
    const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * 180 : e.deltaY;
    if (Math.abs(dy) >= 2) {
      input.scrollDelta = Math.max(-2.0, Math.min(2.0, input.scrollDelta + dy / 95));
    }
  }, { passive: true });
}

function drawClickMark(nowMs, cfg, visible) {
  const showMark = visible && !nativeArrow && cfg.mark !== 'own';
  markCanvas.style.opacity = showMark ? '1' : '0';
  if (!showMark) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = Math.round(28 * Math.sqrt(cfg.sizePct / 100) * cfg.markSize);
  const press = Math.max(0, 1 - (nowMs - lastClickMs) / 130);
  const pad = Math.ceil(size * 0.9);
  const cssDim = pad * 2;
  const pxDim = Math.round(cssDim * dpr);
  const ink = cfg.markInk?.[cfg.mark] || '';
  const key = `${cfg.paopao}|${cfg.mark}|${ink}|${pxDim}|${press.toFixed(2)}`;

  if (key !== lastMarkKey) {
    lastMarkKey = key;
    markCanvas.width = pxDim;
    markCanvas.height = pxDim;
    markCanvas.style.width = `${cssDim}px`;
    markCanvas.style.height = `${cssDim}px`;
    markCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    markCtx.clearRect(0, 0, cssDim, cssDim);
    ClickMark.draw(markCtx, {
      x: pad,
      y: pad,
      size,
      press,
      mark: cfg.mark,
      paopao: cfg.paopao,
      ink: ink || null,
    });
  }
  markCanvas.style.transform = `translate3d(${Math.round(input.cursorX - pad)}px, ${Math.round(input.cursorY - pad)}px, 0)`;
}

function tick(nowMs) {
  try {
    renderFrame(nowMs);
    if (!suspended) requestAnimationFrame(tick);
  } catch (error) {
    renderFailed = true;
    syncCursor(store.now);
    markCanvas.style.opacity = '0';
    for (const canvas of canvases) canvas.style.opacity = '0';
    audio.syncLoop('');
    throw error;
  }
}

let sampleStart = 0;
let frameCount = 0;
function reportFrameRate(nowMs, visible) {
  if (!isTauri) return;
  if (!visible) {
    if (sampleStart) store.emit('overlay_fps', { fps: 0 });
    sampleStart = frameCount = 0;
    return;
  }
  if (!sampleStart) { sampleStart = nowMs; return; }
  frameCount++;
  const elapsed = nowMs - sampleStart;
  if (elapsed < 1000) return;
  store.emit('overlay_fps', {
    fps: Math.round(frameCount * 1000 / elapsed),
    gpu: PaopaoRig.backend === 'webgl-3d-sdf',
  });
  sampleStart = nowMs;
  frameCount = 0;
}

function renderFrame(nowMs) {
  const cfg = store.now;
  if (!shouldRender(nowMs, cfg.fpsCap)) return;

  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  const hidden = isHidden(cfg);
  const normalOp = cfg.normalOpacityPct / 100;
  const textOp = input.textCursor ? (cfg.textOpacityPct / 100) : 1.0;
  const targetOp = hidden ? 0.0 : Math.min(normalOp, textOp);
  curOpacity += (targetOp - curOpacity) * (1 - Math.exp(-dt * 14));

  drawClickMark(nowMs, cfg, !hidden);

  if (curOpacity < 0.01) {
    suspended = hidden;
    reportFrameRate(nowMs, false);
    for (const canvas of canvases) canvas.style.opacity = '0';
    audio.syncLoop('');

    input.leftClicked = input.rightClicked = input.middleClicked = false;
    input.scrollDelta = 0;
    return;
  }

  const cssSize = Math.round(204 * (cfg.sizePct / 100));
  const members = team.update(dt, input, {
    teamCount: cfg.teamCount, team: cfg.team,
    paopao: cfg.paopao,
    behaviorMode: cfg.behaviorMode,
    followDistPx: cfg.followDistPx,
    boxSizePx: cssSize,
    speedMode: cfg.speedMode,
    offActions: cfg.off,
    bounds: getBounds(),
  });

  input.leftClicked = input.rightClicked = input.middleClicked = false;
  input.scrollDelta = 0;

  audio.syncLoop(members[0].state);
  while (canvases.length > members.length) canvases.pop().remove();
  while (canvases.length < members.length) {
    const canvas = document.createElement('canvas');
    canvas.className = 'teammate';
    canvases.at(-1).before(canvas);
    canvases.push(canvas);
  }
  members.forEach((out, i) => drawMember(canvases[i], out, cfg, cssSize));
  reportFrameRate(nowMs, true);
}

function drawMember(paopaoCanvas, out, cfg, cssSize) {
  const paopaoCtx = paopaoCanvas.getContext('2d');

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pxSize = Math.round(cssSize * dpr);

  if (paopaoCanvas.width !== pxSize || paopaoCanvas.height !== pxSize) {
    paopaoCanvas.width = pxSize;
    paopaoCanvas.height = pxSize;
    paopaoCanvas.style.width = `${cssSize}px`;
    paopaoCanvas.style.height = `${cssSize}px`;
  }

  const rawLeft = out.x - cssSize * 0.5;
  const rawTop = out.y - cssSize * 0.69;
  const left = Math.floor(rawLeft);
  const top = Math.floor(rawTop);
  const subX = (rawLeft - left) * dpr;
  const subY = (rawTop - top) * dpr;

  const custom = cfg.customColors?.[out.paopao] || {};
  paopaoCtx.setTransform(1, 0, 0, 1, 0, 0);
  paopaoCtx.clearRect(0, 0, pxSize, pxSize);
  PaopaoRig.draw(paopaoCtx, out.pose, {
    live: true,
    paopao: out.paopao,
    width: pxSize,
    height: pxSize,
    dstWidth: pxSize,
    dstHeight: pxSize,
    x: pxSize * 0.5,
    y: pxSize * 0.69,
    subpixelX: subX,
    subpixelY: subY,
    lit: cfg.lit,
    outlineScale: cfg.outlineScale,
    stickerBorder: cfg.stickerBorder,
    groundShadow: true,
    enableFx: true,
    masterAlpha: curOpacity,
    customCoat: custom.coat,
    customAccent: custom.accent,
    customEye: custom.eye,
  });

  paopaoCanvas.style.opacity = '1';
  paopaoCanvas.style.transform = `translate3d(${left}px, ${top}px, 0)`;
}

requestAnimationFrame(tick);
