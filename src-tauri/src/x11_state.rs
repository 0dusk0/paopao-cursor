use x11rb::connection::Connection;
use x11rb::protocol::{
    xfixes::{ConnectionExt as _, CursorNotifyMask},
    xproto::{Atom, AtomEnum, ConnectionExt as _, Window},
};

pub struct Desktop {
    root: Window,
    active: Atom,
    state: Atom,
    fullscreen: Atom,
    can_hide: bool,
    hidden: bool,
    pub text: bool,
    pub busy: bool,
}

impl Desktop {
    pub fn new(conn: &impl Connection, root: Window) -> Self {
        let atom = |name| {
            conn.intern_atom(false, name)
                .ok()?
                .reply()
                .ok()
                .map(|r| r.atom)
        };
        let version = conn
            .xfixes_query_version(5, 0)
            .ok()
            .and_then(|c| c.reply().ok())
            .map_or(0, |r| r.major_version);
        if version >= 2 {
            let _ = conn.xfixes_select_cursor_input(root, CursorNotifyMask::DISPLAY_CURSOR);
        }
        Self {
            root,
            active: atom(b"_NET_ACTIVE_WINDOW").unwrap_or_default(),
            state: atom(b"_NET_WM_STATE").unwrap_or_default(),
            fullscreen: atom(b"_NET_WM_STATE_FULLSCREEN").unwrap_or_default(),
            can_hide: version >= 4 && std::env::var_os("WAYLAND_DISPLAY").is_none(),
            hidden: false,
            text: false,
            busy: false,
        }
    }

    pub fn set_hidden(&mut self, conn: &impl Connection, hide: bool) {
        if !self.can_hide || self.hidden == hide {
            return;
        }
        let result = if hide {
            conn.xfixes_hide_cursor(self.root)
        } else {
            conn.xfixes_show_cursor(self.root)
        };
        if result.is_ok_and(|cookie| cookie.check().is_ok()) {
            self.hidden = hide;
        }
    }

    pub fn cursor_changed(&mut self, conn: &impl Connection, name: Atom) {
        let cursor = if name == 0 {
            Vec::new()
        } else {
            conn.get_atom_name(name)
                .ok()
                .and_then(|c| c.reply().ok())
                .map(|r| r.name)
                .unwrap_or_default()
        };
        self.text = matches!(cursor.as_slice(), b"text" | b"xterm" | b"vertical-text");
        self.busy = matches!(
            cursor.as_slice(),
            b"wait" | b"watch" | b"progress" | b"left_ptr_watch"
        );
    }

    pub fn fullscreen(&self, conn: &impl Connection) -> Option<bool> {
        let active = conn
            .get_property(false, self.root, self.active, AtomEnum::WINDOW, 0, 1)
            .ok()?
            .reply()
            .ok()?
            .value32()?
            .next()?;
        if active == 0 {
            return Some(false);
        }
        let state = conn
            .get_property(false, active, self.state, AtomEnum::ATOM, 0, 128)
            .ok()?
            .reply()
            .ok()?;
        let found = state.value32()?.any(|atom| atom == self.fullscreen);
        Some(found)
    }
}

pub fn bind_toggle(
    conn: &impl Connection,
    root: Window,
    shortcut: crate::shortcut::Shortcut,
) -> Option<u8> {
    use x11rb::protocol::xproto::{GrabMode, ModMask};
    let first = conn.setup().min_keycode;
    let map = conn
        .get_keyboard_mapping(first, conn.setup().max_keycode - first + 1)
        .ok()?
        .reply()
        .ok()?;
    let key = first
        + map
            .keysyms
            .chunks(map.keysyms_per_keycode as usize)
            .position(|row| row.first() == Some(&(shortcut.key.to_ascii_lowercase() as u32)))?
            as u8;
    let mut mods = ModMask::default();
    for (bit, mask) in [
        (1, ModMask::M1),
        (2, ModMask::CONTROL),
        (4, ModMask::SHIFT),
        (8, ModMask::M4),
    ] {
        if shortcut.mods & bit != 0 {
            mods |= mask;
        }
    }
    for locks in [
        ModMask::default(),
        ModMask::LOCK,
        ModMask::M2,
        ModMask::M2 | ModMask::LOCK,
    ] {
        let result = conn
            .grab_key(
                false,
                root,
                mods | locks,
                key,
                GrabMode::ASYNC,
                GrabMode::ASYNC,
            )
            .ok()?
            .check();
        if result.is_err() && locks == ModMask::default() {
            return None;
        }
    }
    Some(key)
}

#[test]
#[ignore = "run under xvfb-run to isolate X11 properties"]
fn fullscreen_and_cursor_under_xvfb() {
    use x11rb::wrapper::ConnectionExt as _;
    let (conn, id) = x11rb::connect(None).unwrap();
    let root = conn.generate_id().unwrap();
    conn.create_window(
        0,
        root,
        conn.setup().roots[id].root,
        0,
        0,
        64,
        64,
        0,
        x11rb::protocol::xproto::WindowClass::INPUT_OUTPUT,
        0,
        &Default::default(),
    )
    .unwrap()
    .check()
    .unwrap();
    let mut state = Desktop::new(&conn, root);
    conn.change_property32(
        x11rb::protocol::xproto::PropMode::REPLACE,
        root,
        state.active,
        AtomEnum::WINDOW,
        &[root],
    )
    .unwrap()
    .check()
    .unwrap();
    conn.change_property32(
        x11rb::protocol::xproto::PropMode::REPLACE,
        root,
        state.state,
        AtomEnum::ATOM,
        &[state.fullscreen],
    )
    .unwrap()
    .check()
    .unwrap();
    assert_eq!(state.fullscreen(&conn), Some(true));
    conn.delete_property(root, state.state)
        .unwrap()
        .check()
        .unwrap();
    assert!(!state.fullscreen(&conn).unwrap_or(false));
    let busy = conn
        .intern_atom(false, b"watch")
        .unwrap()
        .reply()
        .unwrap()
        .atom;
    state.cursor_changed(&conn, busy);
    assert!(state.busy);
    state.set_hidden(&conn, true);
    assert!(state.hidden);
    state.set_hidden(&conn, false);
    assert!(!state.hidden);
}
