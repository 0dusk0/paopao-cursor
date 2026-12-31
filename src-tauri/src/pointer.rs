use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PointerPayload {
    pub x: f64,
    pub y: f64,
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
    #[cfg(target_os = "linux")]
    pub dbus_conn: Mutex<Option<zbus::Connection>>,
}

#[cfg(target_os = "linux")]
struct DbusBridge {
    app: AppHandle,
    shared: Arc<BridgeShared>,
}

#[cfg(target_os = "linux")]
#[zbus::interface(name = "com.paopao.cursor")]
impl DbusBridge {
    fn ready(&self) {
        self.shared.dbus_connected.store(true, Ordering::SeqCst);
        let _ = self.app.emit("bridge_status", true);
    }

    fn gone(&self) {
        self.shared.dbus_connected.store(false, Ordering::SeqCst);
        let _ = self.app.emit("bridge_status", false);
    }

    fn key(&self) {
        let _ = self.app.emit("hotkey", ());
    }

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
        let w = parts[4].max(1.0);
        let h = parts[5].max(1.0);
        let covered = parts[6] > 0.5;
        let buttons = parts[7] as u32;
        let hot_y = parts.get(8).copied().unwrap_or(0.0);
        let spr_h = parts.get(9).copied().unwrap_or(0.0);
        let fullscreen = parts.get(10).copied().unwrap_or(0.0) > 0.5;
        let text_cursor = spr_h > 10.0 && hot_y > spr_h * 0.35 && hot_y < spr_h * 0.65;

        let _ = self.app.emit(
            "input",
            PointerPayload {
                x,
                y,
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

    pub fn spawn(app: AppHandle, shared: Arc<BridgeShared>) {
        shared.native_connected.store(true, Ordering::SeqCst);
        let self_pid = std::process::id();
        std::thread::spawn(move || {
            let mut last_sig = (i32::MIN, i32::MIN, 0u32, false);
            let mut pt = Point { x: 0, y: 0 };
            let mut rc = Rect { left: 0, top: 0, right: 0, bottom: 0 };
            loop {
                std::thread::sleep(std::time::Duration::from_millis(12));
                unsafe {
                    if GetCursorPos(&mut pt) == 0 {
                        continue;
                    }
                    let sw = GetSystemMetrics(0).max(1);
                    let sh = GetSystemMetrics(1).max(1);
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
                            if rc.left <= 0 && rc.top <= 0 && (rc.right - rc.left) >= sw && (rc.bottom - rc.top) >= sh {
                                fullscreen = true;
                            }
                        }
                    }

                    let sig = (pt.x, pt.y, buttons, fullscreen);
                    if sig != last_sig {
                        last_sig = sig;
                        let _ = app.emit(
                            "input",
                            PointerPayload {
                                x: pt.x as f64,
                                y: pt.y as f64,
                                width: sw as f64,
                                height: sh as f64,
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

    pub fn spawn(app: AppHandle, shared: Arc<BridgeShared>) {
        shared.native_connected.store(true, Ordering::SeqCst);
        std::thread::spawn(move || {
            let mut last_sig = (i32::MIN, i32::MIN, 0u32);
            loop {
                std::thread::sleep(std::time::Duration::from_millis(12));
                unsafe {
                    let ev = CGEventCreate(std::ptr::null());
                    if ev.is_null() {
                        continue;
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
                    let sig = (pt.x.round() as i32, pt.y.round() as i32, buttons);
                    if sig != last_sig {
                        last_sig = sig;
                        let _ = app.emit(
                            "input",
                            PointerPayload {
                                x: pt.x,
                                y: pt.y,
                                width: sw,
                                height: sh,
                                covered: false,
                                buttons,
                                wheel: 0.0,
                                text_cursor: false,
                                fullscreen: false,
                                busy: false,
                                dpr: 1.0,
                            },
                        );
                    }
                }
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
                            *guard = Some(conn);
                        }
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
            use x11rb::protocol::xproto::ConnectionExt;

            let Ok((conn, screen_num)) = x11rb::connect(None) else {
                return;
            };
            let screen = &conn.setup().roots[screen_num];
            let root = screen.root;
            let sw = screen.width_in_pixels as f64;
            let sh = screen.height_in_pixels as f64;
            shared_x11.native_connected.store(true, Ordering::SeqCst);

            let mut last_sig = (i16::MIN, i16::MIN, 0u32);
            loop {
                std::thread::sleep(std::time::Duration::from_millis(16));
                if shared_x11.dbus_connected.load(Ordering::Relaxed) {
                    continue;
                }
                if let Ok(cookie) = conn.query_pointer(root) {
                    if let Ok(reply) = cookie.reply() {
                        let mask: u16 = reply.mask.into();
                        let mut buttons = 0u32;
                        if (mask & 0x0100) != 0 { buttons |= 1; }
                        if (mask & 0x0200) != 0 { buttons |= 2; }
                        if (mask & 0x0400) != 0 { buttons |= 4; }
                        let sig = (reply.root_x, reply.root_y, buttons);
                        if sig != last_sig {
                            last_sig = sig;
                            let _ = app_x11.emit(
                                "input",
                                PointerPayload {
                                    x: reply.root_x as f64,
                                    y: reply.root_y as f64,
                                    width: sw,
                                    height: sh,
                                    covered: false,
                                    buttons,
                                    wheel: 0.0,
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
        let home = std::env::var("HOME").map_err(|_| "HOME not set".to_string())?;
        let dst = std::path::PathBuf::from(home)
            .join(".local/share/gnome-shell/extensions/paopao-cursor@local");
        std::fs::create_dir_all(&dst).map_err(|e| format!("{e}"))?;

        const EXT_JS: &str = include_str!("../../linux-bridge/gnome-extension/extension.js");
        const META_JSON: &str = include_str!("../../linux-bridge/gnome-extension/metadata.json");
        std::fs::write(dst.join("extension.js"), EXT_JS).map_err(|e| format!("{e}"))?;
        std::fs::write(dst.join("metadata.json"), META_JSON).map_err(|e| format!("{e}"))?;

        let status = std::process::Command::new("gnome-extensions")
            .args(["enable", "paopao-cursor@local"])
            .output();

        match status {
            Ok(out) if out.status.success() => Ok("OK".to_string()),
            Ok(_) => Ok("INSTALLED".to_string()),
            Err(_) => Ok("INSTALLED".to_string()),
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        Ok("UNSUPPORTED".to_string())
    }
}
