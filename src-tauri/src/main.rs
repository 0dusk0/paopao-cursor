#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    {
        if std::path::Path::new("/proc/driver/nvidia/version").exists()
            && std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none()
        {
            unsafe {
                std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
            }
        }
        if std::env::var_os("GDK_BACKEND").is_none()
            && std::env::var_os("WAYLAND_DISPLAY").is_some()
        {
            let has_x11 = std::env::var_os("DISPLAY").is_some()
                || std::fs::read_dir("/tmp/.X11-unix")
                    .map(|mut d| d.next().is_some())
                    .unwrap_or(false);
            if has_x11 {
                if std::env::var_os("DISPLAY").is_none() {
                    if let Ok(entries) = std::fs::read_dir("/tmp/.X11-unix") {
                        for entry in entries.flatten() {
                            if let Some(name) = entry.file_name().to_str() {
                                if let Some(num) = name.strip_prefix('X') {
                                    unsafe {
                                        std::env::set_var("DISPLAY", format!(":{num}"));
                                    }
                                    break;
                                }
                            }
                        }
                    }
                }
                unsafe {
                    std::env::set_var("GDK_BACKEND", "x11");
                }
            }
        }
    }
    paopao_cursor_lib::run();
}
