use std::time::Duration;
use tokio::sync::watch;

#[derive(Clone, Default)]
pub struct Desired {
    pub hide: bool,
    pub hotkey: String,
    pub ready: bool,
    pub generation: u64,
}

impl Desired {
    pub fn connected(&mut self, ready: bool) {
        self.ready = ready;
        self.generation += 1;
    }
}

#[derive(Default)]
struct Applied {
    generation: u64,
    hide: Option<bool>,
    hotkey: Option<String>,
}

impl Applied {
    fn pending(&mut self, desired: &Desired) -> (bool, bool) {
        if self.generation != desired.generation {
            *self = Self {
                generation: desired.generation,
                ..Self::default()
            };
        }
        (
            desired.ready && self.hide != Some(desired.hide),
            desired.ready && self.hotkey.as_ref() != Some(&desired.hotkey),
        )
    }
}

// One writer keeps Hide/Hotkey calls ordered. watch retains requests made before Ready.
pub async fn sync(conn: zbus::Connection, mut rx: watch::Receiver<Desired>) {
    let mut applied = Applied::default();
    loop {
        let target = rx.borrow_and_update().clone();
        let (hide, key) = applied.pending(&target);
        if hide {
            if conn
                .call_method(
                    Some("org.gnome.Shell"),
                    "/com/paopao",
                    Some("com.paopao.cursor"),
                    "Hide",
                    &(target.hide,),
                )
                .await
                .is_ok()
            {
                applied.hide = Some(target.hide);
            } else {
                applied.hide = None;
            }
        }
        if key {
            let result = conn
                .call_method(
                    Some("org.gnome.Shell"),
                    "/com/paopao",
                    Some("com.paopao.cursor"),
                    "Hotkey",
                    &(target.hotkey.as_str(),),
                )
                .await;
            let ok = result
                .ok()
                .and_then(|r| r.body().deserialize::<bool>().ok())
                .unwrap_or(false);
            applied.hotkey = ok.then(|| target.hotkey.clone());
        }
        if applied.pending(&target) != (false, false) {
            match tokio::time::timeout(Duration::from_secs(2), rx.changed()).await {
                Ok(Err(_)) => break,
                _ => continue,
            }
        }
        if rx.changed().await.is_err() {
            break;
        }
    }
}

#[test]
fn replay_only_unconfirmed_changes_and_resync_on_reconnect() {
    let mut state = Desired {
        hide: true,
        hotkey: "Alt+Shift+D".into(),
        ..Desired::default()
    };
    let mut sent = Applied::default();
    assert_eq!(sent.pending(&state), (false, false));
    state.connected(true);
    assert_eq!(sent.pending(&state), (true, true));
    sent.hide = Some(true);
    assert_eq!(sent.pending(&state), (false, true));
    sent.hotkey = Some(state.hotkey.clone());
    assert_eq!(sent.pending(&state), (false, false));
    state.hide = false;
    assert_eq!(sent.pending(&state), (true, false));
    state.connected(false);
    assert_eq!(sent.pending(&state), (false, false));
    state.connected(true);
    assert_eq!(sent.pending(&state), (true, true));
}

// This test starts its own bus. Never claim org.gnome.Shell on the user's session.
#[cfg(test)]
mod integration {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::process::{Command, Stdio};
    use tokio::sync::mpsc;

    struct Shell(mpsc::UnboundedSender<String>);

    #[zbus::interface(name = "com.paopao.cursor")]
    impl Shell {
        fn hide(&self, hide: bool) {
            self.0.send(hide.to_string()).unwrap();
        }
        fn hotkey(&self, key: &str) -> bool {
            self.0.send(key.into()).unwrap();
            true
        }
    }

    #[test]
    fn startup_restore_and_reconnect_over_private_bus() {
        let mut bus = Command::new("dbus-daemon")
            .args(["--session", "--nofork", "--print-address=1"])
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let addr = BufReader::new(bus.stdout.take().unwrap())
            .lines()
            .next()
            .unwrap()
            .unwrap();
        let result = tauri::async_runtime::block_on(async {
            tokio::time::timeout(Duration::from_secs(5), async {
                let (tx, mut events) = mpsc::unbounded_channel();
                let _shell = zbus::connection::Builder::address(addr.as_str())
                    .unwrap()
                    .name("org.gnome.Shell")
                    .unwrap()
                    .serve_at("/com/paopao", Shell(tx))
                    .unwrap()
                    .build()
                    .await
                    .unwrap();
                let client = zbus::connection::Builder::address(addr.as_str())
                    .unwrap()
                    .build()
                    .await
                    .unwrap();
                let desired = watch::Sender::<Desired>::default();
                desired.send_modify(|d| {
                    d.hide = true;
                    d.hotkey = "Alt+Shift+D".into();
                });
                let worker = tauri::async_runtime::spawn(sync(client, desired.subscribe()));
                desired.send_modify(|d| d.connected(true));
                assert_eq!(events.recv().await.unwrap(), "true");
                assert_eq!(events.recv().await.unwrap(), "Alt+Shift+D");
                desired.send_modify(|d| d.hide = false);
                assert_eq!(events.recv().await.unwrap(), "false");
                desired.send_modify(|d| d.connected(false));
                desired.send_modify(|d| d.connected(true));
                assert_eq!(events.recv().await.unwrap(), "false");
                assert_eq!(events.recv().await.unwrap(), "Alt+Shift+D");
                drop(desired);
                worker.await.unwrap();
            })
            .await
        });
        let _ = bus.kill();
        let _ = bus.wait();
        result.unwrap();
    }
}
