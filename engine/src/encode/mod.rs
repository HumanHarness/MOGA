//! Export: the engine's frames into a video file with the platform's own encoder, the frames never leaving the GPU.
//!
//! One seam, a backend per platform. The engine draws a frame into an Rgba8Unorm texture ([`crate::gpu::FORMAT`]),
//! [`Encoder::frame`] converts it on the GPU into NV12 planes the backend lends ([`Backend::planes`]) and hands them to
//! the backend ([`Backend::submit`]), which encodes and muxes them. Where the backend's planes are the encoder's own
//! memory (an IOSurface on Apple, a D3D11/Vulkan surface for NVENC, an `AHardwareBuffer` for MediaCodec) nothing is read
//! back to the CPU.
//!
//! - `apple`: VideoToolbox (H.264, HEVC; hardware only) into AVAssetWriter, on macOS and iOS.
//! - `ffmpeg`: reads the same NV12 planes back and pipes them to `ffmpeg` (libx264, libx265). Desktop fallback, CI, and
//!   the baseline the hardware encoders are measured against: both get identical YUV, so only the encoders differ.
//! - next: NVENC / Media Foundation on Windows, MediaCodec on Android.

use std::path::{Path, PathBuf};

#[cfg(target_vendor = "apple")]
pub mod apple;
#[cfg(not(target_arch = "wasm32"))]
pub mod ffmpeg;

/// The video codecs a hardware encoder has on every platform MOGA ships on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Codec {
    H264,
    Hevc,
}

impl Codec {
    pub fn parse(s: &str) -> Result<Self, String> {
        match s {
            "h264" => Ok(Self::H264),
            "h265" | "hevc" => Ok(Self::Hevc),
            _ => Err(format!("unknown codec {s} (h264, h265)")),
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
        }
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

/// The two NV12 planes of the frame being encoded, on the engine's device: `y` is R8Unorm at the frame's size, `uv`
/// Rg8Unorm at half its width and height. Both are render attachments.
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

/// A platform's encoder and muxer, fed NV12 planes on the GPU.
pub trait Backend {
    /// the encoder by name, as a person would recognise it ("VideoToolbox H.264 (hardware)")
    fn name(&self) -> String;
    /// Planes to draw the next frame into. They stay the backend's until [`Backend::submit`].
    fn planes(&mut self) -> Result<Planes, String>;
    /// The GPU has finished writing the planes [`Backend::planes`] last lent: encode them as frame `n`.
    fn submit(&mut self, n: u64) -> Result<(), String>;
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
    if prefer != Prefer::Ffmpeg {
        #[cfg(target_vendor = "apple")]
        match apple::VideoToolbox::open(device, s) {
            Ok(b) => return Ok(Box::new(b)),
            Err(e) if prefer == Prefer::Hardware => return Err(e),
            Err(e) => eprintln!("moga-gpu: no hardware encoder ({e}); encoding with ffmpeg"),
        }
        #[cfg(not(target_vendor = "apple"))]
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

/// A backend plus the pass that turns the engine's frames into its planes.
pub struct Encoder {
    backend: Box<dyn Backend>,
    y: wgpu::RenderPipeline,
    uv: wgpu::RenderPipeline,
    layout: wgpu::BindGroupLayout,
    frames: u64,
}

impl Encoder {
    pub fn new(device: &wgpu::Device, backend: Box<dyn Backend>) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("moga-gpu nv12"),
            source: wgpu::ShaderSource::Wgsl(include_str!("nv12.wgsl").into()),
        });
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("moga-gpu nv12"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Float { filterable: false },
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            }],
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
        Self {
            y: pipeline("y_fs", wgpu::TextureFormat::R8Unorm),
            uv: pipeline("uv_fs", wgpu::TextureFormat::Rg8Unorm),
            layout,
            backend,
            frames: 0,
        }
    }

    pub fn name(&self) -> String {
        self.backend.name()
    }

    /// Encodes `frame` (a drawn [`crate::gpu::FORMAT`] texture) as frame `n`. Waits for the conversion on the GPU, not
    /// for the encoder.
    pub fn frame(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        frame: &wgpu::Texture,
        n: u64,
    ) -> Result<(), String> {
        let planes = self.backend.planes()?;
        let view = frame.create_view(&wgpu::TextureViewDescriptor::default());
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &self.layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(&view),
            }],
        });
        let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("moga-gpu nv12"),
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
        let index = queue.submit([enc.finish()]);
        // the encoder reads the planes once this returns; a GPU that never finishes fails the export instead of hanging it
        device
            .poll(wgpu::PollType::Wait {
                submission_index: Some(index),
                timeout: Some(std::time::Duration::from_secs(5)),
            })
            .map_err(|e| format!("frame {n}: the GPU did not finish the NV12 conversion: {e}"))?;
        self.backend.submit(n)?;
        self.frames += 1;
        Ok(())
    }

    pub fn finish(self) -> Result<Summary, String> {
        self.backend.finish()
    }
}
