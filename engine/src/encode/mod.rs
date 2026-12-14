//! Export: the engine's frames into a video file with the platform's own encoder, the frames never leaving the GPU.
//!
//! One seam, a backend per platform. The engine draws a frame into a [`crate::gpu::Renderer::target`] texture in the
//! export's colour space ([`Settings::colour`]: 8-bit sRGB for BT.709 SDR, RGBA16F for Display P3 and HDR),
//! [`Encoder::frame`] converts it on the GPU into Y′CbCr planes the backend lends ([`Backend::planes`]) and hands them to
//! the backend ([`Backend::submit`]), which encodes and muxes them. The planes are NV12 (8-bit 4:2:0), P010 (10-bit
//! 4:2:0) or P210 (10-bit 4:2:2, ProRes), with the matrix of the colour space (BT.709, or BT.2020 for HDR), limited
//! range: [`Layout`]. Where the backend's planes are the encoder's own
//! memory (an IOSurface on Apple, a D3D11/Vulkan surface for NVENC, an `AHardwareBuffer` for MediaCodec) nothing is read
//! back to the CPU.
//!
//! - `apple`: VideoToolbox (H.264, HEVC; hardware only) into AVAssetWriter, on macOS and iOS.
//! - `ffmpeg`: reads the same planes back and pipes them to `ffmpeg` (libx264, libx265, prores_ks). Desktop fallback,
//!   CI, and the baseline the hardware encoders are measured against: both get identical YUV, so only the encoders
//!   differ.
//! - `ffmpeg` on Linux: the same pipe to ffmpeg's NVENC or VA-API encoder ([`ffmpeg::Ffmpeg::hardware`]).
//! - `windows`: Media Foundation's sink writer (H.264, HEVC) through the GPU's hardware MFT (NVENC, Quick Sync, AMF),
//!   fed planes read back to memory for now.
//! - next: MediaCodec on Android.

use std::path::{Path, PathBuf};

use crate::colour::Output;

#[cfg(target_vendor = "apple")]
pub mod apple;
#[cfg(not(target_arch = "wasm32"))]
pub mod faststart;
#[cfg(not(target_arch = "wasm32"))]
pub mod ffmpeg;
pub mod light;
#[cfg(not(target_arch = "wasm32"))]
pub mod readback;
pub mod sound;
#[cfg(target_vendor = "apple")]
mod timecode;
#[cfg(windows)]
pub mod windows;

/// The video codecs: the two a hardware encoder has on every platform MOGA ships on, and ProRes for editing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Codec {
    H264,
    Hevc,
    /// ProRes 422 HQ, 10-bit 4:2:2, in a QuickTime .mov: for handing a film to an editor or a colourist
    ProRes,
}

impl Codec {
    pub fn parse(s: &str) -> Result<Self, String> {
        match s {
            "h264" => Ok(Self::H264),
            "h265" | "hevc" => Ok(Self::Hevc),
            "prores" => Ok(Self::ProRes),
            _ => Err(format!("unknown codec {s} (h264, h265, prores)")),
        }
    }
}

/// How the planes an export's frames are converted into are laid out.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layout {
    /// 8-bit 4:2:0, Y then CbCr interleaved at half width and height: every hardware encoder's input
    Nv12,
    /// 10-bit 4:2:0 in 16-bit words (the value in the top 10 bits): HEVC Main 10
    P010,
    /// 10-bit 4:2:2 in 16-bit words, CbCr at half width and full height: ProRes 422
    P210,
}

impl Layout {
    pub fn bits(self) -> u32 {
        match self {
            Self::Nv12 => 8,
            Self::P010 | Self::P210 => 10,
        }
    }

    /// The formats of the Y and CbCr planes.
    pub fn formats(self) -> (wgpu::TextureFormat, wgpu::TextureFormat) {
        use wgpu::TextureFormat as F;
        match self {
            Self::Nv12 => (F::R8Unorm, F::Rg8Unorm),
            Self::P010 | Self::P210 => (F::R16Unorm, F::Rg16Unorm),
        }
    }

    /// The CbCr plane's size for a frame of `w` × `h`.
    pub fn chroma(self, w: u32, h: u32) -> (u32, u32) {
        match self {
            Self::P210 => (w / 2, h),
            _ => (w / 2, h / 2),
        }
    }

    /// ffmpeg's name for it.
    pub fn ffmpeg(self) -> &'static str {
        match self {
            Self::Nv12 => "nv12",
            Self::P010 => "p010le",
            Self::P210 => "p210le",
        }
    }
}

/// How much the encoder may spend.
#[derive(Clone, Copy, Debug)]
pub enum Rate {
    /// x264's constant quality scale (0 lossless … 51; MOGA's final is 18): what `render` takes today. A hardware
    /// backend maps it to its own scale (see [`apple::quality_for_crf`]).
    Crf(f32),
    /// The backend's own quality knob, 0 to 1 (VideoToolbox's `Quality`); for measuring the mapping above.
    Quality(f32),
    /// A target average bitrate, kbps.
    Bitrate(u32),
}

#[derive(Clone, Debug)]
pub struct Settings {
    pub path: PathBuf,
    pub width: u32,
    pub height: u32,
    /// frames per second; time stamps are frame numbers over this rate, exact for whole and NTSC rates
    pub fps: f64,
    pub codec: Codec,
    pub rate: Rate,
    /// seconds between keyframes
    pub keyframe: f64,
    /// The film's sound, already mixed (`ops/sound-mix.ts`): a file whose first audio track is written beside the
    /// picture as AAC, 48 kHz stereo, cut at the film's end (a shorter one ends early, silent after). None: a silent
    /// film.
    pub sound: Option<PathBuf>,
    /// The colour space the film is written in and tagged with: BT.709 SDR (sRGB-encoded values, as the stage shows
    /// them) unless set. The frames handed to [`Encoder::frame`] must be drawn in it ([`crate::gpu::Renderer::output`]).
    pub colour: Output,
    /// 10 bits for an SDR HEVC film too (HDR and ProRes are always 10-bit).
    pub ten_bit: bool,
}

impl Settings {
    pub fn new(path: impl AsRef<Path>, width: u32, height: u32, fps: f64) -> Self {
        Self {
            path: path.as_ref().to_path_buf(),
            width,
            height,
            fps,
            codec: Codec::H264,
            rate: Rate::Crf(18.0),
            keyframe: 2.0,
            sound: None,
            colour: Output::Srgb,
            ten_bit: false,
        }
    }

    /// The planes its frames are converted into, or why this codec cannot carry this colour.
    pub fn layout(&self) -> Result<Layout, String> {
        if self.colour == Output::ExtendedLinear {
            return Err(
                "a video is written in sRGB, Display P3, PQ or HLG, not extended linear".into(),
            );
        }
        Ok(match self.codec {
            Codec::ProRes => Layout::P210,
            Codec::Hevc if self.ten_bit || self.colour.is_hdr() => Layout::P010,
            Codec::H264 if self.ten_bit || self.colour.is_hdr() => {
                return Err(
                    "H.264 is 8-bit on every hardware encoder: write HDR or 10-bit as HEVC (h265) or ProRes".into(),
                );
            }
            _ => Layout::Nv12,
        })
    }
}

/// Which backend [`open`] picks.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Prefer {
    /// the platform's hardware encoder, else ffmpeg
    Auto,
    /// the platform's hardware encoder or an error
    Hardware,
    Ffmpeg,
}

impl Prefer {
    pub fn parse(s: &str) -> Result<Self, String> {
        match s {
            "auto" => Ok(Self::Auto),
            "hardware" => Ok(Self::Hardware),
            "ffmpeg" => Ok(Self::Ffmpeg),
            _ => Err(format!("unknown encoder {s} (auto, hardware, ffmpeg)")),
        }
    }
}

/// The two planes of the frame being encoded, on the engine's device, in [`Settings::layout`]'s formats and sizes: `y`
/// at the frame's size, `uv` at half its width (and half its height, but for 4:2:2). Both are render attachments.
pub struct Planes {
    pub y: wgpu::TextureView,
    pub uv: wgpu::TextureView,
}

/// What a finished export says about itself.
#[derive(Debug, serde::Serialize)]
pub struct Summary {
    pub encoder: String,
    pub frames: u64,
    pub bytes: u64,
}

/// A platform's encoder and muxer, fed Y′CbCr planes on the GPU.
pub trait Backend {
    /// the encoder by name, as a person would recognise it ("VideoToolbox H.264 (hardware)")
    fn name(&self) -> String;
    /// Planes to draw the next frame into. They stay the backend's until [`Backend::submit`].
    fn planes(&mut self) -> Result<Planes, String>;
    /// The planes [`Backend::planes`] last lent are drawn (written on the GPU, when [`Backend::waits_for_planes`]):
    /// encode them as frame `n`.
    fn submit(&mut self, n: u64) -> Result<(), String>;
    /// Whether the GPU must have finished the planes before [`Backend::submit`] (an encoder that reads them in place);
    /// a backend that copies them back on the same queue need not wait, and the GPU works on while it encodes.
    fn waits_for_planes(&self) -> bool {
        true
    }
    /// Flush every frame and close the file.
    fn finish(self: Box<Self>) -> Result<Summary, String>;
}

/// Opens a backend for `s`, the hardware one when the platform has it and `prefer` allows it.
pub fn open(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    s: &Settings,
    prefer: Prefer,
) -> Result<Box<dyn Backend>, String> {
    if !s.width.is_multiple_of(2) || !s.height.is_multiple_of(2) {
        return Err(format!(
            "{}×{}: 4:2:0 video needs an even width and height",
            s.width, s.height
        ));
    }
    let layout = s.layout()?;
    if layout.bits() > 8
        && !device.features().contains(
            wgpu::Features::TEXTURE_FORMAT_16BIT_NORM
                | wgpu::Features::TEXTURE_ADAPTER_SPECIFIC_FORMAT_FEATURES,
        )
    {
        return Err("10-bit video needs 16-bit textures, which this GPU does not offer".into());
    }
    if prefer != Prefer::Ffmpeg {
        #[cfg(target_vendor = "apple")]
        match apple::VideoToolbox::open(device, s) {
            Ok(b) => return Ok(Box::new(b)),
            Err(e) if prefer == Prefer::Hardware => return Err(e),
            Err(e) => eprintln!("moga-gpu: no hardware encoder ({e}); encoding with ffmpeg"),
        }
        #[cfg(windows)]
        match windows::MediaFoundation::open(device, queue, s) {
            Ok(b) => return Ok(Box::new(b)),
            Err(e) if prefer == Prefer::Hardware => return Err(e),
            Err(e) => eprintln!("moga-gpu: no hardware encoder ({e}); encoding with ffmpeg"),
        }
        #[cfg(target_os = "linux")]
        match ffmpeg::Ffmpeg::hardware(device, queue, s) {
            Ok(b) => return Ok(Box::new(b)),
            Err(e) if prefer == Prefer::Hardware => return Err(e),
            Err(e) => eprintln!("moga-gpu: no hardware encoder ({e}); encoding in software"),
        }
        #[cfg(not(any(target_vendor = "apple", windows, target_os = "linux")))]
        if prefer == Prefer::Hardware {
            return Err("no hardware encoder on this platform yet".into());
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    return Ok(Box::new(ffmpeg::Ffmpeg::open(device, queue, s)?));
    #[cfg(target_arch = "wasm32")]
    let _ = (device, queue);
    #[cfg(target_arch = "wasm32")]
    Err("the browser exports with WebCodecs, not this module".into())
}

/// The pass that turns a drawn frame (a [`crate::gpu::Renderer::target`] texture, in the export's colour space) into
/// the two Y′CbCr planes of a [`Layout`]: what every backend is fed, and what the protocol's `planes` reads back for a
/// host that encodes the frames itself (the browser's WebCodecs, `runtime/engine-export.ts`).
pub struct Convert {
    y: wgpu::RenderPipeline,
    uv: wgpu::RenderPipeline,
    layout: wgpu::BindGroupLayout,
    /// what the pass reads besides the frame: the matrix, the bit depth, 4:2:2 or 4:2:0 (nv12.wgsl `Yuv`)
    params: wgpu::Buffer,
    /// the planes it writes
    pub planes: Layout,
}

impl Convert {
    /// The pass for frames in `colour`, into `planes`.
    pub fn new(device: &wgpu::Device, colour: Output, planes: Layout) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("moga-gpu nv12"),
            source: wgpu::ShaderSource::Wgsl(include_str!("nv12.wgsl").into()),
        });
        let (kr, kb) = colour.primaries().luma();
        let params: [f32; 8] = [
            kr as f32,
            kb as f32,
            planes.bits() as f32,
            0.0,
            if planes == Layout::P210 { 1.0 } else { 0.0 },
            0.0,
            0.0,
            0.0,
        ];
        let params = wgpu::util::DeviceExt::create_buffer_init(
            device,
            &wgpu::util::BufferInitDescriptor {
                label: Some("moga-gpu nv12"),
                contents: bytemuck::cast_slice(&params),
                usage: wgpu::BufferUsages::UNIFORM,
            },
        );
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("moga-gpu nv12"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let pipeline = |fs: &str, format| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(fs),
                layout: Some(&pl),
                vertex: wgpu::VertexState {
                    module: &shader,
                    entry_point: Some("full_vs"),
                    buffers: &[],
                    compilation_options: Default::default(),
                },
                fragment: Some(wgpu::FragmentState {
                    module: &shader,
                    entry_point: Some(fs),
                    targets: &[Some(wgpu::ColorTargetState {
                        format,
                        blend: None,
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                    compilation_options: Default::default(),
                }),
                primitive: wgpu::PrimitiveState::default(),
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                multiview_mask: None,
                cache: None,
            })
        };
        let (yf, uvf) = planes.formats();
        Self {
            y: pipeline("y_fs", yf),
            uv: pipeline("uv_fs", uvf),
            layout,
            params,
            planes,
        }
    }

    /// Records the conversion of `frame` into `planes` on `enc`.
    pub fn record(
        &self,
        device: &wgpu::Device,
        enc: &mut wgpu::CommandEncoder,
        frame: &wgpu::Texture,
        planes: &Planes,
    ) {
        let view = frame.create_view(&wgpu::TextureViewDescriptor::default());
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &self.layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: self.params.as_entire_binding(),
                },
            ],
        });
        for (target, pipeline) in [(&planes.y, &self.y), (&planes.uv, &self.uv)] {
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: None,
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
    }
}

/// A backend plus the pass that turns the engine's frames into its planes.
pub struct Encoder {
    backend: Box<dyn Backend>,
    convert: Convert,
    /// a PQ film's content light levels, measured as it is drawn and stamped into the file once it is finished
    light: Option<(light::Meter, PathBuf)>,
    frames: u64,
    /// per frame, milliseconds: waiting on the GPU's conversion, then in the backend's submit
    pub times: Vec<(f64, f64)>,
}

impl Encoder {
    /// The pass for `s`'s colour space and layout ([`Settings::layout`], checked by [`open`]).
    pub fn new(device: &wgpu::Device, backend: Box<dyn Backend>, s: &Settings) -> Self {
        Self {
            convert: Convert::new(device, s.colour, s.layout().unwrap_or(Layout::Nv12)),
            backend,
            light: (s.colour == Output::Pq).then(|| (light::Meter::new(device), s.path.clone())),
            frames: 0,
            times: Vec::new(),
        }
    }

    pub fn name(&self) -> String {
        self.backend.name()
    }

    /// Encodes `frame` (a drawn [`crate::gpu::Renderer::target`] texture, in the export's colour space) as frame `n`. Waits for the conversion on the GPU, not
    /// for the encoder.
    pub fn frame(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        frame: &wgpu::Texture,
        n: u64,
    ) -> Result<(), String> {
        let start = std::time::Instant::now();
        let planes = self.backend.planes()?;
        let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("moga-gpu nv12"),
        });
        self.convert.record(device, &mut enc, frame, &planes);
        if let Some((meter, _)) = &self.light {
            let size = frame.size();
            let view = frame.create_view(&wgpu::TextureViewDescriptor::default());
            meter.frame(device, &mut enc, &view, size.width, size.height);
        }
        let index = queue.submit([enc.finish()]);
        // an encoder that reads the planes in place reads them once this returns; a GPU that never finishes fails the
        // export instead of hanging it
        if self.backend.waits_for_planes() {
            device
                .poll(wgpu::PollType::Wait {
                    submission_index: Some(index),
                    timeout: Some(std::time::Duration::from_secs(5)),
                })
                .map_err(|e| {
                    format!("frame {n}: the GPU did not finish the NV12 conversion: {e}")
                })?;
        }
        let converted = start.elapsed().as_secs_f64() * 1e3;
        self.backend.submit(n)?;
        self.times
            .push((converted, start.elapsed().as_secs_f64() * 1e3 - converted));
        self.frames += 1;
        Ok(())
    }

    /// Flushes every frame and closes the file; a PQ film's content light levels, measured, are put in it.
    pub fn finish(
        self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
    ) -> Result<(Summary, Option<light::Light>), String> {
        let measured = match &self.light {
            Some((meter, path)) => Some((meter.light(device, queue)?, path.clone())),
            None => None,
        };
        let mut summary = self.backend.finish()?;
        if let Some((light, path)) = measured {
            #[cfg(not(target_arch = "wasm32"))]
            {
                light::stamp(&path, light)?;
                summary.bytes = std::fs::metadata(&path).map_or(summary.bytes, |m| m.len());
            }
            #[cfg(target_arch = "wasm32")]
            let _ = (&path, &mut summary);
            return Ok((summary, Some(light)));
        }
        Ok((summary, None))
    }
}
