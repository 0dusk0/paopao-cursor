import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { PAOPAO_LIST, getPaopao } from '../web/engine/paopao_catalog.js';
import { preparePaopaoFrame } from '../web/engine/paopao_frame.js';
import { restPose } from '../web/engine/paopao_pose.js';
import { fragmentSource } from '../web/engine/paopao_rig_gl.js';
import { renderPreviewSheetRGBA } from '../web/engine/preview_sheet.js';

const originalSheets = {
  dusk: 'b563e44717938551d43bfc7fad1e60d3cbccbeb723d1afaa00bf8b47cc2958b9',
  shu: '33c3f7247dd0e3b65577f0a5099a67d331585d1c06a84fe728b93a0b421488e9',
  nian: 'ca357dbe6e96b6cb471e236807c52aef25f5137abbdaaa62a994ee6f80f5d0c7',
  si: 'c7ca43974baacfcfae1ae50237cc062699ddb6229b73d8d05a9b79eeb48541d1',
  ling: 'a7c69e7e09fc9965804e61e2453dcb42a846db602fb0e20830c290c5b9d43fe7',
  longnian: '879bdecd629c2d3e3fc8e96accdbae873ea08b5fca9fbc1f11f2df5c2d8c243e',
  wang: 'b814bd0663a281dcf3a875869a187a84e64e08633b7780b749c30cca97bf3559',
};

test('registered species keep stable atlas slots and valid component recipes', () => {
  assert.deepEqual(PAOPAO_LIST.slice(0, Object.keys(originalSheets).length), Object.keys(originalSheets));
  assert.equal(getPaopao('__proto__'), getPaopao('dusk'));
  for (const [index, id] of PAOPAO_LIST.entries()) {
    const s = getPaopao(id);
    assert.equal(s.index, index);
    assert.equal(s.id, id);
    for (const key of s.accentKeys) assert.equal(s.palette[key].length, 3, id + ' ' + key);
    for (const speed of Object.values(s.motion)) assert.ok(speed > 0 && Number.isFinite(speed));
    const frame = preparePaopaoFrame(restPose(), { paopao: id });
    assert.ok([3, 4].includes(frame.numSpikes));
    assert.equal(frame.spikes.length, s.dorsal.widths.length);
    assert.equal(frame.tailCap.length, 3);
    assert.equal(frame.hornCapsL.length, 3);
    assert.equal(frame.hornCapsR.length, 3);
    assert.ok(frame.partSphRad.every(Number.isFinite));
    const shader = fragmentSource(s);
    assert.doesNotMatch(shader, /undefined|NaN|PAOPAO_FIXED\s*[!=]=/);
    assert.equal(shader.includes('d = min(d, evalLongNianBackSpikes(q))'), s.dorsal.backRow);
  }
});

test('shader specialization follows the recipe independently of its atlas index', () => {
  const original = getPaopao('shu');
  const copy = structuredClone(original);
  copy.index = 31;
  copy.id = 'sample';
  const body = s => fragmentSource(s).split('\n').slice(1).join('\n');
  assert.equal(body(copy), body(original));
  copy.face.halfW = 0.123;
  copy.dorsal.backRow = true;
  const shader = body(copy);
  assert.ok(shader.includes('float halfW = 0.123;'));
  assert.ok(shader.includes('d = min(d, evalLongNianBackSpikes(q))'));
});

for (const [paopao, digest] of Object.entries(originalSheets)) {
  test(paopao + ' preserves all twelve CPU preview panels', () => {
    const { data } = renderPreviewSheetRGBA(paopao, { cellW: 40, cellH: 40 });
    assert.equal(createHash('sha256').update(data).digest('hex'), digest);
  });
}
