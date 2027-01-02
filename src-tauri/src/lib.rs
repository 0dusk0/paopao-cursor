#[cfg(target_os = "linux")]
mod gnome;
#[cfg(target_os = "linux")]
mod linux_session;
#[cfg(target_os = "linux")]
mod linux_startup;

#[cfg(target_os = "linux")]
fn linux_bounds() -> (i32,i32,i32,i32) {
    use gdk::prelude::*;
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

    (gx, gy, gw, gh)
}
#[cfg(target_os = "linux")]
pub use linux_session::configure as configure_linux_backend;
mod pointer;
mod shortcut;
#[cfg(target_os = "windows")]
pub mod windows_cursor;
#[cfg(target_os = "windows")]
mod windows_startup;

#[tauri::command]
fn windows_autostart(window: tauri::WebviewWindow, enabled: Option<bool>) -> Result<&'static str, String> {
    if window.label() != "dashboard" {
        return Err("只能从控制面板设置开机启动".into());
    }
    #[cfg(target_os = "windows")]
    return windows_startup::configure(enabled).map_err(|err| err.to_string());
    #[cfg(target_os = "linux")]
    return linux_startup::configure(enabled).map_err(|err| err.to_string());
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = enabled;
        Ok("unsupported")
    }
}
#[cfg(target_os = "linux")]
mod x11_state;

use pointer::{BridgeShared, BridgeStatus};
use serde_json::json;
use std::sync::Arc;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::window::Color;
#[cfg(target_os = "macos")]
use tauri::{LogicalPosition, LogicalSize};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

struct AppRuntimeState {
    bridge: Arc<BridgeShared>,
    opening_dashboard: std::sync::atomic::AtomicBool,
}

#[tauri::command]
fn sync_runtime_flags(
    _app: AppHandle,
    state: State<'_, AppRuntimeState>,
    enabled: bool,
    keep_pointer: bool,
    hotkey: String,
    hide_from_capture: bool,
    dock: Option<[f64; 2]>,
) {
    #[cfg(not(target_os = "windows"))]
    let _ = hide_from_capture;
    #[cfg(target_os = "linux")]
    { *state.bridge.dock.lock().unwrap() = dock; }
    #[cfg(not(target_os = "linux"))]
    let _ = dock;
    let hide_os_cursor = enabled && !keep_pointer;
    pointer::forward_gnome_flags(&state.bridge, hide_os_cursor, hotkey);
    #[cfg(target_os = "windows")]
    if let Some(win) = _app.get_webview_window("overlay") {
        use windows_sys::Win32::UI::WindowsAndMessaging::*;
        if let Ok(hwnd) = win.hwnd() {
            unsafe {
                let affinity = if hide_from_capture { WDA_EXCLUDEFROMCAPTURE } else { WDA_NONE };
                if SetWindowDisplayAffinity(hwnd.0, affinity) == 0 {
                    eprintln!("Capture affinity: {}", std::io::Error::last_os_error());
                }
                ShowWindow(hwnd.0, if enabled { SW_SHOWNOACTIVATE } else { SW_HIDE });
            }
        }
    }
}

#[tauri::command]
async fn set_windows_arrow(pixels: Option<Vec<u8>>) -> bool {
    #[cfg(target_os = "windows")]
    return tauri::async_runtime::spawn_blocking(move || windows_cursor::set_arrow(pixels))
        .await.unwrap_or(false);
    #[cfg(not(target_os = "windows"))]
    { let _ = pixels; false }
}

#[tauri::command]
fn overlay_ready(app: AppHandle, state: State<'_, AppRuntimeState>) {
    pointer::emit_initial_snapshot(&app, &state.bridge);
}

#[tauri::command]
fn last_fullscreen_app(state: State<'_, AppRuntimeState>) -> String {
    state.bridge.last_fullscreen.lock().unwrap().clone()
}

#[tauri::command]
fn get_bridge_status(state: State<'_, AppRuntimeState>) -> BridgeStatus {
    pointer::get_status(&state.bridge)
}

#[tauri::command]
fn install_gnome_extension() -> Result<String, String> {
    pointer::install_gnome_ext()
}

const OFFICIAL_REPO_URL: &str = "https://github.com/0dusk0/paopao-cursor";

fn open_official_url() {
    #[cfg(target_os = "windows")]
    let _ = std::process::Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", OFFICIAL_REPO_URL])
        .spawn();
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open")
        .arg(OFFICIAL_REPO_URL)
        .spawn();
    #[cfg(target_os = "linux")]
    let _ = std::process::Command::new("xdg-open")
        .arg(OFFICIAL_REPO_URL)
        .spawn();
}

#[tauri::command]
fn open_official_repo() {
    open_official_url();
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
    } else {
        reopen_dashboard(app);
    }
}

fn reopen_dashboard(app: &AppHandle) {
    use std::sync::atomic::Ordering;
    let state = app.state::<AppRuntimeState>();
    if state.opening_dashboard.swap(true, Ordering::AcqRel) {
        return;
    }

    // WebView2 creation can deadlock inside the Windows tray event handler.
    let app = app.clone();
    std::thread::spawn(move || {
        if let Some(config) = app.config().app.windows.iter().find(|w| w.label == "dashboard") {
            let result = tauri::WebviewWindowBuilder::from_config(&app, config)
                .and_then(|builder| builder.build());
            if let Err(error) = result {
                eprintln!("[paopao] Failed to reopen dashboard: {error}");
            }
        }
        app.state::<AppRuntimeState>().opening_dashboard.store(false, Ordering::Release);
    });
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
        let _ = cr.save();
        cr.set_operator(cairo::Operator::Clear);
        let _ = cr.paint();
        let _ = cr.restore();
        glib::Propagation::Proceed
    });

    let (gx, gy, gw, gh) = linux_bounds();
    let session = linux_session::current();
    if session.hyprland() {
        let shared = overlay.state::<AppRuntimeState>().bridge.clone();
        if let Err(message) = pointer::hyprland::attach(&gtk_win, overlay.app_handle().clone(), shared.clone()) {
            eprintln!("[paopao] {message}");
            *shared.hypr_error.lock().unwrap() = message;
            return; // Avoid mapping a full-screen tiled window without layer-shell.
        }
    } else {
        gtk_win.set_default_size(gw, gh);
        gtk_win.set_size_request(gw, gh);
        let weak = gtk_win.downgrade();
        let resize = move || {
            if let Some(win) = weak.upgrade() {
                let (x, y, w, h) = linux_bounds();
                win.set_size_request(w, h);
                win.resize(w, h);
                if !win.display().backend().is_wayland() {
                    win.move_(x, y);
                }
                apply_empty_input_region_recursive(win.upcast_ref::<gtk::Widget>());
            }
        };
        let added = resize.clone();
        let removed = resize.clone();
        gtk_win.display().connect_monitor_added(move |_, _| added());
        gtk_win.display().connect_monitor_removed(move |_, _| removed());
        if let Some(screen) = gtk::prelude::WidgetExt::screen(&gtk_win) {
            let changed = resize.clone();
            screen.connect_monitors_changed(move |_| changed());
            screen.connect_size_changed(move |_| resize());
        }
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
        // Hyprland maps on the first monitor sample. Native GNOME needs
        // its extension to position the window before it can be useful.
        if !session.hyprland() && session.desktop != linux_session::Desktop::Gnome {
            gtk_win.show_all();
        }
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
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    let _ = overlay.set_focusable(false);
    let _ = overlay.set_ignore_cursor_events(true);

    if let Ok(hwnd) = overlay.hwnd() {
        let hwnd = hwnd.0;
        let (x, y, width, height) = pointer::win32_pointer::virtual_screen();
        unsafe {
            SetWindowPos(hwnd, HWND_TOPMOST, x, y, width, height, SWP_NOACTIVATE);
        }
        unsafe {
            // The first runtime snapshot decides whether the overlay should be shown.
            let styles = GetWindowLongW(hwnd, GWL_EXSTYLE);
            SetWindowLongW(hwnd, GWL_EXSTYLE, styles | WS_EX_TOOLWINDOW as i32);
            SetWindowPos(
                hwnd, std::ptr::null_mut(), 0, 0, 0, 0,
                SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED,
            );

        }
    } else {
        let _ = overlay.show();
    }
}

#[cfg(target_os = "macos")]
fn resize_macos(overlay: &tauri::WebviewWindow, x: f64, y: f64, width: f64, height: f64) {
    let _ = overlay.set_size(LogicalSize::new(width, height));
    let _ = overlay.set_position(LogicalPosition::new(x, y));
}

#[cfg(target_os = "macos")]
fn setup_overlay_native(overlay: &tauri::WebviewWindow) {
    pointer::macos_pointer::setup(overlay);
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
    let paopao_ling     = MenuItem::with_id(app, "paopao_ling",     "令泡泡 · Ling", true, None::<&str>)?;
    let paopao_longnian = MenuItem::with_id(app, "paopao_longnian", "那么长龙泡泡 · Long Nian", true, None::<&str>)?;
    let paopao_wang     = MenuItem::with_id(app, "paopao_wang",     "望泡泡 · Wang", true, None::<&str>)?;
    let paopao_sub = Submenu::with_items(app, "切换龙泡泡角色", true, &[&paopao_dusk, &paopao_shu, &paopao_nian, &paopao_si, &paopao_ling, &paopao_longnian, &paopao_wang])?;

    let mode_follow = MenuItem::with_id(app, "mode_follow", "跟随鼠标", true, None::<&str>)?;
    let mode_roam   = MenuItem::with_id(app, "mode_roam",   "自由散步", true, None::<&str>)?;
    let mode_stat   = MenuItem::with_id(app, "mode_stat",   "原地停驻", true, None::<&str>)?;
    let mode_perch  = MenuItem::with_id(app, "mode_perch",  "趴窗口栏", true, None::<&str>)?;
    let mode_sub = Submenu::with_items(app, "活动模式", true, &[&mode_follow, &mode_roam, &mode_stat, &mode_perch])?;

    let demo_happy = MenuItem::with_id(app, "demo_happy", "开心蹦跳", true, None::<&str>)?;
    let demo_long  = MenuItem::with_id(app, "demo_long",  "拉长豆",   true, None::<&str>)?;
    let demo_shock = MenuItem::with_id(app, "demo_shock", "眩晕", true, None::<&str>)?;
    let demo_sleep = MenuItem::with_id(app, "demo_sleep", "睡觉", true, None::<&str>)?;
    let demo_sub = Submenu::with_items(app, "演示动作", true, &[&demo_happy, &demo_long, &demo_shock, &demo_sleep])?;

    let toggle_i = MenuItem::with_id(app, "toggle", "暂停 / 恢复龙泡泡", true, None::<&str>)?;
    let about_notice = MenuItem::with_id(app, "about_notice", "完全免费开源 · 谨防倒卖", false, None::<&str>)?;
    let about_repo = MenuItem::with_id(app, "about_repo", "官方仓库：github.com/0dusk0/paopao-cursor", true, None::<&str>)?;
    let about_panel = MenuItem::with_id(app, "about_panel", "关于与授权声明", true, None::<&str>)?;
    let about_sub = Submenu::with_items(app, "关于", true, &[&about_notice, &about_repo, &about_panel])?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_i = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[&open_i, &paopao_sub, &mode_sub, &demo_sub, &toggle_i, &about_sub, &sep, &quit_i],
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
            "paopao_ling"     => { let _ = app.emit("tray_patch", json!({ "paopao": "ling" })); }
            "paopao_longnian" => { let _ = app.emit("tray_patch", json!({ "paopao": "longnian" })); }
            "paopao_wang"     => { let _ = app.emit("tray_patch", json!({ "paopao": "wang" })); }
            "mode_follow" => { let _ = app.emit("tray_patch", json!({ "behaviorMode": "follow" })); }
            "mode_roam"   => { let _ = app.emit("tray_patch", json!({ "behaviorMode": "roam" })); }
            "mode_stat"   => { let _ = app.emit("tray_patch", json!({ "behaviorMode": "stationary" })); }
            "mode_perch"  => { let _ = app.emit("tray_patch", json!({ "behaviorMode": "perch" })); }
            "demo_happy" => { let _ = app.emit("demo", json!({ "clip": "happyHop", "duration": 2.6 })); }
            "demo_long"  => { let _ = app.emit("demo", json!({ "clip": "longStretch", "duration": 2.8 })); }
            "demo_shock" => { let _ = app.emit("demo", json!({ "clip": "shock", "duration": 1.6 })); }
            "demo_sleep" => { let _ = app.emit("demo", json!({ "clip": "sleep", "duration": 5.0 })); }
            "toggle" => { let _ = app.emit("hotkey", ()); }
            "about_repo" => open_official_url(),
            "about_panel" => {
                show_dashboard(app);
                let _ = app.emit("open_about", ());
            }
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
fn watcher_available() -> bool {
    use gtk::gio;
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

fn start_tray(app: AppHandle) {
    #[cfg(target_os = "linux")]
    if linux_session::current().wayland {
        std::thread::spawn(move || {
            if watcher_available() {
                let handle = app.clone();
                let _ = app.run_on_main_thread(move || {
                    if let Err(err) = setup_tray(&handle) {
                        eprintln!("[paopao] tray: {err}");
                    }
                });
            }
        });
        return;
    }
    if let Err(err) = setup_tray(&app) {
        eprintln!("[paopao] tray: {err}");
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    #[cfg(target_os = "windows")]
    let (context, instance) = {
        let mut context = context;
        let background = std::env::args_os().nth(1).as_deref()
            == Some(std::ffi::OsStr::new(windows_startup::ARG));
        let instance = match windows_startup::claim(background) {
            Ok(Some(event)) => Some(event),
            Ok(None) => return,
            Err(err) => {
                eprintln!("[paopao] single instance: {err}");
                None
            }
        };
        if background {
            if let Some(panel) = context.config_mut().app.windows.iter_mut().find(|w| w.label == "dashboard") {
                panel.create = false;
            }
        }
        (context, instance)
    };
    #[cfg(target_os = "linux")]
    let (context, listener) = {
        let mut context = context;
        let background = std::env::args_os().any(|arg| arg == "--background");
        let listener = match linux_startup::claim(background) {
            Ok(Some(listener)) => Some(listener),
            Ok(None) => return,
            Err(err) => {
                eprintln!("[paopao] single instance: {err}");
                None
            }
        };
        if background && listener.is_some() {
            if let Some(panel) = context.config_mut().app.windows.iter_mut().find(|w| w.label == "dashboard") {
                panel.create = false;
            }
        }
        (context, listener)
    };
    let bridge = Arc::new(BridgeShared::default());
    let bridge_for_setup = bridge.clone();

    tauri::Builder::default()
        .manage(AppRuntimeState {
            bridge,
            opening_dashboard: Default::default(),
        })
        .invoke_handler(tauri::generate_handler![
            windows_autostart,
            sync_runtime_flags,
            set_windows_arrow,
            overlay_ready,
            last_fullscreen_app,
            get_bridge_status,
            install_gnome_extension,
            open_official_repo,
            quit_app,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            setup_overlay(&handle);
            pointer::start_pointer_bridges(handle.clone(), bridge_for_setup);
            start_tray(handle.clone());
            #[cfg(target_os = "linux")]
            if let Some(socket) = listener {
                std::thread::spawn(move || {
                    while let Ok(_) = socket.accept() {
                        show_dashboard(&handle);
                    }
                });
            }
            #[cfg(target_os = "windows")]
            {
                if handle.tray_by_id("paopao-tray").is_none() {
                    show_dashboard(&handle);
                }
                if let Some(event) = instance {
                    windows_startup::listen(event, handle);
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "dashboard" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let has_tray = window.app_handle().tray_by_id("paopao-tray").is_some();
                    if !has_tray && !cfg!(target_os = "linux") {
                        api.prevent_close();
                        window.app_handle().exit(0);
                    }
                }
            }
        })
        .run(context)
        .expect("error while running Paopao Cursor");
}
