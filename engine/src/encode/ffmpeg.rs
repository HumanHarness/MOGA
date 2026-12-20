//! The fallback backend: the planes (NV12, P010 or P210) read back and piped to `ffmpeg` as raw video, encoded by
//! libx264, libx265 or prores_ks with the arguments `render` uses (ops/encode.ts), and tagged with the export's colour
//! space. Its input is exactly the hardware backends' input, so comparing their files compares only the encoders.
//!
//! On Linux the same pipe is the hardware backend ([`Ffmpeg::hardware`]): ffmpeg encodes with NVENC on an NVIDIA GPU or
//! VA-API on an Intel or AMD one (`crate::linux_gpu`), each tried once on a tiny clip before it is chosen. One process
//! lasts the whole export, so the pipe costs nothing a library in process would save; what it cannot do is read the
//! planes in place on the GPU, which waits for wgpu to share memory with CUDA or VA-API (docs/decisions/media.md).

use std::io::Write;
use std::process::{Child, ChildStdin, Command, Stdio};

use super::readback::Readback;
use super::{Backend, Codec, Layout, Planes, Rate, Settings, Summary};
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
    child: Child,
    stdin: Option<ChildStdin>,
    frames: u64,
}

/// One frame down ffmpeg's pipe.
fn write(stdin: &mut Option<ChildStdin>, frames: &mut u64, frame: &[u8]) -> Result<(), String> {
    stdin
        .as_mut()
        .ok_or("ffmpeg closed")?
        .write_all(frame)
        .map_err(|e| format!("ffmpeg stopped taking frames: {e}"))?;
    *frames += 1;
    Ok(())
}

fn ffmpeg_bin() -> String {
    std::env::var("FFMPEG").unwrap_or_else(|_| "ffmpeg".into())
}

/// ffmpeg's encoder for `codec` on `hw`.
fn encoder(codec: Codec, hw: Option<&Hardware>) -> &'static str {
    match (codec, hw) {
        (Codec::H264, None) => "libx264",
        (Codec::Hevc, None) => "libx265",
        (Codec::H264, Some(Hardware::Nvenc)) => "h264_nvenc",
        (Codec::Hevc, Some(Hardware::Nvenc)) => "hevc_nvenc",
        (Codec::H264, Some(Hardware::Vaapi(_))) => "h264_vaapi",
        (Codec::Hevc, Some(Hardware::Vaapi(_))) => "hevc_vaapi",
        (Codec::ProRes, _) => "prores_ks",
    }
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

/// VA-API's constant QP for an x264 CRF. Not yet measured on an Intel or AMD GPU: QP equal to CRF lands near it on
/// x264's own scale.
pub fn vaapi_qp_for_crf(crf: f32) -> f32 {
    crf.clamp(0.0, 51.0)
}

#[cfg(target_os = "linux")]
/// Whether ffmpeg encodes `codec` (in `layout`) on `hw`: two frames of a small clip, tried once a process.
fn works(hw: &Hardware, codec: Codec, layout: Layout) -> bool {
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
            "color=c=gray:s=256x256:r=30",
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
    args.extend(["-c:v", encoder(codec, Some(hw))].map(String::from));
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
    /// Software: libx264, libx265 or prores_ks.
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
        if s.codec == Codec::ProRes {
            return Err("no GPU encodes ProRes".into());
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
        let hw = found
            .iter()
            .find(|hw| works(hw, s.codec, layout))
            .ok_or_else(|| format!("ffmpeg could not encode {:?} on {found:?}", s.codec))?;
        Self::with(device, queue, s, usage, Some(hw.clone()))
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
        let fps = crate::time::Rate::from_f64(s.fps).to_string();
        let g = ((s.fps * s.keyframe).round() as u32).max(1).to_string();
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
        args.extend([format!("{w}x{h}"), "-r".into(), fps.clone()]);
        args.extend(["-colorspace", matrix, "-color_range", "tv"].map(String::from));
        if s.colour != Output::Srgb {
            args.extend(["-color_primaries", primaries, "-color_trc", transfer].map(String::from));
        }
        args.extend(["-i", "-"].map(String::from));
        if let Some(sound) = &s.sound {
            args.extend(["-i".into(), sound.to_string_lossy().into_owned()]);
            args.extend(
                [
                    "-map",
                    "0:v",
                    "-map",
                    "1:a:0",
                    // 48 kHz stereo, as the hardware path writes; a sound shorter than the film is padded with
                    // silence, and the film ends with its last frame (-shortest)
                    "-af",
                    "apad",
                    "-ar",
                    "48000",
                    "-ac",
                    "2",
                    "-c:a",
                    "aac",
                    "-shortest",
                ]
                .map(String::from),
            );
            args.extend(["-b:a".into(), format!("{}k", s.audio_kbps)]);
        }
        let lib = encoder(s.codec, hardware.as_ref());
        match (s.codec, &hardware) {
            (Codec::ProRes, _) => {}
            (_, None) => {
                args.extend(["-c:v", lib, "-preset", "veryfast", "-g", &g].map(String::from));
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
            Codec::H264 | Codec::Hevc => {}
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
            (_, Some(c), None) => args.extend(["-crf".into(), format!("{c}")]),
            (Rate::Bitrate(k), _, _) => args.extend([
                "-b:v".into(),
                format!("{k}k"),
                "-maxrate".into(),
                format!("{}k", k * 3 / 2),
                "-bufsize".into(),
                format!("{}k", k * 2),
            ]),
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
        let rate = crate::time::Rate::from_f64(s.fps);
        if rate.drop_frame() {
            args.extend(["-timecode", "00:00:00;00"].map(String::from));
        }
        // a hardware encoder takes the planes as they are (VA-API's are on the GPU by now)
        let pix_fmt = match (layout, &hardware) {
            (_, Some(Hardware::Vaapi(_))) => None,
            (_, Some(Hardware::Nvenc)) => Some(layout.ffmpeg()),
            (Layout::Nv12, None) => Some("yuv420p"),
            (Layout::P010, None) => Some("yuv420p10le"),
            (Layout::P210, None) => Some("yuv422p10le"),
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
                "-movflags",
                "+faststart",
            ]
            .map(String::from),
        );
        args.push(s.path.to_string_lossy().into_owned());
        let mut command = Command::new(ffmpeg_bin());
        command.args(&args).stdin(Stdio::piped());
        // Below the drawing thread, as a decoding ffmpeg runs (crate::media::cpu): the encoder is an export's, which
        // the person asked for and waits on, never what is on screen now. At the default priority libx264 took ~6.5 of
        // BEAR-PC's 16 threads from playback and a transcription alike (#2103).
        #[cfg(not(any(target_os = "ios", target_os = "android")))]
        let child = crate::media::cpu::spawn(&mut command);
        #[cfg(any(target_os = "ios", target_os = "android"))]
        let child = command.spawn();
        let mut child = child.map_err(|e| format!("ffmpeg: {e}"))?;
        let stdin = child.stdin.take();
        Ok(Self {
            planes: Readback::new(device, queue, layout, w, h, usage),
            s: s.clone(),
            hardware,
            child,
            stdin,
            frames: 0,
        })
    }
}

impl Backend for Ffmpeg {
    fn name(&self) -> String {
        format!(
            "ffmpeg {} ({})",
            encoder(self.s.codec, self.hardware.as_ref()),
            if self.hardware.is_some() {
                "hardware"
            } else {
                "software"
            }
        )
    }

    fn planes(&mut self) -> Result<Planes, String> {
        Ok(self.planes.planes())
    }

    fn waits_for_planes(&self) -> bool {
        false
    }

    fn submit(&mut self, n: u64) -> Result<(), String> {
        let (stdin, frames) = (&mut self.stdin, &mut self.frames);
        self.planes.push(n, |_, frame| write(stdin, frames, frame))
    }

    fn finish(mut self: Box<Self>) -> Result<Summary, String> {
        let (stdin, frames) = (&mut self.stdin, &mut self.frames);
        while self.planes.pop(|_, frame| write(stdin, frames, frame))? {}
        drop(self.stdin.take());
        let status = self.child.wait().map_err(|e| format!("ffmpeg: {e}"))?;
        if !status.success() {
            return Err(format!("ffmpeg exited with {status}"));
        }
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

    /// `n` frames of one colour through `prefer`'s encoder: the encoder's name, and the file's first frame as RGB.
    fn export(codec: Codec, prefer: Prefer, path: &std::path::Path) -> (String, Vec<u8>) {
        let instance = wgpu::Instance::default();
        let (adapter, device, queue) =
            pollster::block_on(crate::gpu::device(&instance, None)).unwrap();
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
                    load: wgpu::LoadOp::Clear(wgpu::Color {
                        r: 0.2,
                        g: 0.5,
                        b: 0.8,
                        a: 1.0,
                    }),
                    store: wgpu::StoreOp::Store,
                },
            })],
            ..Default::default()
        });
        queue.submit([enc.finish()]);
        let mut s = Settings::new(path, w, h, 30.0);
        s.codec = codec;
        let backend = open(&adapter, &device, &queue, &s, prefer).unwrap();
        let mut encoder = Encoder::new(&device, backend, &s);
        for n in 0..10 {
            encoder.frame(&device, &queue, &frame, n).unwrap();
        }
        let name = encoder.name();
        let (summary, _) = encoder.finish(&device, &queue).unwrap();
        assert_eq!(summary.frames, 10);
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
    fn an_export_encodes_on_the_gpu_where_there_is_one_and_shows_what_software_shows() {
        let gpu = crate::linux_gpu::nvidia() || crate::linux_gpu::vaapi().is_some();
        let dir = std::env::temp_dir().join(format!("moga-hwenc-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for codec in [Codec::H264, Codec::Hevc] {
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
}
