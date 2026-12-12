//! The fallback backend: the NV12 planes read back and piped to `ffmpeg` as raw video, encoded by libx264 or libx265
//! with the arguments `render` uses (ops/encode.ts). Its input is exactly the hardware backends' input, so comparing
//! their files compares only the encoders.

use std::io::Write;
use std::process::{Child, ChildStdin, Command, Stdio};

use super::{Backend, Codec, Planes, Rate, Settings, Summary};

pub struct Ffmpeg {
    device: wgpu::Device,
    queue: wgpu::Queue,
    y: wgpu::Texture,
    uv: wgpu::Texture,
    buffer: wgpu::Buffer,
    /// bytes per row of each plane in `buffer`, padded to 256 as wgpu copies them
    rows: (u32, u32),
    s: Settings,
    child: Child,
    stdin: Option<ChildStdin>,
    frames: u64,
}

fn ffmpeg_bin() -> String {
    std::env::var("FFMPEG").unwrap_or_else(|_| "ffmpeg".into())
}

impl Ffmpeg {
    pub fn open(device: &wgpu::Device, queue: &wgpu::Queue, s: &Settings) -> Result<Self, String> {
        let (w, h) = (s.width, s.height);
        let plane = |label, width, height, format| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d {
                    width,
                    height,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
                view_formats: &[],
            })
        };
        let y = plane("nv12 y", w, h, wgpu::TextureFormat::R8Unorm);
        let uv = plane("nv12 uv", w / 2, h / 2, wgpu::TextureFormat::Rg8Unorm);
        let rows = (w.div_ceil(256) * 256, (w / 2 * 2).div_ceil(256) * 256);
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("nv12 read back"),
            size: (rows.0 * h + rows.1 * (h / 2)) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let fps = crate::time::Rate::from_f64(s.fps).to_string();
        let g = ((s.fps * s.keyframe).round() as u32).max(1).to_string();
        let mut args: Vec<String> = [
            "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "nv12", "-s",
        ]
        .map(String::from)
        .to_vec();
        // the planes are BT.709 limited range already: say so on the input, or ffmpeg takes them for BT.601 and converts
        // them again to meet the output's tags (8 dB lost on engine/fixture/source/film.tsx with ffmpeg 9.1)
        args.extend([format!("{w}x{h}"), "-r".into(), fps.clone()]);
        args.extend(["-colorspace", "bt709", "-color_range", "tv", "-i", "-"].map(String::from));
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
        let (lib, preset) = match s.codec {
            Codec::H264 => ("libx264", "veryfast"),
            Codec::Hevc => ("libx265", "veryfast"),
        };
        args.extend(["-c:v", lib, "-preset", preset, "-g", &g].map(String::from));
        match s.rate {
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
        }
        // NTSC rates as their exact fractions, with drop-frame timecode as editors expect (ops/encode.ts does the same)
        let rate = crate::time::Rate::from_f64(s.fps);
        if rate.drop_frame() {
            args.extend(["-timecode", "00:00:00;00"].map(String::from));
        }
        args.extend(
            [
                "-pix_fmt",
                "yuv420p",
                "-colorspace",
                "bt709",
                "-color_primaries",
                "bt709",
                "-color_trc",
                "bt709",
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
            device: device.clone(),
            queue: queue.clone(),
            y,
            uv,
            buffer,
            rows,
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
            }
        )
    }

    fn planes(&mut self) -> Result<Planes, String> {
        Ok(Planes {
            y: self.y.create_view(&Default::default()),
            uv: self.uv.create_view(&Default::default()),
        })
    }

    fn submit(&mut self, _n: u64) -> Result<(), String> {
        let (w, h) = (self.s.width, self.s.height);
        let mut enc = self.device.create_command_encoder(&Default::default());
        let copy =
            |enc: &mut wgpu::CommandEncoder, t: &wgpu::Texture, offset, row, width, height| {
                enc.copy_texture_to_buffer(
                    t.as_image_copy(),
                    wgpu::TexelCopyBufferInfo {
                        buffer: &self.buffer,
                        layout: wgpu::TexelCopyBufferLayout {
                            offset,
                            bytes_per_row: Some(row),
                            rows_per_image: Some(height),
                        },
                    },
                    wgpu::Extent3d {
                        width,
                        height,
                        depth_or_array_layers: 1,
                    },
                )
            };
        copy(&mut enc, &self.y, 0, self.rows.0, w, h);
        copy(
            &mut enc,
            &self.uv,
            (self.rows.0 * h) as u64,
            self.rows.1,
            w / 2,
            h / 2,
        );
        self.queue.submit([enc.finish()]);
        let slice = self.buffer.slice(..);
        slice.map_async(wgpu::MapMode::Read, |_| {});
        self.device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|e| format!("poll: {e}"))?;
        {
            let data = slice.get_mapped_range();
            let stdin = self.stdin.as_mut().ok_or("ffmpeg closed")?;
            let mut out = Vec::with_capacity((w * h * 3 / 2) as usize);
            for r in 0..h {
                let at = (r * self.rows.0) as usize;
                out.extend_from_slice(&data[at..at + w as usize]);
            }
            let base = (self.rows.0 * h) as usize;
            for r in 0..h / 2 {
                let at = base + (r * self.rows.1) as usize;
                out.extend_from_slice(&data[at..at + w as usize]);
            }
            stdin
                .write_all(&out)
                .map_err(|e| format!("ffmpeg stopped taking frames: {e}"))?;
        }
        self.buffer.unmap();
        self.frames += 1;
        Ok(())
    }

    fn finish(mut self: Box<Self>) -> Result<Summary, String> {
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
