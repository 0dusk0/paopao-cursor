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
        for (const [along, rad] of [[.080, .075], [0, .102], [-.104, .108]]) {
          const q = [
            f.leftTagAnchor[0] + up[0] * along - f.tailBasis[0][0] * rad,
            f.leftTagAnchor[1] + up[1] * along - f.tailBasis[0][1] * rad,
            f.leftTagAnchor[2] + up[2] * along - f.tailBasis[0][2] * rad,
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
      for (const [along, radius] of [[.080, .075], [0, .102], [-.104, .108]]) {
        const center = add3(g.leftTagAnchor, matMulV(g.leftTagBasis, [0, along, 0]));
        assert.ok(evalBody(g, ...center) > radius, clip.en + ' gourd');
      }
      assert.ok(evalBody(g, ...g.beadCenter) > .066, clip.en + ' ling bead');
    }
  }
});

test('Ling wears the hemp harness around the hip with the gourd waist cord tied on the flank', () => {
  for (const clip of Object.values(CLIPS)) for (let i = 0; i < 12; i++) {
    const f = preparePaopaoFrame(clip.pose(i / 12, 'ling'), { paopao: 'ling' });
    assert.ok(evalBody(f, ...f.leftCordCenter) < -0.1, clip.en);
    const skinDist = evalBody(f, ...f.linkCordCap.a);
    assert.ok(skinDist >= 0.004 && skinDist <= 0.025, clip.en + ' attach ' + skinDist);
    const tie = sub3(f.linkCordCap.a, f.leftCordCenter);
    assert.ok(Math.abs(f.leftCordBasis[1].reduce((sum, x, k) => sum + x * tie[k], 0)) < 1e-6);
    assert.ok(f.beadCenter[1] < f.leftTagAnchor[1], clip.en + ' bead below waist');
    assert.ok(f.knotCap.b[1] < f.beadCenter[1], clip.en + ' tassel hangs down');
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

test('sibling chemistry skits trigger within range, honor cooldown and interrupt immediately on cursor input', () => {
  const team = new PaopaoTeam(new PaopaoController(400, 400));
  const cfg = {
    ...normalizeSettings({
      teamCount: 2,
      paopao: 'nian',
      behaviorMode: 'stationary',
      team: [{ paopao: 'nian' }, { paopao: 'dusk' }],
    }),
    bounds,
    boxSizePx: 204,
  };
  const events = [];
  team.on('social', (e) => events.push(e));
  team.update(1 / 60, { cursorX: 1100, cursorY: 700 }, cfg);
  team.controllers[0].setPosition(400, 400);
  team.controllers[1].setPosition(560, 400);
  team.controllers[0]._idleTimer = 1.2;
  team.controllers[1]._idleTimer = 1.2;
  team.update(1 / 60, { cursorX: 1100, cursorY: 700 }, cfg);
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'nianTease');
  assert.equal(team.controllers[0]._socialKind, 'nianTease');
  assert.equal(team.controllers[1]._socialKind, 'duskShy');

  const interrupted = team.update(1 / 60, { cursorX: 410, cursorY: 400, leftClicked: true }, cfg);
  assert.equal(team.controllers[0]._socialTimer, 0);
  assert.equal(interrupted[0].state, 'clickBounce');

  const disabledTeam = new PaopaoTeam(new PaopaoController(400, 400));
  const offCfg = { ...cfg, offActions: ['social'] };
  disabledTeam.update(1 / 60, { cursorX: 1100, cursorY: 700 }, offCfg);
  disabledTeam.controllers[1].setPosition(560, 400);
  disabledTeam.update(1 / 60, { cursorX: 1100, cursorY: 700 }, offCfg);
  assert.equal(disabledTeam.controllers[0]._socialTimer, 0);
});

test('shu cares for drowsy sibling without waking it, and ling/wang play solo rest skits', () => {
  const team = new PaopaoTeam(new PaopaoController(400, 400));
  const cfg = {
    ...normalizeSettings({
      teamCount: 2,
      paopao: 'shu',
      behaviorMode: 'stationary',
      team: [{ paopao: 'shu' }, { paopao: 'dusk' }],
    }),
    bounds,
    boxSizePx: 204,
  };
  team.update(1 / 60, { cursorX: 1100, cursorY: 700 }, cfg);
  team.controllers[0].setPosition(400, 400);
  team.controllers[1].setPosition(560, 400);
  team.controllers[0]._idleTimer = 1.2;
  team.controllers[1]._sleepStage = 'sleeping';
  const group = team.update(1 / 60, { cursorX: 1100, cursorY: 700 }, cfg);
  assert.equal(team.controllers[0]._socialKind, 'shuCare');
  assert.equal(team.controllers[1]._sleepStage, 'sleeping');
  assert.equal(group[1].sleeping, true);

  for (const [id, expected] of [['ling', 'lingSip'], ['wang', 'wangPonder']]) {
    const solo = new PaopaoTeam(new PaopaoController(400, 400));
    const soloCfg = { ...normalizeSettings({ teamCount: 1, paopao: id, behaviorMode: 'stationary' }), bounds, boxSizePx: 204 };
    solo.update(1 / 60, { cursorX: 1100, cursorY: 700 }, soloCfg);
    solo.controllers[0]._idleTimer = 3.0;
    solo.update(1 / 60, { cursorX: 1100, cursorY: 700 }, soloCfg);
    assert.equal(solo.controllers[0]._socialKind, expected);
  }
});

test('cuddle pile gathers roaming siblings beside drowsy longnian without collision or deadlock', () => {
  const team = new PaopaoTeam(new PaopaoController(500, 420));
  const cfg = {
    ...normalizeSettings({
      teamCount: 3,
      paopao: 'longnian',
      behaviorMode: 'roam',
      team: [{ paopao: 'longnian' }, { paopao: 'dusk' }, { paopao: 'shu' }],
    }),
    bounds,
    boxSizePx: 180,
  };
  const input = { cursorX: 1150, cursorY: 700 };
  team.update(1 / 60, input, cfg);
  team.controllers[0].setPosition(520, 420);
  team.controllers[0]._roamState = 'pause';
  team.controllers[0]._roamTimer = 20;
  team.controllers[0]._sleepStage = 'drowsy';
  team.controllers[1].setPosition(860, 420);
  team.controllers[1]._roamState = 'pause';
  team.controllers[1]._idleTimer = 4.0;
  team.controllers[1]._roamTimer = 10;
  team.controllers[2].setPosition(220, 420);
  team.controllers[2]._roamState = 'pause';
  team.controllers[2]._idleTimer = 4.0;
  team.controllers[2]._roamTimer = 10;

  team.update(1 / 60, input, cfg);
  assert.ok(team.controllers[1]._cuddleTarget !== null);
  assert.ok(team.controllers[2]._cuddleTarget !== null);

  let group;
  for (let i = 0; i < 240; i++) {
    group = team.update(1 / 60, input, cfg);
  }
  assert.ok(Math.hypot(group[1].x - group[0].x, group[1].y - group[0].y) < 280);
  assert.ok(Math.hypot(group[2].x - group[0].x, group[2].y - group[0].y) < 280);

  const wake = team.update(1 / 60, { cursorX: group[1].x + 20, cursorY: group[1].y }, cfg);
  assert.equal(team.controllers[1]._cuddleTarget, null);
  assert.equal(wake[1].sleeping, false);
});

test('window ledge perch packs multiple pets inside narrow windows, arcs across focus switches and falls back to roam', () => {
  const team = new PaopaoTeam(new PaopaoController(300, 600));
  const cfg = { ...normalizeSettings({ teamCount: 3, behaviorMode: 'perch' }), bounds, boxSizePx: 160 };
  const ledgeA = { left: 320, right: 620, top: 260 };
  let group;
  let peakBounce = 0;
  for (let i = 0; i < 90; i++) {
    group = team.update(1 / 60, { cursorX: 1100, cursorY: 700, ledge: ledgeA }, cfg);
    peakBounce = Math.max(peakBounce, group[0].pose.bounceY);
  }
  assert.ok(peakBounce > 0.15);
  for (const m of group) {
    assert.ok(Math.abs(m.y - ledgeA.top) < 1);
    assert.ok(m.x >= ledgeA.left && m.x <= ledgeA.right);
  }

  const ledgeB = { left: 720, right: 1140, top: 180 };
  let switchPeak = 0;
  for (let i = 0; i < 90; i++) {
    group = team.update(1 / 60, { cursorX: 100, cursorY: 700, ledge: ledgeB }, cfg);
    switchPeak = Math.max(switchPeak, group[0].pose.bounceY);
  }
  assert.ok(switchPeak > 0.15);
  for (const m of group) {
    assert.ok(Math.abs(m.y - ledgeB.top) < 1);
    assert.ok(m.x >= ledgeB.left && m.x <= ledgeB.right);
  }

  for (let i = 0; i < 90; i++) {
    group = team.update(1 / 60, { cursorX: 100, cursorY: 700, ledge: null }, cfg);
  }
  assert.equal(group.length, 3);
  for (const m of group) {
    assert.ok(m.x >= bounds.minX && m.x <= bounds.maxX && m.y >= bounds.minY && m.y <= bounds.maxY);
  }
});

for (const hz of [30, 60, 120]) {
  test(`perch siblings meet, gather, wake and recover from overflow at ${hz} Hz`, () => {
    const team = new PaopaoTeam(new PaopaoController(300, 600));
    const cfg = { ...normalizeSettings({
      teamCount: 2, behaviorMode: 'perch', paopao: 'nian',
      team: [{ paopao: 'nian' }, { paopao: 'dusk' }],
    }), bounds, boxSizePx: 204 };
    const input = { cursorX: 1100, cursorY: 700, ledge: { left: 200, right: 1100, top: 260 } };
    let encounters = 0;
    team.on('social', () => encounters++);
    const run = seconds => {
      let group;
      for (let i = 0; i < seconds * hz; i++) group = team.update(1 / hz, input, cfg);
      return group;
    };
    const awake = run(2);
    assert.ok(encounters > 0);
    const asleep = run(25);
    assert.ok(team.controllers.every(c => c._sleepStage === 'sleeping'));
    assert.ok(asleep[1].x - asleep[0].x < awake[1].x - awake[0].x);
    assert.ok(asleep.every(m => m.y === 260));
    input.cursorX = asleep[0].x;
    input.cursorY = 260;
    run(1 / hz);
    assert.ok(team.controllers.every(c => c._sleepStage === 'waking'));
    input.ledge.right = 320;
    const narrow = run(3);
    assert.deepEqual(team.modes, ['perch', 'roam']);
    assert.ok(Math.hypot(narrow[1].x - narrow[0].x, narrow[1].y - narrow[0].y) > 120);
    input.ledge.right = 1100;
    assert.ok(run(2).every(m => m.y === 260));
    input.ledge = { left: -700, right: -100, top: 260 };
    run(1 / hz);
    assert.deepEqual(team.modes, ['roam', 'roam']);
  });
}

test('longnian gets horizontal clearance and follows overlapping ledges during social play', () => {
  const team = new PaopaoTeam(new PaopaoController(300, 600));
  const cfg = { ...normalizeSettings({
    teamCount: 2, behaviorMode: 'perch', paopao: 'longnian',
    team: [{ paopao: 'longnian' }, { paopao: 'dusk' }],
  }), bounds, boxSizePx: 204 };
  const input = { cursorX: 1100, cursorY: 700, ledge: { left: 100, right: 900, top: 260 } };
  const step = () => team.update(1 / 60, input, cfg);
  for (let i = 0; i < 120; i++) step();
  assert.ok(team.controllers.every(c => c._socialTimer > 0));
  input.ledge = { left: 300, right: 1100, top: 260 };
  step();
  assert.ok(team.controllers.every(c => !c._socialTimer && c._jumpDur > 0));
  for (let i = 0; i < 1600; i++) step();
  const group = step();
  assert.ok(group[1].x - group[0].x >= 156);
  assert.ok(team.controllers.every(c => c._sleepStage === 'sleeping'));
});

for (const hz of [30, 60, 120]) {
  test(`perch climbs opposite sides in steps before sibling play at ${hz} Hz`, () => {
    const team = new PaopaoTeam(new PaopaoController(300, 600));
    const cfg = { ...normalizeSettings({ teamCount: 2, behaviorMode: 'perch', windowClimb: true, paopao: 'nian',
      team: [{ paopao: 'nian' }, { paopao: 'dusk' }] }), bounds, boxSizePx: 204 };
    const ledge = { left: 260, right: 990, top: 240, bottom: 580 };
    const input = { cursorX: 1190, cursorY: 710, ledge };
    let encounters = 0;
    team.on('social', () => encounters++);
    const levels = new Set();
    let lastY = Infinity;
    let group;
    for (let i = 0; i < 3.5 * hz; i++) {
      group = team.update(1 / hz, input, cfg);
      if (group[0].state !== 'climb') continue;
      assert.equal(encounters, 0);
      assert.equal(group[1].state, 'climb');
      assert.ok(group[0].x < ledge.left && group[1].x > ledge.right);
      assert.ok(group[0].y <= lastY && group[0].y >= ledge.top && group[0].y <= ledge.bottom);
      if (Math.abs(lastY - group[0].y) < 1) levels.add(Math.round(group[0].y / 10));
      lastY = group[0].y;
    }
    assert.ok(levels.size >= 5);
    assert.equal(encounters, 1);
    assert.ok(group.every(m => m.y === ledge.top));
  });
}

test('one-sided climb queues, retargets, cancels on loss and jumps when both sides are blocked', () => {
  const team = new PaopaoTeam(new PaopaoController(300, 600));
  const cfg = { ...normalizeSettings({ teamCount: 3, behaviorMode: 'perch', windowClimb: true }), bounds, boxSizePx: 180 };
  const input = { cursorX: 1180, cursorY: 700, ledge: { left: 0, right: 850, top: 250, bottom: 550 } };
  const step = () => team.update(1 / 60, input, cfg);
  const seen = new Set();
  for (let i = 0; i < 420; i++) {
    const group = step();
    const active = group.filter(m => m.state === 'climb');
    assert.ok(active.length <= 1);
    if (active.length) {
      assert.ok(active[0].x > input.ledge.right);
      seen.add(group.indexOf(active[0]));
    }
  }
  assert.equal(seen.size, 3);
  assert.ok(step().every(m => m.y === 250));
  input.ledge = { left: 450, right: 1300, top: 180, bottom: 400 };
  for (let i = 0; i < 50; i++) step();
  assert.ok(step().some(m => m.state === 'climb' && m.x < 450));
  input.ledge = null;
  step();
  assert.ok(team.controllers.every(c => !c._climb && !c._jumpDur));
  input.ledge = { left: 0, right: 1300, top: 250, bottom: 500 };
  for (let i = 0; i < 60; i++) assert.ok(step().every(m => m.state !== 'climb'));
  assert.ok(step().every(m => m.y === 250));
});

test('Win32 dragging carries a social pair and switching HWND restarts the climb', () => {
  const team = new PaopaoTeam(new PaopaoController(300, 600));
  const cfg = { ...normalizeSettings({
    teamCount: 2, behaviorMode: 'perch', windowClimb: true, paopao: 'nian',
    team: [{ paopao: 'nian' }, { paopao: 'dusk' }],
  }), bounds, boxSizePx: 160 };
  const ledge = { id: 10, left: 200, right: 800, top: 220, bottom: 550 };
  const step = () => team.update(1 / 60, { cursorX: 1190, cursorY: 720, ledge }, cfg);
  for (let i = 0; i < 185; i++) {
    const x = 200 + (i % 2) * 35;
    Object.assign(ledge, { left: x, right: x + 600, top: x + 20, bottom: x + 350 });
    step();
  }
  assert.ok(team.controllers.every(c => !c._jumpDur && c._socialTimer > 0));
  const before = step();
  ledge.left += 200;
  ledge.right += 200;
  ledge.top += 80;
  ledge.bottom += 80;
  const after = step();
  after.forEach((m, i) => {
    assert.equal(m.state, 'social');
    assert.ok(Math.abs(m.x - before[i].x - 200) < 0.01);
    assert.equal(m.y, ledge.top);
  });
  ledge.id++;
  step();
  assert.ok(team.controllers.every(c => c._jumpDur > 0 && !c._socialTimer));
});

test('optional window climbing keeps perching, follows moves and handles a mid-climb toggle', () => {
  for (const id of [undefined, 73]) {
    const team = new PaopaoTeam(new PaopaoController(310, 610));
    const cfg = { ...normalizeSettings({ behaviorMode: 'perch' }), bounds, boxSizePx: 160 };
    const input = { cursorX: 1180, cursorY: 700, ledge: { id, left: 240, right: 900, top: 240, bottom: 600 } };
    const step = () => team.update(1 / 60, input, cfg)[0];
    assert.equal(cfg.windowClimb, false);
    cfg.windowClimb = normalizeSettings({ windowClimb: true }).windowClimb;
    for (let i = 0; i < 40; i++) step();
    assert.equal(step().state, 'climb');
    cfg.windowClimb = normalizeSettings({}).windowClimb;
    const land = () => {
      for (let i = 0; i < 50; i++) assert.notEqual(step().state, 'climb');
      assert.equal(team.modes[0], 'perch');
      assert.equal(step().y, input.ledge.top);
    };
    land();
    input.ledge = { ...input.ledge, left: 310, right: 970, top: 300 };
    land();
    input.ledge = null;
    step();
    assert.equal(team.modes[0], 'roam');
    input.ledge = { id, left: 200, right: 880, top: 220, bottom: 550 };
    land();
    cfg.windowClimb = true;
    assert.equal(step().y, 220);
    assert.equal(team.controllers[0]._jumpDur, 0);
  }
});
