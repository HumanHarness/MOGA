//! The fallback backend: the planes (NV12, P010 or P210) read back and piped to `ffmpeg` as raw video, encoded by
//! libx264, libx265 or prores_ks with the arguments `render` uses (ops/encode.ts), and tagged with the export's colour
//! space. Its input is exactly the hardware backends' input, so comparing their files compares only the encoders.

use std::io::Write;
use std::process::{Child, ChildStdin, Command, Stdio};

use super::readback::Readback;
use super::{Backend, Codec, Layout, Planes, Rate, Settings, Summary};
use crate::colour::Output;

pub struct Ffmpeg {
    planes: Readback,
    s: Settings,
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

impl Ffmpeg {
    pub fn open(device: &wgpu::Device, queue: &wgpu::Queue, s: &Settings) -> Result<Self, String> {
        let (w, h) = (s.width, s.height);
        let layout = s.layout()?;
        let fps = crate::time::Rate::from_f64(s.fps).to_string();
        let g = ((s.fps * s.keyframe).round() as u32).max(1).to_string();
        let mut args: Vec<String> = ["-y", "-v", "error", "-f", "rawvideo", "-pix_fmt"]
            .map(String::from)
            .to_vec();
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
                    "-b:a",
                    "192k",
                    "-shortest",
                ]
                .map(String::from),
            );
        }
        match s.codec {
            Codec::H264 | Codec::Hevc => {
                let lib = if s.codec == Codec::H264 {
                    "libx264"
                } else {
                    "libx265"
                };
                args.extend(["-c:v", lib, "-preset", "veryfast", "-g", &g].map(String::from));
            }
            // ProRes 422 HQ, as Apple's own encoder writes it; every frame is a keyframe and its rate is its profile's
            Codec::ProRes => args.extend(
                ["-c:v", "prores_ks", "-profile:v", "3", "-vendor", "apl0"].map(String::from),
            ),
        }
        match s.rate {
            _ if s.codec == Codec::ProRes => {}
            Rate::Crf(c) => args.extend(["-crf".into(), format!("{c}")]),
            Rate::Quality(q) => {
                args.extend(["-crf".into(), format!("{}", ((1.0 - q) * 51.0).round())])
            }
            Rate::Bitrate(k) => args.extend([
                "-b:v".into(),
                format!("{k}k"),
                "-maxrate".into(),
                format!("{}k", k * 3 / 2),
                "-bufsize".into(),
                format!("{}k", k * 2),
            ]),
        }
        if s.codec == Codec::Hevc {
            args.extend(["-tag:v", "hvc1"].map(String::from));
            if layout == Layout::P010 {
                args.extend(["-profile:v", "main10"].map(String::from));
            }
            // HDR10's static metadata: mastered on a P3-D65 display of 1000 cd/m² (0.0001 black), as most HDR10 is;
            // the content light levels as a placeholder the film's measured ones replace once it is written
            // (super::light::stamp)
            if s.colour == Output::Pq {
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
        let pix_fmt = match layout {
            Layout::Nv12 => "yuv420p",
            Layout::P010 => "yuv420p10le",
            Layout::P210 => "yuv422p10le",
        };
        args.extend(
            [
                "-pix_fmt",
                pix_fmt,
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
        let mut child = Command::new(ffmpeg_bin())
            .args(&args)
            .stdin(Stdio::piped())
            .spawn()
            .map_err(|e| format!("ffmpeg: {e}"))?;
        let stdin = child.stdin.take();
        Ok(Self {
            planes: Readback::new(device, queue, layout, w, h),
            s: s.clone(),
            child,
            stdin,
            frames: 0,
        })
    }
}

impl Backend for Ffmpeg {
    fn name(&self) -> String {
        format!(
            "ffmpeg {} (software)",
            match self.s.codec {
                Codec::H264 => "libx264",
                Codec::Hevc => "libx265",
                Codec::ProRes => "prores_ks",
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
