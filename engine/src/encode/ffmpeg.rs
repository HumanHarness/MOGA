//! The fallback backend: the planes (NV12, P010 or P210) read back and piped to `ffmpeg` as raw video, encoded by
//! libx264 (OpenH264 where ffmpeg has no x264), libx265 or prores_ks with the arguments `render` uses (ops/encode.ts), and tagged with the export's colour
//! space. Its input is exactly the hardware backends' input, so comparing their files compares only the encoders.
//!
//! On Linux the same pipe is the hardware backend ([`Ffmpeg::hardware`]): ffmpeg encodes with NVENC on an NVIDIA GPU or
//! VA-API on an Intel or AMD one (`crate::linux_gpu`), each tried once on a tiny clip before it is chosen. One process
//! lasts the whole export, so the pipe costs nothing a library in process would save; what it cannot do is read the
//! planes in place on the GPU, which waits for wgpu to share memory with CUDA or VA-API (docs/decisions/media.md).

mod process;

pub use process::NOT_OPENED;

use std::io::Write;
use std::process::{ChildStdin, Command, Stdio};

use super::readback::Readback;
use super::{Backend, Codec, Layout, Planes, Rate, SOFTWARE, Settings, Summary};
use crate::colour::Output;

/// A hardware encoder ffmpeg drives on Linux.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Hardware {
    Nvenc,
    /// on this render node
    Vaapi(std::path::PathBuf),
}

pub struct Ffmpeg {
    planes: Readback,
    s: Settings,
    hardware: Option<Hardware>,
    encoder: &'static str,
    child: process::Process,
    stdin: Option<ChildStdin>,
    frames: u64,
    /// the encoder's memory on the card, said before it is taken (#3246)
    #[cfg(target_os = "linux")]
    memory: Option<crate::memory::video::share::Held>,
}

/// One frame down ffmpeg's pipe. It closes the pipe only as it ends, and then says why.
fn write(
    stdin: &mut Option<ChildStdin>,
    child: &mut process::Process,
    frames: &mut u64,
    frame: &[u8],
) -> Result<(), String> {
    if let Err(e) = stdin.as_mut().ok_or("ffmpeg closed")?.write_all(frame) {
        drop(stdin.take());
        child.end()?;
        return Err(format!("ffmpeg stopped taking frames: {e}"));
    }
    *frames += 1;
    Ok(())
}

fn ffmpeg_bin() -> String {
    std::env::var("FFMPEG").unwrap_or_else(|_| "ffmpeg".into())
}

/// ffmpeg's encoder for `codec` on `hw`.
fn encoder(codec: Codec, hw: &Hardware) -> &'static str {
    match (codec, hw) {
        (Codec::H264, Hardware::Nvenc) => "h264_nvenc",
        (Codec::Hevc, Hardware::Nvenc) => "hevc_nvenc",
        (Codec::H264, Hardware::Vaapi(_)) => "h264_vaapi",
        (Codec::Hevc, Hardware::Vaapi(_)) => "hevc_vaapi",
        (Codec::ProRes, _) => "prores_ks",
        (Codec::Vp9, _) => VPX,
    }
}

const OPENH264: &str = "libopenh264";
const VPX: &str = "libvpx-vp9";
/// The largest picture OpenH264 takes, in pixels of whole 16×16 blocks: 4096×2304, in any shape.
const OPENH264_PIXELS: u64 = 4096 * 2304;

/// The software encoder for `codec` at `size` among those this ffmpeg was built with (`ffmpeg -encoders`). The Linux
/// app's has no GPL part (scripts/linux-ffmpeg.sh), so OpenH264 stands in for libx264 there, and nothing for libx265.
/// ops/ffmpeg.ts checkSoftware says the same of a render's frames.
fn software(codec: Codec, size: (u32, u32), encoders: &str) -> Result<&'static str, String> {
    let has = |name: &str| encoders.split_whitespace().any(|w| w == name);
    match codec {
        Codec::ProRes => Ok("prores_ks"),
        Codec::Vp9 if has(VPX) => Ok(VPX),
        Codec::Vp9 => Err("this ffmpeg has no VP9 encoder (libvpx)".into()),
        Codec::H264 if !has("libx264") && has(OPENH264) => {
            let (w, h) = size;
            if u64::from(w.next_multiple_of(16)) * u64::from(h.next_multiple_of(16))
                > OPENH264_PIXELS
            {
                return Err(format!(
                    "H.264 larger than 4096×2304 is written by the GPU here, and this one has no encoder for {w}×{h}: \
                     export a smaller size"
                ));
            }
            Ok(OPENH264)
        }
        Codec::H264 => Ok("libx264"),
        Codec::Hevc if has("libx265") => Ok("libx265"),
        Codec::Hevc => Err(
            "H.265 is written by the GPU here, and this one has no encoder for it: export H.264"
                .into(),
        ),
    }
}

/// What `ffmpeg -encoders` printed, or why it failed.
fn listed(out: &std::process::Output) -> Result<String, String> {
    if !out.status.success() {
        let said = String::from_utf8_lossy(&out.stderr);
        return Err(format!(
            "ffmpeg could not list its encoders ({}): {}",
            out.status,
            said.trim()
        ));
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// The encoders ffmpeg lists, asked once a process; a failure is asked again.
fn encoders() -> Result<&'static str, String> {
    static LIST: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    if let Some(list) = LIST.get() {
        return Ok(list);
    }
    let out = Command::new(ffmpeg_bin())
        .args(["-v", "error", "-encoders"])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("ffmpeg: {e}"))?;
    let list = listed(&out)?;
    Ok(LIST.get_or_init(|| list))
}

/// NVENC's constant quality (`-cq`, 0 to 51) for a CRF: the one whose VMAF equals libx264's (H.264) or libx265's (HEVC)
/// at that CRF. Fitted on a Dell G15 (RTX 3060) against a lossless export of a 10 s 1080p film of cuts, CRF 14 to 30:
/// H.264 within 0.81 of the matched cq, at 81 to 85 % of x264's bytes; HEVC within 0.42, at 89 to 104 % of x265's. A
/// clean vector film (engine/fixture/source/film.tsx) matched 6 to 7 higher: its VMAF barely moves, so footage's fit
/// is kept, the side that spends more.
pub fn nvenc_cq_for_crf(codec: Codec, crf: f32) -> f32 {
    let cq = match codec {
        Codec::Hevc => 1.726 + 1.0286 * crf,
        _ => 5.863 + 0.9542 * crf,
    };
    cq.clamp(0.0, 51.0)
}

/// NVENC's ceiling on a constant-quality stream's rate, kbps. Left unset, NVENC caps it itself (about 16.5 Mbps for
/// H.264 and 10 for HEVC at 1080p30 on the G15), and every cq under 22 (H.264) or 26 (HEVC) gave the same file: HEVC at
/// CRF 18 came out 7 dB under x265. Set this high, the cq alone decides.
const NVENC_MAXRATE: &str = "250M";
const NVENC_BUFSIZE: &str = "500M";
/// What a CUDA context takes of the card, and how many frames NVENC keeps there beside it (p5, hq), measured.
#[cfg(target_os = "linux")]
const CUDA: u64 = 210 << 20;
#[cfg(target_os = "linux")]
const NVENC_FRAMES: u64 = 24;
/// More frames than ffmpeg reads before it opens the encoder, which then takes all its memory at once.
#[cfg(target_os = "linux")]
const NVENC_OPENED: u64 = 16;

/// VA-API's constant QP for an x264 CRF. Not yet measured on an Intel or AMD GPU: QP equal to CRF lands near it on
/// x264's own scale.
pub fn vaapi_qp_for_crf(crf: f32) -> f32 {
    crf.clamp(0.0, 51.0)
}

/// OpenH264's target rate while its QP is held; past 288 Mbps, its highest level's, it refuses to start.
const OPENH264_RATE: &str = "200M";

/// OpenH264's QP for an x264 CRF: the one whose VMAF equals libx264's (veryfast) at that CRF. Fitted on 1080p stretches
/// of four camera clips (DJI X9 and Ronin 4D, Panasonic GH6 in daylight and at ISO 6400), CRF 18 to 30: within 1.8 of
/// the matched QP but for the noisy clip at CRF 18 (2.6), at 1.1 to 1.6 times x264's bytes (half of them on the noisy
/// clip).
pub fn openh264_qp_for_crf(crf: f32) -> f32 {
    (1.2 * crf - 4.5).clamp(1.0, 51.0)
}

/// The card's memory in use and the most of it, for NVENC as for NVDEC.
#[cfg(target_os = "linux")]
fn card() -> Option<(u64, u64)> {
    #[cfg(feature = "libav")]
    {
        let (used, all) = crate::media::nvml::gpu()?.memory()?;
        Some((used, all - all / crate::memory::HEADROOM))
    }
    #[cfg(not(feature = "libav"))]
    None
}

/// What ffmpeg takes of the card for NVENC at `size`: CUDA's context, and the frames the encoder works on.
#[cfg(target_os = "linux")]
fn on_nvenc(layout: Layout, size: (u32, u32)) -> u64 {
    let deep = if layout == Layout::Nv12 { 1 } else { 2 };
    let frame = u64::from(size.0) * u64::from(size.1) * 3 / 2 * deep;
    CUDA + frame * NVENC_FRAMES
}

#[cfg(target_os = "linux")]
/// Whether ffmpeg encodes `codec` (in `layout`) at `size` on `hw`: two frames, tried once a process. Each GPU has its
/// own largest and smallest picture for each codec.
fn works(hw: &Hardware, codec: Codec, layout: Layout, size: (u32, u32)) -> bool {
    use std::collections::HashMap;
    use std::sync::Mutex;
    static TRIED: Mutex<Option<HashMap<String, bool>>> = Mutex::new(None);
    let mut args: Vec<String> = ["-v", "error"].map(String::from).to_vec();
    if let Hardware::Vaapi(node) = hw {
        args.extend(["-vaapi_device".into(), node.to_string_lossy().into_owned()]);
    }
    args.extend(
        [
            "-f",
            "lavfi",
            "-i",
            &format!("color=c=gray:s={}x{}:r=30", size.0, size.1),
            "-frames:v",
            "2",
            "-pix_fmt",
            layout.ffmpeg(),
        ]
        .map(String::from),
    );
    if let Hardware::Vaapi(_) = hw {
        args.extend(["-vf".into(), format!("format={},hwupload", layout.ffmpeg())]);
    }
    args.extend(["-c:v", encoder(codec, hw)].map(String::from));
    if layout == Layout::P010 {
        args.extend(["-profile:v", "main10"].map(String::from));
    }
    args.extend(["-f", "null", "-"].map(String::from));
    let key = args.join(" ");
    let mut tried = TRIED.lock().unwrap();
    *tried
        .get_or_insert_with(HashMap::new)
        .entry(key)
        .or_insert_with(|| {
            Command::new(ffmpeg_bin())
                .args(&args)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .is_ok_and(|s| s.success())
        })
}

impl Ffmpeg {
    /// Software: libx264 (or OpenH264), libx265 or prores_ks.
    pub fn open(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        s: &Settings,
        usage: wgpu::TextureUsages,
    ) -> Result<Self, String> {
        Self::with(device, queue, s, usage, None)
    }

    #[cfg(target_os = "linux")]
    /// The GPU's own encoder through ffmpeg (Linux): NVENC where NVIDIA's driver is loaded, else VA-API on an Intel or
    /// AMD GPU; an error where neither takes `s`'s codec, or for ProRes, which no GPU encodes.
    pub fn hardware(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        s: &Settings,
        usage: wgpu::TextureUsages,
    ) -> Result<Self, String> {
        let layout = s.layout()?;
        if s.codec == Codec::ProRes || !s.on_hardware() {
            return Err("no GPU encodes ProRes, VP9 or transparency here".into());
        }
        let mut found = Vec::new();
        if crate::linux_gpu::nvidia() {
            found.push(Hardware::Nvenc);
        }
        if let Some(node) = crate::linux_gpu::vaapi() {
            found.push(Hardware::Vaapi(node));
        }
        if found.is_empty() {
            return Err("no NVIDIA, Intel or AMD GPU for video".into());
        }
        // said before it is tried: the trial takes as much
        #[cfg(target_os = "linux")]
        let memory = found.contains(&Hardware::Nvenc).then(|| {
            crate::memory::video::share::need(on_nvenc(layout, (s.width, s.height)), card)
        });
        let hw = found
            .iter()
            .find(|hw| works(hw, s.codec, layout, (s.width, s.height)))
            .ok_or_else(|| {
                format!(
                    "ffmpeg could not encode {:?} at {}×{} on {found:?}",
                    s.codec, s.width, s.height
                )
            })?;
        let nvenc = *hw == Hardware::Nvenc;
        let mut encoder = Self::with(device, queue, s, usage, Some(hw.clone()))?;
        encoder.memory = memory.filter(|_| nvenc);
        Ok(encoder)
    }

    fn with(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        s: &Settings,
        usage: wgpu::TextureUsages,
        hardware: Option<Hardware>,
    ) -> Result<Self, String> {
        let (w, h) = (s.width, s.height);
        let layout = s.layout()?;
        let rate = crate::time::Rate::from_f64(s.fps);
        let g = ((s.fps * s.keyframe).round() as u32).max(1).to_string();
        let lib = match &hardware {
            Some(hw) => encoder(s.codec, hw),
            None => software(s.codec, (w, h), encoders()?)?,
        };
        let mut args: Vec<String> = ["-y", "-v", "error"].map(String::from).to_vec();
        if let Some(Hardware::Vaapi(node)) = &hardware {
            args.extend(["-vaapi_device".into(), node.to_string_lossy().into_owned()]);
        }
        args.extend(["-f", "rawvideo", "-pix_fmt"].map(String::from));
        args.extend([layout.ffmpeg().into(), "-s".into()]);
        // the planes are in the export's matrix and limited range already: say so on the input, or ffmpeg takes them
        // for BT.601 and converts them again to meet the output's tags (8 dB lost on engine/fixture/source/film.tsx
        // with ffmpeg 9.1)
        let [primaries, transfer, matrix] = s.colour.ffmpeg_tags();
        args.extend([format!("{w}x{h}"), "-r".into(), rate.to_string()]);
        // (straight RGBA is in no matrix yet: the filter below puts it in the export's)
        if layout != Layout::Rgba16 {
            args.extend(["-colorspace", matrix, "-color_range", "tv"].map(String::from));
        }
        // these too: ffmpeg 9 writes a frame's own tags, unspecified ones included, over the output's
        args.extend(["-color_primaries", primaries, "-color_trc", transfer].map(String::from));
        args.extend(["-i", "-"].map(String::from));
        let mut filters = vec![];
        if let Some([x, y, w, h]) = s.crop {
            filters.push(format!("crop={w}:{h}:{x}:{y}"));
        }
        if layout == Layout::Rgba16 {
            filters.push(format!(
                "scale=out_color_matrix={matrix}:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int"
            ));
        }
        if !filters.is_empty() {
            args.extend(["-vf".into(), filters.join(",")]);
        }
        match (s.codec, &hardware) {
            (Codec::ProRes, _) => {}
            // libvpx's realtime mode at x264's veryfast, as a render's frames are encoded (ops/encode.ts VPX_SPEED)
            (Codec::Vp9, _) => {
                args.extend(["-c:v", lib, "-g", &g, "-deadline", "realtime"].map(String::from));
                args.extend(["-cpu-used", "6", "-row-mt", "1"].map(String::from));
                if s.alpha {
                    args.extend(["-auto-alt-ref", "0"].map(String::from));
                }
                if let Some(n) = s.threads {
                    args.extend(["-threads".into(), n.to_string()]);
                }
            }
            (_, None) => {
                args.extend(["-c:v", lib, "-g", &g].map(String::from));
                args.extend(match lib {
                    OPENH264 => ["-profile:v", "high"].map(String::from),
                    _ => ["-preset", "veryfast"].map(String::from),
                });
                // sched: asked via cores
                if let Some(n) = s.threads {
                    args.extend(["-threads".into(), n.to_string()]);
                }
            }
            // NVENC's slowest presets cost it little on a whole GPU engine; p5 with the hq tune is NVIDIA's advice for
            // quality where speed still matters
            (_, Some(Hardware::Nvenc)) => args
                .extend(["-c:v", lib, "-preset", "p5", "-tune", "hq", "-g", &g].map(String::from)),
            // the planes go up to the GPU in the layout they came in
            (_, Some(Hardware::Vaapi(_))) => args.extend([
                "-vf".into(),
                format!("format={},hwupload", layout.ffmpeg()),
                "-c:v".into(),
                lib.into(),
                "-g".into(),
                g.clone(),
            ]),
        }
        match s.codec {
            Codec::H264 | Codec::Hevc | Codec::Vp9 => {}
            // ProRes 4444, by the encoder that keeps its alpha exact at 8 bits (ops/encode.ts)
            Codec::ProRes if s.alpha => args.extend(
                ["-c:v", "prores_aw", "-profile:v", "4", "-vendor", "apl0"].map(String::from),
            ),
            // ProRes 422 HQ, as Apple's own encoder writes it; every frame is a keyframe and its rate is its profile's
            Codec::ProRes => args.extend(
                ["-c:v", "prores_ks", "-profile:v", "3", "-vendor", "apl0"].map(String::from),
            ),
        }
        // a hardware encoder's quality is its own scale: CRF is mapped to it, and Quality (0 to 1) spans it
        let crf = match s.rate {
            Rate::Crf(c) => Some(c),
            Rate::Quality(q) => Some(((1.0 - q) * 51.0).round()),
            Rate::Bitrate(_) => None,
        };
        match (s.rate, crf, &hardware) {
            _ if s.codec == Codec::ProRes => {}
            (rate, Some(c), Some(Hardware::Nvenc)) => {
                let cq = match rate {
                    Rate::Crf(_) => nvenc_cq_for_crf(s.codec, c).round(),
                    _ => c,
                };
                args.extend(
                    ["-rc", "vbr", "-b:v", "0", "-maxrate", NVENC_MAXRATE].map(String::from),
                );
                args.extend(["-bufsize", NVENC_BUFSIZE, "-cq"].map(String::from));
                args.push(format!("{cq}"));
            }
            (Rate::Quality(_), Some(q), Some(Hardware::Vaapi(_))) => {
                args.extend(["-rc_mode", "CQP", "-qp"].map(String::from));
                args.push(format!("{q}"));
            }
            (Rate::Crf(_), Some(c), Some(Hardware::Vaapi(_))) => {
                args.extend(["-rc_mode", "CQP", "-qp"].map(String::from));
                args.push(format!("{}", vaapi_qp_for_crf(c).round()));
            }
            // it has no constant quality of its own: a QP held at both ends, under a rate it never meets
            (rate, Some(c), None) if lib == OPENH264 => {
                let qp = match rate {
                    Rate::Crf(_) => openh264_qp_for_crf(c),
                    _ => c.max(1.0),
                };
                let qp = qp.round().to_string();
                args.extend(["-rc_mode", "bitrate", "-b:v", OPENH264_RATE].map(String::from));
                args.extend(["-qmin", &qp, "-qmax", &qp].map(String::from));
            }
            (_, Some(c), None) => {
                args.extend(["-crf".into(), format!("{c}")]);
                // a constant quality in libvpx is a CRF with no rate over it
                if lib == VPX {
                    args.extend(["-b:v", "0"].map(String::from));
                }
            }
            (Rate::Bitrate(k), _, _) => {
                if lib == OPENH264 {
                    args.extend(["-rc_mode", "bitrate"].map(String::from));
                }
                args.extend([
                    "-b:v".into(),
                    format!("{k}k"),
                    "-maxrate".into(),
                    format!("{}k", k * 3 / 2),
                    "-bufsize".into(),
                    format!("{}k", k * 2),
                ]);
            }
            _ => {}
        }
        if s.codec == Codec::Hevc {
            args.extend(["-tag:v", "hvc1"].map(String::from));
            if layout == Layout::P010 {
                args.extend(["-profile:v", "main10"].map(String::from));
            }
            // HDR10's static metadata: mastered on a P3-D65 display of 1000 cd/m² (0.0001 black), as most HDR10 is;
            // the content light levels as a placeholder the film's measured ones replace once it is written
            // (super::light::stamp; a hardware encoder's file, with none in its stream, gets them in its index)
            if s.colour == Output::Pq && hardware.is_none() {
                args.extend([
                    "-x265-params".into(),
                    "log-level=error:hdr10=1:repeat-headers=1:master-display=G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(10000000,1):max-cll=65535,65535".into(),
                ]);
            }
        }
        // NTSC rates as their exact fractions, with drop-frame timecode as editors expect (ops/encode.ts does the same)
        if rate.drop_frame() && s.codec != Codec::Vp9 {
            args.extend(["-timecode", "00:00:00;00"].map(String::from));
        }
        // a hardware encoder takes the planes as they are (VA-API's are on the GPU by now)
        let pix_fmt = match (layout, &hardware) {
            (_, Some(Hardware::Vaapi(_))) => None,
            (_, Some(Hardware::Nvenc)) => Some(layout.ffmpeg()),
            (Layout::Nv12, None) => Some("yuv420p"),
            (Layout::P010, None) => Some("yuv420p10le"),
            (Layout::P210, None) => Some("yuv422p10le"),
            (Layout::Rgba16, None) if s.codec == Codec::Vp9 => Some("yuva420p"),
            (Layout::Rgba16, None) => Some("yuva444p10le"),
        };
        if let Some(f) = pix_fmt {
            args.extend(["-pix_fmt", f].map(String::from));
        }
        args.extend(
            [
                "-colorspace",
                matrix,
                "-color_primaries",
                primaries,
                "-color_trc",
                transfer,
                "-color_range",
                "tv",
            ]
            .map(String::from),
        );
        if s.codec != Codec::Vp9 {
            args.extend(["-movflags", "+faststart"].map(String::from));
        }
        args.push(s.path.to_string_lossy().into_owned());
        let mut command = Command::new(ffmpeg_bin());
        command
            .args(&args)
            .stdin(Stdio::piped())
            .stderr(Stdio::piped());
        // Below the drawing thread, as a decoding ffmpeg runs (crate::media::cpu): the encoder is an export's, which
        // the person asked for and waits on, never what is on screen now. At the default priority libx264 took ~6.5 of
        // BEAR-PC's 16 threads from playback and a transcription alike (#2103).
        #[cfg(not(any(target_os = "ios", target_os = "android")))]
        let child = crate::media::cpu::spawn(&mut command);
        #[cfg(any(target_os = "ios", target_os = "android"))]
        let child = command.spawn();
        let mut child = child.map_err(|e| format!("ffmpeg: {e}"))?;
        let stdin = child.stdin.take();
        let on_gpu = hardware.is_some().then(|| s.path.clone());
        let child = process::Process::new(child, on_gpu);
        Ok(Self {
            planes: Readback::new(device, queue, layout, w, h, usage),
            s: s.clone(),
            hardware,
            encoder: lib,
            child,
            stdin,
            frames: 0,
            #[cfg(target_os = "linux")]
            memory: None,
        })
    }
}

impl Backend for Ffmpeg {
    fn name(&self) -> String {
        let on = if self.hardware.is_some() {
            "(hardware)"
        } else {
            SOFTWARE
        };
        format!("ffmpeg {} {on}", self.encoder)
    }

    fn planes(&mut self) -> Result<Planes, String> {
        Ok(self.planes.planes())
    }

    fn waits_for_planes(&self) -> bool {
        false
    }

    fn submit(&mut self, n: u64) -> Result<(), String> {
        let (stdin, child, frames) = (&mut self.stdin, &mut self.child, &mut self.frames);
        self.planes
            .push(n, |_, frame| write(stdin, child, frames, frame))?;
        // from here on the driver's figure of ffmpeg has it
        #[cfg(target_os = "linux")]
        if *frames > NVENC_OPENED
            && let Some(memory) = &self.memory
        {
            memory.made();
        }
        Ok(())
    }

    fn taken(&self) -> u64 {
        self.frames
    }

    fn settle(&mut self) -> Result<(), String> {
        let (stdin, child, frames) = (&mut self.stdin, &mut self.child, &mut self.frames);
        while self
            .planes
            .pop(|_, frame| write(stdin, child, frames, frame))?
        {}
        Ok(())
    }

    fn go_back(&mut self, stopped: u64) {
        self.planes.go_back(stopped);
    }

    fn finish(mut self: Box<Self>) -> Result<Summary, String> {
        self.settle()?;
        drop(self.stdin.take());
        self.child.end()?;
        // HDR10's static metadata goes in the file, where players read it: x265 writes it, the GPUs' encoders do not
        if self.hardware.is_some() && self.s.colour == Output::Pq {
            super::faststart::faststart(&self.s.path, &super::faststart::hdr10_boxes())?;
        }
        let bytes = std::fs::metadata(&self.s.path)
            .map(|m| m.len())
            .unwrap_or(0);
        Ok(Summary {
            encoder: self.name(),
            frames: self.frames,
            bytes,
        })
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::super::{Codec, Encoder, Prefer, Settings, open};
    use super::NOT_OPENED;

    /// 10 frames of one colour (linear, premultiplied) through `prefer`'s encoder: its name, or why it was refused.
    fn encoded(
        colour: wgpu::Color,
        prefer: Prefer,
        path: &std::path::Path,
        set: impl FnOnce(&mut Settings),
    ) -> Result<String, String> {
        let (adapter, device, queue) = pollster::block_on(crate::gpu::device(None)).unwrap();
        let (w, h) = (256, 144);
        let frame = device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: crate::gpu::WORK,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let mut enc = device.create_command_encoder(&Default::default());
        enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &frame.create_view(&Default::default()),
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(colour),
                    store: wgpu::StoreOp::Store,
                },
            })],
            ..Default::default()
        });
        queue.submit([enc.finish()]);
        let mut s = Settings::new(path, w, h, 30.0);
        set(&mut s);
        let backend = open(&adapter, &device, &queue, &s, prefer)?;
        let mut encoder = Encoder::new(&device, backend, &s);
        for n in 0..10 {
            encoder.frame(&device, &queue, &frame, n).unwrap();
        }
        let name = encoder.name();
        let (summary, _) = encoder.finish(&device, &queue).unwrap();
        assert_eq!(summary.frames, 10);
        Ok(name)
    }

    /// One colour through `prefer`'s encoder: the encoder's name, and the file's first frame as RGB.
    fn export(codec: Codec, prefer: Prefer, path: &std::path::Path) -> (String, Vec<u8>) {
        let (w, h) = (256, 144);
        let colour = wgpu::Color {
            r: 0.2,
            g: 0.5,
            b: 0.8,
            a: 1.0,
        };
        let name = encoded(colour, prefer, path, |s| s.codec = codec).unwrap();
        let rgb = std::process::Command::new(super::ffmpeg_bin())
            .args(["-v", "error", "-i"])
            .arg(path)
            .args(["-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
            .output()
            .unwrap()
            .stdout;
        assert_eq!(rgb.len(), (w * h * 3) as usize);
        (name, rgb)
    }

    #[test]
    fn software_is_what_this_ffmpeg_was_built_with() {
        use super::software;
        let full =
            " V....D libx264  x\n V....D libx264rgb  x\n V....D libopenh264  x\n V....D libx265  x";
        let hd = (1920, 1080);
        let huge = (7680, 4320);
        assert_eq!(software(Codec::H264, huge, full), Ok("libx264"));
        assert_eq!(software(Codec::Hevc, hd, full), Ok("libx265"));
        let app = " V....D libopenh264  x\n V....D hevc_nvenc  x";
        for fits in [hd, (4096, 2304), (2160, 4096)] {
            assert_eq!(software(Codec::H264, fits, app), Ok("libopenh264"));
        }
        // the second is a block over in height alone
        for over in [huge, (4096, 2306)] {
            let e = software(Codec::H264, over, app).unwrap_err();
            assert!(e.contains("smaller size") && e.contains("GPU"), "{e}");
        }
        assert!(
            software(Codec::Hevc, hd, app)
                .unwrap_err()
                .contains("H.264")
        );
    }

    #[cfg(unix)]
    #[test]
    fn an_ffmpeg_that_cannot_list_its_encoders_says_why() {
        let run = |script: &str| {
            let out = std::process::Command::new("sh")
                .args(["-c", script])
                .output()
                .unwrap();
            super::listed(&out)
        };
        let e = run("echo 'libva.so.2: cannot open' >&2; exit 127").unwrap_err();
        assert!(e.contains("libva.so.2: cannot open"), "{e}");
        assert_eq!(
            run("echo ' V....D libx264  x'").unwrap().trim(),
            "V....D libx264  x"
        );
    }

    /// What an export hears of an ffmpeg that refuses its frames, `script` run as it.
    fn refused(script: &str, file: &std::path::Path) -> String {
        let mut child = std::process::Command::new("sh")
            .args(["-c", script])
            .env("FILE", file)
            .stdin(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let mut stdin = child.stdin.take();
        let mut child = super::process::Process::new(child, Some(file.into()));
        // more than a pipe holds
        super::write(&mut stdin, &mut child, &mut 0, &vec![0u8; 1 << 20]).unwrap_err()
    }

    #[test]
    fn a_gpus_encoder_says_why_it_ended_and_whether_it_ever_opened() {
        let file = std::env::temp_dir().join(format!("moga-opened-{}.mp4", std::process::id()));
        // the cause first, then what came of it, as NVENC does with no video memory left
        let ends = "echo '[enc] out of memory' >&2; echo 'Conversion failed!' >&2; exit 1";
        let e = refused(&format!(": > $FILE; {ends}"), &file);
        assert!(
            e.contains(NOT_OPENED) && e.contains("[enc] out of memory"),
            "{e}"
        );
        let e = refused(&format!("echo begun > $FILE; {ends}"), &file);
        assert!(
            !e.contains(NOT_OPENED) && e.contains("[enc] out of memory"),
            "{e}"
        );
        // what ffmpeg itself leaves behind an encoder that refuses what it is asked for as it opens (a vendor of three letters), in
        // the ffmpeg the app ships too
        let status = std::process::Command::new(super::ffmpeg_bin())
            .args([
                "-y",
                "-v",
                "quiet",
                "-f",
                "lavfi",
                "-i",
                "color=s=64x64:d=0.1",
            ])
            .args(["-c:v", "prores_ks", "-vendor", "abc"])
            .arg(&file)
            .status()
            .unwrap();
        assert!(!status.success());
        assert_eq!(std::fs::metadata(&file).unwrap().len(), 0);
        std::fs::remove_file(&file).unwrap();
    }

    #[test]
    fn an_export_encodes_on_the_gpu_where_there_is_one_and_shows_what_software_shows() {
        let gpu = crate::linux_gpu::nvidia() || crate::linux_gpu::vaapi().is_some();
        let dir = std::env::temp_dir().join(format!("moga-hwenc-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let codecs = [Codec::H264, Codec::Hevc];
        let here = super::encoders().unwrap();
        for codec in codecs
            .into_iter()
            .filter(|c| super::software(*c, (256, 256), here).is_ok())
        {
            let (soft, want) = export(codec, Prefer::Ffmpeg, &dir.join("soft.mp4"));
            assert!(soft.ends_with("(software)"), "{soft}");
            // a test that passes on software alone would hide a hardware lane that never engaged
            let (auto, got) = export(codec, Prefer::Auto, &dir.join("auto.mp4"));
            assert_eq!(auto.ends_with("(hardware)"), gpu, "{codec:?}: {auto}");
            let worst = want
                .iter()
                .zip(&got)
                .map(|(a, b)| a.abs_diff(*b))
                .max()
                .unwrap();
            assert!(
                worst <= 3,
                "{codec:?} on {auto}: a pixel {worst} off software's"
            );
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_film_keeps_its_transparency_in_vp9_and_prores_and_is_cut_to_a_part() {
        let dir = std::env::temp_dir().join(format!("moga-alpha-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // half a pure red
        let colour = wgpu::Color {
            r: 0.5,
            g: 0.0,
            b: 0.0,
            a: 0.5,
        };
        let set = |codec| {
            move |s: &mut Settings| {
                s.codec = codec;
                s.alpha = true;
                s.crop = Some([2, 4, 128, 72]);
            }
        };
        // libvpx reads a WebM's alpha, which ffmpeg's own VP9 decoder leaves out
        let read: [(Codec, &str, &[&str]); 2] = [
            (Codec::Vp9, "a.webm", &["-c:v", "libvpx-vp9"]),
            (Codec::ProRes, "a.mov", &[]),
        ];
        for (codec, file, decoder) in read {
            let path = dir.join(file);
            encoded(colour, Prefer::Auto, &path, set(codec)).unwrap();
            let out = std::process::Command::new(super::ffmpeg_bin())
                .args(["-v", "error"])
                .args(decoder)
                .arg("-i")
                .arg(&path)
                .args(["-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-"])
                .output()
                .unwrap()
                .stdout;
            assert_eq!(out.len(), 128 * 72 * 4, "{codec:?}: cut to its part");
            for px in out.chunks(4) {
                let far = px
                    .iter()
                    .zip([255u8, 0, 0, 128])
                    .map(|(a, b)| a.abs_diff(b))
                    .max()
                    .unwrap();
                assert!(far <= 4, "{codec:?}: {px:?}");
            }
        }
        for codec in [Codec::H264, Codec::Hevc] {
            let e = encoded(colour, Prefer::Auto, &dir.join("a.mp4"), set(codec)).unwrap_err();
            assert!(e.contains("no transparency"), "{e}");
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
