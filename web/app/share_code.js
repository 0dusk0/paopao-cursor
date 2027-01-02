import { PAOPAO_LIST } from '../engine/paopao_catalog.js';
import { TEAM_ACTIONS, TEAM_MODES, normalizeSettings } from './settings_store.js';

const HEX_RE = /^#[0-9a-f]{6}$/i;
const MODE_KEYS = Object.keys(TEAM_MODES);

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code) {
  const cleaned = code.replace(/-/g, '+').replace(/_/g, '/');
  const pad = cleaned.length % 4 ? '='.repeat(4 - (cleaned.length % 4)) : '';
  const bin = atob(cleaned + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function cleanHex(v) {
  return typeof v === 'string' && HEX_RE.test(v) ? v.toLowerCase() : null;
}

export function encodeShareCode(rawCfg) {
  const cfg = normalizeSettings(rawCfg);
  const payload = {
    v: 1,
    p: PAOPAO_LIST.indexOf(cfg.paopao),
    n: cfg.teamCount,
  };
  if (cfg.teamCount > 1) {
    payload.t = cfg.team.slice(0, cfg.teamCount).map((m) => [
      PAOPAO_LIST.indexOf(m.paopao),
      Math.max(0, MODE_KEYS.indexOf(m.mode)),
      Math.max(0, TEAM_ACTIONS.indexOf(m.action)),
    ]);
  } else if (cfg.team[0]?.action && cfg.team[0].action !== 'auto') {
    payload.t = [[payload.p, 0, Math.max(0, TEAM_ACTIONS.indexOf(cfg.team[0].action))]];
  }
  const dyes = {};
  for (const id of PAOPAO_LIST) {
    const c = cfg.customColors?.[id];
    if (c && (c.coat || c.accent || c.eye)) {
      dyes[PAOPAO_LIST.indexOf(id)] = [c.coat || '', c.accent || '', c.eye || ''];
    }
  }
  if (Object.keys(dyes).length) payload.d = dyes;
  return toBase64Url(JSON.stringify(payload));
}

export function decodeShareCode(input) {
  if (typeof input !== 'string') return null;
  let token = input.trim();
  if (!token) return null;
  const hashIdx = token.indexOf('#p=');
  if (hashIdx >= 0) token = token.slice(hashIdx + 3);
  else if (token.startsWith('p=')) token = token.slice(2);
  token = token.split(/[&#\s]/)[0];
  if (!token || !/^[A-Za-z0-9_-]+$/.test(token) || token.length > 2048) return null;

  try {
    const data = JSON.parse(fromBase64Url(token));
    if (!data || typeof data !== 'object' || data.v !== 1) return null;
    const pIdx = Number(data.p);
    if (!Number.isInteger(pIdx) || pIdx < 0 || pIdx >= PAOPAO_LIST.length) return null;
    const paopao = PAOPAO_LIST[pIdx];
    const teamCount = Number.isInteger(data.n) && data.n >= 1 && data.n <= PAOPAO_LIST.length ? data.n : 1;

    const customColors = {};
    for (const id of PAOPAO_LIST) customColors[id] = { coat: null, accent: null, eye: null };
    if (data.d && typeof data.d === 'object' && !Array.isArray(data.d)) {
      for (const [k, vals] of Object.entries(data.d)) {
        const idx = Number(k);
        if (!Number.isInteger(idx) || idx < 0 || idx >= PAOPAO_LIST.length || !Array.isArray(vals)) continue;
        customColors[PAOPAO_LIST[idx]] = {
          coat: cleanHex(vals[0]),
          accent: cleanHex(vals[1]),
          eye: cleanHex(vals[2]),
        };
      }
    }

    const base = normalizeSettings({ paopao, teamCount, customColors });
    if (Array.isArray(data.t)) {
      for (let i = 0; i < Math.min(data.t.length, PAOPAO_LIST.length); i++) {
        const row = data.t[i];
        if (!Array.isArray(row)) continue;
        const memberIdx = Number(row[0]);
        const modeIdx = Number(row[1]);
        const actionIdx = Number(row[2]);
        if (i > 0 && Number.isInteger(memberIdx) && memberIdx >= 0 && memberIdx < PAOPAO_LIST.length) {
          base.team[i].paopao = PAOPAO_LIST[memberIdx];
        }
        if (i > 0 && Number.isInteger(modeIdx) && modeIdx >= 0 && modeIdx < MODE_KEYS.length) {
          base.team[i].mode = MODE_KEYS[modeIdx];
        }
        if (Number.isInteger(actionIdx) && actionIdx >= 0 && actionIdx < TEAM_ACTIONS.length) {
          base.team[i].action = TEAM_ACTIONS[actionIdx];
        }
      }
    }

    return {
      paopao: base.paopao,
      teamCount: base.teamCount,
      team: base.team,
      customColors: base.customColors,
    };
  } catch {
    return null;
  }
}

export function readShareHash(hash = typeof window !== 'undefined' ? window.location.hash : '') {
  if (typeof hash !== 'string' || !hash.includes('p=')) return null;
  return decodeShareCode(hash);
}

export function buildShareHash(code) {
  return `#p=${code}`;
}
