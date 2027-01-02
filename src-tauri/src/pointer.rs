#[cfg(target_os = "linux")]
#[path = "hyprland.rs"]
pub mod hyprland;

#[cfg(target_os = "linux")]
use crate::linux_session::{current, Desktop};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PointerPayload {
    pub x: f64,
    pub y: f64,
    pub origin_x: f64,
    pub origin_y: f64,
    pub width: f64,
    pub height: f64,
    pub covered: bool,
    pub buttons: u32,
    pub wheel: f64,
    pub text_cursor: bool,
    pub fullscreen: bool,
    #[cfg(target_os = "windows")]
    pub fullscreen_app: String,
    #[cfg(target_os = "windows")]
    pub game: bool,
    #[cfg(target_os = "windows")]
    pub ledge_id: Option<usize>,
    pub busy: bool,
    pub dpr: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ledge: Option<[f64; 4]>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BridgeStatus {
    pub backend: String,
    pub connected: bool,
    pub can_install_gnome_ext: bool,
    pub extension_installed: bool,
    pub extension_outdated: bool,
    pub message: String,
}

#[derive(Default)]
pub struct BridgeShared {
    #[cfg(target_os = "linux")]
    pub dbus_connected: AtomicBool,
    #[cfg(target_os = "linux")]
    pub window_geometry: AtomicBool,
    #[cfg(target_os = "linux")]
    pub native_wheel: AtomicBool,
    pub native_connected: AtomicBool,
    pub last_fullscreen: Mutex<String>,
    pub shortcut: Mutex<crate::shortcut::Shortcut>,
    #[cfg(target_os = "macos")]
    pub missing_input: AtomicBool,
    pub last_payload: Mutex<Option<PointerPayload>>,
    #[cfg(target_os = "linux")]
    pub kde: Mutex<KdeButtons>,
    #[cfg(target_os = "linux")]
    pub hypr_error: Mutex<String>,
    #[cfg(target_os = "linux")]
    pub dock: Mutex<Option<[f64; 2]>>,
    #[cfg(target_os = "linux")]
    pub flags: tokio::sync::watch::Sender<crate::gnome::Desired>,
}

fn store_and_emit(app: &AppHandle, shared: &BridgeShared, payload: PointerPayload) {
    #[cfg(target_os = "windows")]
    if payload.fullscreen && !payload.fullscreen_app.is_empty() {
        let mut last = shared.last_fullscreen.lock().unwrap();
        if *last != payload.fullscreen_app {
            last.clone_from(&payload.fullscreen_app);
            let _ = app.emit_to("dashboard", "fullscreen-app", last.clone());
        }
    }
    if let Ok(mut g) = shared.last_payload.lock() {
        let mut snapshot = payload.clone();
        snapshot.wheel = 0.0;
        *g = Some(snapshot);
    }
    let _ = app.emit_to("overlay", "input", payload);
}

pub fn emit_initial_snapshot(app: &AppHandle, shared: &BridgeShared) {
    if let Ok(g) = shared.last_payload.lock() {
        if let Some(p) = g.clone() {
            let _ = app.emit_to("overlay", "input", p);
            return;
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(p) = win32_pointer::sample_once() {
            store_and_emit(app, shared, p);
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(p) = macos_pointer::sample_once() {
            store_and_emit(app, shared, p);
        }
    }
}

#[cfg(target_os = "linux")]
#[derive(Default)]
pub struct KdeButtons {
    active: bool,
    native: Option<u32>,
    x11: u32,
}

#[cfg(target_os = "linux")]
impl KdeButtons {
    fn current(&self) -> u32 {
        self.native.unwrap_or(self.x11) & 7
    }
}

#[cfg(target_os = "linux")]
fn supplement(app: &AppHandle, shared: &BridgeShared, buttons: Option<u32>, wheel: f64) {
    let mut last = shared.last_payload.lock().unwrap();
    if let Some(p) = last.as_mut() {
        let mask = buttons.unwrap_or(p.buttons);
        if mask == p.buttons && wheel == 0.0 {
            return;
        }
        p.buttons = mask;
        let mut event = p.clone();
        event.wheel = wheel;
        let _ = app.emit_to("overlay", "input", event);
    }
}

#[cfg(target_os = "linux")]
struct DbusBridge {
    app: AppHandle,
    shared: Arc<BridgeShared>,
}

#[cfg(target_os = "linux")]
#[zbus::interface(name = "com.paopao.cursor")]
impl DbusBridge {
    #[zbus(name = "Ready")]
    fn ready(&self) {
        self.shared.flags.send_modify(|state| state.connected(true));
    }

    #[zbus(name = "Gone")]
    fn gone(&self) {
        self.shared.dbus_connected.store(false, Ordering::SeqCst);
        self.shared.native_wheel.store(false, Ordering::Release);
        self.set_gnome_visible(false);
        self.shared
            .flags
            .send_modify(|state| state.connected(false));
        let _ = self.app.emit("bridge_status", false);
    }

    #[zbus(name = "Key")]
    fn key(&self) {
        let _ = self.app.emit("hotkey", ());
    }

    #[zbus(name = "Wheel")]
    fn wheel(&self, delta: f64) {
        if delta.is_finite() && delta != 0.0 {
            self.shared.native_wheel.store(true, Ordering::Release);
            supplement(&self.app, &self.shared, None, delta);
        }
    }

    #[zbus(name = "Buttons")]
    fn buttons(&self, mask: u32) {
        let mut kde = self.shared.kde.lock().unwrap();
        kde.native = Some(mask);
        if kde.active {
            supplement(&self.app, &self.shared, Some(kde.current()), 0.0);
        }
    }

    #[zbus(name = "At")]
    fn at(&self, data: &str) {
        let parts: Vec<f64> = data
            .split_whitespace()
            .filter_map(|s| s.parse::<f64>().ok())
            .collect();
        if parts.len() < 8 {
            return;
        }
        let x = parts[0];
        let y = parts[1];
        let ox = parts[2];
        let oy = parts[3];
        let w = parts[4].max(1.0);
        let h = parts[5].max(1.0);
        let covered = parts[6] > 0.5;
        let mut kde = self.shared.kde.lock().unwrap();
        self.shared.window_geometry.store(parts.len() == 15 || (parts.len() == 12 && parts[11] == -2.0), Ordering::Relaxed);
        let first = !self.shared.dbus_connected.swap(true, Ordering::AcqRel);
        kde.active = parts[7] < 0.0;
        let buttons = if kde.active {
            kde.current()
        } else {
            parts[7] as u32
        };
        let hot_y = parts.get(8).copied().unwrap_or(0.0);
        let spr_h = parts.get(9).copied().unwrap_or(0.0);
        let fullscreen = parts.get(10).copied().unwrap_or(0.0) > 0.5;
        let text_cursor = spr_h > 10.0 && hot_y > spr_h * 0.35 && hot_y < spr_h * 0.65;
        let ledge = bridge_ledge(&parts);

        store_and_emit(
            &self.app,
            &self.shared,
            PointerPayload {
                x,
                y,
                origin_x: ox,
                origin_y: oy,
                width: w,
                height: h,
                covered,
                buttons,
                wheel: 0.0,
                text_cursor,
                fullscreen,
                busy: false,
                dpr: 1.0,
                ledge,
            },
        );
        drop(kde);
        if first {
            self.set_gnome_visible(true);
            let _ = self.app.emit("bridge_status", true);
        }
    }
}

#[cfg(target_os = "linux")]
impl DbusBridge {
    fn set_gnome_visible(&self, visible: bool) {
        use tauri::Manager;
        let session = current();
        if session.native && session.desktop == Desktop::Gnome {
            if let Some(win) = self.app.get_webview_window("overlay") {
                let _ = if visible { win.show() } else { win.hide() };
            }
        }
    }
}

#[cfg(target_os = "linux")]
async fn start_kwin(conn: &zbus::Connection, path: &str) -> zbus::Result<()> {
    let (name, object, interface) = ("org.kde.KWin", "/Scripting", "org.kde.kwin.Scripting");
    let _ = conn
        .call_method(
            Some(name),
            object,
            Some(interface),
            "unloadScript",
            &("paopao-cursor",),
        )
        .await;
    let id: i32 = conn
        .call_method(
            Some(name),
            object,
            Some(interface),
            "loadScript",
            &(path, "paopao-cursor"),
        )
        .await?
        .body()
        .deserialize()?;
    if id < 0 {
        return Err(zbus::Error::Failure(
            "KWin rejected the pointer script".into(),
        ));
    }
    conn.call_method(Some(name), object, Some(interface), "start", &())
        .await?;
    Ok(())
}

#[cfg(target_os = "linux")]
fn kwin_script(key: &str) -> std::io::Result<tempfile::NamedTempFile> {
    use std::io::Write;
    let mut script = tempfile::Builder::new().suffix(".js").tempfile()?;
    if current().native {
        writeln!(script, "const overlayPid = {};", std::process::id())?;
    }
    writeln!(script, "const toggleKey = {};", serde_json::to_string(key)?)?;
    script.write_all(include_bytes!("../../linux-bridge/kwin/paopao-cursor.js"))?;
    Ok(script)
}

#[cfg(target_os = "linux")]
async fn run_desktop_bridge(
    conn: zbus::Connection,
    shared: Arc<BridgeShared>,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    // Keep the private script alive while KWin may still be loading it.
    if current().desktop == Desktop::Plasma {
        let mut changes = shared.flags.subscribe();
        let mut key = changes.borrow_and_update().hotkey.clone();
        let mut script = kwin_script(&key)?;
        let path = script.path().to_str().ok_or("Invalid KWin script path")?;
        // At login the session bus can become available before KWin scripting.
        'retry: for delay in [0, 300, 900, 1800, 3000] {
            tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
            if shared.dbus_connected.load(Ordering::Acquire) {
                break;
            }
            match tokio::time::timeout(std::time::Duration::from_secs(2), start_kwin(&conn, path))
                .await
            {
                Ok(Ok(())) => {
                    // A successful start call can precede script evaluation.
                    for _ in 0..10 {
                        if shared.dbus_connected.load(Ordering::Acquire) {
                            break 'retry;
                        }
                        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                    }
                }
                Ok(Err(err)) => eprintln!("[paopao] KWin: {err}"),
                Err(_) => eprintln!("[paopao] KWin startup timed out"),
            }
        }
        while changes.changed().await.is_ok() {
            let next = changes.borrow_and_update().hotkey.clone();
            if next == key || (key.is_empty() && next == "Alt+Shift+D") {
                key = next;
                continue;
            }
            let updated = kwin_script(&next)?;
            let path = updated.path().to_str().ok_or("Invalid KWin script path")?;
            match start_kwin(&conn, path).await {
                Ok(()) => {
                    key = next;
                    drop(std::mem::replace(&mut script, updated));
                }
                Err(err) => eprintln!("[paopao] KWin shortcut: {err}"),
            }
        }
    }
    std::future::pending().await
}

#[cfg(target_os = "linux")]
fn bridge_ledge(parts: &[f64]) -> Option<[f64; 4]> {
    let &[left, right, top] = parts.get(11..14)? else { return None };
    let bottom = parts.get(14).copied().unwrap_or(top);
    let rect = [left, right, top, bottom];
    (parts[10] == 0.0 && rect.iter().all(|v| v.is_finite()) && right - left >= 120.0
        && (parts.len() == 14 || bottom - top >= 80.0)).then_some(rect)
}

#[cfg(target_os = "linux")]
fn outdated_extension(dir: &std::path::Path) -> bool {
    [("extension.js", include_str!("../../linux-bridge/gnome-extension/extension.js")),
     ("metadata.json", include_str!("../../linux-bridge/gnome-extension/metadata.json"))]
        .iter().any(|(name, bundled)| std::fs::read_to_string(dir.join(name)).as_deref().ok() != Some(*bundled))
}

#[cfg(target_os = "linux")]
fn write_and_enable_gnome_ext() -> Result<String, String> {
    let home = std::env::var("HOME").map_err(|_| "HOME not set".to_string())?;
    let dst = std::path::PathBuf::from(home)
        .join(".local/share/gnome-shell/extensions/paopao-cursor@local");
    std::fs::create_dir_all(&dst).map_err(|e| format!("{e}"))?;

    const EXT_JS: &str = include_str!("../../linux-bridge/gnome-extension/extension.js");
    std::fs::write(dst.join("extension.js"), EXT_JS).map_err(|e| format!("{e}"))?;

    std::fs::write(
        dst.join("metadata.json"),
        include_str!("../../linux-bridge/gnome-extension/metadata.json"),
    )
    .map_err(|e| e.to_string())?;

    let status = std::process::Command::new("gnome-extensions")
        .args(["enable", "paopao-cursor@local"])
        .output();

    match status {
        Ok(out) if out.status.success() => Ok("OK".to_string()),
        Ok(_) => Ok("INSTALLED".to_string()),
        Err(_) => Ok("INSTALLED".to_string()),
    }
}

#[cfg(target_os = "windows")]
#[path = "win32_pointer.rs"]
pub(crate) mod win32_pointer;

#[cfg(target_os = "macos")]
fn spawn_sampler(
    app: AppHandle,
    shared: Arc<BridgeShared>,
    mut sample: impl FnMut() -> Option<PointerPayload> + Send + 'static,
    drain: fn() -> f64,
) {
    shared.native_connected.store(true, Ordering::SeqCst);
    std::thread::spawn(move || {
        let mut last = None;
        loop {
            if let Some(mut p) = sample() {
                let wheel = drain();
                if wheel != 0.0 || last.as_ref() != Some(&p) {
                    last = Some(p.clone());
                    p.wheel = wheel;
                    store_and_emit(&app, &shared, p);
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(12));
        }
    });
}

#[cfg(target_os = "macos")]
#[path = "macos_pointer.rs"]
pub(crate) mod macos_pointer;

pub fn start_pointer_bridges(app: AppHandle, shared: Arc<BridgeShared>) {
    #[cfg(target_os = "linux")]
    {
        if current().hyprland() {
            // Never overwrite compositor coordinates with stale XWayland data.
            return;
        }
        let session = current();
        if session.shell_bridge() {
            let app_dbus = app.clone();
            let shared_dbus = shared.clone();
            tauri::async_runtime::spawn(async move {
                let svc = DbusBridge {
                    app: app_dbus,
                    shared: shared_dbus.clone(),
                };
                match zbus::connection::Builder::session()
                    .and_then(|b| b.name("com.paopao.cursor"))
                    .and_then(|b| b.serve_at("/", svc))
                {
                    Ok(builder) => match builder.build().await {
                        Ok(conn) => {
                            tauri::async_runtime::spawn(crate::gnome::sync(
                                conn.clone(),
                                shared_dbus.flags.subscribe(),
                            ));
                            if let Err(err) = run_desktop_bridge(conn, shared_dbus).await {
                                eprintln!("[paopao] desktop bridge: {err}");
                            }
                        }
                        Err(e) => eprintln!("[paopao] D-Bus build error: {e}"),
                    },
                    Err(e) => eprintln!("[paopao] D-Bus setup error: {e}"),
                }
            });
        }
        if std::env::var_os("DISPLAY").is_none()
            || (session.native && session.desktop == Desktop::Gnome)
        {
            return;
        }
        let app_x11 = app.clone();
        let shared_x11 = shared.clone();
        std::thread::spawn(move || {
            use x11rb::connection::Connection;
            use x11rb::protocol::xinput::{ConnectionExt as _, EventMask, XIEventMask};
            use x11rb::protocol::xproto::ConnectionExt as _;
            use x11rb::protocol::Event;

            let Ok((conn, screen_num)) = x11rb::connect(None) else {
                return;
            };
            let screen = &conn.setup().roots[screen_num];
            let root = screen.root;
            let mut sw = screen.width_in_pixels as f64;
            let mut sh = screen.height_in_pixels as f64;

            let xi_ok = conn
                .xinput_xi_query_version(2, 0)
                .ok()
                .and_then(|c| c.reply().ok())
                .is_some();
            if xi_ok {
                let mask = XIEventMask::RAW_MOTION
                    | XIEventMask::RAW_BUTTON_PRESS
                    | XIEventMask::RAW_BUTTON_RELEASE;
                let _ = conn.xinput_xi_select_events(
                    root,
                    &[EventMask {
                        deviceid: 1,
                        mask: vec![mask],
                    }],
                );
                let _ = conn.flush();
            }

            let mut desktop = crate::x11_state::Desktop::new(&conn, root);
            let mut toggle = None;
            let mut bound = None;
            let mut last_toggle = None;
            let mut next_check = std::time::Instant::now();
            let mut fullscreen = false;
            let mut ledge: Option<[f64; 4]> = None;
            let mut last_sig = None;
            loop {
                if !session.wayland {
                    let key = *shared_x11.shortcut.lock().unwrap();
                    if bound != Some(key) {
                        if let Some(code) = toggle {
                            let _ = conn.ungrab_key(code, root, x11rb::protocol::xproto::ModMask::ANY);
                        }
                        toggle = crate::x11_state::bind_toggle(&conn, root, key);
                        if toggle.is_none() {
                            let _ = app_x11.emit("shortcut-error", ());
                        }
                        bound = Some(key);
                        last_toggle = None;
                    }
                }
                let mut wheel = 0.0f64;
                while let Ok(Some(ev)) = conn.poll_for_event() {
                    if let Event::KeyPress(key) = &ev {
                        if Some(key.detail) == toggle
                            && last_toggle.is_none_or(|t| key.time.wrapping_sub(t) > 500)
                        {
                            let _ = app_x11.emit("hotkey", ());
                        }
                        last_toggle = Some(key.time);
                    }
                    if let Event::XfixesCursorNotify(change) = &ev {
                        desktop.cursor_changed(&conn, change.name);
                    }
                    if let Event::XinputRawButtonPress(bp) = ev {
                        if bp.detail == 4 {
                            wheel -= 1.0;
                        } else if bp.detail == 5 {
                            wheel += 1.0;
                        }
                    }
                }
                let connected = shared_x11.dbus_connected.load(Ordering::Acquire);
                if !connected && std::time::Instant::now() >= next_check {
                    if let Some(geo) = conn.get_geometry(root).ok().and_then(|q| q.reply().ok()) {
                        let size = (geo.width as f64, geo.height as f64);
                        if (sw, sh) != size {
                            (sw, sh) = size;
                            last_sig = None;
                        }
                    }
                    fullscreen = desktop.fullscreen(&conn).unwrap_or(false);
                    ledge = if fullscreen { None } else { desktop.active_ledge(&conn) };
                    next_check = std::time::Instant::now() + std::time::Duration::from_millis(150);
                }
                let hide = {
                    let flags = shared_x11.flags.borrow();
                    !connected && !flags.ready && flags.hide
                };
                desktop.set_hidden(&conn, hide);
                let use_buttons = connected && shared_x11.kde.lock().unwrap().active;
                if connected {
                    last_sig = None;
                }
                if connected && shared_x11.native_wheel.load(Ordering::Acquire) {
                    wheel = 0.0;
                }
                if connected && !use_buttons && wheel != 0.0 {
                    supplement(&app_x11, &shared_x11, None, wheel);
                }
                if !connected || use_buttons {
                    if let Ok(cookie) = conn.query_pointer(root) {
                        if let Ok(reply) = cookie.reply() {
                            let mask: u16 = reply.mask.into();
                            let mut buttons = 0u32;
                            if (mask & 0x0100) != 0 {
                                buttons |= 1;
                            }
                            if (mask & 0x0200) != 0 {
                                buttons |= 2;
                            }
                            if (mask & 0x0400) != 0 {
                                buttons |= 4;
                            }
                            let ledge_sig = ledge.map(|v| [v[0].round() as i32, v[1].round() as i32, v[2].round() as i32, v[3].round() as i32]);
                            let sig = Some((
                                reply.root_x,
                                reply.root_y,
                                buttons,
                                fullscreen,
                                desktop.busy,
                                desktop.text,
                                ledge_sig,
                            ));
                            if use_buttons {
                                let mut kde = shared_x11.kde.lock().unwrap();
                                kde.x11 = buttons;
                                supplement(&app_x11, &shared_x11, Some(kde.current()), wheel);
                            } else if sig != last_sig || wheel != 0.0 {
                                let _guard = shared_x11.kde.lock().unwrap();
                                if shared_x11.dbus_connected.load(Ordering::Acquire) {
                                    continue;
                                }
                                if !shared_x11.native_connected.swap(true, Ordering::AcqRel) {
                                    let _ = app_x11.emit("bridge_status", true);
                                }
                                last_sig = sig;
                                store_and_emit(
                                    &app_x11,
                                    &shared_x11,
                                    PointerPayload {
                                        x: reply.root_x as f64,
                                        y: reply.root_y as f64,
                                        origin_x: 0.0,
                                        origin_y: 0.0,
                                        width: sw,
                                        height: sh,
                                        covered: false,
                                        buttons,
                                        wheel,
                                        text_cursor: desktop.text,
                                        fullscreen,
                                        busy: desktop.busy,
                                        dpr: 1.0,
                                        ledge,
                                    },
                                );
                            }
                        }
                    }
                }
                std::thread::sleep(std::time::Duration::from_millis(12));
            }
        });
    }

    #[cfg(target_os = "windows")]
    win32_pointer::spawn(app, shared);

    #[cfg(target_os = "macos")]
    macos_pointer::spawn(app, shared);
}

pub fn forward_gnome_flags(shared: &Arc<BridgeShared>, hide_cursor: bool, hotkey: String) {
    let (hotkey, next) = match crate::shortcut::Shortcut::parse(&hotkey) {
        Some(next) => (hotkey, next),
        None => ("Alt+Shift+D".to_owned(), crate::shortcut::Shortcut::default()),
    };
    {
        let mut key = shared.shortcut.lock().unwrap();
        if *key != next {
            *key = next;
            #[cfg(target_os = "windows")]
            win32_pointer::reload_shortcut();
        }
    }
    #[cfg(target_os = "linux")]
    {
        shared.flags.send_modify(|state| {
            state.hide = hide_cursor;
            state.hotkey = hotkey;
        });
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (shared, hide_cursor, hotkey);
    }
}

pub fn get_status(shared: &BridgeShared) -> BridgeStatus {
    #[cfg(target_os = "linux")]
    {
        let session = current();
        let is_gnome = session.wayland && session.desktop == Desktop::Gnome;
        let plasma = session.wayland && session.desktop == Desktop::Plasma;
        let dbus_ok = shared.dbus_connected.load(Ordering::Relaxed);
        let native_ok = shared.native_connected.load(Ordering::Relaxed);

        if current().hyprland() {
            return BridgeStatus {
                backend: "Hyprland IPC".into(),
                connected: native_ok,
                can_install_gnome_ext: false,
                extension_installed: false,
                extension_outdated: false,
                message: {
                    let error = shared.hypr_error.lock().unwrap();
                    if !native_ok && error.is_empty() {
                        "等待 Hyprland IPC，请检查实例标识和运行目录".into()
                    } else {
                        error.clone()
                    }
                },
            };
        }

        let ext_dir = std::env::var("HOME").ok().filter(|_| is_gnome).map(|h| {
            std::path::PathBuf::from(h)
                .join(".local/share/gnome-shell/extensions/paopao-cursor@local")
        });
        let ext_installed = ext_dir
            .as_ref()
            .map(|p| p.join("extension.js").exists())
            .unwrap_or(false);

        let backend = if dbus_ok || (!native_ok && (is_gnome || plasma)) {
            if is_gnome {
                "GNOME Wayland"
            } else if plasma {
                "KDE Plasma 6 · KWin"
            } else {
                "Linux D-Bus"
            }
        } else if session.wayland {
            "XWayland"
        } else {
            "X11"
        };
        let outdated = ext_installed && ext_dir.as_deref().is_some_and(outdated_extension);
        let message = if outdated {
            "扩展需更新，更新后注销重登"
        } else if is_gnome && dbus_ok && !shared.window_geometry.load(Ordering::Relaxed) {
            "旧扩展仍在运行，请注销重登"
        } else if dbus_ok {
            ""
        } else if is_gnome {
            "全局跟随需要启用 GNOME 扩展"
        } else if plasma {
            "等待 KWin 脚本连接"
        } else if session.wayland && native_ok {
            "仅能获取 XWayland 提供的位置"
        } else {
            ""
        };

        BridgeStatus {
            backend: backend.into(),
            connected: dbus_ok || native_ok,
            can_install_gnome_ext: is_gnome,
            extension_installed: ext_installed,
            extension_outdated: outdated,
            message: message.into(),
        }
    }

    #[cfg(target_os = "windows")]
    {
        BridgeStatus {
            backend: "Win32".to_string(),
            connected: shared.native_connected.load(Ordering::Relaxed),
            can_install_gnome_ext: false,
            extension_installed: false,
            extension_outdated: false,
            message: String::new(),
        }
    }

    #[cfg(target_os = "macos")]
    {
        BridgeStatus {
            backend: "CoreGraphics".to_string(),
            connected: shared.native_connected.load(Ordering::Relaxed),
            can_install_gnome_ext: false,
            extension_installed: false,
            extension_outdated: false,
            message: if shared.missing_input.load(Ordering::Acquire) {
                "滚轮监听未授权。请在系统设置 → 隐私与安全性 → 输入监控中允许龙泡泡指针，然后重启应用。".into()
            } else { String::new() },
        }
    }
}

pub fn install_gnome_ext() -> Result<String, String> {
    #[cfg(target_os = "linux")]
    {
        write_and_enable_gnome_ext()
    }
    #[cfg(not(target_os = "linux"))]
    {
        Ok("UNSUPPORTED".to_string())
    }
}

#[cfg(all(test, target_os = "linux"))]
#[test]
fn kde_native_buttons_override_xwayland_including_release() {
    let mut kde = KdeButtons {
        active: true,
        x11: 1,
        native: None,
    };
    assert_eq!(kde.current(), 1);
    kde.native = Some(6);
    assert_eq!(kde.current(), 6);
    kde.native = Some(0);
    assert_eq!(kde.current(), 0);
}

#[cfg(all(test, target_os = "linux"))]
#[test]
fn window_geometry_and_extension_upgrade() {
    let mut data = vec![0.0; 11];
    assert_eq!(bridge_ledge(&data), None);
    data.extend([-900.0, -200.0, -120.0]);
    assert_eq!(bridge_ledge(&data), Some([-900.0, -200.0, -120.0, -120.0]));
    data.push(340.0);
    assert_eq!(bridge_ledge(&data), Some([-900.0, -200.0, -120.0, 340.0]));
    data[14] = -110.0;
    assert_eq!(bridge_ledge(&data), None);
    data[14] = f64::NAN;
    assert_eq!(bridge_ledge(&data), None);
    let dir = tempfile::tempdir().unwrap();
    assert!(outdated_extension(dir.path()));
    for name in ["metadata.json", "extension.js"] {
        let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../linux-bridge/gnome-extension");
        std::fs::copy(src.join(name), dir.path().join(name)).unwrap();
    }
    assert!(!outdated_extension(dir.path()));
    std::fs::write(dir.path().join("extension.js"), "old").unwrap();
    assert!(outdated_extension(dir.path()));
}
