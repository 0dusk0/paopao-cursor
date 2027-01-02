use std::{
    env, fs, io,
    os::{
        linux::net::SocketAddrExt,
        unix::{
            fs::MetadataExt,
            net::{SocketAddr, UnixListener, UnixStream},
        },
    },
    path::Path,
};

pub fn claim(background: bool) -> io::Result<Option<UnixListener>> {
    let uid = fs::metadata("/proc/self")?.uid();
    let address = SocketAddr::from_abstract_name(format!("paopao-cursor-{uid}"))?;
    match UnixListener::bind_addr(&address) {
        Ok(listener) => Ok(Some(listener)),
        Err(err) if err.kind() == io::ErrorKind::AddrInUse => {
            if !background {
                UnixStream::connect_addr(&address)?;
            }
            Ok(None)
        }
        Err(err) => Err(err),
    }
}

pub fn configure(enabled: Option<bool>) -> io::Result<&'static str> {
    let config = env::var_os("XDG_CONFIG_HOME")
        .map(std::path::PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| env::var_os("HOME").map(|p| Path::new(&p).join(".config")))
        .ok_or_else(|| io::Error::other("缺少用户配置目录"))?;
    let exe = env::var_os("APPIMAGE")
        .map(std::path::PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or(env::current_exe()?);
    update(
        &config.join("autostart/paopao-cursor.desktop"),
        &exe,
        enabled,
    )
}

fn update(path: &Path, exe: &Path, enabled: Option<bool>) -> io::Result<&'static str> {
    let name = exe
        .to_str()
        .filter(|s| !s.contains(['\n', '\r']))
        .ok_or_else(|| io::Error::other("启动路径无效"))?;
    let mut escaped = String::new();
    for c in name.chars() {
        if matches!(c, '\\' | '"' | '$' | '`') {
            escaped.push('\\');
        }
        if c == '%' {
            escaped.push('%');
        }
        escaped.push(c);
    }
    let exec = escaped.replace('\\', "\\\\");
    let entry = format!("[Desktop Entry]\nType=Application\nName=Paopao Cursor\nX-Paopao-Autostart=true\nExec=\"{exec}\" --background\n");
    let old = match fs::read_to_string(path) {
        Ok(s) if s.lines().any(|l| l == "X-Paopao-Autostart=true") => Some(s),
        Ok(_) => return Err(io::Error::other("启动项由其他程序管理")),
        Err(e) if e.kind() == io::ErrorKind::NotFound => None,
        Err(e) => return Err(e),
    };
    let status = match old {
        None => "disabled",
        Some(s) if s == entry => "enabled",
        _ => "moved",
    };
    match enabled {
        Some(true) if status != "enabled" => {
            fs::create_dir_all(path.parent().unwrap())?;
            let temp = path.with_extension(format!("{}.tmp", std::process::id()));
            use std::io::Write;
            let mut file = fs::File::create_new(&temp)?;
            if let Err(err) = file
                .write_all(entry.as_bytes())
                .and_then(|_| fs::rename(&temp, path))
            {
                let _ = fs::remove_file(temp);
                return Err(err);
            }
            Ok("enabled")
        }
        Some(false) if status != "disabled" => {
            fs::remove_file(path)?;
            Ok("disabled")
        }
        _ => Ok(status),
    }
}

#[test]
fn xdg_registration() {
    let dir = env::temp_dir().join(format!("paopao-test-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    let path = dir.join("test.desktop");
    let exe = Path::new("/tmp/泡 泡%1");
    assert_eq!(update(&path, exe, None).unwrap(), "disabled");
    assert_eq!(update(&path, exe, Some(true)).unwrap(), "enabled");
    assert!(fs::read_to_string(&path)
        .unwrap()
        .contains("Exec=\"/tmp/泡 泡%%1\" --background"));
    assert_eq!(update(&path, exe, None).unwrap(), "enabled");
    assert_eq!(update(&path, Path::new("/opt/new"), None).unwrap(), "moved");
    assert_eq!(update(&path, exe, Some(false)).unwrap(), "disabled");
    fs::write(&path, "other").unwrap();
    assert!(update(&path, exe, Some(false)).is_err());
    fs::remove_file(path).unwrap();
    fs::remove_dir(dir).unwrap();
}
