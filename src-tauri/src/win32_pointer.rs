use super::*;
use std::ptr::null_mut;
use std::sync::{atomic::AtomicI32, OnceLock};
use std::thread::{self, Thread};
use std::time::{Duration, Instant};
use tauri::Manager;
use windows_sys::Win32::{
    Foundation::{POINT, RECT},
    Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST},
    System::LibraryLoader::GetModuleHandleW,
    UI::{
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, RegisterHotKey, MOD_ALT, MOD_NOREPEAT, MOD_SHIFT,
        },
        WindowsAndMessaging::*,
    },
};

static WHEEL: AtomicI32 = AtomicI32::new(0);

static SAMPLER: OnceLock<Thread> = OnceLock::new();
static HOOK_ACTIVE: AtomicBool = AtomicBool::new(false);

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

unsafe extern "system" fn mouse(code: i32, msg: usize, data: isize) -> isize {
    if code == HC_ACTION as i32 && msg == WM_MOUSEWHEEL as usize {
        let delta = ((*(data as *const MSLLHOOKSTRUCT)).mouseData >> 16) as i16;
        WHEEL.fetch_sub(delta as i32, Ordering::Relaxed);
    }
    // A wake token survives the race between sampling and parking.
    if code == HC_ACTION as i32 {
        if let Some(sampler) = SAMPLER.get() {
            sampler.unpark();
        }
    }
    CallNextHookEx(null_mut(), code, msg, data)
}

fn listen(app: AppHandle) {
    unsafe {
        let registered = RegisterHotKey(
            null_mut(),
            1,
            MOD_ALT | MOD_SHIFT | MOD_NOREPEAT,
            b'D' as u32,
        ) != 0;
        if !registered {
            eprintln!("Pause shortcut: {}", std::io::Error::last_os_error());
        }
        let hook = SetWindowsHookExW(
            WH_MOUSE_LL,
            Some(mouse),
            GetModuleHandleW(std::ptr::null()),
            0,
        );
        if hook.is_null() {
            eprintln!("Mouse wheel hook: {}", std::io::Error::last_os_error());
            if !registered {
                return;
            }
        }
        HOOK_ACTIVE.store(!hook.is_null(), Ordering::Relaxed);
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            if msg.message == WM_HOTKEY && msg.wParam == 1 {
                let _ = app.emit("hotkey", ());
            }
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        HOOK_ACTIVE.store(false, Ordering::Relaxed);
        if !hook.is_null() {
            UnhookWindowsHookEx(hook);
        }
    }
}

fn capture_process(pid: u32) -> bool {
    use windows_sys::Win32::{Foundation::CloseHandle, System::Threading::*};
    if pid == 0 { return false; }
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() { return false; }
        let mut path = [0u16; 1024];
        let mut len = path.len() as u32;
        let ok = QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut len);
        CloseHandle(process);
        if ok == 0 { return false; }
        let path = String::from_utf16_lossy(&path[..len as usize]);
        matches!(path.rsplit('\\').next().unwrap_or("").to_ascii_lowercase().as_str(),
            "screenclippinghost.exe" | "snippingtool.exe" | "screensketch.exe")
    }
}

// Some Windows builds display the snipping surface without activating it.
unsafe extern "system" fn check_capture_window(
    hwnd: windows_sys::Win32::Foundation::HWND,
    result: isize,
) -> i32 {
    use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    if IsWindowVisible(hwnd) == 0 || GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST == 0 {
        return 1;
    }
    let mut pid = 0;
    let mut rect = RECT::default();
    GetWindowThreadProcessId(hwnd, &mut pid);
    if pid == std::process::id() || GetWindowRect(hwnd, &mut rect) == 0
        || rect.right - rect.left < 200 || rect.bottom - rect.top < 100 || !capture_process(pid)
    {
        return 1;
    }
    let mut cloaked = 0u32;
    DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED as u32, (&mut cloaked as *mut u32).cast(), 4);
    if cloaked != 0 { return 1; }
    *(result as *mut bool) = true;
    0
}

fn capture_active(pid: u32) -> bool {
    use std::cell::Cell;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
    thread_local! {
        static FOREGROUND: Cell<(u32, bool)> = const { Cell::new((0, false)) };
        static UNTIL: Cell<Option<Instant>> = const { Cell::new(None) };
        static TOPMOST: Cell<(Instant, bool)> = Cell::new((Instant::now(), false));
    }
    let down = |key: u16| unsafe { GetAsyncKeyState(key as i32) < 0 };
    if down(VK_SNAPSHOT) || ((down(VK_LWIN) || down(VK_RWIN)) && down(VK_SHIFT) && down(VK_S)) {
        UNTIL.set(Some(Instant::now() + Duration::from_millis(1200)));
    }
    if FOREGROUND.get().0 != pid {
        FOREGROUND.set((pid, capture_process(pid)));
    }
    if FOREGROUND.get().1 || UNTIL.get().is_some_and(|end| end > Instant::now()) {
        return true;
    }
    let (next, active) = TOPMOST.get();
    if Instant::now() < next { return active; }
    let mut found = false;
    unsafe { EnumWindows(Some(check_capture_window), (&mut found as *mut bool) as isize); }
    TOPMOST.set((Instant::now() + Duration::from_millis(250), found));
    found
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
        let monitor = GetMonitorInfoW(MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST), &mut info) != 0;
        let fullscreen = !fg.is_null()
            && fg != GetShellWindow()
            && fg != GetDesktopWindow()
            && GetWindowThreadProcessId(fg, &mut pid) != 0
            && pid != std::process::id()
            // Auto-hide leaves only a thin taskbar strip. The invisible resize
            // borders of a maximized window can extend beyond that strip.
            && !(IsZoomed(fg) != 0
                && GetWindowLongW(fg, GWL_STYLE) as u32 & WS_CAPTION == WS_CAPTION)
            && GetWindowRect(fg, &mut rc) != 0
            && monitor
            && rc.left <= info.rcMonitor.left
            && rc.top <= info.rcMonitor.top
            && rc.right >= info.rcMonitor.right
            && rc.bottom >= info.rcMonitor.bottom;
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
            // A secondary display's taskbar can lie inside the virtual desktop.
            covered: capture_active(pid) || (monitor && pt.y >= info.rcMonitor.bottom - 3),
            buttons,
            wheel: 0.0,
            fullscreen,
            text_cursor: known && cursor.hCursor == LoadCursorW(null_mut(), IDC_IBEAM),
            busy: known
                && [IDC_WAIT, IDC_APPSTARTING]
                    .iter()
                    .any(|id| cursor.hCursor == LoadCursorW(null_mut(), *id)),
            dpr: 1.0,
        })
    }
}

pub fn spawn(app: AppHandle, shared: Arc<BridgeShared>) {
    let handle = app.clone();
    std::thread::spawn(move || listen(handle));
    shared.native_connected.store(true, Ordering::SeqCst);
    thread::spawn(move || {
        let _ = SAMPLER.set(thread::current());
        let mut last = None;
        let mut last_change = Instant::now();
        let mut next_check = Instant::now();
        loop {
            if Instant::now() >= next_check {
                check_overlay_bounds(&app);
                next_check = Instant::now() + Duration::from_millis(500);
            }
            if let Some(mut p) = sample_once() {
                let wheel = WHEEL.swap(0, Ordering::Relaxed);
                if wheel != 0 || last.as_ref() != Some(&p) {
                    last_change = Instant::now();
                    last = Some(p.clone());
                    p.wheel = wheel as f64 / 120.0;
                    store_and_emit(&app, &shared, p);
                }
            }
            // Keep polling for foreground/cursor changes even without mouse events.
            if HOOK_ACTIVE.load(Ordering::Relaxed)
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
    let Some(window) = app.get_webview_window("overlay") else { return };
    let Ok(hwnd) = window.hwnd() else { return };
    let mut rect = RECT::default();
    let (x, y, w, h) = virtual_screen();
    unsafe {
        if GetWindowRect(hwnd.0, &mut rect) != 0
            && (rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top) != (x, y, w, h)
        {
            SetWindowPos(hwnd.0, null_mut(), x, y, w, h,
                SWP_NOACTIVATE | SWP_NOZORDER | SWP_ASYNCWINDOWPOS);
        }
    }
}
