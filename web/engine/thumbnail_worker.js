import { renderPaopaoCPU } from './paopao_rig_cpu.js';

self.onmessage = ({ data: { id, pose, opts } }) => {
  const pixels = renderPaopaoCPU(pose, opts);
  self.postMessage({ id, pixels }, [pixels.buffer]);
};
