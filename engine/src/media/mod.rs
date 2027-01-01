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
use places::{Places, Start};

mod ahead;
pub use ahead::{Turns, Way};
pub use reading::{Read, files_read};
#[cfg(target_os = "android")]
mod android;
#[cfg(target_vendor = "apple")]
pub mod apple;
pub mod baked;
pub mod cpu;
#[cfg(all(
    not(target_arch = "wasm32"),
    not(target_os = "ios"),
    not(target_os = "android")
))]
mod craft;
#[cfg(all(
    not(target_arch = "wasm32"),
    not(target_os = "ios"),
    not(target_os = "android")
))]
pub mod ffmpeg;
mod inputs;
#[cfg(all(
    feature = "libav",
    not(target_arch = "wasm32"),
    not(target_os = "ios"),
    not(target_os = "android")
))]
pub mod libav;
mod moving;
#[cfg(all(feature = "libav", target_os = "linux"))]
pub(crate) mod nvml;
#[cfg(any(windows, test))]
mod pace;
mod pictures;
pub mod places;
mod proxy;
mod reading;
#[cfg(any(windows, test))]
mod reuse;
mod short;
pub mod staging;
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

impl Error {
    /// Whether the decode was given up ([`CANCELLED`]) rather than failed: the decoder is as good as before.
    pub(crate) fn cancelled(&self) -> bool {
        self.0.contains(CANCELLED)
    }

    /// Whether the system had no memory for it (Windows' E_OUTOFMEMORY, ENOMEM elsewhere): with more left it may work.
    fn out_of_memory(&self) -> bool {
        self.0.contains("0x8007000E") || self.0.contains("Cannot allocate memory")
    }
}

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
    /// 8-bit Y′CbCr 4:2:0, limited range, in this matrix: Y′ rows (width bytes each), then Cb and Cr interleaved at half
    /// width and height (rounded up). A video decoder's own output, turned into RGB on the GPU (`crate::yuv`).
    Nv12(YuvMatrix),
    /// Y′CbCr that NV12 does not describe, laid out as [`crate::yuv::Packed`] says: 16 bits a sample (little-endian, the
    /// value in the top bits: P010 for 10-bit video), full range, 4:2:2 or 4:4:4 chroma, or an alpha plane. A decoder's
    /// own output (Media Foundation's P010, ProRes and DNx from `craft`), turned into RGB on the GPU (`crate::yuv`) as
    /// NV12 is.
    Yuv(crate::yuv::Packed),
}

/// The matrix a Y′CbCr picture was made with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum YuvMatrix {
    Bt709 = 0,
    /// standard definition's
    Bt601 = 1,
    /// BT.2020 / BT.2100, non-constant luminance
    Bt2020 = 2,
}

impl YuvMatrix {
    /// Its luma weights of red and blue (Kr, Kb).
    pub fn k(self) -> (f64, f64) {
        match self {
            Self::Bt709 => (0.2126, 0.0722),
            Self::Bt601 => (0.299, 0.114),
            Self::Bt2020 => (0.2627, 0.0593),
        }
    }
}

impl Layout {
    /// Bytes a pixel of an RGB layout; a Y′CbCr one's sample (its pixels take more: see [`Layout::bytes`]).
    pub fn bytes_per_pixel(self) -> u32 {
        match self {
            Self::Rgba16 => 8,
            Self::Nv12(_) => 1,
            Self::Yuv(p) => 1 + u32::from(p.planes.sixteen),
            _ => 4,
        }
    }

    /// Bytes a picture of `w` × `h` takes.
    pub fn bytes(self, w: u32, h: u32) -> usize {
        match self {
            Self::Nv12(_) => (w * h + w.div_ceil(2) * 2 * h.div_ceil(2)) as usize,
            Self::Yuv(p) => p.bytes(w, h),
            _ => (w * h * self.bytes_per_pixel()) as usize,
        }
    }

    /// Y′CbCr 4:2:0 that NV12 does not describe (a decoder's P010, or full range), its chroma spread linearly as NV12's
    /// is.
    pub fn yuv420(matrix: YuvMatrix, sixteen: bool, full_range: bool) -> Self {
        Self::Yuv(crate::yuv::Packed {
            planes: crate::yuv::Planes {
                matrix,
                sixteen,
                full_range,
                chroma: crate::yuv::Chroma::Linear,
                codes: false,
            },
            sampling: crate::yuv::Sampling::S420,
            alpha: false,
        })
    }

    /// How a Y′CbCr layout's planes are laid out and read (`crate::yuv`); None for an RGB one.
    pub fn yuv(self) -> Option<crate::yuv::Packed> {
        match self {
            Self::Nv12(matrix) => Some(crate::yuv::Packed {
                planes: crate::yuv::Planes::nv12(matrix),
                sampling: crate::yuv::Sampling::S420,
                alpha: false,
            }),
            Self::Yuv(p) => Some(p),
            _ => None,
        }
    }
}

/// 16-bit RGBA rows (rgba64le) with each colour multiplied by its alpha, in place ([`Picture::premultiplied`]).
pub fn premultiply16(rgba: &mut [u8]) {
    for p in rgba.as_chunks_mut::<8>().0 {
        let a = u16::from_le_bytes([p[6], p[7]]) as u64;
        if a < 65535 {
            for i in 0..3 {
                let c = u16::from_le_bytes([p[2 * i], p[2 * i + 1]]) as u64;
                let m = ((c * a + 32767) / 65535) as u16;
                p[2 * i..2 * i + 2].copy_from_slice(&m.to_le_bytes());
            }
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
    /// Its rows, packed; empty when it is on a `surface` or `staged` (read it through [`Picture::packed`]).
    pub pixels: Vec<u8>,
    /// Quarter turns clockwise it is shown with (a phone video recorded upright is stored on its side).
    pub turn: u8,
    /// Its own colour, from its tags: what the renderer converts it from into the working space.
    pub colour: crate::colour::Source,
    /// Original tags when a decoded picture is handed to us before its interpretation.
    pub tags: Option<crate::colour::Source>,
    /// The decoder's own IOSurface-backed buffer, which the renderer samples as a Metal texture with nothing copied
    /// (BGRA), or turns into `layout` on the GPU from its planes (Y′CbCr).
    #[cfg(target_vendor = "apple")]
    pub surface: Option<Surface>,
    /// A frame left on the GPU by Media Foundation's decoder, in a D3D11 texture shared with the renderer's device
    /// (`windows::Shared`), which samples its planes with nothing copied; `pixels` is then empty (read it through
    /// [`Picture::packed`]).
    #[cfg(windows)]
    pub shared: Option<Arc<windows::Shared>>,
    /// A frame NVDEC left in CUDA memory (libav's CUDA decoding), which the renderer copies into its own on the GPU
    /// (`crate::linux_surface`); `pixels` is then empty (read it through [`Picture::packed`]).
    #[cfg(all(feature = "libav", target_os = "linux"))]
    pub cuda: Option<Arc<libav::CudaFrame>>,
    /// Where its pixels go back to when it is dropped, for the next frame to be decoded into.
    pub pool: Option<Pool>,
    /// Its pixels also in a buffer of the renderer's device, copied there on the thread that decoded it, for the
    /// renderer to copy into a texture with nothing done on the drawing thread (`staging`).
    #[cfg(not(target_arch = "wasm32"))]
    pub staged: Option<staging::Staged>,
    /// Every pixel's alpha is full, as its decoder knows (a frame from Y′CbCr without an alpha plane): then
    /// [`Picture::premultiplied`] need not look. False when it may not be, and it is looked at.
    pub opaque: bool,
    /// The file it was read from: a picture's, drawn frame after frame, not a video's, drawn once or twice. It can let
    /// go of its pixels and read them again ([`Picture::light`]).
    pub file: Option<PictureFile>,
    /// Its bytes in the preview's memory ledger, while a video reader holds it or anything after it does
    /// ([`crate::memory`]).
    pub charge: Option<crate::memory::Charge>,
}

/// Pixel buffers kept for reuse: a 4K frame is 33 MB, and fresh memory costs a page fault per page as it is first
/// written (about 14 % of a baked frame's decode on x86 Linux; next to nothing on Apple silicon).
#[derive(Clone, Default)]
pub struct Pool(Arc<std::sync::Mutex<Vec<Vec<u8>>>>);

impl Pool {
    /// The most buffers kept: enough for the frames decoded ahead and the one on screen.
    const KEEP: usize = 16;

    /// A buffer of `len` bytes, kept from an earlier frame when one is that size (its old pixels still in it).
    pub fn take(&self, len: usize) -> Vec<u8> {
        let mut kept = self.0.lock().unwrap();
        match kept.iter().position(|b| b.len() == len) {
            Some(i) => kept.swap_remove(i),
            None => vec![0; len],
        }
    }

    pub(super) fn give(&self, buffer: Vec<u8>) {
        let mut kept = self.0.lock().unwrap();
        if kept.len() < Self::KEEP {
            kept.push(buffer);
        }
    }

    /// How many buffers it keeps now.
    pub fn kept(&self) -> usize {
        self.0.lock().unwrap().len()
    }
}

/// Where a picture's pixels are read again.
#[derive(Clone)]
pub struct PictureFile {
    backend: Arc<dyn Backend>,
    path: PathBuf,
}

#[cfg(test)]
impl Picture {
    /// As read from a picture file, not a clip's.
    pub(crate) fn of_a_file(mut self) -> Self {
        let (backend, path) = (native().into(), PathBuf::from("photo.png"));
        self.file = Some(PictureFile { backend, path });
        self
    }
}

impl Drop for Picture {
    fn drop(&mut self) {
        // a staged picture's pixels went back when they were staged
        if let Some(pool) = self.pool.take().filter(|_| !self.pixels.is_empty()) {
            pool.give(std::mem::take(&mut self.pixels));
        }
    }
}

/// A decoded frame left where the decoder wrote it: an IOSurface-backed, Metal-compatible pixel buffer, BGRA or the
/// decoder's own bi-planar Y′CbCr (8, 10 or 16 bits, 4:2:0, 4:2:2 or 4:4:4, either range:
/// `apple_surface::yuv_format`), with how its planes are read. A Y′CbCr surface is turned into the picture's `layout`
/// on the GPU (`crate::yuv`) or, read through [`Picture::packed`], on the CPU by the same sums.
#[cfg(target_vendor = "apple")]
pub struct Surface(
    pub objc2_core_foundation::CFRetained<objc2_core_video::CVPixelBuffer>,
    /// how a Y′CbCr buffer's planes are read (its matrix, depth, range, chroma); None for BGRA
    pub Option<crate::yuv::Planes>,
);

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
            tags: None,
            #[cfg(target_vendor = "apple")]
            surface: None,
            #[cfg(windows)]
            shared: None,
            #[cfg(all(feature = "libav", target_os = "linux"))]
            cuda: None,
            pool: None,
            #[cfg(not(target_arch = "wasm32"))]
            staged: None,
            opaque: false,
            file: None,
            charge: None,
        }
    }

    /// A frame left on the decoder's pixel buffer, with nothing copied out: `layout` is what it is drawn as (Bgra8 for
    /// a BGRA buffer, Nv12 for an 8-bit 4:2:0 limited-range one, Rgba8 or Rgba16 for any other Y′CbCr one).
    #[cfg(target_vendor = "apple")]
    pub fn on_surface(surface: Surface, layout: Layout, turn: u8) -> Self {
        use objc2_core_video::{CVPixelBufferGetHeight, CVPixelBufferGetWidth};
        let (w, h) = (
            CVPixelBufferGetWidth(&surface.0),
            CVPixelBufferGetHeight(&surface.0),
        );
        let mut p = Self::new(w as u32, h as u32, layout, Vec::new(), turn);
        p.surface = Some(surface);
        p
    }

    /// How its Y′CbCr planes are laid out and read into R′G′B′, as its colour wants them read
    /// ([`crate::yuv::Planes::reading`]); None when it is RGB.
    pub fn yuv(&self) -> Option<crate::yuv::Packed> {
        self.layout.yuv().map(|p| crate::yuv::Packed {
            planes: p.planes.reading(self.colour),
            ..p
        })
    }

    /// This picture, without its pixels: what draws it finds the texture made from them by the same `id`, and reads the
    /// file again where it needs another ([`Picture::whole`]). None for one that cannot be read again.
    pub(crate) fn light(&self) -> Option<Self> {
        let file = self.file.clone().filter(|_| !self.pixels.is_empty())?;
        let mut light = Self::new(self.width, self.height, self.layout, vec![], self.turn);
        light.id = self.id;
        light.colour = self.colour;
        light.tags = self.tags;
        light.opaque = self.opaque;
        light.file = Some(file);
        Some(light)
    }

    /// A [`Picture::light`] one read from its file again; None for one that has its pixels.
    pub(crate) fn whole(&self) -> Result<Option<Self>, Error> {
        let Some(file) = self.file.as_ref().filter(|_| self.pixels.is_empty()) else {
            return Ok(None);
        };
        let again = file.backend.open_picture(&file.path, u64::MAX)?;
        if (again.width, again.height, again.layout) != (self.width, self.height, self.layout) {
            let path = file.path.display();
            return Err(err(format!("{path} changed while it was drawn")));
        }
        Ok(Some(again))
    }

    /// Its rows, packed, as `layout` lays them out: copied off its surface when it is on one.
    pub fn packed(&self) -> Cow<'_, [u8]> {
        #[cfg(target_vendor = "apple")]
        if let Some(s) = &self.surface {
            return Cow::Owned(apple::packed(&s.0, s.1, self.layout));
        }
        #[cfg(windows)]
        if let Some(s) = &self.shared {
            return Cow::Owned(s.packed(self.width, self.height));
        }
        #[cfg(all(feature = "libav", target_os = "linux"))]
        if let Some(f) = &self.cuda {
            return Cow::Owned(f.packed(self.width, self.height));
        }
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(s) = self.staged.as_ref().filter(|_| self.pixels.is_empty()) {
            return Cow::Owned(s.read());
        }
        Cow::Borrowed(&self.pixels)
    }

    /// Its pixels as [`Picture::packed`], with each colour multiplied by its alpha (encoded values times alpha, as a
    /// browser keeps a decoded image): what the GPU filters, so a transparent pixel's colour, black in most PNGs, never
    /// bleeds into the edge it borders when the picture is scaled, turned or mipped. An opaque picture is returned as it
    /// is, with no copy: at once when its decoder says so ([`Picture::opaque`]: video frames, which come every frame),
    /// else once its alphas are seen to be full (most photos; a 4K picture's look is a few ms, its copy tens).
    pub fn premultiplied(&self) -> Cow<'_, [u8]> {
        let packed = self.packed();
        if self.opaque {
            return packed;
        }
        match self.layout {
            Layout::Rgba8 | Layout::Bgra8 => {
                if packed.as_chunks::<4>().0.iter().all(|p| p[3] == 255) {
                    return packed;
                }
                let mut out = packed.into_owned();
                for p in out.as_chunks_mut::<4>().0 {
                    let a = p[3] as u32;
                    if a < 255 {
                        for c in &mut p[..3] {
                            *c = ((*c as u32 * a + 127) / 255) as u8;
                        }
                    }
                }
                Cow::Owned(out)
            }
            Layout::Rgba16 => {
                if packed
                    .as_chunks::<8>()
                    .0
                    .iter()
                    .all(|p| p[6] == 255 && p[7] == 255)
                {
                    return packed;
                }
                let mut out = packed.into_owned();
                premultiply16(&mut out);
                Cow::Owned(out)
            }
            // turned into RGB on the GPU, alpha and all
            Layout::Nv12(_) | Layout::Yuv(_) => packed,
        }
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
#[derive(Debug, Clone, Default, serde::Deserialize)]
pub struct Timing {
    /// Each frame's time in seconds from the stream's start, in presentation order.
    pub times: Vec<f64>,
    /// When the last frame ends.
    pub end: f64,
}

impl Timing {
    /// Frames a second, on average over the clip (30 when it cannot say).
    pub fn rate(&self) -> f64 {
        let n = self.times.len() as f64;
        let span = self.end - self.times.first().copied().unwrap_or(0.0);
        if n > 0.0 && span > 0.0 {
            n / span
        } else {
            30.0
        }
    }
}

/// One open video clip, decoded by a platform's own decoder.
pub trait Decoder {
    fn timing(&self) -> &Timing;
    /// The reader can jump between shots during live playback.
    fn start_preview(&mut self) {}
    /// The backend decoding it, when not the one it was opened with (a codec Media Foundation has no decoder for
    /// goes to ffmpeg).
    fn backend(&self) -> Option<&'static str> {
        None
    }
    /// Bytes a frame it puts out takes in memory; 0 when that is not known before one is decoded (AVFoundation). A
    /// reader that knows none asks for all it wants, room or not.
    fn frame_bytes(&self) -> u64 {
        0
    }
    /// Whether it decodes on the computer's video engine beside others, one frame after another ([`Turns`]). Not said on
    /// macOS, where it was not measured.
    fn on_engine(&self) -> bool {
        false
    }
    /// Whether a frame the playhead jumped away from is given up mid-decode. So for a decoder on the CPU, where it holds
    /// up the frame jumped to for hundreds of milliseconds. Hardware finishes it soon, and a jump back into the same
    /// group of pictures goes on from there: giving it up made such a jump slower (BEAR-PC, two 4K H.264 clips).
    fn gives_up_on_jumps(&self) -> bool {
        false
    }
    /// Frame `index` (in presentation order) of the clip. Asked in increasing order it decodes forward; asked for
    /// one behind, or far ahead, it seeks.
    fn frame(&mut self, index: usize) -> Result<Picture, Error>;
    /// Frame `index` when the playhead is waiting on it (a seek, a clip's first frame): as soon as it can be, on more
    /// threads than one where its decoding splits (baked frames' chunks).
    fn urgent(&mut self, index: usize) -> Result<Picture, Error> {
        self.frame(index)
    }
    /// A flag that, once set, means nothing this decoder is decoding is wanted any more (its reader went): a backend
    /// that decodes forward through many frames to reach one (a seek from a key frame) checks it between them and
    /// gives up ([`CANCELLED`]), so the hardware goes to frames still wanted (#1542). None by default.
    fn cancel_with(&mut self, stop: Arc<std::sync::atomic::AtomicBool>) {
        let _ = stop;
    }
    /// What a decoder on the video engine asks whether to let the clips on screen go first, between the frames it decodes
    /// to reach one ([`Way`]). None by default.
    fn gives_way(&mut self, way: Way) {
        let _ = way;
    }
}

/// What a decoder answers when its reader went, or its playhead jumped away, while it decoded ([`Decoder::cancel_with`]).
pub const CANCELLED: &str = "no longer wanted";

/// A backend's copy of the flag [`Decoder::cancel_with`] hands it, checked between the frames it decodes forward.
#[derive(Default)]
pub(crate) struct Stop(Option<Arc<std::sync::atomic::AtomicBool>>);

impl Stop {
    pub(crate) fn set(&mut self, stop: Arc<std::sync::atomic::AtomicBool>) {
        self.0 = Some(stop);
    }

    /// Err([`CANCELLED`]) once nothing being decoded is wanted any more.
    pub(crate) fn check(&self) -> Result<(), Error> {
        match &self.0 {
            Some(s) if s.load(std::sync::atomic::Ordering::Relaxed) => Err(err(CANCELLED)),
            _ => Ok(()),
        }
    }
}

/// Frames that decode each on its own (baked preview frames): several decoded at once, each by a decoder of its own.
pub trait Frames: Send + Sync {
    fn timing(&self) -> &Timing;
    /// A decoder for one thread; any of them decodes any frame.
    fn decoder(&self) -> Box<dyn Decoder>;
    /// How many decode at once when read ahead.
    fn workers(&self) -> usize {
        crate::parallel::available().saturating_sub(1).clamp(1, 8)
    }
}

/// Sample at half-second intervals through an open, an index scan and a seek.
/// Reserve at most one extra hardware session per interval while a cut overlaps.
pub const PREROLL_STEPS: usize = 3;

/// When a live clip was asked for last ([`Media::next_frame`] lets go of one nobody asks for any more).
struct Request {
    /// the draw it was asked for in
    draw: u64,
    when: crate::clock::Instant,
    /// the look ahead that saw it ([`Looks::count`]); None once a draw showed it
    look: Option<u64>,
    /// when the cut it was seen for comes
    cut: Option<crate::clock::Instant>,
}

/// The looks a player has taken ahead for coming cuts ([`Media::look_ahead`]).
#[derive(Default)]
struct Looks {
    /// the draw it last read ahead in, whether a look was due or not: a player that pauses stops
    draw: u64,
    count: u64,
}

impl Looks {
    /// Whether the clip a look saw may still be coming. A look takes one of the [`PREROLL_STEPS`] times ahead, in
    /// turn, so a clip is asked for again only once its time is looked at again, many draws later on a fast display
    /// (#2778). Two rounds without it say its cut is gone; in one it can fall between two times. Until its cut comes it
    /// is not gone: a clip shorter than the half second between two times is seen by one, and by the next a while later.
    fn expect(&self, request: &Request, draw: u64) -> bool {
        let Some(look) = request.look else {
            return false;
        };
        draw <= self.draw + 2
            && (self.count < look + 2 * PREROLL_STEPS as u64
                || request
                    .cut
                    .is_some_and(|cut| crate::clock::Instant::now() < cut))
    }
}

fn hash_of(it: &impl std::hash::Hash) -> u64 {
    use std::hash::Hasher;
    let mut h = std::hash::DefaultHasher::new();
    it.hash(&mut h);
    h.finish()
}

/// A clip a look saw a cut to, whose first frames are not asked of a reader yet: it was refused a place, or is still
/// opening ([`Media::look_ahead`]).
struct Waiting {
    src: String,
    element: String,
    k: i64,
    fps: f64,
    cut: crate::clock::Instant,
    /// the look that saw it ([`Looks::count`])
    look: u64,
    /// the clips on screen with it at the time looked at
    beside: Arc<[Stream]>,
}

/// `lead` seconds from now, or none for a time gone by.
fn ahead(lead: f64) -> std::time::Duration {
    std::time::Duration::from_secs_f64(lead.max(0.0))
}

/// A platform's decoders. Shared with the threads that decode ahead ([`Pace`]), each of which opens its own clip.
pub trait Backend: Send + Sync {
    fn name(&self) -> &'static str;
    /// Whether the host decodes for it (the web): a clip or picture not handed in is asked for ([`Media::wants`],
    /// `open`) rather than opened here.
    fn fed(&self) -> bool {
        false
    }
    /// A clip's decoder. `colour`, when said (a colour interpretation, [`Media::interpret`]), is the clip's colour in
    /// place of its tags': its frames carry it, and are read as it needs (a camera Log clip's in all its bits, as its
    /// Y′CbCr planes, which the renderer reads as code values: `yuv::Planes::reading`).
    fn open_clip(
        &self,
        path: &Path,
        colour: Option<crate::colour::Source>,
    ) -> Result<Box<dyn Decoder>, Error>;
    /// The hardware decoder's places, where this backend shares them out.
    fn places(&self) -> Option<&'static Places> {
        None
    }
    /// Whether a clip coming into view may open a decoder now: a place free on the hardware decoder or among the
    /// software decoders ([`places`]), only among the software ones when `software` (its file decoded in software
    /// before: a codec the hardware does not take). Asking counts the clip, named by `clip`, turned away, so the places
    /// may grow. A backend whose decoders the computer does not share out (the web's, the system's own) always has
    /// room.
    fn has_room(&self, clip: u64, software: bool) -> bool {
        let _ = (clip, software);
        true
    }
    /// The incoming element can overlap a full screen of outgoing decoders until the cut.
    fn open_preroll(
        &self,
        path: &Path,
        colour: Option<crate::colour::Source>,
        start: Start,
    ) -> Result<Box<dyn Decoder>, Error> {
        let _ = start;
        self.open_clip(path, colour)
    }
    /// A picture file. One of more than `most` bytes may come without its pixels, as only its size and colour are asked.
    fn open_picture(&self, path: &Path, most: u64) -> Result<Picture, Error> {
        decode_picture_within(&crate::files::read(path).map_err(err)?, most)
    }
    /// Where its clips' decoders take turns with others' ([`ahead::Turns`]): the process's own, which every backend
    /// decoding on this computer's cores and decoders shares.
    fn turns(&self) -> Arc<Turns> {
        Turns::shared()
    }
}

/// A picture file's bytes decoded in Rust, its colour read from its embedded ICC profile ([`picture_colour`]).
pub fn decode_picture(bytes: &[u8]) -> Result<Picture, Error> {
    decode_picture_within(bytes, u64::MAX)
}

/// [`decode_picture`], or the picture without its pixels if they are more than `most` bytes: reading what it is takes
/// next to nothing, decoding a photo of 12 megapixels 70 to 100 ms.
fn decode_picture_within(bytes: &[u8], most: u64) -> Result<Picture, Error> {
    use image::ImageDecoder;
    let fail = |e: image::ImageError| err(format!("picture: {e}"));
    let mut decoder = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| err(format!("picture: {e}")))?
        .into_decoder()
        .map_err(fail)?;
    let colour = decoder
        .icc_profile()
        .ok()
        .flatten()
        .and_then(|icc| crate::colour::Source::from_icc(&icc))
        .unwrap_or_default();
    let (w, h) = decoder.dimensions();
    let pixels = if Layout::Rgba8.bytes(w, h) as u64 > most {
        vec![]
    } else {
        image::DynamicImage::from_decoder(decoder)
            .map_err(fail)?
            .into_rgba8()
            .into_raw()
    };
    let mut p = Picture::new(w, h, Layout::Rgba8, pixels, 0);
    p.colour = colour;
    Ok(p)
}

/// A picture file's colour, from the ICC profile it carries (a phone's photo is often Display P3), without decoding its
/// pixels: what the web's page tells the engine of a picture the browser decoded with no colour conversion. sRGB when
/// it carries none, or one the renderer does not convert from ([`crate::colour::Source::from_icc`]).
pub fn picture_colour(bytes: &[u8]) -> crate::colour::Source {
    use image::ImageDecoder;
    image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .ok()
        .and_then(|r| r.into_decoder().ok())
        .and_then(|mut d| d.icc_profile().ok().flatten())
        .and_then(|icc| crate::colour::Source::from_icc(&icc))
        .unwrap_or_default()
}

/// This platform's own decoders: AVFoundation on macOS and iOS, Media Foundation on Windows; on Linux the FFmpeg libraries
/// in process when built with `libav`, else the ffmpeg process; on Android and the web pictures only, until their video
/// backends are written (the web's frames are handed in by the page).
pub fn native() -> Box<dyn Backend> {
    #[cfg(target_vendor = "apple")]
    return Box::new(apple::AvFoundation);
    #[cfg(windows)]
    windows::warm();
    #[cfg(windows)]
    return Box::new(windows::MediaFoundation);
    #[cfg(all(
        not(target_vendor = "apple"),
        not(target_arch = "wasm32"),
        not(target_os = "android"),
        not(windows)
    ))]
    {
        #[cfg(feature = "libav")]
        return Box::new(libav::Libav::default());
        #[cfg(not(feature = "libav"))]
        return Box::new(ffmpeg::Ffmpeg::default());
    }
    #[cfg(target_os = "android")]
    return Box::new(android::MediaCodec);
    #[cfg(target_arch = "wasm32")]
    return Box::new(web::WebCodecs);
}

/// A backend by name (`native`, `ffmpeg`, `libav`, `avfoundation`), for comparing them on one machine.
pub fn backend(name: &str) -> Result<Box<dyn Backend>, Error> {
    match name {
        "native" => Ok(native()),
        #[cfg(all(
            not(target_arch = "wasm32"),
            not(target_os = "ios"),
            not(target_os = "android")
        ))]
        "ffmpeg" => Ok(Box::new(ffmpeg::Ffmpeg::default())),
        #[cfg(all(
            feature = "libav",
            not(target_arch = "wasm32"),
            not(target_os = "ios"),
            not(target_os = "android")
        ))]
        "libav" => Ok(Box::new(libav::Libav::default())),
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
/// The planes a camera Log clip decoded by FFmpeg (the `ffmpeg` and `libav` backends) is handed on in, from its pixel
/// format's name: Y′CbCr as recorded, its own range and sampling, which the renderer reads as code values
/// (yuv::Planes::reading). 16 bits for a clip deeper than 8, whose samples swscale shifts into the top bits; an 8-bit
/// clip stays 8-bit (NV12, NV16 or NV24), because swscale widens 8-bit 4:2:0 to 16 bits by repeating its bits
/// (v·257, 4:2:2 and 4:4:4 by a shift), which read in 8-bit steps of 256 put chroma half a code off its centre: a
/// tint on every neutral grey, grown by the Log curve. `space` is FFmpeg's name for the file's matrix; untagged it is
/// BT.709, which cameras record their gamuts with, not the BT.601 FFmpeg takes for other untagged video.
#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn log_planes(
    pix: &str,
    even: bool,
    space: Option<&str>,
    full_range: bool,
) -> crate::yuv::Packed {
    use crate::yuv::{Chroma, Packed, Planes, Sampling};
    let matrix = match space {
        Some("bt2020nc" | "bt2020c") => YuvMatrix::Bt2020,
        Some("smpte170m" | "bt470bg") => YuvMatrix::Bt601,
        _ => YuvMatrix::Bt709,
    };
    let sampling = if pix.contains("444") {
        Sampling::S444
    } else if pix.contains("422") && even {
        Sampling::S422
    } else {
        Sampling::S420
    };
    Packed {
        planes: Planes {
            matrix,
            // deeper formats are named for their byte order (yuv420p10le, p010le); 8-bit ones are not
            sixteen: pix.ends_with("le") || pix.ends_with("be"),
            full_range,
            chroma: Chroma::Linear,
            codes: false,
        },
        sampling,
        alpha: false,
    }
}

/// What a backend read from a file once without decoding it (its frames' times, a sample table), kept for the process
/// and shared by every clip that opens the file again while it is unchanged (the same length and modification time).
/// A preview opens a file once per element that shows it: eight tracks cutting between four 4K files opened them 104
/// times, each read through to the end for its times, and some 40 of those reads at once kept every reader waiting
/// (#1542). Readers of one file that come together wait for the first one's read rather than read it again. A read
/// that fails is not kept. `backend` keeps one backend's reading apart from another's of the same file.
pub(crate) fn scanned<T: Clone + Send + Sync + 'static>(
    backend: &'static str,
    path: &Path,
    scan: impl FnOnce() -> Result<T, Error>,
) -> Result<T, Error> {
    use std::any::{Any, TypeId};
    use std::sync::{Mutex, OnceLock};
    type Key = (
        TypeId,
        &'static str,
        PathBuf,
        u64,
        Option<std::time::SystemTime>,
    );
    type Slot = Arc<Mutex<Option<Arc<dyn Any + Send + Sync>>>>;
    /// Files kept at most; past them, the ones kept are dropped (a film rarely shows more).
    const KEEP: usize = 256;
    static SCANNED: OnceLock<Mutex<HashMap<Key, Slot>>> = OnceLock::new();
    let Ok(meta) = std::fs::metadata(path) else {
        return scan();
    };
    let key = (
        TypeId::of::<T>(),
        backend,
        path.to_path_buf(),
        meta.len(),
        meta.modified().ok(),
    );
    let slot = {
        let mut all = SCANNED.get_or_init(Default::default).lock().unwrap();
        if all.len() >= KEEP && !all.contains_key(&key) {
            all.clear();
        }
        all.entry(key).or_default().clone()
    };
    let mut kept = slot.lock().unwrap();
    if let Some(t) = kept.as_ref().and_then(|v| v.downcast_ref::<T>()) {
        return Ok(t.clone());
    }
    let t = scan()?;
    *kept = Some(Arc::new(t.clone()));
    Ok(t)
}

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

/// How a clip's frames are decoded: when asked, or ahead of the frames asked for on a thread of the clip's own.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Pace {
    /// Each frame decoded when it is asked for (tools, and tests that count what is decoded).
    #[default]
    Asked,
    /// Every frame, in order, a few decoded ahead while the frame before is drawn and encoded: an export.
    Every,
    /// Against the clock, as a preview plays: show the latest frame ready and keep decoding forward.
    Live,
}

/// How many frames are asked for ahead of the one drawn: the stage reads up to 6 at once.
pub const AHEAD: usize = 6;

/// Frames of a clip the last draws still hold beside the one it shows: the painter keeps the picture drawn before
/// (`Painter::held`), and the renderer a texture's source picture until it is replaced. They count in the ledger, so a
/// reader's share leaves room for them: without, 16 tracks of 4K went 25-30 % past the budget (BEAR-PC).
pub(super) const HELD_BY_DRAWS: usize = 2;

/// A clip coming into view in real time shows a frame from the one it came in at for this many frames; past them (a
/// jump), from the one drawn. As far as a native reader decodes forward rather than seek (ahead.rs `FORWARD`).
const ENTERING: usize = 48;

enum Source {
    Asked(Box<dyn Decoder>),
    Ahead(Box<ahead::Reader>),
    /// decoded by the host, which hands frames in as they come (the web's WebCodecs driver): ask and take
    Fed(Fed),
}

/// A clip the host decodes (docs/decisions/web.md, section 4): the engine asks for frames ([`Media::wants`]) and takes
/// those handed in ([`Media::put_frame`]); one not here yet is held by the frame shown last.
struct Fed {
    timing: Timing,
    frames: std::collections::BTreeMap<usize, Arc<Picture>>,
    /// All offsets used by this drawing, including hits on the last picture.
    used: std::collections::BTreeSet<usize>,
    /// the frames asked for since the host last read them, in the order wanted
    wanted: Vec<usize>,
    /// a frame drawn since the host last read them was not here: it showed an earlier one, or nothing
    waited: bool,
}

/// Normal cache budget. A drawing with more distinct offsets needs one picture per offset until it completes.
const FED_KEEP: usize = 3 * AHEAD;

impl Fed {
    fn ask(&mut self, frames: impl IntoIterator<Item = usize>) {
        for i in frames {
            if !self.wanted.contains(&i) {
                self.wanted.push(i);
            }
        }
    }

    /// A readback shares one source across elements. Trimming while visiting one
    /// element can evict a picture another element needs on this very draw.
    fn finish_draw(&mut self) {
        if self.used.len() > 1 {
            // Spend spare slots on the nearest frames across all offsets. Do not
            // send the decoder back to an earlier offset for speculative work.
            self.wanted.retain(|i| !self.used.contains(i));
            self.wanted.sort_unstable_by_key(|&i| {
                let distance = self
                    .used
                    .range(..=i)
                    .next_back()
                    .map_or(usize::MAX, |start| i - start);
                (distance, i)
            });
            self.wanted
                .truncate(FED_KEEP.saturating_sub(self.used.len()));
            self.frames
                .retain(|i, _| self.used.contains(i) || self.wanted.contains(i));
            if self.waited {
                self.wanted.clear();
                self.wanted.extend(&self.used);
            } else {
                self.wanted.sort_unstable();
            }
        } else if let Some(&index) = self.used.first() {
            self.trim(index);
        } else {
            // A cut can leave an oversized drawing with no next sample from this source.
            while self.frames.len() > FED_KEEP {
                self.frames.pop_last();
            }
        }
        self.used.clear();
        self.wanted.retain(|i| !self.frames.contains_key(i));
    }

    /// Lets go of frames far behind `index`, and of the farthest ahead when more than [`FED_KEEP`] are kept.
    fn trim(&mut self, index: usize) {
        let behind = index.saturating_sub(AHEAD);
        self.frames.retain(|&i, _| i >= behind);
        while self.frames.len() > FED_KEEP {
            let far = *self.frames.keys().next_back().unwrap();
            if far <= index {
                break;
            }
            self.frames.remove(&far);
        }
    }
}

/// A fed clip's frames asked for ([`Media::wants`]).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Wanted {
    pub src: String,
    /// Playback only. A host may supply proxy frames for this element, never for a readback.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub preview: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reading: Option<String>,
    pub frames: Vec<usize>,
    /// a frame drawn was not there
    pub waited: bool,
    /// the host has not handed it in at all: a clip to open ([`Media::feed`]) or a picture to decode
    /// ([`Media::insert`]); `frames` is then empty
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub open: bool,
}

/// What [`Media::still`] answers for a fed clip whose frame has not been handed in, with nothing shown before it.
pub const PENDING: &str = "not decoded yet";

impl Source {
    fn timing(&self) -> &Timing {
        match self {
            Source::Asked(d) => d.timing(),
            Source::Ahead(r) => r.timing(),
            Source::Fed(f) => &f.timing,
        }
    }
    fn backend(&self) -> Option<&'static str> {
        match self {
            Source::Asked(d) => d.backend(),
            Source::Ahead(r) => r.backend(),
            Source::Fed(_) => Some("host"),
        }
    }
}

/// A live video element has its own cursor, even when another element draws the same file.
#[derive(Clone, Debug, Eq, Hash, PartialEq, Ord, PartialOrd)]
struct Stream {
    /// None uses the project. A layer may request the original or its own preset.
    reading: Option<String>,
    src: String,
    element: String,
}

impl Stream {
    fn file(src: &str) -> Self {
        Self {
            reading: None,
            src: src.into(),
            element: String::new(),
        }
    }
}

struct Clip {
    decoder: Source,
    /// still → frame, per frame rate
    plans: HashMap<Rate, Vec<usize>>,
    /// the frame decoded last, kept: a paused clip, or one slower than the film, asks for it again
    last: Option<(usize, Arc<Picture>)>,
    /// the drawn frame ([`Media::next_frame`]) it was last asked for in
    drawn: u64,
    /// the drawn frame an export is known to need it in ([`Media::due_in`])
    due: u64,
    /// in a real-time preview, the frame it came into view at while none from there is back yet
    entering: Option<usize>,
    /// the frame it showed at its last draw, and since when it has shown it ([`Steadiness`])
    showing: Option<(usize, crate::clock::Instant)>,
}

/// How steadily the clips drawn moved, for a bench (`moga-play`): the longest a clip in view held one picture, and how
/// far each clip moved from one picture to the next, in its source frames. A preview that keeps up moves 1 at a
/// time; one dropping frames evenly moves by a steady 2 or 3; one holding a picture until its decoder catches up
/// holds long and then moves far.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Steadiness {
    pub longest_hold_ms: f64,
    /// moves of 1, 2, 3, 4 to 7, and 8 or more source frames (a move back, a jump, is not counted)
    pub moves: [u64; 5],
}

/// Where `src` is: an absolute path that exists as it is, anything else under `root` (the project's folder).
fn path_in(root: &Path, src: &str) -> PathBuf {
    let p = Path::new(src.strip_prefix("file://").unwrap_or(src));
    if p.is_absolute() && p.exists() {
        p.to_path_buf()
    } else {
        root.join(src.trim_start_matches('/'))
    }
}

/// The colour interpretations a project keeps with its files: `library/media.json`'s entries (ops/media-ids.ts
/// `MediaEntry`), each with its `path` (under the project, or absolute for a linked video) and, when a person or its
/// metadata said what it was recorded in, `colour` (an interpretation's id, `colour::camera`). By the file's path, so
/// a film naming the file by any of its paths finds it.
struct ProjectColours {
    /// when the table was written, as read; None when there is none
    modified: Option<std::time::SystemTime>,
    /// a colour interpretation's id, or `ocio:` and a space of the project's config ([`inputs::Inputs::resolve`])
    by_path: HashMap<PathBuf, String>,
}

impl ProjectColours {
    fn read(root: &Path, file: &Path, modified: Option<std::time::SystemTime>) -> Self {
        #[derive(serde::Deserialize)]
        struct Entry {
            path: String,
            colour: Option<String>,
        }
        let mut by_path = HashMap::new();
        let table = std::fs::read(file).ok().map(|bytes| {
            serde_json::from_slice::<HashMap<String, Entry>>(&bytes)
                .map_err(|e| eprintln!("moga-gpu: {}: {e}", file.display()))
        });
        if let Some(Ok(table)) = table {
            for (_, e) in table {
                if let Some(colour) = e.colour {
                    by_path.insert(path_in(root, &e.path), colour);
                }
            }
        }
        Self { modified, by_path }
    }
}

/// What a host said a file was recorded in.
#[derive(Clone, Debug, PartialEq)]
enum Said {
    Source(crate::colour::Source),
    /// a colour interpretation's id, or `ocio:` and a config's space, resolved through [`inputs::Inputs`]
    Id(String),
}

/// The pictures and clips a project's frames draw, opened once and kept, with a backend to decode them.
pub struct Media {
    backend: Arc<dyn Backend>,
    pace: Pace,
    /// where a relative `src` is looked up (the project's folder)
    root: PathBuf,
    /// the folder whose moga.json and library/media.json say how its files are read ([`Media::settings`])
    settings: PathBuf,
    clips: HashMap<Stream, Result<Clip, Error>>,
    /// clips the host made of frames it named (baked preview frames), by src
    frames: HashMap<String, Arc<dyn Frames>>,
    /// clips being opened off the drawing thread for a coming cut ([`Media::preroll`]), by src
    opening: HashMap<Stream, std::sync::mpsc::Receiver<Result<ahead::Reader, Error>>>,
    /// clips moving to another file of theirs, as the preview rests ([`Media::rest`])
    moves: moving::Moves,
    /// which file each clip is read from ([`Media::file_read`])
    reading: reading::Reading,
    requested: HashMap<Stream, Request>,
    looks: Looks,
    /// the clips on screen at the time the last look was at ([`Media::seen_together`])
    seen: Arc<[Stream]>,
    waiting: Vec<Waiting>,
    /// of the clips in `opening`, those opened with a place on the hardware decoder
    seated: std::collections::HashSet<Stream>,
    /// clips opened in software for a coming cut because the places were all for those beside them, with the cap then
    /// and the frame last drawn
    past_cap: HashMap<Stream, (usize, i64)>,
    retiring: Vec<std::thread::JoinHandle<()>>,
    pictures: pictures::Pictures,
    /// colour interpretations the host said ([`Media::interpret`], [`Media::interpret_id`]), by the file's path
    interpretations: HashMap<PathBuf, Said>,
    /// the project's colour configuration, for files read in one of its spaces
    inputs: inputs::Inputs,
    /// The reference preview alone may bypass the project interpretation while a press lasts.
    original: Option<PathBuf>,
    /// the project's own, from its media table ([`ProjectColours`]); None until first read
    project_colours: Option<ProjectColours>,
    /// frames drawn so far, counted by [`Media::next_frame`]
    frame: u64,
    /// pictures a host handed in (the web's page decodes with WebCodecs): by src and still
    given: HashMap<(String, i64), Arc<Picture>>,
    /// colour look-up tables (.cube), read once; a host may hand one in ([`Media::insert_lut`])
    luts: HashMap<String, Result<Arc<Cube>, Error>>,
    svgs: HashMap<String, Result<Arc<crate::svg::Svg>, Error>>,
    /// clips and pictures a fed backend was asked for that the host has not handed in
    unopened: std::collections::BTreeSet<Stream>,
    pub(crate) host_preview: bool,
    /// frames read back since a preview's last draw (a bake's or a check's `pixels`): they are not the preview's
    /// frames, so the clips it shows do not age by them ([`Media::next_frame`])
    readbacks: u64,
    /// a live preview that never waits on a clip coming into view ([`Media::set_real_time`])
    real_time: bool,
    /// clips coming into view that had no frame yet: in the draw being drawn, and in the one before
    entering: (usize, usize),
    /// how the clips drawn in the draw being drawn kept to the clock ([`Media::timeliness`])
    timely: Timeliness,
    /// counted only for a bench that asks ([`Media::measure_steadiness`])
    steady: Option<Steadiness>,
    arrivals: Arc<ahead::Arrivals>,
    /// what the clips' readers hold ahead counts here, and stays within its budget ([`crate::memory`])
    ledger: Arc<crate::memory::Ledger>,
    /// what the system has left ([`crate::memory::left`])
    left: Arc<dyn Fn() -> Option<u64> + Send + Sync>,
    /// the clips an export may keep open with that
    kept: short::Kept,
    /// why the frame being drawn is not whole for want of memory ([`Media::short`])
    short: Option<String>,
    /// the frame whose clips open in software ([`Media::leave_gpu`])
    off_gpu: Option<u64>,
    /// videos and pictures the frame being drawn asked for so far, for what is said when they do not fit
    /// ([`Media::short`], [`Media::shows`])
    shown_files: Vec<String>,
}

/// How the video clips of one draw kept to the clock: drawn at their own frame, drawn behind it (a frame from before,
/// while their decoder catches up), or not drawn yet (in real time, a clip whose frame is not back).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Timeliness {
    pub exact: u32,
    pub behind: u32,
    pub waiting: u32,
}

impl Timeliness {
    /// Every clip drawn showed its own frame (and one was drawn).
    pub fn on_time(&self) -> bool {
        self.exact > 0 && self.behind == 0 && self.waiting == 0
    }
}

/// Clips still opening are waited for, so their decode threads are joined (their readers dropped) before the media
/// goes: a decoder is never freed while the process takes down what it uses.
impl Drop for Media {
    fn drop(&mut self) {
        for (_, opening) in self.opening.drain() {
            let _ = opening.recv();
        }
        self.moves.end();
        for worker in self.retiring.drain(..) {
            let _ = worker.join();
        }
    }
}

impl Media {
    pub fn new(backend: Box<dyn Backend>, root: impl Into<PathBuf>) -> Self {
        let root = root.into();
        Self {
            backend: Arc::from(backend),
            pace: Pace::Asked,
            settings: root.clone(),
            root,
            clips: HashMap::new(),
            frames: HashMap::new(),
            opening: HashMap::new(),
            moves: Default::default(),
            reading: Default::default(),
            requested: HashMap::new(),
            looks: Looks::default(),
            seen: Arc::new([]),
            waiting: Vec::new(),
            seated: Default::default(),
            past_cap: HashMap::new(),
            retiring: Vec::new(),
            frame: 0,
            pictures: Default::default(),
            interpretations: HashMap::new(),
            inputs: inputs::Inputs::default(),
            original: None,
            project_colours: None,
            given: HashMap::new(),
            luts: HashMap::new(),
            svgs: HashMap::new(),
            unopened: Default::default(),
            host_preview: false,
            readbacks: 0,
            real_time: false,
            entering: (0, 0),
            timely: Timeliness::default(),
            steady: None,
            arrivals: Arc::default(),
            ledger: crate::memory::Ledger::shared(),
            left: Arc::new(crate::memory::left::left),
            short: None,
            off_gpu: None,
            shown_files: vec![],
            kept: short::Kept::default(),
        }
    }

    /// Reads the project's settings (moga.json's colour, library/media.json's colours) from `dir`, a copy of them as
    /// they were, while its files are still found in the project: an export draws all of its frames with the settings
    /// it began with.
    pub fn settings(mut self, dir: impl Into<PathBuf>) -> Self {
        self.settings = dir.into();
        self
    }

    /// Counts what the clips' readers hold in `ledger`, within its budget, rather than the process's shared one
    /// (clips opened from now on).
    pub fn with_ledger(mut self, ledger: Arc<crate::memory::Ledger>) -> Self {
        self.ledger = ledger;
        self
    }

    /// The ledger what the clips' readers hold is counted in.
    pub fn ledger(&self) -> &Arc<crate::memory::Ledger> {
        &self.ledger
    }

    pub fn backend(&self) -> &'static str {
        self.backend.name()
    }

    /// How clips opened from now on are decoded. On the web (no threads) always as asked.
    pub fn pace(mut self, pace: Pace) -> Self {
        if crate::parallel::threads() {
            self.pace = pace;
        }
        self
    }

    pub(crate) fn host_decodes(&self) -> bool {
        self.backend.fed()
    }

    fn stream(&self, src: &str, element: &str) -> Stream {
        let mut key = Stream::file(src);
        if (self.pace == Pace::Live || self.host_preview) && !self.frames.contains_key(src) {
            key.element = element.into();
        }
        key
    }

    fn path(&self, src: &str) -> PathBuf {
        path_in(&self.root, src)
    }

    /// Check a file-backed export without opening a decoder or consulting preview copies.
    pub fn require_original(&self, src: &str) -> Result<(), Error> {
        let path = self.path(src);
        if !path.is_file() {
            return Err(err(format!("missing original video {src}")));
        }
        std::fs::File::open(path)
            .map(drop)
            .map_err(|e| err(format!("cannot read original video {src}: {e}")))
    }

    /// Whether `e`, the answer for a frame of video `src`, says no decoder draws it: not that its file is gone, nor that
    /// its frame is still to come (a host decoding for the engine says what it cannot decode itself).
    pub(crate) fn undecoded(&self, src: &str, e: &Error) -> bool {
        !self.host_decodes()
            && e.0 != PENDING
            && !e.cancelled()
            && self.require_original(src).is_ok()
    }

    /// What `src` was recorded in when its tags do not say (a colour interpretation, `colour::camera`), or None to go
    /// by its tags again: its clips and picture open again with it, and frames the host decodes take it. The host says
    /// it for each file the project interprets, by any src that names the file (`media/x.mov`, `/media/x.mov`).
    pub fn interpret(&mut self, src: &str, colour: Option<crate::colour::Source>) {
        self.said(src, colour.map(Said::Source));
    }

    /// [`Media::interpret`] by what the project writes (`library/media.json` `colour`): a colour interpretation's
    /// id, or `ocio:` and a space of the project's colour configuration ([`Media::set_colour_config`]). An id that
    /// names nothing draws the file by its tags.
    pub fn interpret_id(&mut self, src: &str, id: Option<&str>) {
        self.said(src, id.map(|i| Said::Id(i.to_owned())));
    }

    fn said(&mut self, src: &str, colour: Option<Said>) {
        let path = self.path(src);
        let before = match colour.clone() {
            Some(c) => self.interpretations.insert(path.clone(), c),
            None => self.interpretations.remove(&path),
        };
        if before == colour {
            return;
        }
        self.forget_source(path);
    }

    /// The colour configuration files are read through when they name one of its spaces (`ocio:<space>`), with the
    /// working space its conversions end in; None for MOGA's built-in colour management. For an engine that reads no
    /// files (the web's): a native one reads the config its project's moga.json names. Every picture and clip is
    /// opened again.
    pub fn set_colour_config(&mut self, config: Option<(moga_format::ocio::Config, String)>) {
        self.inputs.set(config);
        self.forget_all();
    }

    /// Whether the project has a colour configuration its files may be read through.
    pub fn has_colour_config(&mut self) -> bool {
        self.read_project_colours(false);
        self.inputs.has_config()
    }

    /// The colour configuration the engine reads through now, and the working space its conversions end in (natively
    /// read again from moga.json when that changed).
    pub fn colour_config(&mut self) -> Option<(&Arc<moga_format::ocio::Config>, &str)> {
        self.read_project_colours(true);
        self.inputs.config()
    }

    /// What a layer said to be recorded in `id` (its `logPreset`) is drawn from, resolved as a file's own is.
    pub(crate) fn resolve_colour(&mut self, id: &str) -> Option<crate::colour::Source> {
        self.read_project_colours(false);
        self.inputs.resolve(id)
    }

    /// The config's conversion from the working space into `space` (without `ocio:`), for a layer's colour space
    /// transform ([`inputs::Inputs::target`]).
    pub(crate) fn cst_target(&mut self, space: &str) -> Option<Arc<moga_format::ocio::Program>> {
        self.read_project_colours(false);
        self.inputs.target(space)
    }

    /// The config's input a picture's [`crate::colour::InputRef::program`] names.
    pub(crate) fn input(&self, program: u64) -> Option<&Arc<moga_format::ocio::Input>> {
        self.inputs.get(program)
    }

    /// Lets go of every clip and picture it has open; the next frame opens what it shows again.
    pub fn let_go_of_all(&mut self) {
        self.forget_all();
    }

    fn forget_all(&mut self) {
        self.clips.clear();
        self.opening.clear();
        self.forget_moves(|_| true);
        self.pictures.clear();
        self.given.clear();
    }

    pub(crate) fn preview_original(&mut self, src: &str, held: bool) {
        let next = held.then(|| self.path(src));
        if self.original == next {
            return;
        }
        if let Some(previous) = self.original.take() {
            self.forget_source(previous);
        }
        if let Some(path) = next {
            self.forget_source(path.clone());
            self.original = Some(path);
        }
    }

    fn forget_source(&mut self, path: PathBuf) {
        // the file by any src that names it
        let root = self.root.clone();
        let hit = |s: &str| path_in(&root, s) == path;
        self.clips.retain(|key, _| !hit(&key.src));
        self.opening.retain(|key, _| !hit(&key.src));
        self.forget_moves(|key| hit(&key.src));
        self.pictures.retain(|s| !hit(s));
        self.given.retain(|(s, _), _| !hit(s));
    }

    /// `picture` in `src`'s colour interpretation, if it has one.
    fn interpreted(&mut self, src: &str, mut picture: Picture) -> Picture {
        if let Some(c) = self.colour_of(src) {
            picture.tags = Some(picture.colour);
            picture.colour = c;
        }
        picture
    }

    /// `src`'s colour interpretation: the one the host said ([`Media::interpret`]), else the project's
    /// ([`ProjectColours`]).
    fn colour_of(&mut self, src: &str) -> Option<crate::colour::Source> {
        let path = self.path(src);
        if self.original.as_ref() == Some(&path) {
            return None;
        }
        let id = match self.interpretations.get(&path) {
            Some(Said::Source(c)) => return Some(*c),
            Some(Said::Id(id)) => id.clone(),
            None => self.project_colours.as_ref()?.by_path.get(&path)?.clone(),
        };
        self.inputs.resolve(&id)
    }

    /// [`Media::colour_of`], with the project's media table read if it has not been yet.
    fn colour_for(&mut self, src: &str) -> Option<crate::colour::Source> {
        self.read_project_colours(false);
        self.colour_of(src)
    }

    /// Reads the project's media table for its colour interpretations: the first time, or with `again`, once more if
    /// the file changed since. A file whose interpretation changed has its clips and picture opened again. A backend
    /// the host feeds reads no files: its host says each one ([`Media::interpret`]).
    fn read_project_colours(&mut self, again: bool) {
        if self.backend.fed() || (self.project_colours.is_some() && !again) {
            return;
        }
        #[cfg(not(target_arch = "wasm32"))]
        if self.inputs.read(&self.root, &self.settings) && self.project_colours.is_some() {
            // the config changed: every file naming one of its spaces reads again
            self.forget_all();
        }
        let file = self.settings.join("library").join("media.json");
        let modified = std::fs::metadata(&file).and_then(|m| m.modified()).ok();
        if let Some(was) = &self.project_colours
            && was.modified == modified
        {
            return;
        }
        let read = ProjectColours::read(&self.root, &file, modified);
        let before = self.project_colours.replace(read);
        let Some(before) = before else { return };
        let now = &self.project_colours.as_ref().unwrap().by_path;
        let changed: std::collections::HashSet<PathBuf> = before
            .by_path
            .iter()
            .filter(|(p, c)| now.get(*p) != Some(*c))
            .map(|(p, _)| p)
            .chain(
                now.iter()
                    .filter(|(p, c)| before.by_path.get(*p) != Some(*c))
                    .map(|(p, _)| p),
            )
            .cloned()
            .collect();
        if changed.is_empty() {
            return;
        }
        let root = self.root.clone();
        let hit = |src: &str| changed.contains(&path_in(&root, src));
        self.clips.retain(|key, _| !hit(&key.src));
        self.opening.retain(|key, _| !hit(&key.src));
        self.forget_moves(|key| hit(&key.src));
        self.pictures.retain(|src| !hit(src));
    }

    /// A picture the host decoded itself, for `src` (a picture: `still` -1; a clip: the still it shows).
    pub fn insert(&mut self, src: &str, still: i64, picture: Picture) {
        self.unopened.remove(&Stream::file(src));
        let picture = self.interpreted(src, picture);
        self.given
            .insert((src.to_owned(), still), Arc::new(picture));
    }

    /// A clip made of frames the host names (baked preview frames), drawn wherever `src` is: by a video item with that
    /// src, or by [`Media::still`]. Replaces a clip of that name.
    pub fn insert_frames(&mut self, src: &str, frames: Arc<dyn Frames>) {
        self.clips.retain(|key, _| key.src != src);
        self.frames.insert(src.to_owned(), frames);
    }

    /// A clip the host decodes itself, with its frames' times: its frames are asked for with [`Media::wants`] and
    /// handed in with [`Media::put_frame`]. Replaces a clip of that name.
    pub fn feed(&mut self, src: &str, timing: Timing) {
        self.feed_for(src, String::new(), None, timing);
    }

    pub(crate) fn feed_for(
        &mut self,
        src: &str,
        element: String,
        reading: Option<String>,
        timing: Timing,
    ) {
        let key = Stream {
            reading,
            src: src.into(),
            element,
        };
        self.unopened.remove(&key);
        if key.element.is_empty() {
            self.frames.remove(src);
        }
        self.clips.insert(
            key,
            Ok(Clip {
                entering: None,
                showing: None,
                drawn: self.frame,
                due: 0,
                decoder: Source::Fed(Fed {
                    timing,
                    used: Default::default(),
                    frames: Default::default(),
                    wanted: vec![],
                    waited: false,
                }),
                plans: HashMap::new(),
                last: None,
            }),
        );
    }

    /// Frame `index` (in presentation order) of a clip the host decodes ([`Media::feed`]).
    pub fn put_frame(&mut self, src: &str, index: usize, picture: Picture) -> Result<(), Error> {
        self.put_frame_for(src, String::new(), None, index, picture)
    }

    pub(crate) fn put_frame_for(
        &mut self,
        src: &str,
        element: String,
        reading: Option<String>,
        index: usize,
        picture: Picture,
    ) -> Result<(), Error> {
        let key = Stream {
            reading,
            src: src.into(),
            element,
        };
        let mut picture = picture;
        if let Some(colour) = self.stream_colour(&key) {
            picture.colour = colour;
        }
        match self.clips.get_mut(&key) {
            Some(Ok(Clip {
                decoder: Source::Fed(f),
                ..
            })) => {
                f.wanted.retain(|&i| i != index);
                f.frames.insert(index, Arc::new(picture));
                Ok(())
            }
            // An in-flight preview frame may arrive just after the element left the picture.
            None if !key.element.is_empty() => Ok(()),
            _ => Err(err(format!("{src} is not a clip the host decodes"))),
        }
    }

    /// The frames of each fed clip asked for since this was last called, each clip's in the order wanted (the frame
    /// a drawing waits on first, then those it will show next), and whether a frame drawn meanwhile was not there (an
    /// export draws that frame again once they come). Empty: nothing more is wanted.
    pub fn wants(&mut self) -> Vec<Wanted> {
        let mut out: Vec<Wanted> = self
            .clips
            .iter_mut()
            .filter_map(|(src, c)| match c {
                Ok(Clip {
                    decoder: Source::Fed(f),
                    drawn,
                    ..
                }) => {
                    f.finish_draw();
                    if f.wanted.is_empty()
                        && !f.waited
                        && (src.element.is_empty() || *drawn != self.frame)
                    {
                        return None;
                    }
                    Some(Wanted {
                        src: src.src.clone(),
                        preview: src.element.clone(),
                        reading: src.reading.clone(),
                        frames: std::mem::take(&mut f.wanted),
                        waited: std::mem::take(&mut f.waited),
                        open: false,
                    })
                }
                _ => None,
            })
            .collect();
        out.extend(
            std::mem::take(&mut self.unopened)
                .into_iter()
                .map(|key| Wanted {
                    src: key.src,
                    preview: key.element,
                    reading: key.reading,
                    frames: vec![],
                    waited: true,
                    open: true,
                }),
        );
        out.sort_by(|a, b| a.src.cmp(&b.src));
        out
    }

    /// The player crossed the loop boundary. A clip visible on both sides must
    /// start at its new frame, just like a clip coming into view after a cut.
    pub fn restart(&mut self) {
        for clip in self.clips.values_mut().flatten() {
            if clip.drawn == self.frame {
                clip.last = None;
            }
        }
    }

    /// How a live preview ([`Pace::Live`]) treats a clip coming into view whose frame is not decoded yet. Exact (the
    /// default): the drawing thread waits for it, so every frame shows every clip at its own frame. Real time: nothing
    /// waits; the clip is drawn from the first draw its frame is back in, and while a clip waits so, clips playing on
    /// read no further ahead than the frame they show next. An export is exact whatever this says.
    pub fn set_real_time(&mut self, on: bool) {
        self.real_time = on;
    }

    pub fn real_time(&self) -> bool {
        self.real_time && self.pace == Pace::Live
    }

    /// A new frame is being drawn: a clip not asked for in the one before comes back into view (after a cut) rather
    /// than playing on.
    pub fn next_frame(&mut self) {
        self.take_up_read();
        self.arrivals.reset();
        self.frame += 1;
        self.short = None;
        self.shown_files.clear();
        self.read_project_colours(true);
        self.timely = Timeliness::default();
        self.entering = (0, self.entering.0);
        if self.backend.fed() {
            // A preview's clips are let go two of its draws after it last drew them, as its host lets go of their
            // decoders (runtime/engine-media.ts). A frame read back in between (a resting preview's bake reads
            // hundreds) is another frame than the one the preview shows: counting it let go of the clips of a paused
            // frame, which then showed nothing until they were opened and decoded again (#1578).
            if !self.host_preview {
                self.readbacks += 1;
                return;
            }
            let (frame, readbacks) = (self.frame, std::mem::take(&mut self.readbacks));
            self.clips.retain(|key, c| {
                let Ok(clip) = c else {
                    return key.element.is_empty();
                };
                if !key.element.is_empty() {
                    clip.drawn = (clip.drawn + readbacks).min(frame - 1);
                }
                key.element.is_empty() || clip.drawn + 2 >= frame
            });
            return;
        }
        if self.pace == Pace::Every {
            self.close_passed();
            self.keep_what_fits();
        }
        if self.pace != Pace::Live {
            self.take_up_pictures();
            let now = self.coming(0).0;
            self.pictures.give_way(self.frame, &self.ledger, false, now);
            return;
        }
        self.take_up_pictures();
        let now = self.coming(0).0;
        self.pictures.give_way(self.frame, &self.ledger, true, now);
        self.retiring.retain(|t| !t.is_finished());
        // A clip drawn is asked for at every draw. One read ahead is kept from look to look, so a reader opened for a
        // cut is still there when the cut comes.
        let mut expired = Vec::new();
        self.requested.retain(|key, request| {
            // cue() can pin a whole half-second before the clock starts. Protect that
            // window even if no further samples are made before the cut.
            let cued = self.clips.get(key).is_some_and(|c| {
                matches!(c,
                    Ok(Clip { last: None, decoder: Source::Ahead(r), .. }) if !r.pinned().is_empty()
                )
            });
            if self.frame <= request.draw + 2
                || self.looks.expect(request, self.frame)
                || (cued && request.when.elapsed().as_secs_f64() < 0.5)
            {
                return true;
            }
            if let Some(rx) = self.opening.get(key) {
                match rx.try_recv() {
                    Err(std::sync::mpsc::TryRecvError::Empty) => return true,
                    Ok(Ok(mut reader)) => reader.stop(&mut self.retiring),
                    _ => {}
                }
            }
            expired.push(key.clone());
            false
        });
        for key in expired {
            self.opening.remove(&key);
            self.past_cap.remove(&key);
            if let Some(Ok(Clip {
                decoder: Source::Ahead(mut reader),
                ..
            })) = self.clips.remove(&key)
            {
                reader.stop(&mut self.retiring);
            }
        }
    }

    /// Closes the clips an export has gone past: none of its next frames, as far as it reads ahead, shows them. Kept to
    /// its end, nine 4K clips held 4 to 5 GB and as much video memory through a minute that showed none (BEAR-PC,
    /// #3026). One that comes back later is read ahead and opened again as any other.
    fn close_passed(&mut self) {
        let left = self.retiring.len();
        self.retiring.retain(|t| !t.is_finished());
        // what a closed decoder held goes once its thread has let go of it
        #[cfg(windows)]
        if self.retiring.len() < left {
            windows::free_closed();
        }
        #[cfg(not(windows))]
        let _ = left;
        let (frame, retiring) = (self.frame, &mut self.retiring);
        self.clips.retain(|_, clip| {
            let Ok(clip) = clip else { return true };
            // the GPU may still draw from the frames of the last two
            if clip.drawn.max(clip.due) + 2 >= frame {
                return true;
            }
            if let Source::Ahead(reader) = &mut clip.decoder {
                reader.stop(retiring);
            }
            false
        });
    }

    /// The clip `src` of `element`, just read ahead, is in the frame drawn `draws` from now.
    pub(crate) fn due_in(&mut self, src: &str, element: &str, draws: u64) {
        let key = self.stream(src, element);
        if let Some(Ok(clip)) = self.clips.get_mut(&key) {
            clip.due = clip.due.max(self.frame + draws);
        }
    }

    /// A reader never waits for a seat on the drawing thread. Seats bound the decoders at work, retiring ones too (a
    /// retiring reader finishes the frame it is decoding, a seek from a key frame included). Letting a clip drawn now
    /// past them (#1534, bcc000ee) put some 50 decoders on one 4K hardware decoder on the Mac mini, and none kept up.
    /// A clip drawn beyond them is decoded on the drawing thread in exact; in real time it waits for a seat, its track
    /// holding its picture ([`Media::still_for`]). So does a clip the decoders have no place for, on the hardware or
    /// in software ([`Backend::has_room`], #1656): before, a clip past the hardware's places always opened in software,
    /// and two 4K clips there took about 10 cores each beside six on NVDEC.
    ///
    /// `ahead`: for a coming cut. It is then no clip turned away ([`Places`]): how busy the decoder is now, with clips
    /// that hold a place and wait for their cut, says nothing of what it will have to do. A clip refused counts once it
    /// is on screen ([`Media::count_missed`]).
    fn request(&mut self, key: &Stream, ahead: bool) -> bool {
        if self.pace != Pace::Live || self.frames.contains_key(&key.src) {
            return true;
        }
        const READERS: usize = 16;
        if !self.requested.contains_key(key)
            && (self.requested.len() + self.retiring.len() >= READERS || !self.has_room(key, ahead))
        {
            return false;
        }
        self.requested.insert(
            key.clone(),
            Request {
                draw: self.frame,
                when: crate::clock::Instant::now(),
                look: None,
                cut: None,
            },
        );
        true
    }

    /// A player reads ahead in this draw. `looks`: it looks at the next of its times ahead now, and prerolls the clips
    /// seen there; `anew`: it plays from elsewhere, so what the looks before saw is not coming.
    ///
    /// Clips still [`Waiting`] are asked for again at every draw, the soonest cut first: a place given back goes to the
    /// nearest cut, and a clip that has opened queues for the decoder. Left to the next look, both waited 130 to 1040 ms
    /// with a place free, and the clip of a far cut was read first (#2986).
    pub(crate) fn look_ahead(&mut self, looks: bool, anew: bool) {
        self.looks.draw = self.frame;
        self.looks.count += looks as u64;
        if anew {
            for request in self.requested.values_mut() {
                request.look = None;
            }
            self.waiting.clear();
        }
        let now = crate::clock::Instant::now();
        let mut waiting = std::mem::take(&mut self.waiting);
        waiting.retain(|w| w.cut > now);
        waiting.sort_by_key(|w| w.cut);
        for w in waiting {
            self.come(w);
        }
    }

    /// The clips on screen together at a time looked at, by `src` and element, before [`Media::preroll_for`] is asked for
    /// each.
    pub(crate) fn seen_together<'a>(&mut self, clips: impl Iterator<Item = (&'a str, &'a str)>) {
        self.seen = clips
            .map(|(src, element)| self.stream(src, element))
            .collect();
    }

    /// Whether a clip decodes on the hardware decoder, or is being opened with a place there.
    fn on_hardware(&self, key: &Stream) -> bool {
        match self.clips.get(key) {
            Some(Ok(c)) => c.decoder.backend().is_some_and(|b| b.ends_with("-hw")),
            Some(Err(_)) => false,
            None => self.opening.contains_key(key) && self.seated.contains(key),
        }
    }

    /// How a clip for a coming cut opens now, `beside` the clips on screen with it then: with a place on the hardware
    /// decoder; in software, if those have them all; or not yet (None), as it waits for
    /// a place that a clip leaving at the cut gives back.
    ///
    /// The places past the cap ([`Places::take_ahead`]) are for the time both are there. Clips that stay on screen
    /// together get no more than the cap: eight tracks of 4K all let in took an RTX 3090's decoder past what it can
    /// decode, and 80 to 99 % of their frames came late, against 10 to 18 % with the last two in software (#2986).
    fn start_ahead(&mut self, key: &Stream, beside: &[Stream]) -> Option<Start> {
        let Some(places) = self.backend.places().filter(|_| self.pace == Pace::Live) else {
            return Some(Start::Asks);
        };
        let with = beside.iter().filter(|k| *k != key && self.on_hardware(k));
        let cap = places.cap();
        if with.count() >= cap {
            return places::software().room(0).then(|| {
                self.past_cap.insert(key.clone(), (cap, i64::MIN));
                Start::Software
            });
        }
        places.take_ahead().map(Start::With)
    }

    /// A clip drawn that was opened in software past the cap asks for the place it lacks, until the cap has risen: how
    /// busy the decoder is now is with the clips it plays beside. Drawn at rest it does not ask: the decoder is idle then.
    fn count_missed(&mut self, key: &Stream, k: i64) {
        let Some((cap, drawn)) = self.past_cap.get_mut(key) else {
            return;
        };
        let (cap, moved) = (*cap, std::mem::replace(drawn, k) != k);
        match self.backend.places() {
            Some(places) if places.cap() <= cap => {
                if moved {
                    places.missed(hash_of(key));
                }
            }
            _ => {
                self.past_cap.remove(key);
            }
        }
    }

    /// Asks a clip's reader for the first frames of the cut coming to it, or keeps it waiting.
    fn come(&mut self, w: Waiting) {
        let lead = w
            .cut
            .saturating_duration_since(crate::clock::Instant::now())
            .as_secs_f64();
        let asked = self.pin_start(&w.src, &w.element, w.k, w.fps, lead, false, &w.beside);
        let key = self.stream(&w.src, &w.element);
        if let Some(request) = self.requested.get_mut(&key) {
            request.look = Some(w.look);
            request.cut = Some(w.cut);
        }
        if self.pace == Pace::Live && !self.frames.contains_key(&w.src) {
            let waits = !self.clips.contains_key(&key);
            let id = (Arc::as_ptr(&self.ledger) as usize, &key);
            self.backend
                .turns()
                .expect(hash_of(&id), waits.then_some(w.cut));
        }
        if !asked {
            self.waiting.push(w);
        }
    }

    /// Whether the backend has a decoder place for the clip ([`Backend::has_room`]): in software only when a clip of
    /// its file open now names a software decoder (`ffmpeg`, `libav`; Media Foundation names only its hardware one, as
    /// a clip there may move onto the GPU).
    fn has_room(&self, key: &Stream, ahead: bool) -> bool {
        if ahead && let Some(places) = self.backend.places() {
            return places.room_ahead() || places::software().room(0);
        }
        let software = self.clips.iter().any(|(k, c)| {
            k.src == key.src
                && c.as_ref()
                    .is_ok_and(|c| c.decoder.backend().is_some_and(|b| !b.ends_with("-hw")))
        });
        self.backend.has_room(hash_of(key), software)
    }

    fn stream_colour(&mut self, key: &Stream) -> Option<crate::colour::Source> {
        match key.reading.as_deref() {
            None => self.colour_for(&key.src),
            Some(id) => self.inputs.resolve(id),
        }
    }

    fn proxy_project(&self, path: &Path, key: &Stream) -> Option<PathBuf> {
        (self.pace == Pace::Live && key.reading.is_none() && self.original.as_deref() != Some(path))
            .then(|| self.root.clone())
    }

    fn start_open(&mut self, key: Stream, start: Start) {
        // No thread available: open on first draw.
        if matches!(start, Start::With(_)) {
            self.past_cap.remove(&key);
            self.seated.insert(key.clone());
        } else {
            self.seated.remove(&key);
        }
        if let Some(opened) = self.open_beside(&key, start) {
            self.opening.insert(key, opened);
        }
    }

    /// Opens a reader of the clip on a thread of its own; None where there is no thread for it.
    fn open_beside(
        &mut self,
        key: &Stream,
        start: Start,
    ) -> Option<std::sync::mpsc::Receiver<Result<ahead::Reader, Error>>> {
        let (done, opened) = std::sync::mpsc::channel();
        let (backend, path) = (self.backend.clone(), self.path(&key.src));
        let project = self.proxy_project(&path, key);
        let start = if project.is_some() {
            start
        } else {
            self.start()
        };
        let colour = self.stream_colour(key);
        let (arrivals, ledger) = (self.arrivals.clone(), self.ledger.clone());
        let opening = move || {
            let reader = ahead::Reader::open(
                backend,
                path,
                colour,
                project,
                start,
                arrivals.clone(),
                ledger,
            );
            if done.send(reader).is_ok() {
                arrivals.notify();
            }
        };
        crate::parallel::spawn("moga-open".into(), opening)
            .is_ok()
            .then_some(opened)
    }

    /// Start opening all visible readers before waiting for any of them. Scanning
    /// frame times serially otherwise spends the player's entire cue window on I/O.
    pub(crate) fn cue_open(&mut self, src: &str, element: &str) {
        if self.pace != Pace::Live
            || self.frames.contains_key(src)
            || self.given.keys().any(|(s, _)| s == src)
        {
            return;
        }
        let key = self.stream(src, element);
        if !self.opening.contains_key(&key)
            && !self.clips.contains_key(&key)
            && self.request(&key, false)
        {
            self.start_open(key, Start::Asks);
        }
    }

    /// Frames a clip will show at still `k` soon, when it comes into view after a cut: decoded ahead and kept, so the
    /// cut does not wait on a seek. Asking again replaces what was asked before; a clip playing on in view needs none.
    pub fn preroll(&mut self, src: &str, k: i64, fps: f64) {
        self.preroll_for(src, "", k, fps, 0.0)
    }

    /// `lead`: how many seconds from now the cut comes. Of cuts waiting for the video engine the soonest goes first.
    pub(crate) fn preroll_for(&mut self, src: &str, element: &str, k: i64, fps: f64, lead: f64) {
        self.waiting
            .retain(|w| w.src != src || w.element != element);
        // asked only for a file to open: the answer is read from the system
        if !self.clips.contains_key(&self.stream(src, element)) && !self.reads_ahead() {
            return;
        }
        self.come(Waiting {
            src: src.into(),
            element: element.into(),
            k,
            fps,
            cut: crate::clock::Instant::now() + ahead(lead),
            look: self.looks.count,
            beside: self.seen.clone(),
        });
        self.due_in(src, element, 1);
    }

    /// The initial playhead is exact. Asking for its predecessor as well can
    /// require decoding a whole previous GOP before the first draw.
    pub(crate) fn cue_at(&mut self, src: &str, element: &str, k: i64, fps: f64) {
        self.pin_start(src, element, k, fps, 0.0, self.pace == Pace::Live, &[]);
    }

    /// Whether there is nothing to come back for: false while the clip has no place yet, or is still opening.
    fn pin_start(
        &mut self,
        src: &str,
        element: &str,
        k: i64,
        fps: f64,
        lead: f64,
        exact: bool,
        beside: &[Stream],
    ) -> bool {
        let key = self.stream(src, element);
        let rate = Rate::from_f64(fps);
        if self.given.contains_key(&(src.to_owned(), k)) {
            return true;
        }
        if !self.request(&key, !exact) {
            return false;
        }
        let frame = self.frame;
        // A sample beyond the loop boundary can point back to the beginning
        // of the very clip playing now. Its reader must keep playing forward.
        if self.pace == Pace::Live
            && self.clips.get(&key).is_some_and(|c| {
                c.as_ref()
                    .is_ok_and(|clip| clip.drawn == frame && clip.last.is_some())
            })
        {
            return true;
        }
        // a video clip not open yet is opened on a thread of its own, so the drawing thread never waits on it; its
        // frames are pinned on a later call, once it is open
        if self.pace != Pace::Asked
            && !self.clips.contains_key(&key)
            && !self.frames.contains_key(src)
        {
            use std::sync::mpsc::TryRecvError;
            match self.opening.get(&key).map(|o| o.try_recv()) {
                None => {
                    let Some(start) = self.start_ahead(&key, beside) else {
                        // nothing reads for it yet: its seat, and its share of the budget, are for the clips that do
                        self.requested.remove(&key);
                        return false;
                    };
                    self.start_open(key.clone(), start);
                    // with no thread to open it on, its first draw does
                    return !self.opening.contains_key(&key);
                }
                Some(Err(TryRecvError::Empty)) => return false,
                Some(got) => {
                    self.opening.remove(&key);
                    let got = got
                        .unwrap_or_else(|_| Err(err("the thread opening the clip ended")))
                        .map(|r| Clip {
                            drawn: 0,
                            due: 0,
                            decoder: Source::Ahead(Box::new(r)),
                            plans: HashMap::new(),
                            last: None,
                            entering: None,
                            showing: None,
                        });
                    self.clips.insert(key.clone(), got);
                }
            }
        }
        let Ok(clip) = self.clip(&key) else {
            return true;
        };
        let plan = clip
            .plans
            .entry(rate)
            .or_insert_with(|| still_frames(clip.decoder.timing(), rate));
        let Some(&last) = plan.last() else {
            return true;
        };
        let k = k.max(0) as usize;
        let index = plan.get(k).copied().unwrap_or(last);
        let in_view = clip.drawn + 1 >= frame;
        if clip
            .last
            .as_ref()
            .is_some_and(|l| l.0 == index || (in_view && l.0 < index))
        {
            return true;
        }
        // a fed clip: the host is asked for the cut's first frames now, so they are here when it comes
        if let Source::Fed(f) = &mut clip.decoder {
            // out of view, the frames it was playing on to are no longer wanted: the cut's come first
            if !in_view {
                f.wanted.clear();
            }
            let mut seen = index;
            let after = plan.iter().skip(k + 1).copied().filter(|&i| {
                let new = i > seen;
                seen = seen.max(i);
                new
            });
            f.ask(std::iter::once(index).chain(after.take(3)));
            return true;
        }
        if let Source::Ahead(r) = &mut clip.decoder {
            // the frame sampled ahead may already be past the cut's first (sampled once a drawn frame, the cut can
            // fall between two samples): pins already made for this cut, from earlier in it, are kept
            // (for up to two seconds of the clip: a cut never shown, skipped by a seek, does not hold them for good)
            let window = (2 * rate.num / rate.den.max(1)) as usize;
            if let Some(&first) = r.pinned().first()
                && first <= index
                && index <= first + window
            {
                return true;
            }
            // the cut's first frame, one before it in case the sample came a frame late, and the next two
            let before = plan[..k.min(plan.len())]
                .iter()
                .rev()
                .find(|&&i| i < index)
                .copied()
                .filter(|_| !exact);
            let mut frames: Vec<usize> = before.into_iter().chain([index]).collect();
            for &i in plan.iter().skip(k + 1) {
                if frames.len() == 4 {
                    break;
                }
                if i > *frames.last().unwrap() {
                    frames.push(i);
                }
            }
            // out of view, the frames it was reading on from are no longer wanted: the cut's come first
            if !in_view {
                r.ask(std::iter::empty());
            }
            r.pin(frames, crate::clock::Instant::now() + ahead(lead));
        }
        true
    }

    /// Opens a clip now, on this thread, if it is not open: a player cueing the playhead before its clock starts, so
    /// what [`Media::preroll`] asks for is pinned at once and not on a later call.
    pub fn open(&mut self, src: &str) -> Result<(), Error> {
        self.open_for(src, "")
    }

    pub(crate) fn open_for(&mut self, src: &str, element: &str) -> Result<(), Error> {
        let key = self.stream(src, element);
        if self.given.keys().any(|(s, _)| s == src) {
            return Ok(());
        }
        if !self.request(&key, false) {
            return Ok(());
        }
        self.clip(&key).map(|_| ())
    }

    /// Waits until the frames [`Media::preroll`] pinned for `src` have been decoded, or until `until`. Whether they
    /// all came; a clip not read ahead has nothing to wait for.
    pub fn settle(&mut self, src: &str, until: crate::clock::Instant) -> bool {
        self.settle_for(src, "", until)
    }

    pub(crate) fn settle_for(
        &mut self,
        src: &str,
        element: &str,
        until: crate::clock::Instant,
    ) -> bool {
        let key = self.stream(src, element);
        match self.clips.get_mut(&key) {
            Some(Ok(Clip {
                decoder: Source::Ahead(r),
                ..
            })) => r.settle(until),
            _ => true,
        }
    }

    /// How long a frame of the clip takes to decode, in milliseconds (a moving average), and how many decode at once;
    /// None when it is not read ahead.
    pub fn read_ms(&self, src: &str) -> Option<(f64, usize)> {
        self.read_ms_for(src, "")
    }

    pub fn read_ms_for(&self, src: &str, element: &str) -> Option<(f64, usize)> {
        match self.clips.get(&self.stream(src, element))? {
            Ok(Clip {
                decoder: Source::Ahead(r),
                ..
            }) => Some((r.read_ms, r.workers)),
            _ => None,
        }
    }

    /// The frame of the clip shown last (in presentation order): while a preview catches up, an earlier one than asked.
    pub fn shown(&self, src: &str) -> Option<usize> {
        self.shown_for(src, "")
    }

    pub fn shown_for(&self, src: &str, element: &str) -> Option<usize> {
        self.clips
            .get(&self.stream(src, element))?
            .as_ref()
            .ok()?
            .last
            .as_ref()
            .map(|l| l.0)
    }

    /// A picture file, decoded once.
    pub fn picture(&mut self, src: &str) -> Result<Arc<Picture>, Error> {
        if let Some(p) = self.given.get(&(src.to_owned(), -1)) {
            return Ok(p.clone());
        }
        self.shown_files.push(src.to_owned());
        if self.backend.fed() {
            self.unopened.insert(Stream::file(src));
            return Err(err(PENDING));
        }
        if let Some(got) = self.pictures.arrived(src) {
            self.keep_picture(src, got);
        }
        if !self.pictures.contains_key(src) {
            self.make_room(src)?;
            // An export short of memory lets go of the pixels, and decodes the file to make the texture. Decoded here as
            // well, as it was, each photo was decoded twice
            let most = match self.pace {
                Pace::Live => u64::MAX,
                _ => self.ledger.fills_to().saturating_sub(self.ledger.used()),
            };
            let got = self.backend.open_picture(&self.path(src), most);
            self.keep_picture(src, got);
        }
        let live = self.pace == Pace::Live;
        self.pictures.drawn(src, self.frame, &self.ledger, live)
    }

    fn keep_picture(&mut self, src: &str, got: Result<Picture, Error>) {
        self.read_project_colours(false);
        let got = got.map(|p| {
            let mut p = self.interpreted(src, p);
            p.file = Some(PictureFile {
                backend: self.backend.clone(),
                path: self.path(src),
            });
            Arc::new(p)
        });
        self.pictures.insert(src, got);
    }

    /// Whether [`Media::read_picture`] reads any: in a preview or an export that decodes for itself, on threads.
    pub(crate) fn reads_pictures(&self) -> bool {
        self.pace != Pace::Asked && !self.backend.fed()
    }

    /// Where the film is, as pictures read ahead wait for their cut, and how long one seen now stays without being seen
    /// again. An export draws every frame, so in draws; a preview goes by its looks: two rounds of them without it say
    /// its cut is gone (`Looks::expect`), and none is waited for once it stops taking them.
    fn coming(&self, draws: u64) -> (u64, u64) {
        if self.pace != Pace::Live {
            return (self.frame, self.frame + draws);
        }
        let reading = self.looks.draw + 2 >= self.frame;
        let now = if reading { self.looks.count } else { u64::MAX };
        (now, self.looks.count + 2 * PREROLL_STEPS as u64 - 1)
    }

    /// Reads a picture ahead that a look ([`Media::look_ahead`]) saw coming, or that an export draws `draws` from now, on
    /// a thread of its own: a photo of 12 megapixels takes 70 to 100 ms to decode, which its cut waited for on the
    /// drawing thread.
    pub(crate) fn read_picture(&mut self, src: &str, draws: u64) {
        if !self.reads_pictures() || self.given.contains_key(&(src.to_owned(), -1)) {
            return;
        }
        if !self.pictures.contains_key(src) && !self.reads_ahead() {
            return;
        }
        self.take_up_pictures();
        let (backend, path) = (self.backend.clone(), self.path(src));
        let (frame, until) = (self.frame, self.coming(draws).1);
        self.pictures
            .read(src, frame, until, &self.ledger, move || {
                backend.open_picture(&path, u64::MAX)
            });
    }

    /// Keeps the pictures read ahead that have come.
    fn take_up_pictures(&mut self) {
        for (src, until, got) in self.pictures.come() {
            self.keep_picture(&src, got);
            self.pictures.await_cut(&src, until, &self.ledger);
        }
    }

    /// The backend that decodes a clip: this one's name, or the one it handed the clip to.
    pub fn clip_backend(&mut self, src: &str) -> Result<&'static str, Error> {
        let own = self.backend.name();
        self.clip(&Stream::file(src))
            .map(|c| c.decoder.backend().unwrap_or(own))
    }

    /// The decoder actually drawing this element, without opening a reader for diagnostics.
    pub fn backend_for(&self, src: &str, element: &str) -> Option<&'static str> {
        let clip = self.clips.get(&self.stream(src, element))?.as_ref().ok()?;
        Some(
            clip.decoder
                .backend()
                .unwrap_or_else(|| self.backend.name()),
        )
    }

    /// The clip's size and timing, opening it if it is not open.
    pub fn timing(&mut self, src: &str) -> Result<Timing, Error> {
        self.clip(&Stream::file(src))
            .map(|c| c.decoder.timing().clone())
    }

    fn clip(&mut self, key: &Stream) -> Result<&mut Clip, Error> {
        let src = key.src.as_str();
        if !self.clips.contains_key(key) && !self.frames.contains_key(src) && self.backend.fed() {
            self.unopened.insert(key.clone());
            return Err(err(PENDING));
        }
        if !self.clips.contains_key(key) {
            let path = self.path(src);
            let colour = self.stream_colour(key);
            let got = match (self.pace, self.frames.get(src)) {
                (Pace::Asked, Some(f)) => Ok(Source::Asked(f.decoder())),
                (_, Some(f)) => {
                    ahead::Reader::frames(f.clone(), self.arrivals.clone(), self.ledger.clone())
                        .map(|r| Source::Ahead(Box::new(r)))
                }
                (Pace::Asked, None) => self.backend.open_clip(&path, colour).map(Source::Asked),
                _ => match self.opening.remove(key) {
                    // being opened for a coming cut: wait for it there
                    Some(opened) => opened
                        .recv()
                        .unwrap_or_else(|_| Err(err("the thread opening the clip ended"))),
                    None => ahead::Reader::open(
                        self.backend.clone(),
                        path.clone(),
                        colour,
                        self.proxy_project(&path, key),
                        self.start(),
                        self.arrivals.clone(),
                        self.ledger.clone(),
                    ),
                }
                .map(|r| Source::Ahead(Box::new(r))),
            }
            .map(|decoder| Clip {
                drawn: 0,
                due: 0,
                decoder,
                plans: HashMap::new(),
                last: None,
                entering: None,
                showing: None,
            });
            self.clips.insert(key.clone(), got);
        }
        match self.clips.get_mut(key).unwrap() {
            Ok(c) => Ok(c),
            Err(e) => Err(e.clone()),
        }
    }

    /// The frame a clip shows at still `k` of a composition at `fps` (past its end, its last frame). A decimal rate
    /// means the standard one it is near (29.97: 30000/1001).
    // on the web clips are decoded as asked only: the pace and the frames ahead go unused
    #[cfg_attr(target_arch = "wasm32", allow(unused_variables))]
    pub fn still(&mut self, src: &str, k: i64, fps: f64) -> Result<Arc<Picture>, Error> {
        self.still_for(src, "", k, fps)
    }

    /// How the clips drawn since [`Media::next_frame`] kept to the clock.
    pub fn timeliness(&self) -> Timeliness {
        self.timely
    }

    /// Counts how steadily the clips drawn from now on move ([`Media::steadiness`]).
    pub fn measure_steadiness(&mut self) {
        self.steady.get_or_insert_default();
    }

    /// How steadily the clips drawn moved since [`Media::measure_steadiness`].
    pub fn steadiness(&self) -> Option<Steadiness> {
        self.steady
    }

    /// Counts what clip `key` shows now in [`Steadiness`].
    fn note_steadiness(&mut self, key: &Stream) {
        let (Some(steady), Some(Ok(clip))) = (&mut self.steady, self.clips.get_mut(key)) else {
            return;
        };
        let Some((index, _)) = clip.last else {
            return;
        };
        let now = crate::clock::Instant::now();
        match clip.showing {
            Some((i, since)) if i == index => {
                let ms = now.duration_since(since).as_secs_f64() * 1000.0;
                steady.longest_hold_ms = steady.longest_hold_ms.max(ms);
            }
            Some((i, _)) if index > i => {
                let bucket = match index - i {
                    1 => 0,
                    2 => 1,
                    3 => 2,
                    4..=7 => 3,
                    _ => 4,
                };
                steady.moves[bucket] += 1;
                clip.showing = Some((index, now));
            }
            _ => clip.showing = Some((index, now)),
        }
    }

    /// Whether a clip is moving to another file ([`Media::rest`]).
    pub fn moving(&self) -> bool {
        self.moves.busy()
    }

    /// After a paused draw, ask for one more draw when a reader makes progress
    /// if any clip is still missing its picture, or is moving to another file ([`Media::rest`]). A new draw replaces the request.
    pub fn redraw_when_ready(&self, wake: impl FnOnce() + Send + 'static) {
        if self.timely.behind > 0 || self.timely.waiting > 0 || self.moves.busy() {
            self.arrivals.listen(wake);
        }
    }

    pub(crate) fn still_for(
        &mut self,
        src: &str,
        element: &str,
        k: i64,
        fps: f64,
    ) -> Result<Arc<Picture>, Error> {
        self.layer_frame(src, element, k, fps, None)
    }

    pub(crate) fn layer_frame(
        &mut self,
        src: &str,
        element: &str,
        k: i64,
        fps: f64,
        reading: Option<&str>,
    ) -> Result<Arc<Picture>, Error> {
        let mut key = self.stream(src, element);
        // A camera decoder and a decoder following file tags need different YUV ranges.
        if !self.frames.contains_key(src) {
            key.reading = reading.map(str::to_owned);
        }
        let mut got = self.still_drawn(key.clone(), k, fps);
        while self.pace == Pace::Every && matches!(&got, Err(e) if e.out_of_memory()) {
            got = self.after_refusal(&key).and_then(|()| {
                self.shown_files.pop();
                self.still_drawn(key.clone(), k, fps)
            });
        }
        if self.steady.is_some() {
            self.note_steadiness(&key);
        }
        if got.is_ok() {
            self.note_read(&key);
        }
        match &got {
            Ok((_, true)) => self.timely.exact += 1,
            Ok((_, false)) => self.timely.behind += 1,
            Err(e) if e.0 == PENDING => self.timely.waiting += 1,
            Err(_) => {}
        }
        got.map(|(p, _)| p)
    }

    /// Still `k` of a clip, from a decoder opened for it alone.
    fn decode_once(
        &mut self,
        key: &Stream,
        k: i64,
        rate: Rate,
    ) -> Result<(Arc<Picture>, bool), Error> {
        let src = key.src.as_str();
        let colour = self.stream_colour(key);
        let path = self.path(src);
        let mut decoder = self.backend.open_preroll(&path, colour, self.start())?;
        let frames = still_frames(decoder.timing(), rate);
        let index = frames
            .get(k.max(0) as usize)
            .or_else(|| frames.last())
            .ok_or_else(|| err(format!("{src} has no video frames")))?;
        decoder.frame(*index).map(|p| (Arc::new(p), true))
    }

    /// [`Media::still_for`], and whether the picture is the clip's own frame `k` (not one from before it).
    fn still_drawn(
        &mut self,
        key: Stream,
        k: i64,
        fps: f64,
    ) -> Result<(Arc<Picture>, bool), Error> {
        let src = key.src.as_str();
        let rate = Rate::from_f64(fps);
        if let Some(p) = self.given.get(&(src.to_owned(), k)) {
            return Ok((p.clone(), true));
        }
        self.shown_files.push(src.to_owned());
        let (pace, frame, real_time, cut_waits) =
            (self.pace, self.frame, self.real_time, self.entering.1 > 0);
        if !self.request(&key, false) {
            // no seat: in real time the clip waits for one, not the drawing thread
            if self.real_time() {
                self.entering.0 += 1;
                return Err(err(PENDING));
            }
            return self.decode_once(&key, k, rate);
        }
        if !self.clips.contains_key(&key)
            && !self.opening.contains_key(&key)
            && !self.frames.contains_key(src)
            && self.make_room(src)? == short::Room::Once
        {
            let got = self.decode_once(&key, k, rate);
            self.finish_closing();
            return got;
        }
        // in real time a clip not open yet is opened off the drawing thread, as a coming cut's is
        if self.real_time() && !self.clips.contains_key(&key) && !self.frames.contains_key(src) {
            use std::sync::mpsc::TryRecvError;
            match self.opening.get(&key).map(|o| o.try_recv()) {
                // no thread to open it on: opened here below
                None => {
                    self.start_open(key.clone(), Start::Asks);
                    if self.opening.contains_key(&key) {
                        self.entering.0 += 1;
                        return Err(err(PENDING));
                    }
                }
                Some(Err(TryRecvError::Empty)) => {
                    self.entering.0 += 1;
                    return Err(err(PENDING));
                }
                Some(got) => {
                    self.opening.remove(&key);
                    let got = got
                        .unwrap_or_else(|_| Err(err("the thread opening the clip ended")))
                        .map(|r| Clip {
                            drawn: 0,
                            due: 0,
                            decoder: Source::Ahead(Box::new(r)),
                            plans: HashMap::new(),
                            last: None,
                            entering: None,
                            showing: None,
                        });
                    self.clips.insert(key.clone(), got);
                }
            }
        }
        self.count_missed(&key, k);
        // each reader's share of the ledger's budget
        let share = self.ledger.budget() as usize / self.requested.len().max(1);
        let clip = self.clip(&key)?;
        // in view on the frame drawn before this one (or this one): playing on, not coming back after a cut
        let in_view = clip.drawn + 1 >= frame && clip.last.is_some();
        clip.drawn = frame;
        let plan = clip
            .plans
            .entry(rate)
            .or_insert_with(|| still_frames(clip.decoder.timing(), rate));
        let Some(&last) = plan.last() else {
            return Err(err(format!("{src} has no video frames")));
        };
        let k = k.max(0) as usize;
        let index = plan.get(k).copied().unwrap_or(last);
        if let Source::Fed(f) = &mut clip.decoder {
            f.used.insert(index);
        }
        if let Some((i, p)) = &clip.last
            && *i == index
        {
            return Ok((p.clone(), true));
        }
        // the frames the stills after `from` show, past `index`, each once
        let next = |from: usize| {
            let mut seen = index;
            plan.iter().skip(from).copied().filter(move |&i| {
                let new = i > seen;
                seen = seen.max(i);
                new
            })
        };
        let (shown, p) = match &mut clip.decoder {
            Source::Asked(d) => (index, Arc::new(d.frame(index)?)),
            Source::Fed(f) => {
                // this frame first, then the next ones the film shows
                f.ask(std::iter::once(index).chain(next(k + 1).take(AHEAD)));
                match (f.frames.get(&index).cloned(), &clip.last) {
                    (Some(p), _) => (index, p),
                    // not handed in yet: the latest frame handed in before it shows, or the frame shown stays (a
                    // preview never waits; an export draws again once the host has handed in what it wanted). A
                    // host decoding behind the clock hands in frames the clock has passed: the film moves on with
                    // them, rather than holding the last frame that came in time.
                    (None, Some((i, held))) if in_view => {
                        f.waited = true;
                        match f.frames.range(..index).next_back() {
                            Some((&j, p)) if j > *i || *i > index => (j, p.clone()),
                            _ => (*i, held.clone()),
                        }
                    }
                    (None, _) => {
                        f.waited = true;
                        return Err(err(PENDING));
                    }
                }
            }
            Source::Ahead(r) => {
                // as many ahead as decode at once, and never fewer than the stage reads ahead
                let mut depth = AHEAD.max(r.workers);
                if pace == Pace::Live && r.workers == 1 {
                    // The opening pictures share the read-ahead budget. Their size
                    // becomes known on the first draw, before we release any of them.
                    let budget = clip.last.as_ref().map_or(AHEAD, |(_, p)| {
                        let bytes = p.layout.bytes(p.width, p.height).max(1);
                        // less the frame it shows and those the last draws still hold
                        (share / bytes).saturating_sub(1 + HELD_BY_DRAWS).max(1)
                    });
                    depth = depth.min(r.live_depth(frame == 1 && clip.last.is_none(), budget));
                }
                // A cut waited on in the draw before: clips playing on read only what the clock shows next, so the
                // decoders (one GPU, a few cores) go to the clip coming into view first.
                if pace == Pace::Live && real_time && cut_waits && in_view {
                    depth = 1;
                }
                match (pace, &clip.last) {
                    // a clip coming back into view waits for its frame: the one it showed last time is from
                    // somewhere else in it, and would flash up wrong
                    (Pace::Live, Some(held)) if in_view => {
                        clip.entering = None;
                        r.live(index, plan, held, depth)
                    }
                    // in real time it is not waited on: the element is drawn without it (its track holds the picture
                    // it showed before, crate::Painter) until a frame from the one it came into view at is back
                    (Pace::Live, _) if real_time => {
                        let first = match clip.entering {
                            Some(first) if first <= index && index <= first + ENTERING => first,
                            _ => index,
                        };
                        clip.entering = Some(first);
                        match r.enter(first, index, next(k + 1).take(depth))? {
                            Some(got) => {
                                clip.entering = None;
                                got
                            }
                            None => {
                                // shown nothing yet: the next draw is not playing on from an older picture
                                clip.last = None;
                                self.entering.0 += 1;
                                return Err(err(PENDING));
                            }
                        }
                    }
                    _ => (index, r.frame(index, next(k + 1).take(depth))?),
                }
            }
        };
        clip.last = Some((shown, p.clone()));
        Ok((p, shown == index))
    }
}

impl Media {
    /// A .cube file's text the host read itself (the web's page fetches it), for `src`.
    pub fn insert_lut(&mut self, src: &str, text: &str) {
        self.unopened.remove(&Stream::file(src));
        self.luts
            .insert(src.to_owned(), Cube::parse(text).map(Arc::new));
    }

    /// A colour look-up table (.cube), read once.
    pub fn lut(&mut self, src: &str) -> Result<Arc<Cube>, Error> {
        if !self.luts.contains_key(src) {
            // the web reads nothing itself: the host is asked for it and hands its text in
            if self.backend.fed() {
                self.unopened.insert(Stream::file(src));
                return Err(err(PENDING));
            }
            let got = crate::files::read_to_string(&self.path(src))
                .map_err(err)
                .and_then(|t| Cube::parse(&t))
                .map(Arc::new);
            self.luts.insert(src.to_owned(), got);
        }
        self.luts[src].clone()
    }

    /// An SVG file's bytes the host read itself, for `src`.
    pub fn insert_svg(&mut self, src: &str, data: &[u8]) {
        self.unopened.remove(&Stream::file(src));
        self.svgs.insert(
            src.to_owned(),
            crate::svg::Svg::parse(data).map(Arc::new).map_err(err),
        );
    }

    /// An SVG picture, parsed once into the shapes it draws.
    pub fn svg(&mut self, src: &str) -> Result<Arc<crate::svg::Svg>, Error> {
        if !self.svgs.contains_key(src) {
            if self.backend.fed() {
                self.unopened.insert(Stream::file(src));
                return Err(err(PENDING));
            }
            let got = crate::files::read(&self.path(src))
                .map_err(err)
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

    /// A clip of `n` frames at 30 fps whose frame i is one pixel of value i, taking `ms` to decode, counting decodes.
    struct Counted {
        n: usize,
        ms: u64,
        decoded: Arc<std::sync::Mutex<Vec<usize>>>,
        turns: Arc<ahead::Turns>,
    }
    struct CountedClip(Timing, u64, Arc<std::sync::Mutex<Vec<usize>>>);
    impl Backend for Counted {
        fn name(&self) -> &'static str {
            "counted"
        }
        // it only sleeps, so it takes turns with no other backend's decoders (the tests running beside it)
        fn turns(&self) -> Arc<ahead::Turns> {
            self.turns.clone()
        }
        fn open_clip(
            &self,
            _: &Path,
            _: Option<crate::colour::Source>,
        ) -> Result<Box<dyn Decoder>, Error> {
            Ok(Box::new(CountedClip(
                at(30.0, self.n),
                self.ms,
                self.decoded.clone(),
            )))
        }
    }
    impl Decoder for CountedClip {
        fn timing(&self) -> &Timing {
            &self.0
        }
        fn frame_bytes(&self) -> u64 {
            4
        }
        fn frame(&mut self, i: usize) -> Result<Picture, Error> {
            std::thread::sleep(std::time::Duration::from_millis(self.1));
            self.2.lock().unwrap().push(i);
            Ok(Picture::new(1, 1, Layout::Rgba8, vec![i as u8; 4], 0))
        }
    }
    fn counted(n: usize, ms: u64, pace: Pace) -> (Media, Arc<std::sync::Mutex<Vec<usize>>>) {
        let decoded = Arc::new(std::sync::Mutex::new(Vec::new()));
        let b = Counted {
            n,
            ms,
            decoded: decoded.clone(),
            turns: ahead::Turns::new(4),
        };
        (Media::new(Box::new(b), "/").pace(pace), decoded)
    }
    fn shown(m: &mut Media, k: i64, fps: f64) -> u8 {
        m.still("c.mp4", k, fps).unwrap().pixels[0]
    }

    /// A clip whose decoder takes `ms` to open and to free, and says when it has been freed.
    struct Freed {
        ms: u64,
        freed: Arc<AtomicU64>,
    }
    struct FreedClip(Timing, u64, Arc<AtomicU64>);
    impl Backend for Freed {
        fn name(&self) -> &'static str {
            "freed"
        }
        fn open_clip(
            &self,
            _: &Path,
            _: Option<crate::colour::Source>,
        ) -> Result<Box<dyn Decoder>, Error> {
            std::thread::sleep(std::time::Duration::from_millis(self.ms));
            Ok(Box::new(FreedClip(
                at(30.0, 100),
                self.ms,
                self.freed.clone(),
            )))
        }
    }
    impl Decoder for FreedClip {
        fn timing(&self) -> &Timing {
            &self.0
        }
        fn frame(&mut self, i: usize) -> Result<Picture, Error> {
            std::thread::sleep(std::time::Duration::from_millis(self.1));
            Ok(Picture::new(1, 1, Layout::Rgba8, vec![i as u8; 4], 0))
        }
    }
    impl Drop for FreedClip {
        fn drop(&mut self) {
            std::thread::sleep(std::time::Duration::from_millis(self.1));
            self.2.fetch_add(1, Ordering::SeqCst);
        }
    }

    #[test]
    fn every_decoder_is_freed_before_the_media_is_gone() {
        // a process exits once its media is dropped: a decoder freed after that frees into libraries already gone (a
        // CUDA decoder crashed so on Linux)
        let freed = Arc::new(AtomicU64::new(0));
        let mut m = Media::new(
            Box::new(Freed {
                ms: 40,
                freed: freed.clone(),
            }),
            "/",
        )
        .pace(Pace::Every);
        // one clip open and decoding ahead, one still opening for a coming cut
        m.still("a.mp4", 0, 30.0).unwrap();
        m.preroll("b.mp4", 0, 30.0);
        drop(m);
        assert_eq!(freed.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn an_export_decodes_ahead_and_still_gets_every_frame_once() {
        let (mut m, decoded) = counted(40, 2, Pace::Every);
        assert_eq!(shown(&mut m, 0, 30.0), 0);
        // while frame 0 is drawn, the next ones decode without being asked
        std::thread::sleep(std::time::Duration::from_millis(100));
        assert_eq!(*decoded.lock().unwrap(), (0..=AHEAD).collect::<Vec<_>>());
        for k in 1..40 {
            assert_eq!(shown(&mut m, k, 30.0), k as u8);
        }
        // a 30 fps clip in a 60 fps film: each frame twice, decoded once
        let (mut m, decoded) = counted(10, 0, Pace::Every);
        for k in 0..20 {
            assert_eq!(shown(&mut m, k, 60.0), (k / 2) as u8);
        }
        assert_eq!(*decoded.lock().unwrap(), (0..10).collect::<Vec<_>>());
    }

    #[test]
    fn cuts_between_two_places_in_a_clip_decode_each_frame_once() {
        // twenty cuts of 15 stills, alternating between two runs of the clip: each run decoded once, going back
        // decoding only frames that were let go, never one still in hand
        let (mut m, decoded) = counted(500, 1, Pace::Every);
        for cut in 0..20i64 {
            let from = if cut % 2 == 0 {
                10 * cut
            } else {
                200 + 10 * cut
            };
            for k in from..from + 15 {
                assert_eq!(shown(&mut m, k, 30.0), k as u8);
            }
        }
        let d = decoded.lock().unwrap();
        let mut seen = std::collections::HashMap::new();
        for &i in d.iter() {
            *seen.entry(i).or_insert(0) += 1;
        }
        // frames 10..15 of each even cut are shown again by the next even cut: at most twice each
        assert!(seen.values().all(|&n| n <= 2), "{seen:?}");
        assert!(d.len() < 20 * (15 + AHEAD) + 1, "{}", d.len());
    }

    /// Films of clips that come and go in any order, some for one frame and some back again, drawn as an export draws
    /// them: each frame reads ahead the clips of the one `LEAD` on. Every clip shows its own frame, those open are the
    /// ones drawn in the last frames or on their way, and one read ahead is never closed before its cut.
    #[test]
    fn an_export_closes_the_clips_it_has_gone_past() {
        const LEAD: usize = 6;
        const FILM: usize = 80;
        let mut seed = 7u64;
        let mut random = |n: u64| {
            seed = seed
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (seed >> 33) % n
        };
        for _ in 0..30 {
            let freed = Arc::new(AtomicU64::new(0));
            let backend = Freed {
                ms: 0,
                freed: freed.clone(),
            };
            let mut m = Media::new(Box::new(backend), "/").pace(Pace::Every);
            let film: Vec<(String, usize, usize)> = (0..12)
                .map(|_| {
                    let from = random(FILM as u64) as usize;
                    let to = (from + 1 + random(20) as usize).min(FILM);
                    // two may be the same file at two times
                    (random(9).to_string(), from, to)
                })
                .collect();
            let on = |i: usize| {
                let of: std::collections::BTreeMap<&str, usize> = film
                    .iter()
                    .filter(|(_, from, to)| (*from..*to).contains(&i))
                    .map(|(id, from, _)| (&**id, i - from))
                    .collect();
                of
            };
            for i in 0..FILM {
                m.next_frame();
                for (key, clip) in &m.clips {
                    let near = i.saturating_sub(2)..(i + LEAD).min(FILM);
                    assert!(
                        near.clone().any(|j| on(j).contains_key(&*key.src)),
                        "{} is open at {i}",
                        key.src
                    );
                    assert!(clip.is_ok());
                }
                for id in (i..(i + LEAD).min(FILM)).flat_map(|j| on(j).into_keys()) {
                    let key = Stream::file(id);
                    assert!(
                        // those of the first frames are not read ahead
                        i < LEAD || m.clips.contains_key(&key) || m.opening.contains_key(&key),
                        "{id} is closed at {i}"
                    );
                }
                for (id, k) in on(i) {
                    let got = m.still_for(id, "", k as i64, 30.0).unwrap();
                    assert_eq!(got.pixels[0], k as u8, "{id} at {i}");
                }
                for (id, k) in on(i + LEAD) {
                    m.preroll_for(id, "", k as i64, 30.0, 0.0);
                    m.due_in(id, "", LEAD as u64);
                }
            }
            drop(m);
            assert!(freed.load(Ordering::Relaxed) > 0);
        }
    }

    #[test]
    fn a_live_reader_survives_preroll_but_releases_its_decoder_when_unused() {
        let freed = Arc::new(AtomicU64::new(0));
        let mut m = Media::new(
            Box::new(Freed {
                ms: 0,
                freed: freed.clone(),
            }),
            "/",
        )
        .pace(Pace::Live);
        for i in 0..30 {
            m.next_frame();
            m.still_for("c.mp4", &i.to_string(), 0, 30.0).unwrap();
            if i % 2 == 0 {
                m.preroll_for("c.mp4", "soon", 20, 30.0, 0.0);
            }
            assert!(m.clips.len() <= 4);
        }
        assert_eq!(
            m.still_for("c.mp4", "soon", 20, 30.0).unwrap().pixels[0],
            20
        );
        for _ in 0..3 {
            m.next_frame();
        }
        assert!(m.clips.is_empty());
        drop(m);
        assert_eq!(freed.load(Ordering::SeqCst), 31);
    }

    /// #2778: a clip opened for a coming cut is kept from look to look until the cut, however many draws lie between, and
    /// let go once no cut to it is coming: the film paused, or played on from elsewhere.
    #[test]
    fn a_clip_opened_for_a_cut_is_still_open_when_it_comes() {
        const CUTS: usize = 8;
        // eight clips of half a second each
        let videos: String = (0..CUTS)
            .map(|n| {
                let start = n as f64 / 2.0;
                format!(r#"<Video id="cut{n}" src="c{n}.mp4" start={{{start}}} duration={{0.5}}/>"#)
            })
            .collect();
        let out = crate::format::compile(&format!(
            r#"export default <Composition id="film" width={{64}} height={{36}} fps={{30}} duration={{4}}>{videos}</Composition>;"#
        ));
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        // on displays of 30, 60, 120 and 240 Hz
        for hz in [30, 60, 120, 240] {
            let freed = Arc::new(AtomicU64::new(0));
            let backend = Freed {
                ms: 0,
                freed: freed.clone(),
            };
            let mut p = crate::Painter::new(false);
            p.media = Some(Media::new(Box::new(backend), "/").pace(Pace::Live));
            let mut play = crate::playback::Playback::new();
            play.set_playing(true);
            let draw = |p: &mut crate::Painter, t: f64| {
                p.media.as_mut().unwrap().next_frame();
                let frame = comp.clip_frame_lay(t, p);
                for item in &frame.items {
                    if let crate::scene::Item::Video {
                        src,
                        id,
                        still,
                        fps,
                        ..
                    } = item
                    {
                        let m = p.media.as_mut().unwrap();
                        m.still_for(src, id, *still, *fps).unwrap();
                    }
                }
                std::thread::sleep(std::time::Duration::from_millis(1));
            };
            for n in 0..4 * hz {
                let t = n as f64 / hz as f64;
                draw(&mut p, t);
                play.read_ahead(&mut p, &comp, t);
            }
            // paused in the first cut, with the next three read ahead
            play.seek(0.0);
            for n in 0..hz / 4 {
                let t = n as f64 / hz as f64;
                draw(&mut p, t);
                play.read_ahead(&mut p, &comp, t);
            }
            std::thread::sleep(std::time::Duration::from_millis(600));
            for _ in 0..4 {
                draw(&mut p, 0.25);
            }
            let m = p.media.as_ref().unwrap();
            assert_eq!(m.requested.len(), 1, "{hz} Hz: only the clip shown");
            drop(p);
            // each cut once, then the four of the play begun again
            assert_eq!(freed.load(Ordering::SeqCst), CUTS as u64 + 4, "{hz} Hz");
        }
    }

    /// A decoder with places of its own; one opened past them is said to be in software.
    struct Seats {
        places: &'static Places,
        opened: Arc<std::sync::Mutex<Vec<(PathBuf, bool)>>>,
    }
    struct Seated(Timing, Option<places::Place>);
    impl Seats {
        fn open(
            &self,
            path: &Path,
            place: Option<places::Place>,
        ) -> Result<Box<dyn Decoder>, Error> {
            let on_gpu = place.is_some();
            self.opened.lock().unwrap().push((path.to_owned(), on_gpu));
            Ok(Box::new(Seated(at(30.0, 100), place)))
        }
    }
    impl Backend for Seats {
        fn name(&self) -> &'static str {
            "seats"
        }
        fn places(&self) -> Option<&'static Places> {
            Some(self.places)
        }
        fn open_clip(
            &self,
            path: &Path,
            _: Option<crate::colour::Source>,
        ) -> Result<Box<dyn Decoder>, Error> {
            self.open(path, self.places.take(0))
        }
        fn open_preroll(
            &self,
            path: &Path,
            _: Option<crate::colour::Source>,
            start: Start,
        ) -> Result<Box<dyn Decoder>, Error> {
            let place = match start {
                Start::With(place) => Some(place),
                Start::Asks => self.places.take(0),
                Start::Software => None,
            };
            self.open(path, place)
        }
    }
    impl Decoder for Seated {
        fn timing(&self) -> &Timing {
            &self.0
        }
        fn backend(&self) -> Option<&'static str> {
            self.1.as_ref().map(|_| "seats-hw")
        }
        fn frame(&mut self, i: usize) -> Result<Picture, Error> {
            Ok(Picture::new(1, 1, Layout::Rgba8, vec![i as u8; 4], 0))
        }
    }

    /// #2986: a clip refused a place waited for a later look, though a place was given back in between, and then the clip
    /// of a farther cut could come first. Nor may both open for the one place, and the later of them in software.
    #[test]
    fn a_place_given_back_goes_to_the_nearest_cut_without_another_look() {
        let places: &'static Places = Box::leak(Box::new(Places::new(1)));
        let on_screen: Vec<_> = (0..=PREROLL_STEPS).map(|_| places.hold()).collect();
        let mut on_screen = on_screen.into_iter();
        let opened = Arc::new(std::sync::Mutex::new(Vec::new()));
        let backend = Seats {
            places,
            opened: opened.clone(),
        };
        let mut m = Media::new(Box::new(backend), "/").pace(Pace::Live);
        m.next_frame();
        m.look_ahead(true, true);
        // more far cuts than there are readers: waiting for a place, they take no reader's seat from the near one
        for i in 0..20 {
            m.preroll_for("far.mp4", &format!("far {i}"), 20, 30.0, 90.0);
        }
        m.preroll_for("near.mp4", "near", 20, 30.0, 60.0);
        let draw = |m: &mut Media| {
            m.next_frame();
            m.look_ahead(false, false);
            std::thread::sleep(std::time::Duration::from_millis(1));
        };
        for _ in 0..5 {
            draw(&mut m);
        }
        assert!(opened.lock().unwrap().is_empty(), "no place yet");
        // one of the clips on screen goes
        on_screen.next();
        // the nearest cut's clip has the frames of its cut asked for, and not one look was taken
        let pinned = |m: &Media, src: &str, element: &str| {
            matches!(
                m.clips.get(&m.stream(src, element)),
                Some(Ok(Clip { decoder: Source::Ahead(r), .. })) if !r.pinned().is_empty()
            )
        };
        let until = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while !pinned(&m, "near.mp4", "near") {
            assert!(std::time::Instant::now() < until, "still waiting");
            draw(&mut m);
        }
        for _ in 0..5 {
            draw(&mut m);
        }
        let near = [(m.path("near.mp4"), true)];
        assert_eq!(*opened.lock().unwrap(), near, "and no other for its place");
        // played from elsewhere: the far cut is not coming, and nothing opens for it once the near one's clip is let go
        m.look_ahead(false, true);
        let until = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while !places.room(PREROLL_STEPS) {
            assert!(std::time::Instant::now() < until, "the place is kept");
            draw(&mut m);
        }
        for _ in 0..5 {
            draw(&mut m);
        }
        assert_eq!(*opened.lock().unwrap(), near);
    }

    /// #2986: the places past the cap are for the clips leaving at a cut. Tracks that stay on screen together take no more
    /// than the cap, and those beyond it are open in software before their cut.
    #[test]
    fn tracks_that_come_together_take_no_more_places_than_the_cap() {
        let places: &'static Places = Box::leak(Box::new(Places::new(2)));
        let leaving = places.take(0).unwrap();
        let opened = Arc::new(std::sync::Mutex::new(Vec::new()));
        let backend = Seats {
            places,
            opened: opened.clone(),
        };
        let mut m = Media::new(Box::new(backend), "/").pace(Pace::Live);
        let tracks = ["a.mp4", "b.mp4", "c.mp4", "d.mp4"];
        m.next_frame();
        m.look_ahead(true, true);
        m.seen_together(tracks.iter().map(|t| (*t, "track")));
        for t in tracks {
            m.preroll_for(t, "track", 20, 30.0, 60.0);
        }
        let until = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while opened.lock().unwrap().len() < tracks.len() {
            assert!(std::time::Instant::now() < until, "one still waits");
            m.next_frame();
            m.look_ahead(false, false);
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        drop(leaving);
        let on_gpu = opened.lock().unwrap().iter().filter(|o| o.1).count();
        assert_eq!(on_gpu, places.cap());
        // the decoder is hardly busy while they wait for their cut: no reason for more places
        let sampled = || (0..places::ROOM_FOR).for_each(|_| places.busy(0.1));
        sampled();
        assert_eq!(on_gpu, places.cap());
        let mut draw = |k| {
            m.next_frame();
            for t in tracks {
                m.still_for(t, "track", k, 30.0).unwrap();
            }
        };
        // nor at rest on their first frame
        draw(20);
        places.busy(0.99);
        draw(20);
        sampled();
        assert_eq!(on_gpu, places.cap());
        // nor is it as they play, but there it has room for those in software
        draw(21);
        sampled();
        assert!(places.cap() > on_gpu);
    }

    /// #1542: a clip of a quarter of a second is seen by one time ahead, and by the next a while later. Slow to open, it
    /// had nothing pinned by then and was let go, opened again and let go again, until its cut came with nothing read.
    #[test]
    fn a_clip_seen_ahead_is_kept_until_its_cut() {
        let backend = Freed {
            ms: 0,
            freed: Arc::default(),
        };
        let mut m = Media::new(Box::new(backend), "/").pace(Pace::Live);
        m.next_frame();
        m.look_ahead(true, true);
        m.preroll_for("a.mp4", "coming", 20, 30.0, 60.0);
        m.preroll_for("b.mp4", "gone by", 20, 30.0, 0.0);
        let kept = |m: &Media| {
            let mut of: Vec<_> = m.requested.keys().map(|k| k.element.clone()).collect();
            of.sort();
            of
        };
        assert_eq!(kept(&m), ["coming", "gone by"]);
        let until = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while kept(&m).len() > 1 {
            assert!(std::time::Instant::now() < until);
            m.next_frame();
            m.look_ahead(true, false);
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        assert_eq!(kept(&m), ["coming"]);
        // played from elsewhere: let go, once the half second is over that a clip with its frames asked for is kept for
        // a play that is only starting
        m.look_ahead(true, true);
        let until = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while !kept(&m).is_empty() {
            assert!(std::time::Instant::now() < until);
            m.next_frame();
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
    }

    #[test]
    fn live_elements_of_one_file_keep_their_own_frames_across_a_cut() {
        let (mut m, _) = counted(300, 0, Pace::Live);
        m.next_frame();
        for (id, k) in [("a", 118), ("b", 60), ("c", 120), ("d", 180)] {
            assert_eq!(
                m.still_for("c.mp4", id, k, 30.0).unwrap().pixels[0],
                k as u8
            );
        }
        m.next_frame();
        assert_eq!(
            m.still_for("c.mp4", "next", 39, 30.0).unwrap().pixels[0],
            39
        );
        assert_eq!(m.shown_for("c.mp4", "a"), Some(118));
        assert_eq!(m.shown_for("c.mp4", "b"), Some(60));
        assert_eq!(m.shown_for("c.mp4", "next"), Some(39));
    }

    #[test]
    fn in_real_time_a_clip_coming_into_view_is_not_waited_on() {
        // #1534: eight 4K clips on one GPU left a cut's first frame undecoded, and the drawing thread waited ~400 ms
        let (mut m, _) = counted(300, 60, Pace::Live);
        m.set_real_time(true);
        m.next_frame();
        let t = std::time::Instant::now();
        assert_eq!(m.still_for("c.mp4", "in", 39, 30.0).unwrap_err().0, PENDING);
        assert!(t.elapsed().as_millis() < 30, "{:?}", t.elapsed());
        // drawn from the first draw a frame from the one it came in at is back, never one before it
        let until = std::time::Instant::now() + std::time::Duration::from_secs(3);
        let mut k = 39;
        let shown = loop {
            k += 1;
            m.next_frame();
            match m.still_for("c.mp4", "in", k, 30.0) {
                Ok(p) => break p.pixels[0] as i64,
                Err(e) => assert_eq!(e.0, PENDING),
            }
            assert!(std::time::Instant::now() < until);
            std::thread::sleep(std::time::Duration::from_millis(10));
        };
        assert!((39..=k).contains(&shown), "{shown} at {k}");
        // then it plays on as any clip in view
        m.next_frame();
        assert!(m.still_for("c.mp4", "in", k + 1, 30.0).is_ok());
    }

    #[test]
    fn in_real_time_a_late_clip_plays_on_from_the_clock_not_back_from_its_first_frame() {
        // #1564: the first frame came 14 to 39 frames late; the clip had been sent on to the clock, and asking next for
        // the frame after the first one sent its decoder back to a key frame, after which it never caught up
        let (mut m, decoded) = counted(300, 150, Pace::Live);
        m.set_real_time(true);
        let until = std::time::Instant::now() + std::time::Duration::from_secs(3);
        let mut k = 39;
        loop {
            m.next_frame();
            if m.still_for("c.mp4", "in", k, 30.0).is_ok() {
                break;
            }
            assert!(std::time::Instant::now() < until);
            std::thread::sleep(std::time::Duration::from_millis(10));
            k += 1;
        }
        assert!(k > 45, "the first frame came {} frames late", k - 39);
        let entered = decoded.lock().unwrap().len();
        for _ in 0..10 {
            k += 1;
            m.next_frame();
            let _ = m.still_for("c.mp4", "in", k, 30.0);
            std::thread::sleep(std::time::Duration::from_millis(40));
        }
        let decoded = decoded.lock().unwrap();
        let after = &decoded[entered.saturating_sub(1)..];
        assert!(
            after.windows(2).all(|w| w[0] < w[1]),
            "decoded back after coming in: {after:?}"
        );
    }

    #[test]
    fn a_draw_counts_its_clips_as_waiting_behind_or_at_their_own_frame() {
        // what moga-play reports as the film's video frames on time (#1656)
        let (mut m, _) = counted(300, 60, Pace::Live);
        m.set_real_time(true);
        m.next_frame();
        assert!(m.still_for("c.mp4", "in", 0, 30.0).is_err());
        assert_eq!(
            m.timeliness(),
            Timeliness {
                waiting: 1,
                ..Default::default()
            }
        );
        let until = std::time::Instant::now() + std::time::Duration::from_secs(3);
        loop {
            m.next_frame();
            if m.still_for("c.mp4", "in", 0, 30.0).is_ok() {
                break;
            }
            assert!(std::time::Instant::now() < until);
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        assert!(m.timeliness().on_time());
        // the clock runs on faster than the clip decodes (60 ms a frame): it is drawn behind, from a frame before
        let mut behind = false;
        for k in 1..10 {
            m.next_frame();
            m.still_for("c.mp4", "in", k * 3, 30.0).unwrap();
            let got = m.timeliness();
            assert_eq!(got.exact + got.behind, 1);
            behind |= got.behind == 1;
        }
        assert!(behind);
    }

    #[test]
    fn in_real_time_a_clip_with_no_seat_waits_for_one_off_the_drawing_thread() {
        // #1534: past the seats, a clip drawn was decoded from its key frame on the drawing thread at every draw
        let (mut m, _) = counted(300, 0, Pace::Live);
        m.set_real_time(true);
        m.next_frame();
        for k in 0..20 {
            m.preroll_for("c.mp4", &format!("cut{k}"), 30 + k, 30.0, 0.0);
        }
        let t = std::time::Instant::now();
        assert_eq!(
            m.still_for("c.mp4", "drawn", 40, 30.0).unwrap_err().0,
            PENDING
        );
        assert!(!m.clips.contains_key(&m.stream("c.mp4", "drawn")));
        assert!(t.elapsed().as_millis() < 30, "{:?}", t.elapsed());
    }

    #[test]
    fn in_real_time_a_clip_is_opened_off_the_drawing_thread() {
        let freed = Arc::new(AtomicU64::new(0));
        let mut m = Media::new(Box::new(Freed { ms: 80, freed }), "/").pace(Pace::Live);
        m.set_real_time(true);
        m.next_frame();
        let t = std::time::Instant::now();
        assert_eq!(m.still_for("c.mp4", "in", 0, 30.0).unwrap_err().0, PENDING);
        assert!(t.elapsed().as_millis() < 40, "{:?}", t.elapsed());
        let until = std::time::Instant::now() + std::time::Duration::from_secs(3);
        let mut k = 0;
        loop {
            k += 1;
            m.next_frame();
            if m.still_for("c.mp4", "in", k, 30.0).is_ok() {
                break;
            }
            assert!(std::time::Instant::now() < until);
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
    }

    #[test]
    fn a_file_is_scanned_once_until_it_changes() {
        let dir = std::env::temp_dir().join(format!("moga-scanned-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("clip.mp4");
        std::fs::write(&file, b"one").unwrap();
        let scans = AtomicU64::new(0);
        let scan = || {
            scans.fetch_add(1, Ordering::Relaxed);
            Ok(std::fs::read(&file).unwrap().len())
        };
        // eight readers of one file at once read it once
        std::thread::scope(|s| {
            for _ in 0..8 {
                s.spawn(|| assert_eq!(scanned("test", &file, scan).unwrap(), 3));
            }
        });
        assert_eq!(scans.load(Ordering::Relaxed), 1);
        // a failed read is not kept
        assert!(scanned::<usize>("test", &file.with_extension("mov"), || Err(err("no"))).is_err());
        // changed (another length): read again
        std::fs::write(&file, b"three").unwrap();
        assert_eq!(scanned("test", &file, scan).unwrap(), 5);
        assert_eq!(scans.load(Ordering::Relaxed), 2);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn exact_waits_for_a_clip_coming_into_view() {
        let (mut m, _) = counted(300, 20, Pace::Live);
        m.next_frame();
        assert_eq!(m.still_for("c.mp4", "in", 39, 30.0).unwrap().pixels[0], 39);
    }

    #[test]
    fn a_late_preview_keeps_decoding_forward_even_when_the_clock_runs_away() {
        let (mut m, decoded) = counted(600, 2, Pace::Live);
        shown(&mut m, 0, 30.0);
        for k in 1..100 {
            m.next_frame();
            assert!(usize::from(shown(&mut m, k, 30.0)) <= k as usize);
        }
        // A stationary playhead must settle even if its first request arrived during overload.
        let until = crate::clock::Instant::now() + std::time::Duration::from_secs(3);
        while shown(&mut m, 99, 30.0) != 99 {
            assert!(crate::clock::Instant::now() < until);
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        let d = decoded.lock().unwrap();
        assert!(d.windows(2).all(|w| w[0] < w[1]), "{d:?}");
        assert!(d.len() >= 48, "{d:?}");
    }

    /// A stopped clock: only the decoder can ask for another draw.
    fn wait_for_paused_picture(m: &mut Media, k: u8) {
        use std::sync::mpsc::channel;
        use std::time::Duration;

        let (wake, draws) = channel();
        let until = std::time::Instant::now() + Duration::from_secs(3);
        loop {
            let wake = wake.clone();
            m.redraw_when_ready(move || wake.send(()).unwrap());
            draws
                .recv_timeout(until.saturating_duration_since(std::time::Instant::now()))
                .expect("a paused preview never redrew");
            m.next_frame();
            if let Ok(p) = m.still("c.mp4", k.into(), 30.0)
                && p.pixels[0] == k
            {
                break;
            }
        }
        // Reading ahead after the requested frame must not keep a paused view drawing.
        m.redraw_when_ready(move || wake.send(()).unwrap());
        assert_eq!(
            draws.recv_timeout(Duration::from_secs(1)),
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected)
        );
    }

    #[test]
    fn a_paused_seek_redraws_until_the_latest_picture_arrives() {
        let (mut m, _) = counted(400, 10, Pace::Live);
        m.next_frame();
        assert_eq!(shown(&mut m, 0, 30.0), 0);
        // Move again before the first seek finishes, then stop.
        m.next_frame();
        assert_eq!(shown(&mut m, 300, 30.0), 0);
        m.next_frame();
        assert_ne!(shown(&mut m, 53, 30.0), 53);
        wait_for_paused_picture(&mut m, 53);
    }

    #[test]
    fn a_paused_cut_redraws_when_the_clip_opens_and_its_picture_arrives() {
        let (mut m, _) = counted(100, 10, Pace::Live);
        m.set_real_time(true);
        m.next_frame();
        assert_eq!(m.still("c.mp4", 53, 30.0).unwrap_err().0, PENDING);
        wait_for_paused_picture(&mut m, 53);
    }

    /// Playing, jumping back and on again: what the reader holds (read ahead, and ahead of where a jump back left)
    /// stays within the ledger's budget, and the preview still reaches every frame it is sent to.
    #[test]
    fn a_preview_holds_no_more_than_its_ledger_allows() {
        let (m, _) = counted(400, 1, Pace::Live);
        // 4 bytes a frame: the frame shown and 4 more
        let ledger = Arc::new(crate::memory::Ledger::new(20));
        let mut m = m.with_ledger(ledger.clone());
        let reach = |m: &mut Media, k: i64| {
            let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
            while shown(m, k, 30.0) != k as u8 {
                assert!(std::time::Instant::now() < until, "never reached {k}");
                std::thread::sleep(std::time::Duration::from_millis(2));
                m.next_frame();
            }
        };
        for round in 0..3 {
            for k in 0..30 {
                m.next_frame();
                reach(&mut m, k);
            }
            // back to the start, then far on and back again
            for k in [2, 200, 5] {
                m.next_frame();
                reach(&mut m, k);
            }
            assert!(
                ledger.peak() <= ledger.budget(),
                "round {round}: peak {} of {}",
                ledger.peak(),
                ledger.budget()
            );
        }
        drop(m);
        assert_eq!(ledger.used(), 0, "every frame given back");
    }

    /// A clip's opening frames, pinned before anything was shown, are let go once the clock passes them without
    /// showing one: a clip behind from its start holds them to the end otherwise.
    #[test]
    fn opening_frames_passed_unshown_are_let_go() {
        let (m, _) = counted(400, 1, Pace::Live);
        let ledger = Arc::new(crate::memory::Ledger::new(1 << 20));
        let mut m = m.with_ledger(ledger.clone());
        // the first call opens it off this thread; the next pins the opening
        m.preroll("c.mp4", 0, 30.0);
        std::thread::sleep(std::time::Duration::from_millis(50));
        m.preroll("c.mp4", 0, 30.0);
        std::thread::sleep(std::time::Duration::from_millis(50));
        let pinned = |m: &Media| {
            m.clips.values().any(|c| {
                matches!(c, Ok(Clip { decoder: Source::Ahead(r), .. }) if !r.pinned().is_empty())
            })
        };
        assert!(pinned(&m), "the opening is pinned");
        // the first picture back is already past the opening
        let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while shown(&mut m, 100, 30.0) != 100 {
            assert!(std::time::Instant::now() < until, "never reached 100");
            std::thread::sleep(std::time::Duration::from_millis(2));
            m.next_frame();
        }
        assert!(!pinned(&m), "the opening is let go");
    }

    #[test]
    fn a_jump_gives_up_the_frame_it_left() {
        use std::time::{Duration, Instant};
        // 60 frames a group, 10 ms each, as a long-GOP clip on a busy decoder
        struct Group(Arc<std::sync::Mutex<Vec<usize>>>);
        struct Clip(Timing, Stop, Arc<std::sync::Mutex<Vec<usize>>>);
        impl Backend for Group {
            fn name(&self) -> &'static str {
                "group"
            }
            fn open_clip(
                &self,
                _: &Path,
                _: Option<crate::colour::Source>,
            ) -> Result<Box<dyn Decoder>, Error> {
                let clip = Clip(at(30.0, 200), Stop::default(), self.0.clone());
                Ok(Box::new(clip))
            }
            fn turns(&self) -> Arc<ahead::Turns> {
                ahead::Turns::new(1)
            }
        }
        impl Decoder for Clip {
            fn timing(&self) -> &Timing {
                &self.0
            }
            fn gives_up_on_jumps(&self) -> bool {
                true
            }
            fn cancel_with(&mut self, stop: Arc<std::sync::atomic::AtomicBool>) {
                self.1.set(stop);
            }
            fn frame(&mut self, i: usize) -> Result<Picture, Error> {
                for _ in 0..=i % 60 {
                    self.1.check()?;
                    std::thread::sleep(Duration::from_millis(10));
                }
                self.2.lock().unwrap().push(i);
                Ok(Picture::new(1, 1, Layout::Rgba8, vec![i as u8; 4], 0))
            }
        }
        let decoded = Arc::new(std::sync::Mutex::new(Vec::new()));
        let mut m = Media::new(Box::new(Group(decoded.clone())), "/").pace(Pace::Live);
        let reach = |m: &mut Media, k: u8| {
            let until = Instant::now() + Duration::from_secs(5);
            loop {
                m.next_frame();
                if m.still("c.mp4", k.into(), 30.0).unwrap().pixels[0] == k {
                    return;
                }
                assert!(Instant::now() < until, "never reached {k}");
                std::thread::sleep(Duration::from_millis(5));
            }
        };
        reach(&mut m, 0);
        // 179 is 600 ms from its key frame; let it start, then leave
        m.next_frame();
        m.still("c.mp4", 179, 30.0).unwrap();
        std::thread::sleep(Duration::from_millis(100));
        m.next_frame();
        m.still("c.mp4", 62, 30.0).unwrap();
        reach(&mut m, 62);
        assert!(!decoded.lock().unwrap().contains(&179), "{decoded:?}");
        // given up, not failed: it decodes when asked for again
        reach(&mut m, 179);
    }

    /// What others hold (another clip's frames, the pictures shown) leaves this reader less than its share: it asks
    /// for as many as fit, still one at a time when nothing does, and plays on.
    #[test]
    fn a_reader_asks_only_for_what_the_ledger_has_room_for() {
        let (m, _) = counted(400, 1, Pace::Live);
        let ledger = Arc::new(crate::memory::Ledger::new(20));
        let others = ledger.charge(crate::memory::Class::Ahead, 12);
        let mut m = m.with_ledger(ledger.clone());
        for k in 0..60 {
            m.next_frame();
            let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
            while shown(&mut m, k, 30.0) != k as u8 {
                assert!(std::time::Instant::now() < until, "never reached {k}");
                std::thread::sleep(std::time::Duration::from_millis(2));
                m.next_frame();
            }
        }
        // 12 held by others, 4 a frame: the one shown and one asked past the budget at most
        assert!(ledger.peak() <= 20 + 4, "peak {}", ledger.peak());
        drop((m, others));
        assert_eq!(ledger.used(), 0);
    }

    /// A clip opened for a coming cut reads the cut's frames with nothing free: they have the room it set aside, as it
    /// shows none yet. Read one by one as room came, the cut's first frame was late (BEAR-PC, #2995).
    #[test]
    fn a_coming_cut_is_read_whatever_else_is_held() {
        let (m, decoded) = counted(400, 1, Pace::Live);
        let ledger = Arc::new(crate::memory::Ledger::new(20));
        let _others = ledger.charge(crate::memory::Class::Ahead, 20);
        let mut m = m.with_ledger(ledger.clone());
        let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while decoded.lock().unwrap().len() < 4 {
            let read = decoded.lock().unwrap().clone();
            assert!(std::time::Instant::now() < until, "read {read:?}");
            m.next_frame();
            m.look_ahead(true, false);
            m.preroll("c.mp4", 40, 30.0);
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        assert!(ledger.peak() <= 20 + 4 * 4, "peak {}", ledger.peak());
    }

    /// Clips whose decoders cannot keep up, all asking at once: the room each asks for is held as it asks, so they
    /// never each count on the same room; the one frame each waits on fits in the room it set aside.
    #[test]
    fn readers_behind_at_once_stay_within_the_ledger() {
        let (m, _) = counted(400, 15, Pace::Live);
        // 4 bytes a frame, 16 clips: a share of 5 frames each
        let ledger = Arc::new(crate::memory::Ledger::new(16 * 4 * 5));
        let mut m = m.with_ledger(ledger.clone());
        let names: Vec<String> = (0..16).map(|i| format!("{i}.mp4")).collect();
        let clips: Vec<&str> = names.iter().map(String::as_str).collect();
        let start = std::time::Instant::now();
        while start.elapsed() < std::time::Duration::from_millis(1500) {
            m.next_frame();
            // the clock runs at 60 frames a second, faster than the decoders
            let k = (start.elapsed().as_secs_f64() * 60.0) as i64;
            for c in &clips {
                let _ = m.still(c, k, 30.0);
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        let most = ledger.budget();
        assert!(ledger.peak() <= most, "peak {} past {most}", ledger.peak());
        drop(m);
        assert_eq!(ledger.used(), 0);
    }

    /// A clip whose decoder cannot keep up falls behind and catches up now and then: once it has timed a catch-up,
    /// it lands about where the clock is when it gets there, not where the clock was when it left.
    #[test]
    fn a_lagging_clip_catches_up_to_where_the_clock_will_be() {
        use std::time::{Duration, Instant};
        // 30 ms a frame against the clock's 17 (60 frames a second); a seek (any frame but the next) 300 ms more
        struct Slow;
        struct SlowClip(Timing, Option<usize>);
        impl Backend for Slow {
            fn name(&self) -> &'static str {
                "slow"
            }
            fn turns(&self) -> Arc<ahead::Turns> {
                ahead::Turns::new(1)
            }
            fn open_clip(
                &self,
                _: &Path,
                _: Option<crate::colour::Source>,
            ) -> Result<Box<dyn Decoder>, Error> {
                Ok(Box::new(SlowClip(at(60.0, 3000), None)))
            }
        }
        impl Decoder for SlowClip {
            fn timing(&self) -> &Timing {
                &self.0
            }
            fn frame(&mut self, i: usize) -> Result<Picture, Error> {
                let seek = self.1.is_none_or(|j| i != j + 1);
                std::thread::sleep(Duration::from_millis(if seek { 330 } else { 30 }));
                self.1 = Some(i);
                Ok(Picture::new(
                    1,
                    1,
                    Layout::Rgba8,
                    (i as u32).to_le_bytes().to_vec(),
                    0,
                ))
            }
        }
        let mut m = Media::new(Box::new(Slow), "/").pace(Pace::Live);
        m.set_real_time(true);
        let start = Instant::now();
        let (mut last, mut landed) = (0usize, Vec::new());
        while start.elapsed() < Duration::from_secs(8) {
            m.next_frame();
            let k = (start.elapsed().as_secs_f64() * 60.0) as i64;
            if let Ok(p) = m.still("c.mp4", k, 60.0) {
                let shown = u32::from_le_bytes(p.pixels[..4].try_into().unwrap()) as usize;
                // a catch-up landed: how far behind the clock it is
                if shown >= last + 8 {
                    landed.push(k - shown as i64);
                }
                last = shown;
            }
            std::thread::sleep(Duration::from_millis(8));
        }
        // the first catch-ups have nothing timed yet and land a seek behind (about 20 frames); the last two land
        // within a few frames of the clock
        assert!(
            landed.len() >= 3,
            "caught up {} times: {landed:?}",
            landed.len()
        );
        assert!(
            landed.iter().rev().take(2).all(|&lag| lag.abs() <= 5),
            "behind the clock as each landed: {landed:?}"
        );
    }

    #[test]
    fn a_preview_never_waits_on_a_seek() {
        let (mut m, _) = counted(400, 80, Pace::Live);
        shown(&mut m, 0, 30.0);
        for k in 1..5 {
            shown(&mut m, k, 30.0);
        }
        // a cut back to the start and one far ahead: the frame shown stays, at once
        for k in [0, 300] {
            let t = crate::clock::Instant::now();
            shown(&mut m, k, 30.0);
            assert!(t.elapsed().as_millis() < 40, "waited {:?}", t.elapsed());
        }
        // and the frame asked for comes
        for _ in 0..50 {
            if shown(&mut m, 300, 30.0) == (300 % 256) as u8 {
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        panic!("never reached frame 300");
    }

    #[test]
    fn a_cut_read_ahead_comes_into_view_at_once() {
        let (mut m, _) = counted(400, 80, Pace::Live);
        for k in 0..5 {
            m.next_frame();
            shown(&mut m, k, 30.0);
        }
        // cut away; while away, the film says it comes back at frame 200 soon
        for _ in 0..6 {
            m.next_frame();
            m.preroll("c.mp4", 200, 30.0);
            std::thread::sleep(std::time::Duration::from_millis(60));
        }
        m.next_frame();
        let t = crate::clock::Instant::now();
        assert_eq!(shown(&mut m, 200, 30.0), 200);
        assert!(t.elapsed().as_millis() < 20, "waited {:?}", t.elapsed());
        // and plays on from there
        m.next_frame();
        assert!(shown(&mut m, 201, 30.0) >= 200);
    }

    /// Frames shown from the frame cache in real time still tell their clips where the film is
    /// (`Painter::follow_clips`): the frame painted after the stretch finds its clip's own picture, not a reader left
    /// where the stretch began.
    #[test]
    fn clips_follow_the_clock_through_frames_shown_from_the_cache() {
        let (mut m, _) = counted(400, 2, Pace::Live);
        m.set_real_time(true);
        let mut painter = crate::Painter::new(false);
        painter.media = Some(m);
        let frame = |k: i64| -> crate::scene::Frame {
            serde_json::from_value(serde_json::json!({"width":4,"height":4,"items":[
                {"kind":"video","place":{"x":0,"y":0},"w":4,"h":4,"src":"c.mp4","still":k,"fps":30.0}
            ]}))
            .unwrap()
        };
        let on_time = |painter: &mut crate::Painter, k: i64| {
            painter.paint(&frame(k));
            painter.media.as_ref().unwrap().timeliness().on_time()
        };
        for k in 0..10 {
            let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
            while !on_time(&mut painter, k) {
                assert!(std::time::Instant::now() < until, "never reached {k}");
                std::thread::sleep(std::time::Duration::from_millis(2));
            }
        }
        // a stretch shown from the cache, at the clock's pace
        for k in 10..60 {
            painter.follow_clips(&frame(k));
            std::thread::sleep(std::time::Duration::from_millis(8));
        }
        assert!(on_time(&mut painter, 60), "the clip was left behind");
    }

    /// A play going round to the start finds the clip's opening cued and shows it, then plays on from there: the
    /// reader asks for the frames after the opening, not for those after where the last round ended.
    #[test]
    fn a_clip_played_round_to_its_start_plays_on_past_its_opening() {
        let (mut m, _) = counted(400, 2, Pace::Live);
        m.set_real_time(true);
        let reach = |m: &mut Media, k: i64| {
            let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
            while m.still("c.mp4", k, 30.0).ok().map(|p| p.pixels[0]) != Some((k % 256) as u8) {
                assert!(std::time::Instant::now() < until, "never reached {k}");
                std::thread::sleep(std::time::Duration::from_millis(2));
                m.next_frame();
            }
        };
        // cued as a player cues its playhead: the opening is kept for the next round
        m.preroll("c.mp4", 0, 30.0);
        std::thread::sleep(std::time::Duration::from_millis(50));
        m.preroll("c.mp4", 0, 30.0);
        std::thread::sleep(std::time::Duration::from_millis(100));
        for k in (0..20).chain(370..400) {
            m.next_frame();
            reach(&mut m, k);
        }
        // the round's end: the play starts again
        m.restart();
        for k in 0..30 {
            m.next_frame();
            reach(&mut m, k);
        }
    }

    /// A play going round whose first draws come a few frames late still finds the clip's opening: it shows the
    /// opening's last frame while the reader reads on, rather than nothing until a seek comes back.
    #[test]
    fn a_round_that_comes_in_past_the_opening_shows_it_while_reading_on() {
        let (mut m, _) = counted(400, 20, Pace::Live);
        m.set_real_time(true);
        let reach = |m: &mut Media, k: i64| {
            let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
            while m.still("c.mp4", k, 30.0).ok().map(|p| p.pixels[0]) != Some((k % 256) as u8) {
                assert!(std::time::Instant::now() < until, "never reached {k}");
                std::thread::sleep(std::time::Duration::from_millis(2));
                m.next_frame();
            }
        };
        m.preroll("c.mp4", 0, 30.0);
        std::thread::sleep(std::time::Duration::from_millis(50));
        m.preroll("c.mp4", 0, 30.0);
        std::thread::sleep(std::time::Duration::from_millis(200));
        for k in (0..5).chain(370..380) {
            m.next_frame();
            reach(&mut m, k);
        }
        // the round starts again, its first draw 6 frames in
        m.restart();
        m.next_frame();
        let shown = m.still("c.mp4", 6, 30.0).map(|p| p.pixels[0]);
        assert!(
            matches!(shown, Ok(0..=5)),
            "shown {shown:?} instead of the opening"
        );
        for k in 7..30 {
            m.next_frame();
            reach(&mut m, k);
        }
    }

    /// A frame still decoding as a play goes round comes back after the round's first draw let the rest of the
    /// run before go: the next draw lets it go too, rather than hold it until the clock gets there.
    #[test]
    fn a_frame_back_after_the_play_went_round_is_not_held() {
        let (mut m, _) = counted(400, 30, Pace::Live);
        m.set_real_time(true);
        let reach = |m: &mut Media, k: i64| {
            let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
            while m.still("c.mp4", k, 30.0).ok().map(|p| p.pixels[0]) != Some((k % 256) as u8) {
                assert!(std::time::Instant::now() < until, "never reached {k}");
                std::thread::sleep(std::time::Duration::from_millis(2));
                m.next_frame();
            }
        };
        m.preroll("c.mp4", 0, 30.0);
        std::thread::sleep(std::time::Duration::from_millis(50));
        m.preroll("c.mp4", 0, 30.0);
        std::thread::sleep(std::time::Duration::from_millis(200));
        for k in (0..5).chain(370..380) {
            m.next_frame();
            reach(&mut m, k);
        }
        m.restart();
        m.next_frame();
        let _ = m.still("c.mp4", 0, 30.0);
        // what was decoding as the round turned comes back
        std::thread::sleep(std::time::Duration::from_millis(150));
        for k in 0..12 {
            m.next_frame();
            reach(&mut m, k);
        }
        let held = match &m.clips.get(&Stream::file("c.mp4")) {
            Some(Ok(Clip {
                decoder: Source::Ahead(r),
                ..
            })) => r.held(),
            _ => panic!("no reader"),
        };
        assert!(
            held.iter().all(|&i| i < 300),
            "frames from the round before held: {held:?}"
        );
    }

    #[test]
    fn a_clip_read_ahead_before_it_is_ever_shown_opens_at_once() {
        let (mut m, decoded) = counted(100, 80, Pace::Live);
        // the first call opens it off this thread and returns at once; a later one pins the cut's frames
        let t = crate::clock::Instant::now();
        m.preroll("c.mp4", 40, 30.0);
        assert!(t.elapsed().as_millis() < 20);
        std::thread::sleep(std::time::Duration::from_millis(50));
        m.preroll("c.mp4", 40, 30.0);
        std::thread::sleep(std::time::Duration::from_millis(400));
        m.next_frame();
        let t = crate::clock::Instant::now();
        assert_eq!(shown(&mut m, 40, 30.0), 40);
        assert!(t.elapsed().as_millis() < 20, "waited {:?}", t.elapsed());
        // with the one before, in case the sample came a frame late
        assert_eq!(decoded.lock().unwrap()[..4], [39, 40, 41, 42]);
    }

    /// A film at 30 fps: d.mp4 until 1 s, then a cut to c.mp4 from its still 300.
    fn film(t: f64) -> crate::scene::Frame {
        let (src, still) = if t < 1.0 {
            ("d.mp4", (t * 30.0 + 1e-9).floor() as i64)
        } else {
            ("c.mp4", 300 + ((t - 1.0) * 30.0 + 1e-9).floor() as i64)
        };
        serde_json::from_value(serde_json::json!({
            "width": 16.0, "height": 9.0,
            "items": [{"kind": "video", "place": {"x": 0.0, "y": 0.0}, "w": 16.0, "h": 9.0,
                       "src": src, "still": still, "fps": 30.0}]
        }))
        .unwrap()
    }

    #[test]
    fn a_cut_is_read_ahead_from_its_first_frame_though_sampled_late() {
        let (m, decoded) = counted(400, 10, Pace::Live);
        let mut p = crate::Painter::new(false);
        p.media = Some(m);
        // drawing at 0.8 s, after a stall: the sample half a second on lands 9 frames past the cut
        let soon = film(1.3);
        p.preroll_from(0.8, 1.3, 0.5, &soon, |_, t| film(t));
        std::thread::sleep(std::time::Duration::from_millis(50));
        p.preroll_from(0.8, 1.3, 0.5, &soon, |_, t| film(t));
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert_eq!(decoded.lock().unwrap()[..4], [299, 300, 301, 302]);
    }

    fn fed(n: usize) -> Media {
        let mut m = Media::new(native(), "/nowhere");
        m.feed(
            "clip.mp4",
            Timing {
                times: (0..n).map(|i| i as f64 / 30.0).collect(),
                end: n as f64 / 30.0,
            },
        );
        m
    }

    fn px(i: usize) -> Picture {
        Picture::new(1, 1, Layout::Rgba8, vec![i as u8, 0, 0, 255], 0)
    }

    #[test]
    fn a_fed_clip_asks_for_its_frames_and_holds_the_last_one_until_the_next_comes() {
        let mut m = fed(60);
        m.next_frame();
        assert_eq!(m.still("clip.mp4", 0, 30.0).unwrap_err().0, PENDING);
        assert_eq!(
            m.wants(),
            vec![Wanted {
                preview: String::new(),
                reading: None,
                src: "clip.mp4".into(),
                frames: (0..=AHEAD).collect(),
                waited: true,
                open: false
            }]
        );
        assert!(m.wants().is_empty(), "asked once");
        for i in 0..=2 {
            m.put_frame("clip.mp4", i, px(i)).unwrap();
        }
        m.next_frame();
        assert_eq!(m.still("clip.mp4", 0, 30.0).unwrap().pixels[0], 0);
        m.next_frame();
        assert_eq!(m.still("clip.mp4", 2, 30.0).unwrap().pixels[0], 2);
        // playing on past what came: frame 2 stays on screen, and 3 is asked for first
        m.next_frame();
        assert_eq!(m.still("clip.mp4", 3, 30.0).unwrap().pixels[0], 2);
        let wants = m.wants();
        assert_eq!(wants[0].frames.first(), Some(&3), "{wants:?}");
        assert!(wants[0].waited);
        assert_eq!(m.shown("clip.mp4"), Some(2));
    }

    #[test]
    fn a_fed_clip_decoded_behind_the_clock_plays_on_with_the_frames_that_come() {
        // #1495: the host hands in frames the clock has already passed; the film moves on with them rather than
        // holding the last frame that came in time
        let mut m = fed(600);
        m.put_frame("clip.mp4", 0, px(0)).unwrap();
        m.next_frame();
        assert_eq!(m.still("clip.mp4", 0, 30.0).unwrap().pixels[0], 0);
        m.wants();
        for (drawn, came) in [(10, 4), (20, 15), (30, 27)] {
            m.put_frame("clip.mp4", came, px(came)).unwrap();
            m.next_frame();
            assert_eq!(
                m.still("clip.mp4", drawn, 30.0).unwrap().pixels[0],
                came as u8
            );
            assert_eq!(m.shown("clip.mp4"), Some(came));
            assert_eq!(
                m.wants()[0].frames.first(),
                Some(&(drawn as usize)),
                "the frame drawn is still asked for first"
            );
        }
        // nothing newer came: the frame shown stays
        m.next_frame();
        assert_eq!(m.still("clip.mp4", 31, 30.0).unwrap().pixels[0], 27);
        // and stepping back shows the latest frame before the one drawn, not one after it
        m.put_frame("clip.mp4", 25, px(25)).unwrap();
        m.next_frame();
        assert_eq!(m.still("clip.mp4", 26, 30.0).unwrap().pixels[0], 25);
    }

    #[test]
    fn a_fed_clip_coming_back_after_a_cut_waits_rather_than_flash_an_old_frame() {
        let mut m = fed(600);
        m.put_frame("clip.mp4", 10, px(10)).unwrap();
        m.next_frame();
        assert_eq!(m.still("clip.mp4", 10, 30.0).unwrap().pixels[0], 10);
        // out of view for a while, then back at frame 400
        for _ in 0..5 {
            m.next_frame();
        }
        // the cut prerolled: its frames are asked for before it is drawn
        m.preroll("clip.mp4", 400, 30.0);
        assert_eq!(
            m.wants(),
            vec![Wanted {
                preview: String::new(),
                reading: None,
                src: "clip.mp4".into(),
                frames: vec![400, 401, 402, 403],
                waited: false,
                open: false
            }]
        );
        // drawn before they came: nothing, never frame 10
        m.next_frame();
        assert_eq!(m.still("clip.mp4", 400, 30.0).unwrap_err().0, PENDING);
    }

    /// A file's colour interpretation is kept in the project's media table (`library/media.json`, ops/media-ids.ts):
    /// its clips and pictures open with it, by whichever path the film names the file, and once the table says
    /// another, they open again with that.
    #[test]
    fn the_project_says_what_a_file_was_recorded_in() {
        use std::sync::{Arc, Mutex};
        struct Files(Arc<Mutex<Vec<Option<crate::colour::Source>>>>);
        impl Backend for Files {
            fn name(&self) -> &'static str {
                "files"
            }
            fn open_clip(
                &self,
                _: &Path,
                colour: Option<crate::colour::Source>,
            ) -> Result<Box<dyn Decoder>, Error> {
                self.0.lock().unwrap().push(colour);
                Err(err("no clip"))
            }
            fn open_picture(&self, _: &Path, _: u64) -> Result<Picture, Error> {
                Ok(px(1))
            }
        }
        let root =
            std::env::temp_dir().join(format!("moga-project-colours-{}", std::process::id()));
        std::fs::create_dir_all(root.join("library")).unwrap();
        let table = |clip: &str, still: Option<&str>| {
            let colour = |c: Option<&str>| c.map_or(json!(null), |c| json!(c));
            let t = json!({
                "clip": { "path": "media/clip.mp4", "bytes": 1, "hash": "a", "colour": clip },
                "still": { "path": "media/still.png", "bytes": 1, "hash": "b", "colour": colour(still) },
                "plain": { "path": "media/plain.mp4", "bytes": 1, "hash": "c" },
            });
            std::fs::write(root.join("library/media.json"), t.to_string()).unwrap();
        };
        use serde_json::json;
        table("slog3-sgamut3cine", Some("vlog-vgamut"));
        let opened = Arc::new(Mutex::new(vec![]));
        let mut m = Media::new(Box::new(Files(opened.clone())), &root);
        let slog3 = crate::colour::Source::interpret("slog3-sgamut3cine");
        let vlog = crate::colour::Source::interpret("vlog-vgamut");
        let _ = m.timing("/media/clip.mp4");
        let _ = m.timing("media/plain.mp4");
        assert_eq!(*opened.lock().unwrap(), vec![slog3, None]);
        assert_eq!(Some(m.picture("media/still.png").unwrap().colour), vlog);

        // said again: only what changed opens again
        std::thread::sleep(std::time::Duration::from_millis(20));
        table("logc4-awg4", None);
        m.next_frame();
        let _ = m.timing("/media/clip.mp4");
        let _ = m.timing("media/plain.mp4");
        assert_eq!(
            *opened.lock().unwrap(),
            vec![slog3, None, crate::colour::Source::interpret("logc4-awg4")]
        );
        assert!(m.picture("media/still.png").unwrap().colour.is_srgb());
        let saved = std::fs::read(root.join("library/media.json")).unwrap();
        m.preview_original("media/clip.mp4", true);
        let _ = m.timing("/media/clip.mp4");
        assert_eq!(opened.lock().unwrap().last(), Some(&None));
        m.preview_original("media/clip.mp4", false);
        let _ = m.timing("/media/clip.mp4");
        assert_eq!(
            opened.lock().unwrap().last(),
            Some(&crate::colour::Source::interpret("logc4-awg4"))
        );
        assert_eq!(
            std::fs::read(root.join("library/media.json")).unwrap(),
            saved
        );
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_backend_the_host_decodes_for_asks_to_have_clips_and_pictures_handed_in() {
        struct Host;
        impl Backend for Host {
            fn name(&self) -> &'static str {
                "host"
            }
            fn fed(&self) -> bool {
                true
            }
            fn open_clip(
                &self,
                _: &Path,
                _: Option<crate::colour::Source>,
            ) -> Result<Box<dyn Decoder>, Error> {
                panic!("never opened here")
            }
            fn open_picture(&self, _: &Path, _: u64) -> Result<Picture, Error> {
                panic!("never opened here")
            }
        }
        let mut m = Media::new(Box::new(Host), "/");
        m.next_frame();
        assert_eq!(m.still("a.mp4", 0, 30.0).unwrap_err().0, PENDING);
        assert_eq!(m.picture("p.png").unwrap_err().0, PENDING);
        let open = |src: &str| Wanted {
            preview: String::new(),
            reading: None,
            src: src.into(),
            frames: vec![],
            waited: true,
            open: true,
        };
        assert_eq!(m.wants(), vec![open("a.mp4"), open("p.png")]);
        m.insert("p.png", -1, px(7));
        assert_eq!(m.picture("p.png").unwrap().pixels[0], 7);
        m.feed(
            "a.mp4",
            Timing {
                times: vec![0.0],
                end: 1.0 / 30.0,
            },
        );
        m.put_frame("a.mp4", 0, px(1)).unwrap();
        m.next_frame();
        assert_eq!(m.still("a.mp4", 0, 30.0).unwrap().pixels[0], 1);
        assert!(m.wants().iter().all(|w| !w.open && !w.waited));

        // The web host must be able to return the same frame with two different code ranges.
        for reading in ["original", "applelog"] {
            assert_eq!(
                m.layer_frame("mix.mp4", "", 0, 30., Some(reading))
                    .unwrap_err()
                    .0,
                PENDING
            );
            let w = m.wants().into_iter().find(|w| w.src == "mix.mp4").unwrap();
            assert_eq!(w.reading.as_deref(), Some(reading));
            m.feed_for(
                "mix.mp4",
                String::new(),
                w.reading.clone(),
                Timing {
                    times: vec![0.],
                    end: 1.,
                },
            );
            m.put_frame_for("mix.mp4", String::new(), w.reading, 0, px(3))
                .unwrap();
        }
        for reading in ["applelog", "original"] {
            let p = m.layer_frame("mix.mp4", "", 0, 30., Some(reading)).unwrap();
            assert_eq!(p.colour.is_log(), reading == "applelog");
        }
        m.forget_source(m.path("mix.mp4"));

        // During playback each layer has its own fed cursor. Late replies cannot
        // replace a full-resolution frame, even when a readback interleaves them.
        m.host_preview = true;
        for (id, colour) in [("left", 2), ("right", 3)] {
            assert_eq!(m.still_for("a.mp4", id, 0, 30.).unwrap_err().0, PENDING);
            assert!(m.wants().iter().any(|w| w.open && w.preview == id));
            m.feed_for(
                "a.mp4",
                id.into(),
                None,
                Timing {
                    times: vec![0.],
                    end: 1.,
                },
            );
            m.put_frame_for("a.mp4", id.into(), None, 0, px(colour))
                .unwrap();
        }
        assert_eq!(m.still_for("a.mp4", "left", 0, 30.).unwrap().pixels[0], 2);
        assert_eq!(m.still_for("a.mp4", "right", 0, 30.).unwrap().pixels[0], 3);
        // A readback draws the original, and the preview's clips stay for its next draw (#1578).
        m.host_preview = false;
        for _ in 0..3 {
            m.next_frame();
        }
        assert_eq!(m.still_for("a.mp4", "left", 0, 30.).unwrap().pixels[0], 1);
        m.put_frame_for("a.mp4", "left".into(), None, 0, px(4))
            .unwrap();
        assert_eq!(m.clips.len(), 3);
        m.host_preview = true;
        m.next_frame();
        assert_eq!(m.still_for("a.mp4", "left", 0, 30.).unwrap().pixels[0], 2);
        assert!(m.wants().iter().all(|w| !w.open && !w.waited));
        // two of the preview's draws without them, and they go
        for _ in 0..3 {
            m.next_frame();
        }
        assert_eq!(m.clips.len(), 1);

        // a colour interpretation: what was handed in before is asked for again, and what comes takes it
        m.host_preview = false;
        let log = crate::colour::Source::interpret("vlog-vgamut").unwrap();
        m.interpret("p.png", Some(log));
        assert_eq!(m.picture("p.png").unwrap_err().0, PENDING);
        m.insert("p.png", -1, px(7));
        assert_eq!(m.picture("p.png").unwrap().colour, log);
        m.interpret("a.mp4", Some(log));
        m.next_frame();
        assert_eq!(m.still("a.mp4", 0, 30.0).unwrap_err().0, PENDING);
        let timing = Timing {
            times: vec![0.0],
            end: 1.0 / 30.0,
        };
        m.feed("a.mp4", timing);
        m.put_frame("a.mp4", 0, px(1)).unwrap();
        m.next_frame();
        assert_eq!(m.still("a.mp4", 0, 30.0).unwrap().colour, log);
        // said again, it stays; taken back, the tags count again
        m.interpret("a.mp4", Some(log));
        assert_eq!(m.still("a.mp4", 0, 30.0).unwrap().colour, log);
        m.interpret("a.mp4", None);
        assert_eq!(m.still("a.mp4", 0, 30.0).unwrap_err().0, PENDING);
    }

    #[test]
    fn fed_offsets_converge_even_when_only_one_frame_arrives_per_draw() {
        let mut m = fed(600);
        let offsets = [180, 0, 120, 60, 120];
        let mut delivered = vec![];
        for _ in 0..=offsets.len() {
            m.next_frame();
            let shown = offsets.map(|i| m.still("clip.mp4", i, 30.).ok().map(|p| p.pixels[0]));
            let asks = m.wants();
            if !asks.iter().any(|w| w.waited) {
                assert_eq!(shown, offsets.map(|i| Some(i as u8)));
                assert_eq!(delivered.len(), 4);
                return;
            }
            let index = asks[0].frames[0];
            assert!(
                offsets.contains(&(index as i64)),
                "prefetch before a missing frame: {index}"
            );
            assert!(!delivered.contains(&index), "asked again for {index}");
            delivered.push(index);
            m.put_frame("clip.mp4", index, px(index)).unwrap();
        }
        panic!("never got all offsets in one draw: {delivered:?}");
    }

    #[test]
    fn a_fed_draw_can_exceed_the_cache_budget_then_release_its_offsets() {
        let mut m = fed(600);
        let count = FED_KEEP + 2;
        let indices: Vec<_> = (0..count).map(|n| n * 10).collect();
        m.next_frame();
        for &i in indices.iter().rev() {
            assert_eq!(m.still("clip.mp4", i as i64, 30.).unwrap_err().0, PENDING);
        }
        assert_eq!(m.wants()[0].frames, indices);
        for &i in &indices {
            m.put_frame("clip.mp4", i, px(i)).unwrap();
        }
        m.next_frame();
        for &i in indices.iter().rev() {
            assert_eq!(
                m.still("clip.mp4", i as i64, 30.).unwrap().pixels[0],
                i as u8
            );
        }
        assert!(m.wants().is_empty());
        let cached = |m: &Media| {
            let Source::Fed(f) = &m.clips[&Stream::file("clip.mp4")].as_ref().unwrap().decoder
            else {
                panic!("fed")
            };
            f.frames.len()
        };
        assert_eq!(cached(&m), count);
        m.next_frame();
        m.wants();
        assert!(cached(&m) <= FED_KEEP);
    }

    #[test]
    fn a_fed_clip_keeps_a_bounded_number_of_frames() {
        let mut m = fed(600);
        for i in 0..200 {
            m.put_frame("clip.mp4", i, px(i)).unwrap();
        }
        m.next_frame();
        m.still("clip.mp4", 100, 30.0).unwrap();
        m.wants();
        let Some(Ok(Clip {
            decoder: Source::Fed(f),
            ..
        })) = m.clips.get(&Stream::file("clip.mp4"))
        else {
            panic!("fed")
        };
        assert!(f.frames.len() <= FED_KEEP, "{}", f.frames.len());
        assert!(f.frames.contains_key(&100) && !f.frames.contains_key(&10));
        assert!(
            Media::new(native(), "/")
                .put_frame("x.mp4", 0, px(0))
                .is_err()
        );
    }

    #[test]
    fn a_visible_reader_reuses_its_cued_opening_across_a_loop() {
        let (m, decoded) = counted(400, 0, Pace::Live);
        let mut p = crate::Painter::new(false);
        p.media = Some(m);
        let until = crate::clock::Instant::now() + std::time::Duration::from_secs(5);
        assert!(p.cue(0., 0.5, until, |_, t| film(t)));
        let m = p.media.as_mut().unwrap();
        for k in 0..20 {
            m.next_frame();
            while m.still("d.mp4", k, 30.).unwrap().pixels[0] != k as u8 {
                assert!(crate::clock::Instant::now() < until);
                std::thread::yield_now();
            }
        }
        m.restart();
        m.next_frame();
        assert_eq!(m.still("d.mp4", 0, 30.).unwrap().pixels[0], 0);
        assert_eq!(
            decoded.lock().unwrap().iter().filter(|&&k| k == 0).count(),
            1
        );
    }

    #[test]
    fn a_jump_back_onto_the_cued_opening_plays_on_from_it() {
        // #1632: a seek back to 0:00 found the cued opening frames still held, asked on from where the reader had
        // been before the jump, and the picture stayed on the last opening frame until the clock got back there
        let (m, _) = counted(400, 0, Pace::Live);
        let mut p = crate::Painter::new(false);
        p.media = Some(m);
        let until = crate::clock::Instant::now() + std::time::Duration::from_secs(5);
        assert!(p.cue(0., 0.5, until, |_, t| film(t)));
        let m = p.media.as_mut().unwrap();
        let play = |m: &mut Media, ks: std::ops::Range<i64>| {
            for k in ks {
                m.next_frame();
                while m.still("d.mp4", k, 30.).unwrap().pixels[0] != k as u8 {
                    assert!(
                        crate::clock::Instant::now() < until,
                        "stuck before frame {k}"
                    );
                    std::thread::yield_now();
                }
            }
        };
        play(m, 0..90);
        play(m, 0..30);
    }

    #[test]
    fn a_loop_never_rewinds_a_playing_reader_until_the_boundary() {
        let (mut m, decoded) = counted(300, 0, Pace::Live);
        m.next_frame();
        shown(&mut m, 260, 30.);
        m.preroll("c.mp4", 0, 30.);
        let until = crate::clock::Instant::now() + std::time::Duration::from_secs(5);
        assert!(m.settle("c.mp4", until));
        assert!(!decoded.lock().unwrap().contains(&0));
        m.restart();
        m.next_frame();
        assert_eq!(shown(&mut m, 0, 30.), 0);
    }

    #[test]
    fn cue_at_an_offset_does_not_decode_the_previous_shot() {
        let (m, decoded) = counted(400, 0, Pace::Live);
        let mut p = crate::Painter::new(false);
        p.media = Some(m);
        let until = crate::clock::Instant::now() + std::time::Duration::from_secs(5);
        assert!(p.cue(1., 0.5, until, |_, t| film(t)));
        assert_eq!(*decoded.lock().unwrap(), [300, 301, 302, 303]);
    }

    #[test]
    fn cue_reads_the_playhead_before_the_rest_of_the_same_shot() {
        let (m, decoded) = counted(400, 0, Pace::Live);
        let mut p = crate::Painter::new(false);
        p.media = Some(m);
        let until = crate::clock::Instant::now() + std::time::Duration::from_secs(5);
        assert!(p.cue(0., 0.5, until, |_, t| film(t)));
        assert_eq!(*decoded.lock().unwrap(), [0, 1, 2, 3]);
    }

    #[test]
    fn a_full_device_defers_speculation_but_never_refuses_a_visible_clip() {
        struct Full;
        impl Backend for Full {
            fn name(&self) -> &'static str {
                "full"
            }
            fn places(&self) -> Option<&'static Places> {
                let places: &'static Places = Box::leak(Box::new(Places::new(1)));
                for _ in 0..=PREROLL_STEPS {
                    std::mem::forget(places.hold());
                }
                Some(places)
            }
            fn open_clip(
                &self,
                _: &Path,
                _: Option<crate::colour::Source>,
            ) -> Result<Box<dyn Decoder>, Error> {
                Ok(Box::new(CountedClip(at(30., 60), 0, Default::default())))
            }
        }
        let mut m = Media::new(Box::new(Full), "/").pace(Pace::Live);
        m.preroll("c.mp4", 20, 30.);
        assert!(m.opening.is_empty());
        m.next_frame();
        assert_eq!(shown(&mut m, 20, 30.), 20);
    }

    #[test]
    fn a_cued_playhead_waits_on_nothing_at_its_first_frame_or_a_cut_soon_after() {
        let (m, decoded) = counted(400, 40, Pace::Live);
        let mut p = crate::Painter::new(false);
        p.media = Some(m);
        // play from 0.8 s: d.mp4 at its frame 24, and the cut to c.mp4 at 1 s within the half second cued
        let until = crate::clock::Instant::now() + std::time::Duration::from_secs(5);
        assert!(p.cue(0.8, 0.5, until, |_, t| film(t)));
        let d = decoded.lock().unwrap().clone();
        assert!(
            d.contains(&24) && [299, 300, 301, 302].iter().all(|k| d.contains(k)),
            "{d:?}"
        );
        let m = p.media.as_mut().unwrap();
        m.next_frame();
        let t = crate::clock::Instant::now();
        assert_eq!(m.still("d.mp4", 24, 30.0).unwrap().pixels[0], 24);
        for k in 0..6 {
            m.next_frame();
            m.still("d.mp4", 25 + k, 30.0).unwrap();
        }
        m.next_frame();
        assert_eq!(
            m.still("c.mp4", 300, 30.0).unwrap().pixels[0],
            (300 % 256) as u8
        );
        assert!(t.elapsed().as_millis() < 30, "waited {:?}", t.elapsed());
    }

    #[test]
    fn a_clip_on_screen_is_not_read_ahead_from_where_it_began() {
        let (m, _) = counted(400, 1, Pace::Live);
        let mut p = crate::Painter::new(false);
        p.media = Some(m);
        // d.mp4 has shown since 0 s (read ahead then too); drawing its frame 25, the sample ahead is its frame 29
        p.media.as_mut().unwrap().still("d.mp4", 0, 30.0).unwrap();
        p.preroll_from(0.0, 0.5, 0.5, &film(0.5), |_, t| film(t));
        for k in 1..=25 {
            p.media.as_mut().unwrap().next_frame();
            p.media.as_mut().unwrap().still("d.mp4", k, 30.0).unwrap();
        }
        for _ in 0..3 {
            p.preroll_from(0.84, 0.99, 0.15, &film(0.99), |_, t| film(t));
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        // it is read ahead from the frame sampled, never from its first frames behind the playhead (shown and let go,
        // on BEAR-PC they were read again with a seek back four times in a second)
        let cut = p.cuts.get(&("d.mp4".to_owned(), String::new(), 0));
        assert_eq!(cut.map(|c| c.first), Some(None));
    }

    /// #2778: a clip on screen from the film's start was read ahead for the loop from the frame each sample landed on,
    /// so its decoder went forward and back while the last cuts needed it.
    #[test]
    fn a_loop_reads_ahead_a_clips_first_frames_whichever_frame_is_sampled() {
        let (m, decoded) = counted(400, 1, Pace::Live);
        let mut p = crate::Painter::new(false);
        p.media = Some(m);
        // it plays from the start, and is found on screen there
        p.media.as_mut().unwrap().still("d.mp4", 0, 30.0).unwrap();
        p.preroll_from(0.0, 0.5, 0.5, &film(0.5), |_, t| film(t));
        for k in 1..=29 {
            p.media.as_mut().unwrap().next_frame();
            p.media.as_mut().unwrap().still("d.mp4", k, 30.0).unwrap();
        }
        // the cut to c.mp4 has come, and d.mp4 is let go
        for k in 300..310 {
            p.media.as_mut().unwrap().next_frame();
            p.media.as_mut().unwrap().still("c.mp4", k, 30.0).unwrap();
        }
        std::thread::sleep(std::time::Duration::from_millis(200));
        decoded.lock().unwrap().clear();
        // near the film's end, samples past the loop land 6 frames in, then 2, then 9
        for soon in [0.21, 0.08, 0.31] {
            for _ in 0..2 {
                p.preroll_from(1.9, soon, 0.1 + soon, &film(soon), |_, t| film(t));
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
        }
        assert_eq!(*decoded.lock().unwrap(), [0, 1, 2, 3]);
    }

    /// A random film of cuts between three clips at 30 fps: (src, the clip's still at its first frame, frames long).
    fn random_cuts(r: &mut impl FnMut(u64) -> u64) -> Vec<(&'static str, i64, i64)> {
        (0..3 + r(6))
            .map(|_| {
                (
                    ["a.mp4", "b.mp4", "c.mp4"][r(3) as usize],
                    r(200) as i64,
                    3 + r(25) as i64,
                )
            })
            .collect()
    }

    /// The film's frame at `t` seconds.
    fn cut_at(film: &[(&str, i64, i64)], t: f64) -> crate::scene::Frame {
        let mut f = (t * 30.0 + 1e-9).floor() as i64;
        let mut seg = film[film.len() - 1];
        let mut k = seg.1 + seg.2 - 1;
        for &s in film {
            if f < s.2 {
                seg = s;
                k = s.1 + f;
                break;
            }
            f -= s.2;
        }
        serde_json::from_value(serde_json::json!({
            "width": 16.0, "height": 9.0,
            "items": [{"kind": "video", "place": {"x": 0.0, "y": 0.0}, "w": 16.0, "h": 9.0,
                       "src": seg.0, "still": k, "fps": 30.0}]
        }))
        .unwrap()
    }

    /// Plays random films of cuts as a preview and as an export would, with seeks, pre-rolling as moga-play and
    /// moga-gpu do. An export shows every frame exactly; a preview shows, for a clip that has just come into view, a
    /// frame of the cut it came in on (never one from elsewhere in the clip), and, playing on, never goes back.
    #[test]
    fn a_monkey_playing_cuts_never_sees_a_wrong_picture() {
        for seed in 1..=12u64 {
            let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1;
            let mut r = |n: u64| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                x % n
            };
            let film = random_cuts(&mut r);
            let total: i64 = film.iter().map(|s| s.2).sum();
            for pace in [Pace::Every, Pace::Live] {
                let (m, _) = counted(256, 1 + r(4), pace);
                let mut p = crate::Painter::new(false);
                p.media = Some(m);
                // what each clip showed on the frame drawn last, and on which drawn frame
                let mut last: HashMap<&str, (i64, u8)> = HashMap::new();
                let mut f = 0i64;
                for drawn in 0..(total * 3 / 2) {
                    // now and then a seek
                    if r(25) == 0 {
                        f = r(total as u64) as i64;
                    }
                    let t = f as f64 / 30.0;
                    let frame = cut_at(&film, t);
                    let crate::scene::Item::Video { src, still, .. } = &frame.items[0] else {
                        unreachable!()
                    };
                    let (src, still) = (film.iter().find(|s| s.0 == src).unwrap().0, *still);
                    let m = p.media.as_mut().unwrap();
                    m.next_frame();
                    let got = m.still(src, still, 30.0).unwrap().pixels[0];
                    // the cut this frame is in: the stills it spans up to this one
                    let mut g = f;
                    let mut first = still;
                    for s in &film {
                        if g < s.2 {
                            first = s.1;
                            break;
                        }
                        g -= s.2;
                    }
                    let ctx = format!("seed {seed} {pace:?} drawn {drawn} frame {f} {src}@{still}");
                    if pace == Pace::Every {
                        assert_eq!(got, still as u8, "{ctx}");
                    } else {
                        let continuing = last.get(src).is_some_and(|&(d, _)| d == drawn - 1);
                        let in_cut = (first..=still).any(|k| k as u8 == got);
                        if !continuing {
                            assert!(
                                in_cut,
                                "{ctx}: came into view showing {got}, not a frame of its cut"
                            );
                        }
                    }
                    last.insert(src, (drawn, got));
                    let soon = (t + 0.5) % (total as f64 / 30.0);
                    let painter = &mut p;
                    painter
                        .preroll_from(t, soon, 0.5, &cut_at(&film, soon), |_, s| cut_at(&film, s));
                    f = (f + 1) % total;
                    if pace == Pace::Live {
                        std::thread::sleep(std::time::Duration::from_millis(2));
                    }
                }
            }
        }
    }

    #[test]
    fn an_export_reads_a_cut_ahead_too() {
        let (mut m, _) = counted(400, 40, Pace::Every);
        m.next_frame();
        shown(&mut m, 0, 30.0);
        m.next_frame();
        m.next_frame();
        m.preroll("c.mp4", 300, 30.0);
        std::thread::sleep(std::time::Duration::from_millis(300));
        m.next_frame();
        let t = crate::clock::Instant::now();
        assert_eq!(shown(&mut m, 300, 30.0), (300 % 256) as u8);
        assert!(t.elapsed().as_millis() < 20, "waited {:?}", t.elapsed());
    }

    #[test]
    fn samples_sliding_past_a_cut_keep_its_first_frames_pinned() {
        let (mut m, decoded) = counted(400, 30, Pace::Live);
        m.next_frame();
        shown(&mut m, 0, 30.0);
        // away from the clip; the film sampled ahead shows it from 237, then the samples slide on before the cut
        for _ in 0..2 {
            m.next_frame();
        }
        for k in 237..250 {
            m.preroll("c.mp4", k, 30.0);
            std::thread::sleep(std::time::Duration::from_millis(15));
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
        m.next_frame();
        let t = crate::clock::Instant::now();
        assert_eq!(shown(&mut m, 237, 30.0), 237);
        assert!(t.elapsed().as_millis() < 20, "waited {:?}", t.elapsed());
        assert!(decoded.lock().unwrap().contains(&236));
    }

    #[test]
    fn a_clip_back_in_view_after_a_cut_shows_its_own_frame_not_the_last_one() {
        let (mut m, _) = counted(400, 30, Pace::Live);
        for k in 0..5 {
            m.next_frame();
            shown(&mut m, k, 30.0);
        }
        // a cut away from it for a few frames, then back to another place in it
        for _ in 0..3 {
            m.next_frame();
        }
        m.next_frame();
        assert_eq!(shown(&mut m, 200, 30.0), 200);
        // while it stays in view, a jump holds the frame shown instead of waiting
        m.next_frame();
        let t = crate::clock::Instant::now();
        assert_eq!(shown(&mut m, 350, 30.0), 200);
        assert!(t.elapsed().as_millis() < 20, "waited {:?}", t.elapsed());
    }

    #[test]
    fn going_back_decodes_a_frame_let_go_again() {
        let (mut m, _) = counted(40, 0, Pace::Every);
        for k in 0..20 {
            shown(&mut m, k, 30.0);
        }
        assert_eq!(shown(&mut m, 3, 30.0), 3);
        assert_eq!(shown(&mut m, 4, 30.0), 4);
        assert_eq!(shown(&mut m, 30, 30.0), 30);
    }

    /// Frames that decode on their own, `ms` each, on `workers` threads, counting how many decode at once.
    struct Slow {
        timing: Timing,
        ms: u64,
        workers: usize,
        busy: Arc<(
            std::sync::atomic::AtomicUsize,
            std::sync::atomic::AtomicUsize,
        )>,
    }
    struct SlowDecoder(
        Timing,
        u64,
        Arc<(
            std::sync::atomic::AtomicUsize,
            std::sync::atomic::AtomicUsize,
        )>,
    );
    impl Frames for Slow {
        fn timing(&self) -> &Timing {
            &self.timing
        }
        fn decoder(&self) -> Box<dyn Decoder> {
            Box::new(SlowDecoder(self.timing.clone(), self.ms, self.busy.clone()))
        }
        fn workers(&self) -> usize {
            self.workers
        }
    }
    impl Decoder for SlowDecoder {
        fn timing(&self) -> &Timing {
            &self.0
        }
        fn frame(&mut self, i: usize) -> Result<Picture, Error> {
            use std::sync::atomic::Ordering::SeqCst;
            let now = self.2.0.fetch_add(1, SeqCst) + 1;
            self.2.1.fetch_max(now, SeqCst);
            std::thread::sleep(std::time::Duration::from_millis(self.1));
            self.2.0.fetch_sub(1, SeqCst);
            Ok(Picture::new(1, 1, Layout::Rgba8, vec![i as u8; 4], 0))
        }
    }

    #[test]
    fn frames_that_decode_on_their_own_keep_up_on_several_threads() {
        // 16 ms a frame, a frame due every 5 ms: one thread shows about a third of them, four keep up
        let busy: Arc<(
            std::sync::atomic::AtomicUsize,
            std::sync::atomic::AtomicUsize,
        )> = Arc::default();
        let slow = Slow {
            timing: at(30.0, 200),
            ms: 16,
            workers: 4,
            busy: busy.clone(),
        };
        let mut m = Media::new(
            Box::new(Counted {
                n: 0,
                ms: 0,
                decoded: Default::default(),
                turns: ahead::Turns::new(4),
            }),
            "/",
        )
        .pace(Pace::Live);
        m.insert_frames("baked", Arc::new(slow));
        let mut seen = vec![];
        for k in 0..200 {
            seen.push(m.still("baked", k, 30.0).unwrap().pixels[0] as usize);
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        assert!(seen.windows(2).all(|w| w[0] <= w[1]), "{seen:?}");
        let shown = seen.iter().collect::<std::collections::HashSet<_>>().len();
        assert!(shown > 120, "only {shown} of 200 shown: {seen:?}");
        assert!(busy.1.load(std::sync::atomic::Ordering::SeqCst) > 1);
        assert_eq!(m.read_ms("baked").map(|r| r.1), Some(4));
    }

    #[test]
    fn a_preview_slower_to_decode_than_to_play_holds_frames_and_never_goes_back() {
        // 12 ms a frame against 60 stills a second of a 30 fps clip... played at 4 ms a still, decoding cannot keep up
        let (mut m, decoded) = counted(120, 12, Pace::Live);
        let mut seen = vec![];
        let start = crate::clock::Instant::now();
        for k in 0..120 {
            seen.push(shown(&mut m, k, 30.0));
            std::thread::sleep(std::time::Duration::from_millis(4));
        }
        // only the first frame waited for its decode
        assert!(
            start.elapsed().as_millis() < 120 * 4 + 1000,
            "{:?}",
            start.elapsed()
        );
        assert!(seen.windows(2).all(|w| w[0] <= w[1]), "{seen:?}");
        assert!(*seen.last().unwrap() > 30, "{seen:?}");
        // frames that would come too late were skipped, not decoded
        assert!(decoded.lock().unwrap().len() < 100);
        // paused, it catches up with the frame asked for
        for _ in 0..50 {
            if shown(&mut m, 119, 30.0) == 119 {
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        panic!("never caught up: {seen:?}");
    }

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

    /// What the clips of a computer hold, in steps: one as a clip is opened, and one with each frame it decodes until
    /// it holds [`SmallClip::ALL`]. With `fit` the system refuses what goes past it, and opening a clip takes
    /// [`SmallClip::MOMENT`] more than it keeps.
    #[derive(Clone)]
    struct Small {
        held: Arc<std::sync::atomic::AtomicUsize>,
        most: Arc<std::sync::atomic::AtomicUsize>,
        fit: Option<Arc<std::sync::atomic::AtomicUsize>>,
    }

    struct SmallClip {
        timing: Timing,
        all: Small,
        own: usize,
        of: u8,
    }

    impl SmallClip {
        const ALL: usize = 4;
        const MOMENT: usize = 3;

        fn grow(&mut self, moment: usize) -> Result<(), Error> {
            use std::sync::atomic::Ordering::Relaxed;
            if self.own < Self::ALL {
                let fit = self
                    .all
                    .fit
                    .as_ref()
                    .map_or(usize::MAX, |f| f.load(Relaxed));
                let more = |held| (held + 1 + moment <= fit).then_some(held + 1);
                let held = self.all.held.try_update(Relaxed, Relaxed, more);
                let held = held.map_err(|_| err("no memory (0x8007000E)"))? + 1;
                self.own += 1;
                self.all.most.fetch_max(held, Relaxed);
            }
            Ok(())
        }
    }

    impl Drop for SmallClip {
        fn drop(&mut self) {
            self.all
                .held
                .fetch_sub(self.own, std::sync::atomic::Ordering::Relaxed);
        }
    }

    impl Decoder for SmallClip {
        fn timing(&self) -> &Timing {
            &self.timing
        }
        fn frame(&mut self, i: usize) -> Result<Picture, Error> {
            // what it holds more comes after its first frame, which the drawing waits for, while others are opened
            if self.own > 1 && self.own < Self::ALL {
                std::thread::sleep(std::time::Duration::from_millis(2));
            }
            self.grow(0)?;
            Ok(Picture::new(
                1,
                1,
                Layout::Rgba8,
                vec![self.of, i as u8, 0, 255],
                0,
            ))
        }
    }

    impl Backend for Small {
        fn name(&self) -> &'static str {
            "small"
        }
        fn open_clip(
            &self,
            path: &Path,
            _: Option<crate::colour::Source>,
        ) -> Result<Box<dyn Decoder>, Error> {
            let mut clip = SmallClip {
                timing: timing_of((0..60).map(|i| (i as f64 / 30.0, 1.0 / 30.0)).collect()),
                all: self.clone(),
                own: 0,
                of: path.file_name().unwrap().to_str().unwrap().parse().unwrap(),
            };
            clip.grow(self.fit.as_ref().map_or(0, |_| SmallClip::MOMENT))?;
            Ok(Box::new(clip))
        }
    }

    /// #3091: an export of any clips, on a computer with room for few of them, draws every frame as one with room for
    /// all does, and never holds more than there is, though a clip holds more some time after it is opened; with
    /// room for none it says which file did not fit, and once there is room again every clip stays open.
    #[test]
    fn an_export_short_of_memory_opens_no_more_clips_than_fit() {
        exports_short_of_memory(false);
    }

    /// The same where opening a clip takes more for a moment than it keeps, and the system refuses it.
    #[test]
    fn an_export_refused_memory_draws_on_with_fewer_clips() {
        exports_short_of_memory(true);
    }

    /// With a little too much held, an export closes a clip, not many: each closed one is opened again every frame.
    #[test]
    fn an_export_short_of_a_little_memory_closes_one_clip() {
        use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
        let held = Arc::new(AtomicUsize::new(0));
        let total = Arc::new(AtomicUsize::new(200));
        let backend = Small {
            held: held.clone(),
            most: Arc::default(),
            fit: None,
        };
        let mut m = Media::new(Box::new(backend), "/").pace(Pace::Every);
        let (now_held, all) = (held.clone(), total.clone());
        m.left = Arc::new(move || {
            let left = all.load(Relaxed).saturating_sub(now_held.load(Relaxed));
            Some(left as u64 * (150 << 20))
        });
        for k in 0..6 {
            m.next_frame();
            for n in 0..8 {
                m.still(&n.to_string(), k, 30.0).unwrap();
            }
        }
        total.store(8 * SmallClip::ALL + 1, Relaxed);
        m.next_frame();
        assert_eq!(m.clips.len(), 7);
    }

    /// #3177: when the GPU has no memory for a frame, the frame is drawn again from clips decoded in software, the same
    /// pictures; those opened later ask the GPU again.
    #[test]
    fn a_frame_the_gpu_had_no_memory_for_is_drawn_from_clips_off_it() {
        #[derive(Default)]
        struct Starts(Arc<std::sync::Mutex<Vec<bool>>>);
        impl Backend for Starts {
            fn name(&self) -> &'static str {
                "starts"
            }
            fn open_clip(
                &self,
                path: &Path,
                colour: Option<crate::colour::Source>,
            ) -> Result<Box<dyn Decoder>, Error> {
                self.open_preroll(path, colour, Start::Asks)
            }
            fn open_preroll(
                &self,
                path: &Path,
                colour: Option<crate::colour::Source>,
                start: Start,
            ) -> Result<Box<dyn Decoder>, Error> {
                let software = matches!(start, Start::Software);
                self.0.lock().unwrap().push(software);
                let small = Small {
                    held: Arc::default(),
                    most: Arc::default(),
                    fit: None,
                };
                small.open_clip(path, colour)
            }
        }
        for left in [u64::MAX, 700 << 20] {
            let starts = Arc::<std::sync::Mutex<Vec<bool>>>::default();
            let mut m = Media::new(Box::new(Starts(starts.clone())), "/").pace(Pace::Every);
            m.left = Arc::new(move || Some(left));
            let draw = |m: &mut Media, files: &[&str]| {
                m.next_frame();
                let of = |f: &&str| m.still(f, 3, 30.0).unwrap().pixels.clone();
                let drawn: Vec<_> = files.iter().map(of).collect();
                (drawn, std::mem::take(&mut *starts.lock().unwrap()))
            };
            let (first, asked) = draw(&mut m, &["1", "2"]);
            assert_eq!(asked, [false, false]);
            m.leave_gpu();
            let (again, asked) = draw(&mut m, &["1", "2"]);
            assert_eq!(asked, [true, true], "with {left} left");
            assert!(again == first);
            assert!(
                draw(&mut m, &["1", "2", "3"])
                    .1
                    .iter()
                    .all(|software| !software)
            );
        }
    }

    /// A frame that does not fit is said with the files it shows, each once, and one of many files names a few.
    #[test]
    fn a_frame_says_which_files_it_shows() {
        let backend = Small {
            held: Arc::default(),
            most: Arc::default(),
            fit: None,
        };
        let mut m = Media::new(Box::new(backend), "/").pace(Pace::Every);
        let mut shows = |files: &[&str]| {
            m.next_frame();
            for f in files {
                m.still(f, 0, 30.0).unwrap();
            }
            m.shows()
        };
        assert_eq!(shows(&["2", "1", "2"]), "1, 2");
        let many = shows(&["1", "2", "3", "4", "5"]);
        assert!(
            many.contains("5 videos") && many.contains("1, 2, 3 and 2 more"),
            "{many}"
        );
    }

    fn exports_short_of_memory(refuses: bool) {
        use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
        const STEP: u64 = 150 << 20;
        for seed in 1..40u32 {
            let mut x = seed.wrapping_mul(2_654_435_769);
            let mut below = move |n: u32| {
                x ^= x << 13;
                x ^= x >> 17;
                x ^= x << 5;
                x % n
            };
            let (held, most) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
            let total = Arc::new(AtomicUsize::new(below(60) as usize));
            let backend = Small {
                held: held.clone(),
                most: most.clone(),
                fit: refuses.then(|| total.clone()),
            };
            let mut m = Media::new(Box::new(backend), "/").pace(Pace::Every);
            let (now_held, all) = (held.clone(), total.clone());
            let left = move || {
                let left = all.load(Relaxed).saturating_sub(now_held.load(Relaxed));
                left as u64 * STEP
            };
            let now = left.clone();
            m.left = Arc::new(move || Some(now()));
            let mut shown: Vec<u8> = vec![];
            for k in 0..60i64 {
                // another program takes nearly all that is left beside what the open clips come to hold, or gives it back
                let calm = k % 20 >= 10;
                if k % 20 == 17 {
                    m.finish_closing();
                    let open = m.clips.len() + m.opening.len();
                    let used = open * SmallClip::ALL;
                    total.store(used + (below(3) * below(20)) as usize, Relaxed);
                    most.store(0, Relaxed);
                }
                if !calm && below(4) == 0 {
                    shown = (0..below(12)).map(|_| below(30) as u8).collect();
                    shown.sort_unstable();
                    shown.dedup();
                }
                m.next_frame();
                let mut refused = false;
                for &n in &shown {
                    match m.still(&n.to_string(), k, 30.0) {
                        Ok(p) => {
                            assert!(!refused, "drew on after a file did not fit");
                            assert_eq!(p.pixels[..2], [n, k as u8], "seed {seed} frame {k}");
                        }
                        Err(e) => {
                            assert!(e.0.contains("not enough memory"), "{e}");
                            let needs = if refuses { 5 * STEP } else { 256 << 20 };
                            assert!(left() < needs, "refused with {} left", left());
                            let held = held.load(Relaxed);
                            assert_eq!(held, 0, "seed {seed}: refused with clips to close");
                            refused = true;
                        }
                    }
                }
                assert_eq!(m.short().is_some(), refused);
                if refused {
                    // an export ends here
                    break;
                }
                if !calm && below(2) == 0 {
                    m.preroll(&below(30).to_string(), k, 30.0);
                }
                let fit = total.load(Relaxed);
                assert!(
                    most.load(Relaxed) <= fit,
                    "seed {seed} frame {k}: {} steps held where {fit} fit",
                    most.load(Relaxed)
                );
            }
            if m.short().is_none() {
                // the other program ends: before long every clip of a full frame stays open again
                shown = (0..12).collect();
                total.store(200, Relaxed);
                let back = (60..160).any(|k| {
                    m.next_frame();
                    for &n in &shown {
                        m.still(&n.to_string(), k, 30.0).unwrap();
                    }
                    let open = |n: &u8| m.clips.keys().any(|key| *key.src == n.to_string());
                    shown.iter().all(open)
                });
                assert!(back, "seed {seed}: still opens clips for one frame");
            }
            drop(m);
            assert_eq!(held.load(Relaxed), 0);
        }
    }
}
