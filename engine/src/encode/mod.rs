//! Export: the engine's frames into a video file with the platform's own encoder, the frames never leaving the GPU.
//!
//! One seam, a backend per platform. [`crate::gpu::Renderer::draw_working`] stops at the linear premultiplied
//! RGBA16F frame. With the same output transform as the screen and no intermediate RGB quantisation,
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
//!   fed D3D11 textures on the GPU (`d3d11`), or planes read back to memory where wgpu cannot share them.
//! - next: MediaCodec on Android.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use crate::colour::Output;

#[cfg(target_vendor = "apple")]
pub mod apple;
#[cfg(windows)]
pub mod d3d11;
#[cfg(not(target_arch = "wasm32"))]
pub mod faststart;
#[cfg(not(target_arch = "wasm32"))]
pub mod ffmpeg;
pub mod light;
#[cfg(not(target_arch = "wasm32"))]
pub mod readback;
#[cfg(all(test, not(target_arch = "wasm32")))]
pub(crate) mod tests;
#[cfg(target_vendor = "apple")]
mod timecode;
#[cfg(not(target_arch = "wasm32"))]
pub mod vui;
#[cfg(windows)]
pub mod windows;

/// The video codecs: the two a hardware encoder has on every platform MOGA ships on, and ProRes for editing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Codec {
    H264,
    Hevc,
    /// ProRes 422 HQ, 10-bit 4:2:2, in a QuickTime .mov: for handing a film to an editor or a colourist
    ProRes,
    /// VP9 in a WebM, 8-bit 4:2:0: for the web, and the one that keeps transparency there
    Vp9,
}

impl Codec {
    pub fn parse(s: &str) -> Result<Self, String> {
        match s {
            "h264" => Ok(Self::H264),
            "h265" | "hevc" => Ok(Self::Hevc),
            "prores" => Ok(Self::ProRes),
            "vp9" => Ok(Self::Vp9),
            _ => Err(format!("unknown codec {s} (h264, h265, prores, vp9)")),
        }
    }

    /// The extension of the file it is written into.
    pub fn ext(self) -> &'static str {
        match self {
            Self::H264 | Self::Hevc => "mp4",
            Self::ProRes => "mov",
            Self::Vp9 => "webm",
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
    /// 16-bit straight RGBA in one plane, `y`: a film that keeps its transparency, which the encoder converts itself
    Rgba16,
}

impl Layout {
    pub fn bits(self) -> u32 {
        match self {
            Self::Nv12 => 8,
            Self::P010 | Self::P210 => 10,
            Self::Rgba16 => 16,
        }
    }

    /// Bytes a pixel of the first plane.
    pub fn pixel(self) -> u32 {
        match self {
            Self::Rgba16 => 8,
            _ => self.bits().div_ceil(8),
        }
    }

    /// The formats of the Y and CbCr planes ([`Self::Rgba16`] has the first alone: its [`Self::chroma`] is empty).
    pub fn formats(self) -> (wgpu::TextureFormat, wgpu::TextureFormat) {
        use wgpu::TextureFormat as F;
        match self {
            Self::Nv12 => (F::R8Unorm, F::Rg8Unorm),
            Self::P010 | Self::P210 => (F::R16Unorm, F::Rg16Unorm),
            Self::Rgba16 => (F::Rgba16Uint, F::Rgba16Uint),
        }
    }

    /// Only native adapters can advertise storage writes beyond WebGPU's guaranteed formats.
    /// Both planes must support them for the whole block to be written in one dispatch.
    pub fn plane_usage(
        self,
        adapter: &wgpu::Adapter,
        device: &wgpu::Device,
    ) -> wgpu::TextureUsages {
        use wgpu::TextureUsages as U;
        let (y, uv) = self.formats();
        if self != Self::Rgba16
            && device
                .features()
                .contains(wgpu::Features::TEXTURE_ADAPTER_SPECIFIC_FORMAT_FEATURES)
            && device.limits().max_storage_textures_per_shader_stage >= 2
            && [y, uv].into_iter().all(|format| {
                let caps = adapter.get_texture_format_features(format);
                caps.allowed_usages.contains(U::STORAGE_BINDING)
                    && caps
                        .flags
                        .contains(wgpu::TextureFormatFeatureFlags::STORAGE_WRITE_ONLY)
            })
        {
            U::STORAGE_BINDING
        } else {
            U::RENDER_ATTACHMENT
        }
    }

    /// The CbCr plane's size for a frame of `w` × `h`.
    pub fn chroma(self, w: u32, h: u32) -> (u32, u32) {
        match self {
            Self::P210 => (w / 2, h),
            Self::Rgba16 => (0, 0),
            _ => (w / 2, h / 2),
        }
    }

    /// ffmpeg's name for it.
    pub fn ffmpeg(self) -> &'static str {
        match self {
            Self::Nv12 => "nv12",
            Self::P010 => "p010le",
            Self::P210 => "p210le",
            Self::Rgba16 => "rgba64le",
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
    /// The colour space the film is written in and tagged with: BT.709 SDR (sRGB-encoded values, as the stage shows
    /// them) unless set. The frames handed to [`Encoder::frame`] must be drawn in it ([`crate::gpu::Renderer::output`]).
    pub colour: Output,
    /// The working space the frames were drawn in (`crate::gpu::Renderer::working`): BT.709's unless set.
    pub working: crate::colour::Working,
    /// The frames already hold a display view's code values (`crate::gpu::Renderer::delivers_codes`,
    /// docs/decisions/colour.md#views): they are written as they are, tagged as `colour`, with no output transform.
    pub encoded: bool,
    /// 10 bits for an SDR HEVC film too (HDR and ProRes are always 10-bit).
    pub ten_bit: bool,
    /// Ask VideoToolbox to favour speed over quality for HEVC when supported.
    pub prioritize_speed: bool,
    /// Threads a software encoder runs on: the export's share of the device's cores (`ops/cores.ts`, #2103). None:
    /// the encoder's own choice (libx264's is 1.5 per core, past what the computer has beside anything else).
    pub threads: Option<u32>,
    /// The film's transparency is kept, in a codec that can hold it (VP9, ProRes 4444).
    pub alpha: bool,
    /// The part of the frame written, in its pixels (x, y, width, height), each even: one element cut to its box.
    pub crop: Option<[u32; 4]>,
    /// The file is one part of a film, joined with the others afterwards: its light levels are left unmeasured in it
    /// ([`light::UNMEASURED`]), as they are the whole film's to say.
    pub part: bool,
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
            colour: Output::Srgb,
            working: crate::colour::Working::BT709,
            encoded: false,
            ten_bit: false,
            prioritize_speed: false,
            threads: None,
            alpha: false,
            crop: None,
            part: false,
        }
    }

    /// The planes its frames are converted into, or why this codec cannot carry this colour.
    pub fn layout(&self) -> Result<Layout, String> {
        if self.colour == Output::ExtendedLinear {
            return Err(
                "a video is written in sRGB, Display P3, PQ or HLG, not extended linear".into(),
            );
        }
        if self.colour != Output::Srgb && self.codec == Codec::Vp9 {
            return Err(
                "VP9 is written in sRGB: write another colour as HEVC (h265) or ProRes".into(),
            );
        }
        if self.alpha {
            return match self.codec {
                Codec::H264 | Codec::Hevc => {
                    Err("H.264 and HEVC keep no transparency: write VP9 or ProRes".into())
                }
                _ if self.colour.is_hdr() => {
                    Err("a film in PQ or HLG is written without transparency".into())
                }
                Codec::ProRes | Codec::Vp9 => Ok(Layout::Rgba16),
            };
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

    /// Whether a GPU's encoder may write it: none takes VP9 or transparency here, or a part of the frame.
    fn on_hardware(&self) -> bool {
        self.codec != Codec::Vp9 && !self.alpha && self.crop.is_none()
    }
}

/// Said by a GPU's encoder that ended before it had encoded anything: it could not open.
pub const NOT_OPENED: &str = "the GPU's encoder could not open";

/// In the name of an encoder that runs on the CPU ([`Backend::name`]).
pub const SOFTWARE: &str = "(software)";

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
/// at the frame's size, `uv` at half its width (and half its height, but for 4:2:2), none for [`Layout::Rgba16`]. Both support storage writes or both are render attachments.
pub struct Planes {
    pub y: wgpu::TextureView,
    pub uv: Option<wgpu::TextureView>,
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
    /// How many frames it has taken the pictures of. One submitted may still be on its way back from the GPU.
    fn taken(&self) -> u64;
    /// Waits for every frame submitted, so all are taken.
    fn settle(&mut self) -> Result<(), String> {
        Ok(())
    }
    /// Lets go of the frames submitted and not taken: the system stopped the GPU's work ([`crate::gpu::STOPPED`]) and they
    /// are drawn again. `stopped` is how many command buffers it has stopped by now.
    fn go_back(&mut self, _stopped: u64) {}
    /// Flush every frame and close the file.
    fn finish(self: Box<Self>) -> Result<Summary, String>;
}

/// Opens a backend for `s`, the hardware one when the platform has it and `prefer` allows it.
pub fn open(
    adapter: &wgpu::Adapter,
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
    if matches!(layout, Layout::P010 | Layout::P210)
        && !device.features().contains(
            wgpu::Features::TEXTURE_FORMAT_16BIT_NORM
                | wgpu::Features::TEXTURE_ADAPTER_SPECIFIC_FORMAT_FEATURES,
        )
    {
        return Err("10-bit video needs 16-bit textures, which this GPU does not offer".into());
    }
    if let Some([x, y, w, h]) = s.crop
        && ([x, y, w, h].iter().any(|n| n % 2 != 0)
            || w == 0
            || h == 0
            || x + w > s.width
            || y + h > s.height)
    {
        return Err(format!(
            "{w}×{h} at {x},{y}: a part of the frame has even sides and lies inside it"
        ));
    }
    let usage = layout.plane_usage(adapter, device);
    if prefer == Prefer::Hardware && !s.on_hardware() {
        return Err("no GPU encodes VP9, transparency or a part of the frame here".into());
    }
    if prefer != Prefer::Ffmpeg && s.on_hardware() {
        #[cfg(target_vendor = "apple")]
        match apple::VideoToolbox::open(device, s, usage) {
            Ok(b) => return Ok(Box::new(b)),
            Err(e) if prefer == Prefer::Hardware => return Err(e),
            Err(e) => eprintln!("moga-gpu: no hardware encoder ({e}); encoding with ffmpeg"),
        }
        #[cfg(windows)]
        match windows::MediaFoundation::open(device, queue, s, usage) {
            Ok(b) => return Ok(Box::new(b)),
            Err(e) if prefer == Prefer::Hardware => return Err(e),
            Err(e) => eprintln!("moga-gpu: no hardware encoder ({e}); encoding with ffmpeg"),
        }
        #[cfg(target_os = "linux")]
        match ffmpeg::Ffmpeg::hardware(device, queue, s, usage) {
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
    return Ok(Box::new(ffmpeg::Ffmpeg::open(device, queue, s, usage)?));
    #[cfg(target_arch = "wasm32")]
    let _ = (queue, usage);
    #[cfg(target_arch = "wasm32")]
    Err("the browser exports with WebCodecs, not this module".into())
}

/// Converts a linear premultiplied working frame into the planes lent by the encoder or read by WebCodecs.
/// Select the pipeline from the actual textures. Shared surfaces may support fewer uses than the adapter.
pub struct Convert {
    compute: std::sync::OnceLock<wgpu::ComputePipeline>,
    compute_pq: std::sync::OnceLock<wgpu::ComputePipeline>,
    fragments: std::sync::OnceLock<[wgpu::RenderPipeline; 2]>,
    straight: std::sync::OnceLock<wgpu::RenderPipeline>,
    params: wgpu::Buffer,
    pub planes: Layout,
    /// 10-bit planes are written as whole 16-bit words: the device has no 16-bit normalised textures (a browser's)
    words: bool,
    pub colour: Output,
    /// the working space the frames it converts were drawn in
    pub working: crate::colour::Working,
    /// the frames are a display view's code values, converted to planes as they are
    pub encoded: bool,
}

impl Convert {
    pub fn new(
        device: &wgpu::Device,
        colour: Output,
        working: &crate::colour::Working,
        planes: Layout,
        encoded: bool,
    ) -> Self {
        let (kr, kb) = colour.primaries().luma();
        // nv12.wgsl Yuv, shared with the PQ meter.
        let mut params = [0.0f32; 20];
        params[..16].copy_from_slice(&colour.uniform(working));
        // OutputColour.out.w: already the output's code values (colour.wgsl output_colour)
        if encoded {
            params[3] = 1.0;
        }
        params[16..].copy_from_slice(&[
            kr as f32,
            kb as f32,
            planes.bits() as f32,
            if planes == Layout::P210 { 1.0 } else { 0.0 },
        ]);
        let params = wgpu::util::DeviceExt::create_buffer_init(
            device,
            &wgpu::util::BufferInitDescriptor {
                label: Some("moga-gpu nv12"),
                contents: bytemuck::cast_slice(&params),
                usage: wgpu::BufferUsages::UNIFORM,
            },
        );
        Self {
            compute: Default::default(),
            compute_pq: Default::default(),
            fragments: Default::default(),
            straight: Default::default(),
            params,
            planes,
            words: matches!(planes, Layout::P010 | Layout::P210)
                && !device
                    .features()
                    .contains(wgpu::Features::TEXTURE_FORMAT_16BIT_NORM),
            colour,
            working: *working,
            encoded,
        }
    }

    /// The formats of the Y and CbCr planes this device takes for [`Convert::planes`].
    pub fn formats(&self) -> (wgpu::TextureFormat, wgpu::TextureFormat) {
        use wgpu::TextureFormat as F;
        if self.words {
            (F::R16Uint, F::Rg16Uint)
        } else {
            self.planes.formats()
        }
    }

    fn shader(&self, device: &wgpu::Device, storage: bool) -> wgpu::ShaderModule {
        let mut source = crate::colour::wgsl();
        source.push_str(include_str!("nv12.wgsl"));
        if storage {
            source.push_str(include_str!("light.wgsl"));
            let (y, uv) = match self.planes {
                Layout::Nv12 => ("r8unorm", "rg8unorm"),
                Layout::P010 | Layout::P210 => ("r16unorm", "rg16unorm"),
                Layout::Rgba16 => unreachable!("drawn, not written (Layout::plane_usage)"),
            };
            source.push_str(
                &include_str!("planes.wgsl")
                    .replace("Y_FORMAT", y)
                    .replace("UV_FORMAT", uv),
            );
        }
        device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("moga-gpu planes"),
            source: wgpu::ShaderSource::Wgsl(source.into()),
        })
    }

    fn fragment(
        device: &wgpu::Device,
        shader: &wgpu::ShaderModule,
        fs: &str,
        format: wgpu::TextureFormat,
    ) -> wgpu::RenderPipeline {
        {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(fs),
                layout: None,
                vertex: wgpu::VertexState {
                    module: shader,
                    entry_point: Some("full_vs"),
                    buffers: &[],
                    compilation_options: Default::default(),
                },
                fragment: Some(wgpu::FragmentState {
                    module: shader,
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
        }
    }

    fn fragments(&self, device: &wgpu::Device) -> [wgpu::RenderPipeline; 2] {
        let shader = self.shader(device, false);
        let (yf, uvf) = self.formats();
        let (y, uv) = if self.words {
            ("y_words_fs", "uv_words_fs")
        } else {
            ("y_fs", "uv_fs")
        };
        [(y, yf), (uv, uvf)].map(|(fs, f)| Self::fragment(device, &shader, fs, f))
    }

    /// `pipeline` drawn over the whole of `target`.
    fn cover(
        device: &wgpu::Device,
        enc: &mut wgpu::CommandEncoder,
        pipeline: &wgpu::RenderPipeline,
        inputs: &[wgpu::BindGroupEntry],
        target: &wgpu::TextureView,
    ) {
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &pipeline.get_bind_group_layout(0),
            entries: inputs,
        });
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

    pub fn record(
        &self,
        device: &wgpu::Device,
        enc: &mut wgpu::CommandEncoder,
        frame: &wgpu::Texture,
        planes: &Planes,
    ) {
        self.record_with_light(device, enc, frame, planes, None);
    }

    fn record_with_light(
        &self,
        device: &wgpu::Device,
        enc: &mut wgpu::CommandEncoder,
        frame: &wgpu::Texture,
        planes: &Planes,
        meter: Option<&light::Meter>,
    ) {
        debug_assert_eq!(frame.format(), crate::gpu::WORK);
        let view = frame.create_view(&Default::default());
        let texture = |binding, view| wgpu::BindGroupEntry {
            binding,
            resource: wgpu::BindingResource::TextureView(view),
        };
        let input = texture(0, &view);
        let params = wgpu::BindGroupEntry {
            binding: 1,
            resource: self.params.as_entire_binding(),
        };
        let Some(uv_plane) = &planes.uv else {
            let pipeline = self.straight.get_or_init(|| {
                let shader = self.shader(device, false);
                Self::fragment(device, &shader, "straight_fs", self.planes.formats().0)
            });
            Self::cover(device, enc, pipeline, &[input, params], &planes.y);
            return;
        };
        let targets = [&planes.y, uv_plane];
        if targets.iter().all(|v| {
            v.texture()
                .usage()
                .contains(wgpu::TextureUsages::STORAGE_BINDING)
        }) {
            let (compute, entry) = if meter.is_some() {
                (&self.compute_pq, "planes_pq")
            } else {
                (&self.compute, "planes")
            };
            let pipeline = compute.get_or_init(|| {
                device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                    label: Some("moga-gpu planes"),
                    layout: None,
                    module: &self.shader(device, true),
                    entry_point: Some(entry),
                    compilation_options: light::Meter::options(device),
                    cache: None,
                })
            });
            let (y, uv) = (texture(2, &planes.y), texture(3, uv_plane));
            let bind = |entries| {
                device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: None,
                    layout: &pipeline.get_bind_group_layout(0),
                    entries,
                })
            };
            let group = if let Some(m) = meter {
                bind(&[input, params, y, uv, m.binding()])
            } else {
                bind(&[input, params, y, uv])
            };
            let mut pass = enc.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("moga-gpu planes"),
                timestamp_writes: None,
            });
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, &group, &[]);
            let size = uv_plane.texture().size();
            pass.dispatch_workgroups(size.width.div_ceil(8), size.height.div_ceil(8), 1);
            if let Some(m) = meter {
                m.frame(device, &mut pass, &view, &self.params, true);
            }
            return;
        }

        let inputs = [input, params];
        let pipelines = self.fragments.get_or_init(|| self.fragments(device));
        for (target, pipeline) in targets.into_iter().zip(pipelines) {
            Self::cover(device, enc, pipeline, &inputs, target);
        }
        if let Some(m) = meter {
            let mut pass = enc.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("moga-gpu light"),
                timestamp_writes: None,
            });
            m.frame(device, &mut pass, &view, &self.params, false);
        }
    }
}

/// The sole outstanding loan for an in-place encoder.
struct Pending {
    index: wgpu::SubmissionIndex,
    n: u64,
    recorded: Duration,
    #[cfg(target_vendor = "apple")]
    done: Option<std::sync::mpsc::Receiver<()>>,
}

/// A backend plus the pass that turns the engine's frames into its planes.
pub struct Encoder {
    backend: Box<dyn Backend>,
    convert: Convert,
    /// a PQ film's content light levels, measured as it is drawn, and the file they are stamped into once it is
    /// finished (none for a part of a film)
    light: Option<(light::Meter, Option<PathBuf>)>,
    pending: Option<Pending>,
    /// the command buffers the system had stopped when the frames not taken yet were begun ([`crate::gpu::stopped`])
    stopped: u64,
    /// per submitted frame, milliseconds spent recording and waiting for conversion, then submitting
    pub times: Vec<(f64, f64)>,
}

impl Encoder {
    /// The pass for `s`'s colour space and layout ([`Settings::layout`], checked by [`open`]).
    pub fn new(device: &wgpu::Device, backend: Box<dyn Backend>, s: &Settings) -> Self {
        Self {
            convert: Convert::new(
                device,
                s.colour,
                &s.working,
                s.layout().unwrap_or(Layout::Nv12),
                s.encoded,
            ),
            backend,
            light: (s.colour == Output::Pq)
                .then(|| (light::Meter::new(device), (!s.part).then(|| s.path.clone()))),
            pending: None,
            stopped: 0,
            times: Vec::new(),
        }
    }

    pub fn name(&self) -> String {
        self.backend.name()
    }

    /// Queues the working texture returned by [`crate::gpu::Renderer::draw_working`] as frame `n`.
    /// For an in-place encoder, the next call or [`Self::finish`] submits this frame after
    /// the GPU finishes the conversion. Call [`Self::drain`] to submit it sooner.
    pub fn frame(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        frame: &wgpu::Texture,
        n: u64,
    ) -> Result<(), String> {
        // The next draw is already queued behind the previous conversion. Return the previous
        // planes to the encoder before borrowing another pair.
        self.drain(device, queue)?;
        let start = Instant::now();
        let planes = self.backend.planes()?;
        let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("moga-gpu nv12"),
        });
        self.convert.record_with_light(
            device,
            &mut enc,
            frame,
            &planes,
            self.light.as_ref().map(|(meter, _)| meter),
        );
        let wait = self.backend.waits_for_planes();
        let commands = enc.finish();
        #[cfg(target_vendor = "apple")]
        let (index, done) = if wait && let Some((marker, done)) = apple::completion_marker(device) {
            (queue.submit([commands, marker]), Some(done))
        } else {
            (queue.submit([commands]), None)
        };
        #[cfg(target_vendor = "apple")]
        let index = crate::gpu::taken(queue, index, &format!("frame {n}'s conversion"))?;
        #[cfg(not(target_vendor = "apple"))]
        let index = crate::gpu::taken(
            queue,
            queue.submit([commands]),
            &format!("frame {n}'s conversion"),
        )?;
        if wait {
            self.pending = Some(Pending {
                index,
                n,
                recorded: start.elapsed(),
                #[cfg(target_vendor = "apple")]
                done,
            });
            Ok(())
        } else {
            self.submit(n, start, Duration::ZERO)
        }
    }

    /// Submit any pending in-place frame before reading the complete stage timings.
    /// Calling finish also drains the last frame, even for a single-frame export.
    pub fn drain(&mut self, device: &wgpu::Device, queue: &wgpu::Queue) -> Result<(), String> {
        let Some(pending) = self.pending.take() else {
            return Ok(());
        };
        let n = pending.n;
        let start = Instant::now();
        let timeout = crate::gpu::PATIENCE;
        // Avoid Metal's millisecond polling sleeps. The notification only wakes this thread;
        // wgpu still checks the submission within the same budget.
        #[cfg(target_vendor = "apple")]
        let timeout = if let Some(done) = pending.done {
            let _ = done.recv_timeout(timeout);
            timeout.saturating_sub(start.elapsed())
        } else {
            timeout
        };
        crate::gpu::wait(
            device,
            queue,
            wgpu::PollType::Wait {
                submission_index: Some(pending.index),
                timeout: Some(timeout),
            },
        )
        .map_err(|e| format!("frame {n}: the GPU did not finish the plane conversion: {e}"))?;
        if crate::gpu::stopped(queue) != self.stopped {
            return Err(crate::gpu::STOPPED.into());
        }
        self.submit(n, start, pending.recorded)
    }

    /// Draws and encodes frames from `from` on, until `frame` says one was the last, and has the encoder take them all.
    /// `frame` draws the one it is given and queues it ([`Self::frame`]). Answers the frame after the last.
    ///
    /// When the system stops the GPU's work, it goes back to the first frame the encoder has not taken, whose pictures are
    /// drawn again with nothing kept from before ([`crate::gpu::Renderer::recover`]). So `frame` can be asked for one again.
    pub fn stretch(
        &mut self,
        gpu: &mut crate::gpu::Renderer,
        from: usize,
        mut frame: impl FnMut(&mut Self, &mut crate::gpu::Renderer, usize) -> Result<bool, String>,
    ) -> Result<usize, String> {
        self.stopped = gpu.known_stopped();
        self.backend.go_back(self.stopped);
        let before = self.backend.taken();
        let mut i = from;
        // the frame last gone back to, and how often it was drawn
        let mut tries = (from, 1);
        loop {
            let (device, queue) = (gpu.device.clone(), gpu.queue.clone());
            // what the device refuses beside the drawing (the encoder's planes, a target) is an error of this frame too
            let done = crate::gpu::or_refused(&device, &queue, || {
                let last = frame(self, gpu, i)?;
                // one gone back to is taken before the next is drawn, whose work may be what is stopped each time
                if last || (i == tries.0 && tries.1 > 1) {
                    self.drain(&gpu.device, &gpu.queue)?;
                    self.backend.settle()?;
                }
                Ok(last)
            });
            match done {
                Ok(false) => i += 1,
                Ok(true) => return Ok(i + 1),
                Err(e) if e.contains(crate::gpu::STOPPED) => {
                    i = from + (self.backend.taken() - before) as usize;
                    tries = (i, if tries.0 == i { tries.1 + 1 } else { 2 });
                    if tries.1 > crate::gpu::TRIES {
                        return Err(e);
                    }
                    let stopped = gpu.recover()?;
                    self.go_back(&gpu.device, stopped);
                }
                Err(e) => return Err(e),
            }
        }
    }

    /// Lets go of the frames not taken, and of the conversion: its constants are on the GPU too.
    fn go_back(&mut self, device: &wgpu::Device, stopped: u64) {
        self.pending = None;
        self.backend.go_back(stopped);
        let c = &self.convert;
        self.convert = Convert::new(device, c.colour, &c.working, c.planes, c.encoded);
        self.stopped = stopped;
    }

    fn submit(&mut self, n: u64, start: Instant, recorded: Duration) -> Result<(), String> {
        let waited = start.elapsed();
        self.backend.submit(n)?;
        self.times.push((
            (recorded + waited).as_secs_f64() * 1e3,
            (start.elapsed() - waited).as_secs_f64() * 1e3,
        ));
        Ok(())
    }

    /// Flushes every frame and closes the file; a PQ film's content light levels, measured, are put in it.
    pub fn finish(
        mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
    ) -> Result<(Summary, Option<light::Light>), String> {
        self.drain(device, queue)?;
        let measured = match &self.light {
            Some((meter, path)) => Some((meter.light(device, queue)?, path.clone())),
            None => None,
        };
        let mut summary = self.backend.finish()?;
        if let Some((light, path)) = measured {
            #[cfg(not(target_arch = "wasm32"))]
            if let Some(path) = path {
                light::stamp(&path, light)?;
                summary.bytes = std::fs::metadata(&path).map_or(summary.bytes, |m| m.len());
            }
            #[cfg(target_arch = "wasm32")]
            let _ = (path, &mut summary);
            return Ok((summary, Some(light)));
        }
        Ok((summary, None))
    }
}
