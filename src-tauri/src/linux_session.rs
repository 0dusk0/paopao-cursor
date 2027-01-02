// GTK's display and the compositor providing global input can differ on XWayland.
use std::env;
use std::sync::OnceLock;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Desktop {
    Hyprland,
    Gnome,
    Plasma,
    Other,
}

#[derive(Clone, Copy, Debug)]
pub struct Session {
    pub desktop: Desktop,
    pub wayland: bool,
    pub native: bool,
}

fn present(key: &str) -> bool {
    env::var_os(key).is_some_and(|s| !s.is_empty())
}

fn classify(name: &str, signature: bool) -> Desktop {
    let name = name.to_ascii_lowercase();
    if name.contains("hyprland") {
        Desktop::Hyprland
    } else if name.contains("gnome") {
        Desktop::Gnome
    } else if name.contains("kde") || name.contains("plasma") {
        Desktop::Plasma
    } else if signature {
        Desktop::Hyprland
    } else {
        Desktop::Other
    }
}

fn detect() -> Session {
    let desktop = [
        "XDG_CURRENT_DESKTOP",
        "XDG_SESSION_DESKTOP",
        "DESKTOP_SESSION",
    ]
    .into_iter()
    .filter_map(|k| env::var(k).ok())
    .map(|name| classify(&name, false))
    .find(|d| *d != Desktop::Other)
    .unwrap_or_else(|| classify("", present("HYPRLAND_INSTANCE_SIGNATURE")));
    let wayland = (present("WAYLAND_DISPLAY") || present("WAYLAND_SOCKET"))
        && !env::var("XDG_SESSION_TYPE").is_ok_and(|s| s.eq_ignore_ascii_case("x11"));
    Session {
        desktop,
        wayland,
        native: false,
    }
}

impl Session {
    fn preference(self, x11: bool) -> &'static str {
        if !self.wayland {
            "x11"
        } else if !x11 {
            "wayland"
        } else if self.desktop == Desktop::Hyprland {
            "wayland,x11"
        } else {
            "x11,wayland"
        }
    }

    pub fn hyprland(self) -> bool {
        self.native && self.desktop == Desktop::Hyprland
    }
    pub fn shell_bridge(self) -> bool {
        self.wayland
            && matches!(
                self.desktop,
                Desktop::Gnome | Desktop::Plasma | Desktop::Other
            )
    }
}

pub fn configure() {
    if !present("GDK_BACKEND")
        && (present("DISPLAY") || present("WAYLAND_DISPLAY") || present("WAYLAND_SOCKET"))
    {
        env::set_var("GDK_BACKEND", detect().preference(present("DISPLAY")));
    }
}

static SESSION: OnceLock<Session> = OnceLock::new();

pub fn current() -> Session {
    // First called from setup on the GTK main thread, before spawning samplers.
    use gdk::prelude::*;
    *SESSION.get_or_init(|| {
        let mut session = detect();
        session.native = gdk::Display::default().is_some_and(|d| d.backend().is_wayland());
        session.wayland |= session.native;
        session
    })
}

#[test]
fn desktop_and_backend_selection() {
    use Desktop::*;
    assert_eq!(classify("ubuntu:GNOME", true), Gnome);
    assert_eq!(classify("plasmawayland", false), Plasma);
    assert_eq!(classify("KDE", false), Plasma);
    assert_eq!(classify("", true), Hyprland);
    for desktop in [Gnome, Plasma, Hyprland, Other] {
        let mut s = Session {
            desktop,
            wayland: false,
            native: false,
        };
        assert_eq!(s.preference(true), "x11");
        assert!(!s.shell_bridge());
        s.wayland = true;
        assert_eq!(s.preference(false), "wayland");
        assert_eq!(
            s.preference(true),
            if desktop == Hyprland {
                "wayland,x11"
            } else {
                "x11,wayland"
            }
        );
        assert!(!s.hyprland());
        s.native = true;
        assert_eq!(s.hyprland(), desktop == Hyprland);
    }
}
