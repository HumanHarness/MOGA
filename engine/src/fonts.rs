//! The faces the stage loads, found by the engine itself: the stylesheets `runtime/stage.html` links (fontsource's
//! Roboto, Noto Sans SC, Noto Serif, JetBrains Mono, Google Sans Flex in m3e.css, Noto Color Emoji in emoji.css), each
//! `@font-face` with its family, weight, style and unicode-range. Only the subsets a set of characters needs are read,
//! as the stage preloads only the glyphs a document uses (runtime/fonts-load.ts). Native only: a browser page hands its
//! faces over (web.rs).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError, Weak};

use base64::Engine as _;

use crate::files::{Written, written};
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
    /// its bytes as last read, for as long as a painter draws with them: shared by every copy of the face
    read: Arc<Mutex<Read>>,
}

/// A face's bytes as last read, and what its file was then.
#[derive(Debug, Default)]
struct Read {
    data: Weak<Vec<u8>>,
    file: Option<Written>,
}

#[derive(Debug, Clone)]
enum Source {
    File(PathBuf),
    Data(String),
}

impl Face {
    /// Its bytes, unpacked. Read again only when no painter holds them any more or the file was written since.
    fn bytes(&self) -> Result<Arc<Vec<u8>>, String> {
        let file = match &self.source {
            Source::File(p) => written(p),
            Source::Data(_) => None,
        };
        let same = |read: &Read| match &self.source {
            Source::File(_) => file.is_some() && read.file == file,
            Source::Data(_) => true,
        };
        let mut read = self.read.lock().unwrap_or_else(PoisonError::into_inner);
        if same(&read)
            && let Some(data) = read.data.upgrade()
        {
            return Ok(data);
        }
        let packed = match &self.source {
            Source::File(p) => crate::files::read(p)?,
            Source::Data(b64) => base64::engine::general_purpose::STANDARD
                .decode(b64)
                .map_err(|e| format!("{}: {e}", self.family))?,
        };
        let data = Arc::new(unpacked(packed)?);
        *read = Read {
            data: Arc::downgrade(&data),
            file,
        };
        Ok(data)
    }
}

/// A font file as the tables it holds: a WOFF2 is unpacked, any other is that already.
pub(crate) fn unpacked(bytes: Vec<u8>) -> Result<Vec<u8>, String> {
    if bytes.starts_with(b"wOF2") {
        wuff::decompress_woff2(&bytes).map_err(|e| format!("woff2: {e:?}"))
    } else {
        Ok(bytes)
    }
}

/// The stylesheets the stage links, in its order. `runtime` is the runtime folder.
pub fn stage_sheets(runtime: &Path) -> Result<Vec<PathBuf>, String> {
    let html = crate::files::read_to_string(&runtime.join("stage.html"))?;
    Ok(links(&html)
        .iter()
        .map(|href| installed(runtime, href).unwrap_or_else(|| runtime.join(href)))
        .collect())
}

/// A stylesheet of a package (`../node_modules/<package>/…`) that is not in MOGA's own `node_modules`. Installed with
/// npm, MOGA is itself in a `node_modules`, and npm puts what it depends on beside it: looked for as Node finds a
/// package, in each folder up from MOGA's (ops/stage-server.ts `fromModules` does the same for the browser).
fn installed(runtime: &Path, href: &str) -> Option<PathBuf> {
    let package = href.strip_prefix("../node_modules/")?;
    runtime
        .ancestors()
        .skip(1)
        .map(|dir| dir.join("node_modules").join(package))
        .find(|sheet| sheet.exists())
}

/// The stylesheets read so far with the faces each declares. One is parsed again only when its file was written since,
/// so a preview that loads its composition after every edit keeps this and finds its faces at once.
#[derive(Default)]
pub struct Sheets(HashMap<PathBuf, (Written, Vec<Face>)>);

impl Sheets {
    /// The faces `sheet` declares; None when it cannot be read.
    fn faces(&mut self, sheet: &Path) -> Option<Vec<Face>> {
        let file = written(sheet);
        if let Some((then, faces)) = self.0.get(sheet)
            && Some(*then) == file
        {
            return Some(faces.clone());
        }
        let css = crate::files::read_to_string(sheet).ok()?;
        let faces = parse(&css, sheet.parent().unwrap_or(Path::new("")));
        if let Some(file) = file {
            self.0.insert(sheet.to_path_buf(), (file, faces.clone()));
        }
        Some(faces)
    }

    /// Every face the stage's stylesheets declare, in the order the stage links them. `runtime` is the runtime folder.
    pub fn stage_faces(&mut self, runtime: &Path) -> Result<Vec<Face>, String> {
        Ok(stage_sheets(runtime)?
            .iter()
            .filter_map(|sheet| self.faces(sheet))
            .flatten()
            .collect())
    }

    /// The faces the engine's component packs ship (`engine/library/<pack>/fonts.css`, each `@font-face` a file beside
    /// it or base64), which a component names by family (`font="IU Saira"`). `runtime` is the runtime folder.
    pub fn library_faces(&mut self, runtime: &Path) -> Vec<Face> {
        let root = runtime.join("../engine/library");
        let Ok(packs) = crate::files::list(&root) else {
            return vec![];
        };
        packs
            .iter()
            .filter_map(|dir| self.faces(&dir.join("fonts.css")))
            .flatten()
            .collect()
    }

    /// A project's own faces (`fonts/fonts.css` in its folder, each `@font-face` a file of its `fonts/`:
    /// ops/project-fonts.ts writes them), which a text names by family. None when it has no such sheet.
    pub fn project_faces(&mut self, project: &Path) -> Vec<Face> {
        self.faces(&project.join("fonts").join("fonts.css"))
            .unwrap_or_default()
    }
}

/// [`Sheets::stage_faces`], read once.
pub fn stage_faces(runtime: &Path) -> Result<Vec<Face>, String> {
    Sheets::default().stage_faces(runtime)
}

/// [`Sheets::library_faces`], read once.
pub fn library_faces(runtime: &Path) -> Vec<Face> {
    Sheets::default().library_faces(runtime)
}

/// [`Sheets::project_faces`], read once.
pub fn project_faces(project: &Path) -> Vec<Face> {
    Sheets::default().project_faces(project)
}

/// The faces a set of characters needs with their bytes read and unpacked, on whatever thread has the time for it: a
/// painter then takes them at once ([`Used::register`]).
pub struct Used(Vec<(Face, Arc<Vec<u8>>)>);

impl Used {
    /// Of `faces`, those that cover any of `chars` (a face with no unicode-range always).
    pub fn read(faces: &[Face], chars: &str) -> Result<Self, String> {
        let used: Vec<u32> = {
            let mut v: Vec<u32> = chars.chars().map(u32::from).collect();
            v.sort_unstable();
            v.dedup();
            v
        };
        faces
            .iter()
            .filter(|f| {
                f.ranges.is_empty()
                    || used
                        .iter()
                        .any(|c| f.ranges.iter().any(|(a, b)| a <= c && c <= b))
            })
            .map(|f| Ok((f.clone(), f.bytes()?)))
            .collect::<Result<_, String>>()
            .map(Self)
    }

    /// Gives them to `painter`. Answers how many.
    pub fn register(self, painter: &mut Painter) -> usize {
        let n = self.0.len();
        for (f, data) in self.0 {
            painter.add_unpacked(
                data,
                FaceInfo {
                    family: Some(&f.family),
                    ranges: &f.ranges,
                    weight: f.weight,
                    italic: f.italic,
                },
            );
        }
        n
    }
}

/// Registers with `painter` the faces that cover any of `chars` (a face with no unicode-range always). Answers how many.
pub fn add_used(painter: &mut Painter, faces: &[Face], chars: &str) -> Result<usize, String> {
    Ok(Used::read(faces, chars)?.register(painter))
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
            read: Arc::default(),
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
    /// npm puts the fonts beside MOGA, not in it: without them every text comes out blank (#2879).
    #[test]
    fn stage_sheets_of_a_moga_installed_with_npm() {
        let root = std::env::temp_dir().join(format!("moga-npm-sheets-{}", std::process::id()));
        let runtime = root.join("node_modules/moga-studio/runtime");
        let beside = root.join("node_modules/@fontsource/a/400.css");
        let within = root.join("node_modules/moga-studio/node_modules/@fontsource/b/400.css");
        for file in [&beside, &within, &runtime.join("stage.html")] {
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, "").unwrap();
        }
        let link = |to: &str| format!(r#"<link rel="stylesheet" href="{to}" />"#);
        let html = ["a", "b"].map(|n| link(&format!("../node_modules/@fontsource/{n}/400.css")));
        let html = format!("{}\n{}", html.join("\n"), link("./m3e.css"));
        std::fs::write(runtime.join("stage.html"), html).unwrap();
        let found = super::stage_sheets(&runtime).unwrap();
        std::fs::remove_dir_all(&root).unwrap();
        assert_eq!(found, [beside, within, runtime.join("./m3e.css")]);
    }

    /// Loads as a preview makes them, one after another with its files written in between: every load draws with what
    /// is on disk then, a font nothing wrote to is not read again while the film before still draws with it, and
    /// nothing is held once no film does.
    #[test]
    fn faces_kept_between_loads_monkey() {
        use super::{Sheets, Used};
        use std::sync::Arc;
        for seed in 1..=60u64 {
            let mut state = seed;
            let mut next = |n: u64| {
                state = state
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                (state >> 33) % n
            };
            let project =
                std::env::temp_dir().join(format!("moga-faces-{}-{seed}", std::process::id()));
            let fonts = project.join("fonts");
            std::fs::create_dir_all(&fonts).unwrap();
            // three faces for a, b and c, the third inlined: a sheet names them in an order of its own
            let sheet = |turn: u64, inline: u64| {
                let mut faces = [
                    "@font-face { font-family: A; src: url(a.ttf); unicode-range: U+61; }"
                        .to_owned(),
                    "@font-face { font-family: B; src: url(b.ttf); unicode-range: U+62; }"
                        .to_owned(),
                    format!(
                        "@font-face {{ font-family: C; src: url(data:font/ttf;base64,AAA{}); unicode-range: U+63; }}",
                        ["A", "B", "C", "D"][inline as usize]
                    ),
                ];
                faces.rotate_left(turn as usize);
                faces.join("\n")
            };
            // a clock of its own: two writes in one tick of the disk's would look like none
            let mut clock = std::time::SystemTime::UNIX_EPOCH;
            let mut write = |name: &str, bytes: &[u8]| {
                let path = fonts.join(name);
                std::fs::write(&path, bytes).unwrap();
                clock += std::time::Duration::from_secs(1);
                let file = std::fs::File::options().write(true).open(path).unwrap();
                file.set_modified(clock).unwrap();
            };
            write("a.ttf", &[1]);
            write("b.ttf", &[2]);
            write("fonts.css", sheet(0, 0).as_bytes());
            let mut sheets = Sheets::default();
            let mut drawn: Option<Used> = None;
            let mut written = true;
            for _ in 0..60 {
                match next(6) {
                    0 => (write("a.ttf", &[next(200) as u8]), written = true).1,
                    1 => (write("b.ttf", &[next(200) as u8]), written = true).1,
                    2 => {
                        (
                            write("fonts.css", sheet(next(3), next(4)).as_bytes()),
                            written = true,
                        )
                            .1
                    }
                    // the film is closed
                    3 => {
                        let held: Vec<_> = (drawn.take().iter())
                            .flat_map(|u| {
                                u.0.iter()
                                    .map(|(_, data)| Arc::downgrade(data))
                                    .collect::<Vec<_>>()
                            })
                            .collect();
                        assert!(
                            held.iter().all(|w| w.upgrade().is_none()),
                            "seed {seed}: held by no film"
                        );
                    }
                    _ => {
                        let chars = ["a", "ab", "bc", "abc", "z"][next(5) as usize];
                        let got = Used::read(&sheets.project_faces(&project), chars).unwrap();
                        let fresh = Used::read(&super::project_faces(&project), chars).unwrap();
                        let told = |u: &Used| -> Vec<_> {
                            u.0.iter()
                                .map(|(f, data)| (f.family.clone(), data.to_vec()))
                                .collect()
                        };
                        assert_eq!(told(&got), told(&fresh), "seed {seed}: what is on disk");
                        if let Some(before) = drawn.as_ref().filter(|_| !written) {
                            for (f, data) in &got.0 {
                                let was = before.0.iter().find(|(b, _)| b.family == f.family);
                                assert!(
                                    was.is_none_or(|(_, d)| Arc::ptr_eq(d, data)),
                                    "seed {seed}: read again"
                                );
                            }
                        }
                        drawn = Some(got);
                        written = false;
                    }
                }
            }
            std::fs::remove_dir_all(project).unwrap();
        }
    }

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
