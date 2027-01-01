// Read the OS registration, never a cached preference shared with other devices.
export function initAutostart(store, row, toggle, hint) {
  if (!store.isTauri) return;
  let busy = false;
  let saved = false;
  async function sync(enabled = null) {
    if (busy) return;
    busy = true;
    toggle.disabled = true;
    try {
      const state = await store.invoke('windows_autostart', { enabled });
      if (!state || state === 'unsupported') return;
      row.style.display = '';
      saved = state === 'enabled';
      toggle.checked = saved;
      hint.textContent = state === 'moved'
        ? '启动项指向其他位置，开启可更新到当前程序'
        : '当前用户登录后在托盘运行';
    } catch (err) {
      row.style.display = '';
      toggle.checked = saved;
      hint.textContent = '无法访问启动项，点击重试';
      hint.title = String(err);
    } finally {
      busy = false;
      toggle.disabled = false;
    }
  }
  toggle.onchange = () => sync(toggle.checked);
  window.addEventListener('focus', () => sync());
  return sync();
}
