//! Outside renderers: what draws an `<Html>` page the engine cannot translate (docs/decisions/gpu-engine.md#browser-content).
//!
//! An outside renderer runs a browser off screen and drives the page's clock from the engine's time: each frame the
//! engine asks it for the page at time `t`, and it draws that picture into a texture the engine owns, or into memory for
//! a process that only passes it on ([`OutsideRenderer::frame`], [`Target`]). The browser's own surface never leaves the renderer: on macOS it is only valid
//! while the browser's paint callback runs, and the browser reuses it for its next frames.
//!
//! A preview may take an older frame when the page is late ([`Mode::Preview`]); an export waits for the exact one,
//! and a page that skips or repeats a frame is an error there ([`Mode::Export`]).

#[cfg(not(target_arch = "wasm32"))]
pub mod cache;
#[cfg(all(
    feature = "cef",
    any(target_os = "macos", target_os = "linux", windows)
))]
pub mod cef;
pub(crate) mod domains;
#[cfg(all(target_os = "macos", feature = "cef"))]
mod early_zone;
pub mod handed;
#[cfg(all(not(target_arch = "wasm32"), any(test, feature = "cef")))]
mod leftovers;
#[cfg(any(feature = "cef", test))]
mod three;

use crate::memory::{Charge, Class, Ledger};
use std::cell::{Ref, RefCell};
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

/// How long the engine waits for a page's frame.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Mode {
    /// The live preview: the frame if it comes within `budget`, the one the texture already holds if not.
    Preview { budget: Duration },
    /// An export: the exact frame, however long it takes; a frame the page cannot give is an error.
    Export,
}

/// What [`OutsideRenderer::frame`] left in the texture.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Got {
    /// the page at the time asked for
    Fresh,
    /// an earlier frame (a preview whose page was late): the texture is as it was
    Stale,
    /// a frame earlier than the one asked for, newer than the texture held (a preview whose page is late but moving
    /// on): the texture has it
    Behind,
}

/// One frame asked of a page.
#[derive(Debug, Clone)]
pub struct Request<'a> {
    /// the page: an http(s) URL, or a file relative to the project's folder
    pub src: &'a str,
    /// seconds into the element's own time
    pub t: f64,
    /// the composition's frame rate: the page's clock steps by 1/fps
    pub fps: f64,
    /// the element's size in CSS pixels (the page's viewport)
    pub css: [u32; 2],
    /// device pixels per CSS pixel: the texture is `css × scale`
    pub scale: f32,
    /// the element's `param:<name>` values at `t`, for the page to read (docs/decisions/html-pages.md, section 3)
    pub params: &'a [(String, ParamValue)],
    /// the element's own length in seconds (`moga.duration` in the page)
    pub duration: f64,
    pub mode: Mode,
}

pub use moga_format::outside::ParamValue;

/// The virtual clock and `window.moga`, run in each page before its scripts (docs/decisions/html-pages.md, sections 1
/// and 3): by CEF ([`cef`]) and by a browser that draws pages itself with HTML-in-Canvas.
pub const SHIM: &str = include_str!("shim.js");
/// What a page draws in one place, for a page opened to be asked that and never drawn from
/// (docs/decisions/html-pages.md#picking-what-a-page-draws). Apart from [`SHIM`], whose text names every kept frame.
pub const PICK: &str = include_str!("pick.js");
/// The version of MOGA's own style sheets (own_sheets.rs, by build.rs). They are in no page's folder.
const OWN_SHEETS: &str = env!("MOGA_SHEETS");
/// How long an export waits for a frame's promises before the page shows `LATE`.
pub const PROMISE_LIMIT: Duration = Duration::from_secs(20);

/// MOGA's own style sheets (its faces and tokens), for the pages converted from a project's components: such a page
/// links them by the path they had where it was written, which is no file here once the project is on another computer
/// or in another folder. Known by the end of that path, as in the browser version (runtime/page-files.ts).
#[cfg(any(feature = "cef", test))]
pub(crate) struct OwnSheets {
    /// each sheet's URL here
    sheets: Vec<String>,
    /// the project's folder, as a URL
    project: Option<String>,
}

#[cfg(any(feature = "cef", test))]
impl OwnSheets {
    pub(crate) fn new(sheets: impl IntoIterator<Item = String>, project: Option<String>) -> Self {
        OwnSheets {
            sheets: sheets.into_iter().collect(),
            project,
        }
    }

    /// What a sheet of MOGA's is known by: `node_modules/@fontsource/roboto/400.css`, `runtime/m3e.css`.
    fn name(file: &str) -> Option<&str> {
        let from = |folder: &str| file.rfind(folder).map(|i| &file[i + 1..]);
        from("/node_modules/@fontsource/")
            .or_else(|| from("/runtime/").filter(|n| *n == "runtime/m3e.css"))
            .filter(|n| n.ends_with(".css"))
    }

    /// The sheet to read instead of the file at `url`, when that names one of MOGA's: always for a face's, and for the
    /// tokens' unless the project has a file of its own there.
    pub(crate) fn instead_of(&self, url: &str) -> Option<&str> {
        let file = file_of(url)?;
        let name = Self::name(&file)?;
        let own = self
            .sheets
            .iter()
            .find(|s| file_of(s).is_some_and(|s| Self::name(&s) == Some(name)))?;
        let theirs = name.starts_with("runtime/")
            && self
                .project
                .as_deref()
                .and_then(file_of)
                .is_some_and(|p| within(&file, &p))
            && std::path::Path::new(&file).exists();
        (file_of(own)? != file && !theirs).then_some(own)
    }

    /// Whether the file at `url` comes with MOGA: a sheet of its own, or what one of them names (a face's file).
    pub(crate) fn holds(&self, url: &str) -> bool {
        file_of(url).is_some_and(|file| {
            self.sheets.iter().any(|s| {
                file_of(s)
                    .and_then(|s| Some(within(&file, s.rsplit_once('/')?.0)))
                    .unwrap_or(false)
            })
        })
    }
}

#[cfg(any(feature = "cef", test))]
fn within(file: &str, folder: &str) -> bool {
    file.strip_prefix(folder)
        .is_some_and(|rest| rest.starts_with('/'))
}

/// The file a `file://` URL names, with forward slashes: two spellings of one address (`@`, `%40`) are one file.
#[cfg(any(feature = "cef", test))]
fn file_of(url: &str) -> Option<String> {
    let path = url.strip_prefix("file://")?.split(['?', '#']).next()?;
    let bytes = path.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = (bytes[i] == b'%')
            .then(|| {
                path.get(i + 1..i + 3)
                    .and_then(|h| u8::from_str_radix(h, 16).ok())
            })
            .flatten();
        out.push(hex.unwrap_or(bytes[i]));
        i += if hex.is_some() { 3 } else { 1 };
    }
    let path = String::from_utf8(out).ok()?;
    // file:///D:/code: the drive has no slash before it
    let drive = path.strip_prefix('/').filter(|p| p.get(1..2) == Some(":"));
    Some(drive.unwrap_or(&path).to_owned())
}

/// What a page reads at the frame asked for (html-pages.md, section 3), as the shim's `window.__moga.goto(n, fps,
/// state)` takes it: its time, length and mode, its parameters, and those as CSS variables with the element's own size.
/// The viewport is the shim's marker taller, so a page that must fill the element exactly sizes itself by
/// `--moga-width`/`--moga-height` rather than by `100vh`.
pub fn page_state(request: &Request) -> serde_json::Value {
    let px = |v: u32| serde_json::Value::String(format!("{v}px"));
    serde_json::json!({
        "t": request.t,
        "duration": request.duration,
        "mode": if matches!(request.mode, Mode::Preview { .. }) { "preview" } else { "export" },
        "params": request.params.iter().map(|(k, v)| (k.clone(), v.js())).collect::<serde_json::Map<_, _>>(),
        "css": request.params.iter().map(|(k, v)| (k.clone(), serde_json::Value::String(v.css())))
            .chain([("moga-width".to_owned(), px(request.css[0])), ("moga-height".to_owned(), px(request.css[1]))])
            .collect::<serde_json::Map<_, _>>(),
        "limit": if request.mode == Mode::Export { PROMISE_LIMIT.as_millis() as u64 } else { 0 },
    })
}

/// Bumped when what a kept page frame holds changes meaning, so older frames are never read as newer ones.
/// 2: Windows draws WebGL on the GPU, which rounds differently than SwiftShader did (#2527).
/// 3: a page imports `three` by name (#3029), so the version MOGA ships is of its frames.
/// 4: a page with a module that is not JavaScript fails (#3039), where its empty picture was kept.
/// 5: Linux and Windows paint larger tiles (#3203), and a blur differs a little where two tiles meet.
pub(crate) const FRAME_VERSION: &str = "moga-page-frame-5 three@0.187.0";
/// The `cef` this engine draws pages with, as engine/Cargo.toml pins it: another Chromium may draw the same page
/// otherwise. Said by every build, as the engine that names a frame may be one without CEF.
const RENDERER: &str = "158.1.1";

/// Whether a page's frames may be kept: not a page on the web (an http(s) src), whose content can change without
/// MOGA knowing, nor one in the project's own out/ (a component's page made for one picture), whose files the folder
/// hash leaves out. In any letter case, as Windows and macOS find the folder. The web's host says the same
/// (ops/page-frames.ts `pageKept`).
pub fn kept(src: &str) -> bool {
    let src = src.to_ascii_lowercase();
    !["http:", "https:", "out/"]
        .iter()
        .any(|p| src.trim_start_matches("./").starts_with(p))
}

/// Whether what is at this address never changes: a published version of a package, at a host that never changes one.
/// It is written in the page's own files, so their hash says what it is. The same rule as `fixedAddress` in
/// runtime/page-files.ts (fixture/outside/addresses.json holds both to it).
pub fn fixed_address(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let version = |v: &str| {
        let v = v.split(['-', '+']).next().unwrap_or("");
        let parts: Vec<_> = v.split('.').collect();
        parts.len() == 3
            && (parts.iter()).all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
    };
    // name@version or @scope/name@version, then its file
    let package = |path: &str| {
        let path = path.split(['?', '#']).next().unwrap_or("");
        let path = match path.strip_prefix('@') {
            Some(scoped) => scoped.split_once('/').map_or("", |(_, name)| name),
            None => path,
        };
        let name = path.split('/').next().unwrap_or("");
        name.split_once('@')
            .is_some_and(|(name, v)| !name.is_empty() && version(v))
    };
    if let Some(path) = rest.strip_prefix("cdn.jsdelivr.net/npm/") {
        return package(path);
    }
    if let Some(path) = rest.strip_prefix("unpkg.com/") {
        return package(path);
    }
    if let Some(path) = rest.strip_prefix("cdnjs.cloudflare.com/ajax/libs/") {
        return path.split('/').nth(1).is_some_and(version);
    }
    false
}

/// The name a page's frame is kept under (out/baked/pages/<name>.rgba.z; docs/decisions/gpu-engine.md, "Html frames
/// kept"): an XXH3-128 over what decides its pixels. `folder` is the hash of every file in the page's own folder
/// ([`folder_hash`] over them); then its src, CSS size, scale, frame rate, frame, length, its parameters at that
/// frame, the browser that draws them, the clock shim, MOGA's own style sheets, and whether it is an export's frame or
/// a preview's. The same on every host: the desktop's kept frames (cache.rs) and those an engine with pages handed in keeps through its host (handed.rs) are one store.
pub fn frame_name(request: &Request, folder: u128, export: bool) -> String {
    name(request, folder, export, false, OWN_SHEETS)
}

/// Native sequence previews include exact local seconds as read by the page.
/// Web and export names retain their original encoding.
pub fn preview_name(request: &Request, folder: u128) -> String {
    name(request, folder, false, true, OWN_SHEETS)
}

fn name(request: &Request, folder: u128, export: bool, exact: bool, sheets: &str) -> String {
    use xxhash_rust::xxh3::Xxh3Default;
    let fps = if request.fps > 0.0 { request.fps } else { 30.0 };
    // the frame as the renderer takes it (cef.rs): the shim's clock steps by whole frames
    let n = (request.t * fps + 1e-6).floor().max(0.0) as i64;
    let mut h = Xxh3Default::new();
    h.update(FRAME_VERSION.as_bytes());
    if exact {
        // The page reads local seconds as well as the integer frame.
        h.update(&request.t.to_bits().to_le_bytes());
    }
    h.update(RENDERER.as_bytes());
    h.update(SHIM.as_bytes());
    h.update(sheets.as_bytes());
    h.update(&folder.to_le_bytes());
    h.update(request.src.as_bytes());
    h.update(&[0]);
    for v in [request.css[0], request.css[1], request.scale.to_bits()] {
        h.update(&v.to_le_bytes());
    }
    h.update(&fps.to_bits().to_le_bytes());
    h.update(&n.to_le_bytes());
    h.update(&request.duration.to_bits().to_le_bytes());
    for (k, v) in request.params {
        h.update(k.as_bytes());
        h.update(&[0]);
        h.update(v.js().to_string().as_bytes());
        h.update(&[0]);
    }
    h.update(if export { b"export" } else { b"preview" });
    format!("{:032x}", h.digest128())
}

/// The hash of a page's folder from its files, each by its path in the folder ('/' between names) and the XXH3-128
/// of its bytes, in the order of their paths compared name by name (as `Path` orders them). A host that reads the
/// files itself hashes them the same way (ops/page-frames.ts).
pub fn folder_hash<'a>(files: impl IntoIterator<Item = (&'a str, u128)>) -> u128 {
    let mut files: Vec<_> = files.into_iter().collect();
    files.sort_by(|a, b| a.0.split('/').cmp(b.0.split('/')));
    let mut h = xxhash_rust::xxh3::Xxh3Default::new();
    for (path, hash) in files {
        h.update(path.as_bytes());
        h.update(&[0]);
        h.update(&hash.to_le_bytes());
    }
    h.digest128()
}

/// Where a page's picture goes: RGBA, sRGB-encoded, premultiplied, as a picture is.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Target {
    /// a texture (Rgba8Unorm, usable as a render attachment) on the device that draws the frame
    Texture {
        device: wgpu::Device,
        queue: wgpu::Queue,
        texture: wgpu::Texture,
    },
    /// memory: the page server's, which draws nothing itself and so opens no GPU device
    Pixels(Pixels),
}

impl Target {
    /// Its width and height.
    pub fn size(&self) -> (u32, u32) {
        match self {
            Target::Texture { texture, .. } => (texture.width(), texture.height()),
            Target::Pixels(pixels) => pixels.size(),
        }
    }
}

/// A picture in memory, rows packed. A clone is the same picture, as a texture's is, and equal only to it.
#[derive(Debug, Clone)]
pub struct Pixels(Rc<Picture>);

#[derive(Debug)]
struct Picture {
    size: (u32, u32),
    rgba: RefCell<Vec<u8>>,
    /// it is what is shown or being drawn: held whatever the budget, and frames kept for later give way to it
    _charge: Charge,
}

impl Pixels {
    /// A transparent picture, counted in the process's memory for as long as a clone of it lives.
    pub fn new(width: u32, height: u32) -> Self {
        Self::counted(&Ledger::shared(), width, height)
    }

    fn counted(ledger: &Arc<Ledger>, width: u32, height: u32) -> Self {
        let bytes = u64::from(width) * u64::from(height) * 4;
        Self(Rc::new(Picture {
            size: (width, height),
            rgba: RefCell::new(vec![0; width as usize * height as usize * 4]),
            _charge: ledger.charge(Class::Now, bytes),
        }))
    }

    /// Its width and height.
    pub fn size(&self) -> (u32, u32) {
        self.0.size
    }

    /// Its bytes, as last drawn.
    pub fn rgba(&self) -> Ref<'_, [u8]> {
        Ref::map(self.0.rgba.borrow(), |v| v.as_slice())
    }

    /// Takes `rgba`, a whole picture of its size.
    #[cfg(not(target_arch = "wasm32"))]
    fn set(&self, rgba: Vec<u8>) {
        debug_assert_eq!(rgba.len(), self.0.rgba.borrow().len());
        *self.0.rgba.borrow_mut() = rgba;
    }

    /// Takes a browser's picture: BGRA, `row` bytes a row, this picture's top left at `origin` in it. What lies
    /// outside of it is transparent.
    #[cfg(any(test, feature = "cef"))]
    fn take_bgra(&self, bgra: &[u8], row: usize, origin: [usize; 2]) {
        let width = self.0.size.0 as usize * 4;
        if width == 0 {
            return;
        }
        let mut rgba = self.0.rgba.borrow_mut();
        rgba.fill(0);
        let from = (bgra.chunks(row.max(1)).skip(origin[1])).filter_map(|r| r.get(origin[0] * 4..));
        for (to, from) in rgba.chunks_exact_mut(width).zip(from) {
            for (to, from) in to.chunks_exact_mut(4).zip(from.chunks_exact(4)) {
                to.copy_from_slice(&[from[2], from[1], from[0], from[3]]);
            }
        }
    }
}

impl PartialEq for Pixels {
    fn eq(&self, other: &Self) -> bool {
        Rc::ptr_eq(&self.0, &other.0)
    }
}

impl Eq for Pixels {}

impl std::hash::Hash for Pixels {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        Rc::as_ptr(&self.0).hash(state);
    }
}

/// Draws pages for the engine. Called on the thread that draws frames (the main thread where the browser needs it).
pub trait OutsideRenderer {
    /// Draws `request`'s page at its time into `target`.
    fn frame(&mut self, request: &Request, target: &Target) -> Result<Got, String>;

    /// Lets the pages a preview asked for draw, together, for up to `budget`: until each has given its frame or the
    /// time is spent. A preview asks each page with no budget of its own, pumps, then asks again for what it got.
    /// `first`, for a host that asks each page for a frame of its own: only until one page has given its frame, so
    /// that it is sent on to its next at once and no page holds up another.
    fn pump(&mut self, budget: Duration, first: bool) {
        let _ = (budget, first);
    }

    /// What `request`'s page draws in `area` ([x, y, w, h] in its own pixels; no size: a point) at its time, as the page
    /// says it ([`PICK`]), in JSON. Asked of a page of its own: the one drawn is left where it is.
    /// Given up once `left` says that nobody waits for it.
    fn parts(
        &mut self,
        request: &Request,
        area: [f64; 4],
        left: &mut dyn FnMut() -> bool,
    ) -> Result<String, String> {
        let _ = (request, area, left);
        Err("this renderer does not say what a page draws".into())
    }

    /// A frame's pages have all been asked for: a renderer may let go of pages not asked for in a while.
    fn end_frame(&mut self) {}

    /// A native preview uses only its own mode, and transient edits bypass the persistent store.
    fn preview_cache(&mut self, _persistent: bool) {}

    /// The content name actually held by a texture, when backed by a versioned local page.
    fn page_name(&self, _target: &Target) -> Option<&str> {
        None
    }

    /// The files of the page `src` are others now: one kept open is loaded again before it draws its next frame.
    fn edited(&mut self, src: &str) {
        let _ = src;
    }

    /// What the page `src`, as it is open now, was seen doing that its clock does not reach (it loads from the network,
    /// it starts a worker): its frames may be others the next time they are drawn.
    fn live(&self, src: &str) -> Option<String> {
        let _ = src;
        None
    }

    /// Whether every frame kept since this was last asked is on disk now, waiting for its writing. False when none are
    /// kept there.
    fn saved(&mut self) -> bool {
        false
    }

    /// Finish any queued writes before the page server exits without dropping CEF on Windows.
    fn finish_writes(&mut self) {}

    /// `target` was written by someone else: what the renderer drew there is gone.
    fn overwritten(&mut self, _target: &Target) {}

    /// How many browsers were opened.
    fn opened(&self) -> usize {
        0
    }

    /// How many times a page was loaded again to go back in time (a page with `window.seek` is seeked instead).
    fn reloads(&self) -> usize {
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_reads_mogas_own_sheets_from_this_moga_wherever_it_was_written() {
        let face =
            "file:///opt/moga/node_modules/.pnpm/r/node_modules/%40fontsource/roboto/400.css";
        let tokens = "file:///opt/moga/runtime/m3e.css";
        let project = std::env::temp_dir().join(format!("moga own {}", std::process::id()));
        std::fs::create_dir_all(project.join("runtime")).unwrap();
        let at = format!(
            "file://{}",
            project
                .to_string_lossy()
                .replace('\\', "/")
                .replace(' ', "%20")
        );
        let own = OwnSheets::new([face.into(), tokens.into()], Some(at.clone()));
        for written in [
            "file:///Users/someone/moga/node_modules/@fontsource/roboto/400.css",
            &format!("{at}/node_modules/@fontsource/roboto/400.css"),
        ] {
            assert_eq!(own.instead_of(written), Some(face), "{written}");
        }
        let near = format!("{at}/runtime/m3e.css");
        assert_eq!(own.instead_of(&near), Some(tokens));
        // the project's own file of that name is the project's
        std::fs::write(project.join("runtime/m3e.css"), "").unwrap();
        #[cfg(not(windows))]
        assert_eq!(own.instead_of(&near), None);
        for other in [
            face,
            "file:///p/pages/runtime/style.css",
            "file:///p/node_modules/@fontsource/inter/400.css",
            "https://a.example/runtime/m3e.css",
        ] {
            assert_eq!(own.instead_of(other), None, "{other}");
        }
        assert!(own.holds(
            "file:///opt/moga/node_modules/.pnpm/r/node_modules/@fontsource/roboto/files/a.woff2"
        ));
        assert!(!own.holds("file:///opt/mogador/runtime/m3e.css"));
        std::fs::remove_dir_all(project).unwrap();
    }

    #[test]
    fn a_picture_counts_as_shown_until_its_last_clone_goes() {
        let ledger = Arc::new(Ledger::default());
        let held = |n: u64| assert_eq!(ledger.held(Class::Now), n * 40 * 20 * 4);
        let first = Pixels::counted(&ledger, 40, 20);
        let same = first.clone();
        let other = Pixels::counted(&ledger, 40, 20);
        held(2);
        drop(first);
        held(2);
        drop(same);
        held(1);
        drop(other);
        held(0);
    }

    #[test]
    fn page_frames_are_named_by_the_browser_the_engine_is_built_with() {
        let pinned = format!("cef = {{ version = \"={RENDERER}\"");
        assert!(
            include_str!("../../Cargo.toml").contains(&pinned),
            "engine/Cargo.toml pins another cef: change RENDERER with it, or old pictures are shown for the new one's"
        );
    }

    #[test]
    fn an_address_that_never_changes_is_told_from_one_that_may() {
        let cases: std::collections::BTreeMap<String, bool> =
            serde_json::from_str(include_str!("../../fixture/outside/addresses.json")).unwrap();
        for (url, fixed) in cases {
            assert_eq!(fixed_address(&url), fixed, "{url}");
        }
    }

    #[test]
    fn a_browsers_picture_is_taken_from_where_the_page_lies_in_it() {
        // 3 × 3, a row padded by 4 bytes: each pixel says its place in blue and green
        let mut bgra = vec![];
        for y in 0..3u8 {
            for x in 0..3u8 {
                bgra.extend([x, y, 200, 255]);
            }
            bgra.extend([9; 4]);
        }
        let pixels = Pixels::new(2, 2);
        pixels.take_bgra(&bgra, 16, [1, 1]);
        let rgba = [
            [200, 1, 1, 255],
            [200, 1, 2, 255],
            [200, 2, 1, 255],
            [200, 2, 2, 255],
        ];
        assert_eq!(*pixels.rgba(), *rgba.as_flattened());
        // a picture smaller than the page leaves the rest transparent, whatever was there
        pixels.take_bgra(&bgra[..16], 16, [0, 0]);
        let rgba = [[200, 0, 0, 255], [200, 0, 1, 255], [0; 4], [0; 4]];
        assert_eq!(*pixels.rgba(), *rgba.as_flattened());
    }

    #[test]
    fn a_page_on_the_web_or_in_out_is_not_kept() {
        // the same pages as test/page-frames.test.ts asks the web's host about
        for (src, want) in [
            ("sites/card/index.html", true),
            ("./sites/card/index.html", true),
            ("sites/out/index.html", true),
            ("output/index.html", true),
            ("out/card/index.html", false),
            ("Out/card/index.html", false),
            ("./out/card/index.html", false),
            ("https://example.com/", false),
            ("HTTP://example.com/", false),
        ] {
            assert_eq!(kept(src), want, "{src}");
        }
    }

    #[test]
    fn an_imported_page_uses_the_remaining_instance_time() {
        use crate::format::compile_files;
        use crate::scene::Item;
        use std::collections::HashMap;

        let files = HashMap::from([
            (
                "short.tsx",
                r#"export default () => (<Html id="p" start={1} duration={2} src="short.html" />);"#,
            ),
            (
                "page.tsx",
                r#"export default () => (<Html id="p" start={1} src="page.html" />);"#,
            ),
            (
                "main.tsx",
                r#"import Page from "./page.tsx";
import Short from "./short.tsx";
export default (
  <Composition id="c" width={320} height={200} fps={30} duration={6}>
    <Page id="a" duration={3} />
    <Page id="b" duration={5} />
    <Short id="explicit" start={1} duration={5} />
    <Page id="clipped" start={1} duration={0.5} />
  </Composition>
);"#,
            ),
        ]);
        let out = compile_files("main.tsx", &|p| files.get(p).map(|s| s.to_string()));
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let pages = |time| {
            comp.frame(time)
                .items
                .into_iter()
                .filter_map(|item| match item {
                    Item::Outside { t, duration, .. } => Some((t, duration)),
                    _ => None,
                })
                .collect::<Vec<_>>()
        };
        assert!(pages(0.5).is_empty());
        assert_eq!(pages(2.0), [(1.0, 2.0), (1.0, 4.0), (0.0, 2.0)]);
        assert_eq!(pages(4.0), [(3.0, 4.0)]);
    }

    #[test]
    fn a_parameter_is_written_as_css_and_as_javascript() {
        assert_eq!(ParamValue::Number(1.5).css(), "1.5");
        assert_eq!(ParamValue::Number(2.0).css(), "2");
        assert_eq!(
            ParamValue::Color([103, 80, 164, 255]).css(),
            "rgb(103 80 164 / 1)"
        );
        assert_eq!(
            ParamValue::Color([0, 0, 0, 128]).css(),
            "rgb(0 0 0 / 0.501961)"
        );
        assert_eq!(
            ParamValue::String("a \"b\"\\".into()).css(),
            "\"a \\\"b\\\"\\\\\""
        );
        assert_eq!(
            ParamValue::Color([103, 80, 164, 255]).js(),
            serde_json::json!("#6750a4")
        );
        assert_eq!(
            ParamValue::Color([103, 80, 164, 128]).js(),
            serde_json::json!("#6750a480")
        );
        assert_eq!(
            ParamValue::String("Hello".into()).js(),
            serde_json::json!("Hello")
        );
    }
}

#[cfg(test)]
mod own_sheets;

#[cfg(test)]
mod names {
    use super::*;

    /// A page converted from a component reads MOGA's tokens and faces, which are in no folder of its own: a frame
    /// kept before they changed is not taken for the page as it is now, on the desktop or where pages are handed in.
    #[test]
    fn a_kept_frame_is_of_mogas_own_sheets_as_they_are() {
        let request = Request {
            src: "pages/card/index.html",
            t: 0.5,
            fps: 30.0,
            css: [320, 180],
            scale: 1.0,
            params: &[],
            duration: 2.0,
            mode: Mode::Export,
        };
        let (tokens, lock) = (
            include_str!("../../../runtime/m3e.css"),
            include_str!("../../../pnpm-lock.yaml"),
        );
        assert_eq!(own_sheets::version(tokens, lock), OWN_SHEETS);
        assert_eq!(
            own_sheets::version(&tokens.replace('\n', "\r\n"), lock),
            OWN_SHEETS
        );
        let recoloured = own_sheets::version(&tokens.replace("--md-sys", "--md-was"), lock);
        let refaced = own_sheets::version(
            tokens,
            &lock.replace("fontsource/roboto@", "fontsource/roboto@1"),
        );
        for (export, exact) in [(true, false), (false, false), (false, true)] {
            let now = match exact {
                true => preview_name(&request, 7),
                false => frame_name(&request, 7, export),
            };
            let with = |sheets: &str| name(&request, 7, export, exact, sheets);
            assert_eq!(with(OWN_SHEETS), now);
            assert_ne!(with(&recoloured), now);
            assert_ne!(with(&refaced), now);
        }
    }

    /// The same files hash the same on every host: ops/page-frames.ts checks this value too.
    #[test]
    fn a_folder_hashes_by_its_files_paths_compared_name_by_name() {
        let x = |b: &[u8]| xxhash_rust::xxh3::xxh3_128(b);
        let files = [
            ("index.html", x(b"<p>hi</p>")),
            ("a-b/c.css", x(b"p{}")),
            ("a/c.js", x(b"1")),
        ];
        let h = folder_hash(files);
        // order does not matter; "a" comes before "a-b" name by name, though '-' sorts before '/'
        let mut back = files;
        back.reverse();
        assert_eq!(h, folder_hash(back));
        assert_eq!(format!("{h:032x}"), "e48ab68c7c68695a66b328825ba4ca89");
    }
}
