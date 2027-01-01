//! Video decoded in the engine's own process by the system's FFmpeg libraries (libavformat, libavcodec), the Linux
//! decoder and the desktop fallback when built with the `libav` feature (docs/decisions/media.md#linux).
//!
//! Each clip keeps one demuxer and one decoder open for as long as it is read: a seek moves the demuxer to the key frame
//! before the frame asked for and decodes on from there, where the ffmpeg process (`super::ffmpeg`) started a new
//! process for every seek (150 ms on an i7-11800H, 400 to 550 ms with CUDA or VA-API, which set up their device in
//! every process). Hardware decoding goes through one device a process (`hw_device_ctx`), set up once and shared by
//! every clip: CUDA on a machine with NVIDIA's driver, VA-API elsewhere; a clip whose codec, profile or format the
//! device cannot take, or that fails on it, decodes in software. Frames are downloaded as the device's own planes (NV12,
//! or P010 for 10 bits), except NVDEC's NV12 on Linux while a renderer takes it on the GPU ([`CudaFrame`],
//! `crate::linux_surface`).
//!
//! Frame times are read as `ops/references.ts` reads them (the packets' times from the stream's start), and each frame
//! decoded is placed by its own time, so a decoder that drops or repeats a frame never shifts the ones after it.

use super::places::{Place, Places, Start};
use super::{Backend, Decoder, Error, Layout, Picture, Pool, Timing, YuvMatrix, err, timing_of};
use crate::yuv::Sampling;
use ffmpeg_sys_next as ff;
use std::ffi::{CStr, CString, c_int};
use std::os::unix::ffi::OsStringExt;
use std::path::Path;
use std::ptr;
#[cfg(target_os = "linux")]
use std::sync::Arc;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicUsize, Ordering};

/// Frames this far ahead of the next one are reached by decoding forward; farther, by seeking.
const AHEAD: usize = 48;
/// Frames no wider than this, as the stage's stills (ops/references.ts stillsArgs).
const WIDEST: u32 = 4096;
/// libswscale's bicubic scaler: a `#define` before FFmpeg 8, an `enum SwsFlags` member since, the same value in both.
const SWS_BICUBIC: c_int = 4;
/// Accurate rounding and chroma read at full resolution, as the ffmpeg process's scale filter asks (ffmpeg.rs).
const SWS_ACCURATE_RND: c_int = 0x40000;
const SWS_FULL_CHR_H_INT: c_int = 0x2000;
/// swscale's `SWS_CS_DEFAULT` (BT.601), for the RGB side of a conversion, where it is not used.
const SWS_CS_DEFAULT: c_int = 5;
/// NVDEC frames a clip leaves on the GPU at once ([`CudaFrame`]); past it they come down to memory. The renderer and the
/// reader ahead hold a few each: 8 at 4K is about 100 MB of video memory a clip.
#[cfg(target_os = "linux")]
const HELD: usize = 8;
/// The frames an NVDEC decoder keeps for itself, its references and its copies: 185 MiB for 4K H.264 and 382 MiB for 4K
/// HEVC in 10 bits, measured on an RTX 3060 Laptop, are 16 of either's (#2104).
#[cfg(target_os = "linux")]
const DECODERS_OWN: u64 = 16;

/// How a clip may decode: on the hardware device when it can, or only in software.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Hardware {
    Auto,
    Off,
}

pub struct Libav {
    pub hardware: Hardware,
}

impl Default for Libav {
    /// `MOGA_HWDEC=off` (or `none`, `0`) decodes in software only.
    fn default() -> Self {
        let off = std::env::var("MOGA_HWDEC")
            .is_ok_and(|v| matches!(v.to_ascii_lowercase().as_str(), "off" | "none" | "0" | "no"));
        Self {
            hardware: if off { Hardware::Off } else { Hardware::Auto },
        }
    }
}

/// A hardware device, set up once for the process.
struct Device {
    kind: ff::AVHWDeviceType,
    ctx: *mut ff::AVBufferRef,
}
// the device context is reference counted and made for use from any thread
unsafe impl Send for Device {}
unsafe impl Sync for Device {}

/// The process's hardware devices, best first: `MOGA_HWDEC=cuda` or `vaapi` names one; otherwise CUDA where NVIDIA's
/// driver is loaded, then VA-API on an Intel or AMD GPU ([`crate::linux_gpu::vaapi`]).
fn devices() -> &'static [Device] {
    static DEVICES: OnceLock<Vec<Device>> = OnceLock::new();
    DEVICES.get_or_init(|| {
        use ff::AVHWDeviceType::*;
        let named = std::env::var("MOGA_HWDEC")
            .unwrap_or_default()
            .to_ascii_lowercase();
        let order = match named.as_str() {
            "cuda" | "nvdec" => vec![AV_HWDEVICE_TYPE_CUDA],
            "vaapi" => vec![AV_HWDEVICE_TYPE_VAAPI],
            _ if crate::linux_gpu::nvidia() => {
                vec![AV_HWDEVICE_TYPE_CUDA, AV_HWDEVICE_TYPE_VAAPI]
            }
            _ => vec![AV_HWDEVICE_TYPE_VAAPI, AV_HWDEVICE_TYPE_CUDA],
        };
        // a device this machine has not got is no error to say
        let level = unsafe { ff::av_log_get_level() };
        unsafe { ff::av_log_set_level(ff::AV_LOG_QUIET) };
        let made: Vec<Device> = order
            .into_iter()
            .filter_map(|kind| {
                let node = match kind {
                    AV_HWDEVICE_TYPE_VAAPI => Some(
                        CString::new(crate::linux_gpu::vaapi()?.into_os_string().into_vec())
                            .ok()?,
                    ),
                    _ => None,
                };
                let mut ctx = ptr::null_mut();
                let made = unsafe {
                    ff::av_hwdevice_ctx_create(
                        &mut ctx,
                        kind,
                        node.as_ref().map_or(ptr::null(), |n| n.as_ptr()),
                        ptr::null_mut(),
                        0,
                    )
                };
                (made >= 0 && !ctx.is_null()).then_some(Device { kind, ctx })
            })
            .collect();
        unsafe { ff::av_log_set_level(level) };
        #[cfg(target_os = "linux")]
        if made.iter().any(|d| d.kind == AV_HWDEVICE_TYPE_CUDA) {
            let _ = std::thread::Builder::new()
                .name("moga-decoder-busy".into())
                .spawn(sample_nvdec);
        }
        made
    })
}

/// A clip's place on the hardware device ([`super::places`]), given back when its decoder goes.
type Session = super::places::Place;

/// Samples NVDEC's busy share once a second for [`super::places`]. Without NVML nothing is sampled and the places stay at
/// [`super::places::START`], the count before #1656; VA-API has no such counter.
#[cfg(target_os = "linux")]
fn sample_nvdec() {
    let Some(gpu) = super::nvml::gpu() else {
        return;
    };
    loop {
        std::thread::sleep(std::time::Duration::from_secs(1));
        if let Some(busy) = gpu.busy() {
            super::places::places().busy(busy);
        }
    }
}

fn averr(code: c_int) -> String {
    let mut buf = [0 as std::ffi::c_char; 128];
    unsafe { ff::av_strerror(code, buf.as_mut_ptr(), buf.len()) };
    unsafe { CStr::from_ptr(buf.as_ptr()) }
        .to_string_lossy()
        .into_owned()
}

fn name(s: *const std::ffi::c_char) -> Option<String> {
    (!s.is_null()).then(|| unsafe { CStr::from_ptr(s) }.to_string_lossy().into_owned())
}

/// The pixel format the codec decodes into on the device, chosen when the decoder asks (`get_format`).
unsafe extern "C" fn get_format(
    ctx: *mut ff::AVCodecContext,
    formats: *const ff::AVPixelFormat,
) -> ff::AVPixelFormat {
    unsafe {
        let wanted = (*ctx).opaque as usize as c_int;
        let mut f = formats;
        while *f != ff::AVPixelFormat::AV_PIX_FMT_NONE {
            if *f as c_int == wanted {
                return *f;
            }
            f = f.add(1);
        }
        // the device cannot take this stream: software
        ff::avcodec_default_get_format(ctx, formats)
    }
}

impl Backend for Libav {
    fn name(&self) -> &'static str {
        "libav"
    }

    fn open_clip(
        &self,
        path: &Path,
        colour: Option<crate::colour::Source>,
    ) -> Result<Box<dyn Decoder>, Error> {
        self.open_preroll(path, colour, Start::Asks)
    }

    fn places(&self) -> Option<&'static Places> {
        (self.hardware != Hardware::Off && !devices().is_empty()).then(super::places::places)
    }

    fn has_room(&self, clip: u64, software: bool) -> bool {
        !software
            && self.hardware != Hardware::Off
            && !devices().is_empty()
            && super::places::places().offer(clip)
            || super::places::software().offer(clip)
    }

    fn open_preroll(
        &self,
        path: &Path,
        colour: Option<crate::colour::Source>,
        start: Start,
    ) -> Result<Box<dyn Decoder>, Error> {
        // no hardware decoder takes ProRes or DNx, and craft's gives their planes as they are, where FFmpeg's libraries
        // take several times the cores and a conversion to RGB on the CPU
        if let Some(clip) = super::craft::open(path, colour) {
            return clip;
        }
        Clip::open(path, colour, self.hardware, start).map(|c| Box::new(c) as Box<dyn Decoder>)
    }
}

struct Clip {
    path: String,
    fmt: *mut ff::AVFormatContext,
    stream: c_int,
    /// the stream's time base (as a fraction, so times come out to the bit as ffprobe's), and its start in it
    tb: (f64, f64),
    start: i64,
    codec: *const ff::AVCodec,
    ctx: *mut ff::AVCodecContext,
    /// on a hardware device, with its pixel format there and its place among the sessions
    hw: Option<(ff::AVPixelFormat, Session)>,
    /// the video memory its decoder has or is to take
    #[cfg(target_os = "linux")]
    memory: Option<crate::memory::video::share::Held>,
    /// its place among the software decoders ([`super::places::software`]) while it decodes in software
    cpu: Option<super::places::Place>,
    packet: *mut ff::AVPacket,
    frame: *mut ff::AVFrame,
    soft: *mut ff::AVFrame,
    sws: *mut ff::SwsContext,
    timing: Timing,
    /// the size of a picture, as stored (before `turn`)
    size: (u32, u32),
    turn: u8,
    colour: crate::colour::Source,
    /// decoded as its planes (`Layout::Nv12`; 10-bit 4:2:0 and camera Log's as `Layout::Yuv`), or as RGBA
    planes: Option<Layout>,
    /// the frame the decoder puts out next, when it is decoding on from a known place
    next: Option<usize>,
    /// the demuxer reached its end and the decoder was asked to drain
    drained: bool,
    pool: Pool,
    /// set once the reader decoding it went ([`Decoder::cancel_with`])
    stop: super::Stop,
    /// its frames left on the GPU now ([`CudaFrame`])
    #[cfg(target_os = "linux")]
    held: Arc<AtomicUsize>,
}

// every pointer is owned by the clip and used from one thread at a time
unsafe impl Send for Clip {}

impl Drop for Clip {
    fn drop(&mut self) {
        unsafe {
            ff::sws_freeContext(self.sws);
            ff::av_frame_free(&mut self.frame);
            ff::av_frame_free(&mut self.soft);
            ff::av_packet_free(&mut self.packet);
            ff::avcodec_free_context(&mut self.ctx);
            ff::avformat_close_input(&mut self.fmt);
        }
    }
}

impl Clip {
    fn open(
        path: &Path,
        interpretation: Option<crate::colour::Source>,
        hardware: Hardware,
        start: Start,
    ) -> Result<Self, Error> {
        static QUIET: OnceLock<()> = OnceLock::new();
        QUIET.get_or_init(|| unsafe { ff::av_log_set_level(ff::AV_LOG_ERROR) });
        let shown = path.display().to_string();
        let c = CString::new(path.to_string_lossy().as_bytes())
            .map_err(|e| err(format!("{shown}: {e}")))?;
        let mut clip = Clip {
            path: shown.clone(),
            fmt: ptr::null_mut(),
            stream: -1,
            tb: (1.0, 1.0),
            start: 0,
            codec: ptr::null(),
            ctx: ptr::null_mut(),
            hw: None,
            #[cfg(target_os = "linux")]
            memory: None,
            cpu: None,
            packet: unsafe { ff::av_packet_alloc() },
            frame: unsafe { ff::av_frame_alloc() },
            soft: unsafe { ff::av_frame_alloc() },
            sws: ptr::null_mut(),
            timing: Timing::default(),
            size: (0, 0),
            turn: 0,
            colour: crate::colour::Source::default(),
            planes: None,
            next: None,
            drained: false,
            pool: Pool::default(),
            stop: super::Stop::default(),
            #[cfg(target_os = "linux")]
            held: Arc::default(),
        };
        unsafe {
            let r =
                ff::avformat_open_input(&mut clip.fmt, c.as_ptr(), ptr::null(), ptr::null_mut());
            if r < 0 {
                return Err(err(format!("{shown}: {}", averr(r))));
            }
            let r = ff::avformat_find_stream_info(clip.fmt, ptr::null_mut());
            if r < 0 {
                return Err(err(format!("{shown}: {}", averr(r))));
            }
            let mut codec: *const ff::AVCodec = ptr::null();
            let i = ff::av_find_best_stream(
                clip.fmt,
                ff::AVMediaType::AVMEDIA_TYPE_VIDEO,
                -1,
                -1,
                &mut codec,
                0,
            );
            if i < 0 || codec.is_null() {
                return Err(err(format!("{shown} has no video")));
            }
            clip.stream = i;
            clip.codec = codec;
            let st = *(*clip.fmt).streams.add(i as usize);
            let par = (*st).codecpar;
            let (w, h) = ((*par).width as u32, (*par).height as u32);
            if w == 0 || h == 0 {
                return Err(err(format!("{shown} has no video")));
            }
            clip.tb = (
                (*st).time_base.num as f64,
                (*st).time_base.den.max(1) as f64,
            );
            clip.start = if (*st).start_time == ff::AV_NOPTS_VALUE {
                0
            } else {
                (*st).start_time
            };
            // quarter turns clockwise, from the display matrix (ffprobe's rotation: counter-clockwise degrees)
            let side = ff::av_packet_side_data_get(
                (*par).coded_side_data,
                (*par).nb_coded_side_data,
                ff::AVPacketSideDataType::AV_PKT_DATA_DISPLAYMATRIX,
            );
            let rotation = if side.is_null() || (*side).size < 36 {
                0.0
            } else {
                let r = ff::av_display_rotation_get((*side).data as *const i32);
                if r.is_nan() { 0.0 } else { r }
            };
            clip.turn = ((-rotation / 90.0).round() as i64).rem_euclid(4) as u8;
            // no wider than the stage's stills, as shown (turned)
            let turned = clip.turn % 2 == 1;
            let (sw, sh) = if turned { (h, w) } else { (w, h) };
            let (sw, sh) = if sw > WIDEST {
                (
                    WIDEST,
                    ((sh as f64 * WIDEST as f64 / sw as f64 / 2.0).round() as u32) * 2,
                )
            } else {
                (sw, sh)
            };
            clip.size = if turned { (sh, sw) } else { (sw, sh) };
            let primaries = name(ff::av_color_primaries_name((*par).color_primaries));
            let transfer = name(ff::av_color_transfer_name((*par).color_trc));
            clip.colour =
                crate::colour::Source::from_ffmpeg(primaries.as_deref(), transfer.as_deref());
            // a PQ clip's own light, where its tone mapping into SDR starts: HDR10's MaxCLL, else its mastering
            // display's peak, as its index says them (the ffmpeg process also reads an HEVC stream's first SEI)
            let side = |kind| {
                ff::av_packet_side_data_get((*par).coded_side_data, (*par).nb_coded_side_data, kind)
            };
            let cll = side(ff::AVPacketSideDataType::AV_PKT_DATA_CONTENT_LIGHT_LEVEL);
            let cll = (!cll.is_null() && (*cll).size >= std::mem::size_of::<ContentLight>())
                .then(|| (*((*cll).data as *const ContentLight)).MaxCLL as f64);
            let md = side(ff::AVPacketSideDataType::AV_PKT_DATA_MASTERING_DISPLAY_METADATA);
            let mastering = (!md.is_null()
                && (*md).size >= std::mem::size_of::<MasteringDisplay>())
            .then(|| &*((*md).data as *const MasteringDisplay))
            .filter(|m| m.has_luminance != 0 && m.max_luminance.den != 0)
            .map(|m| m.max_luminance.num as f64 / m.max_luminance.den as f64);
            clip.colour = clip.colour.with_light(cll, mastering);
            // what a person said it was recorded in, over its tags
            clip.colour = interpretation.unwrap_or(clip.colour);
            // as the ffmpeg process: 8-bit 4:2:0 in limited range as NV12, its matrix as tagged, untagged BT.601
            let space = name(ff::av_color_space_name((*par).color_space));
            let matrix = match space.as_deref() {
                Some("bt709") => Some(YuvMatrix::Bt709),
                Some("smpte170m" | "bt470bg" | "unknown") | None => Some(YuvMatrix::Bt601),
                _ => None,
            };
            let pix = name(ff::av_get_pix_fmt_name(std::mem::transmute::<
                c_int,
                ff::AVPixelFormat,
            >((*par).format)));
            let range = name(ff::av_color_range_name((*par).color_range));
            let (cw, ch) = clip.size;
            let even = cw % 2 == 0 && ch % 2 == 0;
            let pix = pix.as_deref().unwrap_or("");
            clip.planes = if clip.colour.is_log() {
                // camera Log as its planes, in all their bits and its own range (swscale keeps it, from Y′CbCr to
                // Y′CbCr), which the renderer reads as code values (yuv::Planes::reading)
                Some(Layout::Yuv(super::log_planes(
                    pix,
                    even,
                    space.as_deref(),
                    range.as_deref() == Some("pc"),
                )))
            } else if matches!(pix, "yuv420p10le" | "p010le")
                && range.as_deref() != Some("pc")
                && even
            {
                // P010, the device's own for 10 bits: turned into RGB on the GPU, where swscale took 40 ms a 4K frame
                let matrix = match space.as_deref() {
                    Some("bt2020nc" | "bt2020c") => Some(YuvMatrix::Bt2020),
                    _ => matrix,
                };
                matrix.map(|matrix| {
                    Layout::Yuv(crate::yuv::Packed {
                        planes: crate::yuv::Planes {
                            matrix,
                            sixteen: true,
                            full_range: false,
                            chroma: sited(&*par),
                            codes: false,
                        },
                        sampling: Sampling::S420,
                        alpha: false,
                    })
                })
            } else {
                matrix
                    .filter(|_| {
                        clip.colour.is_srgb()
                            && matches!(pix, "yuv420p" | "nv12")
                            && range.as_deref() != Some("pc")
                            && even
                    })
                    .map(Layout::Nv12)
            };
            // read once per file (#1542)
            let path = std::path::PathBuf::from(&clip.path);
            let timing = super::scanned("libav", &path, || clip.scan())?;
            clip.timing = timing;
            // what the devices put out: 4:2:0, in 8 bits or in 10
            let device = clip.planes.is_some()
                && matches!(pix, "yuv420p" | "nv12" | "yuv420p10le" | "p010le");
            let software = matches!(start, Start::Software);
            let place = match start {
                Start::With(place) => Some(place),
                Start::Asks | Start::Software => None,
            };
            let hw = hardware == Hardware::Auto && device && !software;
            clip.open_decoder(hw, place)?;
        }
        Ok(clip)
    }

    /// Each frame's time and duration from the stream's start, read from its packets without decoding them.
    unsafe fn scan(&mut self) -> Result<Timing, Error> {
        let mut samples = vec![];
        unsafe {
            while ff::av_read_frame(self.fmt, self.packet) >= 0 {
                let p = &*self.packet;
                if p.stream_index == self.stream && p.pts != ff::AV_NOPTS_VALUE {
                    samples.push((self.seconds(p.pts - self.start), self.seconds(p.duration)));
                }
                ff::av_packet_unref(self.packet);
            }
            ff::av_seek_frame(
                self.fmt,
                self.stream,
                self.start,
                ff::AVSEEK_FLAG_BACKWARD as c_int,
            );
        }
        if samples.is_empty() {
            return Err(err(format!("{} has no video frames", self.path)));
        }
        Ok(timing_of(samples))
    }

    /// A decoder for the stream: on the first hardware device that takes its codec when `hw`, else in software.
    unsafe fn open_decoder(&mut self, hw: bool, place: Option<Place>) -> Result<(), Error> {
        unsafe {
            ff::avcodec_free_context(&mut self.ctx);
            self.hw = None;
            #[cfg(target_os = "linux")]
            {
                self.memory = None;
            }
            self.ctx = ff::avcodec_alloc_context3(self.codec);
            let st = *(*self.fmt).streams.add(self.stream as usize);
            let r = ff::avcodec_parameters_to_context(self.ctx, (*st).codecpar);
            if r < 0 {
                return Err(err(format!("{}: {}", self.path, averr(r))));
            }
            (*self.ctx).pkt_timebase = (*st).time_base;
            let device = if hw { self.device(place) } else { None };
            match device {
                Some((device, format, session)) => {
                    (*self.ctx).hw_device_ctx = ff::av_buffer_ref(device);
                    (*self.ctx).opaque = format as c_int as usize as *mut std::ffi::c_void;
                    (*self.ctx).get_format = Some(get_format);
                    self.hw = Some((format, session));
                    self.cpu = None;
                }
                None => {
                    self.cpu = Some(super::places::software().hold());
                    // threads enough to keep up, leaving the rest to the encoder and the other clips; started from the
                    // clip's own decoding thread, they take its priority, below the drawing (`cpu`)
                    (*self.ctx).thread_count = super::cpu::threads() as c_int;
                    (*self.ctx).thread_type = (ff::FF_THREAD_FRAME | ff::FF_THREAD_SLICE) as c_int;
                }
            }
            let r = ff::avcodec_open2(self.ctx, self.codec, ptr::null_mut());
            if r < 0 {
                if self.hw.is_some() {
                    return self.open_decoder(false, None);
                }
                return Err(err(format!("{}: {}", self.path, averr(r))));
            }
            self.next = None;
            self.drained = false;
        }
        Ok(())
    }

    /// The first device that decodes this codec, its pixel format there, and a place among the sessions.
    unsafe fn device(
        &mut self,
        mut place: Option<Place>,
    ) -> Option<(*mut ff::AVBufferRef, ff::AVPixelFormat, Session)> {
        for d in devices() {
            let mut i = 0;
            loop {
                let config = unsafe { ff::avcodec_get_hw_config(self.codec, i) };
                if config.is_null() {
                    break;
                }
                let c = unsafe { &*config };
                if c.device_type == d.kind
                    && c.methods & ff::AV_CODEC_HW_CONFIG_METHOD_HW_DEVICE_CTX as c_int != 0
                {
                    let place = place.take().or_else(|| super::places::places().take(0))?;
                    #[cfg(target_os = "linux")]
                    if d.kind == ff::AVHWDeviceType::AV_HWDEVICE_TYPE_CUDA {
                        // an eighth stays free, as beside the textures kept (memory/video.rs): decoders up to the brim leave
                        // the renderer nothing to draw the next frame into
                        let memory = || {
                            let (used, all) = super::nvml::gpu()?.memory()?;
                            Some((used, all - all / crate::memory::HEADROOM))
                        };
                        let bytes = unsafe { self.on_nvdec() };
                        // Vulkan's figure of this process leaves out what NVDEC holds
                        self.memory = Some(crate::memory::video::share::ask(bytes, false, memory)?);
                    }
                    return Some((d.ctx, c.pix_fmt, place));
                }
                i += 1;
            }
        }
        None
    }

    /// The video memory the clip takes on NVDEC: its decoder's frames, and those it leaves there for the renderer.
    #[cfg(target_os = "linux")]
    unsafe fn on_nvdec(&self) -> u64 {
        // SAFETY: the stream found when the clip was opened, whose parameters live as long as its demuxer
        let par = unsafe { &*(**(*self.fmt).streams.add(self.stream as usize)).codecpar };
        let eight = matches!(self.planes, Some(Layout::Nv12(_)));
        let frame = par.width as u64 * par.height as u64 * 3 / 2 * if eight { 1 } else { 2 };
        frame * (DECODERS_OWN + if eight { HELD as u64 } else { 0 })
    }

    /// The decoder's frames from the key frame at or before frame `index`.
    unsafe fn seek(&mut self, index: usize) -> Result<(), Error> {
        let t = self.timing.times[index];
        let ts = self.start + self.ticks(t);
        unsafe {
            let r = ff::av_seek_frame(self.fmt, self.stream, ts, ff::AVSEEK_FLAG_BACKWARD as c_int);
            if r < 0 {
                return Err(err(format!(
                    "{}: seek to frame {index}: {}",
                    self.path,
                    averr(r)
                )));
            }
            ff::avcodec_flush_buffers(self.ctx);
        }
        self.next = None;
        self.drained = false;
        Ok(())
    }

    /// The next frame out of the decoder, into `self.frame`, with its index.
    unsafe fn receive(&mut self) -> Result<usize, Error> {
        unsafe {
            loop {
                let r = ff::avcodec_receive_frame(self.ctx, self.frame);
                if r >= 0 {
                    let f = &*self.frame;
                    let pts = if f.best_effort_timestamp != ff::AV_NOPTS_VALUE {
                        f.best_effort_timestamp
                    } else {
                        f.pts
                    };
                    let at = self.seconds(pts - self.start);
                    return Ok(index_of(&self.timing.times, at));
                }
                if r == ff::AVERROR_EOF {
                    return Err(err(format!("{}: the clip ended", self.path)));
                }
                if r != ff::AVERROR(ff::EAGAIN) {
                    return Err(err(format!("{}: {}", self.path, averr(r))));
                }
                if self.drained {
                    return Err(err(format!("{}: the clip ended", self.path)));
                }
                // more input: the stream's next packet, or none at its end to drain the decoder
                loop {
                    let r = ff::av_read_frame(self.fmt, self.packet);
                    if r < 0 {
                        ff::avcodec_send_packet(self.ctx, ptr::null());
                        self.drained = true;
                        break;
                    }
                    if (*self.packet).stream_index != self.stream {
                        ff::av_packet_unref(self.packet);
                        continue;
                    }
                    let s = ff::avcodec_send_packet(self.ctx, self.packet);
                    ff::av_packet_unref(self.packet);
                    if s < 0 && s != ff::AVERROR(ff::EAGAIN) && s != ff::AVERROR_INVALIDDATA {
                        return Err(err(format!("{}: {}", self.path, averr(s))));
                    }
                    break;
                }
            }
        }
    }

    /// Frame `index` decoded into `self.frame`, from where the decoder is or after a seek.
    unsafe fn decode(&mut self, index: usize) -> Result<(), Error> {
        let near = self.next.is_some_and(|n| index >= n && index - n <= AHEAD);
        if !near {
            unsafe { self.seek(index)? };
        }
        let mut retried = false;
        loop {
            self.stop.check()?;
            let got = unsafe { self.receive() };
            let got = match got {
                Ok(i) => i,
                // the clip ended before the frame (a last frame without a packet of its own): the last one there was
                Err(e) if self.drained && self.next.is_some() => {
                    let _ = e;
                    return Err(err(format!(
                        "{}: frame {index}: the clip ended before it",
                        self.path
                    )));
                }
                Err(e) => return Err(e),
            };
            if got >= index {
                // a seek that landed past the frame (a key frame placed late): once more, from a second before
                if got > index && self.next.is_none() && !retried && index > 0 {
                    retried = true;
                    let t = (self.timing.times[index] - 1.0).max(0.0);
                    let ts = self.start + self.ticks(t);
                    unsafe {
                        ff::av_seek_frame(
                            self.fmt,
                            self.stream,
                            ts,
                            ff::AVSEEK_FLAG_BACKWARD as c_int,
                        );
                        ff::avcodec_flush_buffers(self.ctx);
                    }
                    self.drained = false;
                    continue;
                }
                self.next = Some(got + 1);
                return Ok(());
            }
            self.next = Some(got + 1);
        }
    }

    /// Whether `self.frame` came out of the decoder the clip opened: false when the device did not take the stream after
    /// all (a profile or size it lacks) and libavcodec went on in software, on one thread.
    unsafe fn on_device(&self) -> bool {
        self.hw
            .as_ref()
            .is_none_or(|(f, _)| unsafe { (*self.frame).format } == *f as c_int)
    }

    /// `self.frame` as a picture in the clip's layout and size.
    unsafe fn picture(&mut self) -> Result<Picture, Error> {
        #[cfg(target_os = "linux")]
        if let Some(memory) = &self.memory {
            memory.made();
        }
        #[cfg(target_os = "linux")]
        if let Some(p) = self.on_gpu() {
            return Ok(p);
        }
        unsafe {
            // a hardware frame comes down to memory first (NV12 for 8-bit 4:2:0, P010 for 10-bit)
            let src = if self
                .hw
                .as_ref()
                .is_some_and(|(f, _)| (*self.frame).format == *f as c_int)
            {
                ff::av_frame_unref(self.soft);
                let r = ff::av_hwframe_transfer_data(self.soft, self.frame, 0);
                if r < 0 {
                    return Err(err(format!("{}: download: {}", self.path, averr(r))));
                }
                self.soft
            } else {
                self.frame
            };
            let (w, h) = self.size;
            let layout = self.layout();
            let f = &*src;
            let same = f.width as u32 == w && f.height as u32 == h;
            let format = f.format;
            // a frame decoded without an alpha plane (any but ProRes 4444, VP9 or HEVC with alpha) is opaque
            let desc =
                ff::av_pix_fmt_desc_get(std::mem::transmute::<c_int, ff::AVPixelFormat>(format));
            let opaque = !desc.is_null() && (*desc).flags & ff::AV_PIX_FMT_FLAG_ALPHA as u64 == 0;
            let deep = matches!(layout, Layout::Yuv(p) if p.planes.sixteen && p.sampling == Sampling::S420);
            // the decoder's row of plane `i`
            let line = |i: usize, y: usize, n: usize| {
                std::slice::from_raw_parts(f.data[i].add(y * f.linesize[i] as usize), n)
            };
            // straight into the buffer the renderer copies from, when it does (`staging::pack`)
            let mut p = if same
                && matches!(layout, Layout::Nv12(_))
                && format == ff::AVPixelFormat::AV_PIX_FMT_NV12 as c_int
            {
                super::staging::pack(w, h, layout, opaque, &self.pool, |plane, y, row| {
                    row.copy_from_slice(line(plane, y, row.len()))
                })
            } else if same
                && matches!(layout, Layout::Nv12(_))
                && format == ff::AVPixelFormat::AV_PIX_FMT_YUV420P as c_int
            {
                super::staging::pack(w, h, layout, opaque, &self.pool, |plane, y, row| {
                    if plane == 0 {
                        row.copy_from_slice(line(0, y, row.len()));
                        return;
                    }
                    let cw = row.len() / 2;
                    for ((o, &u), &v) in row
                        .as_chunks_mut::<2>()
                        .0
                        .iter_mut()
                        .zip(line(1, y, cw))
                        .zip(line(2, y, cw))
                    {
                        *o = [u, v];
                    }
                })
            } else if same
                && deep
                && matches!(
                    format,
                    f if f == ff::AVPixelFormat::AV_PIX_FMT_P010LE as c_int
                        || f == ff::AVPixelFormat::AV_PIX_FMT_P016LE as c_int
                )
            {
                super::staging::pack(w, h, layout, opaque, &self.pool, |plane, y, row| {
                    row.copy_from_slice(line(plane, y, row.len()))
                })
            } else if same && deep && format == ff::AVPixelFormat::AV_PIX_FMT_YUV420P10LE as c_int {
                // each value into the top bits, as P010 has it
                let up = |s: &[u8; 2]| (u16::from_le_bytes(*s) << 6).to_le_bytes();
                super::staging::pack(w, h, layout, opaque, &self.pool, |plane, y, row| {
                    let samples = row.as_chunks_mut::<2>().0;
                    if plane == 0 {
                        let l = line(0, y, samples.len() * 2);
                        for (o, l) in samples.iter_mut().zip(l.as_chunks::<2>().0) {
                            *o = up(l);
                        }
                        return;
                    }
                    let n = samples.len();
                    let (u, v) = (line(1, y, n), line(2, y, n));
                    let uv = u.as_chunks::<2>().0.iter().zip(v.as_chunks::<2>().0);
                    for (o, (u, v)) in samples.as_chunks_mut::<2>().0.iter_mut().zip(uv) {
                        *o = [up(u), up(v)];
                    }
                })
            } else {
                let mut buf = self.pool.take(layout.bytes(w, h));
                self.scale(src, &mut buf)?;
                let mut p = Picture::new(w, h, layout, buf, self.turn);
                p.opaque = opaque;
                p.pool = Some(self.pool.clone());
                p
            };
            p.turn = self.turn;
            p.colour = self.colour;
            Ok(p)
        }
    }

    /// `self.frame` left where NVDEC decoded it, for the renderer to copy on the GPU (`crate::linux_surface`): an 8-bit
    /// 4:2:0 frame of the clip's size, while a renderer takes them and the clip holds fewer than [`HELD`]. None for any
    /// other frame, which comes down to memory.
    #[cfg(target_os = "linux")]
    fn on_gpu(&mut self) -> Option<Picture> {
        let (w, h) = self.size;
        let layout = self.layout();
        // SAFETY: the frame is the decoder's last, alive until the next receive
        let f = unsafe { &*self.frame };
        if !crate::linux_surface::sharing()
            || f.format != ff::AVPixelFormat::AV_PIX_FMT_CUDA as c_int
            || !matches!(layout, Layout::Nv12(_))
            || (f.width as u32, f.height as u32) != (w, h)
            || w % 2 + h % 2 != 0
            || f.hw_frames_ctx.is_null()
        {
            return None;
        }
        // SAFETY: a hardware frame's `hw_frames_ctx` holds an AVHWFramesContext
        let frames = unsafe { &*((*f.hw_frames_ctx).data as *const ff::AVHWFramesContext) };
        if frames.sw_format != ff::AVPixelFormat::AV_PIX_FMT_NV12 {
            return None;
        }
        let held = Held::take(&self.held)?;
        // SAFETY: a new reference to the same CUDA buffers, freed by the CudaFrame
        let frame = unsafe { ff::av_frame_clone(self.frame) };
        if frame.is_null() {
            return None;
        }
        let mut p = Picture::new(w, h, layout, Vec::new(), self.turn);
        p.cuda = Some(Arc::new(CudaFrame { frame, _held: held }));
        p.opaque = true;
        p.colour = self.colour;
        Some(p)
    }

    /// Any other frame through swscale, into the layout at the clip's size (bicubic, as the ffmpeg process scaled).
    unsafe fn scale(&mut self, src: *mut ff::AVFrame, buf: &mut [u8]) -> Result<(), Error> {
        let (w, h) = self.size;
        let layout = self.layout();
        let (out, planes): (ff::AVPixelFormat, usize) = match layout {
            Layout::Nv12(_) => (ff::AVPixelFormat::AV_PIX_FMT_NV12, 2),
            Layout::Yuv(p) => match (p.sampling, p.planes.sixteen) {
                (Sampling::S420, true) => (ff::AVPixelFormat::AV_PIX_FMT_P016LE, 2),
                (Sampling::S422, true) => (ff::AVPixelFormat::AV_PIX_FMT_P216LE, 2),
                (Sampling::S444, true) => (ff::AVPixelFormat::AV_PIX_FMT_P416LE, 2),
                (Sampling::S420, false) => (ff::AVPixelFormat::AV_PIX_FMT_NV12, 2),
                (Sampling::S422, false) => (ff::AVPixelFormat::AV_PIX_FMT_NV16, 2),
                (Sampling::S444, false) => (ff::AVPixelFormat::AV_PIX_FMT_NV24, 2),
            },
            Layout::Rgba16 => (ff::AVPixelFormat::AV_PIX_FMT_RGBA64LE, 1),
            _ => (ff::AVPixelFormat::AV_PIX_FMT_RGBA, 1),
        };
        unsafe {
            let f = &*src;
            self.sws = ff::sws_getCachedContext(
                self.sws,
                f.width,
                f.height,
                std::mem::transmute::<c_int, ff::AVPixelFormat>(f.format),
                w as c_int,
                h as c_int,
                out,
                SWS_BICUBIC | SWS_ACCURATE_RND | SWS_FULL_CHR_H_INT,
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null(),
            );
            if self.sws.is_null() {
                return Err(err(format!(
                    "{}: no conversion from its pixel format",
                    self.path
                )));
            }
            if planes == 1 {
                // by the frame's own matrix and range, as the ffmpeg process's scale filter reads them (swscale's
                // own default is limited-range BT.601, which shifts BT.709 and BT.2020 colours); untagged stays BT.601
                let full = f.color_range == ff::AVColorRange::AVCOL_RANGE_JPEG;
                ff::sws_setColorspaceDetails(
                    self.sws,
                    ff::sws_getCoefficients(f.colorspace as c_int),
                    full as c_int,
                    ff::sws_getCoefficients(SWS_CS_DEFAULT),
                    1,
                    0,
                    1 << 16,
                    1 << 16,
                );
            }
            let bpp = layout.bytes_per_pixel() as usize;
            let luma = (w * h) as usize * bpp;
            let mut dst = [ptr::null_mut::<u8>(); 4];
            let mut stride = [0 as c_int; 4];
            dst[0] = buf.as_mut_ptr();
            stride[0] = (w as usize * bpp) as c_int;
            if planes == 2 {
                // Cb and Cr interleaved, at the chroma plane's width
                let cw = layout
                    .yuv()
                    .map_or(w.div_ceil(2), |p| p.sampling.chroma(w, h).0);
                dst[1] = buf.as_mut_ptr().add(luma);
                stride[1] = (cw as usize * 2 * bpp) as c_int;
            }
            let r = ff::sws_scale(
                self.sws,
                f.data.as_ptr() as *const *const u8,
                f.linesize.as_ptr(),
                0,
                f.height,
                dst.as_ptr(),
                stride.as_ptr(),
            );
            if r <= 0 {
                return Err(err(format!("{}: conversion failed", self.path)));
            }
        }
        Ok(())
    }

    /// Ticks of the stream's time base in seconds, as ffprobe's numbers turn into them (`ffmpeg::Ffmpeg`).
    fn seconds(&self, ticks: i64) -> f64 {
        ticks as f64 * self.tb.0 / self.tb.1
    }

    fn ticks(&self, seconds: f64) -> i64 {
        (seconds * self.tb.1 / self.tb.0).round() as i64
    }

    fn layout(&self) -> Layout {
        if let Some(l) = self.planes {
            l
        } else if self.colour.is_srgb() {
            Layout::Rgba8
        } else {
            Layout::Rgba16
        }
    }
}

/// Where a 4:2:0 stream's chroma lies, for the renderer to spread it (`yuv::Chroma::Bicubic`): as tagged; untagged
/// H.264 and HEVC on a row's first pixel, as their standards default, any other codec's between the pixels.
fn sited(par: &ff::AVCodecParameters) -> crate::yuv::Chroma {
    use ff::AVChromaLocation::*;
    let (left, top) = match par.chroma_location {
        AVCHROMA_LOC_LEFT => (true, false),
        AVCHROMA_LOC_TOPLEFT => (true, true),
        AVCHROMA_LOC_TOP => (false, true),
        AVCHROMA_LOC_UNSPECIFIED => (
            matches!(
                par.codec_id,
                ff::AVCodecID::AV_CODEC_ID_H264 | ff::AVCodecID::AV_CODEC_ID_HEVC
            ),
            false,
        ),
        _ => (false, false),
    };
    crate::yuv::Chroma::Bicubic { left, top }
}

/// `rows` rows of `width` bytes from a plane at `stride`, packed.
unsafe fn copy_plane(src: *const u8, stride: c_int, width: usize, rows: usize, out: &mut [u8]) {
    for y in 0..rows {
        let row = unsafe { std::slice::from_raw_parts(src.add(y * stride as usize), width) };
        out[y * width..(y + 1) * width].copy_from_slice(row);
    }
}

/// libavutil's `AVContentLightMetadata` (mastering_display_metadata.h), which FFmpeg's bindings leave out.
#[repr(C)]
#[allow(non_snake_case)]
struct ContentLight {
    MaxCLL: std::ffi::c_uint,
    MaxFALL: std::ffi::c_uint,
}

/// libavutil's `AVMasteringDisplayMetadata` (mastering_display_metadata.h), which FFmpeg's bindings leave out.
#[repr(C)]
struct MasteringDisplay {
    display_primaries: [[ff::AVRational; 2]; 3],
    white_point: [ff::AVRational; 2],
    min_luminance: ff::AVRational,
    max_luminance: ff::AVRational,
    has_primaries: c_int,
    has_luminance: c_int,
}

/// An NVDEC frame left in CUDA memory, as NV12 (Y′ rows, then CbCr rows, each at its own pitch), held until the picture
/// goes. libav's NVDEC hands out a copy of its decoder surface by default (`AV_HWACCEL_FLAG_UNSAFE_OUTPUT` unset), from
/// a pool that grows, so a frame held never starves the decoder.
#[cfg(target_os = "linux")]
pub struct CudaFrame {
    frame: *mut ff::AVFrame,
    _held: Held,
}

// the frame is only read, and its buffers are reference counted for use from any thread
#[cfg(target_os = "linux")]
unsafe impl Send for CudaFrame {}
#[cfg(target_os = "linux")]
unsafe impl Sync for CudaFrame {}

#[cfg(target_os = "linux")]
impl Drop for CudaFrame {
    fn drop(&mut self) {
        unsafe { ff::av_frame_free(&mut self.frame) };
    }
}

/// libavutil's `AVCUDADeviceContext` (hwcontext_cuda.h), which FFmpeg's bindings leave out: the device's CUDA context
/// and the stream its frames are written on.
#[repr(C)]
#[cfg(target_os = "linux")]
struct CudaDevice {
    ctx: *mut std::ffi::c_void,
    stream: *mut std::ffi::c_void,
}

#[cfg(target_os = "linux")]
impl CudaFrame {
    /// The CUDA context its memory is in, and the stream NVDEC wrote it on (a copy queued there follows the write).
    pub fn context(&self) -> (*mut std::ffi::c_void, *mut std::ffi::c_void) {
        // SAFETY: a CUDA frame's frames context is on a CUDA device, whose hwctx is an AVCUDADeviceContext
        unsafe {
            let frames = &*((*(*self.frame).hw_frames_ctx).data as *const ff::AVHWFramesContext);
            let device = &*((*frames.device_ctx).hwctx as *const CudaDevice);
            (device.ctx, device.stream)
        }
    }

    /// Its two planes in CUDA memory: Y′, then CbCr, each as its address and the bytes from one row to the next.
    pub fn planes(&self) -> [(u64, usize); 2] {
        let f = unsafe { &*self.frame };
        [0, 1].map(|i| (f.data[i] as u64, f.linesize[i] as usize))
    }

    /// Its rows, packed as `Layout::Nv12` lays them out (`w`×`h`, both even): downloaded, for a reader off the GPU.
    pub fn packed(&self, w: u32, h: u32) -> Vec<u8> {
        let (w, h) = (w as usize, h as usize);
        let mut out = vec![0; w * h * 3 / 2];
        unsafe {
            let mut soft = ff::av_frame_alloc();
            if ff::av_hwframe_transfer_data(soft, self.frame, 0) >= 0 {
                let s = &*soft;
                copy_plane(s.data[0], s.linesize[0], w, h, &mut out);
                copy_plane(s.data[1], s.linesize[1], w, h / 2, &mut out[w * h..]);
            }
            ff::av_frame_free(&mut soft);
        }
        out
    }
}

/// A place among a clip's frames left on the GPU ([`HELD`]), given back when the frame goes.
#[cfg(target_os = "linux")]
struct Held(Arc<AtomicUsize>);

#[cfg(target_os = "linux")]
impl Held {
    fn take(count: &Arc<AtomicUsize>) -> Option<Self> {
        count
            .try_update(Ordering::AcqRel, Ordering::Acquire, |n| {
                (n < HELD).then_some(n + 1)
            })
            .ok()
            .map(|_| Held(count.clone()))
    }
}

#[cfg(target_os = "linux")]
impl Drop for Held {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

/// The frame whose time is nearest `at`.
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

impl Decoder for Clip {
    fn timing(&self) -> &Timing {
        &self.timing
    }

    fn frame_bytes(&self) -> u64 {
        self.layout().bytes(self.size.0, self.size.1) as u64
    }

    fn backend(&self) -> Option<&'static str> {
        Some(if self.hw.is_some() {
            "libav-hw"
        } else {
            "libav"
        })
    }

    fn on_engine(&self) -> bool {
        self.hw.is_some()
    }

    fn gives_up_on_jumps(&self) -> bool {
        self.hw.is_none()
    }

    fn cancel_with(&mut self, stop: std::sync::Arc<std::sync::atomic::AtomicBool>) {
        self.stop.set(stop);
    }

    fn frame(&mut self, index: usize) -> Result<Picture, Error> {
        let index = index.min(self.timing.times.len() - 1);
        let got = unsafe {
            self.decode(index).and_then(|_| {
                if self.on_device() {
                    self.picture()
                } else {
                    Err(err(format!("{}: not on the device", self.path)))
                }
            })
        };
        match got {
            Ok(p) => Ok(p),
            // a hardware decoder that failed mid-stream: this clip decodes in software from here on. One given up has
            // not failed.
            Err(e) if self.hw.is_some() && !e.cancelled() => {
                unsafe { self.open_decoder(false, None)? };
                unsafe { self.decode(index)? };
                unsafe { self.picture() }
            }
            Err(e) => Err(e),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The tests here one at a time: they count the hardware sessions open.
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn sample(name: &str) -> std::path::PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../examples/sample/media")
            .join(name)
    }

    /// The same frames as the ffmpeg process gives, forward, back and far ahead, in software and on the device.
    #[test]
    fn frames_match_the_ffmpeg_process() {
        let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        let path = sample("app.webm");
        let mut reference = super::super::ffmpeg::Ffmpeg::default()
            .open_clip(&path, None)
            .unwrap();
        for hardware in [Hardware::Off, Hardware::Auto] {
            let mut clip = Libav { hardware }.open_clip(&path, None).unwrap();
            assert_eq!(clip.timing().times, reference.timing().times);
            for i in [0, 1, 2, 30, 5, 89, 31, 0] {
                let a = clip.frame(i).unwrap();
                let b = reference.frame(i).unwrap();
                assert_eq!(
                    (a.width, a.height, a.layout),
                    (b.width, b.height, b.layout),
                    "frame {i}"
                );
                let (pa, pb) = (a.packed(), b.packed());
                let psnr = psnr(&pa, &pb);
                // software: the same decoder; hardware: the same frame within a rounding
                assert!(psnr > 40.0, "{hardware:?} frame {i}: {psnr:.1} dB");
            }
        }
    }

    /// ProRes keeps its planes: decoded by craft's decoder, not turned into RGB on the CPU (#3233).
    #[test]
    fn a_prores_clip_keeps_its_planes() {
        let path = std::env::temp_dir().join(format!("moga-libav-{}.mov", std::process::id()));
        let made = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
            .args(["testsrc2=s=128x64:r=25:d=0.2", "-c:v", "prores_ks"])
            .arg(&path)
            .status();
        assert!(made.unwrap().success());
        for start in [Start::Asks, Start::Software] {
            let clip = Libav::default().open_preroll(&path, None, start);
            let picture = clip.unwrap().frame(3).unwrap();
            assert!(
                matches!(picture.layout, Layout::Yuv(_)),
                "{:?}",
                picture.layout
            );
        }
        std::fs::remove_file(&path).unwrap();
    }

    /// Forty random seeks on three clips open at once each land on the frame asked for (the frame decoded for it
    /// looks most like that one of the ffmpeg process's stills), and no hardware session is left behind.
    #[test]
    fn a_monkey_seeking_three_clips_at_once_sees_the_right_frames() {
        let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        let mut seed = 0x9e3779b97f4a7c15u64;
        let mut r = |n: usize| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            (seed % n as u64) as usize
        };
        let names = ["app.webm", "studio-take.webm", "app.webm"];
        let mut clips: Vec<_> = names
            .iter()
            .map(|n| Libav::default().open_clip(&sample(n), None).unwrap())
            .collect();
        let mut refs: Vec<_> = names
            .iter()
            .map(|n| {
                super::super::ffmpeg::Ffmpeg::default()
                    .open_clip(&sample(n), None)
                    .unwrap()
            })
            .collect();
        for _ in 0..40 {
            let c = r(3);
            let n = clips[c].timing().times.len();
            let i = r(n);
            let got = clips[c].frame(i).unwrap();
            let want = refs[c].frame(i).unwrap();
            let own = psnr(&got.packed(), &want.packed());
            for j in [i.saturating_sub(1), (i + 1).min(n - 1)] {
                if j == i {
                    continue;
                }
                let other = refs[c].frame(j).unwrap();
                // a frame the same as its neighbour (a still screen) matches either
                let same = psnr(&want.packed(), &other.packed()) > 60.0;
                assert!(
                    same || own >= psnr(&got.packed(), &other.packed()),
                    "clip {c} frame {i} looks like {j}"
                );
            }
            assert!(own > 40.0, "clip {c} frame {i}: {own:.1} dB");
        }
        drop(clips);
        assert_eq!(super::super::places::places().held(), 0);
    }

    /// Where this machine has a hardware device, an 8-bit H.264 clip really decodes on it, the same pictures as in
    /// software, forward and after seeks; where it has none, the clip decodes in software and says so.
    #[test]
    fn an_h264_clip_decodes_on_the_hardware_device_where_there_is_one() {
        let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        let dir = std::env::temp_dir().join(format!("moga-libav-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("h264.mp4");
        let made = std::process::Command::new("ffmpeg")
            .args([
                "-v",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=s=1280x720:r=30:d=4",
            ])
            .args([
                "-c:v",
                "h264", // whichever encoder this ffmpeg has
                "-g",
                "30",
                "-pix_fmt",
                "yuv420p",
                "-colorspace",
                "bt709",
            ])
            .arg(&path)
            .status()
            .expect("ffmpeg makes the test clip");
        assert!(made.success());
        let mut hw = Libav {
            hardware: Hardware::Auto,
        }
        .open_clip(&path, None)
        .unwrap();
        let mut sw = Libav {
            hardware: Hardware::Off,
        }
        .open_clip(&path, None)
        .unwrap();
        assert_eq!(sw.backend(), Some("libav"));
        let on_device = !devices().is_empty();
        assert_eq!(
            hw.backend(),
            Some(if on_device { "libav-hw" } else { "libav" })
        );
        for i in [0, 1, 2, 75, 20, 119, 0] {
            let (a, b) = (hw.frame(i).unwrap(), sw.frame(i).unwrap());
            let db = psnr(&a.packed(), &b.packed());
            assert!(db > 35.0, "frame {i}: {db:.1} dB");
        }
        // still on the device after the seeks
        assert_eq!(
            hw.backend(),
            Some(if on_device { "libav-hw" } else { "libav" })
        );
        drop(hw);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A 10-bit 4:2:0 clip comes as the values its stream holds, in the top bits of 16, from either decoder: what the
    /// ffmpeg process decodes, to the bit.
    #[test]
    fn a_ten_bit_clip_keeps_its_values_on_the_device_and_off_it() {
        let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        let dir = std::env::temp_dir().join(format!("moga-libav10-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("ten.webm");
        let how = "-v error -y -f lavfi -i testsrc2=s=640x360:r=30:d=1,format=yuv420p10le,setparams=range=tv:color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc -c:v libvpx-vp9 \
                   -cpu-used 8 -g 10";
        let made = std::process::Command::new("ffmpeg")
            .args(how.split_whitespace())
            .arg(&path)
            .status()
            .expect("ffmpeg makes the test clip");
        assert!(made.success());
        let whole = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-i"])
            .arg(&path)
            .args(["-f", "rawvideo", "-pix_fmt", "yuv420p10le", "-"])
            .output()
            .unwrap()
            .stdout;
        let (w, h) = (640usize, 360usize);
        let frame = w * h * 3;
        assert_eq!(whole.len(), 30 * frame);
        let value = |b: &[u8], i: usize| u16::from_le_bytes([b[2 * i], b[2 * i + 1]]);
        for hardware in [Hardware::Off, Hardware::Auto] {
            let mut clip = Libav { hardware }.open_clip(&path, None).unwrap();
            for i in [0, 1, 17, 4, 29] {
                let p = clip.frame(i).unwrap();
                let Layout::Yuv(packed) = p.layout else {
                    panic!("{:?}", p.layout);
                };
                assert_eq!(packed.planes.matrix, YuvMatrix::Bt2020);
                assert!(p.opaque && !p.colour.is_srgb());
                let (got, want) = (p.packed(), &whole[i * frame..][..frame]);
                let quarter = w * h / 4;
                for at in 0..w * h {
                    assert_eq!(value(&got, at), value(want, at) << 6, "frame {i} Y {at}");
                }
                for at in 0..quarter {
                    let (u, v) = (w * h + at, w * h + quarter + at);
                    assert_eq!(
                        value(&got, w * h + 2 * at),
                        value(want, u) << 6,
                        "frame {i} Cb"
                    );
                    assert_eq!(
                        value(&got, w * h + 2 * at + 1),
                        value(want, v) << 6,
                        "frame {i} Cr"
                    );
                }
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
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
}
