import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSettings } from '../web/app/settings_store.js';
import { PaopaoController } from '../web/engine/paopao_controller.js';
import { PaopaoTeam } from '../web/engine/paopao_team.js';
import { preparePaopaoFrame } from '../web/engine/paopao_frame.js';
import { CLIPS } from '../web/engine/paopao_clips.js';
import { evalBody } from '../web/engine/body_sdf.js';

const bounds = { minX: 80, minY: 120, maxX: 1220, maxY: 760 };

test('single-pet settings migrate and team preferences survive shrinking', () => {
  const old = normalizeSettings({ paopao: 'si' });
  assert.equal(old.teamCount, 1);
  assert.equal(old.team[0].paopao, 'si');
  const cfg = normalizeSettings({ teamCount: 90, team: [null, { mode: 'bad', action: 'bad' },
    { paopao: 'si', action: 'sleep', mode: 'stationary' }] });
  assert.equal(cfg.teamCount, 4);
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
