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
    pub x11_connected: AtomicBool,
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
            shared_x11.x11_connected.store(true, Ordering::SeqCst);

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

    #[cfg(not(target_os = "linux"))]
    {
        let _ = (app, shared);
    }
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
    let desktop = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default();
    let session = std::env::var("XDG_SESSION_TYPE").unwrap_or_default();
    let is_gnome = desktop.to_ascii_lowercase().contains("gnome");
    let dbus_ok = shared.dbus_connected.load(Ordering::Relaxed);
    let x11_ok = shared.x11_connected.load(Ordering::Relaxed);

    let ext_dir = std::env::var("HOME")
        .ok()
        .map(|h| std::path::PathBuf::from(h).join(".local/share/gnome-shell/extensions/paopao-cursor@local"));
    let ext_installed = ext_dir.as_ref().map(|p| p.join("extension.js").exists()).unwrap_or(false);

    let (backend, connected) = if dbus_ok {
        (
            format!("{} D-Bus", if is_gnome { "GNOME" } else { "Linux" }),
            true,
        )
    } else if x11_ok {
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

pub fn install_gnome_ext() -> Result<String, String> {
    let home = std::env::var("HOME").map_err(|_| "无法读取 HOME 环境变量".to_string())?;
    let dst = std::path::PathBuf::from(home)
        .join(".local/share/gnome-shell/extensions/paopao-cursor@local");
    std::fs::create_dir_all(&dst).map_err(|e| format!("创建扩展目录失败: {e}"))?;

    const EXT_JS: &str = include_str!("../../linux-bridge/gnome-extension/extension.js");
    const META_JSON: &str = include_str!("../../linux-bridge/gnome-extension/metadata.json");
    std::fs::write(dst.join("extension.js"), EXT_JS).map_err(|e| format!("写入 extension.js 失败: {e}"))?;
    std::fs::write(dst.join("metadata.json"), META_JSON).map_err(|e| format!("写入 metadata.json 失败: {e}"))?;

    let status = std::process::Command::new("gnome-extensions")
        .args(["enable", "paopao-cursor@local"])
        .output();

    match status {
        Ok(out) if out.status.success() => Ok("OK".to_string()),
        Ok(_) => Ok("INSTALLED".to_string()),
        Err(_) => Ok("INSTALLED".to_string()),
    }
}
