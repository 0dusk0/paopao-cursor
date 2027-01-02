#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Shortcut {
    pub mods: u32,
    pub key: u8,
}

impl Default for Shortcut {
    fn default() -> Self {
        Self { mods: 5, key: b'D' }
    }
}

impl Shortcut {
    pub fn parse(text: &str) -> Option<Self> {
        let mut parts = text.split('+');
        let key = parts.next_back()?.as_bytes();
        if key.len() != 1 || !key[0].is_ascii_alphanumeric() {
            return None;
        }
        let mut mods = 0;
        for name in parts {
            let bit = match name {
                "Alt" => 1,
                "Ctrl" => 2,
                "Shift" => 4,
                "Super" => 8,
                _ => return None,
            };
            if mods & bit != 0 {
                return None;
            }
            mods |= bit;
        }
        (mods & 11 != 0).then_some(Self {
            mods,
            key: key[0].to_ascii_uppercase(),
        })
    }
}

#[test]
fn parses_modified_shortcuts_only() {
    assert_eq!(Shortcut::parse("Alt+Shift+D"), Some(Shortcut::default()));
    assert_eq!(
        Shortcut::parse("Ctrl+Shift+P"),
        Some(Shortcut { mods: 6, key: b'P' })
    );
    for bad in ["", "D", "Shift+D", "Ctrl+Ctrl+X", "Ctrl+Delete", "Alt+;"] {
        assert!(Shortcut::parse(bad).is_none());
    }
}
