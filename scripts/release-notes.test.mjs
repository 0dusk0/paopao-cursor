import test from 'node:test';
import assert from 'node:assert/strict';
import {current,render,refresh,historical} from './publish-release.mjs';

const base='https://github.com/example/repo';
function release(tag,...files) {
  return {tag_name:tag,html_url:base+'/releases/tag/'+tag,
    assets:files.map(name=>({name,browser_download_url:base+'/'+tag+'/'+name}))};
}
test('separate platform tags, actual files, numeric ordering and idempotent archives',()=>{
  const main=release('v1.0.10','pet.pkg.tar.zst','pet.rpm','pet-gifs.zip');
  const old=release('v1.0.9');
  const win=release('windows-v1.0.9','PaopaoCursor-windows-x64.exe','SHA256SUMS.txt');
  assert.deepEqual(current([old,win,main,{...release('v2.0.0'),draft:true}]),[main,win]);
  main.body=render(main,null,base,'new features');
  assert.match(main.body,/sudo pacman -U .\/pet.pkg.tar.zst/);
  assert.doesNotMatch(main.body,/\.deb|\.dmg/);
  assert.match(refresh(main,win,base),/windows-v1.0.9\/PaopaoCursor/);
  win.body=render(win,old,base,'GPU');
  assert.match(refresh(win,main,base),/v1.0.10\/pet-gifs.zip/);
  old.body='original';
  old.body=historical(old,base);
  assert.match(old.body,/original/);
  assert.equal(historical(old,base),null);
});

test('unified v1.0.9 links its own Windows files instead of the older dedicated release', () => {
  const main = release('v1.0.9', 'PaopaoCursor-windows-x64.exe', 'app.msi', 'app-setup.exe');
  const old = release('windows-v1.0.8', 'PaopaoCursor-windows-x64.exe');
  main.body = render(main, old, base, '启动优化');
  const body = refresh(main, old, base);
  assert.match(body, /v1.0.9\/PaopaoCursor-windows-x64.exe/);
  assert.match(body, /app.msi/);
  assert.match(body, /app-setup.exe/);
  assert.doesNotMatch(body, /windows-v1.0.8/);
});

test('v2 release links the seven-character animation pack', () => {
  const main = release('v2.0.0', 'PaopaoCursor-2.0.0-gifs.zip');
  assert.match(render(main, null, base, '攀爬'), /七角色 GIF 合集/);
});
