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
  callDBus(APP, '/', APP, 'At', [
    Math.round(p.x), Math.round(p.y),
    s.x, s.y, s.width, s.height,
    hidden ? 1 : 0, buttons, 0, 1, full ? 1 : 0,
  ].join(' '));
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
  registerShortcut('PaopaoCursorToggle', 'Pause Paopao Cursor', 'Alt+Shift+D',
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
}
