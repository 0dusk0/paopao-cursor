//! Native Hyprland cursor coordinates and a transparent, non-interactive layer.
use super::{store_and_emit, supplement, BridgeShared, PointerPayload};
use gtk::{glib::object::ObjectType, prelude::*};
use libloading::Library;
use serde::Deserialize;
use std::{
    env,
    io::{self, BufRead, BufReader, Read, Write},
    os::unix::net::UnixStream,
    path::{Path, PathBuf},
    sync::{atomic::Ordering, Arc},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter};

type Window = *mut gtk::ffi::GtkWindow;
type SetMonitor = unsafe extern "C" fn(Window, *mut gdk::ffi::GdkMonitor);

// Load the GTK3 layer-shell ABI only on Hyprland. GNOME, KDE and X11 can
// continue running the same executable without the library installed.
fn init_layer(win: &gtk::ApplicationWindow) -> Result<SetMonitor, String> {
    type SetInt = unsafe extern "C" fn(Window, i32);
    let missing = |_| "Hyprland 需要 gtk-layer-shell，请安装后重启".to_owned();
    // SAFETY: signatures match gtk-layer-shell.h. This runs on GTK's main
    // thread before mapping. Keep the library loaded for GTK's class hooks.
    unsafe {
        let lib = Library::new("libgtk-layer-shell.so.0").map_err(missing)?;
        let supported = lib
            .get::<unsafe extern "C" fn() -> i32>("gtk_layer_is_supported")
            .map_err(missing)?;
        let init = lib
            .get::<unsafe extern "C" fn(Window)>("gtk_layer_init_for_window")
            .map_err(missing)?;
        let namespace = lib
            .get::<unsafe extern "C" fn(Window, *const std::ffi::c_char)>("gtk_layer_set_namespace")
            .map_err(missing)?;
        let layer = lib.get::<SetInt>("gtk_layer_set_layer").map_err(missing)?;
        let zone = lib
            .get::<SetInt>("gtk_layer_set_exclusive_zone")
            .map_err(missing)?;
        let anchor = lib
            .get::<unsafe extern "C" fn(Window, i32, i32)>("gtk_layer_set_anchor")
            .map_err(missing)?;
        let monitor = *lib
            .get::<SetMonitor>("gtk_layer_set_monitor")
            .map_err(missing)?;
        if supported() == 0 {
            return Err("当前显示后端不支持 Wayland layer-shell".into());
        }
        let ptr = win.as_ptr().cast();
        init(ptr);
        namespace(ptr, c"paopao-cursor".as_ptr());
        layer(ptr, 3); // GTK_LAYER_SHELL_LAYER_OVERLAY
        zone(ptr, -1); // Cover the entire output without reserving space.
        for edge in 0..4 {
            anchor(ptr, edge, 1);
        }
        std::mem::forget(lib);
        Ok(monitor)
    }
}

#[derive(Deserialize, PartialEq, Clone, Copy, Debug)]
struct Cursor {
    x: f64,
    y: f64,
}

#[derive(Deserialize)]
struct Workspace {
    hasfullscreen: bool,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct ActiveWindow {
    at: [f64; 2],
    size: [f64; 2],
    fullscreen: u8,
    mapped: bool,
    hidden: bool,
    pid: u32,
}

fn query<T: serde::de::DeserializeOwned>(path: &Path, request: &[u8]) -> io::Result<T> {
    let mut socket = UnixStream::connect(path)?;
    let timeout = Some(Duration::from_millis(150));
    socket.set_read_timeout(timeout)?;
    socket.set_write_timeout(timeout)?;
    socket.write_all(request)?;
    let mut data = Vec::new();
    socket.take(65536).read_to_end(&mut data)?;
    Ok(serde_json::from_slice(&data)?)
}

#[derive(Debug, PartialEq)]
enum Event {
    Position(Option<(Cursor, bool, Option<[f64; 4]>)>),
    Buttons(u32),
    Wheel(f64),
    Toggle,
}

fn binding(line: &str, mask: &mut u32) -> Option<Event> {
    match line.strip_prefix("custom>>paopao:")? {
        "toggle" => Some(Event::Toggle),
        "scroll-up" => Some(Event::Wheel(-1.0)),
        "scroll-down" => Some(Event::Wheel(1.0)),
        action => {
            let (name, edge) = action.split_once('-')?;
            let bit = match name {
                "left" => 1,
                "middle" => 2,
                "right" => 4,
                _ => return None,
            };
            match edge {
                "down" => *mask |= bit,
                "up" => *mask &= !bit,
                _ => return None,
            }
            Some(Event::Buttons(*mask))
        }
    }
}

type Sender = tokio::sync::mpsc::Sender<Event>;

fn listen(path: PathBuf, tx: Sender) {
    while !tx.is_closed() {
        if let Ok(socket) = UnixStream::connect(&path) {
            let mut mask = 0;
            for line in BufReader::new(socket).lines().map_while(Result::ok) {
                if let Some(event) = binding(&line, &mut mask) {
                    if tx.blocking_send(event).is_err() {
                        return;
                    }
                }
            }
            if mask != 0 {
                let _ = tx.blocking_send(Event::Buttons(0));
            }
        }
        std::thread::sleep(Duration::from_secs(1));
    }
}

fn sample(path: PathBuf, tx: Sender) {
    let mut last = None;
    let mut fullscreen = false;
    let mut ledge: Option<[f64; 4]> = None;
    let mut next_check = Instant::now();
    let mut last_move = Instant::now();
    while !tx.is_closed() {
        let start = Instant::now();
        let cursor = query::<Cursor>(&path, b"j/cursorpos").ok();
        let refresh = cursor.is_some() && matches!(last, Some(Some(_))) && start >= next_check;
        if refresh {
            fullscreen =
                query::<Workspace>(&path, b"j/activeworkspace").is_ok_and(|ws| ws.hasfullscreen);
            ledge = if fullscreen {
                None
            } else {
                query::<ActiveWindow>(&path, b"j/activewindow")
                    .ok()
                    .filter(|w| {
                        w.mapped
                            && !w.hidden
                            && w.fullscreen == 0
                            && w.pid != std::process::id()
                            && w.size[0] >= 120.0
                            && w.size[1] >= 80.0
                    })
                    .map(|w| [w.at[0], w.at[0] + w.size[0], w.at[1], w.at[1] + w.size[1]])
            };
            next_check = Instant::now() + Duration::from_millis(250);
        }
        let current = cursor.map(|p| (p, fullscreen, ledge));
        if Some(current) != last {
            last_move = Instant::now();
        }
        if Some(current) != last || refresh {
            if tx.blocking_send(Event::Position(current)).is_err() {
                break;
            }
            last = Some(current);
        }
        let delay = if cursor.is_none() {
            500
        } else if last_move.elapsed().as_secs() >= 1 {
            40
        } else {
            8
        };
        std::thread::sleep(Duration::from_millis(delay).saturating_sub(start.elapsed()));
    }
}

pub fn attach(
    win: &gtk::ApplicationWindow,
    app: AppHandle,
    shared: Arc<BridgeShared>,
) -> Result<(), String> {
    let runtime = env::var_os("XDG_RUNTIME_DIR").ok_or("缺少 XDG_RUNTIME_DIR")?;
    let signature = env::var_os("HYPRLAND_INSTANCE_SIGNATURE").ok_or("缺少 Hyprland 实例标识")?;
    let path = PathBuf::from(runtime)
        .join("hypr")
        .join(signature)
        .join(".socket.sock");
    let set_monitor = init_layer(win)?;
    let win = win.clone();
    let display = win.display();
    let (tx, mut rx) = tokio::sync::mpsc::channel(1);
    let events = path.with_file_name(".socket2.sock");
    let tx_events = tx.clone();
    std::thread::spawn(move || listen(events, tx_events));
    std::thread::spawn(move || sample(path, tx));
    glib::MainContext::default().spawn_local(async move {
        let mut output = None;
        let mut buttons = 0;
        while let Some(event) = rx.recv().await {
            let event = match event {
                Event::Position(pos) => pos,
                Event::Buttons(mask) => {
                    buttons = mask;
                    supplement(&app, &shared, Some(mask), 0.0);
                    continue;
                }
                Event::Wheel(delta) => {
                    supplement(&app, &shared, None, delta);
                    continue;
                }
                Event::Toggle => {
                    let _ = app.emit("hotkey", ());
                    continue;
                }
            };
            let connected = event.is_some();
            if shared.native_connected.swap(connected, Ordering::Relaxed) != connected {
                let _ = app.emit("bridge_status", connected);
            }
            let Some((pos, fullscreen, ledge)) = event else {
                win.hide();
                continue;
            };
            let [x, y] = shared.dock.lock().unwrap().unwrap_or([pos.x, pos.y]);
            let Some(mon) = display.monitor_at_point(x.floor() as i32, y.floor() as i32) else {
                continue;
            };
            let rect = mon.geometry();
            if output.as_ref() != Some(&mon) {
                unsafe { set_monitor(win.as_ptr().cast(), mon.as_ptr()) };
                output = Some(mon);
            }
            if !win.is_visible() {
                win.show_all();
            }
            store_and_emit(
                &app,
                &shared,
                PointerPayload {
                    x: pos.x,
                    y: pos.y,
                    origin_x: rect.x().into(),
                    origin_y: rect.y().into(),
                    width: rect.width().into(),
                    height: rect.height().into(),
                    covered: false,
                    buttons,
                    wheel: 0.0,
                    text_cursor: false,
                    fullscreen,
                    busy: false,
                    dpr: 1.0,
                    ledge,
                },
            );
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_only_paopao_bindings_and_preserves_simultaneous_presses() {
        let mut mask = 0;
        for (action, expected) in [
            ("left-down", 1),
            ("right-down", 5),
            ("middle-down", 7),
            ("left-up", 6),
            ("middle-up", 4),
            ("right-up", 0),
        ] {
            assert_eq!(
                binding(&format!("custom>>paopao:{action}"), &mut mask),
                Some(Event::Buttons(expected))
            );
        }
        assert_eq!(binding("activewindow>>paopao:toggle", &mut mask), None);
        assert_eq!(binding("custom>>paopao:unknown-up", &mut mask), None);
        assert_eq!(
            binding("custom>>paopao:scroll-down", &mut mask),
            Some(Event::Wheel(1.0))
        );
        assert_eq!(
            binding("custom>>paopao:scroll-up", &mut mask),
            Some(Event::Wheel(-1.0))
        );
        assert_eq!(
            binding("custom>>paopao:toggle", &mut mask),
            Some(Event::Toggle)
        );
    }

    #[test]
    fn cursor_and_workspace_responses() {
        let p: Cursor = serde_json::from_str(r#"{"x":-1200.5,"y":64}"#).unwrap();
        assert_eq!((p.x, p.y), (-1200.5, 64.0));
        assert!(
            serde_json::from_str::<Workspace>(r#"{"id":1,"hasfullscreen":true}"#)
                .unwrap()
                .hasfullscreen
        );
        assert!(serde_json::from_str::<Cursor>(r#"{"x":0}"#).is_err());
    }
}
