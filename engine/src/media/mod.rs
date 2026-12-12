//! Pictures and video as the engine draws them: one seam, a backend per platform.
//!
//! The engine asks for two things: a picture file decoded once, and the frame a video shows at still `k` of a
//! composition at `fps`. Which frame that is never depends on the platform: [`still_frames`] picks it from the clip's
//! frame times by the rule ffmpeg's fps filter uses, the same rule `ops/references.ts` (framesOf) gives the stage, so
//! every backend shows the frame a render shows. What differs per platform is only how a frame is decoded:
//!
//! | platform        | video                                  | frames reach the GPU as                       |
//! | --------------- | -------------------------------------- | --------------------------------------------- |
//! | macOS, iOS      | AVFoundation (`apple.rs`)              | the decoder's IOSurface, as a Metal texture   |
//! | Windows         | Media Foundation (`windows.rs`)        | BGRA bytes                                    |
//! | Linux           | an ffmpeg process (`ffmpeg.rs`)        | RGBA bytes                                    |
//! | Android         | MediaCodec (`android.rs`, not yet)     | to be decided: Vulkan import or a copy        |
//! | the web (Wasm)  | WebCodecs in the page (`web.rs`)       | pictures the page hands in ([`Media::insert`])|
//!
//! Pictures (PNG, JPEG, WebP) are decoded in Rust (`image`) on every platform; a backend may decode them itself
//! instead (HEIC through ImageIO, say) by overriding [`Backend::open_picture`].

use std::borrow::Cow;
use std::collections::HashMap;
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use crate::time::{Rate, ticks};

#[cfg(target_os = "android")]
mod android;
#[cfg(target_vendor = "apple")]
pub mod apple;
#[cfg(all(
    not(target_arch = "wasm32"),
    not(target_os = "ios"),
    not(target_os = "android")
))]
pub mod ffmpeg;
#[cfg(target_arch = "wasm32")]
mod web;
#[cfg(windows)]
pub mod windows;

#[derive(Debug, Clone)]
pub struct Error(pub String);

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Error {}

pub(crate) fn err(s: impl Into<String>) -> Error {
    Error(s.into())
}

/// How a picture's bytes are laid out: alpha not premultiplied, rows packed, values encoded as its
/// [`Picture::colour`] says (sRGB unless tagged otherwise).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Layout {
    Rgba8,
    Bgra8,
    /// 16 bits a channel, little-endian (ffmpeg's rgba64le): footage of more than 8 bits, HDR or wide gamut
    Rgba16,
}

impl Layout {
    pub fn bytes_per_pixel(self) -> u32 {
        match self {
            Self::Rgba16 => 8,
            _ => 4,
        }
    }
}

/// A decoded picture or video frame.
pub struct Picture {
    /// Unique for every picture decoded in this process, so the renderer keeps one texture per picture.
    pub id: u64,
    /// Its size, before `turn`.
    pub width: u32,
    pub height: u32,
    pub layout: Layout,
    /// Its rows, packed; empty when it is on a `surface` (read it through [`Picture::packed`]).
    pub pixels: Vec<u8>,
    /// Quarter turns clockwise it is shown with (a phone video recorded upright is stored on its side).
    pub turn: u8,
    /// Its own colour, from its tags: what the renderer converts it from into the working space.
    pub colour: crate::colour::Source,
    /// The decoder's own IOSurface-backed buffer (BGRA), which the renderer samples as a Metal texture with nothing
    /// copied.
    #[cfg(target_vendor = "apple")]
    pub surface: Option<Surface>,
}

/// A decoded frame left where the decoder wrote it: a BGRA, IOSurface-backed, Metal-compatible pixel buffer.
#[cfg(target_vendor = "apple")]
pub struct Surface(pub objc2_core_foundation::CFRetained<objc2_core_video::CVPixelBuffer>);

// A pixel buffer is reference counted by Core Foundation, which is thread safe, and is only read once decoded.
#[cfg(target_vendor = "apple")]
unsafe impl Send for Surface {}
#[cfg(target_vendor = "apple")]
unsafe impl Sync for Surface {}

impl Picture {
    pub fn new(width: u32, height: u32, layout: Layout, pixels: Vec<u8>, turn: u8) -> Self {
        static NEXT: AtomicU64 = AtomicU64::new(1);
        Self {
            id: NEXT.fetch_add(1, Ordering::Relaxed),
            width,
            height,
            layout,
            pixels,
            turn: turn % 4,
            colour: crate::colour::Source::SRGB,
            #[cfg(target_vendor = "apple")]
            surface: None,
        }
    }

    /// A frame left on the decoder's pixel buffer, with nothing copied out.
    #[cfg(target_vendor = "apple")]
    pub fn on_surface(surface: Surface, turn: u8) -> Self {
        use objc2_core_video::{CVPixelBufferGetHeight, CVPixelBufferGetWidth};
        let (w, h) = (
            CVPixelBufferGetWidth(&surface.0),
            CVPixelBufferGetHeight(&surface.0),
        );
        let mut p = Self::new(w as u32, h as u32, Layout::Bgra8, Vec::new(), turn);
        p.surface = Some(surface);
        p
    }

    /// Its rows, packed, as `layout` lays them out: copied off its surface when it is on one.
    pub fn packed(&self) -> Cow<'_, [u8]> {
        #[cfg(target_vendor = "apple")]
        if let Some(s) = &self.surface {
            return Cow::Owned(apple::packed(&s.0));
        }
        Cow::Borrowed(&self.pixels)
    }

    /// The size it is shown at: its own, turned.
    pub fn shown(&self) -> (u32, u32) {
        if self.turn % 2 == 1 {
            (self.height, self.width)
        } else {
            (self.width, self.height)
        }
    }
}

impl fmt::Debug for Picture {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "Picture #{} {}x{} {:?} turn {}",
            self.id, self.width, self.height, self.layout, self.turn
        )
    }
}

/// When each of a clip's frames is shown.
#[derive(Debug, Clone, Default)]
pub struct Timing {
    /// Each frame's time in seconds from the stream's start, in presentation order.
    pub times: Vec<f64>,
    /// When the last frame ends.
    pub end: f64,
}

/// One open video clip, decoded by a platform's own decoder.
pub trait Decoder {
    fn timing(&self) -> &Timing;
    /// The backend decoding it, when not the one it was opened with (a codec Media Foundation has no decoder for
    /// goes to ffmpeg).
    fn backend(&self) -> Option<&'static str> {
        None
    }
    /// Frame `index` (in presentation order) of the clip. Asked in increasing order it decodes forward; asked for
    /// one behind, or far ahead, it seeks.
    fn frame(&mut self, index: usize) -> Result<Picture, Error>;
}

/// A platform's decoders.
pub trait Backend {
    fn name(&self) -> &'static str;
    fn open_clip(&self, path: &Path) -> Result<Box<dyn Decoder>, Error>;
    fn open_picture(&self, path: &Path) -> Result<Picture, Error> {
        decode_picture(&std::fs::read(path).map_err(|e| err(format!("{}: {e}", path.display())))?)
    }
}

/// A picture file's bytes decoded in Rust.
pub fn decode_picture(bytes: &[u8]) -> Result<Picture, Error> {
    let img = image::load_from_memory(bytes).map_err(|e| err(format!("picture: {e}")))?;
    let rgba = img.into_rgba8();
    let (w, h) = rgba.dimensions();
    Ok(Picture::new(w, h, Layout::Rgba8, rgba.into_raw(), 0))
}

/// This platform's own decoders: AVFoundation on macOS and iOS, Media Foundation on Windows, ffmpeg on Linux; on Android and the web
/// pictures only, until their video backends are written (the web's frames are handed in by the page).
pub fn native() -> Box<dyn Backend> {
    #[cfg(target_vendor = "apple")]
    return Box::new(apple::AvFoundation);
    #[cfg(windows)]
    return Box::new(windows::MediaFoundation);
    #[cfg(all(
        not(target_vendor = "apple"),
        not(target_arch = "wasm32"),
        not(target_os = "android"),
        not(windows)
    ))]
    return Box::new(ffmpeg::Ffmpeg::default());
    #[cfg(target_os = "android")]
    return Box::new(android::MediaCodec);
    #[cfg(target_arch = "wasm32")]
    return Box::new(web::WebCodecs);
}

/// A backend by name (`native`, `ffmpeg`, `avfoundation`), for comparing them on one machine.
pub fn backend(name: &str) -> Result<Box<dyn Backend>, Error> {
    match name {
        "native" => Ok(native()),
        #[cfg(all(
            not(target_arch = "wasm32"),
            not(target_os = "ios"),
            not(target_os = "android")
        ))]
        "ffmpeg" => Ok(Box::new(ffmpeg::Ffmpeg::default())),
        #[cfg(target_vendor = "apple")]
        "avfoundation" => Ok(Box::new(apple::AvFoundation)),
        #[cfg(windows)]
        "mediafoundation" => Ok(Box::new(windows::MediaFoundation)),
        _ => Err(err(format!("no media backend {name:?} on this platform"))),
    }
}

/// The frame (in presentation order) behind each still of a clip at `rate`: still `k` shows the last frame whose time,
/// rounded to the output rate (half away from zero), is at most `k`. This is the choice ffmpeg's fps filter makes, the
/// one `ops/references.ts` (framesOf) gives the stage and renders. Times are compared in whole ticks (`crate::time`), so a
/// frame that lands exactly halfway between two stills rounds as ffmpeg rounds it, with no tolerance.
pub fn still_frames(timing: &Timing, rate: Rate) -> Vec<usize> {
    let shown = &timing.times;
    if shown.is_empty() {
        return vec![];
    }
    let r: Vec<i64> = shown
        .iter()
        .map(|&t| rate.nearest_frame(ticks(t)))
        .collect();
    let first = r[0];
    let count = (rate.nearest_frame(ticks(timing.end)) - first).max(1) as usize;
    let mut frames = Vec::with_capacity(count);
    let (mut k, mut i) = (first, 0);
    while frames.len() < count {
        while i + 1 < r.len() && r[i + 1] <= k {
            i += 1;
        }
        frames.push(i);
        k += 1;
    }
    frames
}

/// The frame times and end of a clip from its samples' presentation times and durations, in any order: sorted, the
/// last one lasting as long as its own duration, or as the gap before it when it has none.
pub fn timing_of(mut samples: Vec<(f64, f64)>) -> Timing {
    samples.sort_by(|a, b| a.0.total_cmp(&b.0));
    let times: Vec<f64> = samples.iter().map(|s| s.0).collect();
    let end = match samples.last() {
        None => 0.0,
        Some(&(t, d)) if d > 0.0 => t + d,
        Some(&(t, _)) if times.len() > 1 => t + (t - times[times.len() - 2]),
        Some(&(t, _)) => t,
    };
    Timing { times, end }
}

struct Clip {
    decoder: Box<dyn Decoder>,
    /// still → frame, per frame rate
    plans: HashMap<Rate, Vec<usize>>,
    /// the frame decoded last, kept: a paused clip, or one slower than the film, asks for it again
    last: Option<(usize, Arc<Picture>)>,
}

/// The pictures and clips a project's frames draw, opened once and kept, with a backend to decode them.
pub struct Media {
    backend: Box<dyn Backend>,
    /// where a relative `src` is looked up (the project's folder)
    root: PathBuf,
    clips: HashMap<String, Result<Clip, Error>>,
    pictures: HashMap<String, Result<Arc<Picture>, Error>>,
    /// pictures a host handed in (the web's page decodes with WebCodecs): by src and still
    given: HashMap<(String, i64), Arc<Picture>>,
    /// colour look-up tables (.cube), read once; a host may hand one in ([`Media::insert_lut`])
    luts: HashMap<String, Result<Arc<Cube>, Error>>,
    svgs: HashMap<String, Result<Arc<crate::svg::Svg>, Error>>,
}

impl Media {
    pub fn new(backend: Box<dyn Backend>, root: impl Into<PathBuf>) -> Self {
        Self {
            backend,
            root: root.into(),
            clips: HashMap::new(),
            pictures: HashMap::new(),
            given: HashMap::new(),
            luts: HashMap::new(),
            svgs: HashMap::new(),
        }
    }

    pub fn backend(&self) -> &'static str {
        self.backend.name()
    }

    fn path(&self, src: &str) -> PathBuf {
        let p = Path::new(src.strip_prefix("file://").unwrap_or(src));
        if p.is_absolute() && p.exists() {
            p.to_path_buf()
        } else {
            self.root.join(src.trim_start_matches('/'))
        }
    }

    /// A picture the host decoded itself, for `src` (a picture: `still` -1; a clip: the still it shows).
    pub fn insert(&mut self, src: &str, still: i64, picture: Picture) {
        self.given
            .insert((src.to_owned(), still), Arc::new(picture));
    }

    /// A picture file, decoded once.
    pub fn picture(&mut self, src: &str) -> Result<Arc<Picture>, Error> {
        if let Some(p) = self.given.get(&(src.to_owned(), -1)) {
            return Ok(p.clone());
        }
        if !self.pictures.contains_key(src) {
            let got = self.backend.open_picture(&self.path(src)).map(Arc::new);
            self.pictures.insert(src.to_owned(), got);
        }
        self.pictures[src].clone()
    }

    /// The backend that decodes a clip: this one's name, or the one it handed the clip to.
    pub fn clip_backend(&mut self, src: &str) -> Result<&'static str, Error> {
        let own = self.backend.name();
        self.clip(src).map(|c| c.decoder.backend().unwrap_or(own))
    }

    /// The clip's size and timing, opening it if it is not open.
    pub fn timing(&mut self, src: &str) -> Result<Timing, Error> {
        self.clip(src).map(|c| c.decoder.timing().clone())
    }

    fn clip(&mut self, src: &str) -> Result<&mut Clip, Error> {
        if !self.clips.contains_key(src) {
            let path = self.path(src);
            let got = self.backend.open_clip(&path).map(|decoder| Clip {
                decoder,
                plans: HashMap::new(),
                last: None,
            });
            self.clips.insert(src.to_owned(), got);
        }
        match self.clips.get_mut(src).unwrap() {
            Ok(c) => Ok(c),
            Err(e) => Err(e.clone()),
        }
    }

    /// The frame a clip shows at still `k` of a composition at `fps` (past its end, its last frame). A decimal rate
    /// means the standard one it is near (29.97: 30000/1001).
    pub fn still(&mut self, src: &str, k: i64, fps: f64) -> Result<Arc<Picture>, Error> {
        let rate = Rate::from_f64(fps);
        if let Some(p) = self.given.get(&(src.to_owned(), k)) {
            return Ok(p.clone());
        }
        let clip = self.clip(src)?;
        let plan = clip
            .plans
            .entry(rate)
            .or_insert_with(|| still_frames(clip.decoder.timing(), rate));
        let Some(&last) = plan.last() else {
            return Err(err(format!("{src} has no video frames")));
        };
        let index = plan.get(k.max(0) as usize).copied().unwrap_or(last);
        if let Some((i, p)) = &clip.last
            && *i == index
        {
            return Ok(p.clone());
        }
        let p = Arc::new(clip.decoder.frame(index)?);
        clip.last = Some((index, p.clone()));
        Ok(p)
    }
}

impl Media {
    /// A .cube file's text the host read itself (the web's page fetches it), for `src`.
    pub fn insert_lut(&mut self, src: &str, text: &str) {
        self.luts
            .insert(src.to_owned(), Cube::parse(text).map(Arc::new));
    }

    /// A colour look-up table (.cube), read once.
    pub fn lut(&mut self, src: &str) -> Result<Arc<Cube>, Error> {
        if !self.luts.contains_key(src) {
            let got = std::fs::read_to_string(self.path(src))
                .map_err(|e| err(format!("{src}: {e}")))
                .and_then(|t| Cube::parse(&t))
                .map(Arc::new);
            self.luts.insert(src.to_owned(), got);
        }
        self.luts[src].clone()
    }

    pub fn insert_svg(&mut self, src: &str, data: &[u8]) {
        self.svgs.insert(
            src.to_owned(),
            crate::svg::Svg::parse(data).map(Arc::new).map_err(err),
        );
    }

    /// An SVG picture, parsed once into the shapes it draws.
    pub fn svg(&mut self, src: &str) -> Result<Arc<crate::svg::Svg>, Error> {
        if !self.svgs.contains_key(src) {
            let got = std::fs::read(self.path(src))
                .map_err(|e| err(format!("{src}: {e}")))
                .and_then(|d| crate::svg::Svg::parse(&d).map(Arc::new).map_err(err));
            self.svgs.insert(src.to_owned(), got);
        }
        self.svgs[src].clone()
    }
}

/// A 3D colour look-up table as a .cube file gives it (Adobe / Resolve): size³ RGB triples, red fastest, and the input
/// range. Its input is display values, as core/grade.ts reads it.
#[derive(Debug)]
pub struct Cube {
    pub id: u64,
    pub size: u32,
    pub data: Vec<[f32; 3]>,
    pub min: [f32; 3],
    pub max: [f32; 3],
}

impl Cube {
    /// Reads a .cube file. A 1D LUT, a size outside 2–128 or a wrong count is an error (as core/grade.ts parseCube).
    pub fn parse(text: &str) -> Result<Cube, Error> {
        let (mut size, mut min, mut max) = (0u32, [0.0f32; 3], [1.0f32; 3]);
        let mut data = Vec::new();
        let three = |rest: &[&str]| -> Result<[f32; 3], Error> {
            let v: Vec<f32> = rest
                .iter()
                .take(3)
                .map(|x| x.parse().unwrap_or(f32::NAN))
                .collect();
            match v[..] {
                [a, b, c] if v.iter().all(|x| x.is_finite()) => Ok([a, b, c]),
                _ => Err(err("the LUT has a value that is not a number")),
            }
        };
        for line in text.lines() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let parts: Vec<&str> = line.split_whitespace().collect();
            match parts[0] {
                "TITLE" => {}
                "LUT_3D_SIZE" => size = parts.get(1).and_then(|x| x.parse().ok()).unwrap_or(0),
                "LUT_1D_SIZE" => return Err(err("a 1D LUT (LUT_1D_SIZE): export it as 3D")),
                "DOMAIN_MIN" => min = three(&parts[1..])?,
                "DOMAIN_MAX" => max = three(&parts[1..])?,
                k if k.starts_with(|c: char| c.is_ascii_digit() || "+-.".contains(c)) => {
                    data.push(three(&parts)?)
                }
                _ => {}
            }
        }
        if !(2..=128).contains(&size) {
            return Err(err(format!("LUT_3D_SIZE must be 2 to 128 (found {size})")));
        }
        if data.len() != (size as usize).pow(3) {
            return Err(err(format!(
                "a {size}³ LUT has {} rows; this one has {}",
                size.pow(3),
                data.len()
            )));
        }
        static NEXT: AtomicU64 = AtomicU64::new(1);
        Ok(Cube {
            id: NEXT.fetch_add(1, Ordering::Relaxed),
            size,
            data,
            min,
            max,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(fps: f64, n: usize) -> Timing {
        Timing {
            times: (0..n).map(|i| i as f64 / fps).collect(),
            end: n as f64 / fps,
        }
    }

    #[test]
    fn a_cube_is_read_red_fastest() {
        let text =
            "TITLE \"t\"\nLUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n";
        let c = Cube::parse(text).unwrap();
        assert_eq!(
            (c.size, c.data[1], c.data[2]),
            (2, [1.0, 0.0, 0.0], [0.0, 1.0, 0.0])
        );
        assert!(Cube::parse("LUT_3D_SIZE 2\n0 0 0\n").is_err());
    }

    #[test]
    fn same_rate_is_one_to_one() {
        assert_eq!(
            still_frames(&at(30.0, 5), Rate::new(30, 1)),
            vec![0, 1, 2, 3, 4]
        );
    }

    #[test]
    fn a_slower_clip_holds_each_frame() {
        // 24 fps in a 60 fps film: 2.5 stills a frame, rounded half away from zero
        let f = still_frames(&at(24.0, 4), Rate::new(60, 1));
        assert_eq!(f.len(), 10);
        assert_eq!(f, vec![0, 0, 0, 1, 1, 2, 2, 2, 3, 3]);
    }

    #[test]
    fn halfway_rounds_up_even_when_floating_point_lands_under_it() {
        // a 24 fps clip in time base 1/12288, as ffmpeg's mp4 muxer writes it: frame 49 is at 25088/12288 s
        let t = Timing {
            times: (0..60).map(|i| (i * 512) as f64 / 12288.0).collect(),
            end: 60.0 * 512.0 / 12288.0,
        };
        let f = still_frames(&t, Rate::new(60, 1));
        assert_eq!((f[122], f[123]), (48, 49));
    }

    #[test]
    fn ntsc_footage_in_an_ntsc_film_is_one_to_one_for_an_hour() {
        // 29.97 footage in time base 1/30000, as cameras write it, in a 30000/1001 film: no drift
        let n = 108_000;
        let t = Timing {
            times: (0..n).map(|i| (i * 1001) as f64 / 30000.0).collect(),
            end: (n * 1001) as f64 / 30000.0,
        };
        let f = still_frames(&t, Rate::from_f64(29.97));
        assert_eq!(f.len(), n);
        assert!(f.iter().enumerate().all(|(k, &i)| k == i));
    }

    #[test]
    fn a_faster_clip_skips_frames() {
        assert_eq!(
            still_frames(&at(60.0, 8), Rate::new(30, 1)),
            vec![0, 2, 4, 6]
        );
    }

    #[test]
    fn timing_sorts_decode_order_and_ends_the_last_frame() {
        let t = timing_of(vec![(0.0, 0.04), (0.08, 0.04), (0.04, 0.04)]);
        assert_eq!(t.times, vec![0.0, 0.04, 0.08]);
        assert!((t.end - 0.12).abs() < 1e-9);
        let t = timing_of(vec![(0.0, 0.0), (0.5, 0.0)]);
        assert!((t.end - 1.0).abs() < 1e-9);
    }
}
