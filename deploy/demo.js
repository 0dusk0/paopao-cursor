import { PAOPAO_LIST, PAOPAOS, getPaopao, hexToRgb01 } from './engine/paopao_catalog.js';
import { DEG2RAD, restPose } from './engine/paopao_pose.js';
import { CLIPS } from './engine/paopao_clips.js';
import { PaopaoRig } from './engine/paopao_rig.js';
import { PaopaoController } from './engine/paopao_controller.js';
import { PaopaoTeam, depthOrder } from './engine/paopao_team.js';
import { PaopaoAudioEngine } from './engine/audio_engine.js';
import { ClickMark } from './engine/click_mark.js';
import { AmbientFx, isLateNight } from './engine/ambient_fx.js';
import { createSettingsStore } from './app/settings_store.js';
import { createFrameGate, createTeamBudget } from './app/frame_gate.js';
import { encodeShareCode, readShareHash, buildShareHash } from './app/share_code.js';

const FIRST_VISIT_KEY = 'paopao-cursor:demo-init';
const ROSTER_KEY = 'paopao-cursor:demo-roster:v1';
const store = createSettingsStore();

// First-time online visitors get footprints on by default for immediate visual flair.
try {
  if (!localStorage.getItem(FIRST_VISIT_KEY)) {
    localStorage.setItem(FIRST_VISIT_KEY, '1');
    if (!store.now.footprints) store.set({ footprints: true });
  }
} catch {}

// Unlimited, freely selectable roster (ordered list of species IDs, e.g. ['dusk', 'nian', 'nian', ...]).
let roster = [];
let lastPickedSpecies = store.now.paopao;

function validRoster(list) {
  if (!Array.isArray(list)) return null;
  const filtered = list.filter((id) => PAOPAO_LIST.includes(id));
  return filtered.length ? filtered : null;
}

function decodeRosterHash(hash = window.location.hash) {
  const m = typeof hash === 'string' ? hash.match(/(?:^|[#&])r=([0-9,]+)/) : null;
  if (!m) return null;
  const ids = m[1].split(',').map((n) => PAOPAO_LIST[Number(n)]).filter(Boolean);
  return ids.length ? ids : null;
}

function encodeRosterHash(ids) {
  return '#r=' + ids.map((id) => PAOPAO_LIST.indexOf(id)).join(',');
}

function rosterFromStore(cfg) {
  const count = Math.max(1, cfg.teamCount || 1);
  return Array.from({ length: count }, (_, i) => (i ? cfg.team[i]?.paopao : cfg.paopao) || cfg.paopao);
}

function loadInitialRoster() {
  const fromRosterHash = decodeRosterHash(window.location.hash);
  if (fromRosterHash) {
    roster = fromRosterHash;
    lastPickedSpecies = roster[roster.length - 1];
    syncStoreFromRoster();
    return;
  }
  const sharePatch = readShareHash(window.location.hash);
  if (sharePatch) {
    store.set(sharePatch);
    roster = rosterFromStore(store.now);
    lastPickedSpecies = roster[0];
    saveRoster();
    return;
  }
  try {
    const saved = validRoster(JSON.parse(localStorage.getItem(ROSTER_KEY) || 'null'));
    if (saved) {
      roster = saved;
      lastPickedSpecies = roster[roster.length - 1];
      syncStoreFromRoster();
      return;
    }
  } catch {}
  roster = rosterFromStore(store.now);
  lastPickedSpecies = roster[0];
}

function saveRoster() {
  try { localStorage.setItem(ROSTER_KEY, JSON.stringify(roster)); } catch {}
}

let syncingStore = false;
function syncStoreFromRoster() {
  saveRoster();
  if (!roster.length) return;
  syncingStore = true;
  try {
    const leader = roster[0];
    const teamCount = Math.min(PAOPAO_LIST.length, roster.length);
    const baseTeam = store.now.team.map((m, i) => ({
      ...m,
      paopao: roster[i] || m.paopao,
    }));
    store.set({ paopao: leader, teamCount, team: baseTeam, enabled: true });
  } finally {
    syncingStore = false;
  }
}

function setRoster(nextList, { announce = '' } = {}) {
  const cleaned = validRoster(nextList) || [lastPickedSpecies || 'dusk'];
  roster = cleaned;
  lastPickedSpecies = roster[roster.length - 1];
  syncStoreFromRoster();
  syncUI(store.now);
  if (announce) showToast(announce);
}

function addSpecies(id) {
  lastPickedSpecies = id;
  setRoster([...roster, id]);
}

function removeSpecies(id) {
  const idx = roster.lastIndexOf(id);
  if (idx < 0) return;
  if (roster.length <= 1) {
    showToast('至少保留 1 只龙泡泡陪伴你哦');
    return;
  }
  const next = roster.slice();
  next.splice(idx, 1);
  setRoster(next);
}

function setTargetCount(target) {
  const n = Math.max(1, Math.floor(Number(target) || 1));
  if (n === roster.length) return;
  if (n < roster.length) {
    setRoster(roster.slice(0, n));
    return;
  }
  const next = roster.slice();
  const pool = [...new Set(roster)];
  const cycle = pool.length > 1 ? pool : PAOPAO_LIST;
  let offset = Math.max(0, cycle.indexOf(lastPickedSpecies) + 1);
  while (next.length < n) {
    next.push(cycle[offset % cycle.length]);
    offset++;
  }
  setRoster(next);
}

loadInitialRoster();

window.addEventListener('hashchange', () => {
  const fromRosterHash = decodeRosterHash(window.location.hash);
  if (fromRosterHash) {
    setRoster(fromRosterHash);
    return;
  }
  const patch = readShareHash(window.location.hash);
  if (patch) {
    store.set(patch);
    roster = rosterFromStore(store.now);
    saveRoster();
    syncUI(store.now);
  }
});

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const stageCanvas = $('#stage');
const stageCtx = stageCanvas.getContext('2d');
const markCanvas = $('#mark');
const markCtx = markCanvas.getContext('2d');
const hintEl = $('#hint');
const statusTextEl = $('#status-text');
const toastEl = $('#toast');
const countInputEl = $('#count-input');

const ambientFx = new AmbientFx();
const audio = new PaopaoAudioEngine('./assets/audio');

const startX = window.innerWidth * 0.5;
const startY = Math.min(window.innerHeight * 0.52, window.innerHeight - 190);
const controller = new PaopaoController(startX, startY);
const team = new PaopaoTeam(controller);

team.on('state', ({ state, prev, paopao }) => {
  if (store.now.sound) audio.onStateChange(state, prev, paopao);
});
team.on('hit', ({ side, paopao }) => {
  if (store.now.sound) audio.playPaw(side, paopao);
});
team.on('voice', ({ loud, paopao }) => {
  if (store.now.sound) audio.playVoice(loud, paopao);
});

const input = {
  cursorX: startX + 80,
  cursorY: startY,
  leftDown: false,
  leftClicked: false,
  rightClicked: false,
  middleClicked: false,
  scrollDelta: 0,
  busy: false,
  textCursor: false,
};

let lastClickMs = -1e9;
let lastMarkKey = '';
let lastStatusLabel = '';
let lastFrameMs = performance.now();
let hintDismissed = false;
let toastTimer;

const shouldRender = createFrameGate();
const budget = createTeamBudget();

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

function dismissHint() {
  if (hintDismissed) return;
  hintDismissed = true;
  hintEl.classList.add('faded');
}

function hexToRgba(hex, alpha) {
  const [r, g, b] = hexToRgb01(hex);
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${alpha})`;
}

function getBounds() {
  const dock = $('#dock-wrap');
  const zen = document.body.classList.contains('zen-mode');
  const bottomInset = zen || !dock ? 60 : Math.min(210, dock.offsetHeight + 36);
  const topInset = zen ? 60 : 84;
  const padX = Math.max(54, 72 * (store.now.sizePct / 100));
  return {
    minX: padX,
    minY: topInset,
    maxX: Math.max(padX + 20, window.innerWidth - padX),
    maxY: Math.max(topInset + 20, window.innerHeight - bottomInset),
  };
}

function buildTeamArray(cfg) {
  return roster.map((id, i) => ({
    paopao: id,
    mode: 'inherit',
    action: cfg.team[i]?.action || 'auto',
  }));
}

function syncStageSize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pxW = Math.max(1, Math.round(window.innerWidth * dpr));
  const pxH = Math.max(1, Math.round(window.innerHeight * dpr));
  if (stageCanvas.width !== pxW || stageCanvas.height !== pxH) {
    stageCanvas.width = pxW;
    stageCanvas.height = pxH;
  }
  return dpr;
}

function syncUI(cfg) {
  budget.wake();
  const leaderId = roster[0] || cfg.paopao;
  const runtimeTeam = buildTeamArray(cfg);
  PaopaoRig.prepareMotion({ ...cfg, paopao: leaderId, teamCount: roster.length, team: runtimeTeam }, team.ids);
  audio.setConfig({ enabled: cfg.sound, volume: cfg.volume, paopao: leaderId });

  const info = getPaopao(leaderId);
  const accent = cfg.customColors?.[leaderId]?.accent || info.accentSwatch;
  const coat = cfg.customColors?.[leaderId]?.coat || info.swatch;
  document.documentElement.style.setProperty('--accent', accent);
  document.documentElement.style.setProperty('--glow-a', hexToRgba(accent, 0.16));
  document.documentElement.style.setProperty('--glow-b', hexToRgba(coat, 0.15));

  const counts = Object.create(null);
  for (const id of roster) counts[id] = (counts[id] || 0) + 1;

  $$('#species-bar .species-card').forEach((card) => {
    const id = card.dataset.paopao;
    const count = counts[id] || 0;
    card.classList.toggle('active', count > 0);
    card.querySelector('.species-badge').textContent = `×${count}`;
  });

  if (document.activeElement !== countInputEl) {
    countInputEl.value = String(roster.length);
  }

  const mode = cfg.behaviorMode === 'roam' ? 'roam' : 'follow';
  $$('#mode-seg button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });

  $('#btn-footprints').classList.toggle('on', !!cfg.footprints);
  $('#btn-sound').classList.toggle('on', !!cfg.sound);

  const brandCtx = $('#brand-canvas').getContext('2d');
  const bp = restPose();
  bp.yaw = -24 * DEG2RAD;
  PaopaoRig.draw(brandCtx, bp, {
    thumbnail: true,
    column: 0,
    paopao: leaderId,
    width: 104,
    height: 104,
    x: 52,
    y: 72,
    scale: 1.15,
    groundShadow: false,
    outlineScale: 1,
    stickerBorder: true,
  });

  const dashLink = $('#btn-dashboard');
  if (dashLink) {
    const hash = window.location.hash?.includes('p=') ? window.location.hash : '';
    dashLink.href = `./dashboard.html${hash}`;
  }
}

function initUI() {
  const bar = $('#species-bar');
  bar.style.setProperty('--species-cols', String(PAOPAO_LIST.length));
  const addAllBtn = $('#btn-add-all');
  if (addAllBtn) addAllBtn.title = `全部 ${PAOPAO_LIST.length} 种龙泡泡各加 1 只，可连续点击叠加`;
  const pose = () => ({ ...restPose(), yaw: -30 * DEG2RAD });

  for (const id of PAOPAO_LIST) {
    const info = PAOPAOS[id];
    const card = document.createElement('div');
    card.className = 'species-card';
    card.dataset.paopao = id;
    card.style.setProperty('--card-accent', info.accentSwatch);
    card.innerHTML = `
      <button type="button" class="species-btn" title="点击 +1 召唤${info.name}，右键减少 1 只">
        <canvas width="112" height="112"></canvas>
        <span>${info.name.replace(/泡泡$/, '')}</span>
      </button>
      <button type="button" class="species-sub" title="减少 1 只${info.name}" aria-label="减少 1 只${info.name}">−</button>
      <span class="species-badge" aria-hidden="true">×0</span>
    `;

    const mainBtn = card.querySelector('.species-btn');
    const subBtn = card.querySelector('.species-sub');

    mainBtn.onpointerenter = () => PaopaoRig.warm(id);
    mainBtn.onclick = () => {
      dismissHint();
      addSpecies(id);
    };
    mainBtn.oncontextmenu = (e) => {
      e.preventDefault();
      dismissHint();
      removeSpecies(id);
    };
    subBtn.onclick = (e) => {
      e.stopPropagation();
      dismissHint();
      removeSpecies(id);
    };

    bar.appendChild(card);

    const ctx = card.querySelector('canvas').getContext('2d');
    PaopaoRig.draw(ctx, pose(), {
      thumbnail: true,
      column: 1,
      paopao: id,
      width: 112,
      height: 112,
      x: 56,
      y: 78,
      scale: 1.08,
      groundShadow: true,
      outlineScale: 1,
      stickerBorder: true,
    });
  }

  $('#btn-count-dec').onclick = () => {
    dismissHint();
    if (roster.length <= 1) {
      showToast('至少保留 1 只龙泡泡');
      return;
    }
    setTargetCount(roster.length - 1);
  };

  $('#btn-count-inc').onclick = () => {
    dismissHint();
    setTargetCount(roster.length + 1);
  };

  const commitCountInput = () => {
    const raw = Math.floor(Number(countInputEl.value));
    if (!Number.isFinite(raw) || raw < 1) {
      countInputEl.value = String(roster.length);
      return;
    }
    dismissHint();
    setTargetCount(raw);
    if (raw >= 20) showToast(`已召唤 ${raw} 只龙泡泡军团！`);
  };
  countInputEl.addEventListener('change', commitCountInput);
  countInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      commitCountInput();
      countInputEl.blur();
    }
  });

  $('#btn-add-all').onclick = () => {
    dismissHint();
    const next = [...roster, ...PAOPAO_LIST];
    setRoster(next, { announce: `全员 +1！当前共 ${next.length} 只龙泡泡` });
  };

  $('#btn-reset-one').onclick = () => {
    dismissHint();
    const leader = roster[0] || 'dusk';
    setRoster([leader], { announce: `已收队，仅保留 ${getPaopao(leader).name}` });
  };

  $$('#mode-seg button').forEach((btn) => {
    btn.onclick = () => {
      dismissHint();
      store.set({ behaviorMode: btn.dataset.mode, enabled: true });
    };
  });

  $$('.chip-btn[data-clip]').forEach((btn) => {
    btn.onclick = () => {
      dismissHint();
      budget.wake();
      team.triggerDemo(btn.dataset.clip, 2.8);
    };
  });

  $('#btn-footprints').onclick = () => {
    dismissHint();
    const next = !store.now.footprints;
    store.set({ footprints: next });
    showToast(next ? '已开启冲刺主题足迹' : '已关闭冲刺足迹');
  };

  $('#btn-sound').onclick = () => {
    dismissHint();
    const next = !store.now.sound;
    store.set({ sound: next });
    if (next) {
      audio.setConfig({ enabled: true, volume: store.now.volume, paopao: roster[0] || 'dusk' });
      audio.playVoice(true, roster[0] || 'dusk');
      showToast('已开启互动音效');
    } else {
      audio.syncLoop('');
      showToast('已静音');
    }
  };

  $('#btn-share').onclick = async () => {
    const hash = roster.length <= PAOPAO_LIST.length
      ? buildShareHash(encodeShareCode(store.now))
      : encodeRosterHash(roster);
    try { history.replaceState(null, '', hash); } catch {}
    const url = new URL(hash, window.location.href).href;
    try {
      await navigator.clipboard.writeText(url);
      showToast(`已复制 ${roster.length} 只编队体验链接`);
    } catch {
      showToast('链接已更新至地址栏，直接复制即可分享');
    }
  };

  const toggleZen = () => {
    document.body.classList.toggle('zen-mode');
    dismissHint();
    budget.wake();
  };
  $('#btn-zen').onclick = toggleZen;
  $('#zen-restore').onclick = toggleZen;

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest('input, textarea, select')) return;
    const maxDigit = Math.min(9, PAOPAO_LIST.length);
    if (e.key >= '1' && e.key <= String(maxDigit)) {
      dismissHint();
      const id = PAOPAO_LIST[Number(e.key) - 1];
      if (e.shiftKey) setRoster([id]);
      else addSpecies(id);
    } else if (e.code === 'Space' && !e.target.closest('button, a')) {
      e.preventDefault();
      dismissHint();
      budget.wake();
      team.triggerDemo('happyHop', 2.4);
    } else if (e.key === 'h' || e.key === 'H') {
      toggleZen();
    }
  });
}

function isUiTarget(target) {
  return !!target?.closest?.('#topbar, #dock-wrap, #zen-restore');
}

window.addEventListener('pointermove', (e) => {
  budget.wake();
  input.cursorX = e.clientX;
  input.cursorY = e.clientY;
  if (Math.hypot(e.clientX - startX, e.clientY - startY) > 48) dismissHint();
}, { passive: true });

window.addEventListener('pointerdown', (e) => {
  budget.wake();
  if (isUiTarget(e.target)) return;
  dismissHint();
  input.cursorX = e.clientX;
  input.cursorY = e.clientY;
  if (e.button === 0 || e.pointerType === 'touch') {
    input.leftDown = true;
    input.leftClicked = true;
    lastClickMs = performance.now();
  } else if (e.button === 1) {
    e.preventDefault();
    input.middleClicked = true;
    lastClickMs = performance.now();
  } else if (e.button === 2) {
    input.rightClicked = true;
    lastClickMs = performance.now();
  }
});

window.addEventListener('pointerup', (e) => {
  budget.wake();
  if (e.button === 0 || e.pointerType === 'touch') input.leftDown = false;
});

window.addEventListener('pointercancel', () => {
  input.leftDown = false;
});

window.addEventListener('contextmenu', (e) => {
  if (!isUiTarget(e.target)) e.preventDefault();
});

window.addEventListener('wheel', (e) => {
  if (isUiTarget(e.target)) return;
  budget.wake();
  dismissHint();
  const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * 180 : e.deltaY;
  if (Math.abs(dy) >= 2) {
    input.scrollDelta = Math.max(-2.0, Math.min(2.0, input.scrollDelta + dy / 95));
  }
}, { passive: true });

window.addEventListener('resize', () => {
  budget.wake();
  syncStageSize();
});

function drawClickMark(nowMs, cfg) {
  const showMark = cfg.mark !== 'own';
  markCanvas.style.opacity = showMark ? '1' : '0';
  if (!showMark) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = Math.round(28 * Math.sqrt(cfg.sizePct / 100) * cfg.markSize);
  const press = Math.max(0, 1 - (nowMs - lastClickMs) / 130);
  const pad = Math.ceil(size * 0.9);
  const cssDim = pad * 2;
  const pxDim = Math.round(cssDim * dpr);
  const ink = cfg.markInk?.[cfg.mark] || '';
  const leaderId = roster[0] || cfg.paopao;
  const key = `${leaderId}|${cfg.mark}|${ink}|${pxDim}|${press.toFixed(2)}`;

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
      paopao: leaderId,
      ink: ink || null,
    });
  }
  markCanvas.style.transform = `translate3d(${Math.round(input.cursorX - pad)}px, ${Math.round(input.cursorY - pad)}px, 0)`;
}

function renderFrame(nowMs) {
  const cfg = store.now;
  const effectiveCap = budget.cap(cfg.fpsCap);
  if (!shouldRender(nowMs, effectiveCap)) return;

  const dt = Math.min(0.1, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  drawClickMark(nowMs, cfg);

  const dpr = syncStageSize();
  const mobileScale = window.innerWidth < 640 ? 0.8 : 1;
  // Gently scale size down when summoning large crowds so everyone stays clearly visible.
  const crowdScale = roster.length > 10 ? Math.max(0.58, Math.pow(10 / roster.length, 0.25)) : 1;
  const cssSize = 204 * (cfg.sizePct / 100) * mobileScale * crowdScale;
  const pxSize = Math.max(64, Math.round(cssSize * dpr));

  const behaviorMode = cfg.behaviorMode === 'roam' ? 'roam' : 'follow';
  const leaderId = roster[0] || cfg.paopao;
  const runtimeTeam = buildTeamArray(cfg);
  const teamConfig = {
    teamCount: roster.length,
    team: runtimeTeam,
    paopao: leaderId,
    behaviorMode,
    windowClimb: false,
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

  ambientFx.sampleTeam(members, dt, cfg.footprints, cssSize, cfg.footprintStyle);
  ambientFx.step(dt);

  if (!ambientFx.activeCount && nowMs - lastClickMs > 130) {
    budget.update(nowMs, team.controllers);
  } else {
    budget.wake();
  }

  const alpha = cfg.normalOpacityPct / 100;
  stageCtx.setTransform(1, 0, 0, 1, 0, 0);
  stageCtx.clearRect(0, 0, stageCanvas.width, stageCanvas.height);

  if (ambientFx.activeCount) {
    ambientFx.drawFootprints(stageCtx, dpr, alpha, 0, 0);
  }

  for (const out of depthOrder(members)) {
    const custom = cfg.customColors?.[out.paopao] || {};
    PaopaoRig.draw(stageCtx, out.pose, {
      slot: team.controllers[out.slot],
      live: true,
      paopao: out.paopao,
      state: out.state,
      phase: out.phase,
      width: pxSize,
      height: pxSize,
      dstWidth: pxSize,
      dstHeight: pxSize,
      x: out.x * dpr,
      y: out.y * dpr,
      lit: cfg.lit,
      outlineScale: cfg.outlineScale,
      stickerBorder: cfg.stickerBorder,
      groundShadow: true,
      enableFx: true,
      masterAlpha: alpha,
      customCoat: custom.coat,
      customAccent: custom.accent,
      customEye: custom.eye,
    });
  }

  if (cfg.sound) audio.syncTeamLoops(members);

  const leader = members[0];
  const info = getPaopao(leader.paopao);
  const clipMeta = CLIPS[leader.state];
  const stateLabel = clipMeta ? clipMeta.label : leader.state === 'social' ? '兄妹偶遇' : leader.state;
  const fullLabel = roster.length > 1
    ? `共 ${roster.length} 只 · ${info.name}等 · ${stateLabel}`
    : `${info.name} · ${stateLabel}`;
  if (fullLabel !== lastStatusLabel) {
    lastStatusLabel = fullLabel;
    statusTextEl.textContent = fullLabel;
  }
}

function tick(nowMs) {
  renderFrame(nowMs);
  requestAnimationFrame(tick);
}

initUI();
store.on((cfg) => {
  if (!syncingStore) {
    // Sync external BroadcastChannel edits from dashboard (e.g. dye or team changes).
    const storeRoster = rosterFromStore(cfg);
    if (roster.length <= PAOPAO_LIST.length && JSON.stringify(storeRoster) !== JSON.stringify(roster)) {
      roster = storeRoster;
      saveRoster();
    }
  }
  syncUI(cfg);
});
syncUI(store.now);
requestAnimationFrame(tick);
