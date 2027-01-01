// Only the signed-in user's own application entry is managed here.
use std::io::{self, ErrorKind};
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use windows_sys::Win32::{
    Foundation::{GetLastError, ERROR_ALREADY_EXISTS, WAIT_OBJECT_0},
    System::Threading::{CreateEventW, SetEvent, WaitForSingleObject, INFINITE},
};
use winreg::{enums::*, RegKey};

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const NAME: &str = "PaopaoCursor";
pub const ARG: &str = "--autostart";

fn command(path: &std::path::Path) -> io::Result<String> {
    let exe = path
        .to_str()
        .ok_or_else(|| io::Error::new(ErrorKind::InvalidInput, "程序路径无效"))?;
    let cmd = format!(r#""{exe}" {ARG}"#);
    if cmd.encode_utf16().count() >= 260 {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            "请将程序移到较短的路径",
        ));
    }
    Ok(cmd)
}

fn update(key: &RegKey, cmd: &str, enabled: Option<bool>) -> io::Result<&'static str> {
    let read = || match key.get_value::<String, _>(NAME) {
        Ok(value) if value == cmd => Ok("enabled"),
        Ok(_) => Ok("moved"),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok("disabled"),
        Err(e) => Err(e),
    };
    match enabled {
        Some(true) => key.set_value(NAME, &cmd)?,
        Some(false) if read()? != "disabled" => key.delete_value(NAME)?,
        _ => {}
    }
    read()
}

pub fn configure(enabled: Option<bool>) -> io::Result<&'static str> {
    let user = RegKey::predef(HKEY_CURRENT_USER);
    let key = if enabled == Some(true) {
        user.create_subkey_with_flags(RUN, KEY_QUERY_VALUE | KEY_SET_VALUE)?
            .0
    } else {
        let access = if enabled.is_some() {
            KEY_QUERY_VALUE | KEY_SET_VALUE
        } else {
            KEY_QUERY_VALUE
        };
        match user.open_subkey_with_flags(RUN, access) {
            Ok(key) => key,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok("disabled"),
            Err(e) => return Err(e),
        }
    };
    update(&key, &command(&std::env::current_exe()?)?, enabled)
}

// One auto-reset event per interactive session. The cursor restoration helper
// dispatches in main before this check and never competes for the UI instance.
pub fn claim(background: bool) -> io::Result<Option<OwnedHandle>> {
    let name: Vec<u16> = r"Local\com.paopao.cursor.OpenDashboard"
        .encode_utf16()
        .chain([0])
        .collect();
    unsafe {
        let raw = CreateEventW(std::ptr::null(), 0, 0, name.as_ptr());
        if raw.is_null() {
            return Err(io::Error::last_os_error());
        }
        let existing = GetLastError() == ERROR_ALREADY_EXISTS;
        let event = OwnedHandle::from_raw_handle(raw);
        if existing {
            if !background && SetEvent(raw) == 0 {
                return Err(io::Error::last_os_error());
            }
            return Ok(None);
        }
        Ok(Some(event))
    }
}

pub fn listen(event: OwnedHandle, app: tauri::AppHandle) {
    std::thread::spawn(move || {
        while unsafe { WaitForSingleObject(event.as_raw_handle(), INFINITE) } == WAIT_OBJECT_0 {
            super::show_dashboard(&app);
        }
    });
}

#[test]
fn startup_round_trip_without_touching_run() {
    let user = RegKey::predef(HKEY_CURRENT_USER);
    let test_key = format!(r"Software\PaopaoCursorTest-{}", std::process::id());
    let key = user.create_subkey(&test_key).unwrap().0;
    let cmd = command(std::path::Path::new(r"C:\我的 应用\Paopao.exe")).unwrap();
    assert_eq!(cmd, r#""C:\我的 应用\Paopao.exe" --autostart"#);
    assert_eq!(update(&key, &cmd, None).unwrap(), "disabled");
    assert_eq!(update(&key, &cmd, Some(true)).unwrap(), "enabled");
    assert_eq!(update(&key, "new path", None).unwrap(), "moved");
    assert_eq!(update(&key, &cmd, Some(false)).unwrap(), "disabled");
    assert_eq!(update(&key, &cmd, Some(false)).unwrap(), "disabled");
    drop(key);
    user.delete_subkey(&test_key).unwrap();
}
