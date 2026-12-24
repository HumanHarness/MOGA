//! MOGA's TSX format without a GPU (docs/decisions/tsx-format.md, docs/decisions/web.md#tsx): a file read into the
//! tree live sync carries ([`parse::parse`]), the tree printed back in its one canonical layout ([`tree::print`]), a
//! file checked, and (feature `compile`, on by default) compiled to a [`format::Comp`] and sampled at any time into a
//! [`scene::Frame`]. No wgpu, fonts or files: moga-gpu paints what this compiles, and re-exports these modules under
//! their old paths (`moga_gpu::format`, `crate::scene`…). The TypeScript side runs it as Wasm (`tree`, `print`,
//! `check` below, JSON in and out, and with `compile` also `compile` and `at`; scripts/format-wasm.ts builds both: the
//! web's without `compile`, to stay small, and Node's with it).

pub mod captions;
pub mod light;
pub mod parse;
pub mod sound_effects;
pub mod tree;

#[cfg(feature = "compile")]
pub mod boxes;
#[cfg(feature = "compile")]
pub mod eval;
#[cfg(feature = "compile")]
pub mod format;
#[cfg(feature = "compile")]
pub mod html_page;
#[cfg(feature = "compile")]
pub mod morph;
#[cfg(feature = "ocio")]
pub mod ocio;
#[cfg(feature = "compile")]
pub mod outside;
#[cfg(feature = "compile")]
pub mod paint;
#[cfg(feature = "compile")]
pub mod scene;
#[cfg(feature = "compile")]
pub mod shader;
#[cfg(feature = "compile")]
pub mod sounds;
#[cfg(feature = "compile")]
pub mod summary;
#[cfg(feature = "compile")]
pub mod taper;
pub mod time;

/// A source colour with sRGB-encoded channels premultiplied by alpha.
#[cfg(feature = "compile")]
pub type Rgba = [f32; 4];

/// Where an element's own box lands: its place (x, y, rotate, scale, anchor) as one transform, for a box w × h.
#[cfg(feature = "compile")]
pub fn placed(p: &scene::Place, w: f64, h: f64) -> kurbo::Affine {
    use kurbo::Affine;
    let ax = p.anchor_x.unwrap_or(w / 2.0);
    let ay = p.anchor_y.unwrap_or(h / 2.0);
    Affine::translate((p.x, p.y))
        * Affine::rotate(p.rotate.to_radians())
        * Affine::scale_non_uniform(p.scale * p.scale_x, p.scale * p.scale_y)
        * Affine::translate((-ax, -ay))
}

/// A CSS colour (`#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`, names), sRGB-encoded and premultiplied, as a
/// browser composites it. None for `transparent` and anything that is not a colour.
#[cfg(feature = "compile")]
pub fn color(css: &str) -> Option<Rgba> {
    let c = color::parse_color(css.trim()).ok()?;
    let [r, g, b, a] = c.to_alpha_color::<color::Srgb>().components;
    if a <= 0.0 {
        return None;
    }
    Some([r * a, g * a, b * a, a])
}

pub use parse::{Mark, TsxError, marks, parse};
pub use tree::{El, Top, Tree, canon_value, print};

/// `tree(text)` as JSON: `{"tree": …}`, or `{"error": {code, message, at}}` for a file that is not the format.
pub fn tree_json(text: &str) -> String {
    // serialized straight, never through `serde_json::Value`: a value's object sorts its keys (no `preserve_order`
    // here), and an element's attributes are in the order written
    #[derive(serde::Serialize)]
    #[serde(rename_all = "lowercase")]
    enum Read {
        Tree(Tree),
        Error(TsxError),
    }
    let read = match parse(text) {
        Ok(t) => Read::Tree(t),
        Err(e) => Read::Error(e),
    };
    serde_json::to_string(&read).expect("a tree serializes")
}

/// `print(treeJson)`: the file's bytes, or `Err` when the JSON is not a tree. Keys a tree does not have (a copy's
/// `$born`) are ignored.
pub fn print_json(tree: &str) -> Result<String, String> {
    serde_json::from_str::<Tree>(tree)
        .map(|t| print(&t))
        .map_err(|e| format!("not a TSX tree: {e}"))
}

/// `lines(text)` as JSON: `{"lines": [{path, tag, from, to, bytes, attrs}]}`, which lines (from 1, both ends written on) write
/// each element of the tree, by its path of ids from the root, in the order a walk depth first meets them, and each
/// attribute's lines by name. The half-open UTF-8 byte span distinguishes siblings on one line. Returns `{"error": …}` as `tree`.
pub fn lines_json(text: &str) -> String {
    detailed_lines(text, &[])
}

fn detailed_lines(text: &str, focused: &[u32]) -> String {
    let (tree, marks) = match parse::read(text, focused) {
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
        focused: &[u32],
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
            let mut row = serde_json::json!({
                "path": path, "tag": e.tag, "from": line(m.start), "to": last(m.end),
                "bytes": [m.start, m.end], "attrs": attrs,
            });
            if focused.binary_search(&(out.len() as u32)).is_ok() {
                row["attrBytes"] = serde_json::json!(m.attrs);
                row["keys"] = serde_json::json!(m.keys);
            }
            out.push(row);
        }
        for c in &e.children {
            walk(c, path, next, focused, out, line, last);
        }
        path.pop();
    }
    for r in &tree.root {
        walk(r, &mut vec![], &mut next, focused, &mut out, &line, &last);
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

/// `compile(entry, filesJson)` as JSON: the composition at `entry` compiled with the files it imports (`files`, by
/// path) in `lang` (`format::compile_in`), as [`summary::Summary`].
#[cfg(feature = "compile")]
pub fn compile_json(entry: &str, files: &str, lang: Option<&str>) -> Result<String, String> {
    let files: std::collections::HashMap<String, String> = serde_json::from_str(files)
        .map_err(|e| format!("files are an object of texts by path: {e}"))?;
    let out = format::compile_in(entry, lang, &|p| files.get(p).cloned());
    serde_json::to_string(&summary::summary(&out)).map_err(|e| e.to_string())
}

/// `at(entry, filesJson, timesJson)` as JSON: for each time (seconds), every element drawn then and where
/// ([`summary::at`]); `{"diagnostics": …}` when the composition does not compile.
#[cfg(feature = "compile")]
pub fn at_json(
    entry: &str,
    files: &str,
    times: &str,
    lang: Option<&str>,
) -> Result<String, String> {
    let files: std::collections::HashMap<String, String> = serde_json::from_str(files)
        .map_err(|e| format!("files are an object of texts by path: {e}"))?;
    let times: Vec<f64> =
        serde_json::from_str(times).map_err(|e| format!("times are a list of seconds: {e}"))?;
    let out = format::compile_in(entry, lang, &|p| files.get(p).cloned());
    let Some(c) = &out.comp else {
        return Ok(serde_json::json!({ "diagnostics": out.diagnostics }).to_string());
    };
    let frames: Vec<_> = times.iter().map(|t| summary::at(c, *t)).collect();
    Ok(serde_json::json!({ "frames": frames }).to_string())
}

/// `props(entry, filesJson, id, t)` as JSON: element `id`'s attributes as the compiler read them, with their values at
/// composition time `t` ([`summary::props`]); `null` when there is no such element, `{"diagnostics": …}` when the
/// composition does not compile.
#[cfg(feature = "compile")]
pub fn props_json(entry: &str, files: &str, id: &str, t: f64) -> Result<String, String> {
    let files: std::collections::HashMap<String, String> = serde_json::from_str(files)
        .map_err(|e| format!("files are an object of texts by path: {e}"))?;
    let out = format::compile_files(entry, &|p| files.get(p).cloned());
    let Some(c) = &out.comp else {
        return Ok(serde_json::json!({ "diagnostics": out.diagnostics }).to_string());
    };
    serde_json::to_string(&summary::props(c, id, t)).map_err(|e| e.to_string())
}

#[cfg(all(target_arch = "wasm32", feature = "wasm"))]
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
    pub fn lines(text: &str, focused: Option<Vec<u32>>) -> String {
        super::detailed_lines(text, focused.as_deref().unwrap_or_default())
    }

    #[wasm_bindgen]
    pub fn check(text: &str) -> String {
        super::check_json(text)
    }

    /// A subtitle file's cues (super::captions::read) as JSON; a file it cannot read is the JsError's message.
    #[wasm_bindgen]
    pub fn captions_read(bytes: &[u8], ext: &str) -> Result<String, JsError> {
        super::captions::read_json(bytes, ext).map_err(|e| JsError::new(&e))
    }

    /// Cues (`[{ start, end, text, speaker? }]`) written as a subtitle file, `srt` or `vtt`.
    #[wasm_bindgen]
    pub fn captions_write(lines: &str, format: &str) -> Result<String, JsError> {
        super::captions::write_json(lines, format).map_err(|e| JsError::new(&e))
    }

    // A colour configuration (src/ocio/): its bundle as the paths, each file's length and their bytes one after
    // another. A failure is a JSON error (`{ code, message, path?, space? }`) as the message of the JsError.
    #[cfg(feature = "ocio")]
    #[wasm_bindgen]
    pub fn ocio_wants(config: &str) -> Result<String, JsError> {
        super::ocio::json::wants(config).map_err(|e| JsError::new(&e))
    }

    #[cfg(feature = "ocio")]
    #[wasm_bindgen]
    pub fn ocio_inspect(
        config: &str,
        paths: Vec<String>,
        lengths: Vec<u32>,
        data: &[u8],
    ) -> Result<String, JsError> {
        let b = super::ocio::json::bundle(config, &paths, &lengths, data)
            .map_err(|e| JsError::new(&e))?;
        super::ocio::json::inspect(&b).map_err(|e| JsError::new(&e))
    }

    /// The working space named, or every space as a working-space choice (`name` empty).
    #[cfg(feature = "ocio")]
    #[wasm_bindgen]
    pub fn ocio_working(
        config: &str,
        paths: Vec<String>,
        lengths: Vec<u32>,
        data: &[u8],
        name: &str,
    ) -> Result<String, JsError> {
        let b = super::ocio::json::bundle(config, &paths, &lengths, data)
            .map_err(|e| JsError::new(&e))?;
        super::ocio::json::working(&b, (!name.is_empty()).then_some(name))
            .map_err(|e| JsError::new(&e))
    }

    /// A file recorded in `space` read into the working space `working`, with the look its stills are drawn with.
    #[cfg(feature = "ocio")]
    #[wasm_bindgen]
    pub fn ocio_input(
        config: &str,
        paths: Vec<String>,
        lengths: Vec<u32>,
        data: &[u8],
        space: &str,
        working: &str,
        size: u32,
    ) -> Result<String, JsError> {
        let b = super::ocio::json::bundle(config, &paths, &lengths, data)
            .map_err(|e| JsError::new(&e))?;
        super::ocio::json::input(&b, space, working, size as usize).map_err(|e| JsError::new(&e))
    }

    #[cfg(feature = "ocio")]
    #[wasm_bindgen]
    #[allow(clippy::too_many_arguments)]
    pub fn ocio_convert(
        config: &str,
        paths: Vec<String>,
        lengths: Vec<u32>,
        data: &[u8],
        from: &str,
        to: &str,
        pixels: &[f32],
        alpha: &str,
    ) -> Result<String, JsError> {
        let b = super::ocio::json::bundle(config, &paths, &lengths, data)
            .map_err(|e| JsError::new(&e))?;
        super::ocio::json::convert(&b, from, to, pixels, alpha).map_err(|e| JsError::new(&e))
    }

    #[cfg(feature = "ocio")]
    #[wasm_bindgen]
    pub fn ocio_views(
        config: &str,
        paths: Vec<String>,
        lengths: Vec<u32>,
        data: &[u8],
        from: &str,
    ) -> Result<String, JsError> {
        let b = super::ocio::json::bundle(config, &paths, &lengths, data)
            .map_err(|e| JsError::new(&e))?;
        super::ocio::json::views(&b, from).map_err(|e| JsError::new(&e))
    }

    #[cfg(feature = "ocio")]
    #[wasm_bindgen]
    #[allow(clippy::too_many_arguments)]
    pub fn ocio_view_convert(
        config: &str,
        paths: Vec<String>,
        lengths: Vec<u32>,
        data: &[u8],
        from: &str,
        display: &str,
        view: &str,
        pixels: &[f32],
        alpha: &str,
    ) -> Result<String, JsError> {
        let b = super::ocio::json::bundle(config, &paths, &lengths, data)
            .map_err(|e| JsError::new(&e))?;
        super::ocio::json::view_convert(&b, from, display, view, pixels, alpha)
            .map_err(|e| JsError::new(&e))
    }

    #[cfg(feature = "compile")]
    #[wasm_bindgen]
    pub fn node_attributes(tag: &str) -> String {
        super::format::node_attributes(tag)
    }

    /// The effects a sound may hold, each with its values' names, ranges, units and defaults.
    #[wasm_bindgen]
    pub fn sound_effects() -> String {
        serde_json::to_string(super::sound_effects::KINDS).unwrap_or_default()
    }

    #[cfg(feature = "compile")]
    #[wasm_bindgen]
    pub fn compile(entry: &str, files: &str, lang: Option<String>) -> Result<String, JsError> {
        super::compile_json(entry, files, lang.as_deref()).map_err(|e| JsError::new(&e))
    }

    #[cfg(feature = "compile")]
    #[wasm_bindgen]
    pub fn cameras(entry: &str, files: &str, frame: u32) -> Result<String, JsError> {
        let files: std::collections::HashMap<String, String> =
            serde_json::from_str(files).map_err(|e| JsError::new(&e.to_string()))?;
        let out = super::format::compile_files(entry, &|p| files.get(p).cloned());
        let Some(c) = &out.comp else {
            return Err(JsError::new(
                &serde_json::json!(out.diagnostics).to_string(),
            ));
        };
        serde_json::to_string(&c.cameras(frame.into())).map_err(|e| JsError::new(&e.to_string()))
    }

    #[cfg(feature = "compile")]
    #[wasm_bindgen]
    pub fn at(
        entry: &str,
        files: &str,
        times: &str,
        lang: Option<String>,
    ) -> Result<String, JsError> {
        super::at_json(entry, files, times, lang.as_deref()).map_err(|e| JsError::new(&e))
    }

    #[cfg(feature = "compile")]
    #[wasm_bindgen]
    pub fn control_tracks(entry: &str, files: &str, source: &str) -> Result<String, JsError> {
        let files: std::collections::HashMap<String, String> = serde_json::from_str(files)?;
        let out = super::format::compile_files(entry, &|p| files.get(p).cloned());
        out.control_tracks(source)
            .map(|v| v.to_string())
            .map_err(|e| JsError::new(&e))
    }

    #[cfg(feature = "compile")]
    #[wasm_bindgen]
    pub fn expression_tracks(entry: &str, files: &str, targets: &str) -> Result<String, JsError> {
        let files: std::collections::HashMap<String, String> = serde_json::from_str(files)?;
        let targets: Vec<(String, String)> = serde_json::from_str(targets)?;
        let out = super::format::compile_files(entry, &|p| files.get(p).cloned());
        out.expression_tracks(&targets)
            .map(|v| v.to_string())
            .map_err(|e| JsError::new(&e))
    }

    #[cfg(feature = "compile")]
    #[wasm_bindgen]
    pub fn baked_tracks(entry: &str, files: &str, targets: &str) -> Result<String, JsError> {
        let files: std::collections::HashMap<String, String> = serde_json::from_str(files)?;
        let targets: Vec<(String, String)> = serde_json::from_str(targets)?;
        let out = super::format::compile_files(entry, &|p| files.get(p).cloned());
        let tracks = out.baked_tracks(&targets).map_err(|e| JsError::new(&e))?;
        Ok(serde_json::to_string(&tracks)?)
    }

    #[cfg(feature = "compile")]
    #[wasm_bindgen]
    pub fn props(entry: &str, files: &str, id: &str, t: f64) -> Result<String, JsError> {
        super::props_json(entry, files, id, t).map_err(|e| JsError::new(&e))
    }
}

#[cfg(test)]
mod read_order {
    #[test]
    fn a_trees_attributes_keep_the_order_written() {
        let json = super::tree_json(
            "export default (\n  <Composition id=\"c\" width={1} height={1} fps={1} duration={1}>\n    <Rect id=\"r\" w={1} fill=\"#fff\" h={2} />\n  </Composition>\n);\n",
        );
        let (w, fill, h) = (
            json.find("\"w\"").unwrap(),
            json.find("\"fill\"").unwrap(),
            json.find("\"h\"").unwrap(),
        );
        assert!(json.starts_with("{\"tree\":"), "{json}");
        assert!(w < fill && fill < h, "{json}");
    }
}

#[cfg(test)]
mod tests {
    use super::{detailed_lines, lines_json};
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
    fn only_selected_rows_return_original_attribute_and_key_bytes() {
        let text = r#"export default <Composition id="film"><Text id="a" text="画" /><Text id="b" x={[{at:-1,value:2},{at:0,value:4,spring:{bounce:0.1}}]} /></Composition>"#;
        let result: Value = serde_json::from_str(&detailed_lines(text, &[2])).unwrap();
        assert!(result["lines"][1].get("attrBytes").is_none());
        let row = &result["lines"][2];
        let source =
            |s: &Value| &text[s[1].as_u64().unwrap() as usize..s[2].as_u64().unwrap() as usize];
        assert_eq!(source(&row["attrBytes"][0]), r#"id="b""#);
        let keys = &row["keys"][0][1];
        assert_eq!(keys[0][0], -1.);
        assert_eq!(source(&keys[1]), "{at:0,value:4,spring:{bounce:0.1}}");
    }

    #[test]
    fn selected_frame_keys_keep_their_source_and_report_local_seconds() {
        let text = r#"export default <Composition id="c" fps={24}><Rect id="r" x={[{at:0,value:1},{at:"12f",value:2}]} /></Composition>"#;
        let result: Value = serde_json::from_str(&detailed_lines(text, &[1])).unwrap();
        let key = &result["lines"][1]["keys"][0][1][1];
        assert_eq!(key[0], 0.5);
        let span = key[1].as_u64().unwrap() as usize..key[2].as_u64().unwrap() as usize;
        assert_eq!(&text[span], r#"{at:"12f",value:2}"#);
    }

    #[test]
    fn lines_count_newlines_not_characters_before_them() {
        let text = "// 日本語のコメント\nexport default <Composition id=\"c\">\n  <Note id=\"n\" text=\"✨\" />\n</Composition>;\n";
        let v: Value = serde_json::from_str(&lines_json(text)).unwrap();
        assert_eq!(v["lines"][1]["path"], json!(["c", "n"]));
        assert_eq!(v["lines"][1]["from"], 3);
        assert_eq!(v["lines"][0]["to"], 4);
        let bytes = &v["lines"][1]["bytes"];
        let start = bytes[0].as_u64().unwrap() as usize;
        let end = bytes[1].as_u64().unwrap() as usize;
        assert_eq!(&text[start..end], r#"<Note id="n" text="✨" />"#);
    }

    #[test]
    fn a_file_that_is_not_the_format_says_why() {
        let v: Value = serde_json::from_str(&lines_json("export default 3;")).unwrap();
        assert_eq!(v["error"]["code"], "no-export");
    }
}
