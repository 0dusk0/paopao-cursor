export function createFrameGate() {
  let next = -Infinity;
  let previousCap;
  return (now, cap) => {
    const interval = 1000 / cap;
    if (cap !== previousCap || now - next >= interval) next = now;
    previousCap = cap;
    if (now + 0.75 < next) return false;
    next += interval;
    return true;
  };
}

// Sample every rAF, including frames skipped by the cap. A 60 Hz display
// with a 120 fps setting should not be mistaken for GPU overload.
export function createResolutionBudget() {
  let previous, start, count = 0, slow = 0, scale = 1;
  return {
    sample(now, cap) {
      const elapsed = now - previous;
      previous = now;
      if (!start || elapsed > 250 || cap < 30) {
        start = now;
        count = slow = 0;
        return;
      }
      if (elapsed > 1.35 * 1000 / Math.min(60, cap)) slow++;
      count++;
      if (now - start < 1000) return;
      if (slow > count * 0.2) scale = Math.max(0.85, scale - 0.05);
      else if (slow < count * 0.04) scale = Math.min(1, scale + 0.05);
      start = now;
      count = slow = 0;
    },
    size(css, dpr) {
      const native = Math.round(css * dpr);
      return Math.max(Math.round(css), Math.round(native * scale));
    },
  };
}

export function createTeamBudget() {
  let idleSince = null;
  let limit = Infinity;
  return {
    wake() {
      idleSince = null;
      limit = Infinity;
    },
    cap(max) {
      return Math.min(max, limit);
    },
    update(now, controllers) {
      let sleeping = true;
      let idle = true;
      let settled = true;
      for (const c of controllers) {
        if (c._inertial?.active || c._demoTimer > 0 || c._scrollVel || Math.hypot(c.velX, c.velY) > 1) {
          this.wake();
          return;
        }
        sleeping &&= c.activeClip === 'sleep';
        idle &&= c.activeClip === 'idle';
        settled &&= Math.abs(c._charmVx) + Math.abs(c._charmVz) < 0.01;
      }
      idleSince = idle ? (idleSince ?? now) : null;
      limit = sleeping ? 15 : idle && settled && now - idleSince >= 2000 ? 24 : Infinity;
    },
  };
}
