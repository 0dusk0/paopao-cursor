import { PAOPAO_LIST } from '../engine/paopao_catalog.js';

const STORAGE_KEY = 'paopao-cursor:v1';
const SENDER_ID = Math.random().toString(36).slice(2);
const ALL_ACTIONS = ['click', 'drag', 'scroll', 'shake', 'purr', 'rest', 'stretch', 'busy', 'social'];
const HEX_RE = /^#[0-9a-f]{6}$/i;

export const TEAM_ACTIONS = ['auto', 'idle', 'walk', 'run', 'happyHop', 'sleep', 'loading'];
export const TEAM_MODES = { inherit: '随队', follow: '跟随', roam: '散步', stationary: '停驻', perch: '趴窗口栏' };
export const FOOTPRINT_STYLES = {
  auto: '跟随角色',
  dusk: '青绿墨点',
  shu: '嫩绿小芽',
  nian: '朱红火星',
  si: '浅蓝花点',
  ling: '清酒涟漪',
  wang: '黑白棋子',
};

export const ACTION_META = [
  { id: 'click',   label: '点击扑跳' },
  { id: 'drag',    label: '拖拽前推' },
  { id: 'scroll',  label: '滚轮翻滚' },
  { id: 'stretch', label: '中键拉长豆' },
  { id: 'purr',    label: '轻抚开心' },
  { id: 'shake',   label: '晃动眩晕' },
  { id: 'rest',    label: '自动休眠' },
  { id: 'busy',    label: '忙碌转轮' },
  { id: 'social',  label: '兄妹互动' },
];

function validHex(v) {
  return typeof v === 'string' && HEX_RE.test(v) ? v.toLowerCase() : null;
}

export function normalizeSettings(raw = {}) {
  const paopao = PAOPAO_LIST.includes(raw.paopao) ? raw.paopao : 'dusk';
  const fullscreenMode = ['games', 'all', 'off'].includes(raw.fullscreenMode)
    ? raw.fullscreenMode : raw.hideInFullscreen === false ? 'off' : 'all';
  const whitelist = Array.isArray(raw.fullscreenWhitelist) ? raw.fullscreenWhitelist : [];
  const customColors = {};
  for (const id of PAOPAO_LIST) {
    const c = raw.customColors?.[id] || {};
    customColors[id] = {
      coat: validHex(c.coat),
      accent: validHex(c.accent),
      eye: validHex(c.eye),
    };
  }
  return {
    paopao,
    teamCount: Math.min(PAOPAO_LIST.length, Math.max(1, Math.round(Number(raw.teamCount) || 1))),
    team: PAOPAO_LIST.map((_, i) => {
      const row = raw.team?.[i];
      return {
        paopao: i && PAOPAO_LIST.includes(row?.paopao) ? row.paopao :
          PAOPAO_LIST[(PAOPAO_LIST.indexOf(paopao) + i) % PAOPAO_LIST.length],
        mode: i && Object.hasOwn(TEAM_MODES, row?.mode) ? row.mode : 'inherit',
        action: TEAM_ACTIONS.includes(row?.action) ? row.action : 'auto',
      };
    }),
    enabled: raw.enabled !== false,
    sizePct: Math.min(250, Math.max(40, Math.round(Number(raw.sizePct) || 100))),
    outlineScale: Number.isFinite(Number(raw.outlineScale)) ? Math.min(2.0, Math.max(0, Number(raw.outlineScale))) : 1.0,
    lit: raw.lit !== false,
    stickerBorder: raw.stickerBorder !== false,
    footprints: raw.footprints === true,
    windowClimb: raw.windowClimb === true,
    footprintStyle: Object.hasOwn(FOOTPRINT_STYLES, raw.footprintStyle) ? raw.footprintStyle : 'auto',
    behaviorMode: ['follow', 'roam', 'stationary', 'perch'].includes(raw.behaviorMode) ? raw.behaviorMode : 'follow',
    followDistPx: Math.min(340, Math.max(36, Math.round(Number(raw.followDistPx) || 56))),
    speedMode: raw.speedMode === 'normal' ? 'normal' : 'turbo',
    fpsCap: [30, 60, 120].includes(Number(raw.fpsCap)) ? Number(raw.fpsCap) : 60,
    normalOpacityPct: Math.min(100, Math.max(15, Math.round(Number(raw.normalOpacityPct) || 100))),
    textOpacityPct: Math.min(100, Math.max(15, Math.round(Number(raw.textOpacityPct) || 40))),
    hideInFullscreen: fullscreenMode !== 'off',
    fullscreenMode,
    fullscreenWhitelist: [...new Set(whitelist.filter(v => typeof v === 'string' && v.trim()).map(v => v.trim().toLowerCase()))],
    hideFromCapture: raw.hideFromCapture === true,
    mark: ['own', 'paw', 'dot'].includes(raw.mark) ? raw.mark : 'own',
    markInk: {
      paw: validHex(raw.markInk?.paw),
      dot: validHex(raw.markInk?.dot),
    },
    markSize: Number.isFinite(Number(raw.markSize)) ? Math.min(1.5, Math.max(0.7, Number(raw.markSize))) : 1.0,
    sound: raw.sound === true,
    volume: Number.isFinite(Number(raw.volume)) ? Math.min(1, Math.max(0, Number(raw.volume))) : 0.75,
    hotkey: typeof raw.hotkey === 'string' ? raw.hotkey : 'Alt+Shift+D',
    off: Array.isArray(raw.off) ? ALL_ACTIONS.filter((a) => raw.off.includes(a)) : [],
    customColors,
    stationaryPos: raw.stationaryPos && Number.isFinite(raw.stationaryPos.x) && Number.isFinite(raw.stationaryPos.y)
      ? { x: raw.stationaryPos.x, y: raw.stationaryPos.y,
          ...(Number.isFinite(raw.stationaryPos.globalX) && Number.isFinite(raw.stationaryPos.globalY)
            ? { globalX: raw.stationaryPos.globalX, globalY: raw.stationaryPos.globalY } : {}) }
      : null,
  };
}

function validSnapshot(value) {
  return value && PAOPAO_LIST.includes(value.paopao) && typeof value.enabled === 'boolean';
}

export function createSettingsStore() {
  let state;
  try {
    state = normalizeSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'));
  } catch {
    state = normalizeSettings({});
  }

  function changed(raw) {
    const next = normalizeSettings(raw);
    if (JSON.stringify(state) === JSON.stringify(next)) return false;
    state = next;
    return true;
  }

  const listeners = new Set();
  const notify = () => {
    for (const fn of listeners) fn(state);
  };

  const tauri = typeof window !== 'undefined' ? window.__TAURI__ : null;
  let bc = null;
  if (!tauri?.event && typeof BroadcastChannel !== 'undefined') {
    bc = new BroadcastChannel(STORAGE_KEY);
    bc.onmessage = (ev) => {
      if (ev.data?.from !== SENDER_ID && !ev.data?.event && validSnapshot(ev.data?.now)) {
        if (changed(ev.data.now)) notify();
      }
    };
  }

  if (tauri?.event?.listen) {
    tauri.event.listen('settings', ({ payload }) => {
      if (payload && payload.from !== SENDER_ID && validSnapshot(payload.now)) {
        if (!changed(payload.now)) return;
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
        notify();
      }
    }).catch(() => {});
    tauri.event.listen('tray_patch', ({ payload }) => {
      if (payload && typeof payload === 'object') {
        set(payload);
      }
    }).catch(() => {});
  }

  function set(patch) {
    const merged = {
      ...state,
      ...patch,
      markInk: patch.markInk ? { ...state.markInk, ...patch.markInk } : state.markInk,
      customColors: patch.customColors ? { ...state.customColors, ...patch.customColors } : state.customColors,
    };
    if ('hideInFullscreen' in patch && !('fullscreenMode' in patch)) merged.fullscreenMode = patch.hideInFullscreen ? 'all' : 'off';
    if (!changed(merged)) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
    if (bc) bc.postMessage({ from: SENDER_ID, now: state });
    if (tauri?.event?.emit) {
      tauri.event.emit('settings', { from: SENDER_ID, now: state }).catch(() => {});
    }
    notify();
    return state;
  }

  function on(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  const isTauriEnv = typeof window !== 'undefined' && !!(
    window.__TAURI__?.core?.invoke ||
    window.__TAURI_INTERNALS__ ||
    window.location.protocol === 'tauri:' ||
    window.location.hostname === 'tauri.localhost'
  );

  return {
    get now() { return state; },
    set,
    on,
    isTauri: isTauriEnv,
    invoke(cmd, args) {
      if (!tauri?.core?.invoke) return Promise.resolve(null);
      return tauri.core.invoke(cmd, args);
    },
    emit(evt, payload) {
      if (tauri?.event?.emit) return tauri.event.emit(evt, payload);
      if (bc) bc.postMessage({ from: SENDER_ID, event: evt, payload });
      return Promise.resolve();
    },
    listen(evt, fn) {
      if (tauri?.event?.listen) {
        return tauri.event.listen(evt, (e) => fn(e.payload));
      }
      if (bc) {
        const receive = ({ data }) => {
          if (data?.from !== SENDER_ID && data?.event === evt) fn(data.payload);
        };
        bc.addEventListener('message', receive);
        return Promise.resolve(() => bc.removeEventListener('message', receive));
      }
      return Promise.resolve(() => {});
    },
  };
}
