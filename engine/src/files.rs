//! The files seam (docs/decisions/web.md, sections 6 and 9): the one place the engine reads a file itself. Natively
//! the disk, by path (the decoders that open by path take one too). On the web the engine reads nothing: what it
//! draws from is asked of its host (the `wants` a draw answers, `open`) and handed in (`picture`, `frame`, `file`,
//! `font`), which the host reads from OPFS or over the network.

use std::path::{Path, PathBuf};

/// A file's bytes.
#[cfg(not(target_arch = "wasm32"))]
pub fn read(path: &Path) -> Result<Vec<u8>, String> {
    std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))
}

/// A file's text.
#[cfg(not(target_arch = "wasm32"))]
pub fn read_to_string(path: &Path) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))
}

/// The entries of a folder, sorted.
#[cfg(not(target_arch = "wasm32"))]
pub fn list(dir: &Path) -> Result<Vec<PathBuf>, String> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir)
        .map_err(|e| format!("{}: {e}", dir.display()))?
        .flatten()
        .map(|d| d.path())
        .collect();
    v.sort();
    Ok(v)
}

/// When a file was last written and how long it is, which tell one written since from one that stands. None when it
/// cannot be told.
#[cfg(not(target_arch = "wasm32"))]
pub fn written(path: &Path) -> Option<Written> {
    let m = std::fs::metadata(path).ok()?;
    Some((m.modified().ok()?, m.len()))
}

#[cfg(target_arch = "wasm32")]
pub fn written(_: &Path) -> Option<Written> {
    None
}

/// What [`written`] answers.
pub type Written = (std::time::SystemTime, u64);

#[cfg(target_arch = "wasm32")]
fn asked(path: &Path) -> String {
    format!(
        "{}: the engine reads no file on the web; its host hands it in",
        path.display()
    )
}

#[cfg(target_arch = "wasm32")]
pub fn read(path: &Path) -> Result<Vec<u8>, String> {
    Err(asked(path))
}

#[cfg(target_arch = "wasm32")]
pub fn read_to_string(path: &Path) -> Result<String, String> {
    Err(asked(path))
}

#[cfg(target_arch = "wasm32")]
pub fn list(dir: &Path) -> Result<Vec<PathBuf>, String> {
    Err(asked(dir))
}
