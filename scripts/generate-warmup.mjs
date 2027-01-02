import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PAOPAO_LIST } from '../web/engine/paopao_catalog.js';
import { evalIdle, evalWalkPhase } from '../web/engine/paopao_clips.js';
import { TAU } from '../web/engine/paopao_pose.js';
import { renderPaopaoCPU } from '../web/engine/paopao_rig_cpu.js';
import { directions, walkFrames, idleFrames, frameSize } from '../web/engine/warmup.js';

const dir = new URL('../web/assets/warmup/', import.meta.url);
mkdirSync(dir, { recursive: true });
const width = frameSize * (walkFrames + idleFrames), height = directions * frameSize;
for (const paopao of PAOPAO_LIST) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(paopao)) continue;
  const atlas = Buffer.alloc(width * height * 4);
  for (let row = 0; row < directions; row++) {
    for (let col = 0; col < walkFrames + idleFrames; col++) {
      const pose = col < walkFrames
        ? evalWalkPhase(TAU * col / walkFrames, 0.8 * col / walkFrames, 0.8, 1, paopao)
        : evalIdle(2.4 * (col - walkFrames) / idleFrames, 1, paopao);
      pose.yaw = TAU * row / directions;
      const data = renderPaopaoCPU(pose, { paopao, width: frameSize, height: frameSize, aa: false });
      for (let y = 0; y < frameSize; y++) {
        const start = y * frameSize * 4;
        atlas.set(data.subarray(start, start + frameSize * 4), ((row * frameSize + y) * width + col * frameSize) * 4);
      }
    }
  }
  const output = fileURLToPath(new URL(paopao + '.webp', dir));
  const temp = mkdtempSync(join(tmpdir(), 'paopao-'));
  try {
    const input = join(temp, 'frames.rgba');
    writeFileSync(input, atlas);
    const result = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-f', 'rawvideo',
      '-pix_fmt', 'rgba', '-s', width + 'x' + height, '-i', input, '-frames:v', '1',
      '-c:v', 'libwebp', '-quality', '94', '-y', output], { stdio: 'inherit' });
    if (result.status !== 0) throw result.error || new Error('WebP encoding failed for ' + paopao);
    console.log(output);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
