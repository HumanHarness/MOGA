//! Video decoded by Media Foundation (Windows): the system's own decoders, hardware ones included, in the app's own
//! process. A source reader per clip puts out RGB32 (BGRA) frames, converted by the video processor it brings along.
//!
//! Frame times come from the clip's samples, read once by a second reader that does not decode, so the frame behind
//! each still is chosen by the same rule as on every other platform (`super::still_frames`). After a seek the reader
//! puts out frames from the key frame before; each is placed by its time and skipped until the one asked for.
//!
//! A codec Windows has no decoder for (HEVC without Microsoft's extension, ProRes) is decoded by ffmpeg instead.
//!
//! A clip tagged as anything but sRGB / BT.709 SDR (HDR, wide gamut, linear), or stored in more than 8 bits, is read
//! as P010 instead and turned into 16-bit RGBA here, its values still in its own encoding, with its tags on the
//! picture for the renderer to convert (crate::colour): what the ffmpeg backend gives for such a clip.

use super::{Backend, Decoder, Error, Layout, Picture, Pool, Timing, YuvMatrix, err, timing_of};
use crate::colour::{Primaries, Source, Transfer};
use std::path::Path;
use std::sync::OnceLock;
use windows::Win32::Media::MediaFoundation::{
    IMF2DBuffer, IMF2DBuffer2, IMFAttributes, IMFMediaType, IMFSample, IMFSourceReader,
    MF_E_INVALID_POSITION, MF_E_TOPO_CODEC_NOT_FOUND, MF_MT_FRAME_SIZE, MF_MT_MAJOR_TYPE,
    MF_MT_MAX_LUMINANCE_LEVEL, MF_MT_MAX_MASTERING_LUMINANCE, MF_MT_MINIMUM_DISPLAY_APERTURE,
    MF_MT_SUBTYPE, MF_MT_TRANSFER_FUNCTION, MF_MT_VIDEO_NOMINAL_RANGE, MF_MT_VIDEO_PRIMARIES,
    MF_MT_VIDEO_PROFILE, MF_MT_VIDEO_ROTATION, MF_MT_YUV_MATRIX,
    MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, MF_SOURCE_READER_ENABLE_ADVANCED_VIDEO_PROCESSING,
    MF_SOURCE_READER_FIRST_VIDEO_STREAM, MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED,
    MF_SOURCE_READERF_ENDOFSTREAM, MF_VERSION, MF2DBuffer_LockFlags_Read, MFCreateAttributes,
    MFCreateMediaType, MFCreateSourceReaderFromURL, MFMediaType_Video, MFSTARTUP_FULL, MFStartup,
    MFVideoFormat_HEVC, MFVideoFormat_NV12, MFVideoFormat_P010, MFVideoFormat_RGB32,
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

/// What a reader puts out.
#[derive(Clone, Copy, PartialEq)]
enum Out {
    /// the samples as they are stored, not decoded
    Stored,
    /// BGRA, through the advanced video processor
    Rgb32,
    /// the decoder's own Y′CbCr 4:2:0, with no video processor: P010 where it puts that out, else NV12. The video
    /// processor's P010 from an 8-bit decoder came with its chroma all zero (H.264, BEAR-PC).
    Yuv,
}

/// A source reader for the clip, putting out `out`.
fn reader(path: &Path, out: Out) -> Result<IMFSourceReader, Open> {
    let fail = |e| Open::Failed(mf(e));
    unsafe {
        let mut attrs: Option<IMFAttributes> = None;
        MFCreateAttributes(&mut attrs, 2).map_err(fail)?;
        let attrs = attrs.ok_or_else(|| Open::Failed(err("Media Foundation: no attributes")))?;
        if out == Out::Rgb32 {
            attrs
                .SetUINT32(&MF_SOURCE_READER_ENABLE_ADVANCED_VIDEO_PROCESSING, 1)
                .map_err(fail)?;
        }
        if out != Out::Stored {
            attrs
                .SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1)
                .map_err(fail)?;
        }
        let url = HSTRING::from(path.as_os_str());
        let r = MFCreateSourceReaderFromURL(&url, &attrs)
            .map_err(|e| Open::Failed(err(format!("{}: {}", path.display(), mf(e)))))?;
        let subtypes: &[GUID] = match out {
            Out::Stored => return Ok(r),
            Out::Rgb32 => &[MFVideoFormat_RGB32],
            Out::Yuv => &[MFVideoFormat_P010, MFVideoFormat_NV12],
        };
        let mut last = None;
        for subtype in subtypes {
            let t = MFCreateMediaType().map_err(fail)?;
            t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)
                .map_err(fail)?;
            t.SetGUID(&MF_MT_SUBTYPE, subtype).map_err(fail)?;
            match r.SetCurrentMediaType(STREAM, None, &t) {
                Ok(()) => return Ok(r),
                Err(e) => last = Some(e),
            }
        }
        let e = last.expect("a subtype was asked for");
        Err(if e.code() == MF_E_TOPO_CODEC_NOT_FOUND {
            Open::NoDecoder
        } else {
            Open::Failed(err(format!("{}: no decoder: {}", path.display(), mf(e))))
        })
    }
}

/// The part of a frame shown (MF_MT_MINIMUM_DISPLAY_APERTURE, an MFVideoArea: offsets, then width and height), when
/// the type says.
fn aperture(t: &IMFMediaType) -> Option<(u32, u32)> {
    let mut area = [0u8; 16];
    unsafe { t.GetBlob(&MF_MT_MINIMUM_DISPLAY_APERTURE, &mut area, None) }.ok()?;
    let w = i32::from_le_bytes(area[8..12].try_into().ok()?);
    let h = i32::from_le_bytes(area[12..16].try_into().ok()?);
    Some((u32::try_from(w).ok()?, u32::try_from(h).ok()?))
}

fn frame_size(t: &IMFMediaType) -> Result<(u32, u32), Error> {
    let v = unsafe { t.GetUINT64(&MF_MT_FRAME_SIZE) }.map_err(mf)?;
    Ok(((v >> 32) as u32, v as u32))
}

/// The size of the picture a type shows. An NV12 frame may be stored taller than it is shown (1088 rows for 1080), and
/// the decoder often says so only once the first frame is read, when the type changes: the rows shown, by its aperture.
/// RGB32 comes from the video processor already cut to what is shown.
fn shown_size(t: &IMFMediaType, nv12: bool) -> Result<(u32, u32), Error> {
    let size = frame_size(t)?;
    Ok(match aperture(t) {
        Some((w, h)) if nv12 && w <= size.0 && h <= size.1 && w > 0 && h > 0 => (w & !1, h & !1),
        _ => size,
    })
}

impl Backend for MediaFoundation {
    fn name(&self) -> &'static str {
        "mediafoundation"
    }

    fn open_clip(&self, path: &Path) -> Result<Box<dyn Decoder>, Error> {
        start()?;
        let path = &plain(path);
        // a codec this computer has no decoder for goes to ffmpeg
        let decode = match reader(path, Out::Rgb32) {
            Ok(r) => r,
            Err(Open::NoDecoder) => return super::ffmpeg::Ffmpeg::default().open_clip(path),
            Err(Open::Failed(e)) => return Err(e),
        };
        // the samples as stored: their times, read without decoding
        let probe = match reader(path, Out::Stored) {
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
        // a clip in its own colour, or of more than 8 bits, is read by a reader of its own as the decoder's Y′CbCr,
        // turned into 16-bit RGBA here; else as before. The advanced video processor turns RGB32 upright itself
        // (MF_MT_VIDEO_ROTATION): no turn is left to do. NV12 is not used for a turned clip, and Y′CbCr's turn is
        // the picture's
        let native = unsafe { decode.GetNativeMediaType(STREAM, 0) }.map_err(mf)?;
        let colour = colour_of(&native);
        let deep = (!colour.is_srgb() || more_than_8_bits(&native))
            .then(|| reader(path, Out::Yuv).ok())
            .flatten()
            .and_then(|r| Some((as_deep(&r, colour)?, r)));
        let (decode, deep, nv12) = match deep {
            Some((d, r)) => (r, Some(d), None),
            None => {
                let nv12 = as_nv12(&decode);
                (decode, None, nv12)
            }
        };
        let now = unsafe { decode.GetCurrentMediaType(STREAM) }.map_err(mf)?;
        let size = shown_size(&now, nv12.is_some() || deep.is_some())?;
        let (colour, turn) = match deep {
            // the decoder may say the light only on its own output's type
            Some(_) => (
                with_light(colour, &now),
                (unsafe { native.GetUINT32(&MF_MT_VIDEO_ROTATION) }.unwrap_or(0) / 90 % 4) as u8,
            ),
            // no Y′CbCr output: RGB32 as before, which knows no colour but sRGB's
            None => (Source::SRGB, 0),
        };
        Ok(Box::new(Clip {
            reader: decode,
            start,
            timing,
            turn,
            size,
            next: Some(0),
            pool: Pool::default(),
            nv12,
            deep,
            colour,
        }))
    }
}

/// A clip's colour from its tags (the source's, as `colr` and the stream's VUI say), as the ffmpeg backend reads
/// ffprobe's: unknown or missing tags are sRGB / BT.709. A PQ clip's light as [`with_light`].
fn colour_of(t: &IMFMediaType) -> Source {
    let get = |key| unsafe { t.GetUINT32(key) }.unwrap_or(0);
    // MFVideoPrimaries_DCI_P3 (11), and Display_P3 (13), newer than these bindings
    let primaries = match get(&MF_MT_VIDEO_PRIMARIES) {
        9 => Primaries::Bt2020,
        11 | 13 => Primaries::DisplayP3,
        _ => Primaries::Bt709,
    };
    // MFVideoTransFunc_2084, _HLG, _10 (linear)
    let transfer = match get(&MF_MT_TRANSFER_FUNCTION) {
        15 => Transfer::Pq,
        16 => Transfer::Hlg,
        1 => Transfer::Linear,
        _ => Transfer::Srgb,
    };
    with_light(
        Source {
            primaries,
            transfer,
            peak: 0,
        },
        t,
    )
}

/// With a PQ clip's HDR10 light where a type says it (MaxCLL, else its mastering display's peak, cd/m²) and it was not
/// said already.
fn with_light(colour: Source, t: &IMFMediaType) -> Source {
    if colour.peak > 0 {
        return colour;
    }
    let get = |key| {
        unsafe { t.GetUINT32(key) }
            .ok()
            .map(f64::from)
            .filter(|v| *v > 0.0)
    };
    colour.with_light(
        get(&MF_MT_MAX_LUMINANCE_LEVEL),
        get(&MF_MT_MAX_MASTERING_LUMINANCE),
    )
}

/// Whether the stream says it is stored in more than 8 bits: HEVC Main 10 (eAVEncH265VProfile_Main_420_10). AV1's
/// decoder offers the same outputs, P010 among them, for 8 and 10 bits, and its type carries the bit depth only deep
/// in the sequence header, so an AV1 clip tagged SDR is read in 8 bits as before.
fn more_than_8_bits(native: &IMFMediaType) -> bool {
    unsafe {
        native.GetGUID(&MF_MT_SUBTYPE).ok() == Some(MFVideoFormat_HEVC)
            && native.GetUINT32(&MF_MT_VIDEO_PROFILE).unwrap_or(0) == 2
    }
}

/// How a P010 (or NV12) frame is turned into RGB.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Deep {
    /// two bytes a sample (P010), else one (NV12, an 8-bit decoder's output)
    wide: bool,
    /// the matrix's luma weights of red and blue
    kr: f32,
    kb: f32,
    /// full range (0–1023) instead of limited (64–940)
    full: bool,
}

/// How a reader's P010 (10-bit 4:2:0, what an HEVC Main 10 or AV1 decoder puts out) or NV12 ([`Out::Yuv`]) is turned
/// into 16-bit RGBA here ([`yuv_to_rgba16`]), rather than by the video processor into 8-bit RGB32, which would lose
/// its bits and may convert its colour itself.
fn as_deep(r: &IMFSourceReader, colour: Source) -> Option<Deep> {
    unsafe {
        let now = r.GetCurrentMediaType(STREAM).ok()?;
        let wide = match now.GetGUID(&MF_MT_SUBTYPE).ok()? {
            s if s == MFVideoFormat_P010 => true,
            s if s == MFVideoFormat_NV12 => false,
            _ => return None,
        };
        let native = r.GetNativeMediaType(STREAM, 0).ok();
        let said = |key| {
            now.GetUINT32(key)
                .ok()
                .filter(|v| *v != 0)
                .or_else(|| native.as_ref()?.GetUINT32(key).ok())
                .unwrap_or(0)
        };
        let (_, h) = frame_size(&now).ok()?;
        // MFVideoTransferMatrix: BT709 1, BT601 2, BT2020_10 4, BT2020_12 5; unsaid, as the primaries say
        let (kr, kb) = match said(&MF_MT_YUV_MATRIX) {
            1 => (0.2126, 0.0722),
            2 => (0.299, 0.114),
            4 | 5 => (0.2627, 0.0593),
            _ if colour.primaries == Primaries::Bt2020 => (0.2627, 0.0593),
            _ if h >= 720 => (0.2126, 0.0722),
            _ => (0.299, 0.114),
        };
        Some(Deep {
            wide,
            kr,
            kb,
            // MFNominalRange_0_255
            full: said(&MF_MT_VIDEO_NOMINAL_RANGE) == 1,
        })
    }
}

/// Y′CbCr 4:2:0 (`luma` rows, then `chroma`'s interleaved Cb Cr rows at half width and height, both `pitch` bytes
/// apart; two bytes a sample, the value in the top 10 bits, when `deep.wide`) to 16-bit RGBA (rgba64le) of `w` × `h`
/// in `out`, as ffmpeg's `-pix_fmt rgba64le` gives: still in the clip's own encoding, full range. Chroma is taken to
/// sit in the middle of the four pixels it stands for and upsampled bilinearly, as the GPU does NV12's (yuv.wgsl), so a
/// clip looks the same either way.
fn yuv_to_rgba16(
    luma: &[u8],
    chroma: &[u8],
    pitch: usize,
    w: usize,
    h: usize,
    deep: Deep,
    out: &mut [u8],
) {
    // a sample in 10-bit units
    let at = |plane: &[u8], i: usize| -> f32 {
        if deep.wide {
            u16::from_le_bytes([plane[i], plane[i + 1]]) as f32 / 64.0
        } else {
            plane[i] as f32 * 4.0
        }
    };
    let b = if deep.wide { 2 } else { 1 };
    let (y0, ys, cs) = if deep.full {
        (0.0, 1.0 / 1023.0, 1.0 / 1023.0)
    } else {
        (64.0, 1.0 / 876.0, 1.0 / 896.0)
    };
    let (kr, kb) = (deep.kr, deep.kb);
    let kg = 1.0 - kr - kb;
    let (cw, ch) = (w.div_ceil(2), h.div_ceil(2));
    // a row of chroma pairs between two rows of the plane
    let mut row = vec![[0f32; 2]; cw];
    for y in 0..h {
        let fy = (y as f32 / 2.0 - 0.25).max(0.0);
        let j0 = (fy as usize).min(ch - 1);
        let j1 = (j0 + 1).min(ch - 1);
        let t = fy - j0 as f32;
        for (i, c) in row.iter_mut().enumerate() {
            for (k, v) in c.iter_mut().enumerate() {
                let x = (i * 2 + k) * b;
                let a = at(chroma, j0 * pitch + x);
                let d = at(chroma, j1 * pitch + x);
                *v = (a + (d - a) * t - 512.0) * cs;
            }
        }
        let line = &mut out[y * w * 8..(y + 1) * w * 8];
        for x in 0..w {
            let l = (at(luma, y * pitch + x * b) - y0) * ys;
            let fx = (x as f32 / 2.0 - 0.25).max(0.0);
            let i0 = (fx as usize).min(cw - 1);
            let (p, q, t) = (row[i0], row[(i0 + 1).min(cw - 1)], fx - i0 as f32);
            let (cb, cr) = (p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t);
            let r = l + 2.0 * (1.0 - kr) * cr;
            let bl = l + 2.0 * (1.0 - kb) * cb;
            let g = (l - kr * r - kb * bl) / kg;
            let px = &mut line[x * 8..x * 8 + 8];
            for (k, v) in [r, g, bl].into_iter().enumerate() {
                let v = (v.clamp(0.0, 1.0) * 65535.0).round() as u16;
                px[k * 2..k * 2 + 2].copy_from_slice(&v.to_le_bytes());
            }
            px[6..8].copy_from_slice(&u16::MAX.to_le_bytes());
        }
    }
}

/// Asks the reader for NV12 (`Layout::Nv12`, turned into RGB on the GPU) instead of RGB32, where that keeps the picture
/// as it was: a clip not turned (the video processor turns RGB32 upright), in limited range. 3 MB a 1080p frame to copy
/// and upload instead of 8, and no conversion on the CPU. Its matrix as the decoder says; unsaid, BT.709 from 720 lines
/// up, as the video processor's own conversion took it. None, the reader left at RGB32.
fn as_nv12(r: &IMFSourceReader) -> Option<YuvMatrix> {
    unsafe {
        let native = r.GetNativeMediaType(STREAM, 0).ok()?;
        if native.GetUINT32(&MF_MT_VIDEO_ROTATION).unwrap_or(0) != 0
            || native.GetUINT32(&MF_MT_VIDEO_NOMINAL_RANGE).unwrap_or(2) == 1
        {
            return None;
        }
        let t = MFCreateMediaType().ok()?;
        t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).ok()?;
        t.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_NV12).ok()?;
        if r.SetCurrentMediaType(STREAM, None, &t).is_err() {
            // back to RGB32, which worked
            let t = MFCreateMediaType().ok()?;
            t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).ok()?;
            t.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_RGB32).ok()?;
            let _ = r.SetCurrentMediaType(STREAM, None, &t);
            return None;
        }
        let now = r.GetCurrentMediaType(STREAM).ok()?;
        let (_, h) = frame_size(&now).ok()?;
        Some(match now.GetUINT32(&MF_MT_YUV_MATRIX).unwrap_or(0) {
            2 => YuvMatrix::Bt601,
            1 => YuvMatrix::Bt709,
            _ if h >= 720 => YuvMatrix::Bt709,
            _ => YuvMatrix::Bt601,
        })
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
    /// the reader puts out NV12 in this matrix ([`as_nv12`]), else RGB32
    nv12: Option<YuvMatrix>,
    /// the reader puts out P010 (or NV12) turned into 16-bit RGBA here ([`as_deep`])
    deep: Option<Deep>,
    /// its colour from its tags, on every picture; sRGB unless `deep`
    colour: Source,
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

    /// An NV12 sample's planes, packed: its Y′ rows, then its CbCr rows, which start after the rows the decoder
    /// allocated (often more than shown: 1088 for 1080).
    fn copy_out_nv12(&self, sample: &IMFSample, matrix: YuvMatrix) -> Result<Picture, Error> {
        let (w, h) = (self.size.0 as usize, self.size.1 as usize);
        let layout = Layout::Nv12(matrix);
        let mut pixels = self.pool.take(layout.bytes(w as u32, h as u32));
        let (cw, ch) = (w.div_ceil(2) * 2, h.div_ceil(2));
        self.planes(sample, 1, |luma, chroma, p| {
            for y in 0..h {
                pixels[y * w..(y + 1) * w].copy_from_slice(&luma[y * p..y * p + w]);
            }
            for y in 0..ch {
                pixels[w * h + y * cw..w * h + (y + 1) * cw]
                    .copy_from_slice(&chroma[y * p..y * p + cw]);
            }
        })?;
        let mut p = Picture::new(self.size.0, self.size.1, layout, pixels, self.turn);
        p.pool = Some(self.pool.clone());
        Ok(p)
    }

    /// A P010 (or NV12) sample turned into 16-bit RGBA in the clip's own encoding, its colour on it.
    fn copy_out_deep(&self, sample: &IMFSample, deep: Deep) -> Result<Picture, Error> {
        let (w, h) = (self.size.0 as usize, self.size.1 as usize);
        let mut pixels = self.pool.take(Layout::Rgba16.bytes(w as u32, h as u32));
        let b = if deep.wide { 2 } else { 1 };
        self.planes(sample, b, |luma, chroma, p| {
            yuv_to_rgba16(luma, chroma, p, w, h, deep, &mut pixels)
        })?;
        let mut p = Picture::new(self.size.0, self.size.1, Layout::Rgba16, pixels, self.turn);
        p.colour = self.colour;
        p.pool = Some(self.pool.clone());
        Ok(p)
    }

    /// A 4:2:0 sample's planes (`b` bytes a sample) handed to `f` while locked: its Y′ rows of the shown size, its CbCr
    /// rows, which start after the rows the decoder allocated (often more than shown: 1088 for 1080), and the pitch.
    fn planes(
        &self,
        sample: &IMFSample,
        b: usize,
        f: impl FnOnce(&[u8], &[u8], usize),
    ) -> Result<(), Error> {
        let (w, h) = (self.size.0 as usize * b, self.size.1 as usize);
        let (cw, ch) = (self.size.0.div_ceil(2) as usize * 2 * b, h.div_ceil(2));
        unsafe {
            let buf = sample.ConvertToContiguousBuffer().map_err(mf)?;
            let (mut scan0, mut pitch, mut start, mut len) =
                (std::ptr::null_mut(), 0i32, std::ptr::null_mut(), 0u32);
            let b2 = buf.cast::<IMF2DBuffer2>().ok();
            let (base, pitch, len) = match &b2 {
                Some(b2) => {
                    b2.Lock2DSize(
                        MF2DBuffer_LockFlags_Read,
                        &mut scan0,
                        &mut pitch,
                        &mut start,
                        &mut len,
                    )
                    .map_err(mf)?;
                    (
                        scan0,
                        pitch,
                        len as usize - scan0.offset_from(start) as usize,
                    )
                }
                None => {
                    buf.Lock(&mut scan0, None, Some(&mut len)).map_err(mf)?;
                    (scan0, w as i32, len as usize)
                }
            };
            let unlock = || {
                let _ = match &b2 {
                    Some(b2) => b2.Unlock2D(),
                    None => buf.Unlock(),
                };
            };
            let p = pitch as usize;
            // the luma rows the buffer holds: two thirds of its rows
            let rows = len / p.max(1) * 2 / 3;
            if pitch <= 0 || p < w.max(cw) || rows < h || rows * p + ch * p > len {
                unlock();
                return Err(err(format!(
                    "Media Foundation: a 4:2:0 frame of {}×{h} in {len} bytes at pitch {pitch}",
                    self.size.0
                )));
            }
            // the last row of each plane need not run to the pitch
            let luma = std::slice::from_raw_parts(base, (h - 1) * p + w);
            let chroma = std::slice::from_raw_parts(base.add(rows * p), (ch - 1) * p + cw);
            f(luma, chroma, p);
            unlock();
        }
        Ok(())
    }

    fn copy_out(&self, sample: &IMFSample) -> Result<Picture, Error> {
        if let Some(m) = self.nv12 {
            return self.copy_out_nv12(sample, m);
        }
        if let Some(d) = self.deep {
            return self.copy_out_deep(sample, d);
        }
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
                let now = unsafe { self.reader.GetCurrentMediaType(STREAM) }.map_err(mf)?;
                self.size = shown_size(&now, self.nv12.is_some() || self.deep.is_some())?;
                if self.deep.is_some() {
                    self.colour = with_light(self.colour, &now);
                }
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

#[cfg(test)]
mod tests {
    use super::*;

    /// A 1080p H.264 clip is stored 1088 rows tall; the decoder says so only when the first frame is read, by changing
    /// the type. Every frame, the first and later ones, shows 1080 rows of the picture, with none of the 8 padding rows.
    #[test]
    fn a_1080p_clip_shows_1080_rows_after_the_type_changes() {
        let dir = std::env::temp_dir().join(format!("moga-mf-1088-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("1080.mp4");
        // white over the whole picture: any padding row read as picture shows as a dark stripe at the bottom
        let made =
            std::process::Command::new(std::env::var("FFMPEG").unwrap_or_else(|_| "ffmpeg".into()))
                .args([
                    "-v",
                    "error",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    "color=white:s=1920x1080:r=30:d=1",
                ])
                .args([
                    "-c:v",
                    "libx264",
                    "-pix_fmt",
                    "yuv420p",
                    "-color_range",
                    "tv",
                ])
                .args([
                    "-colorspace",
                    "bt709",
                    "-color_primaries",
                    "bt709",
                    "-color_trc",
                    "bt709",
                ])
                .arg(&path)
                .status()
                .expect("ffmpeg makes the test clip");
        assert!(made.success());
        let mut clip = MediaFoundation.open_clip(&path).unwrap();
        for i in [0, 1, 2, 15, 29] {
            let p = clip.frame(i).unwrap();
            assert_eq!((p.width, p.height), (1920, 1080), "frame {i}");
            if let Layout::Nv12(_) = p.layout {
                let px = p.packed();
                let bottom = &px[1920 * 1079..1920 * 1080];
                assert!(
                    bottom.iter().all(|&y| y > 200),
                    "frame {i}: the last row is not the picture's"
                );
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// P010 in BT.2020's matrix, limited range: black, white and BT.2020's own red come out as ffmpeg's rgba64le has
    /// them, and an 8-bit sample (NV12) is read as a tenth bit's worth of 10.
    #[test]
    fn p010_turns_into_rgba16() {
        let deep = Deep {
            wide: true,
            kr: 0.2627,
            kb: 0.0593,
            full: false,
        };
        let one = |y: u16, cb: u16, cr: u16, deep: Deep| -> [u16; 4] {
            // a 2 × 2 picture of one colour, its pitch wider than its rows
            let (pitch, mut luma, mut chroma) = (8, vec![0u8; 16], vec![0u8; 8]);
            let put = |plane: &mut Vec<u8>, i: usize, v: u16| {
                if deep.wide {
                    plane[i * 2..i * 2 + 2].copy_from_slice(&(v << 6).to_le_bytes());
                } else {
                    plane[i] = (v >> 2) as u8;
                }
            };
            let b = if deep.wide { 1 } else { 2 };
            for i in [0, 1, pitch / 2 * b, pitch / 2 * b + 1] {
                put(&mut luma, i, y);
            }
            put(&mut chroma, 0, cb);
            put(&mut chroma, 1, cr);
            let mut out = vec![0u8; 2 * 2 * 8];
            yuv_to_rgba16(&luma, &chroma, pitch, 2, 2, deep, &mut out);
            assert!(out.chunks(8).all(|px| px == &out[..8]), "every pixel alike");
            std::array::from_fn(|k| u16::from_le_bytes([out[k * 2], out[k * 2 + 1]]))
        };
        assert_eq!(one(64, 512, 512, deep), [0, 0, 0, 65535]);
        assert_eq!(one(940, 512, 512, deep), [65535, 65535, 65535, 65535]);
        // R′ = 1, G′ = B′ = 0: Y′ 0.2627, Cb −0.1396, Cr 0.5
        let red = one(294, 387, 960, deep);
        assert!(red[0] > 65000 && red[1] < 300 && red[2] < 300, "{red:?}");
        let nv12 = Deep {
            wide: false,
            ..deep
        };
        assert_eq!(one(940, 512, 512, nv12), [65535, 65535, 65535, 65535]);
        assert_eq!(one(64, 512, 512, nv12), [0, 0, 0, 65535]);
    }

    /// Makes a 320 × 180 test clip with ffmpeg.
    fn clip(dir: &Path, name: &str, filter: &str, codec: &[&str]) -> std::path::PathBuf {
        let path = dir.join(name);
        let made =
            std::process::Command::new(std::env::var("FFMPEG").unwrap_or_else(|_| "ffmpeg".into()))
                .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
                .arg("testsrc2=s=320x180:r=30:d=0.5")
                .args(["-vf", filter])
                .args(codec)
                .arg(&path)
                .status()
                .expect("ffmpeg makes the test clip");
        assert!(made.success());
        path
    }

    /// A PQ AV1 clip (10 bits; Windows' AV1 decoder comes with the system, HEVC's does not) comes as 16-bit RGBA with
    /// its tags and its MaxCLL, which only its decoder says; a P3 H.264 one (8 bits) as 16-bit RGBA too; an SDR one as
    /// before.
    #[test]
    fn a_clip_in_its_own_colour_keeps_its_tags_and_light() {
        let dir = std::env::temp_dir().join(format!("moga-mf-tags-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let tags = |p: &str, t: &str, m: &str| {
            format!("setparams=color_primaries={p}:color_trc={t}:colorspace={m}:range=tv")
        };
        let pq = clip(
            &dir,
            "pq.mp4",
            &format!(
                "format=yuv420p10le,{}",
                tags("bt2020", "smpte2084", "bt2020nc")
            ),
            &[
                "-c:v",
                "libsvtav1",
                "-svtav1-params",
                "enable-hdr=1:content-light=4000,400:color-primaries=9:transfer-characteristics=16:matrix-coefficients=9",
            ],
        );
        let p3 = clip(
            &dir,
            "p3.mp4",
            &format!("format=yuv420p,{}", tags("smpte432", "bt709", "bt709")),
            &["-c:v", "libx264"],
        );
        let sdr = clip(
            &dir,
            "sdr.mp4",
            &format!("format=yuv420p,{}", tags("bt709", "bt709", "bt709")),
            &["-c:v", "libx264"],
        );
        let frame = |path: &Path| {
            let mut clip = MediaFoundation.open_clip(path).unwrap();
            (clip.backend(), clip.frame(3).unwrap())
        };
        let (pq, p3, sdr) = (frame(&pq), frame(&p3), frame(&sdr));
        let _ = std::fs::remove_dir_all(&dir);
        if pq.0 == Some("ffmpeg") {
            eprintln!("no AV1 decoder on this computer: ffmpeg decoded the PQ clip");
        } else {
            let p = pq.1;
            assert_eq!((p.layout, p.width, p.height), (Layout::Rgba16, 320, 180));
            assert_eq!(
                (p.colour.primaries, p.colour.transfer, p.colour.peak),
                (Primaries::Bt2020, Transfer::Pq, 4000)
            );
        }
        let p = p3.1;
        assert_eq!((p.layout, p.width, p.height), (Layout::Rgba16, 320, 180));
        assert_eq!(
            (p.colour.primaries, p.colour.transfer),
            (Primaries::DisplayP3, Transfer::Srgb)
        );
        // the H.264 decoder's NV12, not the video processor's P010 (whose chroma came out zero): the first of
        // testsrc2's colour bars is not grey
        let px = &p.packed()[(90 * 320 + 20) * 8..];
        let [r, g, b] = std::array::from_fn(|k| u16::from_le_bytes([px[k * 2], px[k * 2 + 1]]));
        assert!(r.abs_diff(g) > 1000 || g.abs_diff(b) > 1000, "{r} {g} {b}");
        assert_eq!(sdr.1.layout, Layout::Nv12(YuvMatrix::Bt709));
        assert!(sdr.1.colour.is_srgb());
    }

    #[test]
    fn an_nv12_type_shows_its_aperture_and_rgb32_its_whole_frame() {
        start().unwrap();
        let t = unsafe { MFCreateMediaType() }.unwrap();
        unsafe { t.SetUINT64(&MF_MT_FRAME_SIZE, (1920u64 << 32) | 1088) }.unwrap();
        let mut area = [0u8; 16];
        area[8..12].copy_from_slice(&1920i32.to_le_bytes());
        area[12..16].copy_from_slice(&1080i32.to_le_bytes());
        unsafe { t.SetBlob(&MF_MT_MINIMUM_DISPLAY_APERTURE, &area) }.unwrap();
        assert_eq!(shown_size(&t, true).unwrap(), (1920, 1080));
        assert_eq!(shown_size(&t, false).unwrap(), (1920, 1088));
    }
}
