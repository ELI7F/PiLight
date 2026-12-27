//! Stands in for PiLight's plugin registry, which isn't open source: official builds have the real one in its place
//! (build.rs, `PILIGHT_REGISTRY`). Everything else about plugins is here: a build without the registry has no Browse,
//! can't open the plugins that come from it, and runs the ones made for this computer (computer_id.rs).

type R<T> = Result<T, String>;
const NONE: &str = "This PiLight was built without the plugin registry. Get PiLight at pilight.app.";

pub fn set_app(_id: &str) {}

#[tauri::command]
pub fn plugin_has_list() -> bool {
    false
}
#[tauri::command]
pub fn plugin_list() -> R<()> {
    Err(NONE.into())
}
#[tauri::command]
pub fn plugin_fetch() -> R<()> {
    Err(NONE.into())
}
#[tauri::command]
pub fn plugin_open() -> R<()> {
    Err(NONE.into())
}
#[tauri::command]
pub fn plugin_answer() -> R<()> {
    Err(NONE.into())
}
