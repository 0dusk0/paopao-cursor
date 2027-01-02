export function createFrameGate() {
  let next = -Infinity;
  let previousCap;
  return (now, cap) => {
    const interval = 1000 / cap;
    if (cap !== previousCap || now - next >= interval) next = now;
    previousCap = cap;
    if (now + 0.1 < next) return false;
    next += interval;
    return true;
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
