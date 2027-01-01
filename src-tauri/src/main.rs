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
            if std::env::var_os("HYPRLAND_INSTANCE_SIGNATURE").is_some() {
                std::env::set_var("GDK_BACKEND", "wayland");
            } else if std::env::var_os("DISPLAY").is_some() {
                std::env::set_var("GDK_BACKEND", "x11");
            }
        }
    }
    paopao_cursor_lib::run();
}
