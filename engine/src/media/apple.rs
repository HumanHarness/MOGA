//! Video decoded by AVFoundation (macOS and iOS): the platform's own decoder, in the app's own process, so the phone
//! needs no ffmpeg. An `AVAssetReader` per clip reads the video track as pixel buffers backed by IOSurfaces, in the
//! decoder's own format (so the renderer samples each one as a Metal texture where the decoder wrote it,
//! `apple_surface.rs`): nothing is copied.
//!
//! AVFoundation never turns the decoder's Y′CbCr into RGB itself: its conversion is its own (the matrix it guesses for
//! an untagged clip, its own chroma filter and range handling), 26–30 dB from ffmpeg's in the worst frames. The planes
//! go to the GPU as they are and `crate::yuv` turns them into R′G′B′ with the matrix the clip is tagged with (untagged,
//! BT.601, as ffmpeg takes it), by the same sums as the ffmpeg backend's NV12: 8-bit 4:2:0 in limited range, nearly
//! all footage, as `Layout::Nv12`, the same picture to the bit as ffmpeg's; any other depth, range or subsampling the
//! decoder writes in two planes as RGBA. A clip tagged as anything but sRGB / BT.709 SDR (HDR, wide gamut) comes as
//! 16-bit RGBA, its values still as the clip encodes them (AVFoundation neither converts its gamut nor tone maps it),
//! with its tags and a PQ clip's own peak on the picture for the renderer to convert (`crate::colour`), as the ffmpeg
//! backend's `rgba64le`. Only a format with no such planes, or a matrix with no sums, is left to AVFoundation's BGRA,
//! drawn as sRGB.
//!
//! Frame times come from the track's samples themselves (read once without decoding), so the frame behind each still
//! is chosen by the same rule as on every other platform (`super::still_frames`).

use super::{Backend, Decoder, Error, Layout, Picture, Surface, Timing, YuvMatrix, err, timing_of};
use crate::colour::Source;
use crate::yuv::Chroma;
use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::AnyObject;
use objc2_av_foundation::{
    AVAssetReader, AVAssetReaderStatus, AVAssetReaderTrackOutput, AVAssetTrack, AVMediaTypeVideo,
    AVURLAsset,
};
use objc2_core_foundation::{CFData, CFString};
use objc2_core_media::{
    CMFormatDescription, CMSampleTimingInfo, CMTime, CMTimeRange,
    kCMFormatDescriptionExtension_ChromaLocationTopField,
    kCMFormatDescriptionExtension_ColorPrimaries,
    kCMFormatDescriptionExtension_ContentLightLevelInfo,
    kCMFormatDescriptionExtension_MasteringDisplayColorVolume,
    kCMFormatDescriptionExtension_TransferFunction, kCMFormatDescriptionExtension_YCbCrMatrix,
    kCMTimePositiveInfinity,
};
use objc2_core_video::{
    CVPixelBufferGetBaseAddress, CVPixelBufferGetBaseAddressOfPlane, CVPixelBufferGetBytesPerRow,
    CVPixelBufferGetBytesPerRowOfPlane, CVPixelBufferGetHeight, CVPixelBufferGetHeightOfPlane,
    CVPixelBufferGetPixelFormatType, CVPixelBufferGetWidth, CVPixelBufferGetWidthOfPlane,
    CVPixelBufferLockBaseAddress, CVPixelBufferLockFlags, CVPixelBufferUnlockBaseAddress,
    kCVImageBufferYCbCrMatrixKey, kCVPixelBufferIOSurfacePropertiesKey,
    kCVPixelBufferMetalCompatibilityKey, kCVPixelBufferPixelFormatTypeKey,
    kCVPixelFormatType_32BGRA, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
    kCVPixelFormatType_444YpCbCr16BiPlanarVideoRange,
};
use objc2_core_video::{
    kCVImageBufferContentLightLevelInfoKey, kCVImageBufferMasteringDisplayColorVolumeKey,
};
use objc2_foundation::{NSDictionary, NSNumber, NSString, NSURL};
use std::path::Path;
use std::ptr::null_mut;

/// Frames this far ahead of the last one are reached by decoding forward; farther, by starting a reader there.
const AHEAD: usize = 48;
/// Microseconds: fine enough to land between any two frames.
const SCALE: i32 = 1_000_000;

pub struct AvFoundation;

impl Backend for AvFoundation {
    fn name(&self) -> &'static str {
        "avfoundation"
    }

    fn open_clip(&self, path: &Path, colour: Option<Source>) -> Result<Box<dyn Decoder>, Error> {
        let opened = autoreleasepool(|_| open(path, colour));
        // a file AVFoundation cannot read (WebM, VP9, Matroska) goes to ffmpeg, as on Windows, and so does one it says
        // it decodes and then does not, as it opens or at any frame (#2137)
        #[cfg(not(target_os = "ios"))]
        return match opened {
            Ok(None) => super::ffmpeg::Ffmpeg::default().open_clip(path, colour),
            Ok(Some(own)) => Ok(Box::new(Covered {
                path: path.to_path_buf(),
                interpretation: colour,
                own,
                drew: false,
                instead: None,
                preview: false,
                stop: None,
            })),
            Err(why) => match super::ffmpeg::Ffmpeg::default().open_clip(path, colour) {
                Ok(ffmpeg) => Ok(Box::new(Instead { ffmpeg, why })),
                Err(e) => Err(both(&why, &e)),
            },
        };
        // the phone has no ffmpeg
        #[cfg(target_os = "ios")]
        match opened? {
            Some(clip) => Ok(Box::new(clip)),
            None => Err(err(format!(
                "{}: this kind of video does not play on iOS",
                path.display()
            ))),
        }
    }
}

/// Why neither decoder drew a frame; a frame no longer wanted stays just that.
#[cfg(not(target_os = "ios"))]
fn both(own: &Error, ffmpeg: &Error) -> Error {
    if ffmpeg.cancelled() {
        return ffmpeg.clone();
    }
    err(format!("{own}; ffmpeg: {ffmpeg}"))
}

/// ffmpeg decoding a clip AVFoundation failed on, and how it failed.
#[cfg(not(target_os = "ios"))]
struct Instead {
    ffmpeg: Box<dyn Decoder>,
    why: Error,
}

#[cfg(not(target_os = "ios"))]
impl Decoder for Instead {
    fn timing(&self) -> &Timing {
        self.ffmpeg.timing()
    }

    fn start_preview(&mut self) {
        self.ffmpeg.start_preview();
    }

    fn frame_bytes(&self) -> u64 {
        self.ffmpeg.frame_bytes()
    }

    fn backend(&self) -> Option<&'static str> {
        Some("ffmpeg")
    }

    fn gives_up_on_jumps(&self) -> bool {
        self.ffmpeg.gives_up_on_jumps()
    }

    fn cancel_with(&mut self, stop: std::sync::Arc<std::sync::atomic::AtomicBool>) {
        self.ffmpeg.cancel_with(stop);
    }

    fn frame(&mut self, index: usize) -> Result<Picture, Error> {
        self.ffmpeg.frame(index).map_err(|e| both(&self.why, &e))
    }
}

/// Frames ffmpeg draws past one AVFoundation failed on before AVFoundation is tried again, in a clip it drew before.
/// Each try decodes from a key frame, so not at every frame of a damaged stretch.
#[cfg(not(target_os = "ios"))]
const COVER: usize = 12;

/// A clip AVFoundation opened, with ffmpeg for the frames it then fails on. `isDecodable` does not promise a decode:
/// VideoToolbox refuses some very small H.264 clips it said yes to, and a file's damaged stretch, whose damage ffmpeg
/// conceals (#2137). A clip AVFoundation never drew stays with ffmpeg. One it drew goes back to it past the damage:
/// ffmpeg leaves out a frame whose data is gone, so the ones it sends after are early by as many.
/// The timing stays AVFoundation's, which the stills were chosen by.
#[cfg(not(target_os = "ios"))]
struct Covered {
    path: std::path::PathBuf,
    interpretation: Option<Source>,
    own: Clip,
    /// whether `own` has drawn a frame
    drew: bool,
    /// ffmpeg, and the frame `own` failed at
    instead: Option<(Instead, usize)>,
    preview: bool,
    stop: Option<std::sync::Arc<std::sync::atomic::AtomicBool>>,
}

#[cfg(not(target_os = "ios"))]
impl Covered {
    fn own_frame(&mut self, index: usize) -> Result<Picture, Error> {
        let got = self.own.frame(index);
        self.drew |= got.is_ok();
        got
    }

    fn open_instead(&self, why: Error) -> Result<Instead, Error> {
        let mut ffmpeg = super::ffmpeg::Ffmpeg::default()
            .open_clip(&self.path, self.interpretation)
            .map_err(|e| both(&why, &e))?;
        if self.preview {
            ffmpeg.start_preview();
        }
        if let Some(stop) = &self.stop {
            ffmpeg.cancel_with(stop.clone());
        }
        Ok(Instead { ffmpeg, why })
    }

    /// ffmpeg's frame at the time of AVFoundation's frame `index`: the two may count a file's frames differently.
    fn covering(&self, instead: &mut Instead, index: usize) -> Result<Picture, Error> {
        let times = &self.own.timing.times;
        let at = times[index.min(times.len() - 1)];
        let i = index_of(&instead.timing().times, at);
        instead.frame(i)
    }
}

#[cfg(not(target_os = "ios"))]
impl Decoder for Covered {
    fn timing(&self) -> &Timing {
        &self.own.timing
    }

    fn start_preview(&mut self) {
        self.preview = true;
    }

    fn backend(&self) -> Option<&'static str> {
        self.instead.as_ref().map(|_| "ffmpeg")
    }

    fn gives_up_on_jumps(&self) -> bool {
        self.instead
            .as_ref()
            .is_some_and(|(i, _)| i.gives_up_on_jumps())
    }

    fn cancel_with(&mut self, stop: std::sync::Arc<std::sync::atomic::AtomicBool>) {
        self.own.cancel_with(stop.clone());
        if let Some((i, _)) = &mut self.instead {
            i.cancel_with(stop.clone());
        }
        self.stop = Some(stop);
    }

    fn frame(&mut self, index: usize) -> Result<Picture, Error> {
        let mut tried = false;
        if let Some((mut instead, failed)) = self.instead.take() {
            if !self.drew || (failed..failed + COVER).contains(&index) {
                let got = self.covering(&mut instead, index);
                if !self.drew || !matches!(&got, Err(e) if !e.cancelled()) {
                    self.instead = Some((instead, failed));
                    return got;
                }
                // ffmpeg ran out of frames: AVFoundation may draw this one
            } else {
                match self.own_frame(index) {
                    Err(e) if !e.cancelled() => {
                        // still damaged
                        instead.why = e;
                        self.instead = Some((instead, index));
                        tried = true;
                    }
                    got => return got,
                }
            }
        }
        if !tried {
            match self.own_frame(index) {
                Err(e) if !e.cancelled() => self.instead = Some((self.open_instead(e)?, index)),
                got => return got,
            }
        }
        let (mut instead, failed) = self.instead.take().expect("set above");
        let got = self.covering(&mut instead, index);
        // a frame neither draws is asked of both again
        if !matches!(&got, Err(e) if !e.cancelled()) {
            self.instead = Some((instead, failed));
        }
        got
    }
}

/// The clip, or None when AVFoundation has no reader or decoder for it. `interpretation`, when said, is its colour over
/// its tags'.
fn open(path: &Path, interpretation: Option<Source>) -> Result<Option<Clip>, Error> {
    let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
    let asset = unsafe { AVURLAsset::URLAssetWithURL_options(&url, None) };
    if !unsafe { asset.isReadable() } {
        return Ok(None);
    }
    let kind = unsafe { AVMediaTypeVideo }.ok_or_else(|| err("AVMediaTypeVideo missing"))?;
    #[allow(deprecated)]
    let tracks = unsafe { asset.tracksWithMediaType(kind) };
    let track = tracks
        .firstObject()
        .ok_or_else(|| err(format!("{} has no video", path.display())))?;
    if !unsafe { track.isDecodable() } {
        return Ok(None);
    }
    let t = unsafe { track.preferredTransform() };
    // quarter turns clockwise, from the track's display matrix (an upright phone recording: 0 1 -1 0, a quarter)
    let turn = ((t.b.atan2(t.a).to_degrees() / 90.0).round() as i64).rem_euclid(4) as u8;
    let start = unsafe { track.timeRange().start.seconds() };
    // read once per file (#1542): a 4K clip's times take reading it through
    let timing = super::scanned("avfoundation", path, || times(&asset, &track, start))?;
    if timing.times.is_empty() {
        return Err(err(format!("{} has no video frames", path.display())));
    }
    let (colour, matrix, chroma) = tags(&track);
    let colour = interpretation.unwrap_or(colour);
    // camera Log is read as its planes, which the renderer reads as code values, never as BGRA AVFoundation converted:
    // a Log clip with no matrix tag is in BT.709's, as cameras record
    let matrix = match matrix {
        Matrix::Is(None) if colour.is_log() => Matrix::Is(Some(YuvMatrix::Bt709)),
        m => m,
    };
    let request = if matrix == Matrix::Is(None) {
        Some(kCVPixelFormatType_32BGRA)
    } else {
        // read once per file (#1564): every clip of it asks for the same form, and finding it out from a clip's own
        // first frame decoded from the key frame to its cut twice, once in a form the engine cannot read
        let own = super::scanned("avfoundation", path, || decoders_format(&asset, &track))?;
        crate::apple_surface::yuv_format(own)
            .is_none()
            .then(|| readable(own, true, colour.is_srgb()))
    };
    Ok(Some(Clip {
        asset,
        track,
        start,
        timing,
        turn,
        matrix,
        chroma,
        colour,
        lit: colour.transfer != crate::colour::Transfer::Pq || colour.peak > 0,
        request,
        reader: None,
        stop: super::Stop::default(),
    }))
}

/// The clip's colour from its format description's tags (Core Video's names turned into ffmpeg's, read as the ffmpeg
/// backend reads them), and the matrix its Y′CbCr is in ([`matrix_named`]). A ProRes clip's format description often
/// carries no tags while each frame's header does, and ffmpeg reads them there: its matrix is then the first frame's
/// (`Matrix::OfFrame`), which the decoder takes from that header. Last, how its chroma is spread: as
/// the ffmpeg backend's conversion to RGB spreads it, sited as the tags say (untagged H.264 and HEVC on a row's first
/// pixel, as their standards default; any other codec's between the pixels it stands for).
fn tags(track: &AVAssetTrack) -> (Source, Matrix, Chroma) {
    let descriptions = unsafe { track.formatDescriptions() };
    let first = descriptions.firstObject();
    // a CMFormatDescription is a Core Foundation object, held in the array as one
    let fd = first
        .as_ref()
        .map(|fd| unsafe { &*(Retained::as_ptr(fd) as *const CMFormatDescription) });
    let tag = |key: &CFString| -> Option<String> {
        let v = unsafe { fd?.extension(key) }?;
        Some(v.downcast::<CFString>().ok()?.to_string())
    };
    let primaries = tag(unsafe { kCMFormatDescriptionExtension_ColorPrimaries });
    let transfer = tag(unsafe { kCMFormatDescriptionExtension_TransferFunction });
    let matrix = tag(unsafe { kCMFormatDescriptionExtension_YCbCrMatrix });
    let colour = Source::from_ffmpeg(
        primaries.as_deref().map(|p| match p {
            "ITU_R_2020" => "bt2020",
            "P3_D65" => "smpte432",
            "DCI_P3" => "smpte431",
            _ => "bt709",
        }),
        transfer.as_deref().map(|t| match t {
            "SMPTE_ST_2084_PQ" => "smpte2084",
            "ITU_R_2100_HLG" => "arib-std-b67",
            "Linear" => "linear",
            _ => "bt709",
        }),
    );
    let codec: u32 = fd.map_or(0, |fd| unsafe { fd.media_sub_type() });
    let prores = matches!(&codec.to_be_bytes()[..3], b"apc" | b"ap4");
    let matrix = match matrix {
        None if prores => Matrix::OfFrame,
        m => Matrix::Is(matrix_named(m.as_deref())),
    };
    // a PQ clip's own light (HDR10's MaxCLL, else its mastering display's peak), where its tone mapping into SDR starts
    let data = |key: &CFString| -> Option<Vec<u8>> {
        let v = unsafe { fd?.extension(key) }?;
        Some(v.downcast::<CFData>().ok()?.to_vec())
    };
    let colour = colour.with_light(
        data(unsafe { kCMFormatDescriptionExtension_ContentLightLevelInfo })
            .and_then(|d| max_cll(&d)),
        data(unsafe { kCMFormatDescriptionExtension_MasteringDisplayColorVolume })
            .and_then(|d| mastering_peak(&d)),
    );
    let chroma = match tag(unsafe { kCMFormatDescriptionExtension_ChromaLocationTopField }) {
        Some(at) => Chroma::Bicubic {
            left: matches!(at.as_str(), "Left" | "TopLeft"),
            top: matches!(at.as_str(), "Top" | "TopLeft"),
        },
        None => Chroma::Bicubic {
            left: matches!(&codec.to_be_bytes(), b"avc1" | b"avc3" | b"hvc1" | b"hev1"),
            top: false,
        },
    };
    (colour, matrix, chroma)
}

/// The matrix a Core Video name stands for: as tagged ("YCbCrMatrix#5" is a code Core Video has no name for, as
/// H.273 numbers them), untagged or unspecified BT.601 as ffmpeg takes it, None for one the engine has no sums for
/// (SMPTE 240M, FCC, YCgCo, constant luminance).
fn matrix_named(name: Option<&str>) -> Option<YuvMatrix> {
    match name {
        Some("ITU_R_709_2" | "YCbCrMatrix#1") => Some(YuvMatrix::Bt709),
        Some("ITU_R_601_4" | "YCbCrMatrix#2" | "YCbCrMatrix#5" | "YCbCrMatrix#6") | None => {
            Some(YuvMatrix::Bt601)
        }
        Some("ITU_R_2020" | "YCbCrMatrix#9") => Some(YuvMatrix::Bt2020),
        Some(_) => None,
    }
}

/// MaxCLL, cd/m², from HDR10's content light level info as Core Media holds it (ISO/IEC 23001-8: MaxCLL, then
/// MaxFALL, 16 bits each, big-endian).
fn max_cll(d: &[u8]) -> Option<f64> {
    Some(u16::from_be_bytes(d.get(..2)?.try_into().ok()?) as f64)
}

/// The mastering display's peak, cd/m², from its colour volume as Core Media holds it (SMPTE ST 2086 as HEVC's SEI
/// lays it out: six primaries' and the white point's coordinates, 16 bits each, then the peak and the black in
/// 0.0001 cd/m², 32 bits each, big-endian).
fn mastering_peak(d: &[u8]) -> Option<f64> {
    Some(u32::from_be_bytes(d.get(16..20)?.try_into().ok()?) as f64 / 10_000.0)
}

/// Where a clip's matrix comes from.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Matrix {
    /// its tags: this one, or one the engine has no sums for
    Is(Option<YuvMatrix>),
    /// the first frame the decoder writes, as its header says
    OfFrame,
}

/// The track's edit list as (media start, media end, track start) in seconds, the edits that show media. A clip with
/// B-frames carries one: its first frame is stored at, say, 0.067 s of media time and shown at 0 s of track time.
fn edits(track: &AVAssetTrack) -> Vec<(f64, f64, f64)> {
    let segments = unsafe { track.segments() };
    segments
        .iter()
        .filter(|s| !unsafe { s.isEmpty() })
        .map(|s| {
            let m = unsafe { s.timeMapping() };
            let from = unsafe { m.source.start.seconds() };
            let len = unsafe { m.source.duration.seconds() };
            (from, from + len, unsafe { m.target.start.seconds() })
        })
        .filter(|e| e.0.is_finite() && e.1.is_finite() && e.2.is_finite())
        .collect()
}

/// Each frame's presentation time and duration, read from the track's samples without decoding them. A reader that
/// does not decode gives times in the media's own timeline; the edit list maps them to the track's, where a decoding
/// reader puts its frames (and ffmpeg its stills). A frame no edit shows is left out, as both leave it out.
fn times(asset: &AVURLAsset, track: &AVAssetTrack, start: f64) -> Result<Timing, Error> {
    let edits = edits(track);
    let shown = |at: f64| -> Option<f64> {
        if edits.is_empty() {
            return Some(at);
        }
        // a hair of slack: an edit's ends and a frame's time are rounded to different time scales
        edits
            .iter()
            .find(|(a, b, _)| at >= a - 1e-6 && at < b - 1e-6)
            .map(|(a, _, t)| t + (at - a))
    };
    let reader = unsafe { AVAssetReader::assetReaderWithAsset_error(asset) }.map_err(|e| ns(&e))?;
    let output = unsafe {
        AVAssetReaderTrackOutput::assetReaderTrackOutputWithTrack_outputSettings(track, None)
    };
    unsafe {
        output.setAlwaysCopiesSampleData(false);
        reader.addOutput(&output);
        if !reader.startReading() {
            return Err(reader_error(&reader));
        }
    }
    let mut samples = vec![];
    loop {
        let got = autoreleasepool(|_| unsafe { output.copyNextSampleBuffer() });
        let Some(buf) = got else { break };
        let n = unsafe { buf.num_samples() }.max(0) as usize;
        if n == 0 {
            continue;
        }
        let mut info = vec![
            CMSampleTimingInfo {
                duration: unsafe { kCMTimePositiveInfinity },
                presentationTimeStamp: unsafe { kCMTimePositiveInfinity },
                decodeTimeStamp: unsafe { kCMTimePositiveInfinity },
            };
            n
        ];
        let mut needed = 0;
        let status =
            unsafe { buf.sample_timing_info_array(n as isize, info.as_mut_ptr(), &mut needed) };
        if status != 0 {
            continue;
        }
        let entries = (needed.max(0) as usize).min(n);
        for i in 0..n {
            // one entry may stand for every sample: then they follow each other by its duration
            let e = &info[i.min(entries.saturating_sub(1))];
            let d = unsafe { e.duration.seconds() };
            let d = if d.is_finite() { d } else { 0.0 };
            let at = unsafe { e.presentationTimeStamp.seconds() };
            let at = if entries == 1 && n > 1 {
                at + d * i as f64
            } else {
                at
            };
            if let Some(at) = shown(at) {
                samples.push((at - start, d));
            }
        }
    }
    if unsafe { reader.status() } == AVAssetReaderStatus::Failed {
        return Err(reader_error(&reader));
    }
    Ok(timing_of(samples))
}

fn ns(e: &objc2_foundation::NSError) -> Error {
    err(format!("AVFoundation: {}", e.localizedDescription()))
}

fn reader_error(r: &AVAssetReader) -> Error {
    match unsafe { r.error() } {
        Some(e) => ns(&e),
        None => err("AVFoundation: the reader did not start"),
    }
}

struct Reader {
    reader: Retained<AVAssetReader>,
    output: Retained<AVAssetReaderTrackOutput>,
    /// the frame it puts out next
    next: usize,
}

impl Drop for Reader {
    fn drop(&mut self) {
        unsafe { self.reader.cancelReading() };
    }
}

struct Clip {
    asset: Retained<AVURLAsset>,
    track: Retained<AVAssetTrack>,
    start: f64,
    timing: Timing,
    turn: u8,
    /// the matrix its Y′CbCr is in
    matrix: Matrix,
    /// how its chroma is spread over the pixels, sited as its tags say
    chroma: Chroma,
    /// its colour from its tags: sRGB is drawn from 8 bits as before (NV12 or RGBA), anything else (HDR, wide gamut)
    /// from 16, its values as the clip encodes them, as the ffmpeg backend sends it
    colour: Source,
    /// whether a PQ clip's own light is known: from its format description, else from its first frame
    lit: bool,
    /// the pixel format asked of the reader: None for the decoder's own, the uncompressed form of a compressed one
    /// (Apple silicon's decoders write losslessly compressed planes the GPU cannot sample as plain textures), or BGRA,
    /// AVFoundation's own conversion, where the engine has no sums for the clip's matrix or cannot read its planes
    request: Option<u32>,
    reader: Option<Reader>,
    /// set once the reader decoding it went ([`Decoder::cancel_with`])
    stop: super::Stop,
}

// An AVAssetReader is used from one thread at a time, which `&mut self` guarantees.
unsafe impl Send for Clip {}

impl Clip {
    /// A reader putting out frames from `index` on (AVFoundation decodes from the key frame before, unseen). Its range
    /// starts a quarter of a frame after that frame's time: a reader first puts out the frame on screen at its range's
    /// start, stamped with that start, so the range must not start while the frame before is still showing.
    fn reader_at(&self, index: usize) -> Result<Reader, Error> {
        let t = &self.timing.times;
        let gap = t.get(index + 1).map_or(0.004, |n| (n - t[index]) / 4.0);
        let at = t[index] + gap.min(0.004);
        let reader = unsafe { AVAssetReader::assetReaderWithAsset_error(&self.asset) }
            .map_err(|e| ns(&e))?;
        let settings = output(self.request);
        let output = unsafe {
            AVAssetReaderTrackOutput::assetReaderTrackOutputWithTrack_outputSettings(
                &self.track,
                Some(&settings),
            )
        };
        unsafe {
            output.setAlwaysCopiesSampleData(false);
            reader.addOutput(&output);
            if index > 0 {
                reader.setTimeRange(CMTimeRange {
                    start: CMTime::with_seconds(self.start + at, SCALE),
                    duration: kCMTimePositiveInfinity,
                });
            }
            if !reader.startReading() {
                return Err(reader_error(&reader));
            }
        }
        Ok(Reader {
            reader,
            output,
            next: index,
        })
    }
}

/// The pixel format the decoder writes a file's frames in: its first frame's, a key frame decoded on its own.
fn decoders_format(asset: &AVURLAsset, track: &AVAssetTrack) -> Result<u32, Error> {
    let reader = unsafe { AVAssetReader::assetReaderWithAsset_error(asset) }.map_err(|e| ns(&e))?;
    let settings = output(None);
    let output = unsafe {
        AVAssetReaderTrackOutput::assetReaderTrackOutputWithTrack_outputSettings(
            track,
            Some(&settings),
        )
    };
    unsafe {
        output.setAlwaysCopiesSampleData(false);
        reader.addOutput(&output);
        if !reader.startReading() {
            return Err(reader_error(&reader));
        }
    }
    let reader = Reader {
        reader,
        output,
        next: 0,
    };
    loop {
        let got = autoreleasepool(|_| unsafe { reader.output.copyNextSampleBuffer() });
        let Some(buf) = got else {
            return Err(match unsafe { reader.reader.status() } {
                AVAssetReaderStatus::Failed => reader_error(&reader.reader),
                _ => err("the clip has no frame to decode"),
            });
        };
        if let Some(image) = unsafe { buf.image_buffer() } {
            return Ok(CVPixelBufferGetPixelFormatType(&image));
        }
    }
}

/// The pixel format to ask for in place of `format`, which the engine cannot read as it is: its uncompressed form
/// (`first`, before asking for anything else), 16-bit 4:4:4 planes for a clip that is not sRGB, which BGRA would clip
/// to sRGB, else AVFoundation's own BGRA.
fn readable(format: u32, first: bool, srgb: bool) -> u32 {
    let plain = uncompressed(format).filter(|_| first);
    let wide = (first && !srgb).then_some(kCVPixelFormatType_444YpCbCr16BiPlanarVideoRange);
    plain.or(wide).unwrap_or(kCVPixelFormatType_32BGRA)
}

/// Which frame a presentation time is: the nearest one.
fn index_of(t: &[f64], at: f64) -> usize {
    let i = t.partition_point(|&x| x < at);
    if i == 0 {
        0
    } else if i >= t.len() || (at - t[i - 1]) < (t[i] - at) {
        i - 1
    } else {
        i
    }
}

/// Output settings: pixel buffers of `format` (the decoder's own when None), backed by IOSurfaces Metal can use.
fn output(format: Option<u32>) -> Retained<NSDictionary<NSString, AnyObject>> {
    // CFString keys are toll-free bridged to NSString
    let key =
        |k: &CFString| -> &NSString { unsafe { &*(k as *const CFString as *const NSString) } };
    let surface = NSDictionary::<NSString, AnyObject>::new();
    let metal = NSNumber::new_bool(true);
    let mut keys = unsafe {
        vec![
            key(kCVPixelBufferIOSurfacePropertiesKey),
            key(kCVPixelBufferMetalCompatibilityKey),
        ]
    };
    let mut values: Vec<&AnyObject> = vec![&surface, &metal];
    let format = format.map(NSNumber::new_u32);
    if let Some(f) = &format {
        keys.push(unsafe { key(kCVPixelBufferPixelFormatTypeKey) });
        values.push(f);
    }
    NSDictionary::from_slices(&keys, &values)
}

/// The uncompressed form of a losslessly or lossily compressed Y′CbCr format ('&8v0' is '420v' compressed), which
/// the decoder writes into as readily.
fn uncompressed(format: u32) -> Option<u32> {
    let [a, b, c, d] = format.to_be_bytes();
    if a != b'&' && a != b'-' {
        return None;
    }
    let f = u32::from_be_bytes;
    Some(match (b, c, d) {
        (b'8', b'v', b'0') => f(*b"420v"),
        (b'8', b'f', b'0') => f(*b"420f"),
        (b'x', b'v', b'0') => f(*b"x420"),
        (b'x', b'f', b'0') => f(*b"xf20"),
        (b'x', b'v', b'2') => f(*b"x422"),
        (b'x', b'f', b'2') => f(*b"xf22"),
        (b's', b'v', b'2') => f(*b"sv22"),
        _ => return None,
    })
}

impl Decoder for Clip {
    fn timing(&self) -> &Timing {
        &self.timing
    }

    fn cancel_with(&mut self, stop: std::sync::Arc<std::sync::atomic::AtomicBool>) {
        self.stop.set(stop);
    }

    fn frame(&mut self, index: usize) -> Result<Picture, Error> {
        let index = index.min(self.timing.times.len() - 1);
        let reuse = self
            .reader
            .as_ref()
            .is_some_and(|r| index >= r.next && index - r.next <= AHEAD);
        if !reuse {
            self.reader = None;
            self.reader = Some(self.reader_at(index)?);
        }
        loop {
            if let Err(e) = self.stop.check() {
                self.reader = None;
                return Err(e);
            }
            let r = self.reader.as_mut().unwrap();
            let got = autoreleasepool(|_| unsafe { r.output.copyNextSampleBuffer() });
            let Some(buf) = got else {
                let e = match unsafe { r.reader.status() } {
                    AVAssetReaderStatus::Failed => reader_error(&r.reader),
                    _ => err(format!("frame {index}: the clip ended before it")),
                };
                self.reader = None;
                return Err(e);
            };
            let at = unsafe { buf.presentation_time_stamp().seconds() } - self.start;
            let Some(image) = (unsafe { buf.image_buffer() }) else {
                continue;
            };
            let shown = index_of(&self.timing.times, at);
            r.next = shown + 1;
            if shown < index {
                continue;
            }
            let format = CVPixelBufferGetPixelFormatType(&image);
            if self.matrix == Matrix::OfFrame {
                let name = unsafe { image.attachment(kCVImageBufferYCbCrMatrixKey, null_mut()) }
                    .and_then(|v| v.downcast::<CFString>().ok())
                    .map(|v| v.to_string());
                self.matrix = Matrix::Is(matrix_named(name.as_deref()));
            }
            let Matrix::Is(matrix) = self.matrix else {
                unreachable!("read above")
            };
            if !self.lit {
                // an HEVC stream's SEI, which the format description need not repeat
                let data = |key| {
                    unsafe { image.attachment(key, null_mut()) }
                        .and_then(|v| v.downcast::<CFData>().ok())
                        .map(|v| v.to_vec())
                };
                self.colour = self.colour.with_light(
                    data(unsafe { kCVImageBufferContentLightLevelInfoKey })
                        .and_then(|d| max_cll(&d)),
                    data(unsafe { kCVImageBufferMasteringDisplayColorVolumeKey })
                        .and_then(|d| mastering_peak(&d)),
                );
                self.lit = true;
            }
            let srgb = self.colour.is_srgb();
            let planes = crate::apple_surface::yuv_format(format).zip(matrix).map(
                |((sixteen, full_range), matrix)| crate::yuv::Planes {
                    matrix,
                    sixteen,
                    full_range,
                    chroma: self.chroma,
                    codes: false,
                },
            );
            let (layout, planes) = match planes {
                _ if format == kCVPixelFormatType_32BGRA => (Layout::Bgra8, None),
                // NV12 as every backend turns it
                Some(p) if srgb && format == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange => (
                    Layout::Nv12(p.matrix),
                    Some(crate::yuv::Planes::nv12(p.matrix)),
                ),
                Some(p) if srgb => (Layout::Rgba8, Some(p)),
                // HDR and wide gamut in 16 bits, the values still as the clip encodes them: the renderer converts them
                Some(p) => (Layout::Rgba16, Some(p)),
                None if self.request != Some(kCVPixelFormatType_32BGRA) => {
                    // compressed planes are asked for uncompressed; any others the engine cannot read (ProRes 4444's
                    // own 'y416'), as 16-bit 4:4:4 planes when the clip is HDR or wide gamut, which BGRA would clip to
                    // sRGB, else as BGRA
                    self.request = Some(readable(format, self.request.is_none(), srgb));
                    self.reader = None;
                    return self.frame(index);
                }
                None => return Err(err(format!("frame {index}: pixel format {format:08x}"))),
            };
            let mut picture = Picture::on_surface(Surface(image, planes), layout, self.turn);
            // AVFoundation's own BGRA is drawn as sRGB, as before
            if layout != Layout::Bgra8 {
                picture.colour = self.colour;
            }
            return Ok(picture);
        }
    }
}

/// A pixel buffer's rows, packed, as `layout` lays them out: a BGRA one's as they are; a Y′CbCr one's two planes
/// (`Layout::Nv12`), or turned into RGBA as `planes` says, by the sums the GPU does (`crate::yuv`).
pub(super) fn packed(
    pb: &objc2_core_video::CVPixelBuffer,
    planes: Option<crate::yuv::Planes>,
    layout: Layout,
) -> Vec<u8> {
    unsafe {
        CVPixelBufferLockBaseAddress(pb, CVPixelBufferLockFlags::ReadOnly);
    }
    let (w, h) = (CVPixelBufferGetWidth(pb), CVPixelBufferGetHeight(pb));
    let mut pixels = vec![0u8; layout.bytes(w as u32, h as u32)];
    if let Some(planes) = planes {
        let sixteen = planes.sixteen;
        let plane = |i| {
            let base = CVPixelBufferGetBaseAddressOfPlane(pb, i) as *const u8;
            let stride = CVPixelBufferGetBytesPerRowOfPlane(pb, i);
            let size = (
                CVPixelBufferGetWidthOfPlane(pb, i),
                CVPixelBufferGetHeightOfPlane(pb, i),
            );
            (base, stride, size)
        };
        let (y, uv) = (plane(0), plane(1));
        let (cw, ch) = uv.2;
        if !y.0.is_null() && !uv.0.is_null() {
            if let Layout::Nv12(_) = layout {
                let mut at = 0;
                for (base, stride, (rw, rows)) in [(y.0, y.1, (w, h)), (uv.0, uv.1, (cw * 2, ch))] {
                    for r in 0..rows {
                        let row = unsafe { std::slice::from_raw_parts(base.add(r * stride), rw) };
                        pixels[at..at + rw].copy_from_slice(row);
                        at += rw;
                    }
                }
            } else {
                // a value of a plane, 0 to 1, as the GPU samples an R8 or R16 texture
                let value = |base: *const u8, stride: usize, x: usize, r: usize| -> f64 {
                    unsafe {
                        if sixteen {
                            let p = base.add(r * stride + x * 2) as *const u16;
                            p.read_unaligned() as f64 / 65535.0
                        } else {
                            *base.add(r * stride + x) as f64 / 255.0
                        }
                    }
                };
                let n = layout.bytes_per_pixel() as usize;
                crate::yuv::to_rgb(
                    planes,
                    (w, h),
                    (cw, ch),
                    |x, r| value(y.0, y.1, x, r),
                    |x, r| [value(uv.0, uv.1, 2 * x, r), value(uv.0, uv.1, 2 * x + 1, r)],
                    |x, r, rgb| {
                        let i = (r * w + x) * n;
                        let px = &mut pixels[i..i + n];
                        if n == 8 {
                            for (k, v) in rgb.iter().chain([1.0].iter()).enumerate() {
                                let v = (v * 65535.0).round() as u16;
                                px[k * 2..k * 2 + 2].copy_from_slice(&v.to_le_bytes());
                            }
                        } else {
                            for (k, v) in rgb.iter().chain([1.0].iter()).enumerate() {
                                px[k] = (v * 255.0).round() as u8;
                            }
                        }
                    },
                );
            }
        }
    } else {
        let stride = CVPixelBufferGetBytesPerRow(pb);
        let base = CVPixelBufferGetBaseAddress(pb) as *const u8;
        if !base.is_null() {
            for y in 0..h {
                let row = unsafe { std::slice::from_raw_parts(base.add(y * stride), w * 4) };
                pixels[y * w * 4..(y + 1) * w * 4].copy_from_slice(row);
            }
        }
    }
    unsafe {
        CVPixelBufferUnlockBaseAddress(pb, CVPixelBufferLockFlags::ReadOnly);
    }
    pixels
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A clip ffmpeg makes from its test pattern, `vf` tagging it, encoded by `codec`.
    fn made(name: &str, vf: &str, codec: &[&str]) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("moga-avf-colour-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        let ok =
            std::process::Command::new(std::env::var("FFMPEG").unwrap_or_else(|_| "ffmpeg".into()))
                .args([
                    "-v",
                    "error",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    "testsrc2=size=640x360:rate=30:d=0.4",
                    "-vf",
                    vf,
                ])
                .args(codec)
                .arg(&path)
                .status()
                .expect("ffmpeg makes the test clip");
        assert!(ok.success(), "{name}");
        path
    }

    /// Each clip's frames, from AVFoundation and from ffmpeg, are the same pictures: NV12 to the byte (the same planes,
    /// the same matrix), anything else within ffmpeg's own rounding (40 dB and more on the test pattern's sharp edges).
    /// ProRes is Y′CbCr planes on ffmpeg's side (`media::craft`), compared as the RGB the engine turns them into.
    /// Before, AVFoundation turned every frame into RGB its own way: the untagged clip was 23 dB from ffmpeg's.
    #[test]
    fn frames_are_ffmpegs_whatever_the_clip_is_tagged() {
        let tag = |m: &str, range: &str| {
            format!(
                "scale=out_color_matrix={m}:out_range={range},setparams=colorspace={}:color_primaries=bt709:color_trc=bt709:range={range}",
                if m == "bt601" { "smpte170m" } else { m }
            )
        };
        let untagged = "scale=out_color_matrix=bt601:out_range=tv,setparams=colorspace=unknown:color_primaries=unknown:color_trc=unknown";
        let h264 = ["-c:v", "libx264", "-pix_fmt", "yuv420p"];
        let clips = [
            (
                made("709.mp4", &tag("bt709", "tv"), &h264),
                Layout::Nv12(YuvMatrix::Bt709),
            ),
            (
                made("601.mp4", &tag("bt601", "tv"), &h264),
                Layout::Nv12(YuvMatrix::Bt601),
            ),
            // untagged, BT.601 as ffmpeg takes it (AVFoundation guesses BT.709 at this size)
            (
                made("untagged.mp4", untagged, &h264),
                Layout::Nv12(YuvMatrix::Bt601),
            ),
            (
                made(
                    "full.mp4",
                    &tag("bt709", "pc"),
                    &["-c:v", "libx264", "-pix_fmt", "yuvj420p"],
                ),
                Layout::Rgba8,
            ),
            (
                made(
                    "10bit.mp4",
                    &tag("bt709", "tv"),
                    &[
                        "-c:v",
                        "libx265",
                        "-tag:v",
                        "hvc1",
                        "-x265-params",
                        "log-level=error",
                        "-pix_fmt",
                        "yuv420p10le",
                    ],
                ),
                Layout::Rgba8,
            ),
            (
                made(
                    "prores.mov",
                    &tag("bt709", "tv"),
                    &["-c:v", "prores_ks", "-profile:v", "2"],
                ),
                Layout::Rgba8,
            ),
        ];
        for (path, layout) in &clips {
            let name = path.file_name().unwrap().to_string_lossy();
            let mut avf = AvFoundation.open_clip(path, None).unwrap();
            let mut ff = super::super::ffmpeg::Ffmpeg::default()
                .open_clip(path, None)
                .unwrap();
            for i in [0, 5] {
                let (a, f) = (avf.frame(i).unwrap(), ff.frame(i).unwrap());
                assert_eq!(a.layout, *layout, "{name} frame {i}");
                let prores = match f.layout {
                    Layout::Yuv(p) if name == "prores.mov" => Some(p),
                    _ => {
                        assert_eq!(a.layout, f.layout, "{name} frame {i}");
                        None
                    }
                };
                let size = (f.width as usize, f.height as usize);
                let (a, f) = (a.packed(), f.packed());
                if let Layout::Nv12(_) = layout {
                    assert!(a == f, "{name} frame {i}: NV12 planes differ");
                    continue;
                }
                let f: Vec<u8> = match prores {
                    Some(p) => crate::yuv::rgba16(p, size, &f)
                        .as_chunks::<2>()
                        .0
                        .iter()
                        .map(|v| (f64::from(u16::from_le_bytes(*v)) / 257.0).round() as u8)
                        .collect(),
                    None => f.into_owned(),
                };
                assert_eq!(a.len(), f.len(), "{name} frame {i}");
                let se: f64 = a
                    .iter()
                    .zip(f.iter())
                    .map(|(&x, &y)| (x as f64 - y as f64).powi(2))
                    .sum();
                let db = 10.0 * (255.0 * 255.0 / (se / a.len() as f64)).log10();
                assert!(db >= 40.0, "{name} frame {i}: {db:.1} dB from ffmpeg's");
            }
        }
        let _ = std::fs::remove_dir_all(clips[0].0.parent().unwrap());
    }

    /// HDR and wide-gamut clips come in 16 bits with their tags, their values as the clip encodes them (no tone mapping,
    /// no gamut conversion by AVFoundation), as ffmpeg's rgba64le does: within ffmpeg's rounding of it, and a PQ clip
    /// says the peak its MaxCLL gives. Before, AVFoundation turned them into 8-bit BGRA, drawn as sRGB.
    #[test]
    fn hdr_and_wide_gamut_clips_keep_their_own_encoding_and_tags() {
        use crate::colour::{Primaries, Transfer};
        let bt2020 = |trc: &str| {
            format!(
                "scale=out_color_matrix=bt2020:out_range=tv,format=yuv420p10le,setparams=color_primaries=bt2020:color_trc={trc}:colorspace=bt2020nc:range=tv"
            )
        };
        let x265 = |extra: &str| {
            vec![
                "-c:v".to_owned(),
                "libx265".into(),
                "-tag:v".into(),
                "hvc1".into(),
                "-pix_fmt".into(),
                "yuv420p10le".into(),
                "-x265-params".into(),
                format!("log-level=error{extra}"),
            ]
        };
        let pq = x265(
            ":hdr10=1:max-cll=4000,400:master-display=G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(10000000,1)",
        );
        let hlg = x265("");
        let p3 = [
            "-c:v",
            "libx265",
            "-tag:v",
            "hvc1",
            "-x265-params",
            "log-level=error",
            "-pix_fmt",
            "yuv420p",
        ];
        fn as_str(v: &[String]) -> Vec<&str> {
            v.iter().map(String::as_str).collect()
        }
        let clips = [
            (
                made("pq.mp4", &bt2020("smpte2084"), &as_str(&pq)),
                Primaries::Bt2020,
                Transfer::Pq,
                4000,
            ),
            (
                made("hlg.mp4", &bt2020("arib-std-b67"), &as_str(&hlg)),
                Primaries::Bt2020,
                Transfer::Hlg,
                0,
            ),
            (
                made(
                    "p3.mp4",
                    "scale=out_color_matrix=bt709:out_range=tv,setparams=color_primaries=smpte432:color_trc=bt709:colorspace=bt709:range=tv",
                    &p3,
                ),
                Primaries::DisplayP3,
                Transfer::Srgb,
                0,
            ),
        ];
        for (path, primaries, transfer, peak) in &clips {
            let name = path.file_name().unwrap().to_string_lossy();
            let mut avf = AvFoundation.open_clip(path, None).unwrap();
            let mut ff = super::super::ffmpeg::Ffmpeg::default()
                .open_clip(path, None)
                .unwrap();
            for i in [0, 5] {
                let (a, f) = (avf.frame(i).unwrap(), ff.frame(i).unwrap());
                assert_eq!(a.layout, Layout::Rgba16, "{name} frame {i}");
                assert_eq!(a.colour, f.colour, "{name} frame {i}");
                assert_eq!(
                    (a.colour.primaries, a.colour.transfer, a.colour.peak),
                    (*primaries, *transfer, *peak),
                    "{name}"
                );
                let (a, f) = (a.packed(), f.packed());
                let se: f64 = a
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .zip(f.as_chunks::<2>().0)
                    .map(|(x, y)| {
                        (u16::from_le_bytes(*x) as f64 - u16::from_le_bytes(*y) as f64).powi(2)
                    })
                    .sum();
                let db = 10.0 * (65535.0f64.powi(2) / (se / (a.len() / 2) as f64)).log10();
                assert!(db >= 40.0, "{name} frame {i}: {db:.1} dB from ffmpeg's");
            }
        }
    }

    /// The sample project's screen recordings are VP9 in WebM, which AVFoundation does not read: ffmpeg decodes them.
    #[test]
    fn a_webm_clip_is_decoded_by_ffmpeg() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/sample/media/app.webm");
        let mut clip = AvFoundation.open_clip(&path, None).unwrap();
        assert_eq!(clip.backend(), Some("ffmpeg"));
        for i in [0, 1, 30] {
            let p = clip.frame(i).unwrap();
            assert_eq!((p.width, p.height), (1440, 880), "frame {i}");
        }
    }

    /// 25 frames ffmpeg encodes with `args`, in a folder of the test's own.
    fn encoded(name: &str, size: &str, args: &[&str]) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("moga-avf-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("{name}.mp4"));
        let ok = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
            .arg(format!("testsrc2=size={size}:rate=25:d=1"))
            .args(args)
            .arg(&path)
            .status()
            .expect("ffmpeg makes the test clip");
        assert!(ok.success(), "{name}");
        path
    }

    /// The clip's frames `at` are ffmpeg's own.
    fn draws_as_ffmpeg(clip: &mut dyn Decoder, path: &Path, at: &[usize]) {
        let mut ff = super::super::ffmpeg::Ffmpeg::default()
            .open_clip(path, None)
            .unwrap();
        for &i in at {
            let (a, f) = (clip.frame(i).unwrap(), ff.frame(i).unwrap());
            assert_eq!((a.layout, a.shown()), (f.layout, f.shown()), "frame {i}");
            assert!(a.packed() == f.packed(), "frame {i} is not ffmpeg's");
        }
    }

    /// VideoToolbox says it decodes a lossless H.264 clip 32 pixels high, then fails on its first frame, so the clip
    /// was left out of the film (#2137): ffmpeg opens it.
    #[test]
    fn a_clip_that_fails_as_it_opens_is_decoded_by_ffmpeg() {
        let lossless = ["-c:v", "libx264", "-qp", "0", "-pix_fmt", "yuv444p"];
        let path = encoded("small", "128x32", &lossless);
        let mut clip = AvFoundation.open_clip(&path, None).unwrap();
        assert_eq!(clip.backend(), Some("ffmpeg"));
        draws_as_ffmpeg(&mut *clip, &path, &[0, 12, 24, 3]);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    /// A clip whose matrix has no sums is not decoded as it opens, so its first frame is where it fails.
    #[test]
    fn a_clip_that_fails_at_its_first_frame_goes_to_ffmpeg() {
        let path = encoded(
            "smpte240m",
            "128x32",
            &[
                "-vf",
                "format=yuv444p,setparams=colorspace=smpte240m",
                "-c:v",
                "libx264",
                "-qp",
                "0",
            ],
        );
        let mut clip = AvFoundation.open_clip(&path, None).unwrap();
        assert_eq!(clip.backend(), None, "AVFoundation opens it");
        draws_as_ffmpeg(&mut *clip, &path, &[0, 12, 24]);
        assert_eq!(clip.backend(), Some("ffmpeg"));
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    /// A file damaged part way: ffmpeg draws the frames AVFoundation fails on, and past them the clip is
    /// AVFoundation's again, each frame the one the undamaged file shows.
    #[test]
    fn a_clip_damaged_part_way_is_covered_by_ffmpeg() {
        let args = [
            "-c:v", "libx264", "-crf", "18", "-g", "5", "-pix_fmt", "yuv420p",
        ];
        let path = encoded("damaged", "640x360", &args);
        let whole = path.with_file_name("whole.mp4");
        std::fs::copy(&path, &whole).unwrap();
        let mut bytes = std::fs::read(&path).unwrap();
        let at = bytes.windows(4).position(|w| w == b"mdat").unwrap();
        let len = u32::from_be_bytes(bytes[at - 4..at].try_into().unwrap()) as usize;
        bytes[at + 4 + len / 2..][..len / 6].fill(0xff);
        std::fs::write(&path, bytes).unwrap();
        let mut clip = AvFoundation.open_clip(&path, None).unwrap();
        let mut sound = AvFoundation.open_clip(&whole, None).unwrap();
        let mut covered = vec![];
        for i in 0..25 {
            let p = clip.frame(i).unwrap_or_else(|e| panic!("frame {i}: {e}"));
            if clip.backend().is_some() {
                covered.push(i);
            } else {
                let same = p.packed() == sound.frame(i).unwrap().packed();
                assert!(same, "frame {i} is not the file's");
            }
        }
        assert!(covered.contains(&12), "{covered:?}");
        assert!(
            !covered.contains(&0) && !covered.contains(&24),
            "{covered:?}"
        );
        // back before the damage, and into it
        clip.frame(3).unwrap();
        assert_eq!(clip.backend(), None);
        clip.frame(12).unwrap();
        assert_eq!(clip.backend(), Some("ffmpeg"));
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    /// A clip neither decodes says why of both, and a reader that went is not taken for a failure.
    #[test]
    fn a_clip_neither_decodes_says_both_reasons() {
        let lossless = ["-c:v", "libx264", "-qp", "0", "-pix_fmt", "yuv444p"];
        let path = encoded("neither", "128x32", &lossless);
        let mut clip = AvFoundation.open_clip(&path, None).unwrap();
        clip.frame(0).unwrap();
        let whole = encoded("whole", "640x360", &["-c:v", "libx264"]);
        let mut clip = AvFoundation.open_clip(&whole, None).unwrap();
        clip.cancel_with(std::sync::Arc::new(true.into()));
        assert!(clip.frame(20).unwrap_err().cancelled());
        assert_eq!(clip.backend(), None);
        // its samples gone, its index whole: both open it and neither has a frame
        for path in [&path, &whole] {
            let mut bytes = std::fs::read(path).unwrap();
            let at = bytes.windows(4).position(|w| w == b"mdat").unwrap();
            let len = u32::from_be_bytes(bytes[at - 4..at].try_into().unwrap()) as usize;
            bytes[at + 4..at - 4 + len].fill(0);
            std::fs::write(path, bytes).unwrap();
            let e = match AvFoundation.open_clip(path, None) {
                Ok(mut c) => c.frame(0).unwrap_err(),
                Err(e) => e,
            };
            assert!(
                e.0.contains("AVFoundation") && e.0.contains("ffmpeg"),
                "{e}"
            );
            let _ = std::fs::remove_dir_all(path.parent().unwrap());
        }
    }
}
