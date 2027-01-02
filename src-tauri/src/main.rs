#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "windows")]
    {
        if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--paopao-cursor-owner")) {
            paopao_cursor_lib::windows_cursor::own_arrow();
            return;
        }
        // ANGLE's D3D11 compiler can spend tens of seconds on the SDF shader.
        // Select the backend before WebView2 starts, respecting explicit overrides.
        let args = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
        if !args.contains("--use-angle") && !args.contains("--disable-gpu")
            && !args.contains("--disable-vulkan") && !args.contains("--enable-features=")
            && !args.contains("--disable-features=Vulkan")
        {
            std::env::set_var(
                "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
                format!("{args} --use-angle=vulkan --enable-features=Vulkan"),
            );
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
        paopao_cursor_lib::configure_linux_backend();
    }
    paopao_cursor_lib::run();
}
