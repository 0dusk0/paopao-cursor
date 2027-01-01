import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSettings } from '../web/app/settings_store.js';
import { PaopaoController } from '../web/engine/paopao_controller.js';
import { PaopaoTeam } from '../web/engine/paopao_team.js';
import { preparePaopaoFrame, add3, matMulV, sub3, norm3, mul3s } from '../web/engine/paopao_frame.js';
import { CLIPS } from '../web/engine/paopao_clips.js';
import { evalBody, sdCap } from '../web/engine/body_sdf.js';

const bounds = { minX: 80, minY: 120, maxX: 1220, maxY: 760 };

test('single-pet settings migrate and team preferences survive shrinking', () => {
  const old = normalizeSettings({ paopao: 'si' });
  assert.equal(old.teamCount, 1);
  assert.equal(old.team[0].paopao, 'si');
  const cfg = normalizeSettings({ teamCount: 90, team: [null, { mode: 'bad', action: 'bad' },
    { paopao: 'si', action: 'sleep', mode: 'stationary' }] });
  assert.equal(cfg.teamCount, 5);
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
  for (const [paopao, length, width] of [['dusk',.41,.072],['shu',.456,.07],['nian',.376,.066],['si',.37,.068]]) {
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
