use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize)]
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
    pub busy: bool,
    pub dpr: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeStatus {
    pub backend: String,
    pub connected: bool,
    pub can_install_gnome_ext: bool,
    pub extension_installed: bool,
    pub message: String,
}

#[derive(Default)]
pub struct BridgeShared {
    pub dbus_connected: AtomicBool,
    pub native_connected: AtomicBool,
    pub last_hide: AtomicBool,
    pub last_hotkey: Mutex<String>,
    pub last_payload: Mutex<Option<PointerPayload>>,
    #[cfg(target_os = "linux")]
    pub dbus_conn: Mutex<Option<zbus::Connection>>,
}

fn store_and_emit(app: &AppHandle, shared: &BridgeShared, payload: PointerPayload) {
    if let Ok(mut g) = shared.last_payload.lock() {
        *g = Some(payload.clone());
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
struct DbusBridge {
    app: AppHandle,
    shared: Arc<BridgeShared>,
}

#[cfg(target_os = "linux")]
#[zbus::interface(name = "com.paopao.cursor")]
impl DbusBridge {
    #[zbus(name = "Ready")]
    fn ready(&self) {
        self.shared.dbus_connected.store(true, Ordering::SeqCst);
        let _ = self.app.emit("bridge_status", true);
    }

    #[zbus(name = "Gone")]
    fn gone(&self) {
        self.shared.dbus_connected.store(false, Ordering::SeqCst);
        let _ = self.app.emit("bridge_status", false);
    }

    #[zbus(name = "Key")]
    fn key(&self) {
        let _ = self.app.emit("hotkey", ());
    }

    #[zbus(name = "At")]
    fn at(&self, data: &str) {
        self.shared.dbus_connected.store(true, Ordering::Relaxed);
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
        let buttons = parts[7] as u32;
        let hot_y = parts.get(8).copied().unwrap_or(0.0);
        let spr_h = parts.get(9).copied().unwrap_or(0.0);
        let fullscreen = parts.get(10).copied().unwrap_or(0.0) > 0.5;
        let text_cursor = spr_h > 10.0 && hot_y > spr_h * 0.35 && hot_y < spr_h * 0.65;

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
            },
        );
    }
}

#[cfg(target_os = "linux")]
async fn setup_linux_desktop_bridge(conn: &zbus::Connection) {
    let desktop = std::env::var("XDG_CURRENT_DESKTOP")
        .unwrap_or_default()
        .to_ascii_lowercase();
    if desktop.contains("gnome") {
        let mut major = String::new();
        if let Ok(reply) = conn
            .call_method(
                Some("org.gnome.Shell"),
                "/org/gnome/Shell",
                Some("org.freedesktop.DBus.Properties"),
                "Get",
                &("org.gnome.Shell", "ShellVersion"),
            )
            .await
        {
            if let Ok(val) = reply.body().deserialize::<zbus::zvariant::OwnedValue>() {
                if let Ok(ver) = String::try_from(val) {
                    if let Some(m) = ver.split('.').next() {
                        if !m.is_empty() {
                            major = m.to_string();
                        }
                    }
                }
            }
        }
        let _ = write_and_enable_gnome_ext(if major.is_empty() { None } else { Some(&major) });
        let _ = conn
            .call_method(
                Some("org.gnome.Shell"),
                "/org/gnome/Shell/Extensions",
                Some("org.gnome.Shell.Extensions"),
                "EnableExtension",
                &("paopao-cursor@local",),
            )
            .await;
    } else if desktop.contains("kde") {
        let script_path = std::env::temp_dir().join("paopao-cursor-kwin.js");
        const KWIN_JS: &str = include_str!("../../linux-bridge/kwin/paopao-cursor.js");
        if std::fs::write(&script_path, KWIN_JS).is_ok() {
            if let Some(path_str) = script_path.to_str() {
                let _ = conn
                    .call_method(
                        Some("org.kde.KWin"),
                        "/Scripting",
                        Some("org.kde.kwin.Scripting"),
                        "unloadScript",
                        &("paopao-cursor",),
                    )
                    .await;
                let _ = conn
                    .call_method(
                        Some("org.kde.KWin"),
                        "/Scripting",
                        Some("org.kde.kwin.Scripting"),
                        "loadScript",
                        &(path_str, "paopao-cursor"),
                    )
                    .await;
                let _ = conn
                    .call_method(
                        Some("org.kde.KWin"),
                        "/Scripting",
                        Some("org.kde.kwin.Scripting"),
                        "start",
                        &(),
                    )
                    .await;
            }
        }
    }
}

#[cfg(target_os = "linux")]
fn write_and_enable_gnome_ext(extra_major: Option<&str>) -> Result<String, String> {
    let home = std::env::var("HOME").map_err(|_| "HOME not set".to_string())?;
    let dst = std::path::PathBuf::from(home)
        .join(".local/share/gnome-shell/extensions/paopao-cursor@local");
    std::fs::create_dir_all(&dst).map_err(|e| format!("{e}"))?;

    const EXT_JS: &str = include_str!("../../linux-bridge/gnome-extension/extension.js");
    std::fs::write(dst.join("extension.js"), EXT_JS).map_err(|e| format!("{e}"))?;

    let mut versions: Vec<String> = ["45", "46", "47", "48", "49", "50", "51", "52"]
        .iter()
        .map(|s| s.to_string())
        .collect();
    if let Some(m) = extra_major {
        if !versions.iter().any(|v| v == m) {
            versions.push(m.to_string());
        }
    }
    let meta = serde_json::json!({
        "uuid": "paopao-cursor@local",
        "name": "Paopao Cursor Bridge",
        "description": "Paopao Cursor",
        "shell-version": versions,
    });
    std::fs::write(
        dst.join("metadata.json"),
        serde_json::to_string_pretty(&meta).unwrap_or_default(),
    )
    .map_err(|e| format!("{e}"))?;

    let _ = std::process::Command::new("gsettings")
        .args(["set", "org.gnome.shell", "disable-user-extensions", "false"])
        .output();

    if let Ok(cur) = std::process::Command::new("gsettings")
        .args(["get", "org.gnome.shell", "enabled-extensions"])
        .output()
    {
        let s = String::from_utf8_lossy(&cur.stdout).trim().to_string();
        if !s.contains("paopao-cursor@local") {
            let updated = if s == "@as []" || s == "[]" || s.is_empty() {
                "['paopao-cursor@local']".to_string()
            } else if let Some(prefix) = s.strip_suffix(']') {
                format!("{prefix}, 'paopao-cursor@local']")
            } else {
                "['paopao-cursor@local']".to_string()
            };
            let _ = std::process::Command::new("gsettings")
                .args(["set", "org.gnome.shell", "enabled-extensions", &updated])
                .output();
        }
    }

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
mod win32_pointer {
    use super::*;
    use std::ffi::c_void;

    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetCursorPos(lp_point: *mut Point) -> i32;
        fn GetAsyncKeyState(v_key: i32) -> i16;
        fn GetSystemMetrics(n_index: i32) -> i32;
        fn GetForegroundWindow() -> *mut c_void;
        fn GetWindowRect(hwnd: *mut c_void, lp_rect: *mut Rect) -> i32;
        fn GetWindowThreadProcessId(hwnd: *mut c_void, lpdw_process_id: *mut u32) -> u32;
    }

    pub fn sample_once() -> Option<PointerPayload> {
        let mut pt = Point { x: 0, y: 0 };
        unsafe {
            if GetCursorPos(&mut pt) == 0 {
                return None;
            }
            let vx = GetSystemMetrics(76);
            let vy = GetSystemMetrics(77);
            let vw = GetSystemMetrics(78).max(GetSystemMetrics(0)).max(1);
            let vh = GetSystemMetrics(79).max(GetSystemMetrics(1)).max(1);
            let mut buttons = 0u32;
            if (GetAsyncKeyState(0x01) as u16 & 0x8000) != 0 { buttons |= 1; }
            if (GetAsyncKeyState(0x04) as u16 & 0x8000) != 0 { buttons |= 2; }
            if (GetAsyncKeyState(0x02) as u16 & 0x8000) != 0 { buttons |= 4; }
            Some(PointerPayload {
                x: pt.x as f64,
                y: pt.y as f64,
                origin_x: vx as f64,
                origin_y: vy as f64,
                width: vw as f64,
                height: vh as f64,
                covered: false,
                buttons,
                wheel: 0.0,
                text_cursor: false,
                fullscreen: false,
                busy: false,
                dpr: 0.0,
            })
        }
    }

    pub fn spawn(app: AppHandle, shared: Arc<BridgeShared>) {
        shared.native_connected.store(true, Ordering::SeqCst);
        let self_pid = std::process::id();
        std::thread::spawn(move || {
            let mut last_sig = (i32::MIN, i32::MIN, 0u32, false);
            let mut pt = Point { x: 0, y: 0 };
            let mut rc = Rect { left: 0, top: 0, right: 0, bottom: 0 };
            loop {
                unsafe {
                    if GetCursorPos(&mut pt) != 0 {
                        let vx = GetSystemMetrics(76);
                        let vy = GetSystemMetrics(77);
                        let vw = GetSystemMetrics(78).max(GetSystemMetrics(0)).max(1);
                        let vh = GetSystemMetrics(79).max(GetSystemMetrics(1)).max(1);
                        let pw = GetSystemMetrics(0).max(1);
                        let ph = GetSystemMetrics(1).max(1);
                        let mut buttons = 0u32;
                        if (GetAsyncKeyState(0x01) as u16 & 0x8000) != 0 { buttons |= 1; }
                        if (GetAsyncKeyState(0x04) as u16 & 0x8000) != 0 { buttons |= 2; }
                        if (GetAsyncKeyState(0x02) as u16 & 0x8000) != 0 { buttons |= 4; }

                        let mut fullscreen = false;
                        let fg = GetForegroundWindow();
                        if !fg.is_null() {
                            let mut fg_pid = 0u32;
                            GetWindowThreadProcessId(fg, &mut fg_pid);
                            if fg_pid != 0 && fg_pid != self_pid && GetWindowRect(fg, &mut rc) != 0 {
                                if rc.left <= 0 && rc.top <= 0 && (rc.right - rc.left) >= pw && (rc.bottom - rc.top) >= ph {
                                    fullscreen = true;
                                }
                            }
                        }

                        let sig = (pt.x, pt.y, buttons, fullscreen);
                        if sig != last_sig {
                            last_sig = sig;
                            store_and_emit(
                                &app,
                                &shared,
                                PointerPayload {
                                    x: pt.x as f64,
                                    y: pt.y as f64,
                                    origin_x: vx as f64,
                                    origin_y: vy as f64,
                                    width: vw as f64,
                                    height: vh as f64,
                                    covered: false,
                                    buttons,
                                    wheel: 0.0,
                                    text_cursor: false,
                                    fullscreen,
                                    busy: false,
                                    dpr: 0.0,
                                },
                            );
                        }
                    }
                }
                std::thread::sleep(std::time::Duration::from_millis(12));
            }
        });
    }
}

#[cfg(target_os = "macos")]
mod macos_pointer {
    use super::*;
    use std::ffi::c_void;

    #[repr(C)]
    struct CGPoint {
        x: f64,
        y: f64,
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventCreate(source: *const c_void) -> *const c_void;
        fn CGEventGetLocation(event: *const c_void) -> CGPoint;
        fn CGEventSourceButtonState(state_id: i32, button: u32) -> bool;
        fn CGMainDisplayID() -> u32;
        fn CGDisplayPixelsWide(display: u32) -> usize;
        fn CGDisplayPixelsHigh(display: u32) -> usize;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRelease(cf: *const c_void);
    }

    pub fn sample_once() -> Option<PointerPayload> {
        unsafe {
            let ev = CGEventCreate(std::ptr::null());
            if ev.is_null() {
                return None;
            }
            let pt = CGEventGetLocation(ev);
            CFRelease(ev);
            let disp = CGMainDisplayID();
            let sw = CGDisplayPixelsWide(disp).max(1) as f64;
            let sh = CGDisplayPixelsHigh(disp).max(1) as f64;
            let mut buttons = 0u32;
            if CGEventSourceButtonState(1, 0) { buttons |= 1; }
            if CGEventSourceButtonState(1, 2) { buttons |= 2; }
            if CGEventSourceButtonState(1, 1) { buttons |= 4; }
            Some(PointerPayload {
                x: pt.x,
                y: pt.y,
                origin_x: 0.0,
                origin_y: 0.0,
                width: sw,
                height: sh,
                covered: false,
                buttons,
                wheel: 0.0,
                text_cursor: false,
                fullscreen: false,
                busy: false,
                dpr: 1.0,
            })
        }
    }

    pub fn spawn(app: AppHandle, shared: Arc<BridgeShared>) {
        shared.native_connected.store(true, Ordering::SeqCst);
        std::thread::spawn(move || {
            let mut last_sig = (i32::MIN, i32::MIN, 0u32);
            loop {
                if let Some(p) = sample_once() {
                    let sig = (p.x.round() as i32, p.y.round() as i32, p.buttons);
                    if sig != last_sig {
                        last_sig = sig;
                        store_and_emit(&app, &shared, p);
                    }
                }
                std::thread::sleep(std::time::Duration::from_millis(12));
            }
        });
    }
}

pub fn start_pointer_bridges(app: AppHandle, shared: Arc<BridgeShared>) {
    #[cfg(target_os = "linux")]
    {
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
                        if let Ok(mut guard) = shared_dbus.dbus_conn.lock() {
                            *guard = Some(conn.clone());
                        }
                        setup_linux_desktop_bridge(&conn).await;
                        std::future::pending::<()>().await;
                    }
                    Err(e) => eprintln!("[paopao] D-Bus build error: {e}"),
                },
                Err(e) => eprintln!("[paopao] D-Bus setup error: {e}"),
            }
        });

        let app_x11 = app.clone();
        let shared_x11 = shared.clone();
        std::thread::spawn(move || {
            use x11rb::connection::Connection;
            use x11rb::protocol::xinput::{ConnectionExt as _, EventMask, XIEventMask};
            use x11rb::protocol::xproto::ConnectionExt as _;
            use x11rb::protocol::Event;

            let conn_res = x11rb::connect(None).or_else(|_| x11rb::connect(Some(":0")));
            let Ok((conn, screen_num)) = conn_res else {
                return;
            };
            let screen = &conn.setup().roots[screen_num];
            let root = screen.root;
            let sw = screen.width_in_pixels as f64;
            let sh = screen.height_in_pixels as f64;
            shared_x11.native_connected.store(true, Ordering::SeqCst);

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

            let mut last_sig = (i16::MIN, i16::MIN, 0u32);
            loop {
                let mut wheel = 0.0f64;
                while let Ok(Some(ev)) = conn.poll_for_event() {
                    if let Event::XinputRawButtonPress(bp) = ev {
                        if bp.detail == 4 {
                            wheel -= 1.0;
                        } else if bp.detail == 5 {
                            wheel += 1.0;
                        }
                    }
                }
                if !shared_x11.dbus_connected.load(Ordering::Relaxed) || wheel != 0.0 {
                    if let Ok(cookie) = conn.query_pointer(root) {
                        if let Ok(reply) = cookie.reply() {
                            let mask: u16 = reply.mask.into();
                            let mut buttons = 0u32;
                            if (mask & 0x0100) != 0 { buttons |= 1; }
                            if (mask & 0x0200) != 0 { buttons |= 2; }
                            if (mask & 0x0400) != 0 { buttons |= 4; }
                            let sig = (reply.root_x, reply.root_y, buttons);
                            if sig != last_sig || wheel != 0.0 {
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
                                        text_cursor: false,
                                        fullscreen: false,
                                        busy: false,
                                        dpr: 1.0,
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
    #[cfg(target_os = "linux")]
    {
        let prev_hide = shared.last_hide.swap(hide_cursor, Ordering::SeqCst);
        let hotkey_changed = {
            let mut g = shared.last_hotkey.lock().unwrap();
            if *g != hotkey {
                *g = hotkey.clone();
                true
            } else {
                false
            }
        };
        if !shared.dbus_connected.load(Ordering::Relaxed) {
            return;
        }
        let conn = shared.dbus_conn.lock().ok().and_then(|g| g.clone());
        if let Some(conn) = conn {
            tauri::async_runtime::spawn(async move {
                if prev_hide != hide_cursor {
                    let _ = conn
                        .call_method(
                            Some("org.gnome.Shell"),
                            "/com/paopao",
                            Some("com.paopao.cursor"),
                            "Hide",
                            &(hide_cursor,),
                        )
                        .await;
                }
                if hotkey_changed {
                    let _ = conn
                        .call_method(
                            Some("org.gnome.Shell"),
                            "/com/paopao",
                            Some("com.paopao.cursor"),
                            "Hotkey",
                            &(hotkey.as_str(),),
                        )
                        .await;
                }
            });
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (shared, hide_cursor, hotkey);
    }
}

pub fn get_status(shared: &BridgeShared) -> BridgeStatus {
    #[cfg(target_os = "linux")]
    {
        let desktop = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default();
        let session = std::env::var("XDG_SESSION_TYPE").unwrap_or_default();
        let is_gnome = desktop.to_ascii_lowercase().contains("gnome");
        let dbus_ok = shared.dbus_connected.load(Ordering::Relaxed);
        let native_ok = shared.native_connected.load(Ordering::Relaxed);

        let ext_dir = std::env::var("HOME")
            .ok()
            .map(|h| std::path::PathBuf::from(h).join(".local/share/gnome-shell/extensions/paopao-cursor@local"));
        let ext_installed = ext_dir.as_ref().map(|p| p.join("extension.js").exists()).unwrap_or(false);

        let (backend, connected) = if dbus_ok {
            (
                format!("{} D-Bus", if is_gnome { "GNOME" } else { "Linux" }),
                true,
            )
        } else if native_ok {
            (
                if session == "wayland" { "XWayland".to_string() } else { "X11".to_string() },
                true,
            )
        } else {
            (
                format!("{} ({})", desktop, session),
                false,
            )
        };

        BridgeStatus {
            backend,
            connected,
            can_install_gnome_ext: is_gnome,
            extension_installed: ext_installed,
            message: String::new(),
        }
    }

    #[cfg(target_os = "windows")]
    {
        BridgeStatus {
            backend: "Win32".to_string(),
            connected: shared.native_connected.load(Ordering::Relaxed),
            can_install_gnome_ext: false,
            extension_installed: false,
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
            message: String::new(),
        }
    }
}

pub fn install_gnome_ext() -> Result<String, String> {
    #[cfg(target_os = "linux")]
    {
        write_and_enable_gnome_ext(None)
    }
    #[cfg(not(target_os = "linux"))]
    {
        Ok("UNSUPPORTED".to_string())
    }
}
