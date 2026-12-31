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
