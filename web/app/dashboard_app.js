import { QUICK_MOVES } from './quick_moves.js';
import { initDesktopControls } from './desktop_controls.js';
import { initAutostart } from './autostart.js';
import { PaopaoTeam, depthOrder } from '../engine/paopao_team.js';
import { createFrameGate } from './frame_gate.js';
import { PAOPAO_LIST, PAOPAOS, getPaopao } from '../engine/paopao_catalog.js';
import { DEG2RAD, restPose } from '../engine/paopao_pose.js';
import { CLIPS, CLIP_KEYS } from '../engine/paopao_clips.js';
import { PaopaoRig } from '../engine/paopao_rig.js';
import { PaopaoController } from '../engine/paopao_controller.js';
import { PaopaoAudioEngine } from '../engine/audio_engine.js';
import { ClickMark, MARK_COLOURS } from '../engine/click_mark.js';
import { AmbientFx, isLateNight } from '../engine/ambient_fx.js';
import { renderPaopaoCPU } from '../engine/paopao_rig_cpu.js';
import { encodeGif } from '../engine/gif_encoder.js';
import { renderPreviewSheetToCanvas } from '../engine/preview_sheet.js';
import { encodeShareCode, decodeShareCode, readShareHash, buildShareHash } from './share_code.js';
import { TEAM_ACTIONS, TEAM_MODES, FOOTPRINT_STYLES, ACTION_META, createSettingsStore } from './settings_store.js';

const store = createSettingsStore();
const audio = new PaopaoAudioEngine('./assets/audio');
const stageCtrl = new PaopaoController(320, 220);

const stageTeam = new PaopaoTeam(stageCtrl);
const stageFx = new AmbientFx();
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const stageCanvas = $('#big');
const stageCtx = stageCanvas.getContext('2d');
const stageWrap = $('#stage-wrap');
const stageStateEl = $('#stage-state');

const stageInput = {
  cursorX: 300,
  cursorY: 200,
  leftDown: false,
  leftClicked: false,
  rightClicked: false,
  middleClicked: false,
  scrollDelta: 0,
  busy: false,
};

let activeDrawer = null;
let currentSheetPaopao = store.now.paopao;
const viewerState = {
  open: false,
  clip: 'idle',
  playing: true,
  clock: 0,
  dir: 7,
  speed: 1,
};

function stageSound() {
  return store.now.sound && (!store.isTauri || !store.now.enabled);
}

stageTeam.on('state', ({ state, prev, paopao }) => {
  if (stageSound()) audio.onStateChange(state, prev, paopao);
});
stageTeam.on('hit', ({ side, paopao }) => {
  if (stageSound()) audio.playPaw(side, paopao);
});
stageTeam.on('voice', ({ loud, paopao }) => {
  if (stageSound()) audio.playVoice(loud, paopao);
});

function renderOptsFor(paopaoId, cfg = store.now) {
  const custom = cfg.customColors?.[paopaoId] || {};
  return {
    paopao: paopaoId,
    lit: cfg.lit,
    outlineScale: cfg.outlineScale,
    stickerBorder: cfg.stickerBorder,
    customCoat: custom.coat,
    customAccent: custom.accent,
    customEye: custom.eye,
  };
}

function openDrawer(id) {
  const target = id ? $(`#${id}`) : null;
  const already = target && target.classList.contains('open');
  $$('.drawer').forEach((d) => d.classList.remove('open'));
  ['#btn-sheet', '#btn-viewer', '#btn-prefs'].forEach((s) => $(s).classList.remove('active'));
  viewerState.open = false;
  activeDrawer = null;

  if (target && !already) {
    target.classList.add('open');
    activeDrawer = id;
    if (id === 'drawer-viewer') {
      $('#btn-viewer').classList.add('active');
      viewerState.open = true;
    } else if (id === 'drawer-prefs') {
      $('#btn-prefs').classList.add('active');
      drawMarkPreviews();
    } else if (id === 'drawer-sheet') {
      $('#btn-sheet').classList.add('active');
      renderSheetDrawer(store.now.paopao);
    }
  }
  syncStage();
}

function initTeam() {
  for (let i = 0; i < PAOPAO_LIST.length; i++) {
    const count = document.createElement('button');
    count.textContent = (i + 1) + ' 只';
    count.onclick = () => store.set({ teamCount: i + 1 });
    $('#team-size').append(count);
    const row = document.createElement('div');
    row.className = 'box-row';
    const label = i ? (i + 1) + '号' : '队长';
    row.innerHTML = '<b>' + label + '</b>';
    function choice(key, title, options) {
      const select = document.createElement('select');
      select.setAttribute('aria-label', label + title);
      select.dataset.key = key;
      for (const [id, name] of options) select.add(new Option(name, id));
      select.onchange = () => {
        const value = select.value;
        if (!i && key !== 'action') store.set({ [key]: value });
        else store.set({ team: store.now.team.map((m, j) => i === j ? { ...m, [key]: value } : m) });
      };
      row.append(select);
    }
    choice('paopao', '角色', PAOPAO_LIST.map(id => [id, PAOPAOS[id].name]));
    choice(i ? 'mode' : 'behaviorMode', '活动模式', Object.entries(TEAM_MODES).slice(i ? 0 : 1));
    choice('action', '动作', TEAM_ACTIONS.map(id => [id, CLIPS[id]?.label || '自动']));
    $('#team-rows').append(row);
  }
}

function initUI() {
  initTeam();

  const paopaoGrid = $('#quick-paopaos');
  const sheetSeg = $('#sheet-paopao-seg');
  for (const id of PAOPAO_LIST) {
    const info = PAOPAOS[id];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'paopao-card';
    btn.dataset.paopao = id;
    btn.innerHTML = `<canvas width="112" height="112"></canvas><div class="paopao-meta"><b>${info.name}</b><small>${info.enName}</small></div>`;
    btn.onpointerenter = () => PaopaoRig.warm(id);
    btn.onclick = () => store.set({ paopao: id });
    paopaoGrid.appendChild(btn);

    const sheetBtn = document.createElement('button');
    sheetBtn.type = 'button';
    sheetBtn.dataset.spaopao = id;
    sheetBtn.textContent = info.name;
    sheetBtn.onclick = () => renderSheetDrawer(id);
    sheetSeg.appendChild(sheetBtn);
  }

  const movesEl = $('#moves');
  for (const mv of QUICK_MOVES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'move-btn';
    btn.dataset.clip = mv.id;
    btn.innerHTML = `<canvas width="160" height="140"></canvas><b>${mv.label}</b>`;
    btn.onclick = () => {
      const duration = mv.id === 'sleep' ? 5.0 : 2.6;
      stageTeam.triggerDemo(mv.id, duration);
      store.emit('demo', { clip: mv.id, duration, fromPanel: true });
    };
    movesEl.appendChild(btn);
  }

  const actionsList = $('#actions-list');
  for (const act of ACTION_META) {
    const lbl = document.createElement('label');
    lbl.className = 'box-row';
    lbl.innerHTML = `<div class="row-col"><b>${act.label}</b></div><input type="checkbox" class="switch" data-act="${act.id}">`;
    lbl.querySelector('input').onchange = (e) => {
      const off = e.target.checked
        ? store.now.off.filter((x) => x !== act.id)
        : [...store.now.off, act.id];
      store.set({ off });
    };
    actionsList.appendChild(lbl);
  }

  const swEl = $('#mark-swatches');
  for (const hex of MARK_COLOURS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.style.background = hex;
    b.dataset.hex = hex.toLowerCase();
    b.onclick = () => {
      const m = store.now.mark === 'dot' ? 'dot' : 'paw';
      store.set({ markInk: { [m]: hex } });
    };
    swEl.appendChild(b);
  }

  const clipsEl = $('#viewer-clips');
  for (const key of CLIP_KEYS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.dataset.vclip = key;
    b.textContent = CLIPS[key].label;
    b.onclick = () => {
      viewerState.clip = key;
      viewerState.clock = 0;
      syncViewerControls();
    };
    clipsEl.appendChild(b);
  }

  const dirOrder = [
    [5, '↖'], [4, '↑'], [3, '↗'],
    [6, '←'], [-1, '●'], [2, '→'],
    [7, '↙'], [0, '↓'], [1, '↘'],
  ];
  const dirsEl = $('#v-dirs');
  for (const [dIdx, glyph] of dirOrder) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = glyph;
    if (dIdx < 0) {
      b.disabled = true;
      b.style.opacity = '0.35';
    } else {
      b.dataset.dir = String(dIdx);
      b.onclick = () => {
        viewerState.dir = dIdx;
        syncViewerControls();
      };
    }
    dirsEl.appendChild(b);
  }

  $('#btn-sheet').onclick = () => openDrawer('drawer-sheet');
  $('#btn-viewer').onclick = () => openDrawer('drawer-viewer');
  $('#btn-prefs').onclick = () => openDrawer('drawer-prefs');
  $('#me').onclick = () => openDrawer('drawer-appear');
  $$('.close-drawer').forEach((b) => (b.onclick = () => openDrawer(null)));
  $$('[data-official-link]').forEach((a) => {
    a.onclick = (e) => {
      if (!store.isTauri) return;
      e.preventDefault();
      store.invoke('open_official_repo').catch(() => {});
    };
  });

  $('#power-toggle').onchange = (e) => store.set({ enabled: e.target.checked });
  $$('#mode-seg button').forEach((b) => {
    b.onclick = () => store.set({ behaviorMode: b.dataset.mode });
  });
  $$('#dock-row [data-dock]').forEach((b) => {
    b.onclick = () => store.emit('dock', { corner: b.dataset.dock });
  });

  $('#opt-lit').onchange = (e) => store.set({ lit: e.target.checked });
  $('#opt-sticker').onchange = (e) => store.set({ stickerBorder: e.target.checked });
  $('#opt-footprints').onchange = (e) => store.set({ footprints: e.target.checked });
  $('#opt-climb').onchange = (e) => store.set({ windowClimb: e.target.checked });
  const fpStyleEl = $('#opt-footprint-style');
  for (const [id, label] of Object.entries(FOOTPRINT_STYLES)) fpStyleEl.add(new Option(label, id));
  fpStyleEl.onchange = (e) => store.set({ footprintStyle: e.target.value });
  $('#opt-size').oninput = (e) => store.set({ sizePct: Number(e.target.value) });
  $('#opt-outline').oninput = (e) => store.set({ outlineScale: Number(e.target.value) });

  const updateDye = (field, val) => {
    const b = store.now.paopao;
    const prev = store.now.customColors?.[b] || {};
    store.set({ customColors: { [b]: { ...prev, [field]: val } } });
  };
  $('#dye-coat').oninput = (e) => updateDye('coat', e.target.value);
  $('#dye-accent').oninput = (e) => updateDye('accent', e.target.value);
  $('#dye-eye').oninput = (e) => updateDye('eye', e.target.value);
  $('#btn-reset-dye').onclick = () => {
    const b = store.now.paopao;
    store.set({ customColors: { [b]: { coat: null, accent: null, eye: null } } });
  };

  const flashLabel = (btn, text, fallback) => {
    btn.textContent = text;
    clearTimeout(btn._flashTimer);
    btn._flashTimer = setTimeout(() => { btn.textContent = fallback; }, 1400);
  };
  $('#btn-copy-share').onclick = async (e) => {
    const btn = e.currentTarget;
    const code = encodeShareCode(store.now);
    const inputEl = $('#share-code-input');
    inputEl.value = code;
    if (!store.isTauri && typeof history !== 'undefined') {
      try { history.replaceState(null, '', buildShareHash(code)); } catch {}
    }
    try {
      await navigator.clipboard?.writeText(code);
      flashLabel(btn, '已复制', '复制分享码');
    } catch {
      inputEl.select?.();
      flashLabel(btn, '已生成', '复制分享码');
    }
  };
  $('#btn-import-share').onclick = (e) => {
    const btn = e.currentTarget;
    const patch = decodeShareCode($('#share-code-input').value);
    if (!patch) {
      flashLabel(btn, '无效码', '导入');
      return;
    }
    store.set(patch);
    flashLabel(btn, '已导入', '导入');
  };

  $$('#prefs-tabs button').forEach((b) => {
    b.onclick = () => {
      $$('#prefs-tabs button').forEach((x) => x.classList.toggle('active', x === b));
      $$('.prefs-tab').forEach((p) => (p.style.display = p.dataset.tab === b.dataset.tab ? 'flex' : 'none'));
      if (b.dataset.tab === '1') drawMarkPreviews();
    };
  });

  $('#opt-dist').oninput = (e) => store.set({ followDistPx: Number(e.target.value) });
  $('#opt-op').oninput = (e) => store.set({ normalOpacityPct: Number(e.target.value) });
  $('#opt-textop').oninput = (e) => store.set({ textOpacityPct: Number(e.target.value) });
  $$('#speed-seg button').forEach((b) => (b.onclick = () => store.set({ speedMode: b.dataset.speed })));
  $$('#fps-seg button').forEach((b) => (b.onclick = () => store.set({ fpsCap: Number(b.dataset.fps) })));
  initDesktopControls(store, $);

  $$('#mark-seg button').forEach((b) => (b.onclick = () => store.set({ mark: b.dataset.mark })));
  $('#mark-match').onclick = () => {
    const m = store.now.mark === 'dot' ? 'dot' : 'paw';
    store.set({ markInk: { [m]: null } });
  };
  $('#opt-marksize').oninput = (e) => store.set({ markSize: Number(e.target.value) });
  $('#btn-actions-all').onclick = () => store.set({ off: [] });

  $('#opt-sound').onchange = (e) => {
    store.set({ sound: e.target.checked });
    if (e.target.checked) setTimeout(() => audio.playVoice(false), 180);
  };
  $('#opt-vol').oninput = (e) => store.set({ volume: Number(e.target.value) / 100 });
  $('#btn-test-sound').onclick = () => {
    if (!store.now.sound) store.set({ sound: true });
    audio.setConfig({ enabled: true, volume: store.now.volume, paopao: store.now.paopao });
    setTimeout(() => audio.playVoice(false), 120);
  };

  $('#v-play').onclick = () => { viewerState.playing = !viewerState.playing; syncViewerControls(); };
  $('#v-prev').onclick = () => stepViewer(-1);
  $('#v-next').onclick = () => stepViewer(1);
  $('#v-scrub').oninput = (e) => {
    const clip = CLIPS[viewerState.clip];
    viewerState.playing = false;
    const denom = clip.loop ? clip.frames : Math.max(1, clip.frames - 1);
    viewerState.clock = (Number(e.target.value) / denom) * clip.duration;
    syncViewerControls();
  };
  $$('#v-speeds button').forEach((b) => {
    b.onclick = () => { viewerState.speed = Number(b.dataset.spd); syncViewerControls(); };
  });

  $('#btn-export-gif').onclick = (e) => {
    const btn = e.currentTarget;
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = '导出中…';
    requestAnimationFrame(() => {
      try {
        const cfg = store.now;
        const clip = CLIPS[viewerState.clip];
        const yaw = ((viewerState.dir + 4) % 8 - 4) * (Math.PI / 4);
        const denom = clip.loop ? clip.frames : Math.max(1, clip.frames - 1);
        const delayMs = Math.max(20, Math.round((clip.duration * 1000) / (clip.frames * viewerState.speed)));
        const baseOpts = {
          ...renderOptsFor(cfg.paopao, cfg),
          state: viewerState.clip,
          width: 240,
          height: 240,
          x: 120,
          y: 165,
          groundShadow: true,
          enableFx: true,
        };
        const frames = [];
        for (let i = 0; i < clip.frames; i++) {
          const u = i / denom;
          const pose = clip.pose(u, cfg.paopao);
          pose.yaw = yaw;
          frames.push({ rgba: renderPaopaoCPU(pose, baseOpts), delayMs });
        }
        const bytes = encodeGif({ width: 240, height: 240, frames, loop: 0 });
        const url = URL.createObjectURL(new Blob([bytes], { type: 'image/gif' }));
        const a = document.createElement('a');
        a.download = `${cfg.paopao}_${viewerState.clip}.gif`;
        a.href = url;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } finally {
        btn.disabled = false;
        btn.textContent = '导出 GIF';
      }
    });
  };

  $('#btn-dl-sheet').onclick = () => {
    const canvas = $('#sheet-canvas');
    const a = document.createElement('a');
    a.download = `preview_${currentSheetPaopao}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  };

  const relPos = (e) => {
    const rect = stageWrap.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  stageWrap.addEventListener('pointermove', (e) => {
    const p = relPos(e);
    stageInput.cursorX = p.x;
    stageInput.cursorY = p.y;
  });
  stageWrap.addEventListener('pointerdown', (e) => {
    const p = relPos(e);
    stageInput.cursorX = p.x;
    stageInput.cursorY = p.y;
    if (e.button === 0) { stageInput.leftDown = true; stageInput.leftClicked = true; }
    else if (e.button === 1) { e.preventDefault(); stageInput.middleClicked = true; }
    else if (e.button === 2) { stageInput.rightClicked = true; }
  });
  window.addEventListener('pointerup', (e) => {
    if (e.button === 0) stageInput.leftDown = false;
  });
  stageWrap.addEventListener('contextmenu', (e) => e.preventDefault());
  stageWrap.addEventListener('wheel', (e) => {
    const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * 180 : e.deltaY;
    if (Math.abs(dy) >= 2) {
      stageInput.scrollDelta = Math.max(-2.0, Math.min(2.0, stageInput.scrollDelta + dy / 95));
    }
  }, { passive: true });
}

function stepViewer(delta) {
  const clip = CLIPS[viewerState.clip];
  viewerState.playing = false;
  const denom = clip.loop ? clip.frames : Math.max(1, clip.frames - 1);
  const curIdx = Math.round((viewerState.clock / clip.duration) * denom);
  const nextIdx = (curIdx + delta + clip.frames) % clip.frames;
  viewerState.clock = (nextIdx / denom) * clip.duration;
  syncViewerControls();
}

function syncViewerControls() {
  const clip = CLIPS[viewerState.clip];
  $$('#viewer-clips button').forEach((b) => b.classList.toggle('active', b.dataset.vclip === viewerState.clip));
  $$('#v-dirs button').forEach((b) => b.classList.toggle('active', Number(b.dataset.dir) === viewerState.dir));
  $$('#v-speeds button').forEach((b) => b.classList.toggle('active', Number(b.dataset.spd) === viewerState.speed));
  $('#v-play').textContent = viewerState.playing ? '暂停' : '播放';
  $('#v-scrub').max = String(clip.frames - 1);
}

function renderSheetDrawer(paopaoId) {
  currentSheetPaopao = paopaoId;
  $$('#sheet-paopao-seg button').forEach((b) => b.classList.toggle('active', b.dataset.spaopao === paopaoId));
  renderPreviewSheetToCanvas($('#sheet-canvas'), paopaoId, {
    ...renderOptsFor(paopaoId),
    cellW: 240,
    cellH: 240,
  });
}

const thumbnailKeys = new WeakMap();

function scheduleThumbnails(cfg) {
  function update(canvas, id, column, pose, opts) {
    const appearance = renderOptsFor(id, cfg);
    const key = JSON.stringify([id, column, appearance]);
    if (thumbnailKeys.get(canvas) === key) return;
    thumbnailKeys.set(canvas, key);
    PaopaoRig.draw(canvas.getContext('2d'), pose(), { thumbnail: true, column, ...appearance, ...opts });
  }

  update($('#me canvas'), cfg.paopao, 0, () => ({ ...restPose(), yaw: -24 * DEG2RAD }),
    { width: 104, height: 104, x: 52, y: 72, scale: 1.15, groundShadow: false });
  for (const card of $$('#quick-paopaos .paopao-card')) {
    const id = card.dataset.paopao;
    card.classList.toggle('active', id === cfg.paopao);
    update(card.querySelector('canvas'), id, 1, () => ({ ...restPose(), yaw: -30 * DEG2RAD }),
      { width: 112, height: 112, x: 56, y: 78, scale: 1.08, groundShadow: true });
  }

  for (const btn of $$('#moves .move-btn')) {
    const index = QUICK_MOVES.findIndex(m => m.id === btn.dataset.clip);
    const mv = QUICK_MOVES[index];
    update(btn.querySelector('canvas'), cfg.paopao, index + 2,
      () => ({ ...CLIPS[mv.id].pose(mv.u, cfg.paopao), yaw: -32 * DEG2RAD }),
      { width: 160, height: 140, x: 80, y: 100, scale: 0.96, groundShadow: true, enableFx: true });
  }
}

function drawMarkPreviews() {
  const cfg = store.now;
  const ink = cfg.mark === 'own' ? null : (cfg.markInk?.[cfg.mark] || null);
  const sz = Math.round(28 * Math.sqrt(cfg.sizePct / 100) * cfg.markSize);
  for (const id of ['#mark-prev-light', '#mark-prev-dark']) {
    const c = $(id);
    if (!c) continue;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    ClickMark.draw(ctx, { x: c.width * 0.5, y: c.height * 0.52, size: sz, mark: cfg.mark, paopao: cfg.paopao, ink });
  }
}

let bridgeRequest = 0;
let bridgeKey;
async function refreshBridgeCard() {
  const request = ++bridgeRequest;
  const stripEl = $('#status-strip');
  const actionsEl = $('#bridge-actions');
  const rendererBadge = `<span class="badge ok">${PaopaoRig.backend === 'webgl-3d-sdf' ? 'WebGL 3D SDF' : 'CPU 3D SDF'}</span>`;
  if (!store.isTauri) {
    stripEl.innerHTML = rendererBadge + `<span class="badge">Web</span>`;
    actionsEl.innerHTML = `<a class="action-link" href="./overlay.html">全屏试玩</a>`;
    return;
  }

  try {
    const st = await store.invoke('get_bridge_status');
    if (request !== bridgeRequest) return;
    const key = JSON.stringify([rendererBadge, st?.connected, st?.backend, st?.message, st?.canInstallGnomeExt, st?.extensionInstalled, st?.extensionOutdated]);
    if (bridgeKey === key) return;
    bridgeKey = key;
    actionsEl.replaceChildren();
    stripEl.innerHTML = rendererBadge + `<span class="badge ${st?.connected ? 'ok' : 'warn'}">${st?.backend || 'Linux'}: ${st?.connected ? '已连接' : '未连接'}</span>`;
    if (st?.message) actionsEl.textContent = st.message;
    if (st?.canInstallGnomeExt) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'action-link';
      btn.textContent = st.extensionOutdated ? '更新扩展' : st.extensionInstalled ? '重新启用 GNOME 扩展' : '安装 GNOME 扩展';
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = '安装中…';
        try {
          const result = await store.invoke('install_gnome_extension');
          if (result !== 'OK') {
            btn.textContent = '已安装，请在 GNOME 扩展中启用，必要时注销后重登';
            btn.disabled = false;
            return;
          }
        } catch (err) {
          btn.textContent = '安装失败，点击重试';
          btn.title = String(err);
          btn.disabled = false;
          return;
        }
        btn.disabled = false;
        bridgeKey = null;
        refreshBridgeCard();
      };
      actionsEl.appendChild(btn);
    }
  } catch {}
}

function syncUI(cfg) {
  PaopaoRig.prepareMotion(cfg, stageTeam.ids);
  const info = getPaopao(cfg.paopao);
  document.documentElement.style.setProperty('--accent', info.accentSwatch);
  $('#hero-title').textContent = `${info.name} · ${info.enName}`;

  $('#power-toggle').checked = cfg.enabled;
  $('#power-label').textContent = cfg.enabled ? '已启用' : '已暂停';

  $$('#mode-seg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === cfg.behaviorMode));
  $('#dock-row').style.display = cfg.behaviorMode === 'stationary' ? 'flex' : 'none';
  const hasPerch = cfg.behaviorMode === 'perch' || cfg.team.slice(1, cfg.teamCount).some(m => m.mode === 'perch');
  $('#climb-row').style.display = hasPerch ? 'flex' : 'none';
  $('#opt-climb').checked = cfg.windowClimb;

  $('#opt-lit').checked = cfg.lit;
  $('#opt-sticker').checked = cfg.stickerBorder;
  $('#opt-footprints').checked = cfg.footprints;
  $('#footprint-style-row').style.display = cfg.footprints ? 'flex' : 'none';
  $('#opt-footprint-style').value = cfg.footprintStyle;
  $('#opt-size').value = cfg.sizePct;
  $('#lbl-size').textContent = `${cfg.sizePct}%`;
  $('#opt-outline').value = cfg.outlineScale;
  $('#lbl-outline').textContent = `${cfg.outlineScale.toFixed(1)}×`;

  const custom = cfg.customColors?.[cfg.paopao] || {};
  $('#dye-coat').value = custom.coat || info.swatch;
  $('#dye-accent').value = custom.accent || info.accentSwatch;
  $('#dye-eye').value = custom.eye || info.eyeSwatch;

  $('#team-count').textContent = cfg.teamCount + ' / ' + PAOPAO_LIST.length;
  $$('#team-size button').forEach((b, i) => {
    b.classList.toggle('active', i + 1 === cfg.teamCount);
    b.setAttribute('aria-pressed', String(i + 1 === cfg.teamCount));
  });
  $$('#team-rows .box-row').forEach((row, i) => {
    row.style.display = i < cfg.teamCount ? 'flex' : 'none';
    for (const sel of row.querySelectorAll('select')) {
      const key = sel.dataset.key;
      sel.value = key === 'behaviorMode' ? cfg.behaviorMode : cfg.team[i][key];
    }
  });
  $('#opt-dist').value = cfg.followDistPx;
  $('#lbl-dist').textContent = `${cfg.followDistPx}px`;
  $('#opt-op').value = cfg.normalOpacityPct;
  $('#lbl-op').textContent = `${cfg.normalOpacityPct}%`;
  $('#opt-textop').value = cfg.textOpacityPct;
  $('#lbl-textop').textContent = `${cfg.textOpacityPct}%`;
  $$('#speed-seg button').forEach((b) => b.classList.toggle('active', b.dataset.speed === cfg.speedMode));
  $$('#fps-seg button').forEach((b) => b.classList.toggle('active', Number(b.dataset.fps) === cfg.fpsCap));


  $$('#mark-seg button').forEach((b) => b.classList.toggle('active', b.dataset.mark === cfg.mark));
  $('#mark-look-box').style.display = cfg.mark === 'own' ? 'none' : 'flex';
  const curInk = cfg.mark === 'dot' ? cfg.markInk?.dot : cfg.markInk?.paw;
  $$('#mark-swatches .swatch').forEach((s) => s.classList.toggle('active', s.dataset.hex === curInk));
  $('#opt-marksize').value = cfg.markSize;
  $('#lbl-marksize').textContent = `${cfg.markSize.toFixed(1)}×`;

  $$('#actions-list input[data-act]').forEach((inp) => {
    inp.checked = !cfg.off.includes(inp.dataset.act);
  });

  $('#opt-sound').checked = cfg.sound;
  $('#opt-vol').value = Math.round(cfg.volume * 100);
  $('#lbl-vol').textContent = `${Math.round(cfg.volume * 100)}%`;


  if (!stageSound()) audio.syncLoop('');
  audio.setConfig({ enabled: cfg.sound, volume: cfg.volume, paopao: cfg.paopao });
  scheduleThumbnails(cfg);
  if (activeDrawer === 'drawer-prefs') drawMarkPreviews();
  if (activeDrawer === 'drawer-sheet') renderSheetDrawer(cfg.paopao);
}

const shouldRender = createFrameGate();
let lastTs = performance.now();
let stageFrame = null;
let lastStageClip = null;
function syncStage() {
  if (document.hidden || activeDrawer === 'drawer-sheet') {
    if (stageFrame !== null) cancelAnimationFrame(stageFrame);
    stageFrame = null;
    audio.syncLoop('');
  } else if (stageFrame === null) {
    lastTs = performance.now();
    stageFrame = requestAnimationFrame(stageLoop);
  }
}

document.addEventListener('visibilitychange', syncStage);

function stageLoop(ts) {
  stageFrame = requestAnimationFrame(stageLoop);
  if (!shouldRender(ts, store.now.fpsCap)) return;
  const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
  lastTs = ts;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = stageWrap.clientWidth || 500;
  const h = stageWrap.clientHeight || 380;
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (stageCanvas.width !== pw || stageCanvas.height !== ph) {
    stageCanvas.width = pw;
    stageCanvas.height = ph;
    stageCtrl.setPosition(w * 0.5, h * 0.56);
    stageCtrl.facingYaw = -0.45;
    stageInput.cursorX = w * 0.5 - 24;
    stageInput.cursorY = h * 0.56 + 42;
  }

  stageCtx.setTransform(1, 0, 0, 1, 0, 0);
  stageCtx.clearRect(0, 0, pw, ph);

  const cfg = store.now;
  if (viewerState.open) {
    const clip = CLIPS[viewerState.clip];
    const totalDur = clip.duration + (clip.loop ? 0 : 0.45);
    if (viewerState.playing) viewerState.clock = (viewerState.clock + dt * viewerState.speed) % totalDur;
    const u = Math.min(viewerState.clock / clip.duration, 1);
    const pose = clip.pose(u, cfg.paopao);
    pose.yaw = ((viewerState.dir + 4) % 8 - 4) * (Math.PI / 4);

    const cx = pw * 0.5, cy = ph * 0.65;
    const rad = Math.min(pw, ph) * 0.28;
    stageCtx.fillStyle = '#dcdcd9';
    stageCtx.beginPath();
    stageCtx.ellipse(cx, cy, rad, rad * 0.36, 0, 0, Math.PI * 2);
    stageCtx.fill();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const isCur = i === viewerState.dir;
      stageCtx.fillStyle = isCur ? getPaopao(cfg.paopao).accentSwatch : '#b5b5b0';
      stageCtx.beginPath();
      stageCtx.ellipse(cx + Math.sin(a) * rad * 0.88, cy + Math.cos(a) * rad * 0.88 * 0.36, (isCur ? 7 : 3.2) * dpr, (isCur ? 7 : 3.2) * dpr * 0.38, 0, 0, Math.PI * 2);
      stageCtx.fill();
    }

    const box = Math.round(Math.min(pw, ph) * 0.72);
    PaopaoRig.draw(stageCtx, pose, {
      ...renderOptsFor(cfg.paopao, cfg),
      live: true,
      state: viewerState.clip,
      width: box,
      height: box,
      dstWidth: box,
      dstHeight: box,
      x: pw * 0.5,
      y: ph * 0.65,
      groundShadow: true,
      enableFx: true,
    });

    const denom = clip.loop ? clip.frames : Math.max(1, clip.frames - 1);
    const frameIdx = Math.min(clip.frames - 1, Math.round(u * denom));
    const count = `${frameIdx + 1} / ${clip.frames}`;
    if ($('#v-frame').textContent !== count) {
      $('#v-scrub').value = String(frameIdx);
      $('#v-frame').textContent = count;
    }
    lastStageClip = null;
    if (stageStateEl.textContent !== clip.label) stageStateEl.textContent = clip.label;
    return;
  }

  const box = Math.round(Math.min(260, Math.min(w, h) * 0.64, w / (0.8 * cfg.teamCount)) * dpr * (0.7 + 0.3 * (cfg.sizePct / 100)));
  const members = stageTeam.update(dt, stageInput, {
    team: cfg.team, teamCount: cfg.teamCount,
    paopao: cfg.paopao,
    behaviorMode: cfg.behaviorMode,
    windowClimb: cfg.windowClimb,
    followDistPx: Math.min(cfg.followDistPx, Math.max(36, Math.min(w - 140, h - 145) * 0.5)),
    boxSizePx: box / dpr,
    speedMode: cfg.speedMode,
    offActions: cfg.off,
    lateNight: isLateNight(),
    bounds: { minX: 70, minY: 90, maxX: Math.max(80, w - 70), maxY: Math.max(100, h - 55) },
  });
  stageInput.leftClicked = stageInput.rightClicked = stageInput.middleClicked = false;
  stageInput.scrollDelta = 0;

  stageFx.sampleTeam(members, dt, cfg.footprints, box / dpr, cfg.footprintStyle);
  stageFx.step(dt);
  const stageAlpha = cfg.normalOpacityPct / 100;
  stageFx.drawFootprints(stageCtx, dpr, stageAlpha);

  const out = members[0];
  if (stageSound()) audio.syncTeamLoops(members);

  for (const member of depthOrder(members)) PaopaoRig.draw(stageCtx, member.pose, {
    ...renderOptsFor(member.paopao, cfg),
    slot: stageTeam.controllers[member.slot],
    state: member.state,
    phase: member.phase,
    live: true,
    width: box,
    height: box,
    dstWidth: box,
    dstHeight: box,
    x: member.x * dpr,
    y: member.y * dpr,
    groundShadow: true,
    enableFx: true,
    masterAlpha: stageAlpha,
  });

  const clipMeta = CLIPS[out.state];
  const label = clipMeta ? clipMeta.label : out.state === 'social' ? '偶遇' : out.state;
  if (lastStageClip === out.state) return;
  lastStageClip = out.state;
  stageStateEl.textContent = label;
  $$('#moves .move-btn').forEach((b) => b.classList.toggle('on', b.dataset.clip === out.state));
}

const applyShareHash = () => {
  const patch = readShareHash(window.location.hash);
  if (patch) store.set(patch);
};
applyShareHash();
window.addEventListener('hashchange', applyShareHash);

initUI();
initAutostart(store, $('#autostart-row'), $('#opt-autostart'), $('#autostart-hint'));
syncViewerControls();
store.on(syncUI);
store.listen('demo', p => {
  if (p?.clip && !p.fromPanel) stageTeam.triggerDemo(p.clip, p.duration);
});
store.listen('open_about', () => {
  if (activeDrawer !== 'drawer-prefs') openDrawer('drawer-prefs');
  const sysTab = $('#prefs-tabs button[data-tab="3"]');
  if (sysTab) sysTab.click();
  $('#prefs-about-box')?.scrollIntoView({ behavior: 'smooth', block: 'end' });
});
syncUI(store.now);
// Let WebKit paint the controls before compiling shaders or generating previews.
requestAnimationFrame(() => {
  syncStage();
  requestAnimationFrame(() => {
    store.listen('bridge_status', refreshBridgeCard).then(refreshBridgeCard, refreshBridgeCard);
    const brandCtx = $('#brand-canvas').getContext('2d');
    const bp = restPose(); bp.yaw = -24 * DEG2RAD;
    PaopaoRig.draw(brandCtx, bp, { thumbnail: true, column: 0, paopao: 'dusk', width: 104, height: 104, x: 52, y: 72, scale: 1.15, groundShadow: false, outlineScale: 1, stickerBorder: true });
  });
});
