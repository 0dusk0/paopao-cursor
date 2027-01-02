import { PaopaoAudioEngine } from '../web/engine/audio_engine.js';
import { getPaopao } from '../web/engine/paopao_catalog.js';
import { restPose } from '../web/engine/paopao_pose.js';
import { renderPaopaoCPU } from '../web/engine/paopao_rig_cpu.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSettings } from '../web/app/settings_store.js';
import { PaopaoController, spineAxis } from '../web/engine/paopao_controller.js';
import { PaopaoTeam, depthOrder, capsuleDelta } from '../web/engine/paopao_team.js';
import { preparePaopaoFrame, add3, matMulV, sub3, norm3, mul3s } from '../web/engine/paopao_frame.js';
import { CLIPS } from '../web/engine/paopao_clips.js';
import { evalBody, sdCap, spineOffset } from '../web/engine/body_sdf.js';

const bounds = { minX: 80, minY: 120, maxX: 1220, maxY: 760 };

test('single-pet settings migrate and team preferences survive shrinking', () => {
  const old = normalizeSettings({ paopao: 'si' });
  assert.equal(old.teamCount, 1);
  assert.equal(old.team[0].paopao, 'si');
  const cfg = normalizeSettings({ teamCount: 90, team: [null, { mode: 'bad', action: 'bad' },
    { paopao: 'si', action: 'sleep', mode: 'stationary' }] });
  assert.equal(cfg.teamCount, 7);
  assert.equal(cfg.team[1].action, 'auto');
  assert.equal(cfg.team[1].mode, 'inherit');
  assert.deepEqual(normalizeSettings({ ...cfg, teamCount: 1 }).team, cfg.team);
});

test('four controllers settle separately and support independent actions and parking', () => {
  const team = new PaopaoTeam(new PaopaoController(400, 350));
  const cfg = { ...normalizeSettings({ teamCount: 4 }), bounds, boxSizePx: 204 };
  function advance(x) {
    let members;
    for (let i = 0; i < 220; i++) members = team.update(1/60, { cursorX: x, cursorY: 350 }, cfg);
    return members;
  }
  const group = advance(1000);
  assert.deepEqual(group.map(m => m.paopao), ['dusk','shu','nian','si']);
  for (let i = 1; i < 4; i++) assert.ok(group[i-1].x - group[i].x > 120);
  cfg.team[2].mode = 'stationary';
  cfg.team[2].action = 'sleep';
  cfg.team[1].action = 'happyHop';
  const moved = advance(240);
  assert.equal(moved[2].x, group[2].x);
  assert.equal(moved[2].state, 'sleep');
  assert.equal(moved[1].state, 'happyHop');
  cfg.teamCount = 1;
  assert.equal(advance(600).length, 1);
});

test('twisted tag edges clear the body at normal and extreme swings', () => {
  for (const [paopao, length, width] of [['dusk',.41,.072],['shu',.456,.07],['nian',.376,.066],['si',.37,.068],['wang',.44,.082]]) {
    for (const clip of Object.values(CLIPS)) {
      for (const t of [0,.25,.5,.75]) {
        for (const swing of [null,-1,1]) {
          const pose = clip.pose(t, paopao);
          if (swing) Object.assign(pose, {charmSwingX:-.45,charmTwist:.72*swing,charmSwingZ:swing});
          const f = preparePaopaoFrame(pose, {paopao});
          const [normal, up, side] = f.leftTagBasis;
          for (let k = 0; k <= 16; k++) for (const w of [-width,0,width]) {
            const q = f.leftTagAnchor.map((x,i) => x - normal[i]*.014 - up[i]*(.004 + length*k/16) + side[i]*w);
            assert.ok(evalBody(f,...q) > .005, paopao + ' ' + clip.en);
          }
        }
      }
    }
  }
  for (const clip of Object.values(CLIPS)) {
    for (const t of [0, .25, .5, .75]) {
      for (const swing of [null, -1, 1]) {
        const pose = clip.pose(t, 'ling');
        if (swing) Object.assign(pose, { charmSwingX: -.45, charmTwist: .72 * swing, charmSwingZ: swing });
        const f = preparePaopaoFrame(pose, { paopao: 'ling' });
        const [, up] = f.leftTagBasis;
        for (const [along, rad] of [[.052, .072], [.104, .068], [.178, .104]]) {
          const q = [
            f.leftTagAnchor[0] - up[0] * along - f.tailBasis[0][0] * rad,
            f.leftTagAnchor[1] - up[1] * along - f.tailBasis[0][1] * rad,
            f.leftTagAnchor[2] - up[2] * along - f.tailBasis[0][2] * rad,
          ];
          assert.ok(evalBody(f, ...q) > .005, 'ling ' + clip.en);
        }
      }
    }
  }
});

test('changing the leader and turning at screen corners keeps the team in bounds', () => {
  const team = new PaopaoTeam(new PaopaoController());
  const cfg = { ...normalizeSettings({ teamCount: 4 }), bounds, boxSizePx: 204 };
  for (const [cursorX, cursorY] of [[0,0], [1300,850], [1300,0], [0,850]]) {
    cfg.paopao = cursorX ? 'si' : 'dusk';
    let group;
    for (let i = 0; i < 220; i++) group = team.update(1/60, { cursorX, cursorY }, cfg);
    assert.equal(group[0].paopao, cfg.paopao);
    group.forEach(({x, y}, i) => {
      assert.ok(x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY);
      for (const p of group.slice(0, i)) assert.ok(Math.hypot(p.x - x, p.y - y) > 110);
    });
  }
});

test('a fast run and full reversal keep the tail together at every supported frame rate', () => {
  for (const hz of [30, 60, 120]) {
    const team = new PaopaoTeam(new PaopaoController(500, 400));
    const cfg = { ...normalizeSettings({ teamCount: 4 }), bounds: { ...bounds, maxX: 1920 }, boxSizePx: 204 };
    const gap = cfg.boxSizePx * 0.72;
    for (const cursorX of [1600, 300]) {
      let group;
      for (let frame = 0; frame < hz * 3; frame++) {
        group = team.update(1 / hz, { cursorX, cursorY: 400 }, cfg);
        for (const [i, p] of group.entries()) {
          for (const q of group.slice(0, i)) {
            assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > gap * 0.98);
          }
          if (i && cursorX === 1600) {
            assert.ok(group[0].x - p.x < (i + 0.7) * gap);
          }
        }
      }
      for (const [i, p] of group.entries()) {
        assert.equal(p.state, 'idle');
        assert.ok(Math.abs(p.x - group[0].x + Math.sign(cursorX - 500) * i * gap) < 1);
      }
    }
  }
});

test('parked members do not break the follow line or occupy a trailing slot', () => {
  const team = new PaopaoTeam(new PaopaoController(500, 400));
  const cfg = { ...normalizeSettings({ teamCount: 4 }), bounds, boxSizePx: 204 };
  cfg.team[1].mode = 'stationary';
  const input = { cursorX: 1150, cursorY: 400 };
  const parked = team.update(1 / 60, input, cfg)[1];
  let group;
  for (let frame = 0; frame < 180; frame++) group = team.update(1 / 60, input, cfg);
  assert.equal(group[1].x, parked.x);
  assert.equal(group[1].y, parked.y);
  assert.ok(Math.abs(group[0].x - group[2].x - 204 * 0.72) < 1);
  assert.ok(Math.abs(group[2].x - group[3].x - 204 * 0.72) < 1);
});

test('shrinking the team and changing its first follower discard old turns', () => {
  const team = new PaopaoTeam(new PaopaoController(500, 400));
  const cfg = { ...normalizeSettings({ teamCount: 3 }), bounds, boxSizePx: 204 };
  const step = () => team.update(1 / 60, { cursorX: 1100, cursorY: 700 }, cfg);
  for (let frame = 0; frame < 60; frame++) step();
  assert.ok(team.trail.length > 1);
  cfg.teamCount = 1;
  step();
  assert.equal(team.trail.length, 0);
  cfg.teamCount = 3;
  for (let frame = 0; frame < 60; frame++) step();
  cfg.behaviorMode = 'stationary';
  cfg.team[1].mode = cfg.team[2].mode = 'follow';
  const group = step();
  assert.deepEqual(team.trail, [{ x: group[1].x, y: group[1].y }]);
});

test('repeated reversals before the tail settles preserve clearance', () => {
  for (const hz of [30, 60, 120]) {
    const team = new PaopaoTeam(new PaopaoController(500, 400));
    const cfg = { ...normalizeSettings({ teamCount: 4 }), boxSizePx: 204,
      bounds: { minX: 80, minY: 100, maxX: 1920, maxY: 1100 } };
    for (const cursorX of [1600, 100, 1900, 100, 1900, 100, 1900, 100, 1900]) {
      for (let frame = 0; frame < hz * 0.55; frame++) {
        const group = team.update(1 / hz, { cursorX, cursorY: 400 }, cfg);
        for (const [i, p] of group.entries()) {
          for (const q of group.slice(0, i)) {
            assert.ok(Math.hypot(p.x - q.x, p.y - q.y) >= 146, hz + ' Hz');
          }
        }
      }
    }
  }
});

test('a reversal opens lateral space before the leader reaches the next pet', () => {
  for (const hz of [30, 60, 120]) {
    const team = new PaopaoTeam(new PaopaoController(500, 400));
    const cfg = { ...normalizeSettings({ teamCount: 4 }), bounds: { ...bounds, maxX: 1920 }, boxSizePx: 204 };
    const advance = (cursorX, seconds) => {
      let group;
      for (let i = 0; i < hz * seconds; i++) group = team.update(1 / hz, { cursorX, cursorY: 400 }, cfg);
      return group;
    };
    const before = advance(1600, 3);
    const bend = advance(300, 0.1);
    assert.ok(bend[0].x > before[1].x);
    assert.ok(Math.abs(bend[1].y - before[1].y) > 60);
    for (const [i, p] of bend.entries()) {
      for (const q of bend.slice(0, i)) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > 180);
    }
    const after = advance(300, 3);
    assert.ok(Math.abs(after[1].x - after[0].x - 204 * 0.72) < 1);
  }
});

test('a folded line stops steering after the pointer rests and resumes on motion', () => {
  for (const hz of [30, 60, 120]) {
    const team = new PaopaoTeam(new PaopaoController(500, 400));
    const cfg = { ...normalizeSettings({ teamCount: 4 }), boxSizePx: 204,
      bounds: { minX: 80, minY: 100, maxX: 1920, maxY: 1100 } };
    for (let j = 0; j <= 6; j++) {
      const input = { cursorX: 800 + 290*Math.sin(22.1*j), cursorY: 500 + 230*Math.cos(1.3*j) };
      const positions = team.controllers.map(c => [c.posX, c.posY]);
      let settled;
      for (let k = 0; k < hz*3; k++) {
        team.update(1/hz, input, cfg);
        if (k === hz*2) settled = team.controllers.slice(1).map(c => c.facingYaw);
        if (settled) team.controllers.slice(1).forEach((c,i) => assert.ok(Math.abs(c.facingYaw - settled[i]) < .001));
      }
      if (j) assert.ok(team.controllers.slice(1).some((c,i) => Math.hypot(c.posX-positions[i+1][0], c.posY-positions[i+1][1]) > 10));
    }
  }
});

test('Si ring stays on the lower horn while the blue bead and Ling pendant stay clear', () => {
  for (const clip of Object.values(CLIPS)) for (let i = 0; i < 12; i++) {
    for (const x of [-.45, .92]) for (const z of [-.85, .98]) {
      const swing = { charmSwingX: x, charmSwingZ: z, beadJiggle: i%2 ? .075 : 0 };
      const frame = paopao => preparePaopaoFrame({ ...clip.pose(i/12, paopao), ...swing }, { paopao });
      const f = frame('si');
      const check = (q, radius, horns) => {
        assert.ok(evalBody(f, ...q) > radius, clip.en + ' body');
        for (const cap of horns) assert.ok(sdCap(...q, cap) > radius, clip.en + ' horn');
      };
      check(f.beadCenter, .076, f.hornCapsL);
      // The lower ring intentionally wraps the horn, including its hidden side.
      const axis = norm3(sub3(f.hornMidR, f.hornBaseR));
      const anchor = add3(f.hornBaseR, mul3s(axis, .185 + swing.beadJiggle));
      assert.deepEqual(f.rightBeadCenter, anchor);
      assert.ok(sdCap(...f.rightBeadCenter, f.hornCapsR[0]) < 0);
      const g = frame('ling');
      for (const [along, radius] of [[.052,.072],[.102,.087],[.178,.104],[.32,.052]]) {
        const center = add3(g.leftTagAnchor, matMulV(g.leftTagBasis, [0,-along,0]));
        assert.ok(evalBody(g,...center) > radius, clip.en + ' gourd');
      }
    }
  }
});

test('Ling wears the loop at the tail root with the cord tied to its rim', () => {
  for (const clip of Object.values(CLIPS)) for (let i = 0; i < 12; i++) {
    const f = preparePaopaoFrame(clip.pose(i/12, 'ling'), { paopao: 'ling' });
    const center = sub3(f.leftCordCenter, f.tailAnchor);
    const local = f.tailBasis.map(axis => axis.reduce((sum,x,k) => sum + x*center[k], 0));
    assert.ok(sdCap(...local, f.tailCap[0]) < -.08);
    assert.ok(Math.hypot(...center) < .12);
    // The loop's center sits inside the root. Check the visible rim instead.
    for (let j = 0; j < 16; j++) {
      const a = j * Math.PI / 8;
      const rim = matMulV(f.leftCordBasis, [.197*Math.cos(a), 0, .197*Math.sin(a)]);
      assert.ok(evalBody(f, ...add3(f.leftCordCenter, rim)) > .038, clip.en);
    }
    const tie = sub3(f.linkCordCap.a, f.leftCordCenter);
    assert.ok(Math.abs(Math.hypot(...tie) - .197) < 1e-6);
    assert.ok(Math.abs(f.leftCordBasis[1].reduce((sum,x,k) => sum + x*tie[k], 0)) < 1e-6);
  }
});

test('Long Nian prepares cleanly across all clips with elongated bolster body and 3 crown spikes', () => {
  for (const clip of Object.values(CLIPS)) {
    for (const t of [0, 0.25, 0.5, 0.75]) {
      const f = preparePaopaoFrame(clip.pose(t, 'longnian'), { paopao: 'longnian' });
      assert.equal(f.paopaoIdx, 5);
      assert.equal(f.isLongNian, true);
      assert.equal(f.numSpikes, 3);
      assert.equal(f.partPadRad[2], 0);
      assert.equal(f.partPadRad[6], 0);
      assert.ok(Number.isFinite(evalBody(f, 0, 0.47, 0)), clip.en);
    }
  }
});

test('Wang prepares cleanly across all clips with left-horn Go beads, tail strap, and 3 golden dorsal spikes', () => {
  for (const clip of Object.values(CLIPS)) {
    for (const t of [0, 0.25, 0.5, 0.75]) {
      const f = preparePaopaoFrame(clip.pose(t, 'wang'), { paopao: 'wang' });
      assert.equal(f.paopaoIdx, 6);
      assert.equal(f.isWang, true);
      assert.equal(f.numSpikes, 3);
      assert.ok(f.rightBeadCenter[0] > 0.2, clip.en + ' bead ring on left horn');
      assert.ok(f.leftCordCenter[2] < -0.2, clip.en + ' tail strap near rump');
      assert.ok(Number.isFinite(evalBody(f, 0, 0.47, 0)), clip.en);
    }
  }
});

test('depth order changes on crossing without changing slot identity', () => {
  const a = { y: 101 }, b = { y: 90 };
  const slots = [a, b];
  assert.deepEqual(depthOrder(slots), [b, a]);
  assert.equal(slots[0], a);
  a.y = 88;
  assert.deepEqual(depthOrder(slots), [a, b]);
});

for (const hz of [30, 60, 120]) {
  test('five local demo clocks stagger by 80 ms at ' + hz + ' Hz', () => {
    const team = new PaopaoTeam(new PaopaoController());
    const cfg = { ...normalizeSettings({ teamCount: 5, behaviorMode: 'stationary' }), bounds };
    const voice = [];
    team.on('voice', e => voice.push(e.paopao));
    team.triggerDemo('happyHop', 2.6);
    for (let i = 1; i <= hz; i++) {
      const members = team.update(1 / hz, { cursorX: 200, cursorY: 200 }, cfg);
      for (const [j, m] of members.entries()) {
        const elapsed = i / hz - j * 0.08;
        assert.equal(m.state === 'happyHop', elapsed >= -1e-9);
        if (elapsed >= 0) assert.ok(Math.abs(2.6 - team.controllers[j]._demoTimer - elapsed) < 1e-8);
      }
    }
    assert.deepEqual(voice, cfg.team.slice(0, 5).map(m => m.paopao));
    team.triggerDemo('sleep');
    for (let i = 0; i < hz * 4; i++) team.update(1 / hz, { cursorX: 0, cursorY: 0 }, cfg);
    assert.ok(team.controllers.every(c => c.activeClip === 'sleep'));
  });

  test('seven mixed characters clear the projected spine on reversal at ' + hz + ' Hz', () => {
    const team = new PaopaoTeam(new PaopaoController(640, 420));
    const boxSizePx = 140;
    const cfg = { ...normalizeSettings({ teamCount: 7 }), bounds, boxSizePx };
    let maxBend = 0;
    for (let i = 0; i < hz * 6; i++) {
      const group = team.update(1 / hz, { cursorX: (Math.floor(i / hz) % 2) ? 95 : 1210, cursorY: 400 }, cfg);
      const body = group[5];
      const axis = spineAxis(body.pose.yaw, boxSizePx);
      maxBend = Math.max(maxBend, Math.abs(body.pose.spineBend));
      for (const m of group) {
        if (m === body) continue;
        const dx = m.x - body.x, dy = m.y - body.y;
        const t = Math.max(-1, Math.min(1, (dx * axis.x + dy * axis.y) / (axis.x ** 2 + axis.y ** 2)));
        const clearance = Math.hypot(dx - axis.x * t, dy - axis.y * t);
        assert.ok(clearance >= (0.55 + Math.abs(body.pose.spineBend) * 0.14) * boxSizePx - 0.3, i + ' ' + clearance);
      }
    }
    assert.ok(maxBend > 0.1 && maxBend <= 0.38);
  });
}

test('audio follows the current slot identity and only the highest priority loop', () => {
  const team = new PaopaoTeam(new PaopaoController());
  const cfg = { ...normalizeSettings({ teamCount: 2, behaviorMode: 'roam' }), bounds };
  const audio = new PaopaoAudioEngine();
  const events = [];
  audio.enabled = true;
  audio.playOneShot = (key, opts) => events.push([key, opts.rate]);
  team.on('voice', e => audio.playVoice(e.loud, e.paopao));
  team.update(1 / 60, { cursorX: 0, cursorY: 0 }, cfg);
  cfg.team[1].paopao = 'wang';
  const c = team.controllers[1];
  for (let i = 0; i < 12; i++) {
    team.update(1 / 60, { cursorX: c.posX + (i % 2 ? 5 : -5), cursorY: c.posY }, cfg);
  }
  assert.equal(events.length, 1);
  assert.equal(events[0][1], getPaopao('wang').voice.pitch);
  assert.ok(getPaopao('wang').voice.soft.includes(events[0][0]));
  audio.syncLoop = (...args) => events.push(args);
  audio.syncTeamLoops([{ state: 'sleep' }, { state: 'happyHop' }, { state: 'scrollRoll', paopao: 'si' }]);
  assert.deepEqual(events.slice(1), [['scrollRoll', 'si']]);
});

test('crossing and parallel spines use segment distances', () => {
  const a = { x: 8, y: 0 }, b = { x: 0, y: 6 };
  assert.deepEqual(capsuleDelta(4, 3, a, b), { dx: 0, dy: 0 });
  assert.deepEqual(capsuleDelta(4, 3, a, a), { dx: 0, dy: 3 });
  assert.deepEqual(capsuleDelta(18, 0, a, a), { dx: 2, dy: 0 });
});

test('both bend limits keep spine, paws and dorsal roots attached and silhouette in frame', () => {
  const size = 128;
  for (const spineBend of [-0.38, 0.38]) {
    for (const yaw of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      const pose = { ...restPose(), spineBend, yaw };
      const opts = { paopao: 'longnian', width: size, height: size, groundShadow: false };
      const f = preparePaopaoFrame(pose, opts);
      for (const p of [f.pHead, f.pMid, f.pRump, f.pTailTip]) {
        assert.ok(Math.abs(p[0] - spineOffset(spineBend, p[2])) < 1e-8);
        assert.ok(evalBody(f, ...p) < 0);
      }
      for (const [i, p] of f.footC.entries()) {
        assert.ok(Math.abs(p[0] - spineOffset(spineBend, p[2]) - (i % 2 ? -1 : 1) * (i < 2 ? 0.31 : 0.29)) < 1e-8);
      }
      for (let i = 0; i < 14; i++) {
        const t = (i + 0.5) / 14, z = 0.56 - t * 1.82;
        assert.ok(evalBody(f, spineOffset(spineBend, z), 0.85 - t * 0.085, z) < 0);
      }
      const pixels = renderPaopaoCPU(pose, opts);
      for (let i = 0; i < size; i++) {
        for (const j of [i, size * (size - 1) + i, size * i, size * i + size - 1]) assert.equal(pixels[4 * j + 3], 0);
      }
    }
  }
});
