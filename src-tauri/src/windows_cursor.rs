use std::io::{Read, Write};
use std::process::{Child, Command, Stdio};
use std::ptr::null_mut;
use std::sync::Mutex;
use windows_sys::Win32::{Graphics::Gdi::*, UI::WindowsAndMessaging::*};

const SIDE: i32 = 48;
const BYTES: usize = (SIDE * SIDE * 4) as usize;
static OWNER: Mutex<Option<Child>> = Mutex::new(None);

// The helper owns the saved arrow. Its stdin closes even if the UI process
// crashes, so it can restore the cursor without changing the registry.
pub fn set_arrow(pixels: Option<Vec<u8>>) -> bool {
    let Ok(mut owner) = OWNER.lock() else { return false };
    if let Some(mut old) = owner.take() {
        drop(old.stdin.take());
        let _ = old.wait();
    }
    let Some(data) = pixels else { return false };
    if data.len() != BYTES { return false; }
    let Ok(exe) = std::env::current_exe() else { return false };
    let Ok(mut child) = Command::new(exe)
        .arg("--paopao-cursor-owner")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn() else { return false };
    let mut ack = [0u8];
    if child.stdin.as_mut().unwrap().write_all(&data).is_ok()
        && child.stdout.as_mut().unwrap().read_exact(&mut ack).is_ok()
        && ack == [1]
    {
        *owner = Some(child);
        return true;
    }
    drop(child.stdin.take());
    let _ = child.wait();
    false
}

pub fn own_arrow() {
    let mut pixels = [0u8; BYTES];
    if std::io::stdin().read_exact(&mut pixels).is_err()
        || !pixels.chunks_exact(4).any(|p| p[3] > 128)
    {
        return;
    }
    for p in pixels.chunks_exact_mut(4) {
        p.swap(0, 2);
        let alpha = p[3] as u16;
        for c in &mut p[..3] {
            *c = ((*c as u16 * alpha + 127) / 255) as u8;
        }
    }
    unsafe {
        let arrow = LoadCursorW(null_mut(), IDC_ARROW);
        if arrow.is_null() { return; }
        let saved = CopyIcon(arrow);
        if saved.is_null() { return; }
        let mut bmi = BITMAPINFO::default();
        bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        bmi.bmiHeader.biWidth = SIDE;
        bmi.bmiHeader.biHeight = -SIDE;
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        let mut bits = null_mut();
        let color = CreateDIBSection(null_mut(), &bmi, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
        let mask = CreateBitmap(SIDE, SIDE, 1, 1, [0u8; 384].as_ptr().cast());
        let cursor = if !color.is_null() && !mask.is_null() && !bits.is_null() {
            std::ptr::copy_nonoverlapping(pixels.as_ptr(), bits.cast(), BYTES);
            CreateIconIndirect(&ICONINFO {
                fIcon: 0,
                xHotspot: (SIDE / 2) as u32,
                yHotspot: (SIDE / 2) as u32,
                hbmMask: mask,
                hbmColor: color,
            })
        } else { null_mut() };
        DeleteObject(color);
        DeleteObject(mask);
        if cursor.is_null() || SetSystemCursor(cursor, OCR_NORMAL) == 0 {
            DestroyCursor(saved);
            return;
        }
        let mut output = std::io::stdout();
        if output.write_all(&[1]).and_then(|_| output.flush()).is_ok() {
            let _ = std::io::stdin().read(&mut [0u8]);
        }
        SetSystemCursor(saved, OCR_NORMAL);
    }
}
