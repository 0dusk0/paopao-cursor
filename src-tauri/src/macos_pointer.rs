use super::*;
use std::ffi::c_void;
use std::ptr::null_mut;
use std::sync::atomic::{AtomicI64, AtomicPtr};
use std::time::{Duration, Instant};

#[repr(C)]
#[derive(Default)]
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
    fn CGMainDisplayID() -> u32;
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

// Only inspect bounds of the frontmost ordinary window on the overlay display.
unsafe fn fullscreen(screen: &Rect) -> bool {
    let list = CGWindowListCopyWindowInfo(1 | 16, 0); // on-screen, exclude desktop
    if list.is_null() {
        return false;
    }
    let mut full = false;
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
        if r.x >= screen.width
            || r.y >= screen.height
            || r.x + r.width <= 0.0
            || r.y + r.height <= 0.0
        {
            continue;
        }
        full = r.x <= 0.0
            && r.y <= 0.0
            && r.x + r.width >= screen.width
            && r.y + r.height >= screen.height;
        break;
    }
    CFRelease(list);
    full
}

thread_local! {
    static FULL: std::cell::Cell<Option<(Instant, bool)>> = const { std::cell::Cell::new(None) };
}

pub fn sample_once() -> Option<PointerPayload> {
    unsafe {
        let ev = CGEventCreate(std::ptr::null());
        if ev.is_null() {
            return None;
        }
        let pt = CGEventGetLocation(ev);
        CFRelease(ev);
        let disp = CGMainDisplayID();
        let screen = CGDisplayBounds(disp);
        let full = FULL.with(|cache| {
            if let Some((time, full)) = cache.get() {
                if time.elapsed() < Duration::from_millis(250) {
                    return full;
                }
            }
            let full = fullscreen(&screen);
            cache.set(Some((Instant::now(), full)));
            full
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
            origin_x: 0.0,
            origin_y: 0.0,
            width: screen.width,
            height: screen.height,
            covered: false,
            buttons,
            wheel: 0.0,
            text_cursor: false,
            fullscreen: full,
            busy: false,
            dpr: 1.0,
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
        // Continuous trackpad events carry points (96 is pointDeltaAxis1).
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

fn listen() {
    unsafe {
        // Session tap, listen only, scroll events only.
        let tap = CGEventTapCreate(1, 0, 1, 1 << SCROLL, scroll, null_mut());
        if tap.is_null() {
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
    std::thread::spawn(listen);
    let handle = app.clone();
    let mut was_down = false;
    spawn_sampler(
        app,
        shared,
        move || {
            // Check the D key only while Option and Shift are the active modifiers.
            let down = unsafe {
                CGEventSourceFlagsState(1) & 0x1e0000 == 0x0a0000 && CGEventSourceKeyState(1, 2)
            };
            if down && !was_down {
                let _ = handle.emit("hotkey", ());
            }
            was_down = down;
            sample_once()
        },
        || WHEEL.swap(0, Ordering::Relaxed) as f64 / 95.0,
    );
}
