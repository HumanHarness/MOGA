//! Video decoded by Media Foundation (Windows): the system's own decoders in the app's own process, on the GPU's video
//! engine where it takes the clip. A source reader per clip puts out NV12, or RGB32 (BGRA) converted by the video
//! processor it brings along.
//!
//! The reader is handed a DXGI device manager over one D3D11 device the process shares ([`gpu`]), so the decoder runs
//! on the GPU (DXVA) and puts out NV12 in D3D11 textures, copied back into memory as before ([`Clip::map_texture`]).
//! A clip the GPU does not take (a size or profile past its decoder) decodes in software, as does one whose decoder
//! fails on it, and one that comes out as RGB32.
//!
//! Frame times come from the clip's samples, read once by a second reader that does not decode, so the frame behind
//! each still is chosen by the same rule as on every other platform (`super::still_frames`). After a seek the reader
//! puts out frames from the key frame before; each is placed by its time and skipped until the one asked for.
//!
//! A codec Windows has no decoder for (HEVC without Microsoft's extension, ProRes) is decoded by ffmpeg instead.

use super::{Backend, Decoder, Error, Layout, Picture, Pool, Timing, YuvMatrix, err, timing_of};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicUsize, Ordering};
use windows::Win32::Foundation::HMODULE;
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::{
    D3D11_BIND_DECODER, D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
    D3D11_CREATE_DEVICE_VIDEO_SUPPORT, D3D11_MAP_FLAG_DO_NOT_WAIT, D3D11_MAP_READ,
    D3D11_MAPPED_SUBRESOURCE, D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
    D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Multithread, ID3D11Texture2D,
};
use windows::Win32::Graphics::Dxgi::Common::DXGI_SAMPLE_DESC;
use windows::Win32::Graphics::Dxgi::DXGI_ERROR_WAS_STILL_DRAWING;
use windows::Win32::Media::MediaFoundation::{
    IMF2DBuffer, IMF2DBuffer2, IMFAttributes, IMFDXGIBuffer, IMFDXGIDeviceManager, IMFMediaBuffer,
    IMFMediaType, IMFSample, IMFSourceReader, MF_E_INVALID_POSITION, MF_E_TOPO_CODEC_NOT_FOUND,
    MF_MT_FRAME_SIZE, MF_MT_MAJOR_TYPE, MF_MT_MINIMUM_DISPLAY_APERTURE, MF_MT_SUBTYPE,
    MF_MT_VIDEO_NOMINAL_RANGE, MF_MT_VIDEO_ROTATION, MF_MT_YUV_MATRIX,
    MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, MF_SOURCE_READER_D3D_MANAGER,
    MF_SOURCE_READER_ENABLE_ADVANCED_VIDEO_PROCESSING, MF_SOURCE_READER_FIRST_VIDEO_STREAM,
    MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED, MF_SOURCE_READERF_ENDOFSTREAM, MF_VERSION,
    MF2DBuffer_LockFlags_Read, MFCreateAttributes, MFCreateDXGIDeviceManager, MFCreateMediaType,
    MFCreateSourceReaderFromURL, MFMediaType_Video, MFSTARTUP_FULL, MFStartup, MFVideoFormat_NV12,
    MFVideoFormat_RGB32,
};
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
use windows::core::{GUID, HSTRING, Interface};

/// Frames this far ahead of the last one are reached by decoding forward; farther, by seeking.
const AHEAD: usize = 48;
/// Media Foundation counts time in 100 ns.
const TICKS: f64 = 1e7;
const STREAM: u32 = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;
/// Clips decoding on the GPU at once; past it, in software. Each keeps its own frames in video memory (a dozen: 150 MB
/// at 4K), and a film rarely shows more clips than this at once.
const GPU_CLIPS: usize = 6;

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

/// Starts Media Foundation and sets up the GPU ([`gpu`]) on a thread of their own, once: the D3D11 device takes about
/// 190 ms to make on BEAR-PC, which the first clip opened would otherwise wait for. Called as the backend is made,
/// while a player or an export is still setting up.
pub(crate) fn warm() {
    static WARM: std::sync::Once = std::sync::Once::new();
    WARM.call_once(|| {
        let _ = std::thread::Builder::new()
            .name("moga-mf-warm".into())
            .spawn(|| {
                if start().is_ok() {
                    gpu();
                }
            });
    });
}

fn mf(e: windows::core::Error) -> Error {
    err(format!("Media Foundation: {e}"))
}

/// Media Foundation reads `\\?\D:\…` (what `canonicalize` gives on Windows) as a network path: the plain one.
pub(crate) fn plain(path: &Path) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(unc) = s.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}").into()
    } else if let Some(p) = s.strip_prefix(r"\\?\") {
        p.into()
    } else {
        path.to_path_buf()
    }
}

/// The GPU clips decode on: a D3D11 device with video support behind a DXGI device manager, made once and shared by
/// every clip.
struct Gpu {
    /// held by the manager too; asked in tests what it decodes
    #[cfg_attr(not(test), allow(dead_code))]
    device: ID3D11Device,
    manager: IMFDXGIDeviceManager,
}
// the device is multithread protected, and the manager is made to be shared between threads
unsafe impl Send for Gpu {}
unsafe impl Sync for Gpu {}

/// The process's GPU, set up on first use; None with no hardware device (a remote session, a VM without one) or with
/// `MOGA_HWDEC=off` (or `none`, `0`), which decodes in software only, as on Linux.
fn gpu() -> Option<&'static Gpu> {
    static GPU: OnceLock<Option<Gpu>> = OnceLock::new();
    GPU.get_or_init(|| {
        let off = std::env::var("MOGA_HWDEC")
            .is_ok_and(|v| matches!(v.to_ascii_lowercase().as_str(), "off" | "none" | "0" | "no"));
        if off {
            return None;
        }
        unsafe {
            let mut device = None::<ID3D11Device>;
            D3D11CreateDevice(
                None,
                D3D_DRIVER_TYPE_HARDWARE,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_VIDEO_SUPPORT | D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                None,
            )
            .ok()?;
            let device = device?;
            // the decoders of several clips, each on its own thread, and their copies back share the one context
            let _ = device
                .cast::<ID3D11Multithread>()
                .ok()?
                .SetMultithreadProtected(true);
            let (mut token, mut manager) = (0u32, None::<IMFDXGIDeviceManager>);
            MFCreateDXGIDeviceManager(&mut token, &mut manager).ok()?;
            let manager = manager?;
            manager.ResetDevice(&device, token).ok()?;
            Some(Gpu { device, manager })
        }
    })
    .as_ref()
}

static ON_GPU: AtomicUsize = AtomicUsize::new(0);

/// A clip's place on the GPU, one of [`GPU_CLIPS`], given back when the clip closes or leaves it.
struct Seat;

impl Seat {
    fn take() -> Option<Seat> {
        ON_GPU
            .try_update(Ordering::AcqRel, Ordering::Acquire, |n| {
                (n < GPU_CLIPS).then_some(n + 1)
            })
            .ok()
            .map(|_| Seat)
    }
}

impl Drop for Seat {
    fn drop(&mut self) {
        ON_GPU.fetch_sub(1, Ordering::AcqRel);
    }
}

/// Why a reader could not be made.
enum Open {
    /// no decoder for this codec on this computer
    NoDecoder,
    Failed(Error),
}

impl Open {
    fn error(self) -> Error {
        match self {
            Open::NoDecoder => err("Media Foundation: no decoder"),
            Open::Failed(e) => e,
        }
    }
}

/// A source reader for the clip, decoding when `decode` (on `gpu` when given), else putting out its samples as they
/// are stored.
fn reader(path: &Path, decode: bool, gpu: Option<&Gpu>) -> Result<IMFSourceReader, Open> {
    let fail = |e| Open::Failed(mf(e));
    unsafe {
        let mut attrs: Option<IMFAttributes> = None;
        MFCreateAttributes(&mut attrs, 3).map_err(fail)?;
        let attrs = attrs.ok_or_else(|| Open::Failed(err("Media Foundation: no attributes")))?;
        if decode {
            attrs
                .SetUINT32(&MF_SOURCE_READER_ENABLE_ADVANCED_VIDEO_PROCESSING, 1)
                .map_err(fail)?;
            attrs
                .SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1)
                .map_err(fail)?;
            if let Some(g) = gpu {
                attrs
                    .SetUnknown(&MF_SOURCE_READER_D3D_MANAGER, &g.manager)
                    .map_err(fail)?;
            }
        }
        let url = HSTRING::from(path.as_os_str());
        MFCreateSourceReaderFromURL(&url, &attrs)
            .map_err(|e| Open::Failed(err(format!("{}: {}", path.display(), mf(e)))))
    }
}

fn video_type(subtype: &GUID) -> Result<IMFMediaType, windows::core::Error> {
    unsafe {
        let t = MFCreateMediaType()?;
        t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
        t.SetGUID(&MF_MT_SUBTYPE, subtype)?;
        Ok(t)
    }
}

/// Sets what the reader puts out: NV12 (`Layout::Nv12`, turned into RGB on the GPU) where that keeps the picture as
/// it was, a clip not turned (the video processor turns RGB32 upright) in limited range; else RGB32. NV12 is 3 MB a
/// 1080p frame to copy and upload instead of 8, with no conversion on the CPU. The type is chosen from the stored one
/// before any is set, so the reader builds its decoder's chain once: setting RGB32 first and NV12 after, as before,
/// loaded and set up the video processor for nothing (80 to 130 ms of a cold open). NV12's matrix as the decoder says;
/// unsaid, BT.709 from 720 lines up, as the video processor's own conversion took it. None, RGB32.
fn set_output(r: &IMFSourceReader, path: &Path) -> Result<Option<YuvMatrix>, Open> {
    let fail = |e| Open::Failed(mf(e));
    unsafe {
        let native = r.GetNativeMediaType(STREAM, 0).map_err(fail)?;
        let upright = native.GetUINT32(&MF_MT_VIDEO_ROTATION).unwrap_or(0) == 0;
        let limited = native.GetUINT32(&MF_MT_VIDEO_NOMINAL_RANGE).unwrap_or(2) != 1;
        if upright && limited {
            let t = video_type(&MFVideoFormat_NV12).map_err(fail)?;
            match r.SetCurrentMediaType(STREAM, None, &t) {
                Ok(()) => {
                    let now = r.GetCurrentMediaType(STREAM).map_err(fail)?;
                    let (_, h) = frame_size(&now).map_err(Open::Failed)?;
                    return Ok(Some(match now.GetUINT32(&MF_MT_YUV_MATRIX).unwrap_or(0) {
                        2 => YuvMatrix::Bt601,
                        1 => YuvMatrix::Bt709,
                        _ if h >= 720 => YuvMatrix::Bt709,
                        _ => YuvMatrix::Bt601,
                    }));
                }
                Err(e) if e.code() == MF_E_TOPO_CODEC_NOT_FOUND => return Err(Open::NoDecoder),
                // a decoder that puts out no NV12: RGB32, through the video processor
                Err(_) => {}
            }
        }
        let t = video_type(&MFVideoFormat_RGB32).map_err(fail)?;
        r.SetCurrentMediaType(STREAM, None, &t).map_err(|e| {
            if e.code() == MF_E_TOPO_CODEC_NOT_FOUND {
                Open::NoDecoder
            } else {
                Open::Failed(err(format!("{}: no decoder: {}", path.display(), mf(e))))
            }
        })?;
        Ok(None)
    }
}

/// A decoding reader, what it puts out, and its seat on the GPU when it decodes there: on the GPU when `on_gpu`, while
/// fewer than [`GPU_CLIPS`] clips are and the clip comes out as NV12, else (or where the GPU's reader fails) in
/// software.
fn decoding(
    path: &Path,
    on_gpu: bool,
) -> Result<(IMFSourceReader, Option<YuvMatrix>, Option<Seat>), Open> {
    if on_gpu
        && let Some(g) = gpu()
        && let Some(seat) = Seat::take()
    {
        match reader(path, true, Some(g)).and_then(|r| Ok((set_output(&r, path)?, r))) {
            Ok((Some(nv12), r)) => return Ok((r, Some(nv12), Some(seat))),
            Err(Open::NoDecoder) => return Err(Open::NoDecoder),
            // RGB32 (a clip turned, or in full range) comes out of the video processor, which hides whether the
            // decoder before it ran on the GPU ([`on_video_engine`]): those decode in software, as before
            Ok((None, _)) | Err(Open::Failed(_)) => {}
        }
    }
    let r = reader(path, true, None)?;
    let nv12 = set_output(&r, path)?;
    Ok((r, nv12, None))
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

/// The times of the clip's samples as stored (100 ns ticks) and their durations (seconds), read without decoding. It
/// reads every sample, so it takes as long as reading the file: about 1 ms a MB on BEAR-PC, 10 ms for 10 s of 1080p
/// and 250 ms for two minutes.
fn sample_times(path: &Path) -> Result<Vec<(i64, f64)>, Error> {
    start()?;
    let probe = reader(path, false, None).map_err(Open::error)?;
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
    Ok(samples)
}

impl Backend for MediaFoundation {
    fn name(&self) -> &'static str {
        "mediafoundation"
    }

    fn open_clip(&self, path: &Path) -> Result<Box<dyn Decoder>, Error> {
        open(path, true)
    }
}

/// Opens a clip, on the GPU when `on_gpu` and it takes it.
fn open(path: &Path, on_gpu: bool) -> Result<Box<dyn Decoder>, Error> {
    start()?;
    let path = &plain(path);
    // the samples' times are read on a thread of their own while the decoder is set up, which takes as long or longer
    let (decode, samples) = std::thread::scope(|s| {
        let scan = std::thread::Builder::new()
            .name("moga-mf-times".into())
            .spawn_scoped(s, || sample_times(path));
        let decode = decoding(path, on_gpu);
        let samples = match scan {
            Ok(t) => t
                .join()
                .unwrap_or_else(|_| Err(err("Media Foundation: reading the sample times failed"))),
            Err(_) => sample_times(path),
        };
        (decode, samples)
    });
    // a codec this computer has no decoder for goes to ffmpeg
    let (decode, nv12, seat) = match decode {
        Ok(d) => d,
        Err(Open::NoDecoder) => return super::ffmpeg::Ffmpeg::default().open_clip(path),
        Err(Open::Failed(e)) => return Err(e),
    };
    let samples = samples?;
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
    let now = unsafe { decode.GetCurrentMediaType(STREAM) }.map_err(mf)?;
    let size = shown_size(&now, nv12.is_some())?;
    Ok(Box::new(Clip {
        reader: decode,
        path: path.clone(),
        start,
        timing,
        turn: 0,
        size,
        next: Some(0),
        pool: Pool::default(),
        nv12,
        seat,
        staging: None,
    }))
}

struct Clip {
    reader: IMFSourceReader,
    path: PathBuf,
    start: f64,
    timing: Timing,
    turn: u8,
    size: (u32, u32),
    /// the frame the reader puts out next, when it is known (after a seek it is not, until a frame comes)
    next: Option<usize>,
    /// buffers of frames let go, to decode the next into: a 1080p frame is 8 MB, and a new one zeroed here and freed on
    /// the drawing thread each frame cost that thread 1.7 ms on BEAR-PC
    pool: Pool,
    /// the reader puts out NV12 in this matrix ([`set_output`]), else RGB32
    nv12: Option<YuvMatrix>,
    /// held while the clip decodes on the GPU
    seat: Option<Seat>,
    /// the texture a frame decoded on the GPU is copied into for the CPU to read, and how it was made
    staging: Option<(ID3D11Texture2D, D3D11_TEXTURE2D_DESC)>,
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

/// The D3D11 texture behind a sample decoded with a device manager, and its slice.
fn texture_of(sample: &IMFSample) -> Option<(ID3D11Texture2D, u32)> {
    unsafe {
        let dxgi = sample
            .GetBufferByIndex(0)
            .ok()?
            .cast::<IMFDXGIBuffer>()
            .ok()?;
        let mut tex = std::ptr::null_mut();
        dxgi.GetResource(&ID3D11Texture2D::IID, &mut tex).ok()?;
        Some((
            ID3D11Texture2D::from_raw(tex),
            dxgi.GetSubresourceIndex().ok()?,
        ))
    }
}

/// Whether the GPU's video engine decoded the sample: the decoder writes only into textures bound to it. A clip it
/// refuses (5120×2880 H.264 on BEAR-PC's RTX 3090) is decoded by Media Foundation in software and still handed over as
/// a texture, bound only for the encoder.
fn on_video_engine(sample: &IMFSample) -> bool {
    texture_of(sample).is_some_and(|(tex, _)| {
        let mut desc = D3D11_TEXTURE2D_DESC::default();
        unsafe { tex.GetDesc(&mut desc) };
        desc.BindFlags & D3D11_BIND_DECODER.0 as u32 != 0
    })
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

    /// Leaves the GPU for a reader decoding in software, from the next frame asked for.
    fn leave_gpu(&mut self) -> Result<(), Error> {
        let (reader, nv12, _) = decoding(&self.path, false).map_err(Open::error)?;
        let now = unsafe { reader.GetCurrentMediaType(STREAM) }.map_err(mf)?;
        self.size = shown_size(&now, nv12.is_some())?;
        self.reader = reader;
        self.nv12 = nv12;
        self.seat = None;
        self.staging = None;
        self.next = None;
        Ok(())
    }

    /// Frame `index`, or None when it came from the GPU's reader but not from its video engine.
    fn read(&mut self, index: usize) -> Result<Option<Picture>, Error> {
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
                self.size = shown_size(&now, self.nv12.is_some())?;
            }
            let Some(sample) = sample else {
                if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
                    self.next = None;
                    return Err(err(format!("frame {index}: the clip ended before it")));
                }
                continue;
            };
            if self.seat.is_some() && !on_video_engine(&sample) {
                return Ok(None);
            }
            let shown = index_of(&self.timing.times, ts as f64 / TICKS - self.start);
            self.next = Some(shown + 1);
            if shown < index {
                continue;
            }
            return self.copy_out(&sample).map(Some);
        }
    }

    /// The GPU's NV12 texture behind a sample, copied into one the CPU reads and mapped: its first row, pitch and
    /// luma rows. None for a sample in memory. Media Foundation's own way, locking the sample's buffer, took
    /// 7 ms a 1080p frame on BEAR-PC; this 0.8 ms.
    fn map_texture(&mut self, sample: &IMFSample) -> Result<Option<Mapped>, Error> {
        let Some((tex, slice)) = texture_of(sample) else {
            return Ok(None);
        };
        unsafe {
            let mut desc = D3D11_TEXTURE2D_DESC::default();
            tex.GetDesc(&mut desc);
            let device = tex.GetDevice().map_err(mf)?;
            // the decoder's textures are an array, a frame a slice; the copy is one slice of the same size
            let made = self.staging.as_ref().is_some_and(|(_, d)| {
                (d.Width, d.Height, d.Format) == (desc.Width, desc.Height, desc.Format)
            });
            if !made {
                let d = D3D11_TEXTURE2D_DESC {
                    Width: desc.Width,
                    Height: desc.Height,
                    MipLevels: 1,
                    ArraySize: 1,
                    Format: desc.Format,
                    SampleDesc: DXGI_SAMPLE_DESC {
                        Count: 1,
                        Quality: 0,
                    },
                    Usage: D3D11_USAGE_STAGING,
                    BindFlags: 0,
                    CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                    MiscFlags: 0,
                };
                let mut staging = None;
                device
                    .CreateTexture2D(&d, None, Some(&mut staging))
                    .map_err(mf)?;
                let staging = staging
                    .ok_or_else(|| err("Media Foundation: no texture to copy a frame into"))?;
                self.staging = Some((staging, d));
            }
            let staging = self.staging.as_ref().map(|s| s.0.clone()).unwrap();
            let context = device.GetImmediateContext().map_err(mf)?;
            context.CopySubresourceRegion(&staging, 0, 0, 0, 0, &tex, slice, None);
            context.Flush();
            // wait for the copy without holding the device, which the other clips' decoders share
            let mut m = D3D11_MAPPED_SUBRESOURCE::default();
            loop {
                match context.Map(
                    &staging,
                    0,
                    D3D11_MAP_READ,
                    D3D11_MAP_FLAG_DO_NOT_WAIT.0 as u32,
                    Some(&mut m),
                ) {
                    Ok(()) => break,
                    Err(e) if e.code() == DXGI_ERROR_WAS_STILL_DRAWING => std::thread::yield_now(),
                    Err(e) => return Err(mf(e)),
                }
            }
            Ok(Some(Mapped {
                base: m.pData as *const u8,
                pitch: m.RowPitch as usize,
                rows: desc.Height as usize,
                unmap: Unmap::Texture(context, staging),
            }))
        }
    }

    /// An NV12 sample's planes, packed: its Y′ rows, then its CbCr rows, which start after the rows the decoder
    /// allocated (often more than shown: 1088 for 1080).
    fn copy_out_nv12(&mut self, sample: &IMFSample, matrix: YuvMatrix) -> Result<Picture, Error> {
        let (w, h) = (self.size.0 as usize, self.size.1 as usize);
        let layout = Layout::Nv12(matrix);
        let mut pixels = self.pool.take(layout.bytes(w as u32, h as u32));
        let (cw, ch) = (w.div_ceil(2) * 2, h.div_ceil(2));
        let m = match self.map_texture(sample)? {
            Some(m) => m,
            None => Mapped::nv12(sample, w)?,
        };
        let p = m.pitch;
        if p < w || m.rows < h {
            return Err(err(format!(
                "Media Foundation: an NV12 frame of {w}×{h} in {} rows at pitch {p}",
                m.rows
            )));
        }
        unsafe {
            for y in 0..h {
                let row = std::slice::from_raw_parts(m.base.add(y * p), w);
                pixels[y * w..(y + 1) * w].copy_from_slice(row);
            }
            let chroma = m.base.add(m.rows * p);
            for y in 0..ch {
                let row = std::slice::from_raw_parts(chroma.add(y * p), cw);
                pixels[w * h + y * cw..w * h + (y + 1) * cw].copy_from_slice(row);
            }
        }
        drop(m);
        let mut p = Picture::new(self.size.0, self.size.1, layout, pixels, self.turn);
        p.pool = Some(self.pool.clone());
        Ok(p)
    }

    fn copy_out(&mut self, sample: &IMFSample) -> Result<Picture, Error> {
        // only NV12 decodes on the GPU ([`decoding`]): RGB32 is always in memory
        if let Some(m) = self.nv12 {
            return self.copy_out_nv12(sample, m);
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

/// An NV12 frame's planes, readable until dropped: a texture mapped, or a sample's buffer locked.
struct Mapped {
    base: *const u8,
    pitch: usize,
    /// rows of luma; the CbCr rows follow them
    rows: usize,
    unmap: Unmap,
}

enum Unmap {
    Texture(ID3D11DeviceContext, ID3D11Texture2D),
    Buffer2(IMF2DBuffer2),
    Buffer(IMFMediaBuffer),
}

impl Mapped {
    /// An NV12 sample in memory, locked: a 2D buffer says its pitch, and its length the rows the decoder allocated.
    fn nv12(sample: &IMFSample, w: usize) -> Result<Mapped, Error> {
        unsafe {
            let buf = sample.ConvertToContiguousBuffer().map_err(mf)?;
            let (mut scan0, mut pitch, mut start, mut len) =
                (std::ptr::null_mut(), 0i32, std::ptr::null_mut(), 0u32);
            let (len, unmap) = match buf.cast::<IMF2DBuffer2>() {
                Ok(b2) => {
                    b2.Lock2DSize(
                        MF2DBuffer_LockFlags_Read,
                        &mut scan0,
                        &mut pitch,
                        &mut start,
                        &mut len,
                    )
                    .map_err(mf)?;
                    let len = len as usize - scan0.offset_from(start) as usize;
                    (len, Unmap::Buffer2(b2))
                }
                Err(_) => {
                    buf.Lock(&mut scan0, None, Some(&mut len)).map_err(mf)?;
                    pitch = w as i32;
                    (len as usize, Unmap::Buffer(buf))
                }
            };
            let mut m = Mapped {
                base: scan0,
                pitch: pitch.max(0) as usize,
                rows: 0,
                unmap,
            };
            // the luma rows the buffer holds: two thirds of its rows
            m.rows = len / m.pitch.max(1) * 2 / 3;
            if m.pitch == 0 || (m.rows + m.rows.div_ceil(2)) * m.pitch > len {
                return Err(err(format!(
                    "Media Foundation: an NV12 frame {w} wide in {len} bytes at pitch {pitch}"
                )));
            }
            Ok(m)
        }
    }
}

impl Drop for Mapped {
    fn drop(&mut self) {
        unsafe {
            let _ = match &self.unmap {
                Unmap::Texture(context, staging) => {
                    context.Unmap(staging, 0);
                    Ok(())
                }
                Unmap::Buffer2(b) => b.Unlock2D(),
                Unmap::Buffer(b) => b.Unlock(),
            };
        }
    }
}

impl Decoder for Clip {
    fn timing(&self) -> &Timing {
        &self.timing
    }

    fn backend(&self) -> Option<&'static str> {
        self.seat.as_ref().map(|_| "mediafoundation-hw")
    }

    fn frame(&mut self, index: usize) -> Result<Picture, Error> {
        let index = index.min(self.timing.times.len() - 1);
        match self.read(index) {
            Ok(Some(p)) => return Ok(p),
            Err(e) if self.seat.is_none() => return Err(e),
            // the GPU did not take the clip, or failed on it: on in software, from this frame
            _ => self.leave_gpu()?,
        }
        self.read(index)?
            .ok_or_else(|| err(format!("frame {index}: not decoded")))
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

    /// ffmpeg's moving test picture as an H.264 clip of this size and length, in a folder of its own.
    fn test_clip(
        name: &str,
        size: &str,
        seconds: &str,
    ) -> (std::path::PathBuf, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("moga-mf-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("{name}.mp4"));
        let made =
            std::process::Command::new(std::env::var("FFMPEG").unwrap_or_else(|_| "ffmpeg".into()))
                .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
                .arg(format!("testsrc2=s={size}:r=30:d={seconds}"))
                .args(["-c:v", "libx264", "-preset", "ultrafast", "-g", "30"])
                .args(["-pix_fmt", "yuv420p", "-color_range", "tv"])
                .arg(&path)
                .status()
                .expect("ffmpeg makes the test clip");
        assert!(made.success());
        (dir, path)
    }

    /// Whether the process's GPU has an H.264 decoder for NV12 frames of this size.
    fn decodes_h264(w: u32, h: u32) -> bool {
        use windows::Win32::Graphics::Direct3D11::{
            D3D11_DECODER_PROFILE_H264_VLD_NOFGT, D3D11_VIDEO_DECODER_DESC, ID3D11VideoDevice,
        };
        use windows::Win32::Graphics::Dxgi::Common::DXGI_FORMAT_NV12;
        start().unwrap();
        let Some(g) = gpu() else { return false };
        let Ok(video) = g.device.cast::<ID3D11VideoDevice>() else {
            return false;
        };
        let desc = D3D11_VIDEO_DECODER_DESC {
            Guid: D3D11_DECODER_PROFILE_H264_VLD_NOFGT,
            SampleWidth: w,
            SampleHeight: h,
            OutputFormat: DXGI_FORMAT_NV12,
        };
        unsafe { video.GetVideoDecoderConfigCount(&desc) }.is_ok_and(|n| n > 0)
    }

    fn psnr(a: &[u8], b: &[u8]) -> f64 {
        assert_eq!(a.len(), b.len());
        let se: f64 = a
            .iter()
            .zip(b)
            .map(|(&x, &y)| (x as f64 - y as f64).powi(2))
            .sum();
        let mse = se / a.len() as f64;
        if mse == 0.0 {
            f64::INFINITY
        } else {
            10.0 * (255.0 * 255.0 / mse).log10()
        }
    }

    /// Where the GPU has an H.264 decoder, a clip decodes on its video engine (every frame from a texture the decoder
    /// wrote, or it would have left for software) and shows the frames software decodes, playing on and seeking.
    #[test]
    fn a_clip_decodes_on_the_gpus_video_engine_where_it_has_one() {
        let (dir, path) = test_clip("gpu", "1280x720", "2");
        let on_gpu = decodes_h264(1280, 720);
        let mut hw = open(&path, true).unwrap();
        let mut sw = open(&path, false).unwrap();
        assert_eq!(sw.backend(), None);
        assert_eq!(hw.backend(), on_gpu.then_some("mediafoundation-hw"));
        for i in [0, 1, 2, 45, 10, 59, 0] {
            let (a, b) = (hw.frame(i).unwrap(), sw.frame(i).unwrap());
            assert_eq!((a.width, a.height, a.layout), (b.width, b.height, b.layout));
            let db = psnr(&a.packed(), &b.packed());
            assert!(db > 50.0, "frame {i}: {db:.1} dB");
        }
        assert_eq!(
            hw.backend(),
            on_gpu.then_some("mediafoundation-hw"),
            "still on the GPU after the seeks"
        );
        drop((hw, sw));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A clip larger than the GPU's H.264 decoder takes (5120×2880; NVIDIA's, Intel's and AMD's stop at 4096) leaves the
    /// GPU at its first frame and decodes in software, the frames software decodes.
    #[test]
    fn a_clip_the_gpu_does_not_take_decodes_in_software() {
        if decodes_h264(5120, 2880) {
            eprintln!("this GPU decodes 5120×2880 H.264: nothing to fall back from");
            return;
        }
        let (dir, path) = test_clip("5k", "5120x2880", "0.5");
        let mut hw = open(&path, true).unwrap();
        let mut sw = open(&path, false).unwrap();
        for i in [0, 1, 9, 3] {
            let (a, b) = (hw.frame(i).unwrap(), sw.frame(i).unwrap());
            assert_eq!((a.width, a.height), (5120, 2880), "frame {i}");
            assert_eq!(a.layout, b.layout);
            let db = psnr(&a.packed(), &b.packed());
            assert!(db > 50.0, "frame {i}: {db:.1} dB");
        }
        assert_eq!(hw.backend(), None);
        drop((hw, sw));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
