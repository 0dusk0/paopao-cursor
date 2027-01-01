import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSettings } from '../web/app/settings_store.js';
import { PaopaoController } from '../web/engine/paopao_controller.js';
import { PaopaoTeam } from '../web/engine/paopao_team.js';

const bounds = { minX: 0, minY: 0, maxX: 1900, maxY: 1100 };
const input = { cursorX: 1700, cursorY: 940 };
function check(group, size) {
  const radius = p => size * .36 * (['shu','si'].includes(p.paopao) ? .345/.32 : 1);
  for (const [i, p] of group.entries()) {
    assert.ok(p.x >= 0 && p.y >= 0 && p.x <= bounds.maxX && p.y <= bounds.maxY);
    for (const q of group.slice(0,i)) {
      const d = Math.hypot(p.x-q.x,p.y-q.y);
      assert.ok(d >= radius(p)+radius(q)-.3, `${p.paopao}/${q.paopao} at ${size}px: ${d}`);
    }
  }
}
for (const hz of [30,60,120]) test('five roaming pets, corner spawn and live resizing at '+hz+' Hz',()=>{
  const team = new PaopaoTeam(new PaopaoController(0,0));
  const cfg = {...normalizeSettings({teamCount:5,behaviorMode:'roam'}),bounds};
  team.update(1/hz,input,cfg);
  for (const c of team.controllers) c.setPosition(0,0);
  for (const size of [82,204,510,120,306]) {
    cfg.boxSizePx=size;
    for(let i=0;i<3*hz;i++) check(team.update(1/hz,input,cfg),size);
  }
});
test('roaming avoids a parked pet even without followers',()=>{
  const team = new PaopaoTeam(new PaopaoController(400,350));
  const cfg = {...normalizeSettings({teamCount:2,behaviorMode:'stationary',team:[{}, {mode:'roam'}]}),bounds};
  team.update(1/60,input,cfg);
  team.controllers[1].setPosition(400,350);
  for(const sizePct of [40,100,250]){
    const group=team.update(1/60,input,{...cfg,sizePct});
    assert.deepEqual([group[0].x,group[0].y],[400,350]);
    check(group,204*sizePct/100);
  }
});

test('a head-on approach turns aside instead of walking in place', () => {
  const team = new PaopaoTeam(new PaopaoController(500, 450));
  const cfg = { ...normalizeSettings({teamCount:2,behaviorMode:'roam'}), bounds, boxSizePx:204 };
  team.update(1/60,input,cfg);
  for (const [i,c] of team.controllers.entries()) {
    c.setPosition(i ? 740 : 500,450);
    c._roamState='stroll';
    c._roamTargetX=i ? 350 : 900;
    c._roamTargetY=450;
  }
  let movedAside=false;
  for (let i=0;i<90;i++) {
    const group=team.update(1/60,input,cfg);
    check(group,204);
    movedAside ||= Math.abs(group[0].y-group[1].y)>60;
  }
  assert.ok(movedAside);
});
