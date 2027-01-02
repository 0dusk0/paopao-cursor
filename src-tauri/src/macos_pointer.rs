use super::*;
use std::ffi::c_void;
use std::ptr::null_mut;
use std::sync::atomic::{AtomicI64, AtomicPtr};
use std::time::{Duration, Instant};

#[repr(C)]
#[derive(Default, Clone, Copy, PartialEq)]
struct Rect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}
type CFRef = *const c_void;

#[repr(C)]
struct CGPoint {
    x: f64,
    y: f64,
}

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGEventTapCreate(
        tap: u32,
        place: u32,
        options: u32,
        mask: u64,
        callback: unsafe extern "C" fn(*mut c_void, u32, *mut c_void, *mut c_void) -> *mut c_void,
        context: *mut c_void,
    ) -> *mut c_void;
    fn CGEventTapEnable(tap: *mut c_void, enable: bool);
    fn CGEventGetIntegerValueField(event: *mut c_void, field: u32) -> i64;
    fn CGEventCreate(source: *const c_void) -> *const c_void;
    fn CGEventGetLocation(event: *const c_void) -> CGPoint;
    fn CGEventSourceButtonState(state_id: i32, button: u32) -> bool;
    fn CGGetActiveDisplayList(max: u32, displays: *mut u32, count: *mut u32) -> i32;
    fn CGDisplayBounds(display: u32) -> Rect;
    fn CGEventSourceFlagsState(state: i32) -> u64;
    fn CGEventSourceKeyState(state: i32, code: u16) -> bool;
    fn CGWindowListCopyWindowInfo(options: u32, relative: u32) -> CFRef;
    fn CGRectMakeWithDictionaryRepresentation(dict: CFRef, bounds: *mut Rect) -> bool;
    static kCGWindowLayer: CFRef;
    static kCGWindowBounds: CFRef;
    static kCGWindowOwnerPID: CFRef;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    static kCFRunLoopCommonModes: *const c_void;
    fn CFMachPortCreateRunLoopSource(
        allocator: *const c_void,
        tap: *mut c_void,
        order: isize,
    ) -> *mut c_void;
    fn CFRunLoopGetCurrent() -> *mut c_void;
    fn CFRunLoopAddSource(run_loop: *mut c_void, source: *mut c_void, mode: *const c_void);
    fn CFRunLoopRun();
    fn CFArrayGetCount(array: CFRef) -> isize;
    fn CFArrayGetValueAtIndex(array: CFRef, index: isize) -> CFRef;
    fn CFDictionaryGetValue(dict: CFRef, key: CFRef) -> CFRef;
    fn CFNumberGetValue(number: CFRef, kind: isize, value: *mut i32) -> bool;
    fn CFRelease(cf: *const c_void);
}

unsafe fn window_state(screen: &Rect) -> (bool, Option<[f64; 4]>) {
    let list = CGWindowListCopyWindowInfo(1 | 16, 0);
    if list.is_null() {
        return (false, None);
    }
    let mut full = false;
    let mut ledge = None;
    for i in 0..CFArrayGetCount(list) {
        let window = CFArrayGetValueAtIndex(list, i);
        let number = |key| {
            let n = CFDictionaryGetValue(window, key);
            let mut value = 0;
            (!n.is_null() && CFNumberGetValue(n, 3, &mut value)).then_some(value)
        };
        if number(kCGWindowLayer) != Some(0)
            || number(kCGWindowOwnerPID) == Some(std::process::id() as i32)
        {
            continue;
        }
        let bounds = CFDictionaryGetValue(window, kCGWindowBounds);
        let mut r = Rect::default();
        if bounds.is_null() || !CGRectMakeWithDictionaryRepresentation(bounds, &mut r) {
            continue;
        }
        if r.x >= screen.x + screen.width
            || r.y >= screen.y + screen.height
            || r.x + r.width <= screen.x
            || r.y + r.height <= screen.y
        {
            continue;
        }
        full = r.x <= screen.x
            && r.y <= screen.y
            && r.x + r.width >= screen.x + screen.width
            && r.y + r.height >= screen.y + screen.height;
        if !full
            && r.width >= 120.0
            && r.height >= 80.0
            && (r.y > screen.y + 20.0 || r.width < screen.width - 10.0)
        {
            ledge = Some([r.x, r.x + r.width, r.y, r.y + r.height]);
        }
        break;
    }
    CFRelease(list);
    (full, ledge)
}

thread_local! {
    static FULL: std::cell::Cell<Option<(Instant, Rect, bool, Option<[f64; 4]>)>> = const { std::cell::Cell::new(None) };
}

fn displays() -> Vec<Rect> {
    unsafe {
        let mut count = 0;
        if CGGetActiveDisplayList(0, null_mut(), &mut count) != 0 || count == 0 {
            return vec![];
        }
        let mut ids = vec![0; count as usize];
        if CGGetActiveDisplayList(count, ids.as_mut_ptr(), &mut count) != 0 {
            return vec![];
        }
        ids.into_iter()
            .take(count as usize)
            .map(|id| CGDisplayBounds(id))
            .collect()
    }
}

fn bounds(screens: &[Rect]) -> Option<Rect> {
    screens.iter().copied().reduce(|a, b| {
        let x = a.x.min(b.x);
        let y = a.y.min(b.y);
        Rect {
            x,
            y,
            width: (a.x + a.width).max(b.x + b.width) - x,
            height: (a.y + a.height).max(b.y + b.height) - y,
        }
    })
}

pub fn setup(overlay: &tauri::WebviewWindow) {
    if let Some(r) = bounds(&displays()) {
        crate::resize_macos(overlay, r.x, r.y, r.width, r.height);
    }
}

pub fn sample_once() -> Option<PointerPayload> {
    sample(&displays())
}

fn sample(screens: &[Rect]) -> Option<PointerPayload> {
    let desktop = bounds(screens)?;
    unsafe {
        let ev = CGEventCreate(std::ptr::null());
        if ev.is_null() {
            return None;
        }
        let pt = CGEventGetLocation(ev);
        CFRelease(ev);
        let screen = screens.iter().find(|r| {
            pt.x >= r.x && pt.x < r.x + r.width && pt.y >= r.y && pt.y < r.y + r.height
        })?;
        let (full, ledge) = FULL.with(|cache| {
            if let Some((time, previous, full, ledge)) = cache.get() {
                if previous == *screen && time.elapsed() < Duration::from_millis(250) {
                    return (full, ledge);
                }
            }
            let (full, ledge) = window_state(screen);
            cache.set(Some((Instant::now(), *screen, full, ledge)));
            (full, ledge)
        });
        let mut buttons = 0u32;
        if CGEventSourceButtonState(1, 0) {
            buttons |= 1;
        }
        if CGEventSourceButtonState(1, 2) {
            buttons |= 2;
        }
        if CGEventSourceButtonState(1, 1) {
            buttons |= 4;
        }
        Some(PointerPayload {
            x: pt.x,
            y: pt.y,
            origin_x: desktop.x,
            origin_y: desktop.y,
            width: desktop.width,
            height: desktop.height,
            covered: false,
            buttons,
            wheel: 0.0,
            text_cursor: false,
            fullscreen: full,
            busy: false,
            dpr: 1.0,
            ledge,
        })
    }
}

static WHEEL: AtomicI64 = AtomicI64::new(0);
static TAP: AtomicPtr<c_void> = AtomicPtr::new(null_mut());
const SCROLL: u32 = 22;

unsafe extern "C" fn scroll(
    _: *mut c_void,
    kind: u32,
    event: *mut c_void,
    _: *mut c_void,
) -> *mut c_void {
    if kind == SCROLL && !event.is_null() {
        let delta = if CGEventGetIntegerValueField(event, 88) != 0 {
            CGEventGetIntegerValueField(event, 96)
        } else {
            CGEventGetIntegerValueField(event, 11) * 95
        };
        WHEEL.fetch_sub(delta, Ordering::Relaxed);
    } else if kind == u32::MAX - 1 {
        CGEventTapEnable(TAP.load(Ordering::Acquire), true);
    }
    event
}

fn listen(app: AppHandle, shared: Arc<BridgeShared>) {
    unsafe {
        let tap = CGEventTapCreate(1, 0, 1, 1 << SCROLL, scroll, null_mut());
        if tap.is_null() {
            shared.missing_input.store(true, Ordering::Release);
            let _ = app.emit("bridge_status", true);
            eprintln!("Scroll event tap unavailable. Check Input Monitoring permission.");
            return;
        }
        let source = CFMachPortCreateRunLoopSource(null_mut(), tap, 0);
        if !source.is_null() {
            TAP.store(tap, Ordering::Release);
            CFRunLoopAddSource(CFRunLoopGetCurrent(), source, kCFRunLoopCommonModes);
            CGEventTapEnable(tap, true);
            CFRunLoopRun();
            CFRelease(source);
        }
        CFRelease(tap);
    }
}

pub fn spawn(app: AppHandle, shared: Arc<BridgeShared>) {
    use tauri::Manager;
    let tap_app = app.clone();
    let tap_shared = shared.clone();
    std::thread::spawn(move || listen(tap_app, tap_shared));
    let mut screens = Vec::new();
    let mut next_check = Instant::now();
    let settings = shared.clone();
    let handle = app.clone();
    let mut was_down = false;
    spawn_sampler(
        app,
        shared,
        move || {
            if Instant::now() >= next_check {
                next_check = Instant::now() + Duration::from_millis(500);
                let current = displays();
                if current != screens && !current.is_empty() {
                    screens = current;
                    if let (Some(win), Some(r)) =
                        (handle.get_webview_window("overlay"), bounds(&screens))
                    {
                        crate::resize_macos(&win, r.x, r.y, r.width, r.height);
                    }
                }
            }
            let key = *settings.shortcut.lock().unwrap();
            let code = match key.key {
                b'A'..=b'Z' => [
                    0, 11, 8, 2, 14, 3, 5, 4, 34, 38, 40, 37, 46, 45, 31, 35, 12, 15, 1, 17, 32, 9,
                    13, 7, 16, 6,
                ][(key.key - b'A') as usize],
                b'0'..=b'9' => [29, 18, 19, 20, 21, 23, 22, 26, 28, 25][(key.key - b'0') as usize],
                _ => u16::MAX,
            };
            let mut mask = 0;
            for (bit, flag) in [(1, 0x80000), (2, 0x40000), (4, 0x20000), (8, 0x100000)] {
                if key.mods & bit != 0 {
                    mask |= flag;
                }
            }
            let down = unsafe {
                CGEventSourceFlagsState(1) & 0x1e0000 == mask && CGEventSourceKeyState(1, code)
            };
            if down && !was_down {
                let _ = handle.emit("hotkey", ());
            }
            was_down = down;
            sample(&screens)
        },
        || WHEEL.swap(0, Ordering::Relaxed) as f64 / 95.0,
    );
}
