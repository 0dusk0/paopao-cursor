#[cfg(target_os = "linux")]
mod gnome;
mod pointer;
#[cfg(target_os = "linux")]
mod x11_state;

use pointer::{BridgeShared, BridgeStatus};
use serde_json::json;
use std::sync::Arc;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::window::Color;
#[cfg(not(target_os = "linux"))]
use tauri::{PhysicalPosition, PhysicalSize};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

struct AppRuntimeState {
    bridge: Arc<BridgeShared>,
}

#[tauri::command]
fn sync_runtime_flags(
    state: State<'_, AppRuntimeState>,
    enabled: bool,
    keep_pointer: bool,
    hotkey: String,
) {
    let hide_os_cursor = enabled && !keep_pointer;
    pointer::forward_gnome_flags(&state.bridge, hide_os_cursor, hotkey);
}

#[tauri::command]
fn overlay_ready(app: AppHandle, state: State<'_, AppRuntimeState>) {
    pointer::emit_initial_snapshot(&app, &state.bridge);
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

#[cfg(target_os = "linux")]
fn apply_empty_input_region_recursive(widget: &gtk::Widget) {
    use gtk::prelude::*;
    let empty = cairo::Region::create();
    if widget.has_window() {
        widget.input_shape_combine_region(Some(&empty));
    }
    if let Some(gdk_win) = widget.window() {
        gdk_win.input_shape_combine_region(&empty, 0, 0);
    }
    if let Ok(container) = widget.clone().downcast::<gtk::Container>() {
        container.foreach(|child| {
            apply_empty_input_region_recursive(child);
        });
    }
}

#[cfg(target_os = "linux")]
fn setup_overlay_native(overlay: &tauri::WebviewWindow) {
    use gdk::prelude::*;
    use gtk::prelude::*;
    use webkit2gtk::WebViewExt;

    let Ok(gtk_win) = overlay.gtk_window() else {
        let _ = overlay.show();
        return;
    };

    let css = gtk::CssProvider::new();
    let _ = css.load_from_data(
        b"window, window.background, box, viewport, fixed { background-color: rgba(0,0,0,0); background: transparent; background-image: none; border: none; box-shadow: none; }",
    );
    gtk_win.style_context().add_provider(&css, gtk::STYLE_PROVIDER_PRIORITY_USER);

    if !gtk_win.is_realized() {
        if let Some(screen) = gtk::prelude::WidgetExt::screen(&gtk_win) {
            if let Some(visual) = screen.rgba_visual() {
                gtk_win.set_visual(Some(&visual));
            }
        }
    }
    gtk_win.set_app_paintable(true);
    gtk_win.set_decorated(false);
    gtk_win.set_accept_focus(false);
    gtk_win.set_focus_on_map(false);
    gtk_win.set_skip_taskbar_hint(true);
    gtk_win.set_skip_pager_hint(true);
    gtk_win.set_keep_above(true);
    gtk_win.stick();
    gtk_win.set_resizable(false);

    gtk_win.connect_draw(|_, cr| {
        cr.set_operator(cairo::Operator::Clear);
        let _ = cr.paint();
        glib::Propagation::Proceed
    });

    let mut gx = 0i32;
    let mut gy = 0i32;
    let mut gw = 1920i32;
    let mut gh = 1080i32;
    if let Some(display) = gdk::Display::default() {
        let n = display.n_monitors();
        if n > 0 {
            let mut min_x = i32::MAX;
            let mut min_y = i32::MAX;
            let mut max_x = i32::MIN;
            let mut max_y = i32::MIN;
            for i in 0..n {
                if let Some(mon) = display.monitor(i) {
                    let geo = mon.geometry();
                    min_x = min_x.min(geo.x());
                    min_y = min_y.min(geo.y());
                    max_x = max_x.max(geo.x() + geo.width());
                    max_y = max_y.max(geo.y() + geo.height());
                }
            }
            if max_x > min_x && max_y > min_y {
                gx = min_x;
                gy = min_y;
                gw = max_x - min_x;
                gh = max_y - min_y;
            }
        }
    }

    if pointer::hyprland::enabled() {
        let shared = overlay.state::<AppRuntimeState>().bridge.clone();
        if let Err(message) = pointer::hyprland::attach(&gtk_win, overlay.app_handle().clone(), shared.clone()) {
            eprintln!("[paopao] {message}");
            *shared.hypr_error.lock().unwrap() = message;
            return; // Avoid mapping a full-screen tiled window without layer-shell.
        }
    } else {
        gtk_win.set_default_size(gw, gh);
        gtk_win.set_size_request(gw, gh);
    }
    if gtk_win.display().backend().is_wayland() {
        gtk_win.connect_draw(|w, _| {
            if let Some(surface) = w.window() {
                surface.input_shape_combine_region(&cairo::Region::create(), 0, 0);
            }
            glib::Propagation::Proceed
        });
        let _ = overlay.with_webview(|wv| {
            wv.inner().set_background_color(&gdk::RGBA::new(0.0, 0.0, 0.0, 0.0));
        });
        gtk_win.realize();
        if let Some(surface) = gtk_win.window() {
            surface.input_shape_combine_region(&cairo::Region::create(), 0, 0);
        }
        gtk_win.show_all();
        return;
    }

    gtk_win.realize();

    if let Some(gdk_win) = gtk_win.window() {
        if gdk_win.display().backend().is_x11() {
            gdk_win.set_override_redirect(true);
        }
        let empty = cairo::Region::create();
        gdk_win.input_shape_combine_region(&empty, 0, 0);
    }

    apply_empty_input_region_recursive(gtk_win.upcast_ref::<gtk::Widget>());

    let _ = overlay.with_webview(move |wv| {
        let webview = wv.inner();
        let rgba = gdk::RGBA::new(0.0, 0.0, 0.0, 0.0);
        webview.set_background_color(&rgba);
        let empty = cairo::Region::create();
        if webview.has_window() {
            webview.input_shape_combine_region(Some(&empty));
        }
        if let Some(w) = webview.window() {
            w.input_shape_combine_region(&empty, 0, 0);
        }
        webview.connect_realize(|w| {
            let empty = cairo::Region::create();
            if w.has_window() {
                w.input_shape_combine_region(Some(&empty));
            }
            if let Some(gw) = w.window() {
                gw.input_shape_combine_region(&empty, 0, 0);
            }
        });
        webview.connect_size_allocate(|w, _| {
            let empty = cairo::Region::create();
            if w.has_window() {
                w.input_shape_combine_region(Some(&empty));
            }
            if let Some(gw) = w.window() {
                gw.input_shape_combine_region(&empty, 0, 0);
            }
        });
    });

    gtk_win.connect_map_event(|w, _| {
        apply_empty_input_region_recursive(w.upcast_ref::<gtk::Widget>());
        glib::Propagation::Proceed
    });
    gtk_win.connect_size_allocate(|w, _| {
        apply_empty_input_region_recursive(w.upcast_ref::<gtk::Widget>());
    });

    gtk_win.move_(gx, gy);
    gtk_win.resize(gw, gh);
    gtk_win.show_all();
    gtk_win.move_(gx, gy);
    gtk_win.resize(gw, gh);
    apply_empty_input_region_recursive(gtk_win.upcast_ref::<gtk::Widget>());
    let _ = overlay.set_ignore_cursor_events(true);

    let win_delayed = gtk_win.clone();
    let overlay_delayed = overlay.clone();
    glib::timeout_add_local_once(std::time::Duration::from_millis(250), move || {
        apply_empty_input_region_recursive(win_delayed.upcast_ref::<gtk::Widget>());
        if let Some(gdk_win) = win_delayed.window() {
            gdk_win.raise();
        }
        let _ = overlay_delayed.set_ignore_cursor_events(true);
    });
    let win_delayed2 = gtk_win.clone();
    let overlay_delayed2 = overlay.clone();
    glib::timeout_add_local_once(std::time::Duration::from_millis(900), move || {
        apply_empty_input_region_recursive(win_delayed2.upcast_ref::<gtk::Widget>());
        let _ = overlay_delayed2.set_ignore_cursor_events(true);
    });
}

#[cfg(target_os = "windows")]
fn setup_overlay_native(overlay: &tauri::WebviewWindow) {
    use std::ffi::c_void;

    #[link(name = "user32")]
    extern "system" {
        fn GetSystemMetrics(n_index: i32) -> i32;
        fn GetWindowLongPtrW(hwnd: *mut c_void, n_index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: *mut c_void, n_index: i32, dw_new_long: isize) -> isize;
        fn SetWindowPos(
            hwnd: *mut c_void,
            hwnd_insert_after: *mut c_void,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            u_flags: u32,
        ) -> i32;
    }

    let (vx, vy, vw, vh) = unsafe {
        let x = GetSystemMetrics(76);
        let y = GetSystemMetrics(77);
        let w = GetSystemMetrics(78).max(GetSystemMetrics(0)).max(1);
        let h = GetSystemMetrics(79).max(GetSystemMetrics(1)).max(1);
        (x, y, w, h)
    };

    let _ = overlay.set_position(PhysicalPosition::new(vx, vy));
    let _ = overlay.set_size(PhysicalSize::new(vw as u32, vh as u32));
    let _ = overlay.set_always_on_top(true);
    let _ = overlay.set_ignore_cursor_events(true);

    if let Ok(hwnd) = overlay.hwnd() {
        let raw = hwnd.0 as *mut c_void;
        unsafe {
            let ex = GetWindowLongPtrW(raw, -20);
            let next = ex | 0x00000080 | 0x08000000;
            SetWindowLongPtrW(raw, -20, next);
            SetWindowPos(
                raw,
                (-1isize) as *mut c_void,
                vx,
                vy,
                vw,
                vh,
                0x0010 | 0x0020 | 0x0040,
            );
        }
    }
    let _ = overlay.show();
    let _ = overlay.set_always_on_top(true);
    let _ = overlay.set_ignore_cursor_events(true);
}

#[cfg(target_os = "macos")]
fn setup_overlay_native(overlay: &tauri::WebviewWindow) {
    if let Ok(Some(mon)) = overlay.primary_monitor() {
        let pos = mon.position();
        let sz = mon.size();
        let _ = overlay.set_position(PhysicalPosition::new(pos.x, pos.y));
        let _ = overlay.set_size(PhysicalSize::new(sz.width, sz.height));
    }
    let _ = overlay.set_always_on_top(true);
    let _ = overlay.set_visible_on_all_workspaces(true);
    let _ = overlay.set_ignore_cursor_events(true);
    let _ = overlay.show();
}

fn setup_overlay(app: &AppHandle) {
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.set_background_color(Some(Color(0, 0, 0, 0)));
        setup_overlay_native(&overlay);
    }
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open_i = MenuItem::with_id(app, "open", "打开控制面板", true, None::<&str>)?;

    let paopao_dusk = MenuItem::with_id(app, "paopao_dusk", "夕泡泡 · Dusk", true, None::<&str>)?;
    let paopao_shu  = MenuItem::with_id(app, "paopao_shu",  "黍泡泡 · Shu",  true, None::<&str>)?;
    let paopao_nian = MenuItem::with_id(app, "paopao_nian", "年泡泡 · Nian", true, None::<&str>)?;
    let paopao_si   = MenuItem::with_id(app, "paopao_si",   "祀泡泡 · Si",   true, None::<&str>)?;
    let paopao_ling = MenuItem::with_id(app, "paopao_ling", "令泡泡 · Ling", true, None::<&str>)?;
    let paopao_sub = Submenu::with_items(app, "切换龙泡泡角色", true, &[&paopao_dusk, &paopao_shu, &paopao_nian, &paopao_si, &paopao_ling])?;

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
            "paopao_ling" => { let _ = app.emit("tray_patch", json!({ "paopao": "ling" })); }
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

#[cfg(target_os = "linux")]
fn can_use_tray() -> bool {
    use gdk::prelude::*;
    use gtk::gio;

    if !gdk::Display::default().is_some_and(|display| display.backend().is_wayland()) {
        return true;
    }

    let Ok(bus) = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE) else {
        return false;
    };
    use gtk::glib::variant::ToVariant;
    bus.call_sync(
        Some("org.freedesktop.DBus"),
        "/org/freedesktop/DBus",
        "org.freedesktop.DBus",
        "NameHasOwner",
        Some(&("org.kde.StatusNotifierWatcher",).to_variant()),
        None,
        gio::DBusCallFlags::NO_AUTO_START,
        1000,
        gio::Cancellable::NONE,
    )
    .ok()
    .and_then(|reply| reply.get::<(bool,)>())
    .is_some_and(|(available,)| available)
}

#[cfg(not(target_os = "linux"))]
fn can_use_tray() -> bool {
    true
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let bridge = Arc::new(BridgeShared::default());
    let bridge_for_setup = bridge.clone();

    tauri::Builder::default()
        .manage(AppRuntimeState { bridge })
        .invoke_handler(tauri::generate_handler![
            sync_runtime_flags,
            overlay_ready,
            get_bridge_status,
            install_gnome_extension,
            quit_app,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            setup_overlay(&handle);
            if can_use_tray() {
                let _ = setup_tray(&handle);
            }
            pointer::start_pointer_bridges(handle, bridge_for_setup);
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "dashboard" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    if window.app_handle().tray_by_id("paopao-tray").is_some() {
                        let _ = window.hide();
                    } else {
                        window.app_handle().exit(0);
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Paopao Cursor");
}
