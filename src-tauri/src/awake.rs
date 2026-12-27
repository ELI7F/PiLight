//! Keeps the computer from going to sleep by itself while a laser runs a job or a frame. Asleep, it can't stop the
//! laser, and with constant power (M3) the beam stays on with the head still (PiLight#230, 2026-12-27). Closing a
//! laptop's lid or choosing Sleep still works.

use std::collections::HashSet;
use std::sync::mpsc::{channel, Sender};
use std::sync::{LazyLock, Mutex};

/// The connections with a job running.
static RUNNING: Mutex<Option<HashSet<u64>>> = Mutex::new(None);

/// Connection `session` runs a job, or doesn't any more.
pub fn job(session: u64, running: bool) {
    let mut g = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(on) = change(g.get_or_insert_default(), session, running) {
        // tests run jobs too
        if !cfg!(test) {
            let _ = KEEPER.send(on);
        }
    }
}

/// Whether to keep it awake from now on, when that changes.
fn change(set: &mut HashSet<u64>, session: u64, running: bool) -> Option<bool> {
    let was = !set.is_empty();
    if running { set.insert(session) } else { set.remove(&session) };
    (was == set.is_empty()).then_some(!was)
}

/// One thread for all of it: Windows ties the request to the thread that makes it.
static KEEPER: LazyLock<Sender<bool>> = LazyLock::new(|| {
    let (tx, rx) = channel();
    std::thread::spawn(move || {
        let mut held = None;
        for on in rx {
            drop(held.take());
            if on {
                held = Some(Held::new());
            }
        }
    });
    tx
});

#[cfg(target_os = "windows")]
struct Held;
#[cfg(target_os = "windows")]
impl Held {
    fn new() -> Held {
        use windows_sys::Win32::System::Power::*;
        // the screen too: on battery, many laptops sleep soon after it goes dark whatever a program asks
        unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED) };
        Held
    }
}
#[cfg(target_os = "windows")]
impl Drop for Held {
    fn drop(&mut self) {
        use windows_sys::Win32::System::Power::*;
        unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
    }
}

/// The system's own program for it, which ends with PiLight however that ends.
#[cfg(not(target_os = "windows"))]
struct Held(Option<std::process::Child>);
#[cfg(not(target_os = "windows"))]
impl Held {
    fn new() -> Held {
        use std::process::{Command, Stdio};
        let mut c;
        if cfg!(target_os = "macos") {
            c = Command::new("/usr/bin/caffeinate");
            c.args(["-i", "-w", &std::process::id().to_string()]);
        } else {
            // `cat` ends when PiLight's end of the pipe closes
            c = Command::new("systemd-inhibit");
            c.args(["--what=idle:sleep", "--who=PiLight", "--why=A laser is running", "--mode=block", "cat"]);
        }
        Held(c.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().ok())
    }
}
#[cfg(not(target_os = "windows"))]
impl Drop for Held {
    fn drop(&mut self) {
        if let Some(mut c) = self.0.take() {
            drop(c.stdin.take());
            if cfg!(target_os = "macos") {
                let _ = c.kill();
            }
            let _ = c.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn awake_from_the_first_job_to_the_last() {
        let mut s = HashSet::new();
        assert_eq!(change(&mut s, 1, false), None);
        assert_eq!(change(&mut s, 1, true), Some(true));
        assert_eq!(change(&mut s, 1, true), None);
        assert_eq!(change(&mut s, 2, true), None);
        assert_eq!(change(&mut s, 1, false), None, "the other laser still runs");
        assert_eq!(change(&mut s, 2, false), Some(false));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_mac_is_told() {
        let mut h = Held::new();
        let c = h.0.as_mut().expect("caffeinate starts");
        std::thread::sleep(std::time::Duration::from_millis(100));
        assert!(c.try_wait().unwrap().is_none(), "it stays while the job runs");
    }
}
