//! This computer's ID, for loading a plugin file while it's written or tested: the file names the computers it's for
//! (`computers` in its plugin.json, src/lib/plugins/manifest.ts). It's made from the ID the system gives the computer, which
//! can't be worked back from it, so it stays the same when PiLight is installed again. PiLight sends it nowhere.

/// Twelve letters and digits, none easily taken for another, such as 7K3F-9QXA-2MWD
fn short(of: &str) -> String {
    const LETTERS: &[u8; 32] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    let d = ring::digest::digest(&ring::digest::SHA256, format!("PiLight plugin computer\0{}", of.trim().to_lowercase()).as_bytes());
    let s: Vec<u8> = d.as_ref()[..12].iter().map(|b| LETTERS[(b & 31) as usize]).collect();
    s.chunks(4).map(|c| String::from_utf8_lossy(c).into_owned()).collect::<Vec<_>>().join("-")
}

#[cfg(target_os = "macos")]
fn system_id() -> Option<String> {
    #[repr(C)]
    struct Wait {
        seconds: i64,
        nanoseconds: i64,
    }
    extern "C" {
        fn gethostuuid(id: *mut u8, wait: *const Wait) -> i32;
    }
    let mut id = [0u8; 16];
    // SAFETY: it writes the 16 bytes of a uuid_t, and only reads the wait
    let ok = unsafe { gethostuuid(id.as_mut_ptr(), &Wait { seconds: 2, nanoseconds: 0 }) } == 0;
    ok.then(|| id.iter().map(|b| format!("{b:02x}")).collect())
}

#[cfg(target_os = "windows")]
fn system_id() -> Option<String> {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (key, name) = (wide("SOFTWARE\\Microsoft\\Cryptography"), wide("MachineGuid"));
    let mut text = [0u16; 128];
    let mut bytes = std::mem::size_of_val(&text) as u32;
    // SAFETY: both names end in 0, and `bytes` is the size of `text`
    let r = unsafe { RegGetValueW(HKEY_LOCAL_MACHINE, key.as_ptr(), name.as_ptr(), RRF_RT_REG_SZ, std::ptr::null_mut(), text.as_mut_ptr().cast(), &mut bytes) };
    (r == 0).then(|| text.iter().take_while(|c| **c != 0).filter_map(|c| char::from_u32(u32::from(*c))).collect())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn system_id() -> Option<String> {
    ["/etc/machine-id", "/var/lib/dbus/machine-id"].iter().find_map(|p| std::fs::read_to_string(p).ok())
}

#[tauri::command]
pub fn plugin_computer() -> Result<String, String> {
    system_id().filter(|id| id.trim().len() >= 16).map(|id| short(&id)).ok_or_else(|| "This computer's ID couldn't be read.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_computer_keeps_its_id() {
        let id = plugin_computer().unwrap();
        println!("{id}");
        assert_eq!(id, plugin_computer().unwrap());
        assert!(id.len() == 14 && id.split('-').all(|p| p.len() == 4 && p.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())), "{id}");
        assert_ne!(short("0123456789abcdef0123"), short("0123456789abcdef0124"));
        assert_eq!(short("0123456789ABCDEF0123\n"), short("0123456789abcdef0123"));
    }
}
