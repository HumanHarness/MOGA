//! Video decoded by Media Foundation (Windows): the system's own decoders, hardware ones included, in the app's own
//! process. A source reader per clip puts out RGB32 (BGRA) frames, converted by the video processor it brings along.
//!
//! Frame times come from the clip's samples, read once by a second reader that does not decode, so the frame behind
//! each still is chosen by the same rule as on every other platform (`super::still_frames`). After a seek the reader
//! puts out frames from the key frame before; each is placed by its time and skipped until the one asked for.
//!
//! A codec Windows has no decoder for (HEVC without Microsoft's extension, ProRes) is decoded by ffmpeg instead.

use super::{Backend, Decoder, Error, Layout, Picture, Pool, Timing, err, timing_of};
use std::path::Path;
use std::sync::OnceLock;
use windows::Win32::Media::MediaFoundation::{
    IMF2DBuffer, IMFAttributes, IMFMediaType, IMFSample, IMFSourceReader, MF_E_INVALID_POSITION,
    MF_E_TOPO_CODEC_NOT_FOUND, MF_MT_FRAME_SIZE, MF_MT_MAJOR_TYPE, MF_MT_SUBTYPE,
    MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, MF_SOURCE_READER_ENABLE_ADVANCED_VIDEO_PROCESSING,
    MF_SOURCE_READER_FIRST_VIDEO_STREAM, MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED,
    MF_SOURCE_READERF_ENDOFSTREAM, MF_VERSION, MFCreateAttributes, MFCreateMediaType,
    MFCreateSourceReaderFromURL, MFMediaType_Video, MFSTARTUP_FULL, MFStartup, MFVideoFormat_RGB32,
};
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
use windows::core::{GUID, HSTRING, Interface};

/// Frames this far ahead of the last one are reached by decoding forward; farther, by seeking.
const AHEAD: usize = 48;
/// Media Foundation counts time in 100 ns.
const TICKS: f64 = 1e7;
const STREAM: u32 = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;

pub struct MediaFoundation;

/// COM on this thread and Media Foundation in this process, once.
pub(crate) fn start() -> Result<(), Error> {
    // a thread already in COM (in another mode) is fine: Media Foundation's objects are free-threaded
    let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
    static STARTED: OnceLock<Result<(), String>> = OnceLock::new();
    STARTED
        .get_or_init(|| unsafe { MFStartup(MF_VERSION, MFSTARTUP_FULL) }.map_err(|e| e.to_string()))
        .clone()
        .map_err(|e| err(format!("Media Foundation: {e}")))
}

fn mf(e: windows::core::Error) -> Error {
    err(format!("Media Foundation: {e}"))
}

/// Media Foundation reads `\\?\D:\…` (what `canonicalize` gives on Windows) as a network path: the plain one.
pub(crate) fn plain(path: &Path) -> std::path::PathBuf {
    let s = path.to_string_lossy();
    if let Some(unc) = s.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}").into()
    } else if let Some(p) = s.strip_prefix(r"\\?\") {
        p.into()
    } else {
        path.to_path_buf()
    }
}

/// Why a reader could not be made.
enum Open {
    /// no decoder for this codec on this computer
    NoDecoder,
    Failed(Error),
}

/// A source reader for the clip, decoding to BGRA when `decode`, else putting out its samples as they are stored.
fn reader(path: &Path, decode: bool) -> Result<IMFSourceReader, Open> {
    let fail = |e| Open::Failed(mf(e));
    unsafe {
        let mut attrs: Option<IMFAttributes> = None;
        MFCreateAttributes(&mut attrs, 2).map_err(fail)?;
        let attrs = attrs.ok_or_else(|| Open::Failed(err("Media Foundation: no attributes")))?;
        if decode {
            attrs
                .SetUINT32(&MF_SOURCE_READER_ENABLE_ADVANCED_VIDEO_PROCESSING, 1)
                .map_err(fail)?;
            attrs
                .SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1)
                .map_err(fail)?;
        }
        let url = HSTRING::from(path.as_os_str());
        let r = MFCreateSourceReaderFromURL(&url, &attrs)
            .map_err(|e| Open::Failed(err(format!("{}: {}", path.display(), mf(e)))))?;
        if decode {
            let t = MFCreateMediaType().map_err(fail)?;
            t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)
                .map_err(fail)?;
            t.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_RGB32)
                .map_err(fail)?;
            r.SetCurrentMediaType(STREAM, None, &t).map_err(|e| {
                if e.code() == MF_E_TOPO_CODEC_NOT_FOUND {
                    Open::NoDecoder
                } else {
                    Open::Failed(err(format!("{}: no decoder: {}", path.display(), mf(e))))
                }
            })?;
        }
        Ok(r)
    }
}

fn frame_size(t: &IMFMediaType) -> Result<(u32, u32), Error> {
    let v = unsafe { t.GetUINT64(&MF_MT_FRAME_SIZE) }.map_err(mf)?;
    Ok(((v >> 32) as u32, v as u32))
}

impl Backend for MediaFoundation {
    fn name(&self) -> &'static str {
        "mediafoundation"
    }

    fn open_clip(&self, path: &Path) -> Result<Box<dyn Decoder>, Error> {
        start()?;
        let path = &plain(path);
        // a codec this computer has no decoder for goes to ffmpeg
        let decode = match reader(path, true) {
            Ok(r) => r,
            Err(Open::NoDecoder) => return super::ffmpeg::Ffmpeg::default().open_clip(path),
            Err(Open::Failed(e)) => return Err(e),
        };
        // the samples as stored: their times, read without decoding
        let probe = match reader(path, false) {
            Ok(r) => r,
            Err(Open::NoDecoder) => return Err(err("Media Foundation: no source")),
            Err(Open::Failed(e)) => return Err(e),
        };
        let mut samples = vec![];
        loop {
            let (mut flags, mut sample) = (0u32, None::<IMFSample>);
            unsafe {
                probe
                    .ReadSample(STREAM, 0, None, Some(&mut flags), None, Some(&mut sample))
                    .map_err(mf)?
            };
            if let Some(s) = sample {
                let at = unsafe { s.GetSampleTime() }.unwrap_or(0);
                let d = unsafe { s.GetSampleDuration() }.unwrap_or(0) as f64 / TICKS;
                samples.push((at, d));
            }
            if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
                break;
            }
        }
        if samples.is_empty() {
            return Err(err(format!("{} has no video frames", path.display())));
        }
        // frame times from the first frame shown, as ffprobe's from the stream's start. Media Foundation truncates the
        // file's own time base to 100 ns, so a frame exactly halfway between two stills (frame 2 of a 24 fps clip in a
        // 30 fps film) would land under the mark and show a still early: a tick more puts every time at or past its own
        let first = samples.iter().map(|s| s.0).min().unwrap_or(0);
        let start = first as f64 / TICKS;
        let timing = timing_of(
            samples
                .into_iter()
                .map(|(t, d)| ((t - first + 1) as f64 / TICKS, d))
                .collect(),
        );
        // the advanced video processor turns the picture upright itself (MF_MT_VIDEO_ROTATION): no turn is left to do
        let size = frame_size(&unsafe { decode.GetCurrentMediaType(STREAM) }.map_err(mf)?)?;
        Ok(Box::new(Clip {
            reader: decode,
            start,
            timing,
            turn: 0,
            size,
            next: Some(0),
            pool: Pool::default(),
        }))
    }
}

struct Clip {
    reader: IMFSourceReader,
    start: f64,
    timing: Timing,
    turn: u8,
    size: (u32, u32),
    /// the frame the reader puts out next, when it is known (after a seek it is not, until a frame comes)
    next: Option<usize>,
    /// buffers of frames let go, to decode the next into: a 1080p frame is 8 MB, and a new one zeroed here and freed on
    /// the drawing thread each frame cost that thread 1.7 ms on BEAR-PC
    pool: Pool,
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

impl Clip {
    fn seek(&mut self, index: usize) -> Result<(), Error> {
        // to the frame's own time: the reader goes to the key frame before it and decodes from there. The source's
        // duration leaves out the B-frame delay its sample times carry, so the last frames' times can be past it and
        // be refused: then a second earlier, and so on (frames before the one asked for are skipped by their time)
        let mut at = ((self.timing.times[index] + self.start) * TICKS).round() as i64;
        loop {
            let pos = PROPVARIANT::from(at);
            match unsafe { self.reader.SetCurrentPosition(&GUID::zeroed(), &pos) } {
                Ok(()) => break,
                Err(e) if e.code() == MF_E_INVALID_POSITION && at > 0 => {
                    at = (at - TICKS as i64).max(0)
                }
                Err(e) => return Err(mf(e)),
            }
        }
        self.next = None;
        Ok(())
    }

    fn copy_out(&self, sample: &IMFSample) -> Result<Picture, Error> {
        let (w, h) = self.size;
        let (w, h) = (w as usize, h as usize);
        let mut pixels = self.pool.take(w * h * 4);
        unsafe {
            let buf = sample.ConvertToContiguousBuffer().map_err(mf)?;
            // a 2D buffer says where its top row is and its pitch (negative: stored bottom up)
            if let Ok(b2) = buf.cast::<IMF2DBuffer>() {
                let (mut scan0, mut pitch) = (std::ptr::null_mut(), 0i32);
                b2.Lock2D(&mut scan0, &mut pitch).map_err(mf)?;
                for y in 0..h {
                    let row = scan0.offset(y as isize * pitch as isize);
                    let row = std::slice::from_raw_parts(row, w * 4);
                    pixels[y * w * 4..(y + 1) * w * 4].copy_from_slice(row);
                }
                let _ = b2.Unlock2D();
            } else {
                let (mut ptr, mut len) = (std::ptr::null_mut(), 0u32);
                buf.Lock(&mut ptr, None, Some(&mut len)).map_err(mf)?;
                let n = pixels.len().min(len as usize);
                pixels[..n].copy_from_slice(std::slice::from_raw_parts(ptr, n));
                pixels[n..].fill(0);
                let _ = buf.Unlock();
            }
        }
        // RGB32 leaves alpha undefined: the frame is opaque
        for px in pixels.chunks_exact_mut(4) {
            px[3] = 255;
        }
        let mut p = Picture::new(self.size.0, self.size.1, Layout::Bgra8, pixels, self.turn);
        p.pool = Some(self.pool.clone());
        Ok(p)
    }
}

impl Decoder for Clip {
    fn timing(&self) -> &Timing {
        &self.timing
    }

    fn frame(&mut self, index: usize) -> Result<Picture, Error> {
        let index = index.min(self.timing.times.len() - 1);
        let ahead = self.next.is_some_and(|n| index >= n && index - n <= AHEAD);
        if !ahead {
            self.seek(index)?;
        }
        loop {
            let (mut flags, mut ts, mut sample) = (0u32, 0i64, None::<IMFSample>);
            unsafe {
                self.reader
                    .ReadSample(
                        STREAM,
                        0,
                        None,
                        Some(&mut flags),
                        Some(&mut ts),
                        Some(&mut sample),
                    )
                    .map_err(mf)?
            };
            if flags & MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED.0 as u32 != 0 {
                self.size =
                    frame_size(&unsafe { self.reader.GetCurrentMediaType(STREAM) }.map_err(mf)?)?;
            }
            let Some(sample) = sample else {
                if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
                    self.next = None;
                    return Err(err(format!("frame {index}: the clip ended before it")));
                }
                continue;
            };
            let shown = index_of(&self.timing.times, ts as f64 / TICKS - self.start);
            self.next = Some(shown + 1);
            if shown < index {
                continue;
            }
            return self.copy_out(&sample);
        }
    }
}
