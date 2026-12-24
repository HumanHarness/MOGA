//! The faces the stage loads, found by the engine itself: the stylesheets `runtime/stage.html` links (fontsource's
//! Roboto, Noto Sans SC, Noto Serif, JetBrains Mono, Google Sans Flex in m3e.css, Noto Color Emoji in emoji.css), each
//! `@font-face` with its family, weight, style and unicode-range. Only the subsets a set of characters needs are read,
//! as the stage preloads only the glyphs a document uses (runtime/fonts-load.ts). Native only: a browser page hands its
//! faces over (web.rs).

use std::path::{Path, PathBuf};

use base64::Engine as _;

use crate::{FaceInfo, Painter};

/// Look up the shaped glyph, not just the tables on the face. A colour face can
/// also have ordinary outlines, spaces and glyphs stored in a different format.
pub(crate) fn unsupported_colour(data: &[u8], index: u32, glyph: u32) -> Option<&'static str> {
    use skrifa::bitmap::{BitmapFormat, BitmapStrikes};
    use skrifa::raw::TableProvider;
    let font = skrifa::FontRef::from_index(data, index).ok()?;
    let id = skrifa::GlyphId::new(glyph);
    if font.svg().is_ok_and(|svg| svg.glyph_data(id).is_some()) {
        return Some("OpenType-SVG");
    }
    let strikes = BitmapStrikes::with_format(&font, BitmapFormat::Cbdt)?;
    strikes
        .iter()
        .any(|strike| strike.get(id).is_some())
        .then_some("CBDT")
}

impl Painter {
    /// Check what actually registered, including system families when device fonts are enabled.
    pub fn has_fonts(&mut self) -> bool {
        self.fonts.collection.family_names().next().is_some()
    }
}

/// One `@font-face`: where its bytes are, and how the stage names it.
#[derive(Debug, Clone)]
pub struct Face {
    pub family: String,
    pub weight: Option<f32>,
    pub italic: bool,
    pub ranges: Vec<(u32, u32)>,
    source: Source,
}

#[derive(Debug, Clone)]
enum Source {
    File(PathBuf),
    Data(String),
}

/// The stylesheets the stage links, in its order. `runtime` is the runtime folder.
pub fn stage_sheets(runtime: &Path) -> Result<Vec<PathBuf>, String> {
    let html = crate::files::read_to_string(&runtime.join("stage.html"))?;
    Ok(links(&html).iter().map(|href| runtime.join(href)).collect())
}

/// Every face the stage's stylesheets declare, in the order the stage links them. `runtime` is the runtime folder.
pub fn stage_faces(runtime: &Path) -> Result<Vec<Face>, String> {
    let mut faces = vec![];
    for sheet in stage_sheets(runtime)? {
        let Ok(css) = crate::files::read_to_string(&sheet) else {
            continue;
        };
        let dir = sheet.parent().unwrap_or(runtime).to_path_buf();
        faces.extend(parse(&css, &dir));
    }
    Ok(faces)
}

/// The faces the engine's component packs ship (`engine/library/<pack>/fonts.css`, each `@font-face` a file beside it
/// or base64), which a component names by family (`font="IU Saira"`). `runtime` is the runtime folder.
pub fn library_faces(runtime: &Path) -> Vec<Face> {
    let root = runtime.join("../engine/library");
    let Ok(packs) = crate::files::list(&root) else {
        return vec![];
    };
    packs
        .iter()
        .filter_map(|dir| {
            Some(parse(
                &crate::files::read_to_string(&dir.join("fonts.css")).ok()?,
                dir,
            ))
        })
        .flatten()
        .collect()
}

/// A project's own faces (`fonts/fonts.css` in its folder, each `@font-face` a file of its `fonts/`: ops/project-fonts.ts
/// writes them), which a text names by family. None when it has no such sheet.
pub fn project_faces(project: &Path) -> Vec<Face> {
    let dir = project.join("fonts");
    crate::files::read_to_string(&dir.join("fonts.css"))
        .map(|css| parse(&css, &dir))
        .unwrap_or_default()
}

/// Registers with `painter` the faces that cover any of `chars` (a face with no unicode-range always). Answers how many.
pub fn add_used(painter: &mut Painter, faces: &[Face], chars: &str) -> Result<usize, String> {
    let used: Vec<u32> = {
        let mut v: Vec<u32> = chars.chars().map(u32::from).collect();
        v.sort_unstable();
        v.dedup();
        v
    };
    let mut n = 0;
    for f in faces {
        if !f.ranges.is_empty()
            && !used
                .iter()
                .any(|c| f.ranges.iter().any(|(a, b)| a <= c && c <= b))
        {
            continue;
        }
        let bytes = match &f.source {
            Source::File(p) => crate::files::read(p)?,
            Source::Data(b64) => base64::engine::general_purpose::STANDARD
                .decode(b64)
                .map_err(|e| format!("{}: {e}", f.family))?,
        };
        painter.add_font(
            &bytes,
            FaceInfo {
                family: Some(&f.family),
                ranges: &f.ranges,
                weight: f.weight,
                italic: f.italic,
            },
        )?;
        n += 1;
    }
    Ok(n)
}

fn links(html: &str) -> Vec<String> {
    let mut out = vec![];
    let mut rest = html;
    while let Some(i) = rest.find("<link rel=\"stylesheet\" href=\"") {
        rest = &rest[i + 29..];
        if let Some(end) = rest.find('"') {
            if rest[..end].ends_with(".css") {
                out.push(rest[..end].to_owned());
            }
            rest = &rest[end..];
        }
    }
    out
}

fn parse(css: &str, dir: &Path) -> Vec<Face> {
    let mut faces = vec![];
    let mut rest = css;
    while let Some(i) = rest.find("@font-face") {
        rest = &rest[i..];
        let (Some(open), Some(close)) = (rest.find('{'), rest.find('}')) else {
            break;
        };
        let block = &rest[open + 1..close];
        rest = &rest[close + 1..];
        let decl = |name: &str| {
            block.split(';').find_map(|d| {
                let (k, v) = d.split_once(':')?;
                (k.trim() == name).then(|| v.trim().to_owned())
            })
        };
        let Some(family) =
            decl("font-family").map(|f| f.trim_matches(|c| c == '\'' || c == '"').to_owned())
        else {
            continue;
        };
        let source = if let Some(i) = block.find("base64,") {
            let data = &block[i + 7..];
            Source::Data(
                data[..data.find(')').unwrap_or(data.len())]
                    .trim_matches(|c| c == '\'' || c == '"')
                    .to_owned(),
            )
        } else if let Some(i) = block.find("url(") {
            let url = &block[i + 4..];
            let url =
                url[..url.find(')').unwrap_or(url.len())].trim_matches(|c| c == '\'' || c == '"');
            // the stage's sheets also list WOFF (and older) files beside each WOFF2: the faces the engine reads
            let ext = url.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
            if !matches!(ext.as_str(), "woff2" | "ttf" | "otf") {
                continue;
            }
            Source::File(dir.join(url))
        } else {
            continue;
        };
        let weights: Vec<f32> = decl("font-weight")
            .unwrap_or_else(|| "400".into())
            .split_whitespace()
            .filter_map(|w| w.parse().ok())
            .collect();
        faces.push(Face {
            family,
            weight: (weights.len() == 1).then(|| weights[0]),
            italic: decl("font-style").is_some_and(|s| s == "italic"),
            ranges: decl("unicode-range")
                .map(|r| unicode_ranges(&r))
                .unwrap_or_default(),
            source,
        });
    }
    faces
}

/// A face a stylesheet declares, as a page that fetches its own files reads it (the engine's preview in a web view):
/// its `url(…)` as written (relative to the stylesheet), or its bytes when inlined as base64.
#[derive(Debug, Clone, serde::Serialize)]
pub struct CssFace {
    pub family: String,
    pub weight: Option<f32>,
    pub italic: bool,
    pub ranges: Vec<(u32, u32)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base64: Option<String>,
}

/// Every `@font-face` in a stylesheet (WOFF2 files and inlined faces), in order.
pub fn faces_in(css: &str) -> Vec<CssFace> {
    parse(css, Path::new(""))
        .into_iter()
        .map(|f| {
            let (url, base64) = match f.source {
                Source::File(p) => (Some(p.to_string_lossy().replace('\\', "/")), None),
                Source::Data(d) => (None, Some(d)),
            };
            CssFace {
                family: f.family,
                weight: f.weight,
                italic: f.italic,
                ranges: f.ranges,
                url,
                base64,
            }
        })
        .collect()
}

/// CSS unicode-range (`U+0-FF, U+131, U+4??`) as inclusive code point ranges.
pub fn unicode_ranges(css: &str) -> Vec<(u32, u32)> {
    css.split(',')
        .filter_map(|s| {
            let s = s
                .trim()
                .trim_start_matches(['U', 'u'])
                .trim_start_matches('+');
            if s.is_empty() {
                return None;
            }
            if s.contains('?') {
                return Some((
                    u32::from_str_radix(&s.replace('?', "0"), 16).ok()?,
                    u32::from_str_radix(&s.replace('?', "F"), 16).ok()?,
                ));
            }
            let (a, b) = s.split_once('-').unwrap_or((s, s));
            Some((
                u32::from_str_radix(a, 16).ok()?,
                u32::from_str_radix(b, 16).ok()?,
            ))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_page_reads_a_stylesheets_faces_with_their_urls_as_written() {
        let css = r#"@font-face { font-family: 'Google Sans Flex'; src: url("files/gsf.woff2") format('woff2'); font-weight: 100 900; unicode-range: U+0-FF; }
@font-face { font-family: Mono; src: url(mono.ttf); }
@font-face { font-family: "Inline"; font-style: italic; font-weight: 700; src: url(data:font/woff2;base64,AAAA); }"#;
        let faces = super::faces_in(css);
        assert_eq!(faces.len(), 3, "{faces:?}");
        assert_eq!(faces[0].url.as_deref(), Some("files/gsf.woff2"));
        assert_eq!(
            (faces[0].weight, faces[0].ranges.clone()),
            (None, vec![(0, 0xff)])
        );
        assert_eq!(
            (faces[1].family.as_str(), faces[1].url.as_deref()),
            ("Mono", Some("mono.ttf"))
        );
        assert_eq!(
            (faces[2].family.as_str(), faces[2].base64.as_deref()),
            ("Inline", Some("AAAA"))
        );
        assert_eq!((faces[2].weight, faces[2].italic), (Some(700.0), true));
    }

    #[test]
    fn reads_unicode_ranges() {
        assert_eq!(
            super::unicode_ranges("U+0-FF, U+131, U+4??"),
            vec![(0, 0xff), (0x131, 0x131), (0x400, 0x4ff)]
        );
    }

    #[test]
    fn finds_the_stages_faces() {
        let runtime = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../runtime");
        let faces = super::stage_faces(&runtime).unwrap();
        assert!(
            faces
                .iter()
                .any(|f| f.family == "Noto Sans SC" && f.weight == Some(700.0))
        );
        assert!(
            faces
                .iter()
                .any(|f| f.family == "Google Sans Flex Variable" && f.weight.is_none())
        );
    }
}
