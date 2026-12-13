//! Video decoded by AVFoundation (macOS and iOS): the platform's own decoder, in the app's own process, so the phone
//! needs no ffmpeg. An `AVAssetReader` per clip reads the video track as BGRA pixel buffers backed by IOSurfaces (so
//! the renderer samples each one as a Metal texture where the decoder wrote it, `apple_surface.rs`): nothing is copied.
//!
//! Frame times come from the track's samples themselves (read once without decoding), so the frame behind each still
//! is chosen by the same rule as on every other platform (`super::still_frames`).

use super::{Backend, Decoder, Error, Picture, Surface, Timing, err, timing_of};
use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::AnyObject;
use objc2_av_foundation::{
    AVAssetReader, AVAssetReaderStatus, AVAssetReaderTrackOutput, AVAssetTrack, AVMediaTypeVideo,
    AVURLAsset,
};
use objc2_core_foundation::CFString;
use objc2_core_media::{CMSampleTimingInfo, CMTime, CMTimeRange, kCMTimePositiveInfinity};
use objc2_core_video::{
    CVPixelBufferGetBaseAddress, CVPixelBufferGetBytesPerRow, CVPixelBufferGetHeight,
    CVPixelBufferGetWidth, CVPixelBufferLockBaseAddress, CVPixelBufferLockFlags,
    CVPixelBufferUnlockBaseAddress, kCVPixelBufferIOSurfacePropertiesKey,
    kCVPixelBufferMetalCompatibilityKey, kCVPixelBufferPixelFormatTypeKey,
    kCVPixelFormatType_32BGRA,
};
use objc2_foundation::{NSDictionary, NSNumber, NSString, NSURL};
use std::path::Path;

/// Frames this far ahead of the last one are reached by decoding forward; farther, by starting a reader there.
const AHEAD: usize = 48;
/// Microseconds: fine enough to land between any two frames.
const SCALE: i32 = 1_000_000;

pub struct AvFoundation;

impl Backend for AvFoundation {
    fn name(&self) -> &'static str {
        "avfoundation"
    }

    fn open_clip(&self, path: &Path) -> Result<Box<dyn Decoder>, Error> {
        match autoreleasepool(|_| open(path))? {
            Some(clip) => Ok(clip),
            // a file AVFoundation cannot read (WebM, VP9, Matroska) goes to ffmpeg, as on Windows; the phone has none
            #[cfg(not(target_os = "ios"))]
            None => super::ffmpeg::Ffmpeg::default().open_clip(path),
            #[cfg(target_os = "ios")]
            None => Err(err(format!(
                "{}: this kind of video does not play on iOS",
                path.display()
            ))),
        }
    }
}

/// The clip, or None when AVFoundation has no reader or decoder for it.
fn open(path: &Path) -> Result<Option<Box<dyn Decoder>>, Error> {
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
    let timing = times(&asset, &track, start)?;
    if timing.times.is_empty() {
        return Err(err(format!("{} has no video frames", path.display())));
    }
    Ok(Some(Box::new(Clip {
        asset,
        track,
        start,
        timing,
        turn,
        reader: None,
    })))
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
    reader: Option<Reader>,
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
        let settings = bgra();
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

/// Output settings: BGRA, in IOSurface-backed buffers Metal can use.
fn bgra() -> Retained<NSDictionary<NSString, AnyObject>> {
    // CFString keys are toll-free bridged to NSString
    let key =
        |k: &CFString| -> &NSString { unsafe { &*(k as *const CFString as *const NSString) } };
    let format = NSNumber::new_u32(kCVPixelFormatType_32BGRA);
    let surface = NSDictionary::<NSString, AnyObject>::new();
    let metal = NSNumber::new_bool(true);
    let keys = unsafe {
        [
            key(kCVPixelBufferPixelFormatTypeKey),
            key(kCVPixelBufferIOSurfacePropertiesKey),
            key(kCVPixelBufferMetalCompatibilityKey),
        ]
    };
    let values: [&AnyObject; 3] = [&format, &surface, &metal];
    NSDictionary::from_slices(&keys, &values)
}

impl Decoder for Clip {
    fn timing(&self) -> &Timing {
        &self.timing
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
            return Ok(Picture::on_surface(Surface(image), self.turn));
        }
    }
}

/// A BGRA pixel buffer's rows, packed.
pub(super) fn packed(pb: &objc2_core_video::CVPixelBuffer) -> Vec<u8> {
    unsafe {
        CVPixelBufferLockBaseAddress(pb, CVPixelBufferLockFlags::ReadOnly);
    }
    let (w, h) = (CVPixelBufferGetWidth(pb), CVPixelBufferGetHeight(pb));
    let stride = CVPixelBufferGetBytesPerRow(pb);
    let base = CVPixelBufferGetBaseAddress(pb) as *const u8;
    let mut pixels = vec![0u8; w * h * 4];
    if !base.is_null() {
        for y in 0..h {
            let row = unsafe { std::slice::from_raw_parts(base.add(y * stride), w * 4) };
            pixels[y * w * 4..(y + 1) * w * 4].copy_from_slice(row);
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

    /// The sample project's screen recordings are VP9 in WebM, which AVFoundation does not read: ffmpeg decodes them.
    #[test]
    fn a_webm_clip_is_decoded_by_ffmpeg() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/sample/media/app.webm");
        let mut clip = AvFoundation.open_clip(&path).unwrap();
        assert_eq!(clip.backend(), Some("ffmpeg"));
        for i in [0, 1, 30] {
            let p = clip.frame(i).unwrap();
            assert_eq!((p.width, p.height), (1440, 880), "frame {i}");
        }
    }
}
