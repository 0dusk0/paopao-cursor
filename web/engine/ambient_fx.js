const FOOTPRINT_CAP = 40;
const MAX_SLOTS = 8;
const TAU = Math.PI * 2;

export function isLateNight(now = new Date()) {
  const mins = now.getHours() * 60 + now.getMinutes();
  return mins >= 1410 || mins < 330;
}

export class AmbientFx {
  constructor() {
    this._footprints = Array.from({ length: FOOTPRINT_CAP }, () => ({
      active: false,
      x: 0,
      y: 0,
      age: 0,
      life: 0.85,
      size: 10,
      yaw: 0,
      paopao: 'dusk',
      alt: 0,
    }));
    this._fpCursor = 0;

    this._prevX = new Float64Array(MAX_SLOTS);
    this._prevY = new Float64Array(MAX_SLOTS);
    this._prevValid = new Uint8Array(MAX_SLOTS);
    this._stepDist = new Float64Array(MAX_SLOTS);
    this._stepAlt = new Uint8Array(MAX_SLOTS);
    this._boundsFp = { minX: 0, minY: 0, maxX: 0, maxY: 0, count: 0 };
    this.footprintCount = 0;
  }

  get activeCount() {
    return this.footprintCount;
  }

  clear() {
    for (let i = 0; i < FOOTPRINT_CAP; i++) this._footprints[i].active = false;
    this._prevValid.fill(0);
    this._stepDist.fill(0);
    this.footprintCount = 0;
  }

  spawnFootprint(x, y, paopao, size, yaw, alt) {
    const p = this._footprints[this._fpCursor];
    this._fpCursor = (this._fpCursor + 1) % FOOTPRINT_CAP;
    p.active = true;
    p.x = x;
    p.y = y;
    p.age = 0;
    p.life = paopao === 'ling' ? 0.95 : 0.82;
    p.size = size;
    p.yaw = yaw;
    p.paopao = paopao;
    p.alt = alt & 1;
  }

  sampleTeam(members, dt, footprintsOn, boxSizePx, footprintStyle = 'auto') {
    const safeDt = Math.max(0.001, dt);
    const scale = Math.max(0.5, boxSizePx / 204);
    for (let i = 0; i < members.length && i < MAX_SLOTS; i++) {
      const m = members[i];
      if (!this._prevValid[i]) {
        this._prevX[i] = m.x;
        this._prevY[i] = m.y;
        this._prevValid[i] = 1;
        continue;
      }
      const dx = m.x - this._prevX[i];
      const dy = m.y - this._prevY[i];
      this._prevX[i] = m.x;
      this._prevY[i] = m.y;
      if (!footprintsOn) {
        this._stepDist[i] = 0;
        continue;
      }
      const dist = Math.hypot(dx, dy);
      const speed = dist / safeDt;
      const fast = m.state === 'run' || (m.state === 'walk' && speed > 135);
      if (!fast) {
        this._stepDist[i] *= Math.exp(-safeDt * 6);
        continue;
      }
      this._stepDist[i] += dist;
      const stride = (m.state === 'run' ? 40 : 52) * scale;
      if (this._stepDist[i] >= stride) {
        this._stepDist[i] -= stride;
        const alt = this._stepAlt[i] ^ 1;
        this._stepAlt[i] = alt;
        const yaw = m.pose?.yaw || 0;
        const side = (alt ? 1 : -1) * 9 * scale;
        const fx = m.x + Math.cos(yaw) * side;
        const fy = m.y + 4 * scale - Math.sin(yaw) * side * 0.35;
        const style = footprintStyle && footprintStyle !== 'auto' ? footprintStyle : m.paopao;
        this.spawnFootprint(fx, fy, style, 9.5 * scale, yaw, alt);
      }
    }
    for (let i = members.length; i < MAX_SLOTS; i++) {
      this._prevValid[i] = 0;
      this._stepDist[i] = 0;
    }
  }

  step(dt) {
    let fpCount = 0;
    for (let i = 0; i < FOOTPRINT_CAP; i++) {
      const p = this._footprints[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) p.active = false;
      else fpCount++;
    }
    this.footprintCount = fpCount;
  }

  footprintBounds() {
    const b = this._boundsFp;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, count = 0;
    for (let i = 0; i < FOOTPRINT_CAP; i++) {
      const p = this._footprints[i];
      if (!p.active) continue;
      const pad = p.size * 2.6;
      if (p.x - pad < minX) minX = p.x - pad;
      if (p.y - pad < minY) minY = p.y - pad;
      if (p.x + pad > maxX) maxX = p.x + pad;
      if (p.y + pad > maxY) maxY = p.y + pad;
      count++;
    }
    b.minX = minX; b.minY = minY; b.maxX = maxX; b.maxY = maxY; b.count = count;
    return b;
  }

  drawFootprints(ctx, dpr, masterAlpha, offsetX = 0, offsetY = 0) {
    if (!this.footprintCount || masterAlpha <= 0.01) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    for (let i = 0; i < FOOTPRINT_CAP; i++) {
      const p = this._footprints[i];
      if (!p.active) continue;
      const u = p.age / p.life;
      const alpha = (1 - u) * (1 - u) * 0.78 * masterAlpha;
      if (alpha <= 0.005) continue;
      const x = p.x - offsetX;
      const y = p.y - offsetY;
      const r = p.size;
      ctx.globalAlpha = alpha;

      if (p.paopao === 'dusk') {
        const spread = 0.88 + 0.34 * u;
        const flip = p.alt ? 1 : -1;
        const rot = p.yaw * 0.28 + flip * 0.22;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.globalAlpha = alpha * 0.34;
        ctx.fillStyle = '#30b2c4';
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.18 * spread, r * 0.78 * spread, 0, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = alpha * 0.92;
        ctx.fillStyle = '#148495';
        ctx.beginPath();
        ctx.ellipse(-r * 0.08, 0, r * 0.84, r * 0.56, -0.15 * flip, 0, TAU);
        ctx.ellipse(r * 0.42, -r * 0.14 * flip, r * 0.46, r * 0.34, 0.35 * flip, 0, TAU);
        ctx.ellipse(-r * 0.46, r * 0.18 * flip, r * 0.36, r * 0.26, -0.4 * flip, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#18242c';
        ctx.beginPath();
        ctx.ellipse(-r * 0.14, r * 0.03 * flip, r * 0.50, r * 0.32, 0.12 * flip, 0, TAU);
        ctx.arc(r * 0.24, -r * 0.10 * flip, r * 0.20, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#0a505e';
        ctx.beginPath();
        ctx.ellipse(r * 1.05, -r * 0.34 * flip, r * 0.24, r * 0.13, -0.25 * flip, 0, TAU);
        ctx.arc(-r * 0.96, r * 0.34 * flip, r * 0.16, 0, TAU);
        ctx.arc(r * 0.78, r * 0.36 * flip, r * 0.12, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = alpha * 0.72;
        ctx.fillStyle = '#6ad6e2';
        ctx.beginPath();
        ctx.arc(-r * 0.22, -r * 0.14 * flip, r * 0.12, 0, TAU);
        ctx.fill();
        ctx.restore();
      } else if (p.paopao === 'shu') {
        ctx.strokeStyle = '#4e9652';
        ctx.lineWidth = Math.max(1.2, r * 0.16);
        ctx.beginPath();
        ctx.moveTo(x, y + r * 0.35);
        ctx.lineTo(x, y - r * 0.15);
        ctx.stroke();
        ctx.fillStyle = '#7ec862';
        ctx.beginPath();
        ctx.ellipse(x - r * 0.36, y - r * 0.24, r * 0.42, r * 0.22, -0.55, 0, TAU);
        ctx.ellipse(x + r * 0.36, y - r * 0.24, r * 0.42, r * 0.22, 0.55, 0, TAU);
        ctx.fill();
      } else if (p.paopao === 'nian' || p.paopao === 'longnian') {
        const s = r * (0.75 + 0.35 * (1 - u));
        ctx.fillStyle = '#d9422b';
        ctx.beginPath();
        ctx.moveTo(x, y - s);
        ctx.lineTo(x + s * 0.32, y - s * 0.32);
        ctx.lineTo(x + s, y);
        ctx.lineTo(x + s * 0.32, y + s * 0.32);
        ctx.lineTo(x, y + s);
        ctx.lineTo(x - s * 0.32, y + s * 0.32);
        ctx.lineTo(x - s, y);
        ctx.lineTo(x - s * 0.32, y - s * 0.32);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f6b348';
        ctx.beginPath();
        ctx.arc(x, y, s * 0.26, 0, TAU);
        ctx.fill();
      } else if (p.paopao === 'si') {
        const bloom = 0.72 + 0.34 * Math.min(1, u * 4.5);
        const flip = p.alt ? 1 : -1;
        const rot = p.yaw * 0.35 + flip * 0.32 + u * 0.35 * flip;
        const sr = r * bloom;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.fillStyle = '#b7df9f';
        ctx.strokeStyle = '#7ea86a';
        ctx.lineWidth = Math.max(0.8, sr * 0.08);
        for (let l = 0; l < 2; l++) {
          const la = l === 0 ? -0.95 : 2.15;
          ctx.save();
          ctx.rotate(la);
          ctx.beginPath();
          ctx.moveTo(sr * 0.18, 0);
          ctx.quadraticCurveTo(sr * 0.68, -sr * 0.34, sr * 1.08, 0);
          ctx.quadraticCurveTo(sr * 0.68, sr * 0.34, sr * 0.18, 0);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        for (let k = 0; k < 5; k++) {
          ctx.save();
          ctx.rotate(k * (TAU / 5));
          ctx.fillStyle = '#6bcbe8';
          ctx.beginPath();
          ctx.moveTo(0, -sr * 0.10);
          ctx.quadraticCurveTo(sr * 0.38, -sr * 0.42, 0, -sr * 0.94);
          ctx.quadraticCurveTo(-sr * 0.38, -sr * 0.42, 0, -sr * 0.10);
          ctx.fill();
          ctx.fillStyle = '#b8ecfb';
          ctx.beginPath();
          ctx.moveTo(0, -sr * 0.18);
          ctx.quadraticCurveTo(sr * 0.18, -sr * 0.40, 0, -sr * 0.68);
          ctx.quadraticCurveTo(-sr * 0.18, -sr * 0.40, 0, -sr * 0.18);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = '#f8e14e';
        ctx.strokeStyle = '#cca618';
        ctx.lineWidth = Math.max(0.9, sr * 0.09);
        ctx.beginPath();
        ctx.arc(0, 0, sr * 0.25, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.72;
        ctx.fillStyle = '#8fa9e4';
        ctx.beginPath();
        ctx.ellipse(sr * 1.05, sr * 0.35 * flip, sr * 0.20, sr * 0.12, 0.4 * flip, 0, TAU);
        ctx.ellipse(-sr * 0.92, -sr * 0.46 * flip, sr * 0.15, sr * 0.10, -0.5 * flip, 0, TAU);
        ctx.fill();
        ctx.restore();
      } else if (p.paopao === 'ling') {
        const rad = r * (0.55 + u * 1.35);
        ctx.strokeStyle = '#6db3c4';
        ctx.lineWidth = Math.max(1.1, r * 0.16 * (1 - u * 0.5));
        ctx.beginPath();
        ctx.ellipse(x, y, rad, rad * 0.56, 0, 0, TAU);
        ctx.stroke();
        if (u > 0.18) {
          ctx.strokeStyle = '#c5e2ea';
          ctx.beginPath();
          ctx.ellipse(x, y, rad * 0.56, rad * 0.32, 0, 0, TAU);
          ctx.stroke();
        }
      } else if (p.paopao === 'wang') {
        const dark = p.alt === 0;
        ctx.fillStyle = dark ? '#1f2229' : '#f4f2ec';
        ctx.strokeStyle = dark ? '#4b505c' : '#2d313a';
        ctx.lineWidth = Math.max(1.1, r * 0.14);
        ctx.beginPath();
        ctx.ellipse(x, y, r * 0.66, r * 0.48, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = dark ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.arc(x - r * 0.18, y - r * 0.14, r * 0.15, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
