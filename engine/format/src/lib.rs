//! MOGA's TSX format without a GPU (docs/decisions/tsx-format.md): a file read into the tree live sync carries
//! ([`parse::parse`]), the tree printed back in its one canonical layout ([`tree::print`]), and a file checked. No
//! wgpu, fonts or files, so it builds to wasm32 small: the web version reads and prints TSX with it
//! (`tree`, `print`, `check` below, JSON in and out), in place of oxc-parser's Wasm.

pub mod parse;
pub mod tree;

pub use parse::{Mark, TsxError, marks, parse};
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

/// `lines(text)` as JSON: `{"lines": [{path, tag, from, to, attrs}]}`, which lines (from 1, both ends written on) write
/// each element of the tree, by its path of ids from the root, in the order a walk depth first meets them, and each
/// attribute's lines by name (the Studio's code panel, docs/decisions/nodes.md TB12); or `{"error": …}` as `tree`.
pub fn lines_json(text: &str) -> String {
    let (tree, marks) = match marks(text) {
        Ok(r) => r,
        Err(e) => return serde_json::json!({ "error": e }).to_string(),
    };
    let starts: Vec<usize> = std::iter::once(0)
        .chain(text.match_indices('\n').map(|(i, _)| i + 1))
        .collect();
    let line = |at: u32| starts.partition_point(|&s| s <= at as usize);
    // an end is just past the last character written: its line is that character's
    let last = |end: u32| line(end.saturating_sub(1));
    let mut out = vec![];
    let mut next = marks.iter();
    fn walk<'a>(
        e: &El,
        path: &mut Vec<String>,
        next: &mut impl Iterator<Item = &'a Mark>,
        out: &mut Vec<serde_json::Value>,
        line: &dyn Fn(u32) -> usize,
        last: &dyn Fn(u32) -> usize,
    ) {
        path.push(e.id.clone());
        if let Some(m) = next.next() {
            let attrs: serde_json::Map<String, serde_json::Value> = m
                .attrs
                .iter()
                .map(|(k, a, b)| (k.clone(), serde_json::json!([line(*a), last(*b)])))
                .collect();
            out.push(serde_json::json!({
                "path": path, "tag": e.tag, "from": line(m.start), "to": last(m.end), "attrs": attrs,
            }));
        }
        for c in &e.children {
            walk(c, path, next, out, line, last);
        }
        path.pop();
    }
    for r in &tree.root {
        walk(r, &mut vec![], &mut next, &mut out, &line, &last);
    }
    serde_json::json!({ "lines": out }).to_string()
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
    pub fn lines(text: &str) -> String {
        super::lines_json(text)
    }

    #[wasm_bindgen]
    pub fn check(text: &str) -> String {
        super::check_json(text)
    }
}

#[cfg(test)]
mod tests {
    use super::lines_json;
    use serde_json::{Value, json};

    #[test]
    fn each_element_has_the_lines_that_write_it() {
        let text = "export default (\n  <Composition id=\"c\" width={10}>\n    <Layer id=\"l\">\n      <Circle\n        id=\"dot\"\n        r={4}\n      />\n    </Layer>\n    {xs.map((x) => (\n      <Rect id=\"r\" w={x} />\n    ))}\n  </Composition>\n);\n";
        let v: Value = serde_json::from_str(&lines_json(text)).unwrap();
        let rows = v["lines"].as_array().unwrap();
        let at = |path: &[&str]| {
            rows.iter()
                .find(|r| r["path"] == json!(path))
                .unwrap()
                .clone()
        };
        assert_eq!(rows.len(), 5);
        assert_eq!(at(&["c"])["from"], 2);
        assert_eq!(at(&["c"])["to"], 12);
        assert_eq!(at(&["c"])["attrs"]["width"], json!([2, 2]));
        assert_eq!(at(&["c", "l", "dot"])["from"], 4);
        assert_eq!(at(&["c", "l", "dot"])["to"], 7);
        assert_eq!(at(&["c", "l", "dot"])["attrs"]["id"], json!([5, 5]));
        assert_eq!(at(&["c", "l", "dot"])["attrs"]["r"], json!([6, 6]));
        assert_eq!(at(&["c", "{map}xs"])["from"], 9);
        assert_eq!(at(&["c", "{map}xs", "r"])["from"], 10);
    }

    #[test]
    fn lines_count_newlines_not_characters_before_them() {
        let text = "// 日本語のコメント\nexport default <Composition id=\"c\">\n  <Note id=\"n\" text=\"✨\" />\n</Composition>;\n";
        let v: Value = serde_json::from_str(&lines_json(text)).unwrap();
        assert_eq!(v["lines"][1]["path"], json!(["c", "n"]));
        assert_eq!(v["lines"][1]["from"], 3);
        assert_eq!(v["lines"][0]["to"], 4);
    }

    #[test]
    fn a_file_that_is_not_the_format_says_why() {
        let v: Value = serde_json::from_str(&lines_json("export default 3;")).unwrap();
        assert_eq!(v["error"]["code"], "no-export");
    }
}
