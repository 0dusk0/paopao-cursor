import test from 'node:test';
import assert from 'node:assert/strict';
import { initAutostart } from '../web/app/autostart.js';

test('startup reads OS status, handles stale locations, writes only on change and rolls back failures', async t => {
  let focus, state = 'moved', fail = false;
  const calls = [];
  globalThis.window = { addEventListener(_, fn) { focus = fn; } };
  t.after(() => { delete globalThis.window; });
  const store = { isTauri: true, async invoke(command, {enabled}) {
    assert.equal(command, 'windows_autostart');
    calls.push(enabled);
    if (fail) throw Error('access denied');
    if (enabled !== null) state = enabled ? 'enabled' : 'disabled';
    return state;
  }};
  const row = {style: {display: 'none'}}, toggle = {}, hint = {};
  await initAutostart(store, row, toggle, hint);
  assert.equal(toggle.checked, false);
  assert.match(hint.textContent, /其他位置/);
  toggle.checked = true;
  await toggle.onchange();
  assert.equal(toggle.checked, true);
  fail = true;
  toggle.checked = false;
  await toggle.onchange();
  assert.equal(toggle.checked, true);
  assert.equal(toggle.disabled, false);
  fail = false;
  toggle.checked = false;
  await toggle.onchange();
  assert.equal(toggle.checked, false);
  state = 'enabled';
  await focus();
  assert.equal(toggle.checked, true);
  assert.deepEqual(calls, [null, true, false, false, null]);
});
test('startup is hidden in browsers and on other platforms', async () => {
  const row = { style: {display:'none'} };
  globalThis.window = { addEventListener() {} };
  for (const isTauri of [false, true]) {
    await initAutostart({isTauri, invoke: async () => 'unsupported'}, row, {}, {});
    assert.equal(row.style.display, 'none');
  }
  delete globalThis.window;
});
