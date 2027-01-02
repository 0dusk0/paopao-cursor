const TRANSPARENT_INDEX = 255;
const MAX_COLORS = 255;
const HIST_SIZE = 32768;

function buildPalette(frames) {
  const hist = new Uint32Array(HIST_SIZE);
  let total = 0;
  for (let f = 0; f < frames.length; f++) {
    const rgba = frames[f].rgba;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] < 128) continue;
      const key = ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3);
      hist[key]++;
      total++;
    }
  }

  const colors = [];
  for (let key = 0; key < HIST_SIZE; key++) {
    if (hist[key] > 0) colors.push(key);
  }

  const palette = new Uint8Array(256 * 3);
  if (!total || !colors.length) {
    return { palette, lookup: new Int16Array(HIST_SIZE).fill(0), count: 1 };
  }

  const makeBox = (list) => {
    let rMin = 31, rMax = 0, gMin = 31, gMax = 0, bMin = 31, bMax = 0, weight = 0;
    for (let i = 0; i < list.length; i++) {
      const key = list[i];
      const r = (key >> 10) & 31;
      const g = (key >> 5) & 31;
      const b = key & 31;
      if (r < rMin) rMin = r;
      if (r > rMax) rMax = r;
      if (g < gMin) gMin = g;
      if (g > gMax) gMax = g;
      if (b < bMin) bMin = b;
      if (b > bMax) bMax = b;
      weight += hist[key];
    }
    return { list, rMin, rMax, gMin, gMax, bMin, bMax, weight };
  };

  const boxes = [makeBox(colors)];
  while (boxes.length < MAX_COLORS) {
    let bestIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.list.length < 2) continue;
      const range = Math.max(b.rMax - b.rMin, b.gMax - b.gMin, b.bMax - b.bMin);
      const score = range * Math.sqrt(b.weight);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    const box = boxes[bestIdx];
    const rRange = box.rMax - box.rMin;
    const gRange = box.gMax - box.gMin;
    const bRange = box.bMax - box.bMin;
    const shift = rRange >= gRange && rRange >= bRange ? 10 : gRange >= bRange ? 5 : 0;
    box.list.sort((a, b) => ((a >> shift) & 31) - ((b >> shift) & 31));
    let acc = 0;
    const half = box.weight * 0.5;
    let split = 1;
    for (let i = 0; i < box.list.length - 1; i++) {
      acc += hist[box.list[i]];
      split = i + 1;
      if (acc >= half) break;
    }
    boxes.splice(bestIdx, 1, makeBox(box.list.slice(0, split)), makeBox(box.list.slice(split)));
  }

  const lookup = new Int16Array(HIST_SIZE).fill(-1);
  const count = Math.min(MAX_COLORS, boxes.length);
  for (let i = 0; i < count; i++) {
    const b = boxes[i];
    let rSum = 0, gSum = 0, bSum = 0, wSum = 0;
    for (let j = 0; j < b.list.length; j++) {
      const key = b.list[j];
      const w = hist[key];
      rSum += (((key >> 10) & 31) * 255 / 31) * w;
      gSum += (((key >> 5) & 31) * 255 / 31) * w;
      bSum += ((key & 31) * 255 / 31) * w;
      wSum += w;
      lookup[key] = i;
    }
    palette[i * 3] = Math.round(rSum / wSum);
    palette[i * 3 + 1] = Math.round(gSum / wSum);
    palette[i * 3 + 2] = Math.round(bSum / wSum);
  }
  return { palette, lookup, count };
}

function lzwEncode(indices, out) {
  const minCodeSize = 8;
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  out.push(minCodeSize);

  const HASH_SIZE = 8191;
  const keys = new Int32Array(HASH_SIZE).fill(-1);
  const vals = new Int16Array(HASH_SIZE);
  let nextCode = eoiCode + 1;
  let codeSize = minCodeSize + 1;

  const block = new Uint8Array(255);
  let blockLen = 0;
  let bitBuf = 0;
  let bitCount = 0;

  const flushBlock = () => {
    if (!blockLen) return;
    out.push(blockLen);
    for (let i = 0; i < blockLen; i++) out.push(block[i]);
    blockLen = 0;
  };

  const emit = (code) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      block[blockLen++] = bitBuf & 0xff;
      bitBuf >>>= 8;
      bitCount -= 8;
      if (blockLen === 255) flushBlock();
    }
  };

  const resetTable = () => {
    keys.fill(-1);
    nextCode = eoiCode + 1;
    codeSize = minCodeSize + 1;
  };

  emit(clearCode);
  if (!indices.length) {
    emit(eoiCode);
    if (bitCount > 0) block[blockLen++] = bitBuf & 0xff;
    flushBlock();
    out.push(0);
    return;
  }

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const combined = (prefix << 8) | k;
    let slot = ((prefix << 5) ^ k ^ (prefix >>> 2)) % HASH_SIZE;
    if (slot < 0) slot += HASH_SIZE;
    let found = -1;
    while (keys[slot] !== -1) {
      if (keys[slot] === combined) {
        found = vals[slot];
        break;
      }
      slot = slot + 1 === HASH_SIZE ? 0 : slot + 1;
    }
    if (found !== -1) {
      prefix = found;
    } else {
      emit(prefix);
      if (nextCode < 4096) {
        keys[slot] = combined;
        vals[slot] = nextCode++;
        if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++;
      } else {
        emit(clearCode);
        resetTable();
      }
      prefix = k;
    }
  }
  emit(prefix);
  emit(eoiCode);
  if (bitCount > 0) block[blockLen++] = bitBuf & 0xff;
  flushBlock();
  out.push(0);
}

export function encodeGif({ width, height, frames, loop = 0 }) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (!Array.isArray(frames) || !frames.length) {
    throw new Error('encodeGif requires at least one frame');
  }
  const { palette, lookup } = buildPalette(frames);
  const out = [
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
    w & 0xff, (w >> 8) & 0xff,
    h & 0xff, (h >> 8) & 0xff,
    0xf7,
    TRANSPARENT_INDEX,
    0x00,
  ];
  for (let i = 0; i < palette.length; i++) out.push(palette[i]);

  out.push(
    0x21, 0xff, 0x0b,
    0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
    0x03, 0x01, loop & 0xff, (loop >> 8) & 0xff, 0x00
  );

  const pixelCount = w * h;
  const indices = new Uint8Array(pixelCount);

  for (let f = 0; f < frames.length; f++) {
    const frame = frames[f];
    const rgba = frame.rgba;
    const delayCs = Math.max(2, Math.round((frame.delayMs ?? 60) / 10));
    out.push(
      0x21, 0xf9, 0x04,
      0x09,
      delayCs & 0xff, (delayCs >> 8) & 0xff,
      TRANSPARENT_INDEX,
      0x00
    );
    out.push(
      0x2c,
      0x00, 0x00, 0x00, 0x00,
      w & 0xff, (w >> 8) & 0xff,
      h & 0xff, (h >> 8) & 0xff,
      0x00
    );
    for (let p = 0; p < pixelCount; p++) {
      const o = p * 4;
      if (rgba[o + 3] < 128) {
        indices[p] = TRANSPARENT_INDEX;
      } else {
        const key = ((rgba[o] >> 3) << 10) | ((rgba[o + 1] >> 3) << 5) | (rgba[o + 2] >> 3);
        const idx = lookup[key];
        indices[p] = idx >= 0 ? idx : 0;
      }
    }
    lzwEncode(indices, out);
  }

  out.push(0x3b);
  return new Uint8Array(out);
}
