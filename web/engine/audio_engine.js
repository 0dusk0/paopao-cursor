import { getPaopao } from './paopao_catalog.js';

export class PaopaoAudioEngine {
  constructor(assetBase = './assets/audio') {
    this.assetBase = assetBase;
    this.enabled = false;
    this.volume = 0.75;
    this.paopaoId = 'dusk';
    this.ctx = null;
    this.master = null;
    this.config = null;
    this.buffers = new Map();
    this.loops = new Map();
    this.lastPlayed = new Map();
    this.loadingPromise = null;
    this.sleepStartAt = 0;
  }

  async _ensureLoaded() {
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = (async () => {
      try {
        const res = await fetch(`${this.assetBase}/sounds_config.json`);
        if (!res.ok) return;
        this.config = await res.json();
        const needed = new Set([
          'pat', 'pats', 'rub', 'drop', 'fall', 'roll', 'purr', 'sleep',
          'meow1', 'meow2', 'meow3', 'meow4', 'mew1', 'mew2',
          'huff1', 'huff2', 'huff3', 'yip1', 'yip2', 'yip3', 'yiplow1', 'yiplow2',
          'foxchatter', 'dogsleep',
          'squeak1', 'squeak2', 'squeak3', 'peep1', 'peep2', 'hamsleep',
        ]);
        await Promise.all([...needed].map(async (key) => {
          const entry = this.config.files?.[key];
          if (!entry) return;
          try {
            const r = await fetch(`${this.assetBase}/${entry.file}`);
            if (!r.ok) return;
            const ab = await r.arrayBuffer();
            const buf = await this.ctx.decodeAudioData(ab);
            this.buffers.set(key, buf);
          } catch (_) {

          }
        }));
      } catch (_) {

      }
    })();
    return this.loadingPromise;
  }

  setConfig({ enabled, volume, paopao }) {
    if (paopao) this.paopaoId = paopao;
    const prevVol = this.volume;
    if (typeof volume === 'number') this.volume = Math.max(0, Math.min(1, volume));
    this.enabled = !!enabled && typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext);

    if (!this.enabled) {
      this.syncLoop('');
      if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
      return;
    }

    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume * this.volume;
      this.master.connect(this.ctx.destination);
      this._ensureLoaded();
    }
    this.ctx.resume().catch(() => {});
    this.master.gain.setTargetAtTime(this.volume * this.volume, this.ctx.currentTime, 0.02);
    if (prevVol !== this.volume) {
      this._ensureLoaded();
    }
  }

  _ready(key) {
    return this.enabled && this.ctx && this.ctx.state === 'running' && this.buffers.has(key);
  }

  _voice(id = this.paopaoId) {
    return getPaopao(id).voice;
  }

  playOneShot(key, { rate = 1, gain = 1, vary = 0.1, gap = 0.05, group = key } = {}) {
    if (!this._ready(key)) return null;
    const now = this.ctx.currentTime;
    if (now - (this.lastPlayed.get(group) ?? -10) < gap) return null;
    this.lastPlayed.set(group, now);

    const src = this.ctx.createBufferSource();
    const g = this.ctx.createGain();
    src.buffer = this.buffers.get(key);
    src.playbackRate.value = rate * (1 + (Math.random() - 0.5) * vary);
    g.gain.value = gain;
    src.connect(g).connect(this.master);
    src.start();
    return src;
  }

  playVoice(loud = false, id = this.paopaoId) {
    const v = this._voice(id);
    const list = loud ? v.loud : v.soft;
    const key = list[Math.floor(Math.random() * list.length)];
    this.playOneShot(key, { rate: v.pitch, gap: loud ? 0.6 : 0.35, group: 'voice-' + id });
  }

  playPaw(side = 'left', id = this.paopaoId) {
    const v = this._voice(id);
    this.playOneShot(side === 'both' ? 'pats' : (v.tap || 'pat'), { rate: v.pitch, vary: 0.16, group: 'paw-' + id });
  }

  onStateChange(nextState, prevState, id = this.paopaoId) {
    if (!this.enabled) return;
    if (nextState === 'dragPush') this.playOneShot('rub', { rate: this._voice(id).pitch });
    else if (prevState === 'dragPush' && nextState !== 'shock') this.playOneShot('drop', { rate: this._voice(id).pitch });
    if (nextState === 'shock') this.playOneShot('fall', { rate: this._voice(id).pitch, vary: 0.04 });
    if (nextState === 'sleep') this.sleepStartAt = performance.now();
  }

  _setLoop(key, on, rate, fadeIn, fadeOut) {
    const existing = this.loops.get(key);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (on && !existing && this._ready(key)) {
      const bounds = this.config?.loops?.[key] || [0.1, 2.0];
      const src = this.ctx.createBufferSource();
      const g = this.ctx.createGain();
      src.buffer = this.buffers.get(key);
      src.playbackRate.value = rate;
      src.loop = true;
      src.loopStart = bounds[0];
      src.loopEnd = Math.min(src.buffer.duration, bounds[0] + bounds[1]);
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(0.75, now + fadeIn);
      src.connect(g).connect(this.master);
      src.start(now, bounds[0]);
      this.loops.set(key, { src, g });
    } else if (on && existing && existing.src.playbackRate.value !== Math.fround(rate)) {
      existing.src.playbackRate.value = rate;
    } else if (!on && existing) {
      existing.g.gain.cancelScheduledValues(now);
      existing.g.gain.setTargetAtTime(0, now, Math.max(0.02, fadeOut / 3));
      try { existing.src.stop(now + fadeOut * 2); } catch (_) {}
      this.loops.delete(key);
    }
  }

  syncTeamLoops(members) {
    if (!this.enabled) return;
    let best = null, priority = 0;
    for (const member of members) {
      const rank = member.state === 'scrollRoll' ? 3 : member.state === 'happyHop' ? 2 : member.state === 'sleep' ? 1 : 0;
      if (rank > priority) {
        priority = rank;
        best = member;
      }
    }
    this.syncLoop(best?.state || '', best?.paopao);
  }

  syncLoop(state, id = this.paopaoId) {
    if (!this.ctx) return;
    const v = this._voice(id);
    let wanted = null;
    if (state === 'happyHop') wanted = v.happy;
    else if (state === 'scrollRoll') wanted = 'roll';
    else if (state === 'sleep' && performance.now() - this.sleepStartAt < 14000) wanted = v.sleep;

    for (const key of [...this.loops.keys()]) {
      if (key !== wanted) this._setLoop(key, false, 1, 0, key === 'roll' ? 0.12 : 0.45);
    }
    if (wanted) {
      const fadeIn = state === 'happyHop' ? 0.3 : state === 'scrollRoll' ? 0.08 : 1.0;
      this._setLoop(wanted, true, wanted === 'roll' ? 1 : v.pitch, fadeIn, 0.3);
    }
  }
}
