import { hideFullscreen } from './desktop_controls.js';
import { PaopaoTeam } from '../engine/paopao_team.js';
import { createFrameGate, createTeamBudget, createResolutionBudget } from './frame_gate.js';
import { updatePointerPosition } from './pointer_position.js';
import { PaopaoRig } from '../engine/paopao_rig.js';
import { PaopaoWebGLRenderer } from '../engine/paopao_rig_gl.js';
import { PaopaoController } from '../engine/paopao_controller.js';
import { PaopaoAudioEngine } from '../engine/audio_engine.js';
import { ClickMark } from '../engine/click_mark.js';
import { AmbientFx, isLateNight } from '../engine/ambient_fx.js';
import { PAOPAO_LIST, getPaopao } from '../engine/paopao_catalog.js';
import { createSettingsStore } from './settings_store.js';

const store = createSettingsStore();
const paopaoCanvas = document.getElementById('paopao');
const markCanvas = document.getElementById('mark');
const fxCanvas = document.getElementById('fx');
const fxCtx = fxCanvas?.getContext?.('2d') || null;
const ambientFx = new AmbientFx();
const canvases = [paopaoCanvas];
const renderers = new Map();
const lastReady = new WeakMap();
const fallbackFrames = new WeakMap();

// Never queue animation history on a slow CPU. Each slot takes the newest
// pose when its previous job has finished, while CSS keeps following the cursor.
function drawFallback(ctx, pose, opts) {
  const standard = opts.lit && opts.outlineScale === 1 && opts.stickerBorder &&
    !opts.customCoat && !opts.customAccent && !opts.customEye;
  const sheet = standard && ['idle', 'walk', 'run', 'skidBrake'].includes(opts.state);
  let job = fallbackFrames.get(ctx.canvas);
  if (!sheet && typeof Worker !== 'undefined' && job !== null) {
    if (!job) {
      try {
        const worker = new Worker(new URL('../engine/thumbnail_worker.js', import.meta.url), { type: 'module' });
        job = { worker, buffer: document.createElement('canvas') };
        fallbackFrames.set(ctx.canvas, job);
        worker.onmessage = ({ data: { pixels } }) => {
          const { buffer, size } = job;
          if (buffer.width !== size || buffer.height !== size) buffer.width = buffer.height = size;
          buffer.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), size, size), 0, 0);
          job.ready = job.pending;
          job.pending = null;
        };
        worker.onerror = () => {
          worker.terminate();
          fallbackFrames.set(ctx.canvas, null);
        };
      } catch {
        fallbackFrames.set(ctx.canvas, null);
      }
    }
    if (job) {
      const key = opts.paopao + '/' + opts.state;
      if (!job.pending) {
        const size = job.size = Math.min(144, opts.width);
        job.pending = key;
        job.worker.postMessage({ pose, opts: { ...opts, width: size, height: size, aa: false,
          masterAlpha: 1, subpixelX: 0, subpixelY: 0 } });
      }
      if (job.ready === key) {
        ctx.globalAlpha = opts.masterAlpha;
        ctx.drawImage(job.buffer, opts.subpixelX, opts.subpixelY, opts.width, opts.height);
        ctx.globalAlpha = 1;
        return;
      }
    }
  }
  PaopaoRig.draw(ctx, pose, { ...opts, startup: sheet || !!job });
}

function releaseFallback(canvas) {
  fallbackFrames.get(canvas)?.worker.terminate();
  fallbackFrames.delete(canvas);
}

function directRenderer(canvas) {
  if (!renderers.has(canvas)) {
    const target = document.createElement('canvas');
    target.className = 'teammate';
    const renderer = new PaopaoWebGLRenderer(target);
    if (renderer.available) canvas.before(target);
    renderers.set(canvas, renderer.available ? renderer : null);
  }
  return renderers.get(canvas);
}

function hideMembers() {
  for (const canvas of canvases) canvas.style.opacity = '0';
  for (const renderer of renderers.values()) {
    if (renderer) renderer.canvas.style.opacity = '0';
  }
  ambientFx.clear();
  if (fxCanvas) fxCanvas.style.opacity = '0';
}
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
team.on('state', ({ state, prev, paopao }) => {
  if (store.now.enabled) audio.onStateChange(state, prev, paopao);
});
team.on('hit', ({ side, paopao }) => {
  if (store.now.enabled) audio.playPaw(side, paopao);
});
team.on('voice', ({ loud, paopao }) => {
  if (store.now.enabled) audio.playVoice(loud, paopao);
});

let lastPointer;
let picking = false;
let pickTimeout;
function endPick(sync = true) {
  if (!picking) return;
  picking = false;
  clearTimeout(pickTimeout);
  store.emit('pick-ended').catch(() => {});
  if (sync) syncCursor(store.now);
}
store.listen('pick-dock', on => {
  if (!on) return endPick();
  picking = true;
  syncCursor(store.now);
  clearTimeout(pickTimeout);
  pickTimeout = setTimeout(endPick, 30000);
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
const budget = createTeamBudget();
const resolution = createResolutionBudget();
let gotFirstInput = false;
let firstFrameDrawn = false;
let renderFailed = false;
let suspended = false;
function isHidden(cfg) {
  return !cfg.enabled || input.covered || hideFullscreen(cfg, input);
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
    enabled: !renderFailed && (windowsDesktop ? gotFirstInput : firstFrameDrawn) && cfg.enabled && !input.covered && !hideFullscreen(cfg, input),
    keepPointer: cfg.mark === 'own',
    hotkey: cfg.hotkey,
    hideFromCapture: cfg.hideFromCapture,
    dock: cfg.behaviorMode === 'stationary' && cfg.stationaryPos?.globalX != null && !picking
      ? [cfg.stationaryPos.globalX, cfg.stationaryPos.globalY] : null,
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
  budget.wake();
  PaopaoRig.prepareMotion(cfg, team.ids);
  resumeIfVisible(cfg);
  audio.setConfig({ enabled: cfg.sound, volume: cfg.volume, paopao: cfg.paopao });
  restoreDock(cfg);
  syncCursor(cfg);
}

function restoreDock(cfg) {
  if (cfg.behaviorMode !== 'stationary' || !cfg.stationaryPos) return;
  const pos = cfg.stationaryPos;
  let { x, y } = pos;
  if (lastPointer && pos.globalX != null) {
    const projected = {};
    updatePointerPosition(projected, { ...lastPointer, x: pos.globalX, y: pos.globalY }, window);
    x = projected.cursorX;
    y = projected.cursorY;
  }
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
  window.addEventListener('resize', () => {
    budget.wake();
    if (lastPointer) {
      updatePointerPosition(input, lastPointer, window);
      if (store.now.behaviorMode === 'follow') controller.reset(input.cursorX, input.cursorY);
    }
    restoreDock(store.now);
  });
  Promise.resolve(store.listen('input', (p) => {
    if (!p) return;
    const { cursorX, cursorY } = input;
    updatePointerPosition(input, p, window);
    const old = lastPointer?.ledge;
    const ledgeChanged = p.ledgeId !== lastPointer?.ledgeId || p.ledge?.length !== old?.length
      || p.ledge?.some((value, i) => value !== old[i]);
    const visibilityChanged = !lastPointer || p.covered !== lastPointer.covered ||
      p.fullscreen !== lastPointer.fullscreen || p.fullscreenApp !== lastPointer.fullscreenApp ||
      p.game !== lastPointer.game;
    if (!lastPointer || cursorX !== input.cursorX || cursorY !== input.cursorY ||
        p.buttons !== lastPointer.buttons || p.wheel || p.busy !== lastPointer.busy ||
        p.textCursor !== lastPointer.textCursor || p.covered !== lastPointer.covered ||
        p.fullscreen !== lastPointer.fullscreen || ledgeChanged) budget.wake();
    const geometryChanged = lastPointer && (lastPointer.originX !== p.originX || lastPointer.originY !== p.originY ||
      lastPointer.width !== p.width || lastPointer.height !== p.height);
    lastPointer = p;
    if (geometryChanged) restoreDock(store.now);
    if (!gotFirstInput) {
      gotFirstInput = true;
      requestAnimationFrame(tick);
      controller.reset(input.cursorX, input.cursorY);
      restoreDock(store.now);
    }
    input.textCursor = !!p.textCursor;
    input.fullscreen = !!p.fullscreen;
    input.fullscreenApp = p.fullscreenApp || '';
    input.game = !!p.game;
    input.covered = !!p.covered;
    input.busy = !!p.busy;
    if (visibilityChanged || !lastFlags) syncCursor(store.now);
    resumeIfVisible(store.now);

    const btns = p.buttons | 0;
    const leftDown = (btns & 1) !== 0;
    const midDown = (btns & 2) !== 0;
    const rightDown = (btns & 4) !== 0;
    const prevLeft = (prevButtons & 1) !== 0;
    const prevMid = (prevButtons & 2) !== 0;
    const prevRight = (prevButtons & 4) !== 0;
    input.leftDown = leftDown;
    if (picking && leftDown && !prevLeft) {
      endPick(false);
      prevButtons = btns;
      store.set({ behaviorMode: 'stationary', stationaryPos: {
        x: input.cursorX, y: input.cursorY, globalX: p.x, globalY: p.y,
      } });
      syncCursor(store.now);
      return;
    }
    if (suspended) {
      prevButtons = btns;
      return;
    }
    if (btns & ~prevButtons) {
      const point = { x: input.cursorX, y: input.cursorY };
      lastClickMs = performance.now();
      if (leftDown && !prevLeft) { input.leftClicked = true; input.leftPoint = point; }
      if (midDown && !prevMid) { input.middleClicked = true; input.middlePoint = point; }
      if (rightDown && !prevRight) { input.rightClicked = true; input.rightPoint = point; }
    }
    prevButtons = btns;

    if (Number.isFinite(p.wheel) && p.wheel) {
      input.wheelPoint = { x: input.cursorX, y: input.cursorY };
      input.scrollDelta = Math.max(-6, Math.min(6, input.scrollDelta + p.wheel));
    }
  })).then(() => {
    store.invoke('overlay_ready').catch(() => {});
  }).catch(() => {});

  store.listen('demo', (p) => {
    budget.wake();
    if (p?.clip) team.triggerDemo(p.clip, p.duration || 2.6);
  });

  store.listen('hotkey', () => {
    store.set({ enabled: !store.now.enabled });
  });
} else {

  window.addEventListener('pointermove', (e) => {
    budget.wake();
    input.cursorX = e.clientX;
    input.cursorY = e.clientY;
  });
  window.addEventListener('pointerdown', (e) => {
    budget.wake();
    if (e.target.closest('#hud')) return;
    if (e.button === 0) { input.leftDown = true; input.leftClicked = true; lastClickMs = performance.now(); }
    else if (e.button === 1) { e.preventDefault(); input.middleClicked = true; lastClickMs = performance.now(); }
    else if (e.button === 2) { input.rightClicked = true; lastClickMs = performance.now(); }
  });
  window.addEventListener('pointerup', (e) => {
    budget.wake();
    if (e.button === 0) input.leftDown = false;
  });
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('wheel', (e) => {
    budget.wake();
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
    if (!firstFrameDrawn) {
      firstFrameDrawn = true;
      syncCursor(store.now);
    }
    if (!suspended) requestAnimationFrame(tick);
  } catch (error) {
    renderFailed = true;
    syncCursor(store.now);
    markCanvas.style.opacity = '0';
    hideMembers();
    audio.syncLoop('');
    throw error;
  }
}

function renderFrame(nowMs) {
  const cfg = store.now;
  const effectiveCap = budget.cap(cfg.fpsCap);
  if (windowsDesktop) resolution.sample(nowMs, effectiveCap);
  if (!shouldRender(nowMs, effectiveCap)) return;

  const dt = Math.min(0.1, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  const hidden = isHidden(cfg);
  const normalOp = cfg.normalOpacityPct / 100;
  const textOp = input.textCursor ? (cfg.textOpacityPct / 100) : 1.0;
  const targetOp = hidden ? 0.0 : Math.min(normalOp, textOp);
  curOpacity += (targetOp - curOpacity) * (1 - Math.exp(-dt * 14));

  drawClickMark(nowMs, cfg, !hidden);

  if (curOpacity < 0.01) {
    suspended = hidden;
    hideMembers();
    audio.syncLoop('');

    input.leftClicked = input.rightClicked = input.middleClicked = false;
    input.scrollDelta = 0;
    return;
  }

  const cssSize = 204 * (cfg.sizePct / 100);
  const teamConfig = {
    teamCount: cfg.teamCount, team: cfg.team,
    paopao: cfg.paopao,
    behaviorMode: cfg.behaviorMode,
    windowClimb: cfg.windowClimb,
    followDistPx: cfg.followDistPx,
    boxSizePx: cssSize,
    speedMode: cfg.speedMode,
    offActions: cfg.off,
    lateNight: isLateNight(),
    bounds: getBounds(),
  };
  const steps = Math.ceil(dt / 0.05);
  let members;
  for (let step = 0; step < steps; step++) {
    members = team.update(dt / steps, input, teamConfig);
    input.leftClicked = input.rightClicked = input.middleClicked = false;
    input.scrollDelta -= Math.max(-2, Math.min(2, input.scrollDelta));
  }
  if (hidden) {
    ambientFx.clear();
  } else {
    ambientFx.sampleTeam(members, dt, cfg.footprints, cssSize, cfg.footprintStyle);
    ambientFx.step(dt);
  }
  if (!hidden && !ambientFx.activeCount && Math.abs(targetOp - curOpacity) < 0.01 && nowMs - lastClickMs > 130) {
    budget.update(nowMs, team.controllers);
  } else budget.wake();

  drawFxLayer(fxCanvas, fxCtx, ambientFx.footprintBounds(), (ctx, dpr, ox, oy) => {
    ambientFx.drawFootprints(ctx, dpr, curOpacity, ox, oy);
  });

  audio.syncTeamLoops(members);
  while (canvases.length > members.length) {
    const canvas = canvases.pop();
    releaseFallback(canvas);
    const renderer = renderers.get(canvas);
    renderer?.dispose();
    renderer?.canvas.remove();
    renderers.delete(canvas);
    canvas.remove();
  }
  while (canvases.length < members.length) {
    const canvas = document.createElement('canvas');
    canvas.className = 'teammate';
    const previous = canvases.at(-1);
    (renderers.get(previous)?.canvas || previous).before(canvas);
    canvases.push(canvas);
  }
  compiledThisFrame = false;
  members.forEach((out, i) => drawMember(canvases[i], out, cfg, cssSize));
}

function drawFxLayer(canvas, ctx, bounds, draw) {
  if (!canvas || !ctx || !ctx.save) return;
  if (!bounds.count || curOpacity < 0.01) {
    canvas.style.opacity = '0';
    return;
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const left = Math.max(0, Math.floor(bounds.minX));
  const top = Math.max(0, Math.floor(bounds.minY));
  const right = Math.min(window.innerWidth, Math.ceil(bounds.maxX));
  const bottom = Math.min(window.innerHeight, Math.ceil(bounds.maxY));
  const cssW = Math.max(1, right - left);
  const cssH = Math.max(1, bottom - top);
  const pxW = Math.round(cssW * dpr);
  const pxH = Math.round(cssH * dpr);
  if (canvas.width !== pxW || canvas.height !== pxH) {
    canvas.width = pxW;
    canvas.height = pxH;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pxW, pxH);
  draw(ctx, dpr, left, top);
  canvas.style.opacity = '1';
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.style.transform = `translate3d(${left}px, ${top}px, 0)`;
}

let compiledThisFrame = false;
function drawMember(paopaoCanvas, out, cfg, cssSize) {
  const renderer = directRenderer(paopaoCanvas);

  const nativeScale = Math.min(window.devicePixelRatio || 1, 2);
  const pxSize = windowsDesktop
    ? resolution.size(cssSize, nativeScale)
    : Math.round(cssSize * nativeScale);
  const dpr = pxSize / cssSize;

  const rawLeft = out.x - cssSize * 0.5;
  const rawTop = out.y - cssSize * 0.69;
  const left = Math.floor(rawLeft);
  const top = Math.floor(rawTop);
  const subX = (rawLeft - left) * dpr;
  const subY = (rawTop - top) * dpr;

  const custom = cfg.customColors?.[out.paopao] || {};
  const opts = {
    live: windowsDesktop || !!renderer,
    forceCPU: true,
    paopao: out.paopao,
    state: out.state,
    phase: out.phase,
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
  };

  // Vulkan can link synchronously. Avoid linking the whole team in one tick.
  const cold = windowsDesktop && renderer?.available && !renderer.parallel &&
    !renderer.programs.has(getPaopao(out.paopao).index);
  let direct = cold && compiledThisFrame ? null : renderer?.renderToCanvas(out.pose, opts);
  if (cold) compiledThisFrame = true;
  if (direct) {
    if (fallbackFrames.has(paopaoCanvas)) releaseFallback(paopaoCanvas);
    lastReady.set(renderer, out.paopao);
    PaopaoRig.releaseMotion(out.paopao);
  } else if (renderer?.isPending(getPaopao(out.paopao).index)) {
    opts.startup = true;
    const previous = lastReady.get(renderer);
    if (previous && previous !== out.paopao && PaopaoRig.loadingMotion(out.paopao)) {
      direct = renderer.renderToCanvas(out.pose, { ...opts, paopao: previous });
    }
  }
  if (renderer) renderer.canvas.style.opacity = direct ? '1' : '0';
  paopaoCanvas.style.opacity = direct ? '0' : '1';
  if (!direct) {
    if (paopaoCanvas.width !== pxSize || paopaoCanvas.height !== pxSize) {
      paopaoCanvas.width = paopaoCanvas.height = pxSize;
    }
    const ctx = paopaoCanvas.getContext('2d');
    ctx.clearRect(0, 0, pxSize, pxSize);
    if (windowsDesktop) drawFallback(ctx, out.pose, opts);
    else PaopaoRig.draw(ctx, out.pose, opts);
  }
  const visible = direct || paopaoCanvas;
  visible.style.zIndex = String(100 + Math.round(out.y));
  visible.style.width = visible.style.height = `${cssSize}px`;
  visible.style.transform = `translate3d(${left}px, ${top}px, 0)`;
}

if (!isTauri) requestAnimationFrame(tick);
