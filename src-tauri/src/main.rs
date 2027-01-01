#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "windows")]
    {
        if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--paopao-cursor-owner")) {
            paopao_cursor_lib::windows_cursor::own_arrow();
            return;
        }
        // Select ANGLE before either WebView2 environment is created. The
        // D3D11 compiler can take minutes to inline the SDF shader.
        let key = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";
        let args = std::env::var(key).unwrap_or_default();
        if !args.contains("--use-angle") {
            std::env::set_var(key, format!("{args} --use-angle=vulkan"));
        }
    }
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
