//! MOGA's TSX format without a GPU (docs/decisions/tsx-format.md): a file read into the tree live sync carries
//! ([`parse::parse`]), the tree printed back in its one canonical layout ([`tree::print`]), and a file checked. No
//! wgpu, fonts or files, so it builds to wasm32 small: the web version reads and prints TSX with it
//! (`tree`, `print`, `check` below, JSON in and out), in place of oxc-parser's Wasm.

pub mod parse;
pub mod tree;

pub use parse::{TsxError, parse};
pub use tree::{El, Top, Tree, canon_value, print};

/// `tree(text)` as JSON: `{"tree": …}`, or `{"error": {code, message, at}}` for a file that is not the format.
pub fn tree_json(text: &str) -> String {
    match parse(text) {
        Ok(t) => serde_json::json!({ "tree": t }).to_string(),
        Err(e) => serde_json::json!({ "error": e }).to_string(),
    }
}

/// `print(treeJson)`: the file's bytes, or `Err` when the JSON is not a tree. Keys a tree does not have (a copy's
/// `$born`) are ignored.
pub fn print_json(tree: &str) -> Result<String, String> {
    serde_json::from_str::<Tree>(tree)
        .map(|t| print(&t))
        .map_err(|e| format!("not a TSX tree: {e}"))
}

/// `check(text)` as JSON: the reasons the file is not the format, `[]` when it is.
pub fn check_json(text: &str) -> String {
    match parse(text) {
        Ok(_) => "[]".into(),
        Err(e) => serde_json::json!([e]).to_string(),
    }
}

#[cfg(target_arch = "wasm32")]
mod web {
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen]
    pub fn tree(text: &str) -> String {
        super::tree_json(text)
    }

    #[wasm_bindgen]
    pub fn print(tree: &str) -> Result<String, JsError> {
        super::print_json(tree).map_err(|e| JsError::new(&e))
    }

    #[wasm_bindgen]
    pub fn check(text: &str) -> String {
        super::check_json(text)
    }
}
