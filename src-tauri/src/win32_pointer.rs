use super::*;
use std::ptr::null_mut;
use std::sync::atomic::AtomicI32;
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

// The callback never consumes input or performs IPC on the hook thread.
unsafe extern "system" fn mouse(code: i32, msg: usize, data: isize) -> isize {
    if code == HC_ACTION as i32 && msg == WM_MOUSEWHEEL as usize {
        let delta = ((*(data as *const MSLLHOOKSTRUCT)).mouseData >> 16) as i16;
        WHEEL.fetch_sub(delta as i32, Ordering::Relaxed);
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
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            if msg.message == WM_HOTKEY && msg.wParam == 1 {
                let _ = app.emit("hotkey", ());
            }
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        UnhookWindowsHookEx(hook);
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
        let fullscreen = !fg.is_null()
            && fg != GetShellWindow()
            && fg != GetDesktopWindow()
            && GetWindowThreadProcessId(fg, &mut pid) != 0
            && pid != std::process::id()
            && GetWindowRect(fg, &mut rc) != 0
            && GetMonitorInfoW(MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST), &mut info) != 0
            && rc.left <= info.rcMonitor.left
            && rc.top <= info.rcMonitor.top
            && rc.right >= info.rcMonitor.right
            && rc.bottom >= info.rcMonitor.bottom;
        let mut cursor = CURSORINFO {
            cbSize: std::mem::size_of::<CURSORINFO>() as u32,
            ..Default::default()
        };
        let known = GetCursorInfo(&mut cursor) != 0 && !cursor.hCursor.is_null();
        Some(PointerPayload {
            x: pt.x as f64,
            y: pt.y as f64,
            origin_x: GetSystemMetrics(SM_XVIRTUALSCREEN) as f64,
            origin_y: GetSystemMetrics(SM_YVIRTUALSCREEN) as f64,
            width: GetSystemMetrics(SM_CXVIRTUALSCREEN).max(1) as f64,
            height: GetSystemMetrics(SM_CYVIRTUALSCREEN).max(1) as f64,
            covered: false,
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
    spawn_sampler(app, shared, sample_once, || {
        WHEEL.swap(0, Ordering::Relaxed) as f64 / 120.0
    });
}
