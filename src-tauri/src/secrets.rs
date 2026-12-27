//! Passwords typed in plugins' panels, for devices on the network that want one. They're kept in the computer's own password
//! store (Keychain, Credential Manager, or the desktop's on Linux), never in PiLight's files, and a plugin never gets
//! to see them (nor the key of the user's AI service, kept here too for ai.rs): plugin_net.rs adds them to its requests, to the device the user agreed to (src/lib/plugins/host.ts).
use base64::Engine;
use std::collections::HashMap;
use std::sync::Mutex;

/// Those used since PiLight started, so the store isn't asked for every request; and, where there's no store, all there are.
static USED: Mutex<Option<HashMap<(String, String), String>>> = Mutex::new(None);
fn used<T>(f: impl FnOnce(&mut HashMap<(String, String), String>) -> T) -> T {
    f(USED.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new))
}
const MOST: usize = 500;

/// `app`: this app's identifier, so a build under another name has its own
fn entry(app: &str, plugin: &str, field: &str) -> Result<keyring::Entry, keyring::Error> {
    // "ai" isn't a plugin: the keys of the services the user connected (ai.rs), by server
    let of = if plugin == "ai" { "assistant" } else { "plugins" };
    keyring::Entry::new(&format!("{app}.{of}"), &format!("{plugin}/{field}"))
}

/// Keep a password, or forget it (empty). False: this computer couldn't store it, so it's only there until PiLight quits.
pub(crate) fn put(app: &str, plugin: &str, field: &str, text: &str) -> Result<bool, String> {
    if text.len() > MOST || text.chars().any(char::is_control) {
        return Err("That's too long, or has characters a password can't have.".into());
    }
    let key = (plugin.to_string(), field.to_string());
    let e = entry(app, plugin, field);
    if text.is_empty() {
        used(|m| m.remove(&key));
        let _ = e.and_then(|e| e.delete_credential());
        return Ok(true);
    }
    used(|m| m.insert(key, text.to_string()));
    let kept = e.and_then(|e| {
        e.set_password(text).inspect_err(|_| {
            // not the old one, the next time
            let _ = e.delete_credential();
        })
    });
    Ok(kept.is_ok())
}
pub(crate) fn get(app: &str, plugin: &str, field: &str) -> Result<String, String> {
    let key = (plugin.to_string(), field.to_string());
    if let Some(p) = used(|m| m.get(&key).cloned()) {
        return Ok(p);
    }
    let p = entry(app, plugin, field).and_then(|e| e.get_password()).map_err(|_| "The password couldn't be read. Type it again in the plugin's panel.".to_string())?;
    used(|m| m.insert(key, p.clone()));
    Ok(p)
}

/// As `get`, but tells "none kept" (None) from "the store won't say". For PiLight's own key (the registry's).
#[allow(dead_code)] // not in a build without the registry
pub(crate) fn look(app: &str, plugin: &str, field: &str) -> Result<Option<String>, String> {
    let key = (plugin.to_string(), field.to_string());
    if let Some(p) = used(|m| m.get(&key).cloned()) {
        return Ok(Some(p));
    }
    match entry(app, plugin, field).and_then(|e| e.get_password()) {
        Ok(p) => {
            used(|m| m.insert(key, p.clone()));
            Ok(Some(p))
        }
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// How a request takes the password (src/lib/plugins/network.ts checks it)
#[derive(serde::Deserialize)]
pub struct Auth {
    /// the panel's field it was typed in
    password: String,
    /// "basic", "bearer" or "header"
    #[serde(rename = "type")]
    kind: String,
    user: String,
    header: String,
}
impl Auth {
    /// The header with the password in it
    pub fn header(&self, app: &str, plugin: &str) -> Result<(String, String), String> {
        self.with(&get(app, plugin, &self.password)?)
    }
    fn with(&self, password: &str) -> Result<(String, String), String> {
        if self.kind == "basic" {
            return Ok(("Authorization".into(), format!("Basic {}", base64::engine::general_purpose::STANDARD.encode(format!("{}:{password}", self.user)))));
        }
        if !password.bytes().all(|b| (0x20..0x7f).contains(&b)) {
            return Err("The password has letters that can't be sent this way.".into());
        }
        Ok(if self.kind == "bearer" { ("Authorization".into(), format!("Bearer {password}")) } else { (self.header.clone(), password.to_string()) })
    }
}

#[tauri::command]
pub async fn plugin_password(app: tauri::AppHandle, plugin: String, field: String, text: String) -> Result<bool, String> {
    let id = app.config().identifier.clone();
    tauri::async_runtime::spawn_blocking(move || put(&id, &plugin, &field, &text)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_password_goes_in_its_header() {
        let a = |kind: &str| Auth { password: "key".into(), kind: kind.into(), user: "admin".into(), header: "X-Api-Key".into() };
        let h = |kind: &str, p: &str| a(kind).with(p).map(|(k, v)| format!("{k}: {v}"));
        assert_eq!(h("basic", "pass:wörd").unwrap(), "Authorization: Basic YWRtaW46cGFzczp3w7ZyZA==");
        assert_eq!(h("bearer", "abc").unwrap(), "Authorization: Bearer abc");
        assert_eq!(h("header", "abc").unwrap(), "X-Api-Key: abc");
        assert!(h("header", "wörd").is_err() && h("bearer", "a\r\nX: y").is_err());
    }

    /// With this computer's own store: `cargo test -p pilight secrets -- --ignored`. Leaves nothing behind.
    #[test]
    #[ignore = "uses the computer's password store"]
    fn the_computer_keeps_it() {
        let app = "com.stevemakeseverything.pilight.selftest";
        assert_eq!(put(app, "a.b", "key", "s3cret ü"), Ok(true));
        used(|m| m.clear()); // as after a restart
        assert_eq!(get(app, "a.b", "key").as_deref(), Ok("s3cret ü"));
        assert!(get(app, "a.b", "other").is_err() && get(app, "a.c", "key").is_err());
        assert_eq!(put(app, "a.b", "key", ""), Ok(true));
        used(|m| m.clear());
        assert!(get(app, "a.b", "key").is_err());
    }
}
