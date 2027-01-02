export function updatePointerPosition(input, p, viewport) {
  const { innerWidth, innerHeight, devicePixelRatio } = viewport;
  const hasViewport = p.width > 0 && p.height > 0 && innerWidth > 0 && innerHeight > 0;
  if (hasViewport) {
    input.cursorX = ((p.x - (p.originX || 0)) / p.width) * innerWidth;
    input.cursorY = ((p.y - (p.originY || 0)) / p.height) * innerHeight;
  } else {
    const dpr = p.dpr || devicePixelRatio || 1;
    input.cursorX = p.x / dpr;
    input.cursorY = p.y / dpr;
  }
  if (Array.isArray(p.ledge) && p.ledge.length >= 3 && p.ledge.every(Number.isFinite) && p.ledge[1] - p.ledge[0] >= 80) {
    if (hasViewport) {
      input.ledge = {
        left: ((p.ledge[0] - (p.originX || 0)) / p.width) * innerWidth,
        right: ((p.ledge[1] - (p.originX || 0)) / p.width) * innerWidth,
        top: ((p.ledge[2] - (p.originY || 0)) / p.height) * innerHeight,
      };
    } else {
      const dpr = p.dpr || devicePixelRatio || 1;
      input.ledge = { left: p.ledge[0] / dpr, right: p.ledge[1] / dpr, top: p.ledge[2] / dpr };
    }
    if (p.ledgeId != null) input.ledge.id = p.ledgeId;
    if (p.ledge[3] > p.ledge[2]) {
      input.ledge.bottom = hasViewport
        ? ((p.ledge[3] - (p.originY || 0)) / p.height) * innerHeight
        : p.ledge[3] / (p.dpr || devicePixelRatio || 1);
    }
  } else if ('ledge' in input) {
    input.ledge = null;
  }
}
