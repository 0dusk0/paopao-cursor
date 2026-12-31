mod pointer;

use pointer::{BridgeShared, BridgeStatus};
use serde_json::json;
use std::sync::Arc;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WindowEvent};

struct AppRuntimeState {
    bridge: Arc<BridgeShared>,
}

#[tauri::command]
fn sync_runtime_flags(
    state: State<'_, AppRuntimeState>,
    enabled: bool,
    keep_pointer: bool,
    hotkey: String,
    _paopao: String,
    _behavior_mode: String,
) {
    let hide_os_cursor = enabled && !keep_pointer;
    pointer::forward_gnome_flags(&state.bridge, hide_os_cursor, hotkey);
}

#[tauri::command]
fn get_bridge_status(state: State<'_, AppRuntimeState>) -> BridgeStatus {
    pointer::get_status(&state.bridge)
}

#[tauri::command]
fn install_gnome_extension() -> Result<String, String> {
    pointer::install_gnome_ext()
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

fn show_dashboard(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("dashboard") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

fn setup_overlay(app: &AppHandle) {
    if let Some(overlay) = app.get_webview_window("overlay") {
        if let Ok(Some(mon)) = overlay.primary_monitor() {
            let pos = mon.position();
            let sz = mon.size();
            let _ = overlay.set_position(PhysicalPosition::new(pos.x, pos.y));
            let _ = overlay.set_size(PhysicalSize::new(sz.width, sz.height));
        }
        let _ = overlay.set_always_on_top(true);
        let _ = overlay.set_ignore_cursor_events(true);
    }
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open_i = MenuItem::with_id(app, "open", "打开控制面板", true, None::<&str>)?;

    let paopao_dusk = MenuItem::with_id(app, "paopao_dusk", "夕泡泡 · Dusk", true, None::<&str>)?;
    let paopao_shu  = MenuItem::with_id(app, "paopao_shu",  "黍泡泡 · Shu",  true, None::<&str>)?;
    let paopao_nian = MenuItem::with_id(app, "paopao_nian", "年泡泡 · Nian", true, None::<&str>)?;
    let paopao_si   = MenuItem::with_id(app, "paopao_si",   "祀泡泡 · Si",   true, None::<&str>)?;
    let paopao_sub = Submenu::with_items(app, "切换龙泡泡角色", true, &[&paopao_dusk, &paopao_shu, &paopao_nian, &paopao_si])?;

    let mode_follow = MenuItem::with_id(app, "mode_follow", "跟随鼠标", true, None::<&str>)?;
    let mode_roam   = MenuItem::with_id(app, "mode_roam",   "自由散步", true, None::<&str>)?;
    let mode_stat   = MenuItem::with_id(app, "mode_stat",   "原地停驻", true, None::<&str>)?;
    let mode_sub = Submenu::with_items(app, "活动模式", true, &[&mode_follow, &mode_roam, &mode_stat])?;

    let demo_happy = MenuItem::with_id(app, "demo_happy", "开心蹦跳", true, None::<&str>)?;
    let demo_long  = MenuItem::with_id(app, "demo_long",  "拉长豆",   true, None::<&str>)?;
    let demo_shock = MenuItem::with_id(app, "demo_shock", "眩晕", true, None::<&str>)?;
    let demo_sleep = MenuItem::with_id(app, "demo_sleep", "睡觉", true, None::<&str>)?;
    let demo_sub = Submenu::with_items(app, "演示动作", true, &[&demo_happy, &demo_long, &demo_shock, &demo_sleep])?;

    let toggle_i = MenuItem::with_id(app, "toggle", "暂停 / 恢复龙泡泡", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_i = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[&open_i, &paopao_sub, &mode_sub, &demo_sub, &toggle_i, &sep, &quit_i],
    )?;

    let icon = Image::from_bytes(include_bytes!("../icons/128x128.png"))?;

    TrayIconBuilder::with_id("paopao-tray")
        .icon(icon)
        .tooltip("龙泡泡指针 · Paopao Cursor")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_dashboard(app),
            "paopao_dusk" => { let _ = app.emit("tray_patch", json!({ "paopao": "dusk" })); }
            "paopao_shu"  => { let _ = app.emit("tray_patch", json!({ "paopao": "shu" })); }
            "paopao_nian" => { let _ = app.emit("tray_patch", json!({ "paopao": "nian" })); }
            "paopao_si"   => { let _ = app.emit("tray_patch", json!({ "paopao": "si" })); }
            "mode_follow" => { let _ = app.emit("tray_patch", json!({ "behaviorMode": "follow" })); }
            "mode_roam"   => { let _ = app.emit("tray_patch", json!({ "behaviorMode": "roam" })); }
            "mode_stat"   => { let _ = app.emit("tray_patch", json!({ "behaviorMode": "stationary" })); }
            "demo_happy" => { let _ = app.emit("demo", json!({ "clip": "happyHop", "duration": 2.6 })); }
            "demo_long"  => { let _ = app.emit("demo", json!({ "clip": "longStretch", "duration": 2.8 })); }
            "demo_shock" => { let _ = app.emit("demo", json!({ "clip": "shock", "duration": 1.6 })); }
            "demo_sleep" => { let _ = app.emit("demo", json!({ "clip": "sleep", "duration": 5.0 })); }
            "toggle" => { let _ = app.emit("hotkey", ()); }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_dashboard(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let bridge = Arc::new(BridgeShared::default());
    let bridge_for_setup = bridge.clone();

    tauri::Builder::default()
        .manage(AppRuntimeState { bridge })
        .invoke_handler(tauri::generate_handler![
            sync_runtime_flags,
            get_bridge_status,
            install_gnome_extension,
            quit_app,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            setup_overlay(&handle);
            let _ = setup_tray(&handle);
            pointer::start_pointer_bridges(handle, bridge_for_setup);
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "dashboard" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Paopao Cursor");
}
