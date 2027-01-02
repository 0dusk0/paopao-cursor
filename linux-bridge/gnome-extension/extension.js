import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

const APP = 'com.paopao.cursor';
const IFACE_XML = `<node><interface name="${APP}">
  <method name="Hide"><arg type="b" direction="in"/></method>
  <method name="Hotkey"><arg type="s" direction="in"/><arg type="b" direction="out"/></method>
</interface></node>`;

export default class PaopaoCursorExtension extends Extension {
  enable() {
    this._hidden = false;
    this._action = 0;
    this._beat = 0;
    this._told = '';
    this._us = Gio.DBusExportedObject.wrapJSObject(IFACE_XML, this);
    this._us.export(Gio.DBus.session, '/com/paopao');
    this._watch = Gio.bus_watch_name(
      Gio.BusType.SESSION,
      APP,
      0,
      (_bus, _name, owner) => this._start(owner),
      () => this._stop()
    );
  }

  disable() {
    if (this._beat) this._call('Gone');
    this._stop();
    if (this._watch) Gio.bus_unwatch_name(this._watch);
    if (this._us) this._us.unexport();
    this._watch = 0;
    this._us = null;
    this._tracker = null;
  }

  _start(owner) {
    this._stop();
    this._appOwner = owner;
    this._findOverlay(owner);
    this._monitors = Main.layoutManager.connect('monitors-changed', () => {
      this._arrange();
      this._tell();
    });
    this._scroll = global.stage.connect('captured-event', (_, event) => {
      if (event.type() === Clutter.EventType.SCROLL) this._wheel(event);
      return Clutter.EVENT_PROPAGATE;
    });
    this._tracker = global.backend.get_cursor_tracker?.() ?? Meta.CursorTracker.get_for_display(global.display);
    this._last = 0;
    this._moved = this._tracker.connect('position-invalidated', () => {
      if (Date.now() - this._last >= 7) this._tell();
    });
    this._pressed = global.display.connect('accelerator-activated', (_, action) => {
      if (action && action === this._action) this._call('Key');
    });
    this._beat = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 25, () => {
      this._tell();
      return GLib.SOURCE_CONTINUE;
    });
    this._call('Ready');
  }

  _stop() {
    if (!this._beat) return;
    GLib.source_remove(this._beat);
    if (this._monitors) Main.layoutManager.disconnect(this._monitors);
    if (this._scroll) global.stage.disconnect(this._scroll);
    if (this._tracker && this._moved) this._tracker.disconnect(this._moved);
    if (this._pressed) global.display.disconnect(this._pressed);
    this._beat = 0;
    this._appOwner = null;
    this._appPid = null;
    this._overlay = null;
    if (this._overlayWindows) {
      global.window_manager.disconnect(this._overlayWindows);
      this._overlayWindows = 0;
    }
    this._moved = 0;
    this._pressed = 0;
    this._told = '';
    this.Hide(false);
    this.Hotkey('');
  }

  _findOverlay(owner) {
    const bus = Gio.DBus.session;
    bus.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
      'GetConnectionUnixProcessID', new GLib.Variant('(s)', [owner]),
      new GLib.VariantType('(u)'), Gio.DBusCallFlags.NONE, -1, null, (conn, result) => {
        let pid;
        try {
          [pid] = conn.call_finish(result).deepUnpack();
        } catch {
          return;
        }
        if (this._appOwner !== owner) return;
        this._appPid = pid;
        const arrange = (win) => {
          if (!win || win === this._overlay ||
              win.get_client_type() !== Meta.WindowClientType.WAYLAND ||
              win.get_pid() !== pid || win.get_title() !== 'Paopao Overlay') return;
          this._overlay = win;
          win.make_above();
          win.stick();
          this._arrange();
        };
        this._overlayWindows = global.window_manager.connect('map', (_manager, actor) => {
          arrange(actor.meta_window);
        });
        for (const actor of global.get_window_actors()) arrange(actor.meta_window);
      });
  }

  _bounds() {
    const monitors = Main.layoutManager.monitors;
    if (!monitors?.length) return { x: 0, y: 0, width: global.screen_width, height: global.screen_height };
    const x = Math.min(...monitors.map(m => m.x));
    const y = Math.min(...monitors.map(m => m.y));
    const width = Math.max(...monitors.map(m => m.x + m.width)) - x;
    const height = Math.max(...monitors.map(m => m.y + m.height)) - y;
    return { x, y, width, height };
  }

  _arrange() {
    const { x, y, width, height } = this._bounds();
    this._overlay?.move_resize_frame(false, x, y, width, height);
  }

  _wheel(event) {
    const dir = event.get_scroll_direction();
    const { UP, DOWN, SMOOTH } = Clutter.ScrollDirection;
    const delta = dir === UP ? -1 : dir === DOWN ? 1 : dir === SMOOTH ? event.get_scroll_delta()[1] : 0;
    if (Number.isFinite(delta) && delta) this._call('Wheel', delta);
  }

  _covered(x, y) {
    if (Main.actionMode !== Shell.ActionMode.NORMAL) return true;
    try {
      const all = Main.layoutManager.uiGroup;
      let a = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
      while (a && a.get_parent() !== all) a = a.get_parent();
      const order = all.get_children();
      return order.indexOf(a) > order.indexOf(global.top_window_group);
    } catch {
      return false;
    }
  }

  _isFullscreen() {
    try {
      const w = global.display.focus_window;
      return !!(w && w.is_fullscreen && w.is_fullscreen());
    } catch {
      return false;
    }
  }

  _ledge() {
    try {
      const w = global.display.focus_window;
      if (!w || w.minimized || w === this._overlay || w.is_fullscreen?.()) return null;
      if (this._appPid != null && w.get_pid?.() === this._appPid) return null;
      if (Meta.WindowType?.NORMAL != null && w.get_window_type?.() !== Meta.WindowType.NORMAL) return null;
      if (Meta.MaximizeFlags?.BOTH != null && w.get_maximized?.() === Meta.MaximizeFlags.BOTH) return null;
      const r = w.get_frame_rect?.();
      if (!r || ![r.x, r.y, r.width, r.height].every(Number.isFinite) || r.width < 120 || r.height < 80) return null;
      return [Math.round(r.x), Math.round(r.x + r.width), Math.round(r.y), Math.round(r.y + r.height)];
    } catch {
      return null;
    }
  }

  _tell() {
    this._last = Date.now();
    const t = this._tracker;
    const [x, y, mods] = global.get_pointer();
    const raw = (mods >> 8) & 7;
    const isWayland = typeof Meta.is_wayland_compositor === 'function'
      ? Meta.is_wayland_compositor()
      : true;
    const buttons = isWayland ? (raw & 1) | ((raw & 4) >> 1) | ((raw & 2) << 1) : raw;
    let hotY = 0;
    let sprH = 0;
    try {
      const pic = t.get_sprite?.();
      if (pic) {
        hotY = t.get_hot?.()?.[1] ?? 0;
        sprH = pic.get_height?.() ?? 0;
      }
    } catch {

    }
    const covered = this._covered(x, y) ? 1 : 0;
    const full = this._isFullscreen() ? 1 : 0;
    const bounds = this._bounds();
    const fields = [
      Math.round(x), Math.round(y),
      bounds.x, bounds.y,
      bounds.width, bounds.height,
      covered, buttons, hotY, sprH, full,
    ];
    const ledge = full ? null : this._ledge();
    if (ledge) fields.push(...ledge);
    else fields.push(-2);
    const now = fields.join(' ');
    if (now !== this._told) {
      this._told = now;
      this._call('At', now);
    }
  }

  _call(what, text) {
    Gio.DBus.session.call(
      APP,
      '/',
      APP,
      what,
      text == null ? null : new GLib.Variant(typeof text === 'number' ? '(d)' : '(s)', [text]),
      null,
      Gio.DBusCallFlags.NO_AUTO_START,
      -1,
      null,
      null
    );
  }

  Hide(on) {
    if (on === !!this._hidden || (on && !this._beat)) return;
    const t = this._tracker;
    const seat = (global.stage.context?.get_backend() ?? Clutter.get_default_backend()).get_default_seat();
    this._hidden = on;
    try {
      if (on) seat.inhibit_unfocus?.();
      if (t.inhibit_cursor_visibility) {
        if (on) t.inhibit_cursor_visibility();
        else t.uninhibit_cursor_visibility();
      } else if (t.set_pointer_visible) {
        t.set_pointer_visible(!on);
      }
      if (!on) seat.uninhibit_unfocus?.();
    } catch {

    }
  }

  Hotkey(keys) {
    if (this._action) global.display.ungrab_accelerator(this._action);
    this._action = 0;
    if (!keys) return true;
    const parts = keys.split('+');
    const key = parts.pop();
    const accel = parts.map((p) => `<${p === 'Ctrl' ? 'Control' : p}>`).join('') + key;
    this._action = global.display.grab_accelerator(accel, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT);
    if (!this._action) return false;
    Main.wm.allowKeybinding(Meta.external_binding_name_for_action(this._action), Shell.ActionMode.ALL);
    return true;
  }
}
