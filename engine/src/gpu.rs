//! The GPU half: MOGA's own pipelines (`shaders.wgsl`) drawing a frame's [`Prims`] into a texture, natively or in the
//! browser. No renderer library: wgpu, one shader file and this module.

mod batch;
#[cfg(all(test, not(target_arch = "wasm32")))]
mod batch_tests;
#[cfg(all(test, not(target_arch = "wasm32")))]
mod input_tests;
mod observe;
mod pipelines;
mod programs;
#[cfg(all(test, not(target_arch = "wasm32")))]
mod programs_tests;
#[cfg(all(test, not(target_arch = "wasm32")))]
mod step_tests;
mod submissions;
pub(crate) mod targets;
#[cfg(all(test, not(target_arch = "wasm32")))]
mod view_tests;
#[cfg(all(test, not(target_arch = "wasm32")))]
mod working_tests;
pub use observe::Observation;
use pipelines::PictureShader;
use submissions::Load;
use targets::{Slot, Surface, Target, VIEW_STRIDE};

use std::collections::HashMap;
use std::ops::Range;

use bytemuck::{Pod, Zeroable};
use kurbo::Affine;

use crate::colour::Output;
use crate::scene::{BlendSpace, LayerBlend, MaskMode};
use crate::{Op, PicturePrim, Prims, Rgba};

/// The default output format for the present shader.
pub const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;

/// The format a frame and its layers are drawn and blended in before the present pass writes it out in [`FORMAT`]:
/// 16-bit float, so blending loses nothing and linear light has room.
pub const WORK: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
/// What a `<Shader>` draws into before it is laid down as a picture: 8 bits, sRGB-encoded, as a WebGL canvas holds it.
const SHADER_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
/// What a field read as a map (`<Noise>`, `ShaderJob::fine`) draws into: half floats, so a smooth field read as a
/// displacement map (or graded hard) does not step by 1/255 of its reach, combing what it moves.
const FINE_SHADER_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;

/// A premultiplied sRGB-encoded colour (extended: a wide-gamut CSS colour has components outside [0, 1]) in the
/// linear working space (docs/decisions/colour.md#blending).
fn space(c: Rgba) -> Rgba {
    if c[3] <= 0.0 {
        return c;
    }
    let lin = |v: f32| {
        let v = v / c[3];
        let a = v.abs();
        let l = if a <= 0.04045 {
            a / 12.92
        } else {
            ((a + 0.055) / 1.055).powf(2.4)
        };
        l.copysign(v) * c[3]
    };
    [lin(c[0]), lin(c[1]), lin(c[2]), c[3]]
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct BoxData {
    inv: [f32; 4],
    inv_t: [f32; 4],
    bounds: [f32; 4],
    size: [f32; 4],
    fill: Rgba,
    stroke: Rgba,
    paints: [f32; 4],
    /// a picture's: the box's space to its texture (a b c d, then e f), where it lies in the box (x0 y0 x1 y1).
    /// Pictures share the boxes' buffer: a fifth storage buffer would be past what downlevel devices promise.
    uv: [f32; 4],
    uv_t: [f32; 4],
    dest: [f32; 4],
    original: [f32; 4],
    /// a picture's colour space transform: its source's transfer and primaries ids, its target's (0 0: the working
    /// space); its strength is `original.w`
    cst: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct PathData {
    bounds: [f32; 4],
    ranges: [u32; 4],
    fill: Rgba,
    stroke: Rgba,
    extra: [f32; 4],
    m: [f32; 4],
    mt: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct LayerData {
    origins: [f32; 4],
    inv: [f32; 4],
    inv_t: [f32; 4],
    bounds: [f32; 4],
    clip: [f32; 4],
    /// the clip's corner radii: top left, top right, bottom right, bottom left
    corners: [f32; 4],
    /// Motion blur displacement at the origin (x, y) and maximum travel in screen pixels.
    streak: [f32; 4],
    /// Change in that displacement per pixel right and down.
    gradient: [f32; 4],
    /// a grade: white balance gains (linear) and 2^exposure
    grade: [f32; 4],
    /// contrast (1 + c), saturation, the LUT's share, the graded picture's share (0: no grade)
    grade2: [f32; 4],
    /// LUT offset and size (0: none), then the source and mask blending spaces.
    lut: [f32; 4],
    lut_min: [f32; 4],
    lut_max: [f32; 4],
    /// turned in depth: from frame pixels to the flat layer's (3 × 3, row by row; w of the last row 1 when set)
    warp0: [f32; 4],
    warp1: [f32; 4],
    warp2: [f32; 4],
    /// The backdrop crop origin and whether to use soft light instead of overlay.
    backdrop: [f32; 4],
    /// a grade's levels-and-curve table and gradient map (where each starts in the segment buffer, plus 1; 0: none)
    /// and its threshold (negative: none)
    tone: [f32; 4],
}

impl LayerData {
    /// A sample can only land within half the cap of the drawing. On that expanded
    /// rectangle each affine component reaches its extremes at the corners.
    fn streak_reach(&self, area: [f32; 4]) -> [f32; 2] {
        let [dx, dy, cap, _] = self.streak;
        if cap == 0. {
            return [0.; 2];
        }
        if self.gradient == [0.; 4] {
            let k = 0.5 * (cap / dx.hypot(dy)).min(1.);
            return [dx.abs() * k, dy.abs() * k];
        }
        let [a, b, c, d] = self.gradient;
        let [left, top, right, bottom] = inflate(area, cap / 2., cap / 2.);
        let mut reach = [0_f32; 2];
        for x in [left, right] {
            for y in [top, bottom] {
                reach[0] = reach[0].max((a * x + c * y + dx).abs());
                reach[1] = reach[1].max((b * x + d * y + dy).abs());
            }
        }
        reach.map(|r| r.min(cap) / 2.)
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Stage {
    Plain,
    /// a masked layer's mask is being drawn
    Mask,
    /// its content is being drawn, one depth past its mask
    Content,
}

#[derive(Clone, Copy)]
struct Open {
    opacity_only: bool,
    target: usize,
    layer: LayerData,
    mode: LayerBlend,
    stage: Stage,
    /// Gaussian blur, standard deviation in screen px
    blur: f32,
    /// what has been drawn into it so far, in frame px (empty until something is)
    area: [f32; 4],
    /// turned in depth: from the flat layer's frame px to where it is seen
    warp: Option<[f64; 9]>,
    /// drawn through this filter (an index into the frame's filters) before its blur
    filter: Option<usize>,
    /// a steady element's layer
    cached: Option<crate::layer_cache::CachedLayer>,
}

const EMPTY: [f32; 4] = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];

fn union(a: [f32; 4], b: [f32; 4]) -> [f32; 4] {
    [
        a[0].min(b[0]),
        a[1].min(b[1]),
        a[2].max(b[2]),
        a[3].max(b[3]),
    ]
}

fn meet(a: [f32; 4], b: [f32; 4]) -> [f32; 4] {
    [
        a[0].max(b[0]),
        a[1].max(b[1]),
        a[2].min(b[2]),
        a[3].min(b[3]),
    ]
}

fn inflate(a: [f32; 4], x: f32, y: f32) -> [f32; 4] {
    [
        (a[0] - x).floor(),
        (a[1] - y).floor(),
        (a[2] + x).ceil(),
        (a[3] + y).ceil(),
    ]
}

fn is_empty(a: [f32; 4]) -> bool {
    a[0] >= a[2] || a[1] >= a[3]
}

/// What a draw covers adds to the layer it goes into.
fn grow(open: &mut [Open], b: [f32; 4]) {
    if let Some(o) = open.last_mut() {
        o.area = union(o.area, b);
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Box,
    Path,
    /// laid over its parent from the layer texture at this target, in a blend mode
    Layer(usize, usize),
    /// as Layer, through the mask in a separate target
    Masked(usize, usize, usize),
    /// A blend that reads the backdrop, with source, optional mask and backdrop targets.
    Blend(usize, Option<usize>, usize),
    /// a picture, sampled from the texture of this picture id
    Picture(u64, u64, PictureShader),
    /// one direction of a Gaussian blur, read from the texture at this target
    Blur(usize),
    /// the texture at this target averaged into a smaller one, a texel for each `scale` × `scale` px
    Shrink(usize),
    /// the small texture at this target drawn back at full size, between its texels
    Grow(usize),
    /// a filter's shader over the layer it reads ([`FilterJob`]), drawn once in its bounds
    Filter(usize),
}

/// A plain layer draw, converting only if the two attachment spaces differ.
fn resolve(
    passes: &mut Vec<Pass>,
    layers: &mut Vec<LayerData>,
    source: usize,
    target: usize,
    bounds: [f32; 4],
) {
    let i = layers.len() as u32;
    layers.push(LayerData {
        inv_t: [0.0, 0.0, 1.0, 1.0],
        bounds,
        ..bytemuck::Zeroable::zeroed()
    });
    passes.push(Pass {
        target,
        clear: Some([0.0; 4]),
        draws: vec![(Kind::Layer(source, 0), i..i + 1)],
    });
}

/// A filter drawn this frame: its pipeline (by key), the layer it reads, the bounds it draws in (frame px), its uniforms.
struct FilterJob {
    key: u64,
    from: usize,
    bounds: [f32; 4],
    filter: usize,
    steps: Vec<StepJob>,
}

/// A step of a filter drawn this frame: its pipeline, the pixels it draws, and its picture's place in
/// [`Renderer::steps`].
struct StepJob {
    key: u64,
    size: [u32; 2],
    picture: StepKey,
}

/// A step's picture: which step of its filter draws it, and its size. Filters are drawn one after another, so two of one
/// frame share it.
type StepKey = (usize, u32, u32);

/// A step's picture is this many pixels or a multiple along each side, so a layer that grows a little keeps it.
const STEP_GRAIN: u32 = 64;

/// What a filter's shader, or a step's, is drawn with: its uniforms, then the steps' pictures it reads, if any.
struct FilterGroups {
    uniforms: wgpu::BindGroup,
    pictures: Option<wgpu::BindGroup>,
}

impl FilterGroups {
    /// Binds them for a draw: the uniforms, the layer's picture when the shader reads it, then the steps'.
    fn set(&self, rp: &mut wgpu::RenderPass, layer: Option<&wgpu::BindGroup>) {
        rp.set_bind_group(0, &self.uniforms, &[]);
        for (i, g) in layer.into_iter().chain(&self.pictures).enumerate() {
            rp.set_bind_group(i as u32 + 1, g, &[]);
        }
    }
}

/// A picture's texture on the GPU, kept while frames draw it.
/// Spare picture textures kept for reuse ([`Renderer::uploaded`]), at the least.
const SPARE: usize = 4;
/// Frames drawn over which the pictures copied say how many spare textures are kept: a clip of 24 frames a second has a
/// new one every tenth frame of a 240 Hz display.
const COPIES: usize = 16;

/// The bytes of pictures an export hands the GPU before it waits for it: what they went through is held until then.
const LOADED: u64 = 128 << 20;

/// Lets a texture the renderer made go now. wgpu frees a dropped texture's memory natively, but its WebGPU backend does
/// nothing on drop: the browser holds the memory until its garbage collector finds the texture, and with four 1080p
/// clips the preview let go of about 37 MiB a frame, so the GPU process climbed to several GB between collections
/// (#1495's follow-up, measured in WebView2). The work already submitted that reads it still completes.
fn discard(texture: wgpu::Texture) {
    texture.destroy();
}

struct Texture {
    texture: wgpu::Texture,
    /// a copy of the picture's pixels (not a texture on its decoder's buffer): it can take another picture's
    copied: bool,
    /// what it was made from: a texture on a decoder's buffer aliases that buffer, which must not go back to the
    /// decoder while the GPU may read it (none: a picture file's, or a `<Shader>`'s, drawn on the GPU)
    source: Option<std::sync::Arc<crate::media::Picture>>,
    group: wgpu::BindGroup,
    /// its mip chain, for a picture drawn at under half its size ([`Renderer::mipped`]), bound in `group`'s place
    mips: Option<(wgpu::Texture, wgpu::BindGroup)>,
    /// how many halvings of its picture its largest level is, in an export ([`Renderer::reduced`]): its levels are then
    /// this texture's own, bound in `group`
    reduced: Option<u32>,
    /// the last frame that drew it
    used: u64,
}

/// What a frame's pictures are made with, not yet submitted.
struct Recording {
    enc: wgpu::CommandEncoder,
    passes: usize,
    /// spare textures of [`Renderer::spare`] are read and written on `enc`: pixels the queue writes go into them before
    /// all of it, so it is submitted first
    spares: bool,
}

impl Recording {
    fn new(device: &wgpu::Device) -> Self {
        Self {
            enc: device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("moga-gpu pictures"),
            }),
            passes: 0,
            spares: false,
        }
    }
}

/// The texture id a `<Shader>`'s job draws into: apart from every picture's (a picture's id never has the top bit).
fn shader_id(job: &crate::ShaderJob) -> u64 {
    job.key | 1 << 63
}

/// The texture id of an `<Html>` page's frame: its key in a range no picture or shader uses, `apart` in one of its own
/// ([`Renderer::with_outside`]).
fn outside_id(job: &crate::OutsideJob, apart: bool) -> u64 {
    (job.key & !(0b111 << 61)) | 1 << 62 | u64::from(apart) << 61
}

/// One render pass: a target (0 the frame, then one per push or scratch texture), cleared or kept, and its draws in order.
struct Pass {
    target: usize,
    clear: Option<Rgba>,
    draws: Vec<(Kind, Range<u32>)>,
}

impl Pass {
    fn record(&mut self, kind: Kind, range: Range<u32>) {
        match self.draws.last_mut() {
            Some((k, r)) if *k == kind && r.end == range.start => r.end = range.end,
            _ => self.draws.push((kind, range)),
        }
    }
}

/// Multiply as shaders.wgsl `blend_mode` reads it, after the modes of `LayerBlend::backdrop_code`.
const MULTIPLY_CODE: f32 = 15.0;

/// A frame Media Foundation shared, and its planes opened on the renderer's device (`windows_surface`).
#[cfg(windows)]
type Opened = (
    std::sync::Weak<crate::media::windows::Shared>,
    [wgpu::Texture; 2],
);

pub struct Renderer {
    layer_batching: bool,
    /// why the last frame asked for was not drawn ([`Renderer::refused_frame`])
    refused_frame: Option<String>,
    /// the command buffers the system had stopped when what is kept here was last let go of ([`Renderer::recover`])
    stopped: u64,
    /// how much of a frame one submission holds ([`submissions`]); a test makes it smaller
    most: Load,
    /// the passes the GPU may still have to draw
    flight: submissions::Flight,
    /// keeps a picture only at the sizes it is drawn at ([`Renderer::for_export`])
    export: bool,
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    group0: wgpu::BindGroupLayout,
    group1: wgpu::BindGroupLayout,
    boxes: wgpu::RenderPipeline,
    paths: wgpu::RenderPipeline,
    /// by blend mode: normal, multiply, screen, add
    layers: [wgpu::RenderPipeline; 4],
    masked: [wgpu::RenderPipeline; 4],
    /// the blend modes that read their backdrop
    blend: pipelines::Apart,
    srgb_pictures: std::sync::OnceLock<wgpu::RenderPipeline>,
    pictures: std::sync::OnceLock<wgpu::RenderPipeline>,
    /// pictures read through the project's colour configuration
    config_pictures: pipelines::Apart,
    with_picture: wgpu::PipelineLayout,
    blur: wgpu::RenderPipeline,
    /// a wide blur's picture averaged into a small texture, and the blurred small one drawn back ([`blur_scale`])
    shrink: wgpu::RenderPipeline,
    grow: wgpu::RenderPipeline,
    group2: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    /// pictures' textures by picture id
    textures: HashMap<u64, Texture>,
    /// textures pictures were copied into and no longer drawn, to copy the next ones of their size into: a video's
    /// frames come one a frame, and making a texture for each cost about a millisecond at 1080p
    spare: Vec<wgpu::Texture>,
    /// pictures copied into a texture in each of the last frames drawn, by the frame's number
    copies: [usize; COPIES],
    /// the pass that draws a picture's mip chain, by the chain's format
    mip_pipes: HashMap<wgpu::TextureFormat, wgpu::RenderPipeline>,
    /// the pass that turns NV12 frames into RGB, made when the first comes
    yuv: Option<crate::yuv::Yuv>,
    /// the buffers decoders stage frames in for this device (`media::staging`)
    staging: std::sync::Arc<crate::media::staging::Ring>,
    frame: u64,
    observation: Option<Box<Observation>>,
    layout_budget_percent: u32,
    /// the present pass, by the format it writes (the window's, and [`Renderer::target`]'s)
    presents: HashMap<(wgpu::TextureFormat, bool), wgpu::RenderPipeline>,
    /// NVDEC's frames copied into this device's memory on the GPU (`linux_surface`); None when this device cannot take
    /// them, or once it failed to
    #[cfg(all(feature = "libav", target_os = "linux"))]
    cuda: Option<crate::linux_surface::Link>,
    /// decoded frames shared by Media Foundation, opened on this device, by their key; None when this device cannot
    /// open them (`windows_surface::enable`)
    #[cfg(windows)]
    opened: Option<HashMap<u64, Opened>>,
    shader: wgpu::ShaderModule,
    with_layer: wgpu::PipelineLayout,
    /// the colour space frames leave in (`crate::colour`); 8-bit sRGB unless set. [`Renderer::target`] makes
    /// textures in its format.
    pub output: Output,
    /// the project's working space (`crate::colour::Working`); BT.709's unless set (`working` in the protocol)
    pub working: crate::colour::Working,
    stack: HashMap<Slot, Surface>,
    /// steady elements' layers kept between frames (`layer_cache`)
    layer_cache: crate::layer_cache::Layers,
    /// the view uniform and the boxes, paths, segments and layers, kept between frames
    buffers: [Option<wgpu::Buffer>; 5],
    group: Option<wgpu::BindGroup>,
    /// OpenColorIO conversions' programs, bound with the frame (`programs`)
    programs: programs::Programs,
    /// where the display view's program starts (docs/decisions/colour.md#views): run once on the finished frame by
    /// the present pass in place of the output transform, so what leaves is that display's code values
    view: Option<u32>,
    /// the RGBA16F target `draw_working` presents a frame through the view into, kept between frames of a size
    viewed: Option<wgpu::Texture>,
    /// `<Shader>`s' pipelines by their WGSL, and the layout of the uniform block each reads
    shader_pipes: HashMap<u64, wgpu::RenderPipeline>,
    shader_group: wgpu::BindGroupLayout,
    /// filters' steps' pictures, each with the frame that last drew it
    steps: HashMap<StepKey, (wgpu::Texture, wgpu::TextureView, u64)>,
    /// the layout of `n` steps' pictures and their sampler, by `n`
    step_groups: HashMap<usize, wgpu::BindGroupLayout>,
    shader_vs: wgpu::ShaderModule,
    /// what draws `<Html>` pages (`crate::outside`); none: they draw nothing, with a note
    pub outside: Option<Box<dyn crate::outside::OutsideRenderer>>,
    /// `outside` stands in for the one before ([`Renderer::with_outside`])
    outside_apart: bool,
    /// how long a page's frame may take: an export's exact frame unless set
    pub outside_mode: crate::outside::Mode,
    /// what went wrong drawing pages, in order (an export fails on any); a page with no renderer is noted once
    pub outside_errors: Vec<String>,
    /// pages' frames asked for so far: drawn at the time asked for, and kept from before (a late preview frame)
    pub outside_fresh: usize,
    pub outside_stale: usize,
    /// and an earlier frame than asked, newer than the one before (a late preview page moving on)
    pub outside_behind: usize,
    /// what each page of the last frame drawn gave, in the frame's order
    pub outside_got: Vec<(String, crate::outside::Got)>,
    pub notes: Vec<String>,
}

/// What a renderer is made of that takes long to make: its shaders, compiled, and the layouts they are read through.
/// None of it belongs to a thread, so [`Making`] has it made on one of its own.
struct Kit {
    group0: wgpu::BindGroupLayout,
    group1: wgpu::BindGroupLayout,
    group2: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    shader: wgpu::ShaderModule,
    shader_group: wgpu::BindGroupLayout,
    shader_vs: wgpu::ShaderModule,
    with_layer: wgpu::PipelineLayout,
    with_picture: wgpu::PipelineLayout,
    boxes: wgpu::RenderPipeline,
    paths: wgpu::RenderPipeline,
    layers: [wgpu::RenderPipeline; 4],
    masked: [wgpu::RenderPipeline; 4],
    blend: pipelines::Apart,
    blur: wgpu::RenderPipeline,
    shrink: wgpu::RenderPipeline,
    grow: wgpu::RenderPipeline,
    pictures: std::sync::OnceLock<wgpu::RenderPipeline>,
    config_pictures: pipelines::Apart,
    presents: HashMap<(wgpu::TextureFormat, bool), wgpu::RenderPipeline>,
    programs: programs::Programs,
}

impl Kit {
    /// `blend_ready` is told what draws the blend modes that read their backdrop, which nothing makes yet; `between` is
    /// [`pipelines::made`]'s.
    fn new(
        device: &wgpu::Device,
        output: wgpu::TextureFormat,
        blend_ready: impl FnOnce(&pipelines::Apart),
        between: &mut dyn FnMut(),
    ) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("moga-gpu"),
            source: wgpu::ShaderSource::Wgsl(shaders().into()),
        });
        let storage = |binding| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
            ty: wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Storage { read_only: true },
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        };
        let group0 = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("moga-gpu frame"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: true,
                        min_binding_size: None,
                    },
                    count: None,
                },
                storage(1),
                storage(2),
                storage(3),
                storage(4),
                wgpu::BindGroupLayoutEntry {
                    binding: 5,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });
        let group2 = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("moga-gpu picture"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("moga-gpu picture"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            // between two levels of a picture's mip chain (pictures.wgsl picks the level)
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            ..Default::default()
        });
        let group1 = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("moga-gpu layer"),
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
        let flat = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[Some(&group0)],
            immediate_size: 0,
        });
        let with_layer = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[Some(&group0), Some(&group1)],
            immediate_size: 0,
        });
        let with_picture = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[Some(&group0), Some(&group2), Some(&group2)],
            immediate_size: 0,
        });
        let pipeline = |layout, vs, fs, format, blend| {
            render_pipeline(device, &shader, layout, vs, fs, format, blend)
        };
        let over = Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING);
        // a `<Shader>`: one triangle over its texture, its fragment shader reading one uniform block
        let shader_group = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("moga-gpu shader uniforms"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let shader_vs = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("moga-gpu shader vs"),
            source: wgpu::ShaderSource::Wgsl(
                "@vertex fn main(@builtin(vertex_index) i: u32) -> @builtin(position) vec4<f32> {\n\
                   let p = vec2<f32>(f32((i << 1u) & 2u), f32(i & 2u));\n\
                   return vec4<f32>(p * 2.0 - 1.0, 0.0, 1.0);\n\
                 }\n"
                    .into(),
            ),
        });
        let with_mask = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[Some(&group0), Some(&group1), Some(&group1)],
            immediate_size: 0,
        });
        // premultiplied: multiply drops the term for where the backdrop is transparent, exact over an opaque one; over
        // any other it is drawn as the modes that read the backdrop are (MULTIPLY_CODE)
        let modes = |op: wgpu::BlendComponent| {
            Some(wgpu::BlendState {
                color: op,
                alpha: wgpu::BlendComponent::OVER,
            })
        };
        let comp = |src, dst| wgpu::BlendComponent {
            src_factor: src,
            dst_factor: dst,
            operation: wgpu::BlendOperation::Add,
        };
        use wgpu::BlendFactor as F;
        let blends = [
            over,
            modes(comp(F::Dst, F::OneMinusSrcAlpha)),
            modes(comp(F::One, F::OneMinusSrc)),
            modes(comp(F::One, F::One)),
        ];
        let with_backdrop = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[Some(&group0), Some(&group1), Some(&group1), Some(&group1)],
            immediate_size: 0,
        });
        let blend = pipelines::Apart::blend(device, &shader, &with_backdrop);
        // told before the others are made, so a film that needs it waits no longer than were it one of them
        blend_ready(&blend);
        // The presents without a display view: a frame that has one makes its own ([`Renderer::present_for`]). On the
        // web a pipeline takes the browser long enough to stall even a vector-only preview, so pictures' and the
        // presents are left to the first frame that draws one.
        let native = crate::parallel::threads();
        let formats: Vec<_> = [output, FORMAT].into_iter().filter(|_| native).collect();
        let [boxes, paths, layers, masked, picture, blurs, presents] = pipelines::made(
            device,
            vec![
                Box::new(|| vec![pipeline(&flat, "box_vs", "box_fs", WORK, over)]),
                Box::new(|| vec![pipeline(&flat, "path_vs", "path_fs", WORK, over)]),
                Box::new(|| {
                    blends
                        .map(|b| pipeline(&with_layer, "layer_vs", "layer_fs", WORK, b))
                        .into()
                }),
                Box::new(|| {
                    blends
                        .map(|b| pipeline(&with_mask, "layer_vs", "masked_fs", WORK, b))
                        .into()
                }),
                Box::new(|| {
                    let tagged = PictureShader::Tagged;
                    let make = || pipelines::picture(device, &shader, &with_picture, tagged);
                    native.then(make).into_iter().collect()
                }),
                Box::new(|| {
                    ["blur_fs", "shrink_fs", "grow_fs"]
                        .map(|fs| pipeline(&with_layer, "layer_vs", fs, WORK, None))
                        .into()
                }),
                Box::new(|| {
                    formats
                        .iter()
                        .map(|f| present_pipeline(device, &shader, &with_layer, *f, false))
                        .collect()
                }),
            ],
            between,
        )
        .try_into()
        .expect("a result a job");
        let [boxes] = exactly(boxes);
        let [paths] = exactly(paths);
        let [blur, shrink, grow] = exactly(blurs);
        let (layers, masked) = (exactly(layers), exactly(masked));
        let pictures = picture
            .into_iter()
            .next()
            .map_or_else(Default::default, Into::into);
        let presents = formats.iter().map(|f| (*f, false)).zip(presents).collect();
        let config_pictures = pipelines::Apart::config(device, &shader, &with_picture);
        Self {
            group0,
            group1,
            group2,
            sampler,
            shader,
            shader_group,
            shader_vs,
            with_layer,
            with_picture,
            boxes,
            paths,
            layers,
            masked,
            blend,
            blur,
            shrink,
            grow,
            pictures,
            config_pictures,
            presents,
            programs: programs::Programs::new(device),
        }
    }
}

/// How decoded frames reach a renderer's device without a copy through memory. A clip opened before its device is
/// shared hands its first frames over in memory.
struct Decoders {
    staging: std::sync::Arc<crate::media::staging::Ring>,
    #[cfg(windows)]
    opened: Option<HashMap<u64, Opened>>,
    #[cfg(all(feature = "libav", target_os = "linux"))]
    cuda: Option<crate::linux_surface::Link>,
}

impl Decoders {
    fn share(device: &wgpu::Device, queue: &wgpu::Queue) -> Self {
        Self {
            staging: crate::media::staging::share(device, queue),
            #[cfg(windows)]
            opened: crate::windows_surface::enable(device).then(HashMap::new),
            #[cfg(all(feature = "libav", target_os = "linux"))]
            cuda: crate::linux_surface::Link::new(device),
        }
    }
}

/// A renderer being made while its host does something else: opens the film's clips, asks for its pages. It ends as
/// what the device refused, where its backend could not build a shader or pipeline (D3D12's compiler refusing one,
/// #2262): made with [`Renderer::with_output`] such a renderer draws nothing, and only the device's uncaptured-error
/// handler hears why. Its shaders take D3D12's compiler most of a second at every start (#2401), and Vulkan's drivers
/// as long the first time. They are compiled on a thread of their own where the driver bears it
/// ([`pipelines::on_threads`]); elsewhere on the host's, in [`Making::take`], which lets the host in between one and
/// the next.
#[cfg(not(target_arch = "wasm32"))]
pub struct Making {
    device: wgpu::Device,
    queue: wgpu::Queue,
    output: wgpu::TextureFormat,
    /// what its thread answers; None where [`Making::take`] makes it
    kit: Option<std::sync::mpsc::Receiver<Result<Kit, Refused>>>,
    blend: pipelines::Awaited,
    decoders: Option<Decoders>,
}

#[cfg(not(target_arch = "wasm32"))]
impl Making {
    /// Starts making a renderer whose frames go out in `output`, its device shared with the decoders at once, so clips
    /// opened meanwhile hand their frames to it. `done` is called once [`Making::take`] has an answer of a thread's.
    pub fn start(
        device: wgpu::Device,
        queue: wgpu::Queue,
        output: wgpu::TextureFormat,
        done: impl FnOnce() + Send + 'static,
    ) -> Self {
        let blend = pipelines::Awaited::default();
        let decoders = Some(Decoders::share(&device, &queue));
        let kit = pipelines::on_threads(&device).then(|| {
            let (send, kit) = std::sync::mpsc::channel();
            let (on, awaited) = (device.clone(), blend.clone());
            let make = move || {
                let _ = send.send(Self::make(&on, output, &awaited, &mut || {}));
                done();
            };
            crate::parallel::spawn("moga-gpu-renderer".into(), make)
                .expect("a thread to make the renderer on");
            kit
        });
        Self {
            device,
            queue,
            output,
            kit,
            blend,
            decoders,
        }
    }

    /// `between` runs outside the error scopes and its panics go on: what goes wrong there is its host's own, not the
    /// device refusing the renderer.
    fn make(
        device: &wgpu::Device,
        output: wgpu::TextureFormat,
        blend: &pipelines::Awaited,
        between: &mut dyn FnMut(),
    ) -> Result<Kit, Refused> {
        let mut refused = None;
        let mut in_host = false;
        let made = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            // native wgpu answers its error scopes as they pop, and tells an error to those of the thread it is on
            let mut scopes = Some(Scopes::open(device));
            let mut close = |scopes: &mut Option<Scopes>| {
                let error = scopes.take().and_then(|s| pollster::block_on(s.close()));
                refused = refused.take().or(error);
            };
            let kit = Kit::new(device, output, |made| blend.ready(made), &mut || {
                close(&mut scopes);
                in_host = true;
                between();
                in_host = false;
                scopes = Some(Scopes::open(device));
            });
            close(&mut scopes);
            kit
        }));
        match made {
            Ok(kit) => refused.map_or(Ok(kit), Err),
            Err(panic) if in_host => std::panic::resume_unwind(panic),
            // its host is told of a panic here as of a refusal: it would wait for an answer that never comes
            Err(_) => Err(Refused {
                message: "making its shaders panicked".into(),
                memory: false,
            }),
        }
    }

    /// As [`Renderer::expect_blend_modes`], for the renderer being made.
    pub fn expect_blend_modes(&self) {
        self.blend.expect();
    }

    /// The renderer, or what the device refused while making it, once: None while its thread is still making it. Where
    /// it has none it is made here, `between` called after each few pipelines.
    pub fn take(&mut self, between: &mut dyn FnMut()) -> Option<Result<Renderer, Refused>> {
        let kit = match &self.kit {
            Some(kit) => kit.try_recv().ok()?,
            None if self.decoders.is_none() => return None,
            None => Self::make(&self.device, self.output, &self.blend, between),
        };
        let decoders = self.decoders.take()?;
        let (device, queue) = (self.device.clone(), self.queue.clone());
        Some(kit.map(|kit| Renderer::of(device, queue, kit, decoders)))
    }
}

impl Renderer {
    pub fn new(device: wgpu::Device, queue: wgpu::Queue) -> Self {
        Self::with_output(device, queue, FORMAT)
    }

    /// Where an OpenColorIO conversion's program starts in the shaders' `colour_programs`, for a primitive to run it
    /// with (`ocio.wgsl` `ocio_run`): added the first time it is asked for, then kept for the renderer's life.
    pub fn colour_program(&mut self, program: &crate::ocio::Program) -> u32 {
        self.programs.start(&self.device, &self.queue, program)
    }

    /// Has what draws pictures read through a colour configuration made by the time one comes, off this thread: for a
    /// project that has one ([`crate::media::Media::has_colour_config`]). Without this the first such picture waits.
    pub fn expect_colour_config(&self) {
        let _ = self.config_pictures.make();
    }

    /// Has what draws the blend modes that read their backdrop made by the time one comes: for a film that may use one
    /// (moga-format `Comp::may_read_backdrop`). Most films never do, and D3D12's compiler takes up to a second over it
    /// at every start (#2712). Without this the first frame that draws with one waits.
    pub fn expect_blend_modes(&self) {
        self.blend.expect();
    }

    /// As [`Renderer::expect_blend_modes`], for a person who may pick one but has not: only where this thread is not
    /// held up for it. On Vulkan it is left to the first frame that draws with one.
    pub fn offer_blend_modes(&self) {
        let _ = self.blend.make();
    }

    /// The display view a frame leaves through (docs/decisions/colour.md#views; [`Prims::view`], the painter's), or
    /// None for the output transform of section 2. Its program converts the working space to the display's code
    /// values (moga-format `Config::view_processor`); the present pass runs it once on the finished frame, straight
    /// colour, alpha kept, and writes the codes as they are, and [`Renderer::draw_working`] hands the encoder those
    /// codes. A program is uploaded the first time only.
    fn view_for(&mut self, prims: &Prims) {
        self.view = prims.view.as_deref().map(|p| self.colour_program(p));
    }

    /// True when the last frame drawn left as a display view's code values rather than through [`Renderer::output`]'s
    /// transform: an encoder takes them as they are (`encode::Convert::new` `encoded`).
    pub fn delivers_codes(&self) -> bool {
        self.view.is_some()
    }

    /// A renderer whose frames go out in `output`, the format of a window's surface (Bgra8Unorm on most), rather than
    /// [`FORMAT`]. [`Renderer::target`] still makes [`FORMAT`] textures, for reading back.
    pub fn with_output(
        device: wgpu::Device,
        queue: wgpu::Queue,
        output: wgpu::TextureFormat,
    ) -> Self {
        let decoders = Decoders::share(&device, &queue);
        Self::of(
            device.clone(),
            queue,
            Kit::new(&device, output, |_| {}, &mut || {}),
            decoders,
        )
    }

    fn of(device: wgpu::Device, queue: wgpu::Queue, kit: Kit, decoders: Decoders) -> Self {
        let known = stopped(&queue);
        let Kit {
            group0,
            group1,
            group2,
            sampler,
            shader,
            shader_group,
            shader_vs,
            with_layer,
            with_picture,
            boxes,
            paths,
            layers,
            masked,
            blend,
            blur,
            shrink,
            grow,
            pictures,
            config_pictures,
            presents,
            programs,
        } = kit;
        let Decoders {
            staging,
            #[cfg(windows)]
            opened,
            #[cfg(all(feature = "libav", target_os = "linux"))]
            cuda,
        } = decoders;
        Self {
            staging,
            device,
            queue,
            group0,
            group1,
            boxes,
            paths,
            layers,
            masked,
            blend,
            pictures,
            srgb_pictures: Default::default(),
            config_pictures,
            with_picture,
            blur,
            shrink,
            grow,
            group2,
            sampler,
            textures: HashMap::new(),
            spare: Vec::new(),
            copies: [0; COPIES],
            mip_pipes: HashMap::new(),
            yuv: None,
            frame: 0,
            observation: None,
            layout_budget_percent: 100,
            layer_batching: true,
            refused_frame: None,
            stopped: known,
            most: Load::MOST,
            flight: submissions::Flight::default(),
            presents,
            #[cfg(windows)]
            opened,
            #[cfg(all(feature = "libav", target_os = "linux"))]
            cuda,
            shader,
            with_layer,
            output: Output::Srgb,
            working: crate::colour::Working::BT709,
            stack: HashMap::new(),
            export: false,
            layer_cache: crate::layer_cache::Layers::new(crate::memory::Ledger::shared()),
            buffers: Default::default(),
            group: None,
            programs,
            view: None,
            viewed: None,
            shader_pipes: HashMap::new(),
            shader_group,
            steps: HashMap::new(),
            step_groups: HashMap::new(),
            shader_vs,
            outside: None,
            outside_apart: false,
            outside_mode: crate::outside::Mode::Export,
            outside_errors: vec![],
            outside_fresh: 0,
            outside_stale: 0,
            outside_behind: 0,
            outside_got: vec![],
            notes: vec![],
        }
    }

    /// The layers this renderer keeps, for the painter painting its frames ([`crate::Painter::kept_layers`]): a
    /// steady element whose layer is kept is then not painted at all.
    pub fn kept_layers(&self) -> std::sync::Arc<crate::layer_cache::KeptKeys> {
        self.layer_cache.keys.clone()
    }

    /// What lets those layers go from another thread while this renderer draws nothing.
    pub fn layer_shed(&self) -> crate::layer_cache::LayerShed {
        self.layer_cache.shed()
    }

    /// The room steady elements' sampled items take in this renderer's ledger.
    pub(crate) fn steady_room(&self) -> std::sync::Arc<crate::layer_cache::SteadyRoom> {
        self.layer_cache.steady.clone()
    }

    /// Draws an export: a picture is kept at the sizes it is drawn at, and uploaded again when it is drawn larger, which
    /// a preview has no time for in the middle of a play.
    pub fn for_export(&mut self) {
        self.export = true;
    }

    /// How the layer cache has done since the renderer was made.
    pub fn layer_stats(&self) -> crate::layer_cache::LayerStats {
        self.layer_cache.stats
    }

    /// Charges the layer cache to `ledger` (the process's by default), letting go of those kept so far.
    pub fn set_layer_ledger(&mut self, ledger: std::sync::Arc<crate::memory::Ledger>) {
        self.layer_cache.set_ledger(ledger);
    }

    /// Lets go of every layer the layer cache keeps.
    pub fn forget_layers(&mut self) {
        self.layer_cache.clear();
    }

    /// Lets go of the textures of the pictures drawn last and the spare ones of their sizes, for a preview that rests on
    /// a kept frame and whose clips have moved to other files: they go some draws after their last one otherwise, and
    /// none may come. A picture drawn again is uploaded again.
    pub fn let_go_of_pictures(&mut self) {
        self.textures.clear();
        self.spare.clear();
        #[cfg(windows)]
        crate::media::windows::free_frames();
        // the imports of those let go (`shared_texture`)
        #[cfg(windows)]
        if let Some(opened) = &mut self.opened {
            opened.retain(|_, (keep, _)| keep.strong_count() > 0);
        }
        // the device frees what nothing holds when it is polled
        let _ = self.device.poll(wgpu::PollType::Poll);
        #[cfg(windows)]
        crate::media::windows::free_closed();
    }

    /// Lets go of every texture kept for a next frame, when none is expected soon. The compiled programs stay: they are
    /// what the next frame would wait for.
    pub fn let_go_of_all(&mut self) {
        self.stack.clear();
        self.steps.clear();
        self.layer_cache.clear();
        (self.viewed, self.yuv) = (None, None);
        self.let_go_of_pictures();
    }

    /// How many frames it has drawn.
    pub fn drawn_frames(&self) -> u64 {
        self.frame
    }

    /// Lets go of what only the next frame of a film that plays has a use for, when none is coming: the spare textures,
    /// those of the frame before, and the clips', whose next frame is another picture. What else is on screen stays:
    /// twenty photos would be uploaded again at the first move of the playhead.
    pub fn let_go_of_passing_pictures(&mut self) {
        let frame = self.frame;
        self.let_go(|_, t| t.source.is_none() && t.used == frame);
        self.spare.drain(..).for_each(discard);
        // the device frees what nothing holds when it is polled
        let _ = self.device.poll(wgpu::PollType::Poll);
    }

    /// A texture a frame can be drawn into, then read back or shown: in [`FORMAT`] for an sRGB output, in
    /// RGBA16F (encoded values of the output's space) for any other.
    pub fn target(&self, width: u32, height: u32) -> wgpu::Texture {
        self.texture(width, height, self.output.format())
    }

    /// The present pass for a target in `format`, made the first time a frame is presented into one.
    fn present_for(&mut self, format: wgpu::TextureFormat, full: bool) {
        if self.presents.contains_key(&(format, full)) {
            return;
        }
        let p = present_pipeline(&self.device, &self.shader, &self.with_layer, format, full);
        self.presents.insert((format, full), p);
    }

    fn texture(&self, width: u32, height: u32, format: wgpu::TextureFormat) -> wgpu::Texture {
        self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("moga-gpu target"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                | wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        })
    }

    /// Why the last frame drawn was not, when it was not: it held more shapes, paths or layers than one storage
    /// binding of the device holds, or needed the colour configuration's shader and the device refused that, and
    /// nothing was drawn for it; or the device refused it ([`REFUSED`]) or was lost ([`LOST`]).
    pub fn refused_frame(&self) -> Option<&str> {
        self.refused_frame.as_deref()
    }

    /// Has the frame count as refused by the device ([`Renderer::refused_frame`]) when a texture it is drawn through
    /// could not be made.
    pub(crate) fn refuse_frame(&mut self, why: &str) {
        self.refused_frame = Some(format!("{REFUSED}: {why}"));
    }

    /// What is said of the last frame drawn is not of one that may not be drawn at all.
    pub(crate) fn forget_refusal(&mut self) {
        self.refused_frame = None;
    }

    /// What `draw` draws has its pages from `outside`, into textures of their own: a renderer knows which picture it wrote
    /// into a page's texture last, and shows that one again without writing it.
    pub fn with_outside<R>(
        &mut self,
        outside: Box<dyn crate::outside::OutsideRenderer>,
        draw: impl FnOnce(&mut Self) -> R,
    ) -> R {
        let own = self.outside.replace(outside);
        let apart = std::mem::replace(&mut self.outside_apart, true);
        let drawn = draw(self);
        (self.outside, self.outside_apart) = (own, apart);
        drawn
    }

    /// Draws a frame into `view` (a texture of the frame's size: a [`Renderer::target`], or a window's) in
    /// [`Renderer::output`]'s colour space, and submits it.
    pub fn draw(&mut self, prims: &Prims, view: &wgpu::TextureView) {
        self.draw_into(prims, Some(view));
    }

    /// Draws a frame into a [`Renderer::target`] texture: for reading back from a renderer that presents to a surface.
    /// The same as [`Renderer::draw`]: the present pass follows the texture's format.
    pub fn draw_target(&mut self, prims: &Prims, view: &wgpu::TextureView) {
        self.draw_into(prims, Some(view));
    }

    /// Submits the frame without presenting it. The handle shares the renderer's linear, premultiplied
    /// texture. Submit its conversion before drawing the next frame into the same texture.
    /// With a display view ([`Prims::view`]), the frame is presented through it into an RGBA16F texture of its own first,
    /// which is handed over instead: the view's code values, premultiplied.
    pub fn draw_working(&mut self, prims: &Prims) -> wgpu::Texture {
        self.view_for(prims);
        if self.view.is_some() {
            let (w, h) = (prims.width, prims.height);
            let fits = self
                .viewed
                .as_ref()
                .is_some_and(|t| t.width() == w && t.height() == h);
            if !fits {
                self.viewed = Some(self.texture(w, h, wgpu::TextureFormat::Rgba16Float));
            }
            let t = self.viewed.clone().unwrap();
            self.draw_into(prims, Some(&t.create_view(&Default::default())));
            return t;
        }
        self.draw_into(prims, None);
        if self.refused_frame.is_some() {
            // nothing may have been drawn into the stack yet; the caller asks why before it reads this, which is small as
            // it may have been memory
            return self.texture(1, 1, WORK);
        }
        self.stack[&Target::frame(prims.width, prims.height).slot]
            .view
            .texture()
            .clone()
    }

    /// Draws and submits the frame, or says in `refused_frame` why it could not. What the device refuses meanwhile
    /// would go to its uncaptured-error handler, which panics unless a host set another: filling a buffer made as the
    /// device was lost is one such, and it can be lost at any moment. A browser answers only later, so there the
    /// handler has it.
    fn draw_into(&mut self, prims: &Prims, view: Option<&wgpu::TextureView>) {
        #[cfg(target_arch = "wasm32")]
        self.draw_frame(prims, view);
        #[cfg(not(target_arch = "wasm32"))]
        {
            let device = self.device.clone();
            let drawn = refused_while(&device, || self.draw_frame(prims, view));
            if let Err(e) = pollster::block_on(drawn) {
                self.refused_frame = Some(refusal(&self.queue, &e));
                if e.memory {
                    // before the layers go: they are part of what was too much
                    self.layer_cache.refused();
                }
                self.forget();
            }
        }
    }

    /// The command buffers the system had stopped when [`Renderer::recover`] was last asked.
    pub fn known_stopped(&self) -> u64 {
        self.stopped
    }

    /// Whether the system stopped some of the GPU's work ([`stopped`]) since [`Renderer::recover`] was last asked. Known of
    /// a frame once it was waited for.
    pub fn was_stopped(&self) -> bool {
        stopped(&self.queue) != self.stopped
    }

    /// After the system stopped some of the GPU's work: waits for the rest and lets go of what frames keep, any of which
    /// may be what was not drawn. The next frame is drawn whole. Answers how many command buffers were stopped so far.
    pub fn recover(&mut self) -> Result<u64, String> {
        wait(
            &self.device,
            &self.queue,
            wgpu::PollType::Wait {
                submission_index: None,
                timeout: Some(PATIENCE),
            },
        )?;
        self.forget();
        self.stopped = stopped(&self.queue);
        Ok(self.stopped)
    }

    /// [`Renderer::recover`] for a preview, which never waits for the GPU: whether the system stopped some of its work
    /// since asked last, and then lets go of what frames keep. More of what was submitted before may be stopped yet: a
    /// later call says so again.
    pub fn recover_unwaited(&mut self) -> bool {
        let now = stopped(&self.queue);
        let any = now != std::mem::replace(&mut self.stopped, now);
        if any {
            self.forget();
        }
        any
    }

    /// What `draw` draws and reads back, asked again when the system stopped some of the GPU's work meanwhile. `draw`
    /// waits for the GPU before it answers.
    pub async fn whole<T>(
        &mut self,
        mut draw: impl AsyncFnMut(&mut Self) -> Result<T, String>,
    ) -> Result<T, String> {
        for _ in 0..TRIES {
            let drawn = draw(self).await;
            if !self.was_stopped() {
                return drawn;
            }
            self.recover()?;
        }
        Err(STOPPED.into())
    }

    /// Lets go of what frames keep on the GPU: after one the device refused, any of it may be a resource that could not
    /// be made, or a picture or layer never drawn, which the next frame would show as it is.
    fn forget(&mut self) {
        self.buffers = Default::default();
        self.group = None;
        self.stack.clear();
        self.steps.clear();
        self.textures.clear();
        self.spare.clear();
        self.viewed = None;
        self.yuv = None;
        self.mip_pipes.clear();
        self.shader_pipes.clear();
        self.layer_cache.clear();
        self.programs.forget();
    }

    fn draw_frame(&mut self, prims: &Prims, view: Option<&wgpu::TextureView>) {
        self.view_for(prims);
        // A compiler builds the whole OCIO interpreter into a present that may run it, whatever the uniform says:
        // only a view asks for that one.
        let full_output = self.view.is_some();
        // hands back the buffers of frames staged for this device that the GPU has read (`media::staging`), and asks
        // whether the device was lost since the last frame
        if let Err(why) = wait(&self.device, &self.queue, wgpu::PollType::Poll) {
            self.refused_frame = Some(why);
            return;
        }
        if let Some(view) = view {
            self.present_for(view.texture().format(), full_output);
        }
        let (w, h) = (prims.width, prims.height);
        let full = [0.0, 0.0, w as f32, h as f32];
        let (mut boxes, mut paths, mut layers) = (vec![], vec![], vec![]);
        self.programs.fit(&self.device, &self.queue);
        // the colour configuration's inputs its pictures are read through: where each program starts in
        // `colour_programs` (kept once, so a program drawn every frame is uploaded the first time only)
        // and the conversions its colour space transforms end in, found the same way
        let inputs: Vec<(u64, u32)> = prims
            .inputs
            .iter()
            .map(|i| &i.program)
            .chain(prims.cst_targets.iter().map(|p| &**p))
            .map(|p| (p.key(), self.programs.start(&self.device, &self.queue, p)))
            .collect();
        // a picture's colour as picture_fs reads it (uv_t.zw, original.xy): its transfer and primaries
        // (colour::Source::ids), or for one read in a config's space, minus one less its program's start and whether it
        // is a camera's (pictures.wgsl). A program the frame does not carry draws the picture by its tags.
        let ids = |c: crate::colour::Source, tags: crate::colour::Source| -> [f32; 2] {
            match c.input {
                Some(k) => match inputs.iter().find(|(key, _)| *key == k.program) {
                    Some((_, start)) => [-(*start as f32) - 1.0, f32::from(u8::from(k.camera))],
                    None => tags.ids(),
                },
                None => c.ids(),
            }
        };
        // the frame's colour tables go after its path segments, in the same buffer (a stage has only four storage
        // buffers everywhere), one after another (rgb, red fastest); each starts where its entries do
        let mut table = std::borrow::Cow::Borrowed(prims.segments.as_slice());
        // bands' copies of segments may fill half of what a binding holds, so there is room for the rows after them
        let limit = u64::from(self.device.limits().max_storage_buffer_binding_size);
        let most_rows = limit as usize / size_of::<[f32; 4]>() / 2;
        let luts: Vec<(usize, &crate::media::Cube)> = prims
            .luts
            .iter()
            .map(|c| {
                let table = table.to_mut();
                let at = table.len();
                table.extend(c.data.iter().map(|[r, g, b]| [*r, *g, *b, 0.0]));
                (at, &**c)
            })
            .collect();
        // then the grades' tables (crate::tone): where each starts
        let tones: Vec<usize> = prims
            .tones
            .iter()
            .map(|t| {
                let table = table.to_mut();
                let at = table.len();
                table.extend_from_slice(t);
                at
            })
            .collect();
        // and the gradients: kind and stop count, frame pixels to the gradient's space (a b c d, e f), then each stop's
        // colour (sRGB, straight) and place; a box or path names one by where it starts, plus 1 (0: none)
        let gradients: Vec<f32> = prims
            .gradients
            .iter()
            .map(|g| {
                let table = table.to_mut();
                let at = table.len();
                let k = g.from_px.as_coeffs().map(|v| v as f32);
                table.push([g.radial as u32 as f32, g.stops.len() as f32, 0.0, 0.0]);
                table.push([k[0], k[1], k[2], k[3]]);
                table.push([k[4], k[5], 0.0, 0.0]);
                for (place, c) in &g.stops {
                    table.push(*c);
                    table.push([*place, 0.0, 0.0, 0.0]);
                }
                (at + 1) as f32
            })
            .collect();
        let paint = |i: Option<u32>| i.map_or(0.0, |i| gradients[i as usize]);
        self.frame += 1;
        if let Some(o) = self.observation.as_deref_mut() {
            *o = Observation::default();
        }
        if let Err(why) = self.upload(prims) {
            self.refused_frame = Some(why);
            return;
        }
        // the views (gpu/targets.rs) and the present pass draw in the working space the frame was painted for
        self.working = prims.working;
        let working = prims.working;
        // an authored colour (sRGB, premultiplied) in a linear target: linear light, then the working space's
        let linear = |c: Rgba| -> Rgba {
            let l = space(c);
            if working.is_bt709() {
                return l;
            }
            let w = working.from_bt709_rgb([l[0], l[1], l[2]].map(f64::from));
            [w[0] as f32, w[1] as f32, w[2] as f32, l[3]]
        };
        let mut targets = vec![Target::frame(w, h)];
        // Hardware blends in the attachment's values. Keep adjacent draws encoded together, then
        // resolve to the linear working texture (slot zero) for both presentation and video.
        let root = usize::from(prims.blend_space == BlendSpace::Srgb);
        if root != 0 {
            targets.push(Target {
                area: full,
                blend_space: prims.blend_space,
                ..Target::pending(root)
            });
        }
        let mut passes = vec![Pass {
            target: root,
            clear: Some(if root == 0 {
                linear(prims.ground)
            } else {
                prims.ground
            }),
            draws: vec![],
        }];
        // what each open layer is laid over its parent with
        let mut open: Vec<Open> = vec![];
        let mut batch = None;
        // the frame's filters, as their pushes come, and each drawn
        let mut filters: Vec<&crate::FilterOp> = vec![];
        let mut filter_jobs: Vec<FilterJob> = vec![];
        let add = |passes: &mut Vec<Pass>, kind: Kind, index: u32| {
            passes.last_mut().unwrap().record(kind, index..index + 1);
        };
        // inside a cached layer kept already, its ops (painted by a painter that did not ask) are not drawn: the kept
        // texture is laid down at its pop
        let mut skip = 0usize;
        // steady elements' layers drawn this frame to keep: target, name and what was drawn into it
        let mut keeping: Vec<(usize, u128, [f32; 4])> = vec![];
        for op in &prims.ops {
            if skip > 0 {
                match op {
                    Op::Push { .. } => {
                        skip += 1;
                        continue;
                    }
                    Op::Pop => {
                        skip -= 1;
                        if skip > 0 {
                            continue;
                        }
                    }
                    _ => continue,
                }
            }
            let parent = open.last().map_or(root, |p| p.target);
            let space_here = targets[parent].blend_space;
            let ink = |c| {
                if space_here == BlendSpace::Srgb {
                    c
                } else {
                    linear(c)
                }
            };
            match op {
                Op::Box(b) => {
                    let inv = b.transform.inverse();
                    let k = b.transform.as_coeffs();
                    let scale = (k[0] * k[3] - k[1] * k[2]).abs().sqrt().max(1e-6);
                    let face = kurbo::Rect::new(0.0, 0.0, b.size[0] as f64, b.size[1] as f64);
                    let mut rect = b.transform.transform_rect_bbox(face);
                    let mut ranges = [0.0; 4];
                    if let Some(shadows) = &b.shadows {
                        // Two vec4s per shadow, outer first. Keep the same four storage buffers
                        // as a plain box and grow the enclosing layer before it is cropped.
                        let table = table.to_mut();
                        let start = table.len();
                        let mut split = start;
                        for shadow in shadows.iter() {
                            let [x, y] = shadow.offset;
                            if !shadow.inset {
                                let spread = shadow.spread as f64;
                                let shape = face.inflate(spread, spread);
                                if shape.width() <= 0.0 || shape.height() <= 0.0 {
                                    continue;
                                }
                                // CSS blur radius is twice sigma. Include the tail out to four sigma.
                                let reach = 2.0 * shadow.blur as f64;
                                let area = shape.inflate(reach, reach)
                                    + kurbo::Vec2::new(x as f64, y as f64);
                                rect = rect.union(b.transform.transform_rect_bbox(area));
                                split += 2;
                            }
                            table.push([x, y, shadow.blur, shadow.spread]);
                            table.push(ink(shadow.color));
                        }
                        ranges = [start as f32, split as f32, table.len() as f32, 0.0];
                    }
                    let rect = rect.inflate(1.0, 1.0);
                    let (i, t) = coeffs(inv);
                    add(&mut passes, Kind::Box, boxes.len() as u32);
                    let bounds = clamp_bounds(
                        [
                            rect.x0.floor() as f32,
                            rect.y0.floor() as f32,
                            rect.x1.ceil() as f32,
                            rect.y1.ceil() as f32,
                        ],
                        full,
                    );
                    grow(&mut open, bounds);
                    boxes.push(BoxData {
                        inv: i,
                        inv_t: [t[0], t[1], (1.0 / scale) as f32, b.opacity],
                        bounds,
                        size: [b.size[0], b.size[1], b.radius, b.border],
                        fill: ink(b.fill),
                        stroke: ink(b.stroke),
                        paints: [paint(b.paint), paint(b.stroke_paint), 0.0, 0.0],
                        // a box draws no picture: its uv holds each corner's radius
                        uv: b.corners.unwrap_or([b.radius; 4]),
                        uv_t: ranges,
                        dest: [0.0; 4],
                        original: [0.0; 4],
                        cst: [0.0; 4],
                    });
                }
                Op::Picture(b) => {
                    let inv = b.transform.inverse();
                    let k = b.transform.as_coeffs();
                    let scale = (k[0] * k[3] - k[1] * k[2]).abs().sqrt().max(1e-6);
                    let rect = b
                        .transform
                        .transform_rect_bbox(kurbo::Rect::new(
                            0.0,
                            0.0,
                            b.size[0] as f64,
                            b.size[1] as f64,
                        ))
                        .inflate(1.0, 1.0);
                    let (i, t) = coeffs(inv);
                    let id = if b.picture & crate::SHADER_PICTURE != 0 {
                        shader_id(&prims.shaders[(b.picture & !crate::SHADER_PICTURE) as usize])
                    } else if b.picture & crate::OUTSIDE_PICTURE != 0 {
                        outside_id(
                            &prims.outside[(b.picture & !crate::OUTSIDE_PICTURE) as usize],
                            self.outside_apart,
                        )
                    } else {
                        prims.pictures[b.picture as usize].id
                    };
                    let mut original = [0., 0., 1., b.cst.map_or(0., |c| c.strength)];
                    let raw = if let Some(log) = &b.log {
                        let p = &prims.pictures[log.original as usize];
                        let own = p.tags.unwrap_or(p.colour);
                        let [tf, gamut] = ids(own, crate::colour::Source::SRGB);
                        original = [tf, gamut, log.strength, original[3]];
                        p.id
                    } else {
                        id
                    };
                    let made = b.picture & (crate::SHADER_PICTURE | crate::OUTSIDE_PICTURE) != 0;
                    let [tf, prim] = if made {
                        crate::colour::Source::SRGB.ids()
                    } else {
                        let p = &prims.pictures[b.picture as usize];
                        let tags = p.tags.unwrap_or(crate::colour::Source::SRGB);
                        ids(b.log.as_ref().map_or(p.colour, |l| l.source), tags)
                    };
                    // a configuration's target: minus one less its program's start (pictures.wgsl config_cst);
                    // the painter only sends one the frame carries
                    let cst = b.cst.map_or([0.; 4], |c| {
                        let target = c
                            .target_program
                            .and_then(|k| inputs.iter().find(|(key, _)| *key == k))
                            .map_or(c.target, |(_, start)| [-(*start as f32) - 1.0, 0.0]);
                        [c.source[0], c.source[1], target[0], target[1]]
                    });
                    // a program is named by a number under 0: only then is the configuration's shader needed
                    let with = if tf < 0.0 || original[0] < 0.0 || cst[2] < 0.0 {
                        PictureShader::Config
                    } else if cfg!(target_arch = "wasm32")
                        && made
                        && b.log.is_none()
                        && b.cst.is_none()
                    {
                        PictureShader::Srgb
                    } else {
                        PictureShader::Tagged
                    };
                    add(
                        &mut passes,
                        Kind::Picture(id, raw, with),
                        boxes.len() as u32,
                    );
                    grow(
                        &mut open,
                        clamp_bounds(
                            [
                                rect.x0.floor() as f32,
                                rect.y0.floor() as f32,
                                rect.x1.ceil() as f32,
                                rect.y1.ceil() as f32,
                            ],
                            full,
                        ),
                    );
                    boxes.push(BoxData {
                        inv: i,
                        inv_t: [t[0], t[1], (1.0 / scale) as f32, b.opacity],
                        bounds: clamp_bounds(
                            [
                                rect.x0.floor() as f32,
                                rect.y0.floor() as f32,
                                rect.x1.ceil() as f32,
                                rect.y1.ceil() as f32,
                            ],
                            full,
                        ),
                        size: [b.size[0], b.size[1], b.radius, b.border],
                        fill: ink(b.fill),
                        stroke: ink(b.stroke),
                        paints: [paint(b.paint), paint(b.stroke_paint), 0.0, 0.0],
                        uv: [b.uv[0], b.uv[1], b.uv[2], b.uv[3]],
                        uv_t: [b.uv[4], b.uv[5], tf, prim],
                        dest: b.dest,
                        original,
                        cst,
                    });
                }
                Op::Path(p) => {
                    let bounds = clamp_bounds(p.bounds, full);
                    if bounds[0] >= bounds[2] || bounds[1] >= bounds[3] {
                        continue;
                    }
                    grow(&mut open, bounds);
                    let whole = [p.fill.0, p.fill.1, p.stroke.0, p.stroke.1];
                    let mut parts = bands(p, bounds, &mut table, most_rows);
                    if parts.is_empty() {
                        parts.push((bounds, whole));
                    }
                    // one instance a band: they share no row, so their order and the pass's blending are as for one
                    for (bounds, ranges) in parts {
                        add(&mut passes, Kind::Path, paths.len() as u32);
                        paths.push(PathData {
                            bounds,
                            ranges,
                            fill: ink(p.fill_color),
                            stroke: ink(p.stroke_color),
                            extra: [
                                p.opacity,
                                paint(p.paint),
                                if p.text { 1.0 } else { 0.0 },
                                paint(p.stroke_paint),
                            ],
                            m: [p.matrix[0], p.matrix[1], p.matrix[2], p.matrix[3]],
                            mt: [p.matrix[4], p.matrix[5], 0.0, 0.0],
                        });
                    }
                }
                Op::Push {
                    opacity,
                    clip,
                    grade,
                    blend: mode,
                    blend_space,
                    mask,
                    streak,
                    blur,
                    warp,
                    filter,
                    displace,
                    cached,
                } => {
                    // a layer kept already: laid down from its texture, nothing drawn into it
                    let cached = cached.map(|h| {
                        let kept = self.layer_cache.has(h.key);
                        if kept && !h.reuse {
                            skip = 1;
                        }
                        crate::layer_cache::CachedLayer { reuse: kept, ..h }
                    });
                    let filter = filter.as_ref().map(|f| {
                        filters.push(f);
                        filters.len() - 1
                    });
                    let l = match clip {
                        Some((m, [cw, ch], radii)) => {
                            let k = m.as_coeffs();
                            let scale = (k[0] * k[3] - k[1] * k[2]).abs().sqrt().max(1e-6);
                            let rect = m
                                .transform_rect_bbox(kurbo::Rect::new(
                                    0.0, 0.0, *cw as f64, *ch as f64,
                                ))
                                .inflate(1.0, 1.0);
                            let (i, t) = coeffs(m.inverse());
                            LayerData {
                                inv: i,
                                inv_t: [t[0], t[1], (1.0 / scale) as f32, *opacity],
                                bounds: clamp_bounds(
                                    [
                                        rect.x0.floor() as f32,
                                        rect.y0.floor() as f32,
                                        rect.x1.ceil() as f32,
                                        rect.y1.ceil() as f32,
                                    ],
                                    full,
                                ),
                                clip: [*cw, *ch, 1.0, 0.0],
                                corners: *radii,
                                streak: [0.0; 4],
                                ..bytemuck::Zeroable::zeroed()
                            }
                        }
                        None => LayerData {
                            inv: [1.0, 0.0, 0.0, 1.0],
                            inv_t: [0.0, 0.0, 1.0, *opacity],
                            bounds: full,
                            clip: [0.0; 4],
                            corners: [0.0; 4],
                            streak: [0.0; 4],
                            ..bytemuck::Zeroable::zeroed()
                        },
                    };
                    let mut l = l;
                    if let Some(g) = grade {
                        l.grade = [g.wb[0], g.wb[1], g.wb[2], g.gain];
                        l.grade2 = [g.contrast, g.saturation, g.lut_mix, g.mix];
                        if let Some((at, c)) = g.lut.and_then(|i| luts.get(i)) {
                            l.lut = [*at as f32, c.size as f32, 0.0, 0.0];
                            l.lut_min = [c.min[0], c.min[1], c.min[2], 0.0];
                            l.lut_max = [c.max[0], c.max[1], c.max[2], 0.0];
                        }
                        let at = |i: Option<usize>| i.map_or(0.0, |i| (tones[i] + 1) as f32);
                        l.tone = [at(g.tone), at(g.map), g.threshold.unwrap_or(-1.0), 0.0];
                    }
                    if let Some([a, b, c, d, x, y]) = *streak {
                        l.streak = [x, y, 300., 0.];
                        l.gradient = [a, b, c, d];
                    }
                    l.clip[3] = match mask {
                        None => 0.0,
                        Some(MaskMode::Alpha) => 1.0,
                        Some(MaskMode::Luma) => 2.0,
                        Some(MaskMode::Inverse) => 3.0,
                        Some(MaskMode::Displace) => 4.0,
                    };
                    // a displacement's reach, in the LUT bounds' spare lanes (a displaced layer's content is graded
                    // by a layer of its own)
                    l.lut_min[3] = displace[0];
                    l.lut_max[3] = displace[1];
                    if let Some(inv) = warp.and_then(|w| crate::inv3(&w)) {
                        let f = inv.map(|v| v as f32);
                        l.warp0 = [f[0], f[1], f[2], 0.0];
                        l.warp1 = [f[3], f[4], f[5], 0.0];
                        l.warp2 = [f[6], f[7], f[8], 1.0];
                        // laid down anywhere it lands: its bounds are worked out from what is drawn into it
                        l.bounds = full;
                    }
                    let kept = cached
                        .filter(|h| h.reuse)
                        .and_then(|h| self.layer_cache.touch(h.key, self.frame));
                    open.push(Open {
                        opacity_only: cached.is_none()
                            && blend_space.is_none()
                            && *mode == crate::scene::LayerBlend::Normal
                            && clip.is_none()
                            && grade.is_none()
                            && mask.is_none()
                            && streak.is_none()
                            && *blur == 0.0
                            && warp.is_none()
                            && filter.is_none()
                            && *displace == [0.0; 2],
                        target: targets.len(),
                        warp: *warp,
                        filter,
                        layer: l,
                        blur: *blur,
                        area: kept.map_or(EMPTY, |k| k.2),
                        mode: *mode,
                        stage: if mask.is_some() {
                            Stage::Mask
                        } else {
                            Stage::Plain
                        },
                        cached,
                    });
                    let mut target = Target {
                        blend_space: blend_space.unwrap_or(space_here),
                        cached,
                        ..Target::pending(root + open.len())
                    };
                    match (cached, kept) {
                        (Some(h), Some((size, origin, _))) if h.reuse => {
                            target.slot.size = size;
                            target.origin = origin;
                            targets.push(target);
                        }
                        (Some(h), None) if h.reuse => {
                            // painted as kept but let go since: drawn empty, said once
                            target.cached = None;
                            targets.push(target);
                            self.notes
                                .push("a cached layer was let go before it was drawn".into());
                        }
                        _ => {
                            targets.push(target);
                            passes.push(Pass {
                                target: targets.len() - 1,
                                clear: Some([0.0; 4]),
                                draws: vec![],
                            });
                        }
                    }
                }
                Op::MaskEnd => {
                    // the content of the masked layer on top goes into its own texture, one deeper
                    if open.last().is_some_and(|o| o.stage == Stage::Mask) {
                        let o = open.last().unwrap();
                        open.push(Open {
                            target: targets.len(),
                            stage: Stage::Content,
                            area: EMPTY,
                            ..*o
                        });
                        targets.push(Target {
                            blend_space: space_here,
                            ..Target::pending(root + open.len())
                        });
                        passes.push(Pass {
                            target: targets.len() - 1,
                            clear: Some([0.0; 4]),
                            draws: vec![],
                        });
                    }
                }
                Op::Backdrop => {
                    // the target this layer (or this masked pair) is laid on, as drawn so far: its pass has ended,
                    // so it is read whole, as a layer laid down plainly
                    let Some(o) = open.last() else { continue };
                    let under = open.len() - if o.stage == Stage::Content { 2 } else { 1 };
                    if o.stage == Stage::Mask {
                        continue;
                    }
                    let parent = open[..under].last().map_or(root, |p| p.target);
                    add(&mut passes, Kind::Layer(parent, 0), layers.len() as u32);
                    layers.push(LayerData {
                        inv: [1.0, 0.0, 0.0, 1.0],
                        inv_t: [0.0, 0.0, 1.0, 1.0],
                        bounds: full,
                        ..bytemuck::Zeroable::zeroed()
                    });
                    grow(&mut open, full);
                }
                Op::Pop => {
                    let Some(o) = open.pop() else { continue };
                    let mask = (o.stage == Stage::Content).then(|| {
                        let mask = open.pop().unwrap();
                        targets[mask.target].area = mask.area;
                        mask.target
                    });
                    // it shows only around what was drawn into it: as far as the blur reaches, and half the streak
                    let reach = 3.0 * o.blur + o.filter.map_or(0.0, |f| filters[f].reach);
                    let mut l = o.layer;
                    let [hx, hy] = l.streak_reach(inflate(o.area, reach + 1., reach + 1.));
                    let spread = inflate(
                        o.area,
                        reach + hx + l.lut_min[3].abs() + 1.0,
                        reach + hy + l.lut_max[3].abs() + 1.0,
                    );
                    l.bounds = meet(clamp_bounds(inflate(l.bounds, hx, hy), full), spread);
                    if let Some(w) = o.warp {
                        // where the flat drawing's corners are seen (all of the frame if one is behind the eye)
                        let mut seen = EMPTY;
                        for (x, y) in [
                            (spread[0], spread[1]),
                            (spread[2], spread[1]),
                            (spread[0], spread[3]),
                            (spread[2], spread[3]),
                        ] {
                            let (x, y) = (x as f64, y as f64);
                            let z = w[6] * x + w[7] * y + w[8];
                            if z <= 1e-6 {
                                seen = full;
                                break;
                            }
                            let p = [
                                ((w[0] * x + w[1] * y + w[2]) / z) as f32,
                                ((w[3] * x + w[4] * y + w[5]) / z) as f32,
                            ];
                            seen = union(seen, [p[0], p[1], p[0], p[1]]);
                        }
                        l.bounds = clamp_bounds(inflate(seen, 1.0, 1.0), full);
                    }
                    let shows = o.stage != Stage::Mask && !is_empty(o.area) && !is_empty(l.bounds);
                    // Allocate the flat drawing, before the clip, displacement, streak or perspective moves it.
                    let region = clamp_bounds(inflate(o.area, reach, reach), full);
                    targets[o.target].area = region;
                    let outside = o.filter.map_or(0.0, |f| filters[f].reach);
                    let filter_region = if outside > 0.0 {
                        meet(
                            clamp_bounds(inflate(o.area, outside, outside), full),
                            o.layer.bounds,
                        )
                    } else {
                        meet(clamp_bounds(o.area, full), o.layer.bounds)
                    };
                    let filter = o.filter.filter(|_| !is_empty(filter_region));
                    // Resolve once before an effect samples the layer. The next depth is free now
                    // that its children have returned. Single-pixel grades decode in layer_color.
                    let samples = filter.is_some()
                        || o.blur > 0.0
                        || l.streak[2] > 0.0
                        || o.warp.is_some()
                        || l.clip[3] == 4.0;
                    let target =
                        if shows && samples && targets[o.target].blend_space == BlendSpace::Srgb {
                            let linear = targets.len();
                            targets.push(targets[o.target].linear());
                            resolve(&mut passes, &mut layers, o.target, linear, region);
                            linear
                        } else {
                            o.target
                        };
                    let scratch = targets.len();
                    let scale = blur_scale(o.blur);
                    if shows && (filter.is_some() || (o.blur > 0.0 && scale == 1)) {
                        targets.push(targets[target].scratch());
                    }
                    if let (true, Some(filter)) = (shows, filter) {
                        // through its shader into scratch, in the bounds of what was drawn (its
                        // uRes), then back: before the blur, and the streak laid down after it
                        let region = filter_region;
                        let steps = filters[filter]
                            .steps
                            .iter()
                            .enumerate()
                            .map(|(i, s)| self.step_job(i, s, region))
                            .collect();
                        filter_jobs.push(FilterJob {
                            key: self.shader_pipe(&filters[filter].shader, WORK),
                            from: target,
                            bounds: region,
                            filter,
                            steps,
                        });
                        passes.push(Pass {
                            target: scratch,
                            clear: Some([0.0; 4]),
                            draws: vec![(Kind::Filter(filter_jobs.len() - 1), 0..1)],
                        });
                        passes.push(Pass {
                            target,
                            clear: Some([0.0; 4]),
                            draws: vec![(
                                Kind::Layer(scratch, 0),
                                layers.len() as u32..layers.len() as u32 + 1,
                            )],
                        });
                        layers.push(LayerData {
                            inv: [1.0, 0.0, 0.0, 1.0],
                            inv_t: [0.0, 0.0, 1.0, 1.0],
                            bounds: region,
                            ..bytemuck::Zeroable::zeroed()
                        });
                    }
                    if shows && o.blur > 0.0 {
                        // separable: across into scratch, then down back into its own. A wide one runs on a small
                        // copy (blur_scale): averaged down, blurred across and down there, and drawn back between
                        // its texels, so it costs about the same at any radius.
                        let mut step = |kind, to, streak: [f32; 4], k: u32, bounds: [f32; 4]| {
                            passes.push(Pass {
                                target: to,
                                clear: Some([0.0; 4]),
                                draws: vec![(kind, layers.len() as u32..layers.len() as u32 + 1)],
                            });
                            layers.push(LayerData {
                                bounds,
                                streak,
                                // the scale of the texture it reads
                                gradient: [k as f32, 0.0, 0.0, 0.0],
                                ..bytemuck::Zeroable::zeroed()
                            });
                        };
                        if scale == 1 {
                            let (n, at) = blur_taps(o.blur);
                            step(Kind::Blur(target), scratch, [at, 0.0, o.blur, n], 1, region);
                            step(Kind::Blur(scratch), target, [0.0, at, o.blur, n], 1, region);
                        } else {
                            let (a, b) = (targets.len(), targets.len() + 1);
                            let area = Target {
                                area: region,
                                ..targets[target]
                            };
                            targets.push(area.small(scale, 0));
                            targets.push(area.small(scale, 1));
                            // what is left of the blur in small texels, once averaging k × k (a box, variance
                            // k²/12) and drawing back between texels (a tent, k²/6) have done their share
                            let sigma = (o.blur * o.blur / (scale * scale) as f32 - 0.25).sqrt();
                            let (n, at) = blur_taps(sigma);
                            // a small texel stands for k × k px: one whose centre is past the region's edge (its side
                            // not a multiple of k) still holds what the region shows, so the passes that fill the
                            // small textures reach a texel past it; the textures' own size clips the rest
                            let small = inflate(region, scale as f32, scale as f32);
                            step(Kind::Shrink(target), a, [0.0; 4], 1, small);
                            step(Kind::Blur(a), b, [at, 0.0, sigma, n], scale, small);
                            step(Kind::Blur(b), a, [0.0, at, sigma, n], scale, small);
                            step(Kind::Grow(a), target, [0.0; 4], scale, region);
                        }
                    }
                    let parent = open.last().map_or(root, |p| p.target);
                    // the fixed-function multiply is right only over an opaque picture: under a layer inside another, or a
                    // frame with no ground, there may be nothing, and it leaves the layer black there (#2568)
                    let opaque = parent == root && prims.ground[3] >= 1.0;
                    let multiply = o.mode == crate::scene::LayerBlend::Multiply && !opaque;
                    let code = multiply.then_some(MULTIPLY_CODE).or(o.mode.backdrop_code());
                    let kind = if shows && let Some(code) = code {
                        // The parent cannot be sampled while it is attached. Save only the affected
                        // pixels in its own blending space. Filter and blur scratch is free again.
                        let backdrop = targets.len();
                        targets.push(Target {
                            area: l.bounds,
                            blend_space: targets[parent].blend_space,
                            ..targets[target].scratch()
                        });
                        resolve(&mut passes, &mut layers, parent, backdrop, l.bounds);
                        l.backdrop[2] = code;
                        Kind::Blend(target, mask, backdrop)
                    } else if let Some(mask) = mask {
                        Kind::Masked(target, mask, o.mode as usize)
                    } else {
                        Kind::Layer(target, o.mode as usize)
                    };
                    if let Some(h) = o.cached.filter(|h| !h.reuse) {
                        keeping.push((o.target, h.key, o.area));
                    }
                    let kind = if self.layer_batching
                        && shows
                        && o.cached.is_none()
                        && let Some(shared) =
                            batch::join(&mut batch, &o, l.bounds, parent, &mut targets, &mut passes)
                    {
                        if let Some(obs) = self.observation.as_deref_mut() {
                            obs.batched_layers += 1;
                        }
                        Kind::Layer(shared, 0)
                    } else {
                        passes.push(Pass {
                            target: parent,
                            clear: None,
                            draws: vec![],
                        });
                        kind
                    };
                    if shows {
                        add(&mut passes, kind, layers.len() as u32);
                        layers.push(l);
                        grow(&mut open, l.bounds);
                    }
                }
            }
        }

        if root != 0 {
            resolve(&mut passes, &mut layers, root, 0, full);
        }
        let (view_data, mut fresh) = self.layers_for(&mut targets, &passes, &mut layers);
        // the frame's data goes into buffers kept from frame to frame, grown when a frame needs more: a browser
        // runs out of room for mapped buffers when each frame makes its own
        let data: [&[u8]; 5] = [
            bytemuck::cast_slice(&view_data),
            bytemuck::cast_slice(&boxes),
            bytemuck::cast_slice(&paths),
            bytemuck::cast_slice(&table),
            bytemuck::cast_slice(&layers),
        ];
        // one table past what a storage binding may hold would be refused by the device as the frame is drawn
        // (128 MiB on most: about 700,000 shapes), so the frame is not drawn and the caller is told why
        let tables = [
            ("", 1),
            ("shapes", size_of::<BoxData>()),
            ("paths", size_of::<PathData>()),
            ("path segments and table rows", size_of::<[f32; 4]>()),
            ("layers", size_of::<LayerData>()),
        ];
        if let Some(i) = (1..data.len()).find(|&i| data[i].len() as u64 > limit) {
            let (what, each) = tables[i];
            let why = format!(
                "the frame draws {} {what}, more than the GPU holds in one frame ({}): draw fewer copies or particles",
                data[i].len() / each,
                limit as usize / each,
            );
            self.refused_frame = Some(why);
            return;
        }
        let draws = |with: fn(&Kind) -> bool| {
            let mut kinds = passes.iter().flat_map(|p| &p.draws);
            kinds.any(|(kind, _)| with(kind))
        };
        let configured = draws(|k| matches!(k, Kind::Picture(_, _, PictureShader::Config)));
        let blended = draws(|k| matches!(k, Kind::Blend(..)));
        for (needed, apart, what) in [
            (
                configured,
                &self.config_pictures,
                "the project's colour configuration",
            ),
            (blended, &self.blend, "the blend modes"),
        ] {
            if needed && let Err(refused) = apart.get() {
                // kept with the pipeline, so right only for as long as the device is: one that ran out of memory making
                // it is lost (wgpu), and a renderer on a new device makes it again
                self.refused_frame = Some(if alive(&self.queue) {
                    format!("the GPU could not set up {what}: {refused}")
                } else {
                    LOST.into()
                });
                return;
            }
        }
        self.refused_frame = None;
        let mut grown = self.group.is_none();
        for (i, bytes) in data.iter().enumerate() {
            let need = (bytes.len() as u64).max(256).next_power_of_two();
            if self.buffers[i].as_ref().is_none_or(|b| b.size() < need) {
                let usage = if i == 0 {
                    wgpu::BufferUsages::UNIFORM
                } else {
                    wgpu::BufferUsages::STORAGE
                };
                self.buffers[i] = Some(self.device.create_buffer(&wgpu::BufferDescriptor {
                    label: None,
                    size: need,
                    usage: usage | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                }));
                grown = true;
            }
            if !bytes.is_empty() {
                self.queue
                    .write_buffer(self.buffers[i].as_ref().unwrap(), 0, bytes);
            }
        }
        if grown || self.programs.rebind {
            self.programs.rebind = false;
            let mut entries: Vec<wgpu::BindGroupEntry> = self
                .buffers
                .iter()
                .enumerate()
                .map(|(i, b)| wgpu::BindGroupEntry {
                    binding: i as u32,
                    resource: if i == 0 {
                        wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                            buffer: b.as_ref().unwrap(),
                            offset: 0,
                            size: wgpu::BufferSize::new(VIEW_STRIDE as u64),
                        })
                    } else {
                        b.as_ref().unwrap().as_entire_binding()
                    },
                })
                .collect();
            entries.push(wgpu::BindGroupEntry {
                binding: 5,
                resource: wgpu::BindingResource::TextureView(&self.programs.view),
            });
            self.group = Some(self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: None,
                layout: &self.group0,
                entries: &entries,
            }));
        }
        let group = self.group.as_ref().unwrap();
        // each filter's block and its steps', bound as their shaders read them
        let filter_groups: Vec<(Vec<FilterGroups>, FilterGroups)> = filter_jobs
            .iter()
            .map(|j| {
                let f = filters[j.filter];
                let [x, y] = targets[j.from].origin;
                let [tw, th] = targets[j.from].slot.size;
                let [x0, y0, x1, y1] = j.bounds;
                let drawn = [x1 - x0, y1 - y0];
                let groups = |shader: &crate::shader::Prepared,
                              uniforms: &[(String, Vec<f64>)],
                              reads: &[crate::ShaderRead],
                              size: [f32; 2]| {
                    // how many of its pixels are one of the filter's, along each side: 1, but in a step
                    let k = [size[0] / drawn[0], size[1] / drawn[1]].map(f64::from);
                    let mut values = uniforms.to_vec();
                    values.push(("uPx".into(), vec![f.px as f64 * (k[0] * k[1]).sqrt()]));
                    values.push((
                        crate::shader::BOX.into(),
                        vec![
                            (x0 - x) as f64 * k[0],
                            (y0 - y) as f64 * k[1],
                            tw as f64 * k[0],
                            th as f64 * k[1],
                        ],
                    ));
                    for (name, i) in shader.pictures.iter().zip(reads) {
                        let (size, extent) = match *i {
                            crate::ShaderRead::Step(index) => {
                                let job = &j.steps[index];
                                (job.size, [job.picture.1, job.picture.2])
                            }
                            crate::ShaderRead::File { size, .. } => (size, size),
                        };
                        let [w, h] = extent.map(f64::from);
                        values.push((
                            format!("{}{name}", crate::shader::PICTURE),
                            vec![size[0] as f64 / w, size[1] as f64 / h, 0.5 / w, 0.5 / h],
                        ));
                    }
                    self.filter_groups(&shader.block(size, f.time, &values), j, reads)
                };
                let steps = f
                    .steps
                    .iter()
                    .zip(&j.steps)
                    .map(|(s, job)| {
                        groups(&s.shader, &s.uniforms, &s.reads, job.size.map(|v| v as f32))
                    })
                    .collect();
                (steps, groups(&f.shader, &f.uniforms, &f.reads, drawn))
            })
            .collect();

        let cache = self.layer_cache.open();
        let surface = |i: usize| match targets[i].cached {
            Some(h) if h.reuse => {
                &cache
                    .get(&h.key)
                    .expect("kept until the frame is drawn")
                    .surface
            }
            Some(_) => &fresh[&i],
            None => &self.stack[&targets[i].slot],
        };
        let parts = submissions::split(passes, self.most, |target, kind, i| {
            let t = &targets[target];
            let i = i as usize;
            let (bounds, each) = match kind {
                Kind::Box | Kind::Picture(..) => (boxes[i].bounds, submissions::SHAPE),
                Kind::Path => {
                    let [_, fill, _, stroke] = paths[i].ranges;
                    let each = submissions::SHAPE + u64::from(fill) + u64::from(stroke);
                    (paths[i].bounds, each)
                }
                Kind::Blur(_) => (layers[i].bounds, 1 + 2 * layers[i].streak[3] as u64),
                // each texel averages the square of px it stands for
                Kind::Shrink(_) => (layers[i].bounds, u64::from(t.scale() * t.scale())),
                // motion blur reads the layer once for each px of its travel, up to its cap where that varies
                Kind::Layer(..) | Kind::Masked(..) | Kind::Blend(..) | Kind::Grow(_) => {
                    let [dx, dy, cap, _] = layers[i].streak;
                    let travel = if layers[i].gradient == [0.0; 4] {
                        dx.hypot(dy).min(cap)
                    } else {
                        cap
                    };
                    (layers[i].bounds, submissions::SHAPE + travel.ceil() as u64)
                }
                Kind::Filter(j) => {
                    let j = &filter_jobs[*j];
                    let px = |[w, h]: [f32; 2]| (w * h) as u64;
                    let [x0, y0, x1, y1] = j.bounds;
                    let steps = j.steps.iter().map(|s| px(s.size.map(|v| v as f32)));
                    return submissions::SHADER * (px([x1 - x0, y1 - y0]) + steps.sum::<u64>());
                }
            };
            let k = t.scale() as f32;
            let [x, y] = t.origin;
            let [w, h] = t.slot.size.map(|n| n as f32 * k);
            let [x0, y0, x1, y1] = clamp_bounds(bounds, [x, y, x + w, y + h]);
            let px = (x1 - x0).max(0.0) * (y1 - y0).max(0.0) / (k * k);
            px.ceil().max(1.0) as u64 * each
        });
        if let Some(o) = self.observation.as_deref_mut() {
            o.submissions = parts.len();
        }
        let encoder = || {
            self.device
                .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                    label: Some("moga-gpu frame"),
                })
        };
        let mut enc = encoder();
        let mut recorded = 0;
        for (n, part) in parts.iter().enumerate() {
            if n > 0 {
                let before = std::mem::replace(&mut enc, encoder());
                let passes = std::mem::take(&mut recorded);
                self.flight
                    .submit(&self.device, &self.queue, before, passes);
            }
            for pass in part {
                // a filter's steps, each into its picture, before the pass that reads them
                if let [(Kind::Filter(i), _)] = pass.draws[..] {
                    let j = &filter_jobs[i];
                    let shaders = filters[j.filter].steps.iter().map(|s| &s.shader);
                    recorded += j.steps.len();
                    for ((job, groups), shader) in
                        j.steps.iter().zip(&filter_groups[i].0).zip(shaders)
                    {
                        let mut rp = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                            label: Some("moga-gpu step"),
                            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                                view: &self.steps[&job.picture].1,
                                depth_slice: None,
                                resolve_target: None,
                                ops: wgpu::Operations {
                                    load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                                    store: wgpu::StoreOp::Store,
                                },
                            })],
                            depth_stencil_attachment: None,
                            timestamp_writes: None,
                            occlusion_query_set: None,
                            multiview_mask: None,
                        });
                        rp.set_pipeline(&self.shader_pipes[&job.key]);
                        groups.set(&mut rp, shader.takes_in.then(|| &surface(j.from).sampled));
                        let [w, h] = job.size.map(|v| v as f32);
                        rp.set_viewport(0.0, 0.0, w, h, 0.0, 1.0);
                        rp.draw(0..3, 0..1);
                    }
                }
                recorded += 1;
                let target = &surface(pass.target).view;
                let load = match pass.clear {
                    Some(c) => wgpu::LoadOp::Clear(wgpu::Color {
                        r: c[0] as f64,
                        g: c[1] as f64,
                        b: c[2] as f64,
                        a: c[3] as f64,
                    }),
                    None => wgpu::LoadOp::Load,
                };
                let mut rp = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: None,
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: target,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load,
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                rp.set_bind_group(0, group, &[pass.target as u32 * VIEW_STRIDE]);
                for (kind, range) in &pass.draws {
                    match kind {
                        Kind::Box => rp.set_pipeline(&self.boxes),
                        Kind::Path => rp.set_pipeline(&self.paths),
                        Kind::Layer(d, mode) => {
                            rp.set_pipeline(&self.layers[*mode]);
                            rp.set_bind_group(1, &surface(*d).read, &[]);
                        }
                        Kind::Masked(d, mask, mode) => {
                            rp.set_pipeline(&self.masked[*mode]);
                            rp.set_bind_group(1, &surface(*d).read, &[]);
                            rp.set_bind_group(2, &surface(*mask).read, &[]);
                        }
                        Kind::Blend(d, mask, backdrop) => {
                            // refused, the frame was not begun
                            let Ok(blend) = self.blend.get() else {
                                continue;
                            };
                            rp.set_pipeline(blend);
                            rp.set_bind_group(1, &surface(*d).read, &[]);
                            rp.set_bind_group(2, &surface(mask.unwrap_or(*d)).read, &[]);
                            rp.set_bind_group(3, &surface(*backdrop).read, &[]);
                        }
                        Kind::Picture(id, raw, with) => {
                            let make = || {
                                pipelines::picture(
                                    &self.device,
                                    &self.shader,
                                    &self.with_picture,
                                    *with,
                                )
                            };
                            rp.set_pipeline(match with {
                                PictureShader::Srgb => self.srgb_pictures.get_or_init(make),
                                PictureShader::Tagged => self.pictures.get_or_init(make),
                                // refused, the frame was not begun
                                PictureShader::Config => match self.config_pictures.get() {
                                    Ok(made) => made,
                                    Err(_) => continue,
                                },
                            });
                            let t = &self.textures[id];
                            if let Some(o) = self.observation.as_deref_mut() {
                                o.mip_bindings += usize::from(t.mips.is_some());
                            }
                            rp.set_bind_group(1, t.mips.as_ref().map_or(&t.group, |m| &m.1), &[]);
                            let t = &self.textures[raw];
                            rp.set_bind_group(2, t.mips.as_ref().map_or(&t.group, |m| &m.1), &[]);
                        }
                        Kind::Blur(d) => {
                            rp.set_pipeline(&self.blur);
                            rp.set_bind_group(1, &surface(*d).read, &[]);
                        }
                        Kind::Shrink(d) => {
                            rp.set_pipeline(&self.shrink);
                            rp.set_bind_group(1, &surface(*d).read, &[]);
                        }
                        Kind::Grow(d) => {
                            rp.set_pipeline(&self.grow);
                            rp.set_bind_group(1, &surface(*d).read, &[]);
                        }
                        Kind::Filter(i) => {
                            let j = &filter_jobs[*i];
                            let [x0, y0, x1, y1] = j.bounds;
                            rp.set_pipeline(&self.shader_pipes[&j.key]);
                            filter_groups[*i].1.set(
                                &mut rp,
                                filters[j.filter]
                                    .shader
                                    .takes_in
                                    .then(|| &surface(j.from).sampled),
                            );
                            let [x, y] = targets[j.from].origin;
                            rp.set_viewport(x0 - x, y0 - y, x1 - x0, y1 - y0, 0.0, 1.0);
                            rp.draw(0..3, 0..1);
                            continue;
                        }
                    }
                    rp.draw(0..6, range.clone());
                }
            }
        }
        if let Some(view) = view {
            let format = view.texture().format();
            let mut rp = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("moga-gpu present"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            rp.set_pipeline(&self.presents[&(format, full_output)]);
            rp.set_bind_group(0, group, &[0]);
            rp.set_bind_group(1, &surface(0).read, &[]);
            rp.draw(0..3, 0..1);
        }
        let last = self
            .flight
            .submit(&self.device, &self.queue, enc, recorded + 1);
        drop(cache);
        // a browser gives no index
        if cfg!(not(target_arch = "wasm32"))
            && let Err(why) = taken(&self.queue, last, "the frame")
        {
            self.refused_frame = Some(why);
            return;
        }
        // the steady elements' layers drawn this frame are kept, as their textures were drawn; then those drawn longest ago give
        // way to the frame cache and the budget
        for (target, key, area) in keeping {
            if let Some(surface) = fresh.remove(&target) {
                let t = &targets[target];
                self.layer_cache
                    .keep(key, surface, t.slot.size, t.origin, area, self.frame);
            }
        }
        self.layer_cache.give_way(self.frame);
    }

    /// Gives each picture the frame draws a texture, uploading those it has not seen, and lets go of those that the
    /// last two frames did not draw (a video's earlier frames).
    fn upload(&mut self, prims: &Prims) -> Result<(), String> {
        let frame = self.frame;
        let mut copies = 0;
        // every picture's copies, conversions and mip chain
        let mut on = Recording::new(&self.device);
        let halvings = halvings(prims);
        if self.export {
            // Its next frame's pictures are made in the textures of this one's. Kept as long as a preview keeps them, 40
            // clips of 4K, a quarter as large on screen, held 120 of them and 1.3 GB (#3177).
            let drawn: std::collections::HashSet<u64> =
                prims.pictures.iter().map(|p| p.id).collect();
            self.let_go(|id, t| t.source.is_none() || drawn.contains(id));
        }
        let mut loaded = 0;
        for pic in &prims.pictures {
            let halved = halvings.get(&pic.id).copied();
            if let Some(t) = self.textures.get_mut(&pic.id) {
                if t.reduced.is_none_or(|has| halved.is_some_and(|h| h >= has)) {
                    t.used = frame;
                    continue;
                }
                // drawn larger than it was kept for
                self.textures.remove(&pic.id);
            }
            // one that let go of its pixels has them for as long as this takes
            let again = pic.whole().map_err(|e| e.to_string())?;
            let whole = again.as_ref().unwrap_or(pic);
            // A preview keeps photos whole: one scrubbed or zoomed would be decoded again. A clip's next frame is another
            // picture in any case: ten of four 4K clips, each with its chain, were 1.5 GB (#3246)
            let clip = pic.file.is_none();
            if let Some(halved) = halved
                && (if clip { halved > 0 } else { self.export })
            {
                // One size more than it needs, short of the whole: a picture that grows has its file decoded once for
                // every fourfold, not for every size it grows through. A film of 100 photos zooming in decoded each 3.6
                // times (#3026). A clip's next frame is another picture.
                let halved = if halved > 1 && !clip {
                    halved - 1
                } else {
                    halved
                };
                let texture = self.reduced(&mut on, whole, halved);
                copies += usize::from(clip);
                if !clip {
                    loaded += pic.layout.bytes(pic.width, pic.height) as u64;
                }
                if loaded >= LOADED {
                    // what the pictures were made from is free before the next is uploaded
                    loaded = 0;
                    self.submit_pictures(&mut on);
                    let _ = self.device.poll(wgpu::PollType::wait_indefinitely());
                }
                let group = self.picture_group(&texture);
                self.textures.insert(
                    pic.id,
                    Texture {
                        texture,
                        // a clip's next frame takes it; a photo is made once
                        copied: clip,
                        source: clip.then(|| pic.clone()),
                        group,
                        mips: None,
                        reduced: Some(halved),
                        used: frame,
                    },
                );
                continue;
            }
            let (texture, copied) = match self.shared_texture(&mut on.enc, pic) {
                Some(t) => t,
                None => {
                    let taken = crate::media::staging::take(whole, &self.staging);
                    if taken.is_none() && on.spares {
                        self.submit_pictures(&mut on);
                    }
                    (self.uploaded(&mut on.enc, whole, taken.as_ref()), true)
                }
            };
            copies += usize::from(copied);
            on.passes += usize::from(copied);
            let group = self.picture_group(&texture);
            self.textures.insert(
                pic.id,
                Texture {
                    texture,
                    copied,
                    // a picture file's pixels are copied by now, and it is kept by `Media`
                    source: pic.file.is_none().then(|| pic.clone()),
                    group,
                    mips: None,
                    reduced: None,
                    used: frame,
                },
            );
        }
        for id in small_pictures(prims) {
            if (self.textures.get(&id)).is_some_and(|t| t.mips.is_none() && t.reduced.is_none()) {
                let mips = self.mipped(&mut on, id);
                self.textures.get_mut(&id).unwrap().mips = Some(mips);
            }
        }
        self.submit_pictures(&mut on);
        self.draw_shaders(prims);
        self.outside_got.clear();
        // a preview asks every page first, lets them draw together for its budget, then takes what each gave
        match self.outside_mode {
            crate::outside::Mode::Preview { budget } if !prims.outside.is_empty() => {
                let ask = crate::outside::Mode::Preview {
                    budget: std::time::Duration::ZERO,
                };
                self.draw_outside(prims, ask, false);
                if let Some(o) = self.outside.as_mut() {
                    o.pump(budget, false);
                }
                self.draw_outside(prims, ask, true);
            }
            mode => self.draw_outside(prims, mode, true),
        }
        if let Some(o) = self.outside.as_mut() {
            o.end_frame();
        }
        self.steps.retain(|_, (texture, _, used)| {
            let keep = *used + 2 > frame;
            if !keep {
                texture.destroy();
            }
            keep
        });
        self.let_go(|_, t| t.used + 2 > frame);
        // Twice the pictures copied in a frame lately (a copy and its mip chain each; at least SPARE), so a video's next
        // frames are copied into the textures its last ones let go rather than into new ones: with four clips, eight a
        // frame. A picture that stays on screen is copied once and needs none: counted too, 20 photos on screen kept 40
        // textures of their size for no one, 2 GB (#3026). The rest, the oldest, are destroyed at once (`discard`).
        self.copies[frame as usize % COPIES] = copies;
        let copied = self.copies.iter().max().copied().unwrap_or(0);
        let over = self.spare.len().saturating_sub(SPARE.max(2 * copied));
        self.spare.drain(..over).for_each(discard);
        Ok(())
    }

    /// Lets go of the pictures' textures but those to `keep`: copies go to the spare ones, whose next pixels the queue
    /// writes after the work that reads these. What a texture was made from goes once the GPU is done with the work
    /// submitted so far: its decoder writes the next frame into that buffer beside the queue, as soon as nothing holds it.
    fn let_go(&mut self, keep: impl Fn(&u64, &Texture) -> bool) {
        let spare = &mut self.spare;
        let mut sources = vec![];
        self.textures.retain(|id, t| {
            let keep = keep(id, t);
            if !keep {
                if let Some((m, _)) = &t.mips {
                    spare.push(m.clone());
                }
                if t.copied {
                    spare.push(t.texture.clone());
                } else if t.source.is_none() {
                    // a shader's or a page's own texture (not one on a decoder's buffer, which the decoder owns)
                    t.texture.destroy();
                }
                sources.extend(t.source.take());
            }
            keep
        });
        if !sources.is_empty() {
            self.queue.on_submitted_work_done(move || drop(sources));
        }
    }

    /// Asks the outside renderer for each `<Html>` page of the frame, into its texture (kept from the frame before when
    /// the same size, and drawn again at a new one, so a late preview frame shows the one before). With no renderer the texture stays transparent.
    fn draw_outside(&mut self, prims: &Prims, mode: crate::outside::Mode, count: bool) {
        let frame = self.frame;
        for job in &prims.outside {
            let id = outside_id(job, self.outside_apart);
            let fresh = match self.textures.get(&id) {
                Some(t) => t.texture.width() != job.size[0] || t.texture.height() != job.size[1],
                None => true,
            };
            if fresh {
                let texture = self.device.create_texture(&wgpu::TextureDescriptor {
                    label: Some("moga-gpu outside"),
                    size: wgpu::Extent3d {
                        width: job.size[0],
                        height: job.size[1],
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: wgpu::TextureDimension::D2,
                    // a page's picture: sRGB-encoded, premultiplied, as every picture texture is
                    format: wgpu::TextureFormat::Rgba8Unorm,
                    usage: wgpu::TextureUsages::TEXTURE_BINDING
                        | wgpu::TextureUsages::RENDER_ATTACHMENT
                        | wgpu::TextureUsages::COPY_SRC
                        | wgpu::TextureUsages::COPY_DST,
                    view_formats: &[],
                    texture_binding_view_dimension: None,
                });
                // drawn at another scale: the picture it had, until its page is drawn at this one
                if let Some(had) = self.textures.get(&id).map(|t| t.texture.clone()) {
                    let mut enc = self.device.create_command_encoder(&Default::default());
                    self.shrink_into(&mut enc, &had, &texture);
                    self.queue.submit([enc.finish()]);
                }
                let group = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: None,
                    layout: &self.group2,
                    entries: &[
                        wgpu::BindGroupEntry {
                            binding: 0,
                            resource: wgpu::BindingResource::TextureView(
                                &texture.create_view(&Default::default()),
                            ),
                        },
                        wgpu::BindGroupEntry {
                            binding: 1,
                            resource: wgpu::BindingResource::Sampler(&self.sampler),
                        },
                    ],
                });
                self.textures.insert(
                    id,
                    Texture {
                        texture,
                        copied: false,
                        source: None,
                        group,
                        mips: None,
                        reduced: None,
                        used: frame,
                    },
                );
            }
            let t = self.textures.get_mut(&id).unwrap();
            t.used = frame;
            let Some(outside) = self.outside.as_mut() else {
                let note = "html: a page (an http(s) URL or an .html file) needs an outside renderer (moga-gpu --outside cef); drawn as nothing".to_string();
                if !self.notes.contains(&note) {
                    self.notes.push(note);
                }
                continue;
            };
            let request = crate::outside::Request {
                src: &job.src,
                t: job.t,
                fps: job.fps,
                css: job.css,
                scale: job.scale,
                params: &job.params,
                duration: job.duration,
                mode,
            };
            let target = crate::outside::Target::Texture {
                device: self.device.clone(),
                queue: self.queue.clone(),
                texture: t.texture.clone(),
            };
            let got = outside.frame(&request, &target);
            if !count && got.is_ok() {
                continue;
            }
            if let Ok(g) = &got {
                self.outside_got.push((job.src.clone(), *g));
            }
            match got {
                Ok(crate::outside::Got::Fresh) => self.outside_fresh += 1,
                Ok(crate::outside::Got::Stale) => self.outside_stale += 1,
                Ok(crate::outside::Got::Behind) => self.outside_behind += 1,
                Err(e) => self
                    .outside_errors
                    .push(format!("html {} at {:.3} s: {e}", job.src, job.t)),
            }
        }
    }

    /// Draws each `<Shader>` of the frame into its texture (kept from the frame before when the same size), for its
    /// picture to show.
    fn draw_shaders(&mut self, prims: &Prims) {
        if prims.shaders.is_empty() {
            return;
        }
        let frame = self.frame;
        let mut enc = self.device.create_command_encoder(&Default::default());
        let mut keep = vec![];
        let mut load = Load::NONE;
        for job in &prims.shaders {
            let reads = submissions::SHADER * u64::from(job.size[0]) * u64::from(job.size[1]);
            if load.passes > 0
                && (load.passes == self.most.passes || load.reads + reads > self.most.reads)
            {
                let next = self.device.create_command_encoder(&Default::default());
                let full = std::mem::replace(&mut enc, next);
                self.flight
                    .submit(&self.device, &self.queue, full, load.passes);
                load = Load::NONE;
            }
            load.passes += 1;
            load.reads += reads;
            let id = shader_id(job);
            let format = if job.fine {
                FINE_SHADER_FORMAT
            } else {
                SHADER_FORMAT
            };
            let fresh = match self.textures.get(&id) {
                Some(t) => {
                    t.texture.width() != job.size[0]
                        || t.texture.height() != job.size[1]
                        || t.texture.format() != format
                }
                None => true,
            };
            if fresh {
                let texture = self.device.create_texture(&wgpu::TextureDescriptor {
                    label: Some("moga-gpu shader"),
                    size: wgpu::Extent3d {
                        width: job.size[0],
                        height: job.size[1],
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: wgpu::TextureDimension::D2,
                    // what the shader writes (premultiplied, as a WebGL canvas holds it), sRGB-encoded: a picture
                    format,
                    usage: wgpu::TextureUsages::TEXTURE_BINDING
                        | wgpu::TextureUsages::RENDER_ATTACHMENT,
                    view_formats: &[],
                    texture_binding_view_dimension: None,
                });
                let group = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: None,
                    layout: &self.group2,
                    entries: &[
                        wgpu::BindGroupEntry {
                            binding: 0,
                            resource: wgpu::BindingResource::TextureView(
                                &texture.create_view(&Default::default()),
                            ),
                        },
                        wgpu::BindGroupEntry {
                            binding: 1,
                            resource: wgpu::BindingResource::Sampler(&self.sampler),
                        },
                    ],
                });
                self.textures.insert(
                    id,
                    Texture {
                        texture,
                        copied: false,
                        source: None,
                        group,
                        mips: None,
                        reduced: None,
                        used: frame,
                    },
                );
            }
            let key = self.shader_pipe(&job.shader, format);
            let t = self.textures.get_mut(&id).unwrap();
            t.used = frame;
            let buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("moga-gpu shader uniforms"),
                size: job.block.len() as u64,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            self.queue.write_buffer(&buffer, 0, &job.block);
            let uniforms = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: None,
                layout: &self.shader_group,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: buffer.as_entire_binding(),
                }],
            });
            let view = t.texture.create_view(&Default::default());
            let mut rp = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("moga-gpu <Shader>"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            rp.set_pipeline(&self.shader_pipes[&key]);
            rp.set_bind_group(0, &uniforms, &[]);
            rp.draw(0..3, 0..1);
            drop(rp);
            keep.push(buffer);
        }
        self.queue.submit([enc.finish()]);
        drop(keep);
    }

    /// A step of a filter drawn in `region` this frame: its pipeline, and a picture its size fits, kept from the frame
    /// before when there is one.
    fn step_job(&mut self, nth: usize, step: &crate::StepOp, region: [f32; 4]) -> StepJob {
        let most = self.device.limits().max_texture_dimension_2d;
        let size = step.size.unwrap_or_else(|| {
            [region[2] - region[0], region[3] - region[1]]
                .map(|v| ((v * step.resolution).ceil() as u32).clamp(1, most))
        });
        let [w, h] = size.map(|v| v.next_multiple_of(STEP_GRAIN).min(most));
        let picture = (nth, w, h);
        let (device, frame) = (&self.device, self.frame);
        self.steps
            .entry(picture)
            .or_insert_with(|| {
                let texture = device.create_texture(&wgpu::TextureDescriptor {
                    label: Some("moga-gpu step"),
                    size: wgpu::Extent3d {
                        width: w,
                        height: h,
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: wgpu::TextureDimension::D2,
                    format: WORK,
                    usage: wgpu::TextureUsages::TEXTURE_BINDING
                        | wgpu::TextureUsages::RENDER_ATTACHMENT,
                    view_formats: &[],
                    texture_binding_view_dimension: None,
                });
                let view = texture.create_view(&Default::default());
                (texture, view, frame)
            })
            .2 = frame;
        StepJob {
            key: self.shader_pipe(&step.shader, WORK),
            size,
            picture,
        }
    }

    /// The layout of `n` steps' pictures and their sampler, made the first time.
    fn step_layout(&mut self, n: usize) {
        let device = &self.device;
        self.step_groups.entry(n).or_insert_with(|| {
            let mut entries: Vec<_> = (0..n as u32)
                .map(|binding| wgpu::BindGroupLayoutEntry {
                    binding,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                })
                .collect();
            entries.push(wgpu::BindGroupLayoutEntry {
                binding: n as u32,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                count: None,
            });
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("moga-gpu steps"),
                entries: &entries,
            })
        });
    }

    /// A filter's block, or a step's, and the pictures it reads, bound.
    fn filter_groups(
        &self,
        block: &[u8],
        j: &FilterJob,
        reads: &[crate::ShaderRead],
    ) -> FilterGroups {
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("moga-gpu filter uniforms"),
            size: block.len() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        self.queue.write_buffer(&buffer, 0, block);
        let uniforms = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &self.shader_group,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: buffer.as_entire_binding(),
            }],
        });
        let pictures = self.step_groups.get(&reads.len()).map(|layout| {
            let views: Vec<_> = reads
                .iter()
                .map(|read| match *read {
                    crate::ShaderRead::Step(index) => self.steps[&j.steps[index].picture].1.clone(),
                    crate::ShaderRead::File { id, .. } => {
                        self.textures[&id].texture.create_view(&Default::default())
                    }
                })
                .collect();
            let mut entries: Vec<_> = views
                .iter()
                .enumerate()
                .map(|(i, of)| wgpu::BindGroupEntry {
                    binding: i as u32,
                    resource: wgpu::BindingResource::TextureView(of),
                })
                .collect();
            entries.push(wgpu::BindGroupEntry {
                binding: reads.len() as u32,
                resource: wgpu::BindingResource::Sampler(&self.sampler),
            });
            self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: None,
                layout,
                entries: &entries,
            })
        });
        FilterGroups { uniforms, pictures }
    }

    /// The pipeline drawing `shader` into a texture of `format`, made the first time; its key in `shader_pipes`. A
    /// filter's reads its picture through a second bind group (a texture and a sampler).
    fn shader_pipe(
        &mut self,
        shader: &crate::shader::Prepared,
        format: wgpu::TextureFormat,
    ) -> u64 {
        let key = {
            use std::hash::{Hash, Hasher};
            let mut h = std::collections::hash_map::DefaultHasher::new();
            (&shader.wgsl, format).hash(&mut h);
            h.finish()
        };
        if self.shader_pipes.contains_key(&key) {
            return key;
        }
        let module = self
            .device
            .create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some("moga-gpu <Shader>"),
                source: wgpu::ShaderSource::Wgsl(shader.wgsl.as_str().into()),
            });
        let pictures = shader.pictures.len();
        if pictures > 0 {
            self.step_layout(pictures);
        }
        let mut groups = vec![Some(&self.shader_group)];
        groups.extend(shader.takes_in.then_some(Some(&self.group2)));
        groups.extend(self.step_groups.get(&pictures).map(Some));
        let layout = self
            .device
            .create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: None,
                bind_group_layouts: &groups,
                immediate_size: 0,
            });
        let pipe = self
            .device
            .create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("moga-gpu <Shader>"),
                layout: Some(&layout),
                vertex: wgpu::VertexState {
                    module: &self.shader_vs,
                    entry_point: Some("main"),
                    buffers: &[],
                    compilation_options: Default::default(),
                },
                fragment: Some(wgpu::FragmentState {
                    module: &module,
                    entry_point: Some("main"),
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
            });
        self.shader_pipes.insert(key, pipe);
        key
    }

    /// A texture on the picture's own decoded buffer, when it is on one this device can sample: nothing copied. A
    /// BGRA buffer is sampled as it is (false: the texture is the buffer's); a Y′CbCr one's planes are turned into a
    /// texture of the picture's layout on the GPU (true: a texture of the renderer's, kept for the next).
    #[cfg(target_vendor = "apple")]
    fn shared_texture(
        &mut self,
        enc: &mut wgpu::CommandEncoder,
        pic: &crate::media::Picture,
    ) -> Option<(wgpu::Texture, bool)> {
        use crate::apple_surface::texture_from_pixel_buffer;
        let s = pic.surface.as_ref()?;
        let Some(planes) = s.1 else {
            return Some((texture_from_pixel_buffer(&self.device, &s.0, 0)?, false));
        };
        if planes.sixteen
            && !self
                .device
                .features()
                .contains(wgpu::Features::TEXTURE_FORMAT_16BIT_NORM)
        {
            return None;
        }
        let y = texture_from_pixel_buffer(&self.device, &s.0, 0)?;
        let uv = texture_from_pixel_buffer(&self.device, &s.0, 1)?;
        let target = self.yuv_target(pic);
        let yuv = self
            .yuv
            .get_or_insert_with(|| crate::yuv::Yuv::new(&self.device));
        yuv.convert_planes(
            &self.device,
            &self.queue,
            enc,
            &y,
            &uv,
            planes.reading(pic.colour),
            &target,
        );
        Some((target, true))
    }

    /// `src` (a [`Renderer::target`]) shrunk to `width` × `height` on `enc`, each texel the mean of the area of `src`
    /// it covers (mips.wgsl): what a read back asked at a smaller width (a cover, ops/covers.ts) copies, so only its
    /// pixels cross to the CPU. An sRGB target is averaged in linear light, as its format reads and writes it.
    pub fn shrunk(
        &mut self,
        enc: &mut wgpu::CommandEncoder,
        src: &wgpu::Texture,
        width: u32,
        height: u32,
    ) -> wgpu::Texture {
        let to = self.texture(width, height, src.format());
        self.shrink_into(enc, src, &to);
        to
    }

    /// [`Renderer::shrunk`] into `to`, of `src`'s format.
    fn shrink_into(
        &mut self,
        enc: &mut wgpu::CommandEncoder,
        src: &wgpu::Texture,
        to: &wgpu::Texture,
    ) {
        let (format, width, height) = (src.format(), to.width(), to.height());
        let device = &self.device;
        let pipeline = self
            .mip_pipes
            .entry(format)
            .or_insert_with(|| mip_pipeline(device, format));
        let size = uniform(
            device,
            &self.queue,
            bytemuck::cast_slice(&[width as f32, height as f32]),
        );
        let from = src.create_view(&Default::default());
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&from),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: size.as_entire_binding(),
                },
            ],
        });
        let view = to.create_view(&Default::default());
        let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("moga-gpu shrunk"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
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

    /// Picture `id`'s mip chain, drawn from its texture: a spare one of its size, or a new one.
    fn mipped(&mut self, on: &mut Recording, id: u64) -> (wgpu::Texture, wgpu::BindGroup) {
        let mips = self.chain(on, &self.textures[&id].texture.clone());
        let group = self.picture_group(&mips);
        (mips, group)
    }

    /// Submits the pictures recorded on `on`, which goes on empty.
    fn submit_pictures(&mut self, on: &mut Recording) {
        let full = std::mem::replace(on, Recording::new(&self.device));
        self.flight
            .submit(&self.device, &self.queue, full.enc, full.passes);
        if let Some(yuv) = self.yuv.as_mut() {
            yuv.submitted();
        }
    }

    /// The group a picture's texture is drawn from.
    fn picture_group(&self, texture: &wgpu::Texture) -> wgpu::BindGroup {
        self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &self.group2,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(
                        &texture.create_view(&Default::default()),
                    ),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
            ],
        })
    }

    /// `pic` without its `halved` largest sizes, which nothing drawn reads: a photo of 12 megapixels took 112 MB with its
    /// copy and its whole chain, however small it was drawn (#3026), and each frame of a 4K clip 77 MB (#3091). The levels
    /// are the whole chain's own, copied, so what is drawn from them is the same.
    fn reduced(
        &mut self,
        on: &mut Recording,
        pic: &crate::media::Picture,
        halved: u32,
    ) -> wgpu::Texture {
        let (whole, own) = match self.shared_texture(&mut on.enc, pic) {
            Some(t) => t,
            None => {
                let taken = crate::media::staging::take(pic, &self.staging);
                if taken.is_none() && on.spares {
                    self.submit_pictures(on);
                }
                (self.uploaded(&mut on.enc, pic, taken.as_ref()), true)
            }
        };
        on.passes += 1;
        on.spares = true;
        let chain = self.chain(on, &whole);
        let size = |level| (chain.size()).mip_level_size(level, wgpu::TextureDimension::D2);
        let levels = chain.mip_level_count() - halved;
        let usage = wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST;
        let spare = self.spare.iter().rposition(|t| {
            t.format() == chain.format()
                && t.size() == size(halved)
                && t.usage() == usage
                && t.mip_level_count() == levels
        });
        let kept = match spare {
            Some(i) => self.spare.swap_remove(i),
            None => self.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("moga-gpu picture, reduced"),
                size: size(halved),
                mip_level_count: levels,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: chain.format(),
                usage,
                view_formats: &[],
                texture_binding_view_dimension: None,
            }),
        };
        for level in 0..levels {
            let from = wgpu::TexelCopyTextureInfo {
                mip_level: halved + level,
                ..chain.as_image_copy()
            };
            let to = wgpu::TexelCopyTextureInfo {
                mip_level: level,
                ..kept.as_image_copy()
            };
            on.enc
                .copy_texture_to_texture(from, to, size(halved + level));
        }
        // the next picture of this size is made in the same two
        self.spare.extend(own.then_some(whole));
        self.spare.push(chain);
        let over = self
            .spare
            .len()
            .saturating_sub(SPARE.max(2 * self.pictures_copied()));
        if over > 0 {
            // one recorded on must outlive its submission
            self.submit_pictures(on);
            self.spare.drain(..over).for_each(discard);
        }
        if on.passes >= self.most.passes {
            self.submit_pictures(on);
        }
        kept
    }

    /// The most pictures copied in one of the last frames.
    fn pictures_copied(&self) -> usize {
        self.copies.iter().max().copied().unwrap_or(0)
    }

    /// The mip chain of a picture's texture, drawn from it on `on`: a spare one of its size, or a new one.
    fn chain(&mut self, on: &mut Recording, base: &wgpu::Texture) -> wgpu::Texture {
        // 8-bit pictures stay 8-bit; deeper ones keep their bits in half floats, which filter everywhere
        let format = match base.format() {
            wgpu::TextureFormat::Rgba8Unorm | wgpu::TextureFormat::Bgra8Unorm => {
                wgpu::TextureFormat::Rgba8Unorm
            }
            _ => wgpu::TextureFormat::Rgba16Float,
        };
        let size = base.size();
        let levels = size.max_mips(wgpu::TextureDimension::D2);
        if let Some(o) = self.observation.as_deref_mut() {
            o.mip_chains += 1;
            o.mip_levels += u64::from(levels);
        }
        let usage = wgpu::TextureUsages::TEXTURE_BINDING
            | wgpu::TextureUsages::RENDER_ATTACHMENT
            | wgpu::TextureUsages::COPY_SRC;
        let spare = self.spare.iter().rposition(|t| {
            t.format() == format
                && t.size() == size
                && t.usage() == usage
                && t.mip_level_count() == levels
        });
        let mips = match spare {
            Some(i) => self.spare.swap_remove(i),
            None => self.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("moga-gpu picture mips"),
                size,
                mip_level_count: levels,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage,
                view_formats: &[],
                texture_binding_view_dimension: None,
            }),
        };
        let device = &self.device;
        let pipeline = self
            .mip_pipes
            .entry(format)
            .or_insert_with(|| mip_pipeline(device, format));
        let level = |t: &wgpu::Texture, l: u32| {
            t.create_view(&wgpu::TextureViewDescriptor {
                base_mip_level: l,
                mip_level_count: Some(1),
                ..Default::default()
            })
        };
        for l in 0..levels {
            let from = if l == 0 {
                level(base, 0)
            } else {
                level(&mips, l - 1)
            };
            let to = mips.size().mip_level_size(l, wgpu::TextureDimension::D2);
            let size = uniform(
                device,
                &self.queue,
                bytemuck::cast_slice(&[to.width as f32, to.height as f32]),
            );
            let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: None,
                layout: &pipeline.get_bind_group_layout(0),
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&from),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: size.as_entire_binding(),
                    },
                ],
            });
            let to = level(&mips, l);
            let mut pass = on.enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("moga-gpu mips"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &to,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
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
        on.passes += levels as usize;
        mips
    }

    /// A frame Media Foundation left on the GPU (`windows_surface`): its shared planes opened once, and
    /// turned into RGB in a spare texture of its size. None for any other picture, or when this device cannot open
    /// it (then it is copied back and uploaded as before; one refusal stops trying).
    #[cfg(windows)]
    fn shared_texture(
        &mut self,
        enc: &mut wgpu::CommandEncoder,
        pic: &crate::media::Picture,
    ) -> Option<(wgpu::Texture, bool)> {
        let s = pic.shared.as_ref()?;
        let planes = pic.yuv()?.planes;
        let opened = self.opened.as_mut()?;
        // the imports of frames let go (`media::reuse`) go with them
        opened.retain(|_, (keep, _)| keep.strong_count() > 0);
        let textures = match opened.get(&s.key) {
            Some((_, t)) => t.clone(),
            None => match crate::windows_surface::import(&self.device, s) {
                Some(t) => {
                    opened.insert(s.key, (std::sync::Arc::downgrade(s), t.clone()));
                    t
                }
                None => {
                    self.opened = None;
                    return None;
                }
            },
        };
        let (y, uv) = crate::windows_surface::planes(&textures);
        let target = self.yuv_target(pic);
        let yuv = self
            .yuv
            .get_or_insert_with(|| crate::yuv::Yuv::new(&self.device));
        yuv.convert_views(
            &self.device,
            &self.queue,
            enc,
            &y,
            &uv,
            None,
            planes,
            &target,
        );
        Some((target, true))
    }

    /// A frame NVDEC left in CUDA memory (`linux_surface`): copied by CUDA into a buffer of this device, its planes
    /// turned into RGB in a spare texture of its size. None for any other picture, or when this device cannot take it
    /// (then it is downloaded and uploaded as before; one failure stops trying).
    #[cfg(all(feature = "libav", target_os = "linux"))]
    fn shared_texture(
        &mut self,
        enc: &mut wgpu::CommandEncoder,
        pic: &crate::media::Picture,
    ) -> Option<(wgpu::Texture, bool)> {
        let frame = pic.cuda.as_ref()?;
        let crate::media::Layout::Nv12(matrix) = pic.layout else {
            return None;
        };
        let link = self.cuda.as_mut()?;
        let Some((buffer, rows)) = link.copy(&self.device, frame, (pic.width, pic.height)) else {
            eprintln!(
                "moga-gpu: NVDEC frames could not be copied on the GPU; they come down to memory from now on"
            );
            self.cuda = None;
            return None;
        };
        let target = self.yuv_target(pic);
        let yuv = self
            .yuv
            .get_or_insert_with(|| crate::yuv::Yuv::new(&self.device));
        let read = yuv.convert_buffer(
            &self.device,
            &self.queue,
            enc,
            &buffer,
            rows,
            (pic.width, pic.height),
            crate::yuv::Planes::nv12(matrix).reading(pic.colour),
            &target,
        );
        if let Some(link) = self.cuda.as_mut() {
            link.read(read);
        }
        Some((target, true))
    }

    #[cfg(not(any(
        target_vendor = "apple",
        windows,
        all(feature = "libav", target_os = "linux")
    )))]
    fn shared_texture(
        &mut self,
        _: &mut wgpu::CommandEncoder,
        _: &crate::media::Picture,
    ) -> Option<(wgpu::Texture, bool)> {
        None
    }

    /// A texture holding a copy of the picture's pixels: a spare one of its size and format, or a new one. Copied from
    /// `staged`, the buffer its decoder staged them in, on `enc`, else from its pixels.
    fn uploaded(
        &mut self,
        enc: &mut wgpu::CommandEncoder,
        pic: &crate::media::Picture,
        staged: Option<&crate::media::staging::Taken>,
    ) -> wgpu::Texture {
        let norm16 = self
            .device
            .features()
            .contains(wgpu::Features::TEXTURE_FORMAT_16BIT_NORM);
        // Y′CbCr is turned into RGB on the GPU, where it has textures for its planes; else here, by the same sums
        let mut converted = None;
        if let Some(packed) = pic.yuv() {
            if !packed.planes.sixteen || norm16 {
                return self.yuv_texture(enc, pic, packed, staged);
            }
            let mut rgba = crate::yuv::rgba16(
                packed,
                (pic.width as usize, pic.height as usize),
                &pic.packed(),
            );
            // multiplied by its alpha, as the GPU writes it
            if packed.alpha {
                crate::media::premultiply16(&mut rgba);
            }
            converted = Some(rgba);
        }
        let layout = if converted.is_some() {
            crate::media::Layout::Rgba16
        } else {
            pic.layout
        };
        let format = match layout {
            crate::media::Layout::Rgba8 => wgpu::TextureFormat::Rgba8Unorm,
            crate::media::Layout::Bgra8 => wgpu::TextureFormat::Bgra8Unorm,
            // 16 bits a channel where the GPU has them (every desktop GPU), else half floats, which keep 11
            crate::media::Layout::Rgba16 if norm16 => wgpu::TextureFormat::Rgba16Unorm,
            crate::media::Layout::Rgba16 => wgpu::TextureFormat::Rgba16Float,
            crate::media::Layout::Nv12(_) | crate::media::Layout::Yuv(_) => {
                unreachable!("converted above")
            }
        };
        let size = wgpu::Extent3d {
            width: pic.width.max(1),
            height: pic.height.max(1),
            depth_or_array_layers: 1,
        };
        let spare = self.spare.iter().rposition(|t| {
            t.format() == format
                && t.size() == size
                && t.usage() == wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST
                && t.mip_level_count() == 1
        });
        let texture = match spare {
            Some(i) => self.spare.swap_remove(i),
            None => self.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("moga-gpu picture"),
                size,
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                // the values encoded as the picture's colour says, premultiplied (Picture::premultiplied): sampled as a
                // browser does, and converted into the working space by the picture shader
                format,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
                texture_binding_view_dimension: None,
            }),
        };
        if let Some(staged) = staged {
            staged.copy(enc, 0, &texture);
        } else if pic.width > 0 && pic.height > 0 {
            // from Y′CbCr: premultiplied above where it has alpha
            let packed = match converted {
                Some(rgba) => std::borrow::Cow::Owned(rgba),
                None => pic.premultiplied(),
            };
            let bytes: std::borrow::Cow<[u8]> = if format == wgpu::TextureFormat::Rgba16Float {
                packed
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .flat_map(|c| half(u16::from_le_bytes(*c) as f32 / 65535.0).to_le_bytes())
                    .collect::<Vec<u8>>()
                    .into()
            } else {
                packed
            };
            self.queue.write_texture(
                texture.as_image_copy(),
                &bytes,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(pic.width * layout.bytes_per_pixel()),
                    rows_per_image: Some(pic.height),
                },
                size,
            );
        }
        texture
    }

    /// A Y′CbCr frame, turned into RGB on the GPU (`crate::yuv`), in a spare texture of its size or a new one.
    fn yuv_texture(
        &mut self,
        enc: &mut wgpu::CommandEncoder,
        pic: &crate::media::Picture,
        packed: crate::yuv::Packed,
        staged: Option<&crate::media::staging::Taken>,
    ) -> wgpu::Texture {
        let texture = self.yuv_target(pic);
        let yuv = self
            .yuv
            .get_or_insert_with(|| crate::yuv::Yuv::new(&self.device));
        yuv.convert(
            &self.device,
            &self.queue,
            enc,
            pic,
            packed,
            staged,
            &texture,
        );
        texture
    }

    /// A texture a Y′CbCr picture is turned into on the GPU, a spare one of its size or a new one: 8 bits a channel,
    /// or 16 for `Layout::Rgba16` and `Layout::Yuv` (half floats where the GPU has no 16-bit norm textures, as
    /// [`Renderer::uploaded`]).
    fn yuv_target(&mut self, pic: &crate::media::Picture) -> wgpu::Texture {
        use crate::yuv::Yuv;
        let size = wgpu::Extent3d {
            width: pic.width.max(1),
            height: pic.height.max(1),
            depth_or_array_layers: 1,
        };
        let format = match pic.layout {
            crate::media::Layout::Rgba16 | crate::media::Layout::Yuv(_)
                if self
                    .device
                    .features()
                    .contains(wgpu::Features::TEXTURE_FORMAT_16BIT_NORM) =>
            {
                wgpu::TextureFormat::Rgba16Unorm
            }
            crate::media::Layout::Rgba16 | crate::media::Layout::Yuv(_) => {
                wgpu::TextureFormat::Rgba16Float
            }
            _ => wgpu::TextureFormat::Rgba8Unorm,
        };
        let spare = self
            .spare
            .iter()
            .rposition(|t| t.format() == format && t.size() == size && t.usage() == Yuv::TARGET);
        match spare {
            Some(i) => self.spare.swap_remove(i),
            None => self.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("moga-gpu picture"),
                size,
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage: Yuv::TARGET,
                view_formats: &[],
                texture_binding_view_dimension: None,
            }),
        }
    }
}

/// How many of a picture's texels a frame pixel spans at most, where `b` draws it (`width` × `height` texels): the
/// box's space to its texture coordinates (`uv`), over the box's scale on the frame.
fn texels_per_pixel(b: &PicturePrim, width: u32, height: u32) -> f64 {
    let k = b.transform.as_coeffs();
    let scale = (k[0] * k[3] - k[1] * k[2]).abs().sqrt().max(1e-6);
    let (w, h) = (width as f64, height as f64);
    let [a, bb, c, d, ..] = b.uv.map(|v| v as f64);
    (a * w).hypot(bb * h).max((c * w).hypot(d * h)) / scale
}

/// The renderer's own shaders, in one module.
fn shaders() -> String {
    [
        crate::colour::wgsl().as_str(),
        include_str!("shaders.wgsl"),
        include_str!("ocio.wgsl"),
        include_str!("pictures.wgsl"),
    ]
    .concat()
}

/// A job's pipelines, as many as it makes.
fn exactly<const N: usize>(made: Vec<wgpu::RenderPipeline>) -> [wgpu::RenderPipeline; N] {
    made.try_into().expect("as many pipelines as the job makes")
}

#[allow(clippy::too_many_arguments)]
fn render_pipeline(
    device: &wgpu::Device,
    shader: &wgpu::ShaderModule,
    layout: &wgpu::PipelineLayout,
    vs: &str,
    fs: &str,
    format: wgpu::TextureFormat,
    blend: Option<wgpu::BlendState>,
) -> wgpu::RenderPipeline {
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(fs),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some(vs),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some(fs),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend,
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

/// Pictures (not shaders' or pages') the frame draws at under half their size somewhere: they are sampled from a mip
/// chain, as a browser samples a picture it shrinks, rather than shimmering as every other texel is skipped.
/// The present pass into a target in `format`, dithered at the target's own depth (colour.wgsl dither): an
/// 8-bit one bands dark gradients without it, a float one needs none.
fn present_pipeline(
    device: &wgpu::Device,
    shader: &wgpu::ShaderModule,
    layout: &wgpu::PipelineLayout,
    format: wgpu::TextureFormat,
    full: bool,
) -> wgpu::RenderPipeline {
    let entry = if full {
        "present_fs"
    } else {
        "present_output_fs"
    };
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(entry),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("present_vs"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some(entry),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: None,
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: wgpu::PipelineCompilationOptions {
                constants: &[("PRESENT_CODE", present_code(format))],
                ..Default::default()
            },
        }),
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}

/// One code of a present target's (shaders.wgsl `PRESENT_CODE`): what its dither is scaled to; 0 for a float target.
fn present_code(format: wgpu::TextureFormat) -> f64 {
    use wgpu::TextureFormat as F;
    match format {
        F::Rgba8Unorm | F::Bgra8Unorm => 1.0 / 255.0,
        F::Rgb10a2Unorm => 1.0 / 1023.0,
        _ => 0.0,
    }
}

/// How many times each picture `prims` draws can be halved with nothing drawn from the sizes left out, for those whose
/// every use has a chain of sizes. The shader's level (pictures.wgsl) is worked out from the size of the texture it is
/// given, so a picture is only halved as often as its sides divide evenly.
fn halvings(prims: &Prims) -> HashMap<u64, u32> {
    let mut most: HashMap<u64, Option<u32>> = HashMap::new();
    let mut whole = Vec::new();
    for op in &prims.ops {
        // a shader reads the picture itself, at any size it likes
        if let Op::Push {
            filter: Some(filter),
            ..
        } = op
        {
            let steps = filter.steps.iter().flat_map(|s| &s.reads);
            whole.extend(filter.reads.iter().chain(steps).filter_map(|r| match r {
                crate::ShaderRead::File { id, .. } => Some(*id),
                crate::ShaderRead::Step(_) => None,
            }));
        }
        if let Op::Picture(b) = op
            && b.picture & (crate::SHADER_PICTURE | crate::OUTSIDE_PICTURE) == 0
        {
            let pic = &prims.pictures[b.picture as usize];
            // drawn beside its original, whose size it must keep
            if let Some(log) = &b.log {
                whole.extend([pic.id, prims.pictures[log.original as usize].id]);
            }
            let even = pic.width.trailing_zeros().min(pic.height.trailing_zeros());
            // short of the level by a hundredth, for the shader's own rounding
            let level = least_span(b, pic.width, pic.height).log2() - 1.01;
            let may = (texels_per_pixel(b, pic.width, pic.height) > 2.0 && level >= 0.0)
                .then(|| (level as u32).min(even));
            let known = most.entry(pic.id).or_insert(may);
            *known = known.zip(may).map(|(a, b)| a.min(b));
        }
    }
    for id in whole {
        most.remove(&id);
    }
    (most.into_iter())
        .filter_map(|(id, h)| Some((id, h?)))
        .collect()
}

/// The texels of a picture of `width` × `height` that the step from one frame pixel to the next spans where `b` draws
/// it, the longer of the two steps, as pictures.wgsl works it out.
fn least_span(b: &PicturePrim, width: u32, height: u32) -> f64 {
    let k = b.transform.inverse().as_coeffs();
    let [ux, uy, vx, vy, ..] = b.uv.map(|v| v as f64);
    let step = |x: f64, y: f64| {
        ((ux * x + vx * y) * width as f64).hypot((uy * x + vy * y) * height as f64)
    };
    step(k[0], k[1]).max(step(k[2], k[3]))
}

fn small_pictures(prims: &Prims) -> std::collections::BTreeSet<u64> {
    prims
        .ops
        .iter()
        .filter_map(|op| match op {
            Op::Picture(b) if b.picture & (crate::SHADER_PICTURE | crate::OUTSIDE_PICTURE) == 0 => {
                let pic = &prims.pictures[b.picture as usize];
                (texels_per_pixel(b, pic.width, pic.height) > 2.0).then(|| {
                    let raw = b
                        .log
                        .as_ref()
                        .map(|log| prims.pictures[log.original as usize].id);
                    std::iter::once(pic.id).chain(raw)
                })
            }
            _ => None,
        })
        .flatten()
        .collect()
}

/// `v` (0 to 1) as an IEEE half, rounded to nearest; small values as subnormals.
fn half(v: f32) -> u16 {
    let v = v.clamp(0.0, 1.0);
    if v < 6.103_515_6e-5 {
        // subnormal: v / 2^-24
        return (v * 16_777_216.0).round() as u16;
    }
    let bits = v.to_bits();
    let e = ((bits >> 23) & 0xff) as i32 - 127 + 15;
    let m = bits & 0x7f_ffff;
    // round the 23-bit mantissa to 10 (a carry into the exponent is still the right half)
    let r = ((e as u32) << 10)
        + (m >> 13)
        + (((m >> 12) & 1) & (((m & 0xfff) != 0) as u32 | ((m >> 13) & 1)));
    r as u16
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    /// #3210: wgpu held its device's lock for as long as one thread waited for the GPU, so presenting a frame waited for
    /// the frame being written to disk (`vendor/core-wait-unlocked.patch`).
    #[test]
    fn a_thread_waiting_for_the_gpu_holds_up_no_other() {
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: None,
            source: wgpu::ShaderSource::Wgsl(
                "@group(0) @binding(0) var<storage, read_write> out: array<u32>;
                @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
                    var n = out[id.x];
                    for (var i = 0u; i < 20000u; i++) { n = n * 1664525u + i; }
                    out[id.x] = n;
                }"
                .into(),
            ),
        });
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: None,
            layout: None,
            module: &shader,
            entry_point: None,
            compilation_options: Default::default(),
            cache: None,
        });
        let out = device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: 4 * 64 * 64,
            usage: wgpu::BufferUsages::STORAGE,
            mapped_at_creation: false,
        });
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: out.as_entire_binding(),
            }],
        });
        let work = |times: u32| {
            let mut enc = device.create_command_encoder(&Default::default());
            for _ in 0..times {
                let mut pass = enc.begin_compute_pass(&Default::default());
                pass.set_pipeline(&pipeline);
                pass.set_bind_group(0, &bind, &[]);
                pass.dispatch_workgroups(64, 1, 1);
            }
            wgpu::PollType::Wait {
                submission_index: queue.submit([enc.finish()]),
                timeout: None,
            }
        };
        // enough work that the other thread is still waiting when this one goes on
        let mut times = 1;
        let took = loop {
            let start = std::time::Instant::now();
            device.poll(work(times)).unwrap();
            let took = start.elapsed();
            if took.as_millis() > 300 {
                break took;
            }
            times *= 2;
        };
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d {
                width: 4,
                height: 4,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::COPY_DST,
            texture_binding_view_dimension: None,
            view_formats: &[],
        });
        let how = work(times);
        // sched: exempt test-only thread waiting for the GPU
        std::thread::scope(|s| {
            s.spawn(|| device.poll(how).unwrap());
            std::thread::sleep(std::time::Duration::from_millis(30));
            // takes the lock presenting takes (a submission waits for the one before in lavapipe itself)
            let start = std::time::Instant::now();
            texture.destroy();
            let held = start.elapsed();
            assert!(held * 4 < took, "held up {held:?} by {took:?} of work");
        });
    }

    /// Two devices never open at once: Vulkan's loader can crash when they do ([`OPENING`]).
    #[test]
    fn a_device_waits_for_the_one_being_opened() {
        let (tell, opened) = std::sync::mpsc::channel();
        let before = OPENING.lock().unwrap_or_else(|e| e.into_inner());
        // sched: exempt a test's one thread, waiting for a lock and then opening a device
        let thread =
            std::thread::spawn(move || tell.send(pollster::block_on(device(None)).is_ok()));
        let early = opened.recv_timeout(std::time::Duration::from_secs(1));
        assert!(early.is_err(), "it opened beside the other");
        drop(before);
        assert!(opened.recv().unwrap());
        thread.join().unwrap().unwrap();
    }

    #[test]
    fn gradient_strokes_and_text_share_their_elements_box_and_keep_their_own_stops() {
        let out = crate::format::compile(
            r##"export default (
          <Composition id="film" width={320} height={240} fps={30} duration={2} background="#000">
            <Path id="h" d="M20 20 L260 20" stroke="linear-gradient(90deg, red, blue)" strokeWidth={10} />
            <Path id="v" d="M290 20 L290 220" stroke="linear-gradient(180deg, red, blue)" strokeWidth={10} />
            <Text id="t" text="MOGA" x={140} y={90} size={76} weight={800} color="linear-gradient(90deg, red, blue)" />
            <Rect id="r" x={140} y={180} w={240} h={60} strokeWidth={12}
              stroke="linear-gradient(90deg, lime, yellow)"
              fill={[{at:0,value:"linear-gradient(90deg, red 0%, blue 60%)"},
                     {at:1,value:"linear-gradient(90deg, magenta 40%, cyan 100%)"}]} />
          </Composition>);"##,
        );
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let mut painter = crate::Painter::new(false);
        let runtime = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../runtime");
        let faces = crate::fonts::stage_faces(&runtime).unwrap();
        assert!(crate::fonts::add_used(&mut painter, &faces, "MOGA").unwrap() > 0);
        let frame = out.comp.unwrap().frame_lay(0.5, &mut painter);
        let (prims, tally) = painter.paint(&frame);
        assert_eq!(tally.glyphs, 4);
        assert_eq!(
            prims.gradients.len(),
            5,
            "one gradient across all four glyphs"
        );
        for g in &prims.gradients {
            assert!(
                g.from_px
                    .as_coeffs()
                    .iter()
                    .all(|v| (*v as f32).is_finite())
            );
        }
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut gpu = Renderer::new(device, queue);
        let (_, _, rgba) =
            pollster::block_on(crate::protocol::read(&mut painter, &mut gpu, &frame, None))
                .unwrap();
        let pixel = |x: usize, y: usize| {
            let i = (y * 320 + x) * 4;
            [rgba[i], rgba[i + 1], rgba[i + 2]]
        };
        for (x, y) in [(24, 20), (290, 24)] {
            let [r, _, b] = pixel(x, y);
            assert!(r > 240 && b < 60, "{x},{y}: {r},{b}");
        }
        for (x, y) in [(256, 20), (290, 216)] {
            let [r, _, b] = pixel(x, y);
            assert!(b > 240 && r < 60, "{x},{y}: {r},{b}");
        }
        // The left glyph is redder and the right one bluer, even at their inner edges.
        for (xs, dominant) in [(15..75, 0), (205..265, 2)] {
            let mut ink = 0;
            for x in xs {
                for y in 45..130 {
                    let c = pixel(x, y);
                    if c[0].max(c[2]) > 180 {
                        assert!(c[dominant] > c[2 - dominant], "{x},{y}: {c:?}");
                        ink += 1;
                    }
                }
            }
            assert!(ink > 100);
        }
        // Green stays on the border. Inside, the first mixed stop extends to 20% and the last starts at 80%.
        for (x, y, expected) in [
            (32, 150, [65, 255, 0]),
            (44, 180, [255, 0, 128]),
            (236, 180, [0, 128, 255]),
        ] {
            let actual = pixel(x, y);
            assert!(
                actual
                    .into_iter()
                    .zip(expected)
                    .all(|(a, e)| a.abs_diff(e) <= 3),
                "{x},{y}: {actual:?}"
            );
        }
    }

    /// `pic` drawn into a `size` × `size` frame, scaled by `scale`, read back as 8-bit RGBA.
    fn drawn(pic: crate::media::Picture, scale: f64, size: u32) -> Vec<u8> {
        drawn_on(pic, scale, size, [0.0, 0.0, 0.0, 1.0])
    }

    /// As [`drawn`], over `ground` (premultiplied sRGB).
    fn drawn_on(pic: crate::media::Picture, scale: f64, size: u32, ground: [f32; 4]) -> Vec<u8> {
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        drawn_by(&mut Renderer::new(device, queue), pic, scale, size, ground)
    }

    /// As [`drawn_on`], by `r`.
    fn drawn_by(
        r: &mut Renderer,
        pic: impl Into<std::sync::Arc<crate::media::Picture>>,
        scale: f64,
        size: u32,
        ground: [f32; 4],
    ) -> Vec<u8> {
        let pic = pic.into();
        let (w, h) = (pic.width as f32, pic.height as f32);
        let prims = Prims {
            width: size,
            height: size,
            ground,
            ops: vec![Op::Picture(PicturePrim {
                log: None,
                cst: None,
                paint: None,
                stroke_paint: None,
                transform: Affine::scale(scale),
                size: [w, h],
                radius: 0.0,
                border: 0.0,
                fill: [0.0; 4],
                stroke: [0.0; 4],
                opacity: 1.0,
                picture: 0,
                uv: [1.0 / w, 0.0, 0.0, 1.0 / h, 0.0, 0.0],
                dest: [0.0, 0.0, w, h],
            })],
            pictures: vec![pic],
            ..Default::default()
        };
        read_square(r, &prims, size)
    }

    pub(super) fn read_square(r: &mut Renderer, prims: &Prims, size: u32) -> Vec<u8> {
        let target = r.target(size, size);
        r.draw_target(prims, &target.create_view(&Default::default()));
        let row = size * 4;
        let padded = row.div_ceil(256) * 256;
        let buffer = r.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: (padded * size) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut enc = r.device.create_command_encoder(&Default::default());
        enc.copy_texture_to_buffer(
            target.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded),
                    rows_per_image: None,
                },
            },
            target.size(),
        );
        r.queue.submit([enc.finish()]);
        buffer.slice(..).map_async(wgpu::MapMode::Read, |_| {});
        r.device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let data = buffer.slice(..).get_mapped_range().unwrap();
        (0..size as usize)
            .flat_map(|y| data[y * padded as usize..][..row as usize].to_vec())
            .collect()
    }

    #[test]
    fn layer_log_blends_in_linear_light_without_changing_other_uses() {
        use crate::colour::{Output, Source, from_working, to_working_in};
        let src = r#"export default (
          <Composition id="film" width={64} height={64} fps={24} duration={4}>
            <Image id="a" x={8} y={32} w={16} h={64} src="clip.png" />
            <Image id="b" x={24} y={32} w={16} h={64} src="clip.png" logEnabled={false}/>
            <Image id="c" x={40} y={32} w={16} h={64} src="clip.png" logStrength={[{at:0,value:0},{at:2,value:100,ease:"linear"}]}/>
            <Image id="d" x={56} y={32} w={16} h={64} src="clip.png" logPreset={[{at:0,value:"logc4-awg4"},{at:2,value:"inherit"}]} />
          </Composition>);"#;
        let out = crate::format::compile(src);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let sony = Source::interpret("slog3-sgamut3cine").unwrap();
        let arri = Source::interpret("logc4-awg4").unwrap();
        let mut painter = crate::Painter::new(false);
        let mut media = crate::media::Media::new(crate::media::native(), ".");
        media.interpret("clip.png", Some(sony));
        media.insert(
            "clip.png",
            -1,
            crate::media::Picture::new(
                1,
                1,
                crate::media::Layout::Rgba8,
                vec![112, 96, 104, 255],
                0,
            ),
        );
        painter.media = Some(media);
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut renderer = Renderer::new(device, queue);
        let rgb = [112., 96., 104.].map(|v| v / 255.);
        let raw = to_working_in(rgb, Source::SRGB, Output::Srgb);
        for t in [1., 2., 0., 1.] {
            let frame = comp.frame_lay(t, &mut painter);
            let (prims, _) = painter.paint(&frame);
            assert_eq!(prims.pictures.len(), 1);
            let drawn = read_square(&mut renderer, &prims, 64);
            for (x, colour, strength) in [
                (8, sony, 1.),
                (24, sony, 0.),
                (40, sony, t / 2.),
                (56, if t < 2. { arri } else { sony }, 1.),
            ] {
                let log = to_working_in(rgb, colour, Output::Srgb);
                let want = from_working(
                    std::array::from_fn(|i| raw[i] + (log[i] - raw[i]) * strength),
                    Output::Srgb,
                );
                for i in 0..3 {
                    let got = drawn[(32 * 64 + x) * 4 + i] as f64;
                    assert!(
                        (got - want[i] * 255.).abs() < 2.,
                        "time {t}, x {x}: got {got}, expected {}",
                        want[i] * 255.
                    );
                }
            }
        }
    }

    /// A placement's colour space transform (colour.md, "A colour space transform on a layer"): into a camera's codes
    /// and shown as display values, mixed in linear light, decoding a file's own codes once, round trip around a grade's
    /// LUT, every use of one picture its own, drawn the same whichever way the playhead goes.
    #[test]
    fn layer_cst_converts_each_placement_of_one_picture_on_its_own() {
        use crate::colour::{
            Output, Source, camera, from_working, mul_vec, srgb_decode, srgb_encode, to_working_in,
        };
        let src = r#"export default (
          <Composition id="film" width={128} height={64} fps={24} duration={4}>
            <Image id="a" x={8} y={32} w={16} h={64} src="clip.png" />
            <Image id="b" x={24} y={32} w={16} h={64} src="clip.png" cstTarget="logc3-awg3" />
            <Image id="c" x={40} y={32} w={16} h={64} src="clip.png" cstTarget="logc3-awg3" cstStrength={[{at:0,value:0},{at:2,value:100,ease:"linear"}]} />
            <Image id="d" x={56} y={32} w={16} h={64} src="clip.png" cstSource="slog3-sgamut3cine" />
            <Image id="e" x={72} y={32} w={16} h={64} src="clip.png" cstTarget="logc3-awg3" cstEnabled={false} />
            <Image id="f" x={88} y={32} w={16} h={64} src="clip.png" cstSource="logc3-awg3" cstTarget="logc3-awg3" />
            <Group id="g">
              <Image id="h" x={104} y={32} w={16} h={64} src="clip.png" cstTarget="logc3-awg3" />
              <Grade id="look" lut="logc3.cube" />
            </Group>
          </Composition>);"#;
        let out = crate::format::compile(src);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let sony = Source::interpret("slog3-sgamut3cine").unwrap();
        let arri = Source::interpret("logc3-awg3").unwrap();
        let encode = |lin: [f64; 3], s: Source| {
            mul_vec(s.primaries.from_working(), lin).map(|v| camera::encode(v, s.transfer))
        };
        let decode = |codes: [f64; 3], s: Source| {
            mul_vec(
                s.primaries.to_working(),
                codes.map(|c| camera::decode(c, s.transfer)),
            )
        };
        // a LUT that takes LogC3 codes back to display values: the grade a LogC3 look would be
        let n = 33;
        let mut cube = format!("LUT_3D_SIZE {n}\n");
        for b in 0..n {
            for g in 0..n {
                for r in 0..n {
                    let at = |i: usize| i as f64 / (n - 1) as f64;
                    let lin = decode([at(r), at(g), at(b)], arri);
                    let d = lin.map(|v| srgb_encode(v.clamp(0., 1.)));
                    cube += &format!("{} {} {}\n", d[0], d[1], d[2]);
                }
            }
        }
        let mut painter = crate::Painter::new(false);
        let mut media = crate::media::Media::new(crate::media::native(), ".");
        media.interpret("clip.png", Some(sony));
        media.insert_lut("logc3.cube", &cube);
        media.insert(
            "clip.png",
            -1,
            crate::media::Picture::new(
                1,
                1,
                crate::media::Layout::Rgba8,
                vec![112, 96, 104, 255],
                0,
            ),
        );
        painter.media = Some(media);
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut renderer = Renderer::new(device, queue);
        let rgb = [112., 96., 104.].map(|v| v / 255.);
        let decoded = to_working_in(rgb, sony, Output::Srgb);
        let flat = encode(decoded, arri).map(srgb_decode);
        let shown = |w: [f64; 3]| from_working(w, Output::Srgb);
        for t in [1., 2., 0., 1.5] {
            let frame = comp.frame_lay(t, &mut painter);
            let (prims, _) = painter.paint(&frame);
            assert_eq!(prims.pictures.len(), 1, "one picture for every use");
            let drawn = read_wide(&mut renderer, &prims, 128, 64);
            let mix = |a: [f64; 3], b: [f64; 3], s: f64| {
                std::array::from_fn(|i| a[i] + (b[i] - a[i]) * s)
            };
            for (x, want, within) in [
                (8, shown(decoded), 2.),
                (24, shown(flat), 2.),
                (40, shown(mix(decoded, flat, t / 2.)), 2.),
                (56, shown(decoded), 2.),
                (72, shown(decoded), 2.),
                (88, rgb, 2.),
                (104, shown(decoded), 3.),
            ] {
                for i in 0..3 {
                    let got = drawn[(32 * 128 + x) * 4 + i] as f64;
                    assert!(
                        (got - want[i] * 255.).abs() < within,
                        "time {t}, x {x}: got {got}, expected {}",
                        want[i] * 255.
                    );
                }
            }
        }
    }

    /// The shaders' camera encoding (colour/camera.rs wgsl, `camera_encode`) is the CPU's `encode` for every camera
    /// space a transform can target, through its gamut: dark, mid and bright colours, and one past white.
    #[test]
    fn a_cst_target_encodes_every_camera_space_as_the_cpu_does() {
        use crate::colour::{Source, camera, mul_vec, srgb_decode};
        let ids = crate::format::CST_SPACES[1..].to_vec();
        let width = 8 * ids.len() as u32;
        let layers: String = ids
            .iter()
            .enumerate()
            .map(|(i, id)| {
                format!(
                    r#"<Image id="i{i}" x={{{}}} y={{8}} w={{8}} h={{16}} src="p.png" cstTarget="{id}" />"#,
                    i * 8 + 4
                )
            })
            .collect();
        let src = format!(
            r#"export default (<Composition id="film" width={{{width}}} height={{16}} fps={{24}} duration={{1}}>{layers}</Composition>);"#
        );
        let out = crate::format::compile(&src);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut renderer = Renderer::new(device, queue);
        for colour in [
            [20u8, 24, 30],
            [112, 96, 104],
            [200, 180, 160],
            [255, 250, 240],
        ] {
            let mut painter = crate::Painter::new(false);
            let mut media = crate::media::Media::new(crate::media::native(), ".");
            let [r, g, b] = colour;
            media.insert(
                "p.png",
                -1,
                crate::media::Picture::new(
                    1,
                    1,
                    crate::media::Layout::Rgba8,
                    vec![r, g, b, 255],
                    0,
                ),
            );
            painter.media = Some(media);
            let frame = comp.frame_lay(0., &mut painter);
            let (prims, _) = painter.paint(&frame);
            let drawn = read_wide(&mut renderer, &prims, width, 16);
            let lin = colour.map(|v| srgb_decode(v as f64 / 255.));
            for (i, id) in ids.iter().enumerate() {
                let s = Source::interpret(id).unwrap();
                let want =
                    mul_vec(s.primaries.from_working(), lin).map(|v| camera::encode(v, s.transfer));
                for c in 0..3 {
                    let got = drawn[(8 * width as usize + i * 8 + 4) * 4 + c] as f64;
                    let want = (want[c].clamp(0., 1.) * 255.).round();
                    assert!(
                        (got - want).abs() <= 1.5,
                        "{id} {colour:?} channel {c}: got {got}, expected {want}"
                    );
                }
            }
        }
    }

    /// A clip whose file is interpreted as LogC4: a transform from LogC4 has the Log node decode it as LogC4 from the
    /// decoder's own planes, so the clip is decoded once; LogC4 to LogC4 gives its codes back.
    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn a_camera_cst_source_decodes_a_clip_once() {
        use crate::colour::{Output, Source, camera, from_working, mul_vec};
        let dir = std::env::temp_dir().join(format!("moga-layer-cst-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let status = std::process::Command::new("ffmpeg")
            .args([
                "-loglevel",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=0x404040:size=64x64:rate=24:duration=1",
                "-pix_fmt",
                "yuv444p",
                "-color_range",
                "pc",
            ])
            .arg(dir.join("clip.mp4"))
            .status()
            .unwrap();
        assert!(status.success());
        let mut painter = crate::Painter::new(false);
        let mut media =
            crate::media::Media::new(Box::new(crate::media::ffmpeg::Ffmpeg::default()), &dir);
        let arri = Source::interpret("logc4-awg4").unwrap();
        media.interpret("clip.mp4", Some(arri));
        painter.media = Some(media);
        let out = crate::format::compile(
            r#"export default (
          <Composition id="film" width={64} height={64} fps={24} duration={1}>
            <Video id="a" src="clip.mp4" x={8} y={32} w={16} h={64}/>
            <Video id="b" src="clip.mp4" x={24} y={32} w={16} h={64} cstSource="logc4-awg4"/>
            <Video id="c" src="clip.mp4" x={40} y={32} w={16} h={64} cstSource="logc4-awg4" cstTarget="logc4-awg4"/>
            <Video id="d" src="clip.mp4" x={56} y={32} w={16} h={64} logEnabled={false}/>
          </Composition>);"#,
        );
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let frame = out.comp.unwrap().frame_lay(0., &mut painter);
        let (prims, _) = painter.paint(&frame);
        assert!(prims.missing.is_empty(), "{:?}", prims.missing);
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let pixels = read_square(&mut Renderer::new(device, queue), &prims, 64);
        // each placement's red averaged over a 12 × 48 block: an 8-bit target is dithered, a level either way per pixel
        let [a, b, c, d] = [8, 24, 40, 56].map(|x0| {
            let mut sum = 0.;
            for y in 8..56 {
                for x in x0 - 6..x0 + 6 {
                    sum += pixels[(y * 64 + x) * 4] as f64;
                }
            }
            sum / (48. * 12.)
        });
        // the original, and the transform's identity, show the file's dark grey as it is
        assert!(
            (d - 64.).abs() < 10. && (c - d).abs() < 2.,
            "{a} {b} {c} {d}"
        );
        // decoded once, by the transform, as the CPU decodes code 128 (no second decode of linear light)
        // Decoded once, by the transform: the same light the Log node gives this shadow (its highlight roll-off leaves
        // shadows alone), not that light decoded again as if it were codes. How the decoded light compares with the
        // CPU's curve is the picture test's (layer_cst_converts_each_placement_of_one_picture_on_its_own): here the
        // codes reach the shader through the decoder's planes, which an 8-bit display value only approximates.
        let twice = from_working(
            mul_vec(
                arri.primaries.to_working(),
                [b / 255.; 3].map(|v| camera::decode(v, arri.transfer)),
            ),
            Output::Srgb,
        )[0] * 255.;
        assert!((a - b).abs() < 3. && (a - d).abs() > 20., "{a} {b} {d}");
        assert!((b - twice).abs() > 20., "{b} {twice}");
        drop(painter);
        std::fs::remove_dir_all(dir).unwrap();
    }

    fn read_wide(r: &mut Renderer, prims: &Prims, w: u32, h: u32) -> Vec<u8> {
        let target = r.target(w, h);
        r.draw_target(prims, &target.create_view(&Default::default()));
        let row = w * 4;
        let padded = row.div_ceil(256) * 256;
        let buffer = r.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: (padded * h) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut enc = r.device.create_command_encoder(&Default::default());
        enc.copy_texture_to_buffer(
            target.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded),
                    rows_per_image: None,
                },
            },
            target.size(),
        );
        r.queue.submit([enc.finish()]);
        buffer.slice(..).map_async(wgpu::MapMode::Read, |_| {});
        r.device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let data = buffer.slice(..).get_mapped_range().unwrap();
        (0..h as usize)
            .flat_map(|y| data[y * padded as usize..][..row as usize].to_vec())
            .collect()
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn layer_log_video_keeps_two_ranges_of_one_frame() {
        use crate::colour::{Source, srgb_decode, srgb_encode};
        let dir = std::env::temp_dir().join(format!("moga-layer-log-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let status = std::process::Command::new("ffmpeg")
            .args([
                "-loglevel",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=gray:size=64x64:rate=24:duration=1",
                "-pix_fmt",
                "yuv420p",
            ])
            .arg(dir.join("clip.mp4"))
            .status()
            .unwrap();
        assert!(status.success());
        let mut painter = crate::Painter::new(false);
        let mut media =
            crate::media::Media::new(Box::new(crate::media::ffmpeg::Ffmpeg::default()), &dir);
        media.interpret("clip.mp4", Some(Source::interpret("logc4-awg4").unwrap()));
        painter.media = Some(media);
        let out = crate::format::compile(
            r#"export default (
          <Composition id="film" width={64} height={64} fps={24} duration={1}>
            <Video id="a" src="clip.mp4" x={8} y={32} w={16} h={64}/>
            <Video id="b" src="clip.mp4" x={24} y={32} w={16} h={64} logEnabled={false}/>
            <Video id="c" src="clip.mp4" x={40} y={32} w={16} h={64} logStrength={50}/>
            <Video id="d" src="clip.mp4" x={56} y={32} w={16} h={64} logPreset="slog3-sgamut3cine"/>
          </Composition>);"#,
        );
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let frame = out.comp.unwrap().frame_lay(0., &mut painter);
        let (prims, _) = painter.paint(&frame);
        assert!(prims.missing.is_empty(), "{:?}", prims.missing);
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let pixels = read_square(&mut Renderer::new(device, queue), &prims, 64);
        let [a, b, c, d] = [8, 24, 40, 56].map(|x| pixels[(32 * 64 + x) * 4] as f64);
        assert!(
            (b - 128.).abs() < 3. && (a - b).abs() > 5. && (a - d).abs() > 5.,
            "{a} {b} {c} {d}"
        );
        let mid = 255. * srgb_encode((srgb_decode(a / 255.) + srgb_decode(b / 255.)) / 2.);
        assert!((mid - c).abs() < 2., "{mid} vs {c}");
        drop(painter);
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// What a device refuses while something is made reaches the caller, not the uncaptured-error handler.
    #[test]
    fn checked_returns_what_the_device_refused() {
        let (_, device, _) = pollster::block_on(device(None)).unwrap();
        let refused = pollster::block_on(refused_while(&device, || {
            device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some("refused"),
                source: wgpu::ShaderSource::Wgsl("fn f() -> f32 { return nothing; }".into()),
            })
        }))
        .expect_err("an unparsable shader is refused");
        assert!(
            refused.message.contains("create_shader_module")
                && refused.message.contains("'refused'"),
            "{refused}"
        );
        let made = pollster::block_on(refused_while(&device, || 7));
        assert_eq!(made.unwrap(), 7);
    }

    /// Every backend this machine has makes the renderer without an error and draws a picture with it: D3D12 on
    /// Windows too, which the Studio's preview takes there and once drew nothing on (#2262).
    #[test]
    fn a_renderer_draws_on_every_backend_this_machine_has() {
        let mut drew = vec![];
        for backends in [
            wgpu::Backends::VULKAN,
            wgpu::Backends::DX12,
            wgpu::Backends::METAL,
        ] {
            let Some((adapter, device, queue)) = device_on(backends) else {
                eprintln!("skipped {backends:?}: no device");
                continue;
            };
            let name = adapter.get_info().name;
            let (made, heard) = std::sync::mpsc::channel();
            let mut making = Making::start(device.clone(), queue, FORMAT, move || {
                let _ = made.send(());
            });
            if making.kit.is_some() {
                heard.recv().expect("told when it is made");
            }
            let (here, mut between) = (making.kit.is_none(), 0);
            let mut r = making
                .take(&mut || between += 1)
                .expect("an answer by then")
                .unwrap_or_else(|e| panic!("{backends:?} ({name}) refused the renderer: {e}"));
            // made on this thread, its host was let in meanwhile: it has a film to get ready (#3231)
            assert!(!here || between > 1, "{backends:?} ({name})");
            // and what it leaves for a film with blend modes, or a project with a colour configuration or a display view
            for (apart, what) in [
                (&r.blend, "blend modes'"),
                (&r.config_pictures, "configuration's"),
            ] {
                if let Err(e) = apart.get() {
                    panic!("{backends:?} ({name}) refused the {what}: {e}");
                }
            }
            pollster::block_on(refused_while(&device, || {
                r.present_for(FORMAT, true);
            }))
            .unwrap_or_else(|e| panic!("{backends:?} ({name}) refused the view's present: {e}"));
            let red = crate::media::Picture::new(
                4,
                4,
                crate::media::Layout::Rgba8,
                [255, 0, 0, 255].repeat(16),
                0,
            );
            let rgba = drawn_by(&mut r, red, 2.0, 8, [0.0, 0.0, 0.0, 1.0]);
            let middle = &rgba[(4 * 8 + 4) * 4..][..3];
            assert!(
                middle[0] > 240 && middle[1] < 15 && middle[2] < 15,
                "{backends:?} ({name}) drew {middle:?}"
            );
            drew.push(format!("{backends:?} ({name})"));
        }
        eprintln!("drew on {drew:?}");
        assert!(!drew.is_empty(), "no backend had a device");
    }

    /// What goes wrong in the host's own work between two pipelines is not taken for a device that refused the
    /// renderer: an error goes to the device's handler, a panic to the host.
    #[test]
    fn what_fails_between_two_pipelines_is_the_hosts_own() {
        use std::panic::{AssertUnwindSafe, catch_unwind};
        let backends = wgpu::Backends::VULKAN | wgpu::Backends::METAL;
        let Some((_, device, queue)) = device_on(backends) else {
            eprintln!("skipped: no device whose renderer is made on its host's thread");
            return;
        };
        let (tell, heard) = std::sync::mpsc::channel();
        device.on_uncaptured_error(std::sync::Arc::new(move |e: wgpu::Error| {
            let _ = tell.send(e.to_string());
        }));
        let start = || Making::start(device.clone(), queue.clone(), FORMAT, || {});
        let mut failed = 0;
        let made = start().take(&mut || {
            failed += 1;
            let _ = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some("the host's"),
                source: wgpu::ShaderSource::Wgsl("fn f() -> f32 { return nothing; }".into()),
            });
        });
        if let Err(e) = made.expect("made on this thread") {
            panic!("the renderer was refused: {e}");
        }
        let heard: Vec<String> = heard.try_iter().collect();
        assert!(failed > 0 && heard.len() == failed, "{heard:?}");
        assert!(heard.iter().all(|e| e.contains("the host's")), "{heard:?}");

        let mut making = start();
        let panicked = catch_unwind(AssertUnwindSafe(|| {
            making.take(&mut || panic!("the host's"))
        }));
        assert!(panicked.is_err());
        // no scope was left open to swallow what comes next
        assert!(matches!(making.take(&mut || {}), Some(Ok(_))));
    }

    /// Black and white columns a texel wide: what shimmers most when shrunk.
    fn stripes(n: u32) -> crate::media::Picture {
        let pixels = (0..n * n)
            .flat_map(|i| {
                let v = if (i % n).is_multiple_of(2) { 0 } else { 255 };
                [v, v, v, 255]
            })
            .collect();
        crate::media::Picture::new(n, n, crate::media::Layout::Rgba8, pixels, 0)
    }

    /// A decoder's own P010 (`Layout::Yuv`, Media Foundation's for a 10-bit or wide-gamut clip) is turned into RGB on
    /// the GPU as the CPU turns it (`yuv::rgba16`): drawn either way, the frames agree, in its own colour too.
    #[test]
    fn p010_planes_draw_as_their_cpu_conversion() {
        let (w, h) = (64usize, 32usize);
        let (cw, ch) = (w / 2, h / 2);
        // a ramp in Y′ across, Cb down and Cr across the chroma plane: 10-bit codes in the top bits of 16
        let mut packed = Vec::new();
        for y in 0..h {
            for x in 0..w {
                let v = 64 + (x * 876 / (w - 1)) as u16 + (y as u16 & 1);
                packed.extend_from_slice(&(v << 6).to_le_bytes());
            }
        }
        for y in 0..ch {
            for x in 0..cw {
                let cb = 160 + (y * 700 / (ch - 1)) as u16;
                let cr = 160 + (x * 700 / (cw - 1)) as u16;
                packed.extend_from_slice(&(cb << 6).to_le_bytes());
                packed.extend_from_slice(&(cr << 6).to_le_bytes());
            }
        }
        let layout = crate::media::Layout::yuv420(crate::media::YuvMatrix::Bt2020, true, false);
        assert_eq!(packed.len(), layout.bytes(w as u32, h as u32));
        let rgba = crate::yuv::rgba16(layout.yuv().unwrap(), (w, h), &packed);
        let colour = crate::colour::Source {
            primaries: crate::colour::Primaries::Bt2020,
            transfer: crate::colour::Transfer::Hlg,
            peak: 0,
            input: None,
        };
        let pictures = [(layout, packed), (crate::media::Layout::Rgba16, rgba)].map(|(l, px)| {
            let mut p = crate::media::Picture::new(w as u32, h as u32, l, px, 0);
            p.opaque = true;
            p.colour = colour;
            p
        });
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut r = Renderer::new(device, queue);
        let [gpu, cpu] = pictures.map(|p| drawn_by(&mut r, p, 1.0, w as u32, [0.0, 0.0, 0.0, 1.0]));
        let rows = w * h * 4;
        let worst = gpu[..rows]
            .iter()
            .zip(&cpu[..rows])
            .map(|(a, b)| a.abs_diff(*b))
            .max()
            .unwrap();
        assert!(
            worst <= 1,
            "the GPU's P010 differs from the CPU's by {worst}"
        );
        assert!(
            gpu[..rows].chunks(4).any(|p| p[0] != p[1]),
            "a colour, not grey"
        );
    }

    /// Footage read in every camera Log interpretation is drawn as the CPU converts it (`colour::to_working_in`): the
    /// shader's curves and gamuts are the ones `colour::camera` states and checks against OpenColorIO. A ramp of codes
    /// from under black to over white, the three channels apart so the gamut shows, drawn into an sRGB frame.
    #[test]
    fn camera_log_draws_as_the_cpu_converts_it() {
        use crate::colour::{Output, Source, camera::INTERPRETATIONS};
        let (w, h) = (64usize, 4usize);
        let code = |x: usize, y: usize, c: usize| -> f64 {
            // channels a few steps apart, rows apart, from code 0 to 1023
            ((x * 1023 / (w - 1)) as f64 + ((y * 3 + c) * 23) as f64).min(1023.0) / 1023.0
        };
        let packed: Vec<u8> = (0..h)
            .flat_map(|y| (0..w).map(move |x| (x, y)))
            .flat_map(|(x, y)| {
                let v = |c| ((code(x, y, c) * 65535.0).round() as u16).to_le_bytes();
                [v(0), v(1), v(2), 65535u16.to_le_bytes()].concat()
            })
            .collect();
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut r = Renderer::new(device, queue);
        for i in INTERPRETATIONS {
            let colour = Source::interpret(i.id).unwrap();
            let mut p = crate::media::Picture::new(
                w as u32,
                h as u32,
                crate::media::Layout::Rgba16,
                packed.clone(),
                0,
            );
            p.opaque = true;
            p.colour = colour;
            let gpu = drawn_by(&mut r, p, 1.0, w as u32, [0.0, 0.0, 0.0, 1.0]);
            let mut worst = 0.0f64;
            for y in 0..h {
                for x in 0..w {
                    let rgb = std::array::from_fn(|c| code(x, y, c));
                    let want = crate::colour::from_working(
                        crate::colour::to_working_in(rgb, colour, Output::Srgb),
                        Output::Srgb,
                    );
                    for c in 0..3 {
                        let got = gpu[(y * w + x) * 4 + c] as f64;
                        worst = worst.max((got - want[c] * 255.0).abs());
                    }
                }
            }
            assert!(
                worst <= 1.5,
                "{}: the GPU differs from the CPU by {worst:.2} of 255",
                i.id
            );
        }
    }

    /// ProRes 4444's planes (`media::craft`): 4:4:4 would hide the spread, so 4:2:2 with an alpha plane and chroma that
    /// jumps between columns, spread bicubic; and 4:2:0 as AVFoundation's clips site it, on a pair's first pixel and
    /// on its first row too. Turned into RGB on the GPU as the CPU turns it (`yuv::rgba16`), alpha and all, the frames
    /// drawn over black agree.
    #[test]
    fn planes_spread_bicubic_draw_as_their_cpu_conversion() {
        use crate::yuv::Sampling::{S420, S422};
        for (sampling, left, top) in [
            (S422, false, false),
            (S420, true, false),
            (S420, true, true),
        ] {
            bicubic_planes_draw_as_on_the_cpu(sampling, left, top);
        }
    }

    fn bicubic_planes_draw_as_on_the_cpu(sampling: crate::yuv::Sampling, left: bool, top: bool) {
        let (w, h) = (64usize, 32usize);
        let (_, ch) = sampling.chroma(w as u32, h as u32);
        let (cw, ch) = (w / 2, ch as usize);
        let mut packed = Vec::new();
        let mut push = |v: u16| packed.extend_from_slice(&v.to_le_bytes());
        for y in 0..h {
            for x in 0..w {
                push((64 + (x * 876 / (w - 1)) as u16 + (y as u16 & 1)) << 6);
            }
        }
        for y in 0..ch {
            for x in 0..cw {
                // a hard edge every fourth sample, where the bicubic filter rings
                let cb = if (x / 4) % 2 == 0 { 200 } else { 820 };
                let cr = 160 + (y * 700 / (ch - 1)) as u16;
                push(cb << 6);
                push(cr << 6);
            }
        }
        for _ in 0..h {
            for x in 0..w {
                push((x * 65535 / (w - 1)) as u16);
            }
        }
        let layout = crate::media::Layout::Yuv(crate::yuv::Packed {
            planes: crate::yuv::Planes {
                matrix: crate::media::YuvMatrix::Bt709,
                sixteen: true,
                full_range: false,
                chroma: crate::yuv::Chroma::Bicubic { left, top },
                codes: false,
            },
            sampling,
            alpha: true,
        });
        assert_eq!(packed.len(), layout.bytes(w as u32, h as u32));
        let rgba = crate::yuv::rgba16(layout.yuv().unwrap(), (w, h), &packed);
        let pictures = [(layout, packed), (crate::media::Layout::Rgba16, rgba)]
            .map(|(l, px)| crate::media::Picture::new(w as u32, h as u32, l, px, 0));
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut r = Renderer::new(device, queue);
        let [gpu, cpu] = pictures.map(|p| drawn_by(&mut r, p, 1.0, w as u32, [0.0, 0.0, 0.0, 1.0]));
        let rows = w * h * 4;
        let worst = gpu[..rows]
            .iter()
            .zip(&cpu[..rows])
            .map(|(a, b)| a.abs_diff(*b))
            .max()
            .unwrap();
        assert!(
            worst <= 1,
            "{sampling:?}, left {left}, top {top}: the GPU's planes differ from the CPU's by {worst}"
        );
        // transparent at the left, so black there; colour at the right
        assert!(gpu[..4].iter().take(3).all(|&c| c == 0), "{:?}", &gpu[..4]);
        assert!(gpu[(w - 1) * 4..w * 4].iter().take(3).any(|&c| c > 20));
    }

    /// A picture packed row by row is the bytes its rows were packed with, whether they went straight into a buffer
    /// of the shared device (an NV12 one always does) or into its pool's.
    #[test]
    fn a_picture_packed_row_by_row_holds_its_rows() {
        use crate::media::{Layout, Pool, YuvMatrix, staging};
        use crate::yuv::{Chroma, Packed, Planes, Sampling};
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let _ring = staging::share(&device, &queue);
        let yuv16 = Layout::Yuv(Packed {
            planes: Planes {
                matrix: YuvMatrix::Bt709,
                sixteen: true,
                full_range: false,
                chroma: Chroma::Bicubic {
                    left: false,
                    top: false,
                },
                codes: false,
            },
            sampling: Sampling::S422,
            alpha: true,
        });
        // odd sizes: rows no multiple of the 256 bytes a copy's rows start at, chroma rounded up
        for (layout, opaque, (w, h)) in [
            (Layout::Nv12(YuvMatrix::Bt709), true, (101u32, 31u32)),
            (yuv16, false, (99, 30)),
        ] {
            let byte = |plane: usize, y: usize, x: usize| (plane * 71 + y * 13 + x * 7) as u8;
            let mut want = Vec::new();
            let p = staging::pack(w, h, layout, opaque, &Pool::default(), |plane, y, row| {
                for (x, b) in row.iter_mut().enumerate() {
                    *b = byte(plane, y, x);
                }
                want.extend_from_slice(row);
            });
            assert_eq!(want.len(), layout.bytes(w, h), "{layout:?}");
            if matches!(layout, Layout::Nv12(_)) {
                assert!(p.staged.is_some() && p.pixels.is_empty());
            }
            assert!(p.packed() == want, "{layout:?}");
        }
    }

    /// The previews of two projects draw on one device: a clip's frame goes from its buffer to either's textures, and to
    /// those of the one left when the other closes (#3266). Any other way it is read back from the GPU first.
    #[test]
    fn two_renderers_of_a_device_both_draw_staged_frames() {
        use crate::media::{Layout, Picture, staging};
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let first = Renderer::new(device.clone(), queue.clone());
        let second = Renderer::new(device, queue);
        let staged = || {
            let mut frame = Picture::new(64, 32, Layout::Rgba8, vec![255; 64 * 32 * 4], 0);
            frame.opaque = true;
            first.staging.stage(&mut frame);
            frame
        };
        for r in [&first, &second] {
            assert!(staging::take(&staged(), &r.staging).is_some());
        }
        drop(second);
        assert!(staging::take(&staged(), &first.staging).is_some());
    }

    /// A staged frame let go of after the last poll waits for its buffer to be mapped again, which holds no device: that
    /// goes with its renderer and frames (#2936).
    #[test]
    fn a_staged_frame_on_its_way_back_holds_no_device() {
        use crate::media::{Layout, Pool, YuvMatrix, staging};
        use std::sync::Arc;
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let held = Arc::new(());
        let gone = Arc::downgrade(&held);
        device.set_device_lost_callback(move |_, _| drop(held.clone()));
        let ring = staging::share(&device, &queue);
        let nv12 = Layout::Nv12(YuvMatrix::Bt709);
        let frame = staging::pack(64, 32, nv12, true, &Pool::default(), |_, _, row| {
            row.fill(90)
        });
        staging::take(&frame, &ring).expect("staged in it");
        drop(frame);
        drop((ring, device, queue));
        assert!(gone.upgrade().is_none());
    }

    /// A frame its decoder staged (`media::staging`), its rows padded in the buffer, gives its pixels back to its pool
    /// and draws as the same frame uploaded from them, again once its texture was let go; the CPU reads its pixels
    /// from the buffer, before and after the GPU took it; once it is dropped its buffer comes back, and the next frame
    /// is staged in it rather than in a new one.
    #[test]
    fn a_staged_frame_draws_as_its_pixels_and_its_buffer_comes_back() {
        use crate::media::{Layout, Picture, Pool, YuvMatrix};
        use std::sync::Arc;
        // 100 wide: no row is a multiple of the 256 bytes a copy's rows start at
        let (w, h) = (100u32, 30u32);
        let nv12: Vec<u8> = (0..Layout::Nv12(YuvMatrix::Bt709).bytes(w, h))
            .map(|i| (16 + (i * 7) % 220) as u8)
            .collect();
        let rgba: Vec<u8> = (0..w * h * 4)
            .map(|i| if i % 4 == 3 { 255 } else { (i * 5 % 256) as u8 })
            .collect();
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut r = Renderer::new(device, queue);
        let ground = [0.0, 0.0, 0.0, 1.0];
        for (layout, px) in [
            (Layout::Nv12(YuvMatrix::Bt709), nv12),
            (Layout::Rgba8, rgba),
        ] {
            let picture = || {
                let mut p = Picture::new(w, h, layout, px.clone(), 0);
                p.opaque = true;
                p
            };
            let plain = drawn_by(&mut r, picture(), 1.0, w, ground);
            let pool = Pool::default();
            let mut staged = picture();
            staged.pool = Some(pool.clone());
            r.staging.stage(&mut staged);
            assert!(staged.staged.is_some(), "{layout:?} was not staged");
            assert!(staged.pixels.is_empty(), "{layout:?} kept its pixels");
            assert_eq!(pool.kept(), 1, "{layout:?}'s pixels went back");
            assert_eq!(*staged.packed(), px[..], "{layout:?} read while mapped");
            // the buffers the frames before were staged in, free
            let (before, bytes) = r.staging.kept();
            let staged = Arc::new(staged);
            assert_eq!(
                drawn_by(&mut r, staged.clone(), 1.0, w, ground),
                plain,
                "{layout:?}"
            );
            assert_eq!(*staged.packed(), px[..], "{layout:?} read back");
            // two frames without it let go of its texture: it is copied from its buffer again
            for _ in 0..2 {
                drawn_by(&mut r, picture(), 1.0, w, ground);
            }
            assert_eq!(
                drawn_by(&mut r, staged.clone(), 1.0, w, ground),
                plain,
                "{layout:?} again"
            );
            for _ in 0..2 {
                drawn_by(&mut r, picture(), 1.0, w, ground);
            }
            drop(staged);
            r.device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
            assert_eq!(
                r.staging.kept().0,
                before + 1,
                "{layout:?}'s buffer came back"
            );
            let mut next = picture();
            r.staging.stage(&mut next);
            assert_eq!(
                r.staging.kept().0,
                before,
                "{layout:?} staged in the same buffer"
            );
            assert_eq!(r.staging.kept().1, bytes, "{layout:?} made no new buffer");
        }
    }

    #[test]
    fn a_picture_shrunk_to_a_fifth_is_its_mean_not_every_fifth_column() {
        // each pixel's centre falls on one texel's centre: without a mip chain, black or white
        let got = drawn(stripes(255), 0.2, 51);
        let reds: Vec<u8> = got.chunks(4).map(|p| p[0]).collect();
        let (lo, hi) = (*reds.iter().min().unwrap(), *reds.iter().max().unwrap());
        assert!(
            lo >= 118 && hi <= 138,
            "shrunk stripes range {lo}..{hi}, not an even grey: {:?}",
            reds.iter()
                .enumerate()
                .filter(|(_, v)| **v > 138)
                .map(|(i, _)| (i % 51, i / 51))
                .take(12)
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn observing_picture_minification_separates_new_mips_from_bindings() {
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut gpu = Renderer::new(device, queue);
        let picture = std::sync::Arc::new(stripes(64));
        assert!(gpu.observation().is_none());
        gpu.observe(true);
        let mut draw = |scale| {
            drawn_by(&mut gpu, picture.clone(), scale, 32, [0.; 4]);
            let o = gpu.observation().unwrap();
            assert_eq!((o.passes, o.clear_pixels, o.store_pixels), (1, 0, 32 * 32));
            (
                o.allocations,
                o.reuses,
                o.mip_chains,
                o.mip_levels,
                o.mip_bindings,
            )
        };
        assert_eq!(draw(0.5), (1, 0, 0, 0, 0));
        assert_eq!(draw(0.49), (0, 1, 1, 7, 1));
        assert_eq!(draw(0.49), (0, 1, 0, 0, 1));
        gpu.observe(false);
        assert!(gpu.observation().is_none());
    }

    /// Pictures of a few sizes, any texel in them any colour, drawn larger and smaller in any order: an export keeps
    /// less of each and draws it as a preview does, to the byte, also from the file once its pixels were let go.
    #[test]
    fn an_export_keeps_a_picture_at_the_sizes_it_is_drawn_at() {
        use crate::media::{Backend, Decoder, Error, Layout, Media, Pace, Picture};
        struct Noise;
        impl Backend for Noise {
            fn name(&self) -> &'static str {
                "noise"
            }
            fn open_clip(
                &self,
                _: &std::path::Path,
                _: Option<crate::colour::Source>,
            ) -> Result<Box<dyn Decoder>, Error> {
                Err(Error("no clips".into()))
            }
            fn open_picture(&self, path: &std::path::Path, _: u64) -> Result<Picture, Error> {
                let n: u32 = path.file_stem().unwrap().to_str().unwrap().parse().unwrap();
                // sides that halve evenly four times, once and never
                let (w, h) = [(256, 192), (250, 190), (255, 129)][n as usize % 3];
                let mut x = n.wrapping_add(1).wrapping_mul(0x9e37_79b9);
                let pixels = (0..w * h)
                    .flat_map(|_| {
                        x ^= x << 13;
                        x ^= x >> 17;
                        x ^= x << 5;
                        x.to_le_bytes()
                    })
                    .collect();
                Ok(Picture::new(w, h, Layout::Rgba8, pixels, 0))
            }
        }
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut preview = Renderer::new(device.clone(), queue.clone());
        let mut export = Renderer::new(device, queue);
        export.for_export();
        for budget in [1, 1 << 30] {
            let ledger = std::sync::Arc::new(crate::memory::Ledger::new(budget));
            let mut media = Media::new(Box::new(Noise), "/")
                .pace(Pace::Every)
                .with_ledger(ledger);
            let (mut x, mut least) = (7u32, 0);
            for _ in 0..60 {
                x = x.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let n = (x >> 16) % 3;
                let scale = [1.3, 0.6, 0.5, 0.3, 0.24, 0.1, 0.05][(x >> 20) as usize % 7];
                media.next_frame();
                let light = media.picture(&format!("{n}.png")).unwrap();
                // with its pixels the first time, also when short of memory
                assert!(budget == 1 || !light.pixels.is_empty());
                let id = light.id;
                let whole = light.whole().unwrap().map(std::sync::Arc::new);
                let whole = whole.unwrap_or_else(|| light.clone());
                let ground = [0.2, 0.4, 0.6, 1.0];
                let want = drawn_by(&mut preview, whole, scale, 64, ground);
                let got = drawn_by(&mut export, light, scale, 64, ground);
                assert!(want == got, "picture {n} at {scale}, budget {budget}");
                least = least.max(export.textures[&id].reduced.unwrap_or(0));
            }
            assert_eq!(
                least, 2,
                "what one drawn at a twentieth of its size is kept at"
            );
        }
    }

    /// Clips in an export are kept only at the sizes they are drawn at (#3091): random frames of clips and photos come out
    /// as a preview draws them, whether their decoder staged them or not, held for some frames and then drawn larger.
    #[test]
    fn an_export_keeps_a_clip_at_the_size_it_is_drawn_at() {
        use crate::media::{Layout, Picture, staging};
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut preview = Renderer::new(device.clone(), queue.clone());
        let mut export = Renderer::new(device, queue);
        export.for_export();
        let mut x = 11u32;
        let mut below = |n: u32| {
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            x % n
        };
        const SIDE: u32 = 64;
        let mut clips: Vec<(std::sync::Arc<Picture>, std::sync::Arc<Picture>)> = vec![];
        let (mut reduced, mut staged) = (0, 0);
        for frame in 0..80 {
            clips.retain(|_| below(3) == 0);
            while clips.len() < 6 {
                let (w, h) = [(256, 192), (128, 96), (64, 48), (250, 190)][below(4) as usize];
                let layout = [Layout::Rgba8, Layout::Nv12(crate::media::YuvMatrix::Bt709)]
                    [below(2) as usize];
                let bytes = layout.bytes(w, h);
                let mut pixels: Vec<u8> = (0..bytes).map(|_| below(256) as u8).collect();
                if layout == Layout::Rgba8 {
                    pixels.chunks_exact_mut(4).for_each(|p| p[3] = 255);
                }
                let make = |pixels| {
                    let mut p = Picture::new(w, h, layout, pixels, 0);
                    p.opaque = true;
                    p
                };
                let (a, mut b) = (make(pixels.clone()), make(pixels));
                if below(3) > 0 {
                    export.staging.stage(&mut b);
                    staged += usize::from(staging::take(&b, &export.staging).is_some());
                }
                clips.push((a.into(), b.into()));
            }
            let places: Vec<_> = (0..clips.len())
                .map(|_| {
                    let scale = [1.0, 0.45, 0.24, 0.12, 0.06][below(5) as usize];
                    ((f64::from(below(SIDE)), f64::from(below(SIDE))), scale)
                })
                .collect();
            let op = |i: usize| {
                let pic = &clips[i].0;
                let (w, h) = (f64::from(pic.width), f64::from(pic.height));
                let (at, scale) = places[i];
                Op::Picture(PicturePrim {
                    log: None,
                    cst: None,
                    paint: None,
                    stroke_paint: None,
                    transform: Affine::translate(at) * Affine::scale(scale),
                    size: [w as f32, h as f32],
                    radius: 0.0,
                    border: 0.0,
                    fill: [0.0; 4],
                    stroke: [0.0; 4],
                    opacity: 0.7,
                    picture: i as u32,
                    uv: [1.0 / w as f32, 0.0, 0.0, 1.0 / h as f32, 0.0, 0.0],
                    dest: [0.0, 0.0, w as f32, h as f32],
                })
            };
            let prims = |pictures| Prims {
                width: SIDE,
                height: SIDE,
                ground: [0.0, 0.0, 0.0, 1.0],
                ops: (0..clips.len()).map(op).collect(),
                pictures,
                ..Default::default()
            };
            let (a, b) = clips.iter().cloned().unzip();
            let want = read_square(&mut preview, &prims(a), SIDE);
            let got = read_square(&mut export, &prims(b), SIDE);
            assert!(want == got, "frame {frame}");
            reduced += (export.textures.values())
                .filter(|t| t.reduced.is_some())
                .count();
            assert!(export.spare.len() <= 12, "{} spare", export.spare.len());
            assert_eq!(export.textures.len(), clips.len(), "only this frame's");
        }
        assert!(reduced > 80 && staged > 80, "{reduced} {staged}");
    }

    #[test]
    fn a_decoders_buffer_goes_back_to_it_only_once_the_gpu_is_done_with_the_frame() {
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut r = Renderer::new(device, queue);
        r.for_export();
        let pic = std::sync::Arc::new(stripes(64));
        let held = std::sync::Arc::downgrade(&pic);
        drawn_by(&mut r, pic, 0.24, 64, [0.0, 0.0, 0.0, 1.0]);
        // as the next frame's upload lets it go: the GPU has not said since that it is done with what it was handed
        r.let_go(|_, _| false);
        assert!(
            r.textures.is_empty(),
            "its texture is free for the next at once"
        );
        assert!(
            held.upgrade().is_some(),
            "its decoder has the buffer while it is read"
        );
        r.device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        assert!(held.upgrade().is_none(), "kept after the GPU is done");
    }

    #[test]
    fn a_picture_at_its_own_size_or_half_is_drawn_as_before() {
        // at its own size every column comes through
        let got = drawn(stripes(64), 1.0, 64);
        assert!(
            got.chunks(4)
                .take(64)
                .enumerate()
                .all(|(x, p)| p[0] == if x % 2 == 0 { 0 } else { 255 })
        );
        // at half its size, no chain: each pixel the mean of the two columns its centre falls between, as before
        let got = drawn(stripes(64), 0.5, 32);
        assert!(
            got.chunks(4).all(|p| p[0].abs_diff(128) <= 2),
            "half-size stripes are not the bilinear mean"
        );
    }

    #[test]
    fn a_transparent_edge_scaled_up_never_darkens() {
        // orange on the left, transparent black on the right (as most PNGs store transparency), over white: both
        // have full red, so every pixel between them must too. Filtered straight, the black bled in (red down to 202).
        let pixels = (0..4 * 4)
            .flat_map(|i| {
                if i % 4 < 2 {
                    [255, 140, 0, 255]
                } else {
                    [0, 0, 0, 0]
                }
            })
            .collect();
        let pic = crate::media::Picture::new(4, 4, crate::media::Layout::Rgba8, pixels, 0);
        let got = drawn_on(pic, 16.0, 64, [1.0, 1.0, 1.0, 1.0]);
        let reds: Vec<u8> = got.chunks(4).take(64).map(|p| p[0]).collect();
        assert!(reds.iter().all(|r| *r >= 254), "a dark edge: {reds:?}");
        // and the edge still runs from orange to white
        let greens: Vec<u8> = got.chunks(4).take(64).map(|p| p[1]).collect();
        assert!(greens.windows(2).all(|w| w[1] >= w[0]), "{greens:?}");
        assert_eq!((greens[0], greens[63]), (140, 255));
    }

    #[test]
    fn a_dark_ramp_on_an_8_bit_target_is_dithered_not_banded() {
        // two 16-bit texels, codes 10 and 14 of 255, stretched over 256 pixels: five flat bands when rounded, a ramp
        // in each column's mean when dithered
        let code = |c: f64| ((c / 255.0 * 65535.0).round() as u16).to_le_bytes();
        let texel = |c: f64| [code(c), code(c), code(c), 65535u16.to_le_bytes()].concat();
        let pixels = [texel(10.0), texel(14.0)].concat();
        let pic = crate::media::Picture::new(2, 1, crate::media::Layout::Rgba16, pixels, 0);
        let size = 256;
        let got = drawn(pic, 128.0, size);
        // the picture is 256 × 128: the rows it covers
        let mean = |x: usize| {
            (0..128)
                .map(|y| got[(y * size as usize + x) * 4] as f64)
                .sum::<f64>()
                / 128.0
        };
        // inside the ramp (the texels' centres at 64 and 192), where bilinear runs linearly from 10 to 14
        let worst = (72..184)
            .map(|x| (mean(x) - (10.0 + 4.0 * (x as f64 + 0.5 - 64.0) / 128.0)).abs())
            .fold(0.0, f64::max);
        assert!(worst < 0.2, "columns stray {worst:.2} codes from the ramp");
    }

    /// A frame Media Foundation decoded on the GPU and handed over where it lies draws exactly as its planes copied
    /// back into memory and uploaded, on Vulkan (previews and exports) and on D3D12 (a preview where Vulkan cannot be had): the shared planes are opened, and
    /// read, as the bytes say. 4K too: Vulkan's import of the whole NV12 texture came out blank there (#1403).
    #[cfg(windows)]
    #[test]
    fn a_shared_frame_draws_as_its_copy_back() {
        use crate::media::Backend;
        let dir = std::env::temp_dir().join(format!("moga-shared-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let h264 = ("libx264", "yuv420p", "avc1");
        // 10 bits, as the decoder's P010: planes of 16-bit samples
        let hevc = ("libx265", "yuv420p10le", "hvc1");
        for ((w, h), (codec, format, tag)) in [
            ((640, 360), h264),
            ((3840, 2160), h264),
            ((640, 360), hevc),
            ((3840, 2160), hevc),
        ] {
            let path = dir.join(format!("bars-{w}-{codec}.mp4"));
            // colour everywhere, moving: a plane read at the wrong place or size shows
            let made = std::process::Command::new(
                std::env::var("FFMPEG").unwrap_or_else(|_| "ffmpeg".into()),
            )
            .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
            .arg(format!("testsrc2=s={w}x{h}:r=30:d=1"))
            .args([
                "-c:v",
                codec,
                "-preset",
                "ultrafast",
                "-pix_fmt",
                format,
                "-tag:v",
                tag,
            ])
            .args(["-colorspace", "bt709"])
            .arg(&path)
            .status()
            .expect("ffmpeg makes the test clip");
            assert!(made.success());
            for backends in [wgpu::Backends::VULKAN, wgpu::Backends::DX12] {
                let Some((_, device, queue)) = device_on(backends) else {
                    eprintln!("skipped {backends:?}: no device");
                    continue;
                };
                let mut r = Renderer::new(device, queue);
                if r.opened.is_none() {
                    eprintln!(
                        "skipped {backends:?}: this GPU cannot open the decoder's shared frames (no hardware \
                         decoder, or another GPU)"
                    );
                    continue;
                }
                let clip = crate::media::windows::MediaFoundation.open_clip(&path, None);
                let mut clip = match clip {
                    Ok(clip) => clip,
                    // Windows' HEVC decoder is an extension of its own
                    Err(e) if codec == "libx265" => {
                        eprintln!("skipped {codec}: {e:?}");
                        continue;
                    }
                    Err(e) => panic!("{codec}: {e:?}"),
                };
                for i in [10, 11, 25] {
                    let shared = clip.frame(i).unwrap();
                    assert!(
                        shared.shared.is_some(),
                        "{backends:?} {codec} {w}x{h}: frame {i} was copied back, not shared"
                    );
                    let copied = crate::media::Picture::new(
                        shared.width,
                        shared.height,
                        shared.layout,
                        shared.packed().into_owned(),
                        0,
                    );
                    let black = [0.0, 0.0, 0.0, 1.0];
                    let a = drawn_by(&mut r, shared, 1.0, 640, black);
                    assert!(
                        r.opened.as_ref().is_some_and(|o| !o.is_empty()),
                        "{backends:?} {codec} {w}x{h}: the frame was not opened"
                    );
                    let b = drawn_by(&mut r, copied, 1.0, 640, black);
                    assert!(
                        b.iter().any(|&v| v > 32),
                        "{codec} {w}x{h}: frame {i} came back blank"
                    );
                    let worst = a.iter().zip(&b).map(|(x, y)| x.abs_diff(*y)).max().unwrap();
                    assert!(
                        worst <= 1,
                        "{backends:?} {codec} {w}x{h}: shared frame {i} differs from its copy by {worst}"
                    );
                }
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A frame NVDEC decoded, copied by CUDA into the renderer's memory, draws exactly as its planes downloaded and
    /// uploaded: the copy lands where the buffer's rows are read, at a pitch no frame width fills (1000 in rows of
    /// 1024), and every buffer of the ring takes its turn.
    #[cfg(all(feature = "libav", target_os = "linux"))]
    #[test]
    fn an_nvdec_frame_draws_as_its_download() {
        use crate::media::Backend;
        let Some((_, device, queue)) = device_on(wgpu::Backends::VULKAN) else {
            eprintln!("skipped: no Vulkan device");
            return;
        };
        let mut r = Renderer::new(device, queue);
        if r.cuda.is_none() {
            eprintln!(
                "skipped: this device cannot take NVDEC's frames (not Vulkan, or no CUDA driver)"
            );
            return;
        }
        let dir = std::env::temp_dir().join(format!("moga-cuda-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("bars.mp4");
        // colour everywhere, moving: a plane read at the wrong place or pitch shows
        let made =
            std::process::Command::new(std::env::var("FFMPEG").unwrap_or_else(|_| "ffmpeg".into()))
                .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
                .arg("testsrc2=s=1000x564:r=30:d=1")
                .args([
                    "-c:v",
                    "libx264",
                    "-pix_fmt",
                    "yuv420p",
                    "-colorspace",
                    "bt709",
                ])
                .arg(&path)
                .status()
                .expect("ffmpeg makes the test clip");
        assert!(made.success());
        let mut clip = crate::media::libav::Libav {
            hardware: crate::media::libav::Hardware::Auto,
        }
        .open_clip(&path, None)
        .unwrap();
        let black = [0.0, 0.0, 0.0, 1.0];
        for i in 3..8 {
            let gpu = clip.frame(i).unwrap();
            if i == 3 && gpu.cuda.is_none() {
                eprintln!("skipped: the clip decodes off NVDEC (no CUDA decoder, or VA-API first)");
                return;
            }
            assert!(gpu.cuda.is_some(), "frame {i} came down to memory");
            let copied = crate::media::Picture::new(
                gpu.width,
                gpu.height,
                gpu.layout,
                gpu.packed().into_owned(),
                0,
            );
            let a = drawn_by(&mut r, gpu, 1.0, 1000, black);
            assert!(r.cuda.is_some(), "frame {i}: the GPU copy failed");
            let b = drawn_by(&mut r, copied, 1.0, 1000, black);
            let worst = a.iter().zip(&b).map(|(x, y)| x.abs_diff(*y)).max().unwrap();
            assert!(worst <= 1, "frame {i} differs from its download by {worst}");
        }
        drop(clip);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Four clips playing, each a new picture every frame drawn at an eighth of its size: once
    /// playing, every frame's textures come from the spare ones the frame two before let go, so no new texture is made
    /// and none waits for a collector to be freed (on WebGPU a dropped one held its memory until then).
    #[test]
    fn four_clips_playing_copy_into_the_textures_they_let_go() {
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut r = Renderer::new(device, queue);
        let size = 64;
        let target = r.target(size, size);
        let view = target.create_view(&Default::default());
        let mut seen: Vec<wgpu::Texture> = Vec::new();
        for frame in 0..16 {
            let pictures: Vec<std::sync::Arc<crate::media::Picture>> = (0..4)
                .map(|clip| {
                    let px = vec![(frame * 16 + clip) as u8; 128 * 128 * 4];
                    crate::media::Picture::new(128, 128, crate::media::Layout::Rgba8, px, 0).into()
                })
                .collect();
            let ops = (0..4)
                .map(|i| {
                    Op::Picture(PicturePrim {
                        log: None,
                        cst: None,
                        paint: None,
                        stroke_paint: None,
                        transform: Affine::translate((16.0 * i as f64, 0.0)) * Affine::scale(0.125),
                        size: [128.0, 128.0],
                        radius: 0.0,
                        border: 0.0,
                        fill: [0.0; 4],
                        stroke: [0.0; 4],
                        opacity: 1.0,
                        picture: i,
                        uv: [1.0 / 128.0, 0.0, 0.0, 1.0 / 128.0, 0.0, 0.0],
                        dest: [0.0, 0.0, 128.0, 128.0],
                    })
                })
                .collect();
            let prims = Prims {
                width: size,
                height: size,
                ground: [0.0, 0.0, 0.0, 1.0],
                ops,
                pictures,
                ..Default::default()
            };
            r.draw_target(&prims, &view);
            let live = r.textures.values().flat_map(|t| {
                [
                    Some(t.texture.clone()),
                    t.mips.as_ref().map(|m| m.0.clone()),
                ]
            });
            let all: Vec<_> = live.flatten().chain(r.spare.iter().cloned()).collect();
            assert!(
                all.iter()
                    .all(|t| t.mip_level_count() > 1 || t.width() == 128),
                "frame {frame}: another texture"
            );
            // only the sizes a clip is drawn from are kept of it: one copy and one chain serve all four (#3246)
            let whole = all.iter().filter(|t| t.width() == 128).count();
            assert!(whole <= 2, "frame {frame}: {whole} whole");
            if frame >= 4 {
                assert!(r.spare.len() <= 8, "frame {frame}: {} spare", r.spare.len());
                for t in all {
                    if !seen.contains(&t) {
                        seen.push(t);
                    }
                }
            }
        }
        // two frames of four pictures live, the four let go two frames before, and the copy and chain all are made in
        assert!(
            seen.len() <= 14,
            "{} textures made while playing",
            seen.len()
        );
    }

    /// A film paused on a clip beside a photo: all but the photo's texture goes, and the frame is drawn again the same.
    #[test]
    fn a_paused_film_keeps_what_stays_on_screen_alone() {
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut r = Renderer::new(device, queue);
        let picture = |v: u8| {
            let px = [v, v / 2, 255 - v, 255].repeat(128 * 128);
            crate::media::Picture::new(128, 128, crate::media::Layout::Rgba8, px, 0)
        };
        let photo = std::sync::Arc::new(picture(200).of_a_file());
        let draw = |r: &mut Renderer, clip: &std::sync::Arc<crate::media::Picture>| {
            let at = |x: f64, picture| {
                Op::Picture(PicturePrim {
                    log: None,
                    cst: None,
                    paint: None,
                    stroke_paint: None,
                    transform: Affine::translate((x, 0.0)) * Affine::scale(0.25),
                    size: [128.0, 128.0],
                    radius: 0.0,
                    border: 0.0,
                    fill: [0.0; 4],
                    stroke: [0.0; 4],
                    opacity: 1.0,
                    picture,
                    uv: [1.0 / 128.0, 0.0, 0.0, 1.0 / 128.0, 0.0, 0.0],
                    dest: [0.0, 0.0, 128.0, 128.0],
                })
            };
            let prims = Prims {
                width: 64,
                height: 64,
                ground: [0.0, 0.0, 0.0, 1.0],
                ops: vec![at(0.0, 0), at(32.0, 1)],
                pictures: vec![clip.clone(), photo.clone()],
                ..Default::default()
            };
            read_square(r, &prims, 64)
        };
        let mut clip = std::sync::Arc::new(picture(0));
        let mut shown = vec![];
        for n in 0..8 {
            clip = std::sync::Arc::new(picture(n * 20));
            shown = draw(&mut r, &clip);
        }
        assert!(r.textures.len() > 2 && !r.spare.is_empty());
        r.let_go_of_passing_pictures();
        assert!(r.spare.is_empty());
        assert_eq!(r.textures.keys().collect::<Vec<_>>(), [&photo.id]);
        assert_eq!(draw(&mut r, &clip), shown);
    }

    /// Many photos on screen, one leaving and one coming every third frame: each is copied once, so the spare textures
    /// kept are for the one that comes, not for all that stay (#3026).
    #[test]
    fn photos_that_stay_on_screen_keep_no_spare_textures() {
        let (_, device, queue) = pollster::block_on(device(None)).unwrap();
        let mut r = Renderer::new(device, queue);
        let target = r.target(64, 64);
        let view = target.create_view(&Default::default());
        let photos: Vec<std::sync::Arc<crate::media::Picture>> = (0..32)
            .map(|n| {
                let px = vec![n; 128 * 128 * 4];
                crate::media::Picture::new(128, 128, crate::media::Layout::Rgba8, px, 0).into()
            })
            .collect();
        for frame in 0..60 {
            let prims = Prims {
                width: 64,
                height: 64,
                ground: [0.0, 0.0, 0.0, 1.0],
                pictures: photos[frame / 3..frame / 3 + 12].to_vec(),
                ..Default::default()
            };
            r.draw_target(&prims, &view);
            // all twelve came at once in the first frame
            if frame >= COPIES {
                assert!(
                    r.spare.len() <= SPARE,
                    "frame {frame}: {} spare",
                    r.spare.len()
                );
            }
        }
    }

    /// A path's bands never take the table past what a frame may have: it is drawn whole then, not refused.
    #[test]
    fn a_path_is_drawn_whole_where_its_bands_have_no_room() {
        let corner = |i: usize| {
            let a = std::f32::consts::TAU * i as f32 / 90.0;
            [200.0 + 180.0 * a.cos(), 200.0 + 180.0 * a.sin()]
        };
        let outline: Vec<[f32; 4]> = (0..90)
            .map(|i| {
                let ([x0, y0], [x1, y1]) = (corner(i), corner(i + 1));
                [x0, y0, x1, y1]
            })
            .collect();
        let path = crate::PathPrim {
            bounds: [20.0, 20.0, 380.0, 380.0],
            fill: (0, 90),
            stroke: (0, 0),
            fill_color: [1.0; 4],
            stroke_color: [0.0; 4],
            opacity: 1.0,
            text: false,
            matrix: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
            paint: None,
            stroke_paint: None,
        };
        let cut = |most| {
            let mut table = std::borrow::Cow::Borrowed(outline.as_slice());
            let parts = bands(&path, path.bounds, &mut table, most);
            (parts.len(), table.len())
        };
        let (parts, rows) = cut(usize::MAX);
        assert!(parts > 1 && rows > 90);
        assert_eq!(cut(rows), (parts, rows));
        assert_eq!(cut(rows - 1), (0, 90));
    }

    #[test]
    fn half_floats_round_to_nearest() {
        for (v, bits) in [
            (0.0, 0x0000),
            (1.0, 0x3c00),
            (0.5, 0x3800),
            (1.0 / 65535.0, 0x0100),
            (0.333_333_34, 0x3555),
            (0.999_6, 0x3bff),
            (0.999_9, 0x3c00),
        ] {
            assert_eq!(super::half(v), bits, "{v}");
        }
    }
}

/// Rows of frame px in a path's band ([`bands`]).
const BAND: u32 = 16;

/// A large path cut into bands of [`BAND`] rows of frame px, each drawn as its own instance over only the pixels its
/// segments can reach, reading only those segments. Every pixel of a path used to read all of its segments over the
/// path's whole bounding box: one 1,500-point outline with its stroke on a 1080p frame took seconds, and a long thin
/// strand turned across the frame filled a box mostly empty. A row's coverage takes only the segments it crosses
/// (`area` skips the rest), so a band's copies give the same pixels; and left of every segment a row crosses, or
/// right of them all (each subpath is closed, `flatten`), a pixel's coverage is nothing, so a band is drawn only
/// between its segments' leftmost and rightmost x within its rows. Each band's fill and stroke segments are copied
/// after the frame's other tables; returns each band's bounds and ranges (fill start, count, stroke start, count),
/// or none to draw the path whole.
///
/// The cost of a path's pixels is how many pixels run times how many segments each reads: bands are used whenever
/// they cut that, short paths too (a thin one turned across many rows crosses two or three segments a row), so no
/// segment count is assumed. A path is drawn whole where the copies would take the table past `most_rows`, so no frame is
/// refused for them.
fn bands(
    p: &crate::PathPrim,
    bounds: [f32; 4],
    table: &mut std::borrow::Cow<'_, [[f32; 4]]>,
    most_rows: usize,
) -> Vec<([f32; 4], [u32; 4])> {
    let (fill, stroke) = (p.fill, p.stroke);
    let rows = bounds[3] - bounds[1];
    let n = BAND as f32;
    let total = fill.1 + stroke.1;
    // a closed outline's row crosses at least two segments, and one band is the path read whole
    if total <= 2 || rows < 2.0 * n {
        return Vec::new();
    }
    let count = (rows / n).ceil() as usize;
    let k = p.matrix;
    // in frame px, as the shader places them
    let at = |x: f32, y: f32| (k[0] * x + k[2] * y + k[4], k[1] * x + k[3] * y + k[5]);
    // a band's pixel rows have their centres in [top, bottom) and read the segments crossing [top - ½, bottom + ½]
    let rows_of = |b: usize| {
        let top = bounds[1] + b as f32 * n;
        (top, (top + n).min(bounds[3]))
    };
    let mut lists: Vec<[Vec<u32>; 2]> = vec![Default::default(); count];
    let mut reach = vec![[f32::INFINITY, f32::NEG_INFINITY]; count];
    for (which, (start, len)) in [fill, stroke].into_iter().enumerate() {
        for i in start..start + len {
            let s = table[i as usize];
            let (a, b) = (at(s[0], s[1]), at(s[2], s[3]));
            let (y0, y1) = (a.1.min(b.1) - 0.5, a.1.max(b.1) + 0.5);
            if y1 < bounds[1] || y0 >= bounds[3] {
                continue;
            }
            let first = ((y0 - bounds[1]) / n).floor().max(0.0) as usize;
            let last = (((y1 - bounds[1]) / n).floor() as usize).min(count - 1);
            for band in first..=last {
                lists[band][which].push(i);
                // where the segment lies within the band's rows (half a pixel wider): its x there
                let (top, bottom) = rows_of(band);
                let x_at = |y: f32| {
                    if b.1 == a.1 {
                        return (a.0.min(b.0), a.0.max(b.0));
                    }
                    let t = ((y - a.1) / (b.1 - a.1)).clamp(0.0, 1.0);
                    let x = a.0 + t * (b.0 - a.0);
                    (x, x)
                };
                let (p0, p1) = (x_at(top - 0.5), x_at(bottom + 0.5));
                let r = &mut reach[band];
                r[0] = r[0].min(p0.0).min(p1.0);
                r[1] = r[1].max(p0.1).max(p1.1);
            }
        }
    }
    // a pixel past either end of what its band reaches may still sit on the segment's own pixel: one more either side
    let boxes: Vec<[f32; 4]> = (0..count)
        .map(|band| {
            let (top, bottom) = rows_of(band);
            let [x0, x1] = reach[band];
            [
                (x0.floor() - 1.0).max(bounds[0]),
                top,
                (x1.ceil() + 1.0).min(bounds[2]),
                bottom,
            ]
        })
        .collect();
    // pixels run times segments each reads, whole and banded
    let whole = (bounds[2] - bounds[0]) * rows * total as f32;
    let banded: f32 = boxes
        .iter()
        .zip(&lists)
        .map(|(b, [f, s])| (b[2] - b[0]).max(0.0) * (b[3] - b[1]) * (f.len() + s.len()) as f32)
        .sum();
    let copies: usize = lists.iter().map(|[f, s]| f.len() + s.len()).sum();
    if banded >= whole || table.len() + copies > most_rows {
        return Vec::new();
    }
    let table = table.to_mut();
    let mut parts = Vec::with_capacity(count);
    for (b, [f, s]) in boxes.into_iter().zip(&lists) {
        if f.is_empty() && s.is_empty() || b[0] >= b[2] {
            continue;
        }
        let at = table.len() as u32;
        for &i in f.iter().chain(s) {
            table.push(table[i as usize]);
        }
        let nf = f.len() as u32;
        parts.push((b, [at, nf, at + nf, s.len() as u32]));
    }
    parts
}

/// How many frame px each texel of a blur's working copy holds: 1 up to σ = 8 px, then the largest power of two
/// at most σ / 4 (to 32), so σ stays at least 4 texels there. The taps a blur takes are capped (`blur_taps`), so
/// past σ = 8 they were spaced wider and every pixel still paid for 2 × 49 of them; drawn small, a pixel's share of
/// the work falls with k², and averaging before the blur keeps a thin line from falling between taps.
fn blur_scale(sigma: f32) -> u32 {
    if sigma < 8.0 {
        return 1;
    }
    1 << ((sigma / 4.0).log2().floor() as u32).min(5)
}

/// How many taps a blur takes either side, and how far apart (px): out to 3σ, at most 24, never under a pixel apart.
/// A Gaussian sampled every σ/8 loses nothing it would show.
fn blur_taps(sigma: f32) -> (f32, f32) {
    let step = (sigma / 8.0).max(1.0);
    ((3.0 * sigma / step).ceil().max(1.0), step)
}

/// An affine's a b c d and e f, as the shader reads them.
fn coeffs(m: Affine) -> ([f32; 4], [f32; 2]) {
    let k = m.as_coeffs();
    (
        [k[0] as f32, k[1] as f32, k[2] as f32, k[3] as f32],
        [k[4] as f32, k[5] as f32],
    )
}

fn clamp_bounds(b: [f32; 4], full: [f32; 4]) -> [f32; 4] {
    [
        b[0].max(full[0]),
        b[1].max(full[1]),
        b[2].min(full[2]),
        b[3].min(full[3]),
    ]
}

/// How a frame the device refused, though it was not lost, starts to say why: out of memory, or a bug here.
pub const REFUSED: &str = "the GPU refused the frame";

/// What [`REFUSED`] goes on with when there was no video memory for what the frame needs.
pub const NO_MEMORY: &str = "not enough video memory";

/// What is said of work `queue`'s device refused.
#[cfg(not(target_arch = "wasm32"))]
fn refusal(queue: &wgpu::Queue, e: &Refused) -> String {
    if !alive(queue) {
        return LOST.into();
    }
    if e.memory {
        return format!("{REFUSED}: {NO_MEMORY}");
    }
    format!("{REFUSED}: {e}")
}

/// What `work` answers, or an error for what the device refused in it, which would panic otherwise. A browser answers
/// only later: there its handler has it.
pub(crate) fn or_refused<T>(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    work: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    #[cfg(target_arch = "wasm32")]
    let done = {
        let _ = (device, queue);
        work()
    };
    #[cfg(not(target_arch = "wasm32"))]
    let done =
        pollster::block_on(refused_while(device, work)).unwrap_or_else(|e| Err(refusal(queue, &e)));
    done
}

/// What a frame asked of a lost device fails with.
pub const LOST: &str = "the GPU stopped drawing: its driver was reset, as Windows does when one piece of work takes too long, or it ran out of memory";

/// What a frame fails with whose GPU work the system stopped [`TRIES`] times in a row.
pub const STOPPED: &str = "macOS stopped the GPU's work before the frame was drawn, again and again: it took too long, or another app disturbed it";

/// How often a frame is drawn at most when the system stops the GPU's work.
pub const TRIES: u32 = 3;

/// How long an export waits for a frame's GPU work before it gives up. macOS stops work that hangs only after some 5 s,
/// and what it stopped can be drawn again.
pub const PATIENCE: std::time::Duration =
    std::time::Duration::from_secs(if cfg!(target_vendor = "apple") { 15 } else { 5 });

/// How many of `queue`'s command buffers the system has stopped: what they were to draw is missing, or partly there.
/// macOS stops one that takes too long or faults, and others queued beside it, whichever app they are from. The device
/// is good and draws on, and wgpu says nothing, so whoever hands a picture on asks this once it has waited for it.
/// Other systems lose the device instead ([`LOST`]).
pub fn stopped(queue: &wgpu::Queue) -> u64 {
    #[cfg(any(test, feature = "pretend-stopped"))]
    let pretended = pretended(queue, 0);
    #[cfg(not(any(test, feature = "pretend-stopped")))]
    let pretended = 0;
    #[cfg(target_vendor = "apple")]
    // SAFETY: only a counter of the queue is read
    if let Some(hal) = unsafe { queue.as_hal::<wgpu::hal::api::Metal>() } {
        return pretended + hal.stopped_command_buffers();
    }
    let _ = queue;
    pretended
}

/// Whether a system here stops the GPU's work and keeps the device ([`stopped`]): elsewhere nobody needs to look.
pub const STOPS: bool = cfg!(any(
    target_vendor = "apple",
    test,
    feature = "pretend-stopped"
));

/// Has [`stopped`] count one more command buffer of `queue`, for a test where no system stops any.
#[cfg(any(test, feature = "pretend-stopped"))]
pub fn pretend_stopped(queue: &wgpu::Queue) {
    pretended(queue, 1);
}

/// Submits work that waits for what never comes, which macOS itself stops after some seconds.
#[cfg(all(target_os = "macos", any(test, feature = "pretend-stopped")))]
pub fn hang(device: &wgpu::Device, queue: &wgpu::Queue) {
    use objc2_metal::{MTLCommandBuffer, MTLDevice, MTLEvent};
    use wgpu::hal::api::Metal;
    let mut enc = device.create_command_encoder(&Default::default());
    // SAFETY: the event is of the encoder's own device, which the command buffer keeps
    unsafe {
        let event = (device.as_hal::<Metal>().unwrap())
            .raw_device()
            .newSharedEvent()
            .unwrap();
        enc.as_hal_mut::<Metal, _, _>(|hal| {
            let raw = hal.unwrap().raw_command_buffer().unwrap();
            let event: &objc2::runtime::ProtocolObject<dyn MTLEvent> = event.as_ref();
            raw.encodeWaitForEvent_value(event, 1);
        });
        // unretained references: kept past the end of the work
        std::mem::forget(event);
    }
    queue.submit([enc.finish()]);
}

/// The stopped command buffers pretended of `queue`, `more` added.
#[cfg(any(test, feature = "pretend-stopped"))]
fn pretended(queue: &wgpu::Queue, more: u64) -> u64 {
    static OF: std::sync::Mutex<Vec<(wgpu::Queue, u64)>> = std::sync::Mutex::new(Vec::new());
    let mut of = OF.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, n)) = of.iter_mut().find(|(q, _)| q == queue) {
        *n += more;
        return *n;
    }
    if more > 0 {
        of.push((queue.clone(), more));
    }
    more
}

/// A uniform buffer holding `bytes`, filled through the queue: one made mapped panics when the device cannot make it.
pub(crate) fn uniform(device: &wgpu::Device, queue: &wgpu::Queue, bytes: &[u8]) -> wgpu::Buffer {
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: bytes.len() as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    queue.write_buffer(&buffer, 0, bytes);
    buffer
}

/// Whether `queue`'s device still takes work. Vulkan says it was lost when it is waited on; D3D12 lets that wait
/// succeed and says so at the next submission, so an empty one asks both. A browser gives no index for any: it says a
/// device is lost in its own way.
fn alive(queue: &wgpu::Queue) -> bool {
    cfg!(target_arch = "wasm32")
        || no_panic(|| queue.submit(std::iter::empty())).is_ok_and(|index| index.is_some())
}

/// [`wait`] where there is no queue to ask: on D3D12 a device lost meanwhile is not said.
pub fn poll(device: &wgpu::Device, how: wgpu::PollType) -> Result<wgpu::PollStatus, String> {
    no_panic(|| device.poll(how))?.map_err(|e| e.to_string())
}

/// Waits for the GPU, or takes what it has finished; an error when its device is lost ([`LOST`]), also when it was
/// lost doing what was waited for.
pub fn wait(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    how: wgpu::PollType,
) -> Result<wgpu::PollStatus, String> {
    let status = poll(device, how)?;
    if alive(queue) {
        Ok(status)
    } else {
        Err(LOST.into())
    }
}

/// What `poll` answers, or [`LOST`]: wgpu panics when it finds the device lost in a poll, which would end an export or
/// a preview without a word on the frame it was at. It has marked the device lost and let go of its locks by then, so
/// the device can still be asked, and refuses.
fn no_panic<T>(poll: impl FnOnce() -> T) -> Result<T, String> {
    #[cfg(target_arch = "wasm32")]
    return Ok(poll());
    #[cfg(not(target_arch = "wasm32"))]
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(poll)).map_err(|_| LOST.into())
}

/// A submission the queue took, or why not: since wgpu 31 a submission that could not start (the device lost, a
/// command buffer invalid) returns no index to wait on. One that went in as the device was found lost has an index, so
/// the device is asked either way.
pub fn taken(
    queue: &wgpu::Queue,
    index: Option<wgpu::SubmissionIndex>,
    what: &str,
) -> Result<wgpu::SubmissionIndex, String> {
    if !alive(queue) {
        return Err(LOST.into());
    }
    index.ok_or_else(|| format!("the GPU did not take {what}"))
}

/// What a device refused while something was made on it ([`Making`]): wgpu's own words, the backend's
/// compiler output included.
#[derive(Debug, Clone)]
#[non_exhaustive]
pub struct Refused {
    pub message: String,
    /// it had no memory for it
    pub memory: bool,
}

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for Refused {}

/// The error scopes that hear what a device refuses on this thread, so it never reaches the uncaptured-error handler:
/// out of memory, an internal error (a backend compiler's) or a validation error.
struct Scopes {
    // popped innermost first, dropped too
    memory: wgpu::ErrorScopeGuard,
    internal: wgpu::ErrorScopeGuard,
    validation: wgpu::ErrorScopeGuard,
}

impl Scopes {
    fn open(device: &wgpu::Device) -> Self {
        let validation = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let internal = device.push_error_scope(wgpu::ErrorFilter::Internal);
        let memory = device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
        Self {
            memory,
            internal,
            validation,
        }
    }

    /// The first error the device reported since they were opened.
    async fn close(self) -> Option<Refused> {
        let errors = [
            self.memory.pop().await,
            self.internal.pop().await,
            self.validation.pop().await,
        ];
        let error = errors.into_iter().flatten().next()?;
        Some(Refused {
            memory: matches!(error, wgpu::Error::OutOfMemory { .. }),
            message: error.to_string(),
        })
    }
}

/// `make`'s result, or what the device refused while it ran ([`Scopes`]).
pub(crate) async fn refused_while<T>(
    device: &wgpu::Device,
    make: impl FnOnce() -> T,
) -> Result<T, Refused> {
    let scopes = Scopes::open(device);
    let made = make();
    scopes.close().await.map_or(Ok(made), Err)
}

/// The process's one GPU instance; every device [`device`] opens is on it. The first look for GPUs on an instance has
/// Vulkan's loader free the drivers that found none, while opening a device, and naming anything on an open one, has it
/// walk the drivers of every instance in the process, those included. Loaders before 1.4.345 guard the two with
/// different locks, so a second instance's first look ended a process that was drawing on the first (#2580, #2842).
#[cfg(not(target_arch = "wasm32"))]
pub fn instance() -> &'static wgpu::Instance {
    static ONE: std::sync::OnceLock<wgpu::Instance> = std::sync::OnceLock::new();
    ONE.get_or_init(|| {
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env())
    })
}

/// Held while a device is opened, so [`instance`]'s first look for GPUs is over before any device is.
#[cfg(not(target_arch = "wasm32"))]
static OPENING: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// The first adapter wgpu offers (the high-performance one), and a device on it. A `surface` is one [`instance`] made.
#[cfg(not(target_arch = "wasm32"))]
pub async fn device(
    surface: Option<&wgpu::Surface<'_>>,
) -> Result<(wgpu::Adapter, wgpu::Device, wgpu::Queue), String> {
    // natively wgpu answers at once, so the thread waits here, not with the lock held across an await
    let _one = OPENING.lock().unwrap_or_else(|e| e.into_inner());
    pollster::block_on(open(instance(), surface))
}

/// A device on one of `backends`, a discrete GPU's before another's; `None` where this machine has none.
#[cfg(all(test, not(target_arch = "wasm32")))]
pub(crate) fn device_on(
    backends: wgpu::Backends,
) -> Option<(wgpu::Adapter, wgpu::Device, wgpu::Queue)> {
    let _one = OPENING.lock().unwrap_or_else(|e| e.into_inner());
    let mut adapters = pollster::block_on(instance().enumerate_adapters(backends));
    adapters.sort_by_key(|a| a.get_info().device_type != wgpu::DeviceType::DiscreteGpu);
    let adapter = adapters.into_iter().next()?;
    pollster::block_on(on(adapter)).ok()
}

pub(crate) async fn open(
    instance: &wgpu::Instance,
    surface: Option<&wgpu::Surface<'_>>,
) -> Result<(wgpu::Adapter, wgpu::Device, wgpu::Queue), String> {
    let adapter = instance
        .request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            force_fallback_adapter: false,
            compatible_surface: surface,
            apply_limit_buckets: false,
        })
        .await
        .map_err(|e| {
            let message = format!("no GPU adapter: {e}");
            #[cfg(target_os = "linux")]
            let message = format!("{message}. For CPU rendering install the lavapipe Vulkan driver (Debian/Ubuntu: sudo apt install mesa-vulkan-drivers).");
            message
        })?;
    on(adapter).await
}

async fn on(adapter: wgpu::Adapter) -> Result<(wgpu::Adapter, wgpu::Device, wgpu::Queue), String> {
    let (device, queue) = adapter
        .request_device(&wgpu::DeviceDescriptor {
            label: Some("moga-gpu"),
            // 16-bit planes for 10-bit video (encode), drawn into, where the GPU has them: every desktop GPU, not
            // WebGPU (rendering into R16Unorm is the adapter's own format feature)
            // NV12 textures (a decoded frame shared on the GPU: windows_surface)
            required_features: adapter.features()
                & (wgpu::Features::TEXTURE_FORMAT_16BIT_NORM
                    | wgpu::Features::TEXTURE_ADAPTER_SPECIFIC_FORMAT_FEATURES
                    | wgpu::Features::TEXTURE_FORMAT_NV12),
            required_limits: wgpu::Limits::downlevel_defaults().using_resolution(adapter.limits()),
            // the memory the default reserves ahead bought no measurable speed: a page server holds 190 MB less (#2403)
            memory_hints: wgpu::MemoryHints::MemoryUsage,
            ..Default::default()
        })
        .await
        .map_err(|e| format!("no GPU device: {e}"))?;
    Ok((adapter, device, queue))
}

/// The pass that draws one texture into a smaller one in `format`, each texel the mean of the area it covers
/// (mips.wgsl): a picture's mip levels ([`Renderer::mipped`]) and a frame read back shrunk ([`Renderer::shrunk`]).
fn mip_pipeline(device: &wgpu::Device, format: wgpu::TextureFormat) -> wgpu::RenderPipeline {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("moga-gpu mips"),
        source: wgpu::ShaderSource::Wgsl(include_str!("mips.wgsl").into()),
    });
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("moga-gpu mips"),
        layout: None,
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("full_vs"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: Some("mip_fs"),
            targets: &[Some(format.into())],
            compilation_options: Default::default(),
        }),
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}
