const APP = 'com.paopao.cursor';
let last = 0;
const rest = new QTimer();
const beat = new QTimer();

function tell() {
  last = Date.now();
  const p = workspace.cursorPos;
  const s = workspace.virtualScreenGeometry;
  const w = workspace.activeWindow;
  const f = w && w.fullScreen && w.frameGeometry;
  const hidden = ['overview', 'windowview', 'desktopgrid'].some((e) => typeof workspace.isEffectActive === "function" && workspace.isEffectActive(e));
  const full = f && p.x >= f.x && p.y >= f.y && p.x < f.x + f.width && p.y < f.y + f.height;
  const qt = workspace.mouseButtons;
  const buttons = typeof qt === 'number' ? (qt & 1) | ((qt & 4) >> 1) | ((qt & 2) << 1) : -1;
  const fields = [
    Math.round(p.x), Math.round(p.y),
    s.x, s.y, s.width, s.height,
    hidden ? 1 : 0, buttons, 0, 1, full ? 1 : 0,
  ];
  const wg = !full && w && !w.minimized && !w.fullScreen && w.normalWindow && w.maximizeMode !== 3
    && (typeof overlayPid === 'undefined' || w.pid !== overlayPid) ? w.frameGeometry : null;
  if (wg && [wg.x, wg.y, wg.width, wg.height].every(Number.isFinite) && wg.width >= 120 && wg.height >= 80) {
    fields.push(Math.round(wg.x), Math.round(wg.x + wg.width), Math.round(wg.y), Math.round(wg.y + wg.height));
  }
  callDBus(APP, '/', APP, 'At', fields.join(' '));
}

if (workspace.mouseWheelChanged && workspace.mouseWheelChanged.connect) {
  workspace.mouseWheelChanged.connect(delta => {
    const y = typeof delta === 'number' ? delta : delta && delta.y;
    if (Number.isFinite(y) && y) callDBus(APP, '/', APP, 'Wheel', -y / 120);
  });
}

rest.singleShot = true;
rest.interval = 7;
rest.timeout.connect(tell);
workspace.cursorPosChanged.connect(() => {
  if (Date.now() - last >= 7) tell();
  else if (!rest.active) rest.start();
});
beat.interval = 500;
beat.timeout.connect(() => {
  callDBus('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
    'NameHasOwner', APP, (running) => {
      if (running === true) tell();
      if (running !== false) return;
      beat.stop();
      rest.stop();
      callDBus('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting', 'unloadScript', 'paopao-cursor');
    });
});
beat.start();
tell();

if (typeof registerShortcut === 'function') {
  const keys = (typeof toggleKey === 'string' && toggleKey || 'Alt+Shift+D').replace('Super+', 'Meta+');
  registerShortcut('PaopaoCursorToggle-' + keys, 'Pause Paopao Cursor', keys,
    () => callDBus(APP, '/', APP, 'Key'));
}


// Only the native Wayland launcher supplies a PID. XWayland uses override-redirect.
if (typeof overlayPid !== 'undefined') {
  function arrange(win) {
    if (win.pid !== overlayPid || win.caption !== 'Paopao Overlay') return;
    win.keepAbove = true;
    win.onAllDesktops = true;
    win.skipTaskbar = true;
    win.skipSwitcher = true;
    win.frameGeometry = workspace.virtualScreenGeometry;
  }
  workspace.windowAdded.connect(arrange);
  workspace.windowList().forEach(arrange);
  if (workspace.virtualScreenGeometryChanged) {
    workspace.virtualScreenGeometryChanged.connect(() => {
      workspace.windowList().forEach(arrange);
      tell();
    });
  }
}
