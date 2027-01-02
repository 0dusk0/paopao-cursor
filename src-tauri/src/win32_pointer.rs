use super::*;
use std::ptr::null_mut;
use std::sync::{atomic::{AtomicI32, AtomicPtr}, OnceLock};
use std::thread::{self, Thread};
use std::time::{Duration, Instant};
use tauri::Manager;
use windows_sys::Win32::{
    Foundation::{HWND, POINT, RECT},
    Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST},
    System::LibraryLoader::GetModuleHandleW,
    UI::{
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, RegisterHotKey, UnregisterHotKey, MOD_NOREPEAT,
        },
        Input::{RegisterRawInputDevices, RAWINPUTDEVICE, RIDEV_INPUTSINK},
        WindowsAndMessaging::*,
    },
};

static WHEEL: AtomicI32 = AtomicI32::new(0);

static SAMPLER: OnceLock<Thread> = OnceLock::new();
static RAW_ACTIVE: AtomicBool = AtomicBool::new(false);

pub(crate) fn virtual_screen() -> (i32, i32, i32, i32) {
    unsafe {
        (
            GetSystemMetrics(SM_XVIRTUALSCREEN),
            GetSystemMetrics(SM_YVIRTUALSCREEN),
            GetSystemMetrics(SM_CXVIRTUALSCREEN).max(1),
            // Leave the shell an activation strip and avoid a fullscreen HWND.
            (GetSystemMetrics(SM_CYVIRTUALSCREEN) - 3).max(1),
        )
    }
}

static LISTENER: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
struct ButtonEdge {
    bit: u32,
    down: bool,
    point: POINT,
}
static EDGES: Mutex<std::collections::VecDeque<ButtonEdge>> =
    Mutex::new(std::collections::VecDeque::new());
const RELOAD: u32 = WM_APP + 1;

pub fn reload_shortcut() {
    let id = LISTENER.load(Ordering::Acquire);
    if id != 0 {
        unsafe {
            PostThreadMessageW(id, RELOAD, 0, 0);
        }
    }
}

unsafe extern "system" fn raw_window(hwnd: HWND, msg: u32, w: usize, l: isize) -> isize {
    if msg == WM_INPUT {
        use windows_sys::Win32::UI::Input::*;
        let mut raw = RAWINPUT::default();
        let mut size = std::mem::size_of::<RAWINPUT>() as u32;
        let read = GetRawInputData(
            l as HRAWINPUT,
            RID_INPUT,
            (&mut raw as *mut RAWINPUT).cast(),
            &mut size,
            std::mem::size_of::<RAWINPUTHEADER>() as u32,
        );
        if read != u32::MAX && raw.header.dwType == RIM_TYPEMOUSE {
            let data = raw.data.mouse.Anonymous.Anonymous;
            let flags = data.usButtonFlags as u32;
            if flags & RI_MOUSE_WHEEL != 0 {
                WHEEL.fetch_sub(data.usButtonData as i16 as i32, Ordering::Relaxed);
            }
            if flags & 63 != 0 {
                // Keep the event position even if the cursor moves before sampling.
                let pos = GetMessagePos();
                let point = POINT { x: pos as i16 as i32, y: (pos >> 16) as i16 as i32 };
                let mut edges = EDGES.lock().unwrap();
                for (bit, down, up) in [
                    (1, RI_MOUSE_LEFT_BUTTON_DOWN, RI_MOUSE_LEFT_BUTTON_UP),
                    (2, RI_MOUSE_MIDDLE_BUTTON_DOWN, RI_MOUSE_MIDDLE_BUTTON_UP),
                    (4, RI_MOUSE_RIGHT_BUTTON_DOWN, RI_MOUSE_RIGHT_BUTTON_UP),
                ] {
                    if flags & down != 0 {
                        edges.push_back(ButtonEdge { bit, down: true, point });
                    }
                    if flags & up != 0 {
                        edges.push_back(ButtonEdge { bit, down: false, point });
                    }
                }
            }
            if let Some(sampler) = SAMPLER.get() {
                sampler.unpark();
            }
        }
    }
    DefWindowProcW(hwnd, msg, w, l)
}

static OVERLAY: AtomicPtr<std::ffi::c_void> = AtomicPtr::new(null_mut());
static SNIP_REQUESTED: AtomicBool = AtomicBool::new(false);

// Windows snapshots the window list before the clipping surface appears.
// Only signal Win+Shift+S, never consume the shortcut or retain keystrokes.
unsafe extern "system" fn on_snip_shortcut(code: i32, msg: usize, data: isize) -> isize {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{VK_LWIN, VK_RWIN, VK_SHIFT, VK_S};
    if code == HC_ACTION as i32 && msg == WM_KEYDOWN as usize
        && (*(data as *const KBDLLHOOKSTRUCT)).vkCode == VK_S as u32
        && GetAsyncKeyState(VK_SHIFT as i32) < 0
        && (GetAsyncKeyState(VK_LWIN as i32) < 0 || GetAsyncKeyState(VK_RWIN as i32) < 0)
    {
        SNIP_REQUESTED.store(true, Ordering::Release);
        let hwnd = OVERLAY.load(Ordering::Acquire);
        if !hwnd.is_null() {
            ShowWindowAsync(hwnd, SW_HIDE);
        }
        if let Some(sampler) = SAMPLER.get() {
            sampler.unpark();
        }
    }
    CallNextHookEx(null_mut(), code, msg, data)
}

fn listen(app: AppHandle, shared: Arc<BridgeShared>) {
    unsafe {
        let name = windows_sys::w!("PaopaoRawInput");
        let class = WNDCLASSW {
            lpfnWndProc: Some(raw_window),
            lpszClassName: name,
            hInstance: GetModuleHandleW(std::ptr::null()),
            ..Default::default()
        };
        RegisterClassW(&class);
        let hwnd = CreateWindowExW(
            0,
            name,
            name,
            0,
            0,
            0,
            0,
            0,
            HWND_MESSAGE,
            null_mut(),
            class.hInstance,
            std::ptr::null(),
        );
        let device = RAWINPUTDEVICE {
            usUsagePage: 1,
            usUsage: 2,
            dwFlags: RIDEV_INPUTSINK,
            hwndTarget: hwnd,
        };
        let active = !hwnd.is_null()
            && RegisterRawInputDevices(&device, 1, std::mem::size_of_val(&device) as u32) != 0;
        RAW_ACTIVE.store(active, Ordering::Release);
        if !active {
            eprintln!("Raw Input: {}", std::io::Error::last_os_error());
        }
        LISTENER.store(
            windows_sys::Win32::System::Threading::GetCurrentThreadId(),
            Ordering::Release,
        );
        let register = || {
            let key = *shared.shortcut.lock().unwrap();
            UnregisterHotKey(null_mut(), 1);
            if RegisterHotKey(null_mut(), 1, key.mods | MOD_NOREPEAT, key.key as u32) == 0 {
                let _ = app.emit("shortcut-error", ());
            }
        };
        register();
        let hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_snip_shortcut), class.hInstance, 0);
        if hook.is_null() {
            eprintln!("Screenshot shortcut: {}", std::io::Error::last_os_error());
        }
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            if msg.message == WM_HOTKEY && msg.wParam == 1 {
                let _ = app.emit("hotkey", ());
            } else if msg.message == RELOAD {
                register();
            }
            DispatchMessageW(&msg);
        }
        if !hook.is_null() {
            UnhookWindowsHookEx(hook);
        }
        UnregisterHotKey(null_mut(), 1);
        LISTENER.store(0, Ordering::Release);
        RAW_ACTIVE.store(false, Ordering::Release);
    }
}

fn process_name(pid: u32) -> String {
    use windows_sys::Win32::{Foundation::CloseHandle, System::Threading::*};
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return String::new();
        }
        let mut path = [0u16; 1024];
        let mut len = path.len() as u32;
        let ok = QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut len);
        CloseHandle(process);
        if ok == 0 {
            return String::new();
        }
        String::from_utf16_lossy(&path[..len as usize])
            .rsplit('\\')
            .next()
            .unwrap_or_default()
            .to_lowercase()
    }
}

fn foreground(pid: u32, monitor: &RECT) -> (String, bool) {
    use windows_sys::Win32::UI::Shell::{
        SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN,
    };
    thread_local! {
        static CACHE: std::cell::RefCell<Option<(u32, Instant, String, bool)>> = const { std::cell::RefCell::new(None) };
    }
    CACHE.with(|cache| {
        let mut cached = cache.borrow_mut();
        if let Some((id, time, name, game)) = cached.as_ref() {
            if *id == pid && time.elapsed() < Duration::from_millis(200) {
                return (name.clone(), *game);
            }
        }
        let name = process_name(pid);
        let mut clip = RECT::default();
        let mut state = 0;
        let game = unsafe {
            (SHQueryUserNotificationState(&mut state) >= 0 && state == QUNS_RUNNING_D3D_FULL_SCREEN)
                || (GetClipCursor(&mut clip) != 0
                    && clip.left >= monitor.left
                    && clip.right <= monitor.right
                    && clip.top >= monitor.top
                    && clip.bottom <= monitor.bottom
                    && (clip.right - clip.left < GetSystemMetrics(SM_CXVIRTUALSCREEN)
                        || clip.bottom - clip.top < GetSystemMetrics(SM_CYVIRTUALSCREEN)))
        };
        *cached = Some((pid, Instant::now(), name.clone(), game));
        (name, game)
    })
}

// Windows 10 can reject affinity changes on layered WebView windows.
// Hide the desktop-sized HWND before temporarily removing click-through.
pub(crate) fn sync_overlay(hwnd: HWND, enabled: bool, exclude: bool) -> bool {
    OVERLAY.store(hwnd, Ordering::Release);
    let wanted = if exclude { WDA_EXCLUDEFROMCAPTURE } else { WDA_NONE };
    unsafe {
        let matches = || {
            let mut current = 0;
            GetWindowDisplayAffinity(hwnd, &mut current) != 0 && current == wanted
        };
        if !matches() && SetWindowDisplayAffinity(hwnd, wanted) == 0 {
            let style = GetWindowLongW(hwnd, GWL_EXSTYLE);
            ShowWindow(hwnd, SW_HIDE);
            SetWindowLongW(hwnd, GWL_EXSTYLE, style & !(WS_EX_LAYERED as i32));
            SetWindowDisplayAffinity(hwnd, wanted);
            SetWindowLongW(hwnd, GWL_EXSTYLE, style);
        }
        let ready = matches();
        let show = enabled && (!exclude || ready);
        if show != (IsWindowVisible(hwnd) != 0) {
            ShowWindow(hwnd, if show { SW_SHOWNOACTIVATE } else { SW_HIDE });
        }
        ready
    }
}

fn covers_monitor(rc: &RECT, screen: &RECT, zoomed: bool, style: u32) -> bool {
    // A normal maximized window can cover the monitor with auto-hide taskbars.
    !(zoomed && style & WS_CAPTION == WS_CAPTION)
        && rc.left <= screen.left && rc.top <= screen.top
        && rc.right >= screen.right && rc.bottom >= screen.bottom
}

fn is_snipping(name: &str) -> bool {
    matches!(name, "screenclippinghost.exe" | "snippingtool.exe" | "screensketch.exe")
}

// Win+Shift+S can leave the previous app in the foreground. The clipping
// surface receives pointer input even when EnumWindows omits its CoreWindow.
#[derive(Default)]
struct SnipProbe {
    checked: Option<Instant>,
    active: bool,
}

thread_local! {
    static SNIP: std::cell::RefCell<SnipProbe> = Default::default();
}

fn snip_surface_active() -> bool {
    SNIP.with(|probe| probe.borrow().active)
}

impl SnipProbe {
    fn active_at(&mut self, pt: POINT, screen: &RECT) -> bool {
        if self.checked.is_some_and(|t| t.elapsed() < Duration::from_millis(40)) {
            return self.active;
        }
        self.checked = Some(Instant::now());
        self.active = unsafe {
            let target = GetAncestor(WindowFromPoint(pt), GA_ROOT);
            let mut pid = 0;
            let mut rect = RECT::default();
            !target.is_null()
                && GetWindowLongW(target, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST != 0
                && GetWindowRect(target, &mut rect) != 0
                && covers_monitor(&rect, screen, false, 0)
                && GetWindowThreadProcessId(target, &mut pid) != 0
                && is_snipping(&process_name(pid))
        };
        self.active
    }
}

pub fn sample_once() -> Option<PointerPayload> {
    unsafe {
        let mut pt = POINT::default();
        if GetCursorPos(&mut pt) == 0 {
            return None;
        }
        let mut buttons = 0;
        for (vk, bit) in [(1, 1), (4, 2), (2, 4)] {
            if GetAsyncKeyState(vk) < 0 {
                buttons |= bit;
            }
        }
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        let fg = GetForegroundWindow();
        let mut pid = 0;
        let mut rc = RECT::default();
        let monitor =
            GetMonitorInfoW(MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST), &mut info) != 0;
        let valid_fg = !fg.is_null()
            && fg != GetShellWindow()
            && fg != GetDesktopWindow()
            && GetWindowThreadProcessId(fg, &mut pid) != 0
            && pid != std::process::id()
            && GetWindowRect(fg, &mut rc) != 0;
        let fg_style = if valid_fg {
            GetWindowLongW(fg, GWL_STYLE) as u32
        } else {
            0
        };
        let zoomed = valid_fg && IsZoomed(fg) != 0;
        if valid_fg && (fg_style & WS_CAPTION != 0 || fg_style & WS_THICKFRAME != 0) {
            // GetWindowRect includes invisible resize borders on Windows 10/11.
            use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
            let mut frame = RECT::default();
            if DwmGetWindowAttribute(
                fg,
                DWMWA_EXTENDED_FRAME_BOUNDS as u32,
                (&mut frame as *mut RECT).cast(),
                std::mem::size_of::<RECT>() as u32,
            ) >= 0 && frame.right > frame.left && frame.bottom > frame.top {
                rc = frame;
            }
        }
        let fullscreen = valid_fg && monitor && IsIconic(fg) == 0
            && IsWindowVisible(fg) != 0
            && covers_monitor(&rc, &info.rcMonitor, zoomed, fg_style);
        let (fullscreen_app, game) = if fullscreen {
            foreground(pid, &info.rcMonitor)
        } else {
            Default::default()
        };
        // Window snip enumerates even click-through HWNDs. Hide ours during
        // selection independently of fullscreen preferences and the allowlist.
        let snipping = (fullscreen && is_snipping(&fullscreen_app))
            || (monitor && SNIP.with(|probe| probe.borrow_mut().active_at(pt, &info.rcMonitor)));
        let fullscreen = fullscreen && !snipping;
        let ledge = if valid_fg
            && !snipping
            && !fullscreen
            && !zoomed
            && IsIconic(fg) == 0
            && fg_style & (WS_CAPTION | WS_VISIBLE) == (WS_CAPTION | WS_VISIBLE)
            && rc.right - rc.left >= 120
            && rc.bottom - rc.top >= 80
        {
            Some([rc.left as f64, rc.right as f64, rc.top as f64, rc.bottom as f64])
        } else {
            None
        };
        let mut cursor = CURSORINFO {
            cbSize: std::mem::size_of::<CURSORINFO>() as u32,
            ..Default::default()
        };
        let known = GetCursorInfo(&mut cursor) != 0 && !cursor.hCursor.is_null();
        let (x, y, width, height) = virtual_screen();
        Some(PointerPayload {
            x: pt.x as f64,
            y: pt.y as f64,
            origin_x: x as f64,
            origin_y: y as f64,
            width: width as f64,
            height: height as f64,
            covered: snipping || (monitor && pt.y >= info.rcMonitor.bottom - 3),
            fullscreen_app,
            game,
            buttons,
            wheel: 0.0,
            fullscreen,
            text_cursor: known && cursor.hCursor == LoadCursorW(null_mut(), IDC_IBEAM),
            busy: known
                && [IDC_WAIT, IDC_APPSTARTING]
                    .iter()
                    .any(|id| cursor.hCursor == LoadCursorW(null_mut(), *id)),
            dpr: 1.0,
            ledge_id: ledge.map(|_| fg as usize),
            ledge,
        })
    }
}

pub fn spawn(app: AppHandle, shared: Arc<BridgeShared>) {
    let handle = app.clone();
    let settings = shared.clone();
    std::thread::spawn(move || listen(handle, settings));
    shared.native_connected.store(true, Ordering::SeqCst);
    thread::spawn(move || {
        let _ = SAMPLER.set(thread::current());
        let mut last: Option<PointerPayload> = None;
        let mut last_change = Instant::now();
        let mut next_check = Instant::now();
        let mut pending_snip = None;
        loop {
            if Instant::now() >= next_check {
                check_overlay_bounds(&app);
                next_check = Instant::now() + Duration::from_millis(500);
            }
            if let Some(mut p) = sample_once() {
                // Bridge the gap between the shortcut and the first hit on
                // the clipping UI. Recover even if Windows cancels launch.
                if SNIP_REQUESTED.swap(false, Ordering::AcqRel) {
                    pending_snip = Some(Instant::now());
                }
                if let Some(start) = pending_snip {
                    if is_snipping(&p.fullscreen_app) || snip_surface_active()
                        || start.elapsed() >= Duration::from_secs(2)
                    {
                        pending_snip = None;
                    } else {
                        p.covered = true;
                    }
                }
                let mut edges = std::mem::take(&mut *EDGES.lock().unwrap());
                if !edges.is_empty() {
                    let mut mask = last.as_ref().map_or(0, |prev| prev.buttons);
                    while let Some(ButtonEdge { bit, down, point }) = edges.pop_front() {
                        if down {
                            mask |= bit;
                        } else {
                            mask &= !bit;
                        }
                        let mut edge = p.clone();
                        edge.buttons = mask;
                        edge.x = point.x as f64;
                        edge.y = point.y as f64;
                        store_and_emit(&app, &shared, edge.clone());
                        last = Some(edge);
                    }
                    p.buttons = mask;
                    last_change = Instant::now();
                }
                let wheel = WHEEL.swap(0, Ordering::Relaxed);
                if wheel != 0 || last.as_ref() != Some(&p) {
                    last_change = Instant::now();
                    last = Some(p.clone());
                    p.wheel = wheel as f64 / 120.0;
                    store_and_emit(&app, &shared, p);
                }
            }
            // Keep polling for foreground/cursor changes even without mouse events.
            if RAW_ACTIVE.load(Ordering::Relaxed)
                && last_change.elapsed() >= Duration::from_millis(250)
            {
                thread::park_timeout(Duration::from_millis(100));
            } else {
                thread::sleep(Duration::from_millis(8));
            }
        }
    });
}

// Windows can move the overlay independently on DPI changes or monitor removal.
fn check_overlay_bounds(app: &AppHandle) {
    let Some(window) = app.get_webview_window("overlay") else {
        return;
    };
    let Ok(hwnd) = window.hwnd() else { return };
    let mut rect = RECT::default();
    let (x, y, w, h) = virtual_screen();
    unsafe {
        if GetWindowRect(hwnd.0, &mut rect) != 0
            && (
                rect.left,
                rect.top,
                rect.right - rect.left,
                rect.bottom - rect.top,
            ) != (x, y, w, h)
        {
            SetWindowPos(
                hwnd.0,
                null_mut(),
                x,
                y,
                w,
                h,
                SWP_NOACTIVATE | SWP_NOZORDER | SWP_ASYNCWINDOWPOS,
            );
        }
    }
}

#[test]
fn fullscreen_and_window_snip_are_distinct() {
    let screen = RECT { left: -1920, top: 0, right: 0, bottom: 1080 };
    let window = RECT { bottom: 1040, ..screen };
    assert!(!covers_monitor(&window, &screen, false, WS_POPUP));
    assert!(!covers_monitor(&screen, &screen, true, WS_CAPTION));
    assert!(covers_monitor(&screen, &screen, false, WS_POPUP));
    for host in ["screenclippinghost.exe", "screensketch.exe", "snippingtool.exe"] {
        assert!(is_snipping(host));
    }
    assert!(!is_snipping("player.exe"));
}

#[test]
fn layered_window_keeps_click_through_after_capture_toggle() {
    unsafe {
        let style = WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW;
        let hwnd = CreateWindowExW(
            style, windows_sys::w!("STATIC"), std::ptr::null(), WS_POPUP,
            0, 0, 1, 1, null_mut(), null_mut(), null_mut(), std::ptr::null(),
        );
        assert!(!hwnd.is_null());
        for exclude in [true, false, true] {
            assert!(sync_overlay(hwnd, false, exclude));
            assert_eq!(GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & style, style);
            assert_eq!(IsWindowVisible(hwnd), 0);
        }
        DestroyWindow(hwnd);
    }
}
