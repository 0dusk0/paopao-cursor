export function shortcut(event) {
  const key = /^(?:Key[A-Z]|Digit[0-9])$/.test(event.code) ? event.code.slice(-1) : null;
  const mods = [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Super'].filter(Boolean);
  if (!key || !mods.length || mods.join() === 'Shift') return null;
  return [...mods, key].join('+');
}

export function hideFullscreen(cfg, input) {
  return input.fullscreen && (cfg.fullscreenMode === 'all' || (cfg.fullscreenMode === 'games' && input.game)) &&
    !cfg.fullscreenWhitelist.includes(input.fullscreenApp || '');
}

export function initDesktopControls(store, $) {
  const win = store.isTauri && /Windows/i.test(navigator.userAgent);
  const key = $('#lbl-hotkey'), pick = $('#pick-dock'), allow = $('#allow-fullscreen');
  const capture = $('#opt-capture');
  let recording = false, picking = false, lastApp = '', failedKey = '';
  let pickTimer;
  capture.closest('label').hidden = !win;
  allow.parentElement.hidden = !win;
  $('#fullscreen-mode option[value="games"]').disabled = !win;
  capture.onchange = () => store.set({ hideFromCapture: capture.checked });
  $('#fullscreen-mode').onchange = e => store.set({ fullscreenMode: e.target.value });
  function refresh() {
    const cfg = store.now;
    capture.checked = cfg.hideFromCapture;
    $('#fullscreen-mode').value = cfg.fullscreenMode;
    if (!recording) key.textContent = cfg.hotkey === failedKey ? '注册失败' : cfg.hotkey;
    allow.disabled = !lastApp;
    allow.checked = cfg.fullscreenWhitelist.includes(lastApp);
    const app = $('#last-app');
    app.textContent = lastApp ? '上次全屏的程序：' + lastApp : '还没有程序进入过全屏';
    app.title = lastApp || '';
  }
  if (win) {
    store.listen('capture-status', ready => {
      $('#capture-status').hidden = ready;
    });
    store.listen('fullscreen-app', name => { lastApp = name; refresh(); });
    store.invoke('last_fullscreen_app').then(name => { lastApp ||= name; refresh(); }).catch(() => {});
  }
  allow.onchange = () => {
    if (!lastApp) return;
    const list = new Set(store.now.fullscreenWhitelist);
    if (allow.checked) list.add(lastApp);
    else list.delete(lastApp);
    store.set({ fullscreenWhitelist: [...list] });
  };
  store.listen('shortcut-error', () => { failedKey = store.now.hotkey; refresh(); });
  key.onclick = () => {
    recording = !recording;
    key.textContent = recording ? '请按组合键' : store.now.hotkey;
  };
  key.onblur = () => { recording = false; refresh(); };
  const setPick = on => {
    picking = on;
    clearTimeout(pickTimer);
    if (on) pickTimer = setTimeout(() => setPick(false), 30000);
    pick.disabled = on;
    pick.textContent = on ? 'Esc 取消' : '桌面选点';
  };
  pick.hidden = !store.isTauri;
  pick.onclick = () => {
    setPick(true);
    store.emit('pick-dock', picking).catch(() => setPick(false));
  };
  store.listen('pick-ended', () => setPick(false));
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && picking) {
      e.preventDefault();
      e.stopPropagation();
      setPick(false);
      store.emit('pick-dock', false).catch(() => {});
      return;
    }
    if (!recording) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    const value = shortcut(e);
    if (!value && e.key !== 'Escape') return;
    recording = false;
    if (value && value !== store.now.hotkey) {
      failedKey = '';
      store.set({ hotkey: value });
    }
    refresh();
  }, true);
  window.addEventListener('pagehide', () => { if (picking) store.emit('pick-dock', false); });
  $('#quit-app').parentElement.hidden = !store.isTauri;
  $('#quit-app').onclick = () => store.invoke('quit_app');
  store.on(refresh);
  refresh();
}
