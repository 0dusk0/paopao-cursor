import dusk from './paopao_species/dusk.js';
import shu from './paopao_species/shu.js';
import nian from './paopao_species/nian.js';
import si from './paopao_species/si.js';
import ling from './paopao_species/ling.js';
import longnian from './paopao_species/longnian.js';
import wang from './paopao_species/wang.js';
import { hexToRgb01 } from './paopao_species/color.js';

export { hexToRgb01 };

export function rgb01ToHex([r, g, b]) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}

export function mixRgb(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function luminance(rgb) {
  return 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2];
}

export function deriveShadingTriad(hex, coolShadow = true) {
  const base = hexToRgb01(hex);
  const lum = luminance(base);
  const litAmt = lum < 0.35 ? 0.24 : lum > 0.8 ? 0.35 : 0.26;
  const lit = mixRgb(base, [1, 1, 1], litAmt);
  const shadTint = coolShadow ? [0.64, 0.70, 0.76] : [0.74, 0.65, 0.62];
  const shad = [
    base[0] * (0.68 + 0.22 * shadTint[0]),
    base[1] * (0.68 + 0.22 * shadTint[1]),
    base[2] * (0.68 + 0.22 * shadTint[2]),
  ];
  return { base, lit, shad };
}

const species = [dusk, shu, nian, si, ling, longnian, wang];
export const PAOPAO_LIST = Object.freeze(species.map(s => s.id));
export const PAOPAOS = Object.freeze(Object.fromEntries(species.map((s, index) => {
  if (s.index !== index || PAOPAO_LIST.indexOf(s.id) !== index) throw new Error('Invalid species index ' + s.id);
  return [s.id, s];
})));

export function getPaopao(id) {
  return Object.hasOwn(PAOPAOS, id) ? PAOPAOS[id] : PAOPAOS.dusk;
}
