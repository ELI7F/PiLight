fn main() {
    registry();
    tauri_build::build()
}

/// The plugin registry isn't in this repository. Official builds name its folder in `PILIGHT_REGISTRY` (registry.rs) and the
/// file with its keys in `PILIGHT_PLUGIN_KEYS`. Without them, as in any copy built from the public code, PiLight has
/// src/registry_stub.rs instead, and runs only plugins made for the computer it's on.
fn registry() {
    use std::hash::{BuildHasher, Hasher};
    let named = |v: &str| {
        println!("cargo:rerun-if-env-changed={v}");
        std::env::var(v).ok().filter(|p| !p.is_empty())
    };
    let out = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let dir = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let code = named("PILIGHT_REGISTRY").map_or(dir.join("src/registry_stub.rs"), |d| std::path::Path::new(&d).join("registry.rs"));
    assert!(code.is_file(), "PILIGHT_REGISTRY: there's no {}", code.display());
    println!("cargo:rerun-if-changed={}", code.display());
    println!("cargo:rerun-if-changed=build.rs");
    std::fs::write(out.join("registry.rs"), format!("#[path = {:?}]\nmod registry;\n", code.display().to_string())).unwrap();
    let piece = match named("PILIGHT_PLUGIN_KEYS") {
        Some(p) => {
            println!("cargo:rerun-if-changed={p}");
            std::fs::read(&p).unwrap_or_else(|e| panic!("PILIGHT_PLUGIN_KEYS: {p}: {e}"))
        }
        None => Vec::new(),
    };
    // each byte beside what hides it, so the keys aren't lying in the app as they are
    let mut hidden = Vec::with_capacity(piece.len() * 2);
    for b in piece {
        let hide = std::collections::hash_map::RandomState::new().build_hasher().finish() as u8;
        hidden.extend([hide, b ^ hide]);
    }
    std::fs::write(out.join("key_piece.bin"), hidden).unwrap();
}
