// The Windows overlay spans the virtual desktop, including negative origins.
export function updatePointerPosition(input, p, viewport) {
  const { innerWidth, innerHeight, devicePixelRatio } = viewport;
  if (p.width > 0 && p.height > 0 && innerWidth > 0 && innerHeight > 0) {
    input.cursorX = ((p.x - (p.originX || 0)) / p.width) * innerWidth;
    input.cursorY = ((p.y - (p.originY || 0)) / p.height) * innerHeight;
  } else {
    const dpr = p.dpr || devicePixelRatio || 1;
    input.cursorX = p.x / dpr;
    input.cursorY = p.y / dpr;
  }
}
