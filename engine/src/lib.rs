//! MOGA's frames drawn on the GPU: a prototype of a wgpu backend for the render plan
//! (`docs/decisions/render-graph.md`, `docs/decisions/gpu-engine.md`).
//!
//! The crate has two halves. [`Painter`] turns a [`scene::Frame`] into [`Prims`] on the CPU: fonts, text layout, glyph
//! outlines and every path flattened to line segments in frame pixels. [`gpu::Renderer`] draws those with MOGA's own
//! wgpu pipelines (`shaders.wgsl`): boxes by their signed distance, paths and glyphs by the exact area each covers of
//! each pixel, faded or clipped groups in layers of their own. Natively the frame is read back to PNG (`moga-gpu`); in
//! the browser the same crate compiled to Wasm draws into a canvas over WebGPU (`web.rs`).

#[cfg(not(target_arch = "wasm32"))]
#[cfg(target_vendor = "apple")]
pub mod apple_surface;
pub mod baked;
pub use moga_format::boxes;
pub mod colour;
pub mod colr;
#[cfg(not(target_arch = "wasm32"))]
mod disk_room;
pub mod effects;
pub mod encode;
pub mod loudness;
pub mod mix;
pub use moga_format::eval;
pub mod changed;
pub mod clock;
pub mod files;
pub mod fonts;
pub mod frame_cache;
pub mod layer_cache;
pub use moga_format::format;
pub mod gpu;
pub use moga_format::html_page;
#[cfg(target_os = "linux")]
pub mod linux_gpu;
#[cfg(all(feature = "libav", target_os = "linux"))]
pub mod linux_surface;
pub mod media;
pub mod memory;
pub mod parallel;
pub mod playback;
pub use moga_format::morph;
pub use moga_format::ocio;
pub mod outside;
pub use moga_format::paint;
#[cfg(test)]
mod parts;
pub mod protocol;
pub use moga_format::scene;
pub use moga_format::shader;
pub use moga_format::sounds;
pub mod shapes;
pub mod svg;
pub mod tone;
pub mod voice;
pub use moga_format::time;
#[cfg(target_arch = "wasm32")]
pub mod web;
#[cfg(windows)]
pub mod windows_surface;
pub mod yuv;

use std::collections::HashMap;
use std::sync::Arc;

use kurbo::{Affine, BezPath, PathEl, Point, Rect, Stroke};
use parley::fontique::{
    Blob, Collection, CollectionOptions, FontInfoOverride, SourceCache, UnicodeRangeSet,
};
use parley::{
    Alignment, AlignmentOptions, FontContext, FontFamily, FontWeight, LayoutContext, LineHeight,
    PositionedLayoutItem, StyleProperty, TextWrapMode,
};
use scene::{Frame, Item, Place};
use skrifa::MetadataProvider;
use skrifa::instance::{LocationRef, NormalizedCoord, Size};
use skrifa::outline::{DrawSettings, OutlinePen};

/// How far a flattened curve may stray from the true one, in frame pixels.
const TOLERANCE: f64 = 0.1;

// what the format crate shares with the painter: a colour as the GPU blends it, how an element is placed, a CSS colour
pub use moga_format::{Rgba, color, placed};

/// What the GPU draws for one frame, in paint order.
#[derive(Default)]
pub struct Prims {
    pub width: u32,
    pub height: u32,
    /// The frame's ground, premultiplied; transparent when the composition has none.
    pub ground: Rgba,
    pub blend_space: scene::BlendSpace,
    /// the working space it is drawn in (the painter's, [`Painter::working`])
    pub working: colour::Working,
    /// the display view it leaves through (the painter's, [`Painter::view`])
    pub view: Option<Arc<ocio::Program>>,
    pub ops: Vec<Op>,
    /// Every path's and glyph's line segments, in frame pixels: x0, y0, x1, y1.
    pub segments: Vec<[f32; 4]>,
    /// The pictures and video frames the frame draws, each once ([`PicturePrim::picture`] indexes it).
    pub pictures: Vec<Arc<media::Picture>>,
    /// Pictures and clips it could not draw, and why: their box is drawn without them.
    pub missing: Vec<String>,
    /// Of those, the videos whose file is there and no decoder draws (`src: why`). A preview shows the frame without
    /// them; what is written to a file is not written ([`Prims::whole`]).
    pub undecoded: Vec<String>,
    /// Why files it shows were not opened, when there was no memory left for them (`media::short`).
    pub short: Option<String>,
    /// the colour configuration's inputs its pictures are read through, each once (a [`colour::Source::input`]'s
    /// program names one), for the renderer to keep their programs
    pub inputs: Vec<Arc<moga_format::ocio::Input>>,
    /// the configuration's conversions its colour space transforms end in, each once ([`LayerCst::target_program`]
    /// names one), for the renderer to keep their programs
    pub cst_targets: Vec<Arc<moga_format::ocio::Program>>,
    /// The colour look-up tables its grades use, each once ([`GradeOp::lut`] indexes it).
    pub luts: Vec<Arc<media::Cube>>,
    /// Its grades' levels-and-curve tables and gradient maps, [`tone::SAMPLES`] entries each ([`GradeOp::tone`] and
    /// [`GradeOp::map`] index it).
    pub tones: Vec<Vec<[f32; 4]>>,
    /// gradients laid over their boxes ([`BoxPrim::paint`], [`PathPrim::paint`] index them)
    pub gradients: Vec<paint::Laid>,
    /// what its `<Shader>`s draw before the frame, each into a texture a [`PicturePrim`] then shows
    /// (`picture: SHADER_PICTURE | i`)
    pub shaders: Vec<ShaderJob>,
    /// the pages its `<Html>` elements show, each asked of the outside renderer before the frame and drawn into a
    /// texture a [`PicturePrim`] then shows (`picture: OUTSIDE_PICTURE | i`)
    pub outside: Vec<OutsideJob>,
}

impl Prims {
    /// Err when a frame to keep (an export's, a still) would go without what it shows: naming the videos no decoder
    /// draws, or the file there was no memory for.
    pub fn whole(&self) -> Result<(), String> {
        if let Some(why) = &self.short {
            return Err(why.clone());
        }
        if self.undecoded.is_empty() {
            return Ok(());
        }
        // on one line: a caller shows a failed run's last one, and ffprobe answers in several
        let why = self.undecoded.join("; ").replace('\n', " ");
        Err(format!("video not decoded: {why}"))
    }
}

/// A [`PicturePrim::picture`] with this bit set shows [`Prims::shaders`]' job, not a picture.
pub const SHADER_PICTURE: u32 = 1 << 31;

/// A [`PicturePrim::picture`] with this bit set shows [`Prims::outside`]' job, not a picture.
pub const OUTSIDE_PICTURE: u32 = 1 << 30;

/// A page an `<Html>` element shows this frame (`crate::outside`).
pub struct OutsideJob {
    /// the same for the same element frame after frame (its place in the frame and its page), so its texture is kept
    pub key: u64,
    pub src: String,
    /// seconds into the element's own time
    pub t: f64,
    pub fps: f64,
    /// its size in CSS pixels, and device pixels per CSS pixel (the texture is their product)
    pub css: [u32; 2],
    pub scale: f32,
    pub size: [u32; 2],
    pub params: Vec<(String, outside::ParamValue)>,
    /// the element's own length in seconds
    pub duration: f64,
}

/// A `<Shader>` drawn this frame: its shader, the texture size it draws at, its uniform block.
pub struct ShaderJob {
    /// the same for the same element frame after frame (its place in the frame and its source), so its texture is
    /// kept
    pub key: u64,
    pub shader: Arc<shader::Prepared>,
    pub size: [u32; 2],
    pub block: Vec<u8>,
    /// drawn in half floats (`Item::Shader::fine`), not 8 bits
    pub fine: bool,
}

/// A layer drawn through a `<Shader in={ref(..)}>`: its shader, read once, and what its block is made from (the
/// layer's bounds are known only once it is drawn).
pub struct FilterOp {
    pub shader: Arc<shader::Prepared>,
    pub time: f32,
    pub uniforms: Vec<(String, Vec<f64>)>,
    /// the steps drawn before it, in order
    pub steps: Vec<StepOp>,
    /// the step each picture its shader names is, in [`shader::Prepared::pictures`]' order
    pub reads: Vec<ShaderRead>,
    /// how far it draws outside what its layer drew, in screen pixels
    pub reach: f32,
    /// how many screen pixels one of its layer's is (`uPx`)
    pub px: f32,
}

/// A filter at a time, its shaders read: why not, when one of them does not compile or names a step it was not given.
fn filter_op(
    shaders: &mut shader::Cache,
    f: &scene::Filter,
    placed: Affine,
    mut picture: impl FnMut(&str) -> Result<ShaderRead, String>,
) -> Result<FilterOp, String> {
    let mut read = |shader: &shader::Prepared,
                    given: &[(String, usize)],
                    files: &[(String, String)],
                    above: usize| {
        shader
            .pictures
            .iter()
            .map(|name| {
                if let Some((_, src)) = files.iter().find(|(n, _)| n == name) {
                    if !scene::picture_path(src) {
                        return Err(format!("invalid shader picture {src}"));
                    }
                    return picture(src);
                }
                given
                    .iter()
                    .find(|(n, i)| n == name && *i < above)
                    .map(|(_, i)| ShaderRead::Step(*i))
                    .ok_or_else(|| format!("`{name}` names no step before it"))
            })
            .collect::<Result<Vec<ShaderRead>, String>>()
    };
    let linear = f.linear;
    let step_role = shader::Role {
        filter: false,
        step: true,
        linear,
    };
    if f.steps.len() > scene::MAX_FILTER_STEPS {
        return Err("more than 12 shader steps".into());
    }
    let mut steps = Vec::with_capacity(f.steps.len());
    let mut pixels = 0;
    for (i, s) in f.steps.iter().enumerate() {
        if let Some([w, h]) = s.size {
            if !(1..=scene::MAX_STEP_SIDE).contains(&w)
                || !(1..=scene::MAX_STEP_SIDE).contains(&h)
                || {
                    pixels += w * h;
                    pixels > scene::MAX_FIXED_PIXELS
                }
            {
                return Err("fixed shader picture exceeds its limits".into());
            }
        }
        let shader = shaders.get_as(&s.frag, step_role)?;
        steps.push(StepOp {
            reads: read(&shader, &s.reads, &s.files, i)?,
            shader,
            uniforms: s.uniforms.clone(),
            size: s.size,
            resolution: s.resolution as f32,
        });
    }
    let role = shader::Role::final_shader(!steps.is_empty() || !f.files.is_empty(), linear);
    let shader = shaders.get_as(&f.frag, role)?;
    let k = placed.as_coeffs();
    let px = (k[0] * k[3] - k[1] * k[2]).abs().sqrt();
    Ok(FilterOp {
        reads: read(&shader, &f.reads, &f.files, steps.len())?,
        shader,
        time: f.time as f32,
        uniforms: f.uniforms.clone(),
        steps,
        reach: (f.reach * px) as f32,
        px: px as f32,
    })
}

#[derive(Clone, Copy)]
pub enum ShaderRead {
    Step(usize),
    File { id: u64, size: [u32; 2] },
}

/// One step of a filter, drawn into a picture of its own that later steps read.
pub struct StepOp {
    pub shader: Arc<shader::Prepared>,
    pub uniforms: Vec<(String, Vec<f64>)>,
    pub reads: Vec<ShaderRead>,
    pub size: Option<[u32; 2]>,
    /// its picture's share of the filter's size
    pub resolution: f32,
}

/// A layer's colour grade (core/grade.ts) as the shader applies it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GradeOp {
    /// white balance gains, linear light
    pub wb: [f32; 3],
    /// 2^exposure
    pub gain: f32,
    /// 1 + contrast
    pub contrast: f32,
    pub saturation: f32,
    pub lut_mix: f32,
    /// how much of the graded picture: the adjustment's opacity
    pub mix: f32,
    /// into [`Prims::luts`]
    pub lut: Option<usize>,
    /// levels and the curve, per channel: into [`Prims::tones`]
    pub tone: Option<usize>,
    /// Rec. 709 luma at or past it white, below it black
    pub threshold: Option<f32>,
    /// the gradient map, by luma: into [`Prims::tones`]
    pub map: Option<usize>,
}

impl GradeOp {
    fn of(g: &scene::Grade, lut: Option<usize>, tones: &mut Vec<Vec<[f32; 4]>>) -> Self {
        let mut table = |t: Option<Vec<[f32; 4]>>| {
            t.map(|t| {
                tones.push(t);
                tones.len() - 1
            })
        };
        let tone = table(tone::levels_curve(g));
        let map = table(tone::gradient_map(&g.gradient_map));
        let clamp = |v: f64, a: f64, b: f64| v.clamp(a, b);
        // white balance, normalised so a grey's luma stays (core/grade.ts balance)
        let (t, k) = (clamp(g.temperature, -1.0, 1.0), clamp(g.tint, -1.0, 1.0));
        let r = 2f64.powf(0.3 * t + 0.15 * k);
        let gg = 2f64.powf(-0.3 * k);
        let b = 2f64.powf(-0.3 * t + 0.15 * k);
        let y = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
        GradeOp {
            wb: [(r / y) as f32, (gg / y) as f32, (b / y) as f32],
            gain: 2f64.powf(clamp(g.exposure, -8.0, 8.0)) as f32,
            contrast: (1.0 + clamp(g.contrast, -1.0, 1.0)) as f32,
            saturation: clamp(g.saturation, 0.0, 2.0) as f32,
            lut_mix: clamp(g.lut_mix, 0.0, 1.0) as f32,
            mix: clamp(g.mix, 0.0, 1.0) as f32,
            lut,
            tone,
            threshold: g.threshold.map(|v| clamp(v, 0.0, 1.0) as f32),
            map,
        }
    }

    /// Changes nothing: no layer is needed for it.
    fn neutral(&self) -> bool {
        self.mix <= 0.0
            || (self.wb.iter().all(|w| (w - 1.0).abs() < 1e-6)
                && self.gain == 1.0
                && self.contrast == 1.0
                && self.saturation == 1.0
                && (self.lut.is_none() || self.lut_mix <= 0.0)
                && self.tone.is_none()
                && self.threshold.is_none()
                && self.map.is_none())
    }
}

/// A layer's clip: the box placed by the affine, its size and its corner radii (top left, top right, bottom right,
/// bottom left).
pub type Clip = (Affine, [f32; 2], [f32; 4]);

pub enum Op {
    /// A box: its fill under a border drawn inside its edge, corners rounded (CSS border-box).
    Box(BoxPrim),
    /// A filled region (and a stroke over it): ranges of `segments`, both filled nonzero.
    Path(PathPrim),
    /// A box showing a picture or a video frame.
    Picture(PicturePrim),
    /// Everything up to the matching `Pop` is drawn into a layer of its own, then laid over what is under it at
    /// `opacity`, inside `clip` (a w × h box placed by the affine) when there is one.
    Push {
        opacity: f32,
        clip: Option<Clip>,
        /// graded as it is laid down
        grade: Option<GradeOp>,
        blend: scene::LayerBlend,
        blend_space: Option<scene::BlendSpace>,
        mask: Option<scene::MaskMode>,
        /// motion blur, in screen pixels
        streak: Option<[f32; 6]>,
        /// Gaussian blur, standard deviation in screen pixels (0 none)
        blur: f32,
        /// turned in depth: from the flat layer's frame pixels to where it is seen (3 × 3, row by row)
        warp: Option<[f64; 9]>,
        /// drawn through a filter's shader before its blur and its streak
        filter: Option<FilterOp>,
        /// a displacement map's reach (x, y, screen px): with `mask` Displace, how far the mask's red and green move
        /// the content
        displace: [f32; 2],
        /// a steady element's layer (`layer_cache`): plain, kept by the renderer by its name
        cached: Option<layer_cache::CachedLayer>,
    },
    /// a masked push's mask is done; what follows is its content
    MaskEnd,
    /// what is drawn so far under the layer this one is laid on, copied into it (CSS backdrop-filter's backdrop)
    Backdrop,
    Pop,
}

pub struct BoxPrim {
    pub shadows: Option<Arc<[paint::BoxShadow]>>,
    /// From the box's own space to frame pixels.
    pub transform: Affine,
    pub size: [f32; 2],
    pub radius: f32,
    /// each corner's own radius (top left, top right, bottom right, bottom left), in place of `radius`
    pub corners: Option<[f32; 4]>,
    pub border: f32,
    pub fill: Rgba,
    pub stroke: Rgba,
    pub opacity: f32,
    /// a gradient fill in place of `fill` (an index into [`Prims::gradients`])
    pub paint: Option<u32>,
    /// A gradient stroke, independent of the fill.
    pub stroke_paint: Option<u32>,
}

/// The camera reading and the original sample to mix in linear light.
pub struct LayerLog {
    pub source: colour::Source,
    pub original: u32,
    pub strength: f32,
}

/// A colour space transform on a placement (colour.md, "A colour space transform on a layer"): each end's transfer and
/// primaries ids ([`colour::Source::ids`]; 0, 0 for the working space; -1, 0 for a space of the project's colour
/// configuration), and how much of it to mix in.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LayerCst {
    pub source: [f32; 2],
    pub target: [f32; 2],
    /// with a configuration's space as the target: the config's conversion into it from the working space
    /// ([`Prims::cst_targets`], by [`ocio::Program::key`])
    pub target_program: Option<u64>,
    pub strength: f32,
}

impl LayerCst {
    /// An end: the working space, a camera Log space as code values, or a space of the configuration (`ocio:`).
    fn end(space: &str) -> Option<[f32; 2]> {
        if space == "working" {
            return Some([0., 0.]);
        }
        if space.starts_with(colour::CONFIG_SPACE) {
            return Some([-1., 0.]);
        }
        colour::Source::interpret(space).map(|s| s.ids())
    }

    fn of(cst: &scene::Cst) -> Option<Self> {
        Some(Self {
            source: Self::end(&cst.source)?,
            target: Self::end(&cst.target)?,
            target_program: None,
            strength: cst.strength.clamp(0., 1.) as f32,
        })
    }

    /// The source is a camera's code values, or a configuration's space: the Log node decodes the file in it, in
    /// place of its preset.
    pub fn reads_codes(&self) -> bool {
        self.source[0] >= 4. || self.source[0] < 0.
    }
}

/// A box as [`BoxPrim`] draws it, with a picture inside its border, fitted and clipped to its rounded corners.
pub struct PicturePrim {
    pub log: Option<LayerLog>,
    pub cst: Option<LayerCst>,
    pub transform: Affine,
    pub size: [f32; 2],
    pub radius: f32,
    pub border: f32,
    pub fill: Rgba,
    pub stroke: Rgba,
    pub opacity: f32,
    pub paint: Option<u32>,
    pub stroke_paint: Option<u32>,
    /// Index into [`Prims::pictures`].
    pub picture: u32,
    /// The box's own space to the picture's texture coordinates (a b c d e f): its fit, and its turn.
    pub uv: [f32; 6],
    /// Where in the box the picture lies (x0, y0, x1, y1), before the border clips it.
    pub dest: [f32; 4],
}

#[derive(Clone)]
pub struct PathPrim {
    /// The pixels it may touch: x0, y0, x1, y1.
    pub bounds: [f32; 4],
    pub fill: (u32, u32),
    pub stroke: (u32, u32),
    pub fill_color: Rgba,
    pub stroke_color: Rgba,
    pub opacity: f32,
    /// A glyph's outline: in linear light its edge coverage is remapped so text keeps the weight a browser draws it
    /// at (see shaders.wgsl `text_coverage`).
    pub text: bool,
    /// segment space to frame pixels (a b c d e f): identity for segments flattened in pixels, a placement for a
    /// shared path drawn many times from one set of segments (instancing)
    pub matrix: [f32; 6],
    /// a gradient fill in place of `fill_color` (an index into [`Prims::gradients`])
    pub paint: Option<u32>,
    /// A gradient stroke, independent of the fill.
    pub stroke_paint: Option<u32>,
}

const IDENTITY: [f32; 6] = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];

/// What a frame costs on the CPU before the GPU sees it.
#[derive(Debug, Default, Clone, Copy)]
pub struct Tally {
    pub items: usize,
    pub glyphs: usize,
    pub segments: usize,
}

/// A glyph's outline at a size and a place in its font's variation space, kept between frames: a text that stays on
/// screen is outlined once.
#[derive(Hash, PartialEq, Eq, Clone)]
struct GlyphKey {
    font: u64,
    index: u32,
    glyph: u32,
    size: u32,
    coords: Vec<i16>,
}

#[derive(Clone)]
struct HeldPicture {
    picture: Arc<media::Picture>,
    original: Option<Arc<media::Picture>>,
    log: scene::Log,
    cst: Option<LayerCst>,
}

#[derive(Clone)]
enum GlyphPaint {
    Layers(Arc<colr::ColourGlyph>),
    Unsupported(&'static str),
    Outline,
}

/// A cut to a clip, found by reading ahead ([`Painter::preroll_from`]).
#[derive(Clone, Copy)]
struct Cut {
    /// A time (s) it has come by: played from here, the clip is on screen already.
    by: f64,
    /// The still the clip shows first; none where the clip was found on screen, so the cut came earlier.
    first: Option<i64>,
}

/// Fonts, text layout and the frame's primitives. Holds no GPU state, so it runs anywhere.
pub struct Painter {
    fonts: FontContext,
    layout: LayoutContext<Rgba>,
    outlines: HashMap<GlyphKey, Arc<BezPath>>,
    colours: HashMap<GlyphKey, GlyphPaint>,
    /// Where pictures and video frames come from; none draws their boxes only.
    pub media: Option<media::Media>,
    /// how many ops and segments the last frame had: the next is made that roomy, not grown as it goes
    room: (usize, usize),
    /// the cuts found reading ahead ([`Painter::preroll_from`]), by clip and the still each would show at time 0
    cuts: HashMap<(String, String, i64), Cut>,
    /// `<Shader>`s read, by source
    shaders: shader::Cache,
    /// The picture each video's track (else the video itself) showed: in the frame drawn before, and in this one. In a
    /// real-time preview a clip not decoded yet shows its track's picture from the draw before ([`media::Media::set_real_time`]).
    held: [HashMap<String, HeldPicture>; 2],
    /// the characters the last frame drew with no face that has them (as boxes), each once
    no_glyph: String,
    unsupported_glyphs: Vec<String>,
    /// The project's working space (`colour::Working`), which every frame it paints is drawn in: BT.709's unless
    /// the host says otherwise (`working` in the protocol).
    pub working: colour::Working,
    /// the layers the renderer drawing its frames keeps (`layer_cache`, [`gpu::Renderer::kept_layers`]): a steady
    /// element whose layer is kept is not painted
    pub kept_layers: Option<Arc<layer_cache::KeptKeys>>,
    /// faces added so far: a steady element sampled or kept with other faces is not the same
    faces: u64,
    /// the faces given so far, by what each is ([`Painter::faces_of`])
    given: Vec<Given>,
    /// the faces a text's words can be drawn with, by its words and family list; emptied when a face is given
    given_to: HashMap<u128, u128>,
    /// the sizes texts were laid out in ([`Painter::laid`]), by all that decides one; emptied when a face is given.
    /// `size("id")` and rows measure every text they name again for each frame, moving or not (#3210)
    sizes: HashMap<u128, [f64; 2]>,
    /// the host's stamp for the project's files ([`Painter::set_stamp`]), in each cached layer's name
    stamp: u128,
    /// The display view every frame it paints leaves through (docs/decisions/colour.md#views): the working space to
    /// a display's code values, run once on the finished frame in place of the output transform. None: the output
    /// transform (`view` in the protocol, `--view` of moga-gpu).
    pub view: Option<Arc<ocio::Program>>,
}

/// A face given to a painter: what it is (its file and how it was given), and which words it draws.
struct Given {
    id: u128,
    /// lower case
    families: Vec<String>,
    /// the characters it was given for; empty: any
    ranges: Vec<(u32, u32)>,
    /// an emoji face, which draws what a text's own fonts have not
    colour: bool,
}

impl Given {
    fn has(&self, c: u32) -> bool {
        self.ranges
            .iter()
            .any(|&(from, to)| (from..=to).contains(&c))
    }
}

/// How many texts' sizes are kept: a counter or typed words are another text each frame, so they are let go of at times.
const SIZES: usize = 4096;

/// All that [`Painter::lay_out`] reads for the size of a text without units.
fn size_key(s: &TextStyle, text: &str) -> u128 {
    let mut key = xxhash_rust::xxh3::Xxh3::new();
    for words in [text, s.family, s.locale.unwrap_or("")] {
        key.update(&words.len().to_le_bytes());
        key.update(words.as_bytes());
    }
    for n in [s.size, s.weight] {
        key.update(&n.to_bits().to_le_bytes());
    }
    for n in [s.w, s.letter_spacing, s.line_height, s.stretch] {
        key.update(&[n.is_some().into()]);
        key.update(&n.unwrap_or(0.0).to_bits().to_le_bytes());
    }
    key.update(&[s.wrap, s.balance, s.hug, s.tabular, s.locale.is_some()].map(u8::from));
    key.digest128()
}

impl format::Lay for Painter {
    fn laid(&mut self, item: &Item, run: Option<[usize; 2]>, lang: Option<&str>) -> [f64; 4] {
        Painter::laid(self, item, run, lang)
    }

    fn outline(&mut self, item: &Item, lang: Option<&str>) -> BezPath {
        self.text_outline(item, lang)
    }

    fn measured(&self) -> u64 {
        self.faces
    }
}

impl Painter {
    /// A painter with the faces it is given and, when `device_fonts`, the device's own (the web has none to offer).
    pub fn new(device_fonts: bool) -> Self {
        let collection = Collection::new(CollectionOptions {
            shared: false,
            system_fonts: device_fonts,
        });
        Self {
            fonts: FontContext {
                collection,
                source_cache: SourceCache::default(),
            },
            layout: LayoutContext::new(),
            outlines: HashMap::new(),
            colours: HashMap::new(),
            media: None,
            room: (0, 0),
            cuts: HashMap::new(),
            shaders: shader::Cache::default(),
            held: Default::default(),
            no_glyph: String::new(),
            unsupported_glyphs: vec![],
            working: colour::Working::BT709,
            kept_layers: None,
            faces: 0,
            given: vec![],
            given_to: HashMap::new(),
            sizes: HashMap::new(),
            stamp: 0,
            view: None,
        }
    }

    /// Paints for `gpu`: a steady element whose layer it keeps is not painted ([`gpu::Renderer::kept_layers`]), and
    /// steady elements sampled on this thread from now on keep their items in its ledger.
    pub fn draws_with(&mut self, gpu: &gpu::Renderer) {
        // steady elements are sampled on this thread, into the renderer's ledger
        format::set_steady_account(Some(gpu.steady_room()));
        let kept = gpu.kept_layers();
        if self
            .kept_layers
            .as_ref()
            .is_none_or(|k| !Arc::ptr_eq(k, &kept))
        {
            self.kept_layers = Some(kept);
        }
    }

    /// The host's stamp for the project's files (as [`protocol::frame_key`] takes it): a cached layer drawn under
    /// another stamp is not laid down again, as a picture it shows may have changed.
    pub fn set_stamp(&mut self, stamp: &str) {
        self.stamp = xxhash_rust::xxh3::xxh3_128(stamp.as_bytes());
    }

    /// Adds a face (TTF, OTF or WOFF2), under `family` when given (an @font-face's own name) and only for the code
    /// points in `ranges` when there are any (its unicode-range: a family made of subsets, as a browser composes it).
    /// Answers the families it registered.
    pub fn add_font(&mut self, bytes: &[u8], face: FaceInfo<'_>) -> Result<Vec<String>, String> {
        Ok(self.add_unpacked(Arc::new(fonts::unpacked(bytes.to_vec())?), face))
    }

    /// [`Painter::add_font`] with the font already unpacked, shared with whoever else draws with it.
    pub(crate) fn add_unpacked(&mut self, data: Arc<Vec<u8>>, face: FaceInfo<'_>) -> Vec<String> {
        let FaceInfo {
            family,
            ranges,
            weight,
            italic,
        } = face;
        let range =
            (!ranges.is_empty()).then(|| UnicodeRangeSet::new(ranges.iter().map(|&(a, b)| a..=b)));
        let over = FontInfoOverride {
            family_name: family,
            unicode_range: range.as_ref(),
            weight: weight.map(FontWeight::new),
            style: italic.then_some(parley::FontStyle::Italic),
            ..Default::default()
        };
        // a colour face (COLR: an emoji face) is where an emoji not in a text's own fonts is found, as a browser
        // falls back to its emoji font
        let colour = skrifa::FontRef::from_index(&data, 0)
            .is_ok_and(|f| skrifa::raw::TableProvider::colr(&f).is_ok());
        self.faces += 1;
        self.sizes.clear();
        let mut id = xxhash_rust::xxh3::Xxh3Default::new();
        id.update(&data);
        id.update(format!("{family:?}{ranges:?}{weight:?}{italic}").as_bytes());
        let families = self
            .fonts
            .collection
            .register_fonts(Blob::new(data), Some(over));
        if colour {
            self.fonts.collection.append_generic_families(
                parley::GenericFamily::Emoji,
                families.iter().map(|(id, _)| *id),
            );
        }
        let names: Vec<String> = families
            .iter()
            .filter_map(|(id, _)| self.fonts.collection.family_name(*id).map(str::to_owned))
            .collect();
        let id = id.digest128();
        if self.given.iter().all(|g| g.id != id) {
            self.given.push(Given {
                id,
                families: names.iter().map(|n| n.to_lowercase()).collect(),
                ranges: ranges.to_vec(),
                colour,
            });
            self.given_to.clear();
        }
        names
    }

    /// The faces the words of `frame` can be drawn with, as one number: the same whatever other faces were given and
    /// in whatever order, another once one that draws a character of them is. A frame names its fonts but does not
    /// hold them, so the names frames are kept under take this in ([`protocol::frame_key`]).
    pub(crate) fn faces_of(&mut self, frame: &Frame) -> u128 {
        let mut all = xxhash_rust::xxh3::Xxh3Default::new();
        for item in frame.flat_items() {
            if let Item::Text { text, family, .. } = item {
                all.update(&self.faces_for(text, family).to_le_bytes());
            }
        }
        all.digest128()
    }

    fn faces_for(&mut self, text: &str, family: &str) -> u128 {
        /// Texts remembered at most: words that count or type give a new one every frame.
        const TEXTS: usize = 4096;
        let asked = xxhash_rust::xxh3::xxh3_128(format!("{family}\0{text}").as_bytes());
        if let Some(faces) = self.given_to.get(&asked) {
            return *faces;
        }
        let named: Vec<String> = family
            .split(',')
            .map(|f| f.trim().trim_matches(['"', '\'']).to_lowercase())
            .collect();
        let mut ids: Vec<u128> = self
            .given
            .iter()
            .filter(|g| g.colour || g.families.iter().any(|f| named.contains(f)))
            .filter(|g| g.ranges.is_empty() || text.chars().any(|c| g.has(c as u32)))
            .map(|g| g.id)
            .collect();
        ids.sort_unstable();
        let mut faces = xxhash_rust::xxh3::Xxh3Default::new();
        for id in ids {
            faces.update(&id.to_le_bytes());
        }
        let faces = faces.digest128();
        if self.given_to.len() >= TEXTS {
            self.given_to.clear();
        }
        self.given_to.insert(asked, faces);
        faces
    }

    /// The primitives of one frame.
    /// Reads ahead the clips and pictures a frame soon to come shows (sampled some time ahead of the one drawn), so a cut to one
    /// does not wait on a seek ([`media::Media::preroll`]).
    /// It is the frame drawn `draws` from now.
    pub fn preroll(&mut self, soon: &Frame, draws: u64) {
        let Some(m) = &mut self.media else { return };
        for item in &soon.items {
            if let Item::Video {
                src,
                id,
                still,
                fps,
                ..
            } = item
            {
                m.preroll_for(src, id, *still, *fps, 0.0);
                m.due_in(src, id, draws);
            }
            if let Item::Image { src, .. } = item
                && !is_svg(src)
            {
                m.read_picture(src, draws);
            }
        }
    }

    /// Reads ahead the clips and pictures the frame at `soon` seconds shows, as [`Painter::preroll`] does, clips from the first frame of
    /// each cut to them: a cut that falls between `now` and `soon` is found by sampling the time between (`sample`
    /// gives the frame at a time), so its first frame is read, not the one the sample happened to land on. A preview
    /// samples ahead once every few drawn frames, and late after a stall: the frame sampled can be far past the cut,
    /// and a cut waits on a seek back to its first (about 130 ms with Media Foundation and a 2 s GOP).
    /// A clip whose stills don't step one a frame (a speed other than 1) is read from the frame sampled.
    /// `lead` is how many seconds of playing `soon` is ahead of `now`, across a loop's end too.
    pub fn preroll_from(
        &mut self,
        now: f64,
        soon: f64,
        lead: f64,
        frame: &Frame,
        mut sample: impl FnMut(&mut Painter, f64) -> Frame,
    ) {
        if self.media.is_none() {
            return;
        }
        let videos = |f: &Frame| -> Vec<(String, String, i64, f64)> {
            f.items
                .iter()
                .filter_map(|i| match i {
                    Item::Video {
                        src,
                        id,
                        still,
                        fps,
                        ..
                    } => Some((src.clone(), id.clone(), *still, *fps)),
                    _ => None,
                })
                .collect()
        };
        // the still a cut to src would show at time 0, so any of its frames name it
        let base = |still: i64, t: f64, fps: f64| still - (t * fps).floor() as i64;
        let seen = videos(frame);
        if let Some(m) = &mut self.media {
            for item in &frame.items {
                if let Item::Image { src, .. } = item
                    && !is_svg(src)
                {
                    m.read_picture(src, 0);
                }
            }
            m.seen_together(seen.iter().map(|(src, id, ..)| (&**src, &**id)));
        }
        let shows = |f: &Frame, src: &str, id: &str, b: i64, t: f64| {
            videos(f)
                .iter()
                .any(|(s, e, k, fps)| s == src && e == id && (base(*k, t, *fps) - b).abs() <= 1)
        };
        for (src, id, still, fps) in seen {
            let b = base(still, soon, fps);
            let key = (src.clone(), id.clone(), b);
            let known = self.cuts.get(&key).copied();
            let (first, comes) = match known {
                // a clip already on screen is read on from where it is, not from where it began
                Some(cut) if soon >= now && now >= cut.by => (still, soon),
                Some(Cut {
                    first: Some(first),
                    by,
                }) => (first, by),
                // not found yet, or only seen on screen later than this: at a loop's end its own start is still ahead
                _ => {
                    // a cut found in the frames between: the earliest time it shows, to within a few milliseconds
                    let (mut lo, mut hi) = (if soon < now { 0.0 } else { now }, soon);
                    let mut at = sample(self, lo);
                    let on_screen = soon >= now && shows(&at, &src, &id, b, lo);
                    if shows(&at, &src, &id, b, lo) {
                        hi = lo;
                    } else {
                        while hi - lo > 0.25 / fps.max(1.0) {
                            let mid = (lo + hi) / 2.0;
                            at = sample(self, mid);
                            if shows(&at, &src, &id, b, mid) {
                                hi = mid;
                            } else {
                                lo = mid;
                            }
                        }
                    }
                    let first = if hi == soon {
                        still
                    } else {
                        videos(&sample(self, hi))
                            .into_iter()
                            .find(|(s, e, k, f)| {
                                *s == src && *e == id && (base(*k, hi, *f) - b).abs() <= 1
                            })
                            .map_or(still, |(_, _, k, _)| k)
                    };
                    if self.cuts.len() > 256 {
                        self.cuts.clear();
                    }
                    self.cuts.insert(
                        key,
                        Cut {
                            by: hi,
                            first: (!on_screen).then_some(first),
                        },
                    );
                    if on_screen {
                        (still, soon)
                    } else {
                        (first, hi)
                    }
                }
            };
            if let Some(m) = &mut self.media {
                m.preroll_for(&src, &id, first, fps, lead - (soon - comes));
            }
        }
    }

    /// Makes ready the clips a player shows from `t` until `t + ahead`, before its clock starts: each opened now, the
    /// frames at `t` and the first frames of each cut in the window decoded, waiting until `until` at most. Without
    /// it the first frame waits on opening its clip and a cut in the first half second on a seek (on Linux, where
    /// ffmpeg opens a clip in a process of its own, 190 to 360 ms each). Whether everything came in time.
    pub fn cue(
        &mut self,
        t: f64,
        ahead: f64,
        until: crate::clock::Instant,
        mut sample: impl FnMut(&mut Painter, f64) -> Frame,
    ) -> bool {
        if self.media.is_none() {
            return true;
        }
        let videos = |f: &Frame| -> Vec<(String, String, i64, f64)> {
            f.items
                .iter()
                .filter_map(|i| match i {
                    Item::Video {
                        src,
                        id,
                        still,
                        fps,
                        ..
                    } => Some((src.clone(), id.clone(), *still, *fps)),
                    _ => None,
                })
                .collect()
        };
        let here = videos(&sample(self, t));
        let soon_frame = sample(self, t + ahead);
        let soon = videos(&soon_frame);
        let m = self.media.as_mut().unwrap();
        for (src, id, ..) in &here {
            m.cue_open(src, id);
        }
        for (src, id, ..) in here.iter().chain(&soon) {
            let _ = m.open_for(src, id);
        }
        // Pin the playhead first. Sampling a clip already on screen must not send
        // its reader half a second ahead and immediately seek back to the start.
        for (src, id, still, fps) in &here {
            m.cue_at(src, id, *still, *fps);
        }
        self.preroll_from(t, t + ahead, ahead, &soon_frame, &mut sample);
        let m = self.media.as_mut().unwrap();
        let mut all = true;
        for (src, id, ..) in here.iter().chain(&soon) {
            all &= m.settle_for(src, id, until);
        }
        all
    }

    /// What `frame` lays out, as [`Painter::paint`] would draw it, without drawing it: no clip is asked for, opened or
    /// moved on to a new frame, and the pictures tracks hold stay as the frame drawn last left them. A page bake lays
    /// out the frames ahead of the one a preview rests on (protocol.rs `PageBake`); painting them would count each as
    /// a frame drawn, so the clips the preview shows would be let go as out of view and the preview's host asked for
    /// them again under other keys (#1546).
    pub fn layout_only(&mut self, frame: &Frame) -> Prims {
        let media = self.media.take();
        let held = std::mem::take(&mut self.held);
        let (prims, _) = self.paint(frame);
        self.media = media;
        self.held = held;
        prims
    }

    /// The characters the last frame painted drew as boxes: none of the faces it was given, its text's family list
    /// and the bundled faces after it, has them.
    pub fn no_glyph(&self) -> &str {
        &self.no_glyph
    }

    /// Glyphs the face has but the engine could not draw in the last frame.
    pub fn unsupported_glyphs(&self) -> &[String] {
        &self.unsupported_glyphs
    }

    /// A frame shown from elsewhere (a whole frame kept by `frame_cache`), in a real-time preview: its clips are
    /// told where the film is, as painting it would tell them, so their readers play on with the clock. Nothing is
    /// painted. Without it a stretch shown from the cache left every reader where the stretch began, and the clips of
    /// the frame after it all waited on seeks at once (16 tracks of 4K: 300–460 frames drawn without their clips'
    /// own, BEAR-PC). An exact preview is not told: it would wait for each clip's frame, which the frame shown
    /// already has.
    pub fn follow_clips(&mut self, frame: &Frame) {
        let Some(m) = self.media.as_mut().filter(|m| m.real_time()) else {
            return;
        };
        m.next_frame();
        for item in &frame.items {
            let Item::Video {
                log,
                cst,
                id,
                src,
                still,
                fps,
                ..
            } = item
            else {
                continue;
            };
            // read as painting reads it (`paint`), so it is the same reader
            let scene_cst = cst.as_ref().filter(|c| c.strength > 0.);
            let decoded = scene::Log {
                preset: scene_cst.map(|c| c.source.clone()),
                strength: 1.,
            };
            let log = if scene_cst
                .and_then(LayerCst::of)
                .is_some_and(|c| c.reads_codes())
            {
                &decoded
            } else {
                log
            };
            let reading = if log.strength == 0. {
                Some("original")
            } else {
                log.preset.as_deref()
            };
            let _ = m.layer_frame(src, id, *still, *fps, reading);
        }
    }

    pub fn paint(&mut self, frame: &Frame) -> (Prims, Tally) {
        self.paint_at(frame, None)
    }

    /// [`Painter::paint`], drawn at `size` (width, height) in place of the frame's own: the whole frame scaled to
    /// fill it, each axis on its own, so a smaller film is drawn at its size rather than drawn whole and resized
    /// (one pass, no second resampling). Everything the painter turns into screen pixels — outlines, strokes, blurs,
    /// text, pictures, pages, shaders — follows the frame's matrix, as it follows a scaled layer's.
    pub fn paint_at(&mut self, frame: &Frame, size: Option<(u32, u32)>) -> (Prims, Tally) {
        self.no_glyph.clear();
        self.unsupported_glyphs.clear();
        if let Some(m) = &mut self.media {
            m.next_frame();
        }
        let [before, now] = &mut self.held;
        std::mem::swap(before, now);
        now.clear();
        let (width, height) =
            size.unwrap_or((frame.width.round() as u32, frame.height.round() as u32));
        let root = match size {
            Some((w, h)) if frame.width > 0.0 && frame.height > 0.0 => {
                Affine::scale_non_uniform(f64::from(w) / frame.width, f64::from(h) / frame.height)
            }
            _ => Affine::IDENTITY,
        };
        let mut out = Prims {
            width,
            height,
            blend_space: frame.blend_space,
            ground: frame.ground.as_deref().and_then(color).unwrap_or([0.0; 4]),
            working: self.working,
            view: if frame.codes { None } else { self.view.clone() },
            ops: Vec::with_capacity(self.room.0.max(frame.items.len())),
            segments: Vec::with_capacity(self.room.1),
            ..Default::default()
        };
        let mut tally = Tally::default();
        // A path can be shared by several elements with different outlines in the same frame.
        // Compare the sampled lengths by their bits, borrowing the frame's array without copying it.
        #[derive(PartialEq, Eq, Hash)]
        struct StrokeKey<'a> {
            width: u64,
            caps: [u8; 2],
            join: u8,
            miter_limit: u64,
            dash: &'a [u64],
            phase: u64,
            taper: usize,
        }
        let mut shared: HashMap<
            (usize, Option<StrokeKey>, i32, bool),
            ((u32, u32), (u32, u32)),
            std::hash::BuildHasherDefault<format::Fx>,
        > = HashMap::default();
        // the matrices pushed so far, innermost last, and whether each opened a layer to close with it
        let mut stack: Vec<(Affine, bool)> = vec![(root, false)];
        let locale = frame.lang.as_deref();
        // inside a push at no opacity: nothing up to its pop can show, so none of it is drawn (it would cost a layer)
        let mut unseen = 0usize;
        // a push whose only effect is its opacity, around one shape drawn in a single pass: the opacity goes into
        // that shape's own (it multiplies the shape's colour once, as the layer would have), and no layer is opened
        let mut faded: Option<f64> = None;
        // the items to paint, a steady element's inside its own layer: each run with the layer it closes, where that
        // layer's push is in `ops` and how much was missing as it opened
        type Run<'a> = (std::slice::Iter<'a, Item>, Option<(usize, usize)>);
        let mut runs: Vec<Run> = vec![(frame.items.iter(), None)];
        while let Some((run, _)) = runs.last_mut() {
            let Some(item) = run.next() else {
                if let Some((_, Some((push, missing)))) = runs.pop() {
                    // a layer with something missing is drawn and not kept
                    if out.missing.len() != missing
                        && let Some(Op::Push {
                            cached: Some(cached),
                            ..
                        }) = out.ops.get_mut(push)
                    {
                        cached.keep = false;
                    }
                    stack.pop();
                    out.ops.push(Op::Pop);
                }
                continue;
            };
            // what follows this item in its own run (a steady element's inside is a run of its own)
            let rest = run.as_slice();
            if unseen > 0 {
                match item {
                    Item::Push { .. } => unseen += 1,
                    Item::Pop => unseen -= 1,
                    _ => {}
                }
                continue;
            }
            let fade = faded.take().unwrap_or(1.0);
            let parent = stack.last().unwrap().0;
            match item {
                Item::Steady { key, items } => {
                    let key = layer_cache::key(
                        *key,
                        parent,
                        [out.width, out.height],
                        &self.working,
                        out.blend_space,
                        self.stamp ^ u128::from(self.faces),
                    );
                    let reuse = self.kept_layers.as_ref().is_some_and(|k| k.has(key));
                    out.ops.push(Op::Push {
                        opacity: 1.0,
                        clip: None,
                        grade: None,
                        blend: scene::LayerBlend::Normal,
                        blend_space: None,
                        mask: None,
                        streak: None,
                        blur: 0.0,
                        warp: None,
                        filter: None,
                        displace: [0.0; 2],
                        cached: Some(layer_cache::CachedLayer {
                            key,
                            reuse,
                            keep: true,
                        }),
                    });
                    if reuse {
                        out.ops.push(Op::Pop);
                    } else {
                        stack.push((parent, true));
                        runs.push((items.iter(), Some((out.ops.len() - 1, out.missing.len()))));
                    }
                }
                Item::Push {
                    matrix,
                    opacity,
                    clip,
                    corners,
                    grade,
                    blend,
                    blend_space,
                    mask,
                    streak,
                    blur,
                    warp,
                    filter,
                    displace,
                } => {
                    if *opacity <= 0.0 {
                        unseen = 1;
                        continue;
                    }
                    let m = parent * Affine::new(*matrix);
                    // in screen pixels, turned and scaled as the layer is (its length along each axis)
                    let displace = displace.map_or([0.0; 2], |[x, y]| {
                        let k = m.as_coeffs();
                        [(x * k[0].hypot(k[1])) as f32, (y * k[2].hypot(k[3])) as f32]
                    });
                    // a filter's shader, read once; one that does not read is left out, and said
                    let filter = filter.as_ref().and_then(|f| {
                        match filter_op(&mut self.shaders, f, m, |src| {
                            let pic = self
                                .media
                                .as_mut()
                                .ok_or_else(|| format!("no media for {src}"))?
                                .picture(src)
                                .map_err(|e| format!("{src}: {e}"))?;
                            if [pic.width, pic.height]
                                .iter()
                                .any(|v| !(1..=8192).contains(v))
                            {
                                return Err(format!(
                                    "{src}: shader pictures must be 1 to 8192 pixels on each side"
                                ));
                            }
                            let read = ShaderRead::File {
                                id: pic.id,
                                size: [pic.width, pic.height],
                            };
                            if !out.pictures.iter().any(|p| p.id == pic.id) {
                                out.pictures.push(pic);
                            }
                            Ok(read)
                        }) {
                            Ok(op) => Some(op),
                            Err(e) => {
                                out.missing.push(format!("shader: {e}"));
                                None
                            }
                        }
                    });
                    // the turn, from the flat layer's frame pixels to where it is seen: m · H · m⁻¹
                    let warp = warp.map(|h| {
                        let a = m.as_coeffs();
                        let am = [a[0], a[2], a[4], a[1], a[3], a[5], 0.0, 0.0, 1.0];
                        let i = m.inverse().as_coeffs();
                        let ai = [i[0], i[2], i[4], i[1], i[3], i[5], 0.0, 0.0, 1.0];
                        mul3(&mul3(&am, &h), &ai)
                    });
                    // a grade's table, read once and kept in the frame's list
                    let grade = grade.as_ref().map(|g| {
                        let lut = g.lut.as_deref().and_then(|src| {
                            let got = match &mut self.media {
                                None => Err(media::Error("no media to read from".into())),
                                Some(m) => m.lut(src),
                            };
                            match got {
                                Ok(c) => Some(match out.luts.iter().position(|q| q.id == c.id) {
                                    Some(i) => i,
                                    None => {
                                        out.luts.push(c);
                                        out.luts.len() - 1
                                    }
                                }),
                                Err(e) => {
                                    out.missing.push(format!("{src}: {e}"));
                                    None
                                }
                            }
                        });
                        GradeOp::of(g, lut, &mut out.tones)
                    });
                    let grade = grade.filter(|g| !g.neutral());
                    // in screen pixels, scaled as the layer is
                    let blur = {
                        let k = m.as_coeffs();
                        (*blur * (k[0] * k[3] - k[1] * k[2]).abs().sqrt()) as f32
                    };
                    let blur = if blur >= 0.25 { blur.min(200.0) } else { 0.0 };
                    let streak = streak.and_then(|motion| motion.in_frame(parent));
                    let effects = blend_space.is_some()
                        || clip.is_some()
                        || *blend != scene::LayerBlend::Normal
                        || mask.is_some()
                        || streak.is_some()
                        || blur > 0.0
                        || grade.is_some()
                        || warp.is_some()
                        || filter.is_some();
                    // each layer is a pass that loads and stores its parent's whole target to lay itself down:
                    // ten thousand particles, each a shape at its own opacity, were twenty thousand passes
                    let lone = matches!(
                        rest.first(),
                        Some(Item::Box { .. } | Item::Path { .. } | Item::Geometry { .. })
                    ) && matches!(rest.get(1), Some(Item::Pop));
                    if *opacity < 1.0 && !effects && lone {
                        faded = Some(opacity.clamp(0.0, 1.0));
                    }
                    // a layer only where it changes something: each one costs a pass and a texture
                    let opens = (*opacity < 1.0 && faded.is_none()) || effects;
                    if opens {
                        out.ops.push(Op::Push {
                            opacity: opacity.clamp(0.0, 1.0) as f32,
                            grade,
                            clip: clip.map(|[w, h]| {
                                (
                                    m,
                                    [w as f32, h as f32],
                                    corners
                                        .unwrap_or_default()
                                        .map(|r| r.clamp(0.0, w.min(h) / 2.0) as f32),
                                )
                            }),
                            blend: *blend,
                            blend_space: *blend_space,
                            mask: *mask,
                            streak,
                            blur,
                            warp,
                            filter,
                            displace,
                            cached: None,
                        });
                    }
                    stack.push((m, opens));
                }
                Item::MaskEnd => out.ops.push(Op::MaskEnd),
                Item::Backdrop => out.ops.push(Op::Backdrop),
                // where no adjustment opened a layer, the ground the frame is cleared to is right as it is
                Item::Ground => {
                    if out.ground[3] > 0.0 && stack.iter().any(|(_, opened)| *opened) {
                        let ground = out.ground;
                        // laid down once, by the layer, when what is under it shows through
                        if ground[3] < 1.0 {
                            out.ground = [0.0; 4];
                        }
                        out.ops.push(Op::Box(BoxPrim {
                            shadows: None,
                            paint: Default::default(),
                            stroke_paint: Default::default(),
                            transform: Affine::IDENTITY,
                            size: [width as f32, height as f32],
                            radius: 0.0,
                            corners: None,
                            border: 0.0,
                            fill: ground,
                            stroke: [0.0; 4],
                            opacity: 1.0,
                        }));
                    }
                }
                Item::Pop => {
                    if stack.len() > 1 && stack.pop().unwrap().1 {
                        out.ops.push(Op::Pop);
                    }
                }
                Item::Box {
                    place,
                    w,
                    h,
                    radius,
                    corners,
                    shadows,
                    fill,
                    stroke,
                    stroke_width,
                } => {
                    tally.items += 1;
                    let (fill, grad) = paint_of(fill.as_deref());
                    let (stroke, edge) = paint_of(stroke.as_deref());
                    if (fill.is_none() && stroke.is_none() && shadows.is_none())
                        || place.opacity <= 0.0
                        || (stroke.is_none() && (*w <= 0.0 || *h <= 0.0))
                    {
                        continue;
                    }
                    let most = |r: f64| r.max(0.0).min(w / 2.0).min(h / 2.0) as f32;
                    let transform = parent * placed(place, *w, *h);
                    let [paint, stroke_paint] =
                        out.lay([grad.as_ref(), edge.as_ref()], *w, *h, transform);
                    out.ops.push(Op::Box(BoxPrim {
                        shadows: shadows.clone(),
                        paint,
                        stroke_paint,
                        transform,
                        size: [*w as f32, *h as f32],
                        radius: most(*radius),
                        corners: corners.map(|c| c.map(most)),
                        border: if stroke.is_some() {
                            stroke_width.max(0.0) as f32
                        } else {
                            0.0
                        },
                        fill: fill.unwrap_or([0.0; 4]),
                        stroke: stroke.unwrap_or([0.0; 4]),
                        opacity: (place.opacity * fade).min(1.0) as f32,
                    }));
                }
                Item::Shape {
                    place,
                    w,
                    h,
                    from,
                    to,
                    morph,
                    rotation,
                    ends,
                    fill,
                    stroke,
                    stroke_width,
                } => {
                    tally.items += 1;
                    let (fill, grad) = paint_of(fill.as_deref());
                    let (stroke, edge) = paint_of(stroke.as_deref());
                    if (fill.is_none() && stroke.is_none()) || place.opacity <= 0.0 {
                        continue;
                    }
                    // as the component's SVG: the outline inset by half its stroke, inside the w × h box
                    let sw = if stroke.is_some() {
                        stroke_width.max(0.0)
                    } else {
                        0.0
                    };
                    let inset = (sw / 2.0).min(w.min(*h) / 2.0);
                    let Some(path) = shapes::outline(
                        from,
                        to,
                        *morph,
                        w - inset * 2.0,
                        h - inset * 2.0,
                        *rotation,
                        *ends,
                    ) else {
                        continue;
                    };
                    let m = parent * placed(place, *w, *h) * Affine::translate((inset, inset));
                    let [paint, stroke_paint] = out.lay(
                        [grad.as_ref(), edge.as_ref()],
                        w - inset * 2.0,
                        h - inset * 2.0,
                        m,
                    );
                    path_prim(
                        &mut out,
                        [paint, stroke_paint],
                        m,
                        &path,
                        fill,
                        stroke,
                        sw,
                        place.opacity.min(1.0) as f32,
                    );
                }
                Item::Geometry {
                    place,
                    taper,
                    path,
                    even_odd,
                    fill,
                    stroke,
                    style,
                } => {
                    tally.items += 1;
                    let (fill, grad) = paint_of(fill.as_deref());
                    let (stroke, edge) = paint_of(stroke.as_deref());
                    if (fill.is_none() && stroke.is_none()) || place.opacity <= 0.0 {
                        continue;
                    }
                    let m = parent * placed(place, 0.0, 0.0);
                    // a gradient spans the shape's own bounds, as SVG's objectBoundingBox
                    let [paint, stroke_paint] = if grad.is_some() || edge.is_some() {
                        let b = kurbo::Shape::bounding_box(&**path);
                        // A straight line has no extent across it. Give just that axis the stroke's width.
                        let dx = if b.width() == 0.0 {
                            style.width.max(0.0) / 2.0
                        } else {
                            0.0
                        };
                        let dy = if b.height() == 0.0 {
                            style.width.max(0.0) / 2.0
                        } else {
                            0.0
                        };
                        let b = b.inflate(dx, dy);
                        out.lay(
                            [grad.as_ref(), edge.as_ref()],
                            b.width(),
                            b.height(),
                            m * Affine::translate((b.x0, b.y0)),
                        )
                    } else {
                        [None; 2]
                    };
                    let k = m.as_coeffs();
                    let scale = (k[0] * k[3] - k[1] * k[2]).abs().sqrt().max(1e-6);
                    // instances within a quarter octave of scale share segments, flattened for the larger one
                    let bucket = (scale.log2() * 4.0).ceil() as i32;
                    let tol = TOLERANCE / 2f64.powf(bucket as f64 / 4.0);
                    let outline = stroke.map(|_| StrokeKey {
                        width: style.width.to_bits(),
                        caps: [style.start_cap as u8, style.end_cap as u8],
                        join: style.join as u8,
                        miter_limit: style.miter_limit.to_bits(),
                        dash: bytemuck::cast_slice(&style.dash_pattern),
                        phase: style.dash_offset.to_bits(),
                        // Repeated copies share one immutable taper for the lifetime of this frame.
                        taper: taper.as_ref().map_or(0, |t| Arc::as_ptr(t) as usize),
                    });
                    let parity = *even_odd && fill.is_some();
                    let key = (Arc::as_ptr(path) as usize, outline, bucket, parity);
                    let (f, s) = *shared.entry(key).or_insert_with(|| {
                        let region = parity.then(|| format::even_odd_fill(path, tol));
                        let f = flatten_tol(
                            region.as_ref().unwrap_or(path),
                            tol,
                            false,
                            &mut out.segments,
                        );
                        let s = if stroke.is_none() {
                            (0, 0)
                        } else {
                            let outline = match taper {
                                Some(t) => t.outline(path, style, tol),
                                None => shape_stroke(path, style, tol),
                            }
                            .unwrap_or_else(|error| {
                                out.missing.push(error);
                                BezPath::new()
                            });
                            flatten_tol(&outline, tol, false, &mut out.segments)
                        };
                        (f, s)
                    });
                    let local = bounds_of(&out.segments, &[f, s]);
                    let r = Rect::new(
                        local[0] as f64,
                        local[1] as f64,
                        local[2] as f64,
                        local[3] as f64,
                    );
                    let mut px = Rect::new(f64::MAX, f64::MAX, f64::MIN, f64::MIN);
                    for c in [(r.x0, r.y0), (r.x1, r.y0), (r.x0, r.y1), (r.x1, r.y1)] {
                        px = px.union_pt(m * Point::from(c));
                    }
                    let px = px.inflate(1.0, 1.0);
                    out.ops.push(Op::Path(PathPrim {
                        bounds: [
                            px.x0.floor() as f32,
                            px.y0.floor() as f32,
                            px.x1.ceil() as f32,
                            px.y1.ceil() as f32,
                        ],
                        fill: if fill.is_some() { f } else { (0, 0) },
                        stroke: if stroke.is_some() { s } else { (0, 0) },
                        fill_color: fill.unwrap_or([0.0; 4]),
                        stroke_color: stroke.unwrap_or([0.0; 4]),
                        opacity: (place.opacity * fade).min(1.0) as f32,
                        text: false,
                        matrix: k.map(|v| v as f32),
                        paint,
                        stroke_paint,
                    }));
                }
                Item::Path {
                    place,
                    w,
                    h,
                    d,
                    fill,
                    stroke,
                    stroke_width,
                } => {
                    tally.items += 1;
                    let Ok(path) = BezPath::from_svg(d) else {
                        continue;
                    };
                    let (fill, grad) = paint_of(fill.as_deref());
                    let (stroke, edge) = paint_of(stroke.as_deref());
                    if (fill.is_none() && stroke.is_none()) || place.opacity <= 0.0 {
                        continue;
                    }
                    let m = parent * placed(place, *w, *h);
                    let [paint, stroke_paint] = out.lay([grad.as_ref(), edge.as_ref()], *w, *h, m);
                    path_prim(
                        &mut out,
                        [paint, stroke_paint],
                        m,
                        &path,
                        fill,
                        stroke,
                        *stroke_width,
                        (place.opacity * fade).min(1.0) as f32,
                    );
                }
                Item::Shader {
                    place,
                    w,
                    h,
                    frag,
                    resolution,
                    time,
                    uniforms,
                    fine,
                } => {
                    tally.items += 1;
                    if place.opacity <= 0.0 || *w <= 0.0 || *h <= 0.0 {
                        continue;
                    }
                    let shader = match self.shaders.get(frag) {
                        Ok(s) if s.takes_in => {
                            out.missing.push(
                                "shader: `uIn` is the picture a <Shader in={ref(..)}> takes; this one takes none"
                                    .into(),
                            );
                            continue;
                        }
                        Ok(s) => s,
                        Err(e) => {
                            out.missing.push(format!("shader: {e}"));
                            continue;
                        }
                    };
                    let transform = parent * placed(place, *w, *h);
                    // as many pixels as it covers in the frame, times its resolution (a soft field asks for few)
                    let k = transform.as_coeffs();
                    let scale = (k[0] * k[3] - k[1] * k[2]).abs().sqrt();
                    let px = |v: f64| ((v * scale * resolution).ceil() as u32).clamp(1, 4096);
                    let size = [px(*w), px(*h)];
                    let key = {
                        use std::hash::{Hash, Hasher};
                        let mut h = std::collections::hash_map::DefaultHasher::new();
                        (out.shaders.len(), frag).hash(&mut h);
                        h.finish()
                    };
                    out.shaders.push(ShaderJob {
                        key,
                        block: shader.block(
                            [size[0] as f32, size[1] as f32],
                            *time as f32,
                            uniforms,
                        ),
                        shader,
                        size,
                        fine: *fine,
                    });
                    out.ops.push(Op::Picture(PicturePrim {
                        log: None,
                        cst: None,
                        paint: None,
                        stroke_paint: None,
                        transform,
                        size: [*w as f32, *h as f32],
                        radius: 0.0,
                        border: 0.0,
                        fill: [0.0; 4],
                        stroke: [0.0; 4],
                        opacity: place.opacity.min(1.0) as f32,
                        picture: SHADER_PICTURE | (out.shaders.len() - 1) as u32,
                        uv: [(1.0 / w) as f32, 0.0, 0.0, (1.0 / h) as f32, 0.0, 0.0],
                        dest: [0.0, 0.0, *w as f32, *h as f32],
                    }));
                }
                Item::Outside {
                    place,
                    w,
                    h,
                    src,
                    t,
                    fps,
                    params,
                    duration,
                } => {
                    tally.items += 1;
                    if place.opacity <= 0.0 || *w < 1.0 || *h < 1.0 {
                        continue;
                    }
                    let transform = parent * placed(place, *w, *h);
                    // the page at a whole number of device pixels per CSS pixel, the nearest to what the element covers in
                    // the frame (1 to 4): text is laid out on the device pixel grid, so a page at 1.0086 sets its lines
                    // up to a pixel off from the stage, which lays out at 1 and scales the picture (kumomado frame 1898)
                    let k = transform.as_coeffs();
                    // a preview shown smaller draws them smaller by a whole step (`Frame::shown_at`)
                    let covers = (k[0] * k[3] - k[1] * k[2]).abs().sqrt();
                    let whole = |covers: f64| covers.round().clamp(1.0, 4.0);
                    let mut scale = match frame.smaller {
                        Some(s) => whole(covers / s.share) / f64::from(s.pages),
                        None => whole(covers),
                    } as f32;
                    let css = [
                        (w.round() as u32).clamp(1, 4096),
                        (h.round() as u32).clamp(1, 4096),
                    ];
                    // the marker under a page is 4 CSS px high: at a quarter it is one row, and whole only under a height that is
                    // a multiple of four
                    if scale < 0.5 && css[1] % 4 != 0 {
                        scale = 0.5;
                    }
                    // a pixel it fills in part shows the marker or nothing in the rest: left out
                    let size = css.map(|v| ((v as f32 * scale) as u32).clamp(1, 8192));
                    let key = {
                        use std::hash::{Hash, Hasher};
                        let mut hh = std::collections::hash_map::DefaultHasher::new();
                        // not its scale: at another, its picture stands in until the new one is here (`Renderer::draw_outside`)
                        (out.outside.len(), src, css).hash(&mut hh);
                        hh.finish()
                    };
                    out.outside.push(OutsideJob {
                        key,
                        src: src.clone(),
                        t: *t,
                        fps: *fps,
                        css,
                        scale,
                        size,
                        params: params.clone(),
                        duration: *duration,
                    });
                    out.ops.push(Op::Picture(PicturePrim {
                        log: None,
                        cst: None,
                        paint: None,
                        stroke_paint: None,
                        transform,
                        size: [*w as f32, *h as f32],
                        radius: 0.0,
                        border: 0.0,
                        fill: [0.0; 4],
                        stroke: [0.0; 4],
                        opacity: place.opacity.min(1.0) as f32,
                        picture: OUTSIDE_PICTURE | (out.outside.len() - 1) as u32,
                        // the page fills css × scale device pixels of its texture, which is that rounded down
                        uv: [
                            (css[0] as f64 * scale as f64 / size[0] as f64 / w) as f32,
                            0.0,
                            0.0,
                            (css[1] as f64 * scale as f64 / size[1] as f64 / h) as f32,
                            0.0,
                            0.0,
                        ],
                        dest: [0.0, 0.0, *w as f32, *h as f32],
                    }));
                }
                Item::Image {
                    log,
                    cst,
                    place,
                    w,
                    h,
                    src,
                    fit,
                    radius,
                    fill,
                    stroke,
                    stroke_width,
                }
                | Item::Video {
                    log,
                    cst,
                    place,
                    w,
                    h,
                    src,
                    fit,
                    radius,
                    fill,
                    stroke,
                    stroke_width,
                    ..
                } => {
                    tally.items += 1;
                    if place.opacity <= 0.0 || *w <= 0.0 || *h <= 0.0 {
                        continue;
                    }
                    let transform = parent * placed(place, *w, *h);
                    let (fill, grad) = paint_of(fill.as_deref());
                    let (stroke, edge) = paint_of(stroke.as_deref());
                    let [paint, stroke_paint] =
                        out.lay([grad.as_ref(), edge.as_ref()], *w, *h, transform);
                    if matches!(item, Item::Image { .. }) && is_svg(src) {
                        let got = match &mut self.media {
                            None => Err(media::Error("no media to draw from".into())),
                            Some(m) => m.svg(src),
                        };
                        let picture = match got {
                            Ok(p) => Some(p),
                            Err(e) => {
                                out.missing.push(format!("{src}: {e}"));
                                None
                            }
                        };
                        draw_svg(
                            &mut out,
                            transform,
                            picture.as_deref(),
                            src,
                            SvgBox {
                                w: *w,
                                h: *h,
                                fit: fit.as_deref().unwrap_or("cover"),
                                radius: *radius,
                                fill,
                                stroke,
                                paint,
                                stroke_paint,
                                stroke_width: *stroke_width,
                                opacity: place.opacity.min(1.0) as f32,
                            },
                        );
                        continue;
                    }
                    // A transform at strength 0 (or switched off) leaves the layer as its Log node draws it.
                    let scene_cst = cst.as_ref().filter(|c| c.strength > 0.);
                    let mut cst = scene_cst.and_then(LayerCst::of);
                    // A configuration's target converts with the config's own program; one the project's config
                    // cannot give leaves the layer without its transform (set_project_colour refuses that config).
                    if cst.is_some()
                        && let Some(space) =
                            scene_cst.and_then(|c| c.target.strip_prefix(colour::CONFIG_SPACE))
                    {
                        let program = self.media.as_mut().and_then(|m| m.cst_target(space));
                        cst = cst.zip(program).map(|(mut c, p)| {
                            let k = p.key();
                            if !out.cst_targets.iter().any(|q| q.key() == k) {
                                out.cst_targets.push(p);
                            }
                            c.target_program = Some(k);
                            c
                        });
                    }
                    // A camera source, or a configuration's space, is decoded by the Log node from the decoder's own
                    // codes, as a preset naming it is: the file's codes are decoded once, whatever its
                    // interpretation or preset says, and the transform goes on from working light (colour.md, "A colour space transform on a layer").
                    let decoded = scene::Log {
                        preset: scene_cst.map(|c| c.source.clone()),
                        strength: 1.,
                    };
                    let log = match &mut cst {
                        Some(c) if c.reads_codes() => {
                            c.source = [0., 0.];
                            &decoded
                        }
                        _ => log,
                    };
                    let mut original = None;
                    let mut held_log = None;
                    let mut held_cst = cst;
                    let got = match (&mut self.media, item) {
                        (None, _) => Err(media::Error("no media to draw from".into())),
                        (
                            Some(m),
                            Item::Video {
                                id,
                                track,
                                still,
                                fps,
                                ..
                            },
                        ) => {
                            let hold = if track.is_empty() {
                                format!("#{id}")
                            } else {
                                track.clone()
                            };
                            let reading = if log.strength == 0. {
                                Some("original")
                            } else {
                                log.preset.as_deref()
                            };
                            let next =
                                m.layer_frame(src, id, *still, *fps, reading)
                                    .and_then(|picture| {
                                        let raw = if log.strength > 0.
                                            && log.strength < 1.
                                            && picture.colour.is_log()
                                        {
                                            Some(m.layer_frame(
                                                src,
                                                id,
                                                *still,
                                                *fps,
                                                Some("original"),
                                            )?)
                                        } else {
                                            None
                                        };
                                        Ok(HeldPicture {
                                            picture,
                                            original: raw,
                                            log: log.clone(),
                                            cst,
                                        })
                                    });
                            // Hold both readings together when either decoder is waiting.
                            let ready = match next {
                                Err(e) if e.0 == media::PENDING && m.real_time() => {
                                    self.held[0].get(&hold).cloned().ok_or(e)
                                }
                                got => got,
                            };
                            ready.map(|frame| {
                                self.held[1].insert(hold, frame.clone());
                                original = frame.original;
                                held_log = Some(frame.log);
                                held_cst = frame.cst;
                                frame.picture
                            })
                        }
                        (Some(m), _) => m.picture(src),
                    };
                    let border = if stroke.is_some() {
                        stroke_width.max(0.0)
                    } else {
                        0.0
                    };
                    let radius = radius.max(0.0).min(w / 2.0).min(h / 2.0) as f32;
                    let opacity = place.opacity.min(1.0) as f32;
                    let pic = match got {
                        Ok(p) => p,
                        Err(e) => {
                            if matches!(item, Item::Video { .. })
                                && self.media.as_ref().is_some_and(|m| m.undecoded(src, &e))
                            {
                                out.undecoded.push(format!("{src}: {e}"));
                            }
                            out.missing.push(format!("{src}: {e}"));
                            if fill.is_some() || stroke.is_some() {
                                out.ops.push(Op::Box(BoxPrim {
                                    shadows: None,
                                    paint,
                                    stroke_paint,
                                    transform,
                                    size: [*w as f32, *h as f32],
                                    radius,
                                    corners: None,
                                    border: border as f32,
                                    fill: fill.unwrap_or([0.0; 4]),
                                    stroke: stroke.unwrap_or([0.0; 4]),
                                    opacity,
                                }));
                            }
                            continue;
                        }
                    };
                    let (uv, dest) =
                        fitted(&pic, fit.as_deref().unwrap_or("cover"), *w, *h, border);
                    let log = held_log.as_ref().unwrap_or(log);
                    // a layer's own preset is resolved as a file's is (media::inputs), so a config's space reads
                    // the same in either place
                    let preset = match (&mut self.media, log.preset.as_deref()) {
                        (Some(m), Some(id)) => m.resolve_colour(id),
                        _ => None,
                    };
                    let source = preset.unwrap_or(pic.colour);
                    if let Some(m) = &self.media {
                        for k in [source.input, pic.colour.input].into_iter().flatten() {
                            if let Some(i) = m.input(k.program)
                                && !out.inputs.iter().any(|j| j.program.key() == k.program)
                            {
                                out.inputs.push(i.clone());
                            }
                        }
                    }
                    let mut register = |p: std::sync::Arc<media::Picture>| {
                        if let Some(i) = out.pictures.iter().position(|q| q.id == p.id) {
                            return i as u32;
                        }
                        out.pictures.push(p);
                        (out.pictures.len() - 1) as u32
                    };
                    let index = register(pic);
                    let log = ((source.is_log() || source.input.is_some())
                        && (log.strength < 1. || log.preset.is_some()))
                    .then(|| LayerLog {
                        source,
                        original: original.map(register).unwrap_or(index),
                        strength: log.strength as f32,
                    });
                    out.ops.push(Op::Picture(PicturePrim {
                        log,
                        cst: held_cst.filter(|c| c.strength > 0.),
                        paint,
                        stroke_paint,
                        transform,
                        size: [*w as f32, *h as f32],
                        radius,
                        border: border as f32,
                        fill: fill.unwrap_or([0.0; 4]),
                        stroke: stroke.unwrap_or([0.0; 4]),
                        opacity,
                        picture: index,
                        uv,
                        dest,
                    }));
                }
                Item::Text {
                    place,
                    text,
                    family,
                    size,
                    weight,
                    color: c,
                    align,
                    w,
                    reveal,
                    wrap,
                    letter_spacing,
                    units,
                    split,
                    typed,
                    hold,
                    caret,
                    line_height,
                    unit_mask,
                    balance,
                    hug,
                    mark,
                    marks,
                    mark_color,
                    mark_progress,
                    stretch,
                    tabular,
                    stroke,
                    stroke_width,
                    stroke_behind,
                    glyphs,
                    mark_line,
                    unit_origin_y,
                    mark_fill,
                    mark_text,
                    path,
                    path_offset,
                } => {
                    tally.items += 1;
                    let (fill, grad) = paint_of(Some(c));
                    let (stroke, edge) = paint_of(stroke.as_deref());
                    let outlined = stroke.filter(|_| *stroke_width > 0.0);
                    // a transparent text with an outline is drawn hollow
                    let Some(brush) = fill
                        .or_else(|| (outlined.is_some() || !marks.is_empty()).then_some([0.0; 4]))
                    else {
                        continue;
                    };
                    if place.opacity <= 0.0 || *reveal <= 0.0 {
                        continue;
                    }
                    let style = TextStyle {
                        text,
                        family,
                        size: *size as f32,
                        weight: *weight as f32,
                        brush,
                        gradients: [grad.as_ref(), edge.as_ref()],
                        align: align.as_deref(),
                        w: *w,
                        reveal: *reveal,
                        wrap: *wrap,
                        letter_spacing: *letter_spacing,
                        locale,
                        units,
                        words: matches!(split.as_deref(), Some("words" | "auto")),
                        cjk_alone: split.as_deref() == Some("auto"),
                        lines: split.as_deref() == Some("lines"),
                        typed: *typed,
                        hold: *hold,
                        caret: *caret as f32,
                        line_height: *line_height,
                        unit_mask: *unit_mask,
                        balance: *balance,
                        hug: *hug,
                        marks,
                        mark: mark.map(|[a, b]| {
                            (
                                a..b,
                                mark_color.as_deref().and_then(color).unwrap_or(brush),
                                *mark_progress as f32,
                            )
                        }),
                        stretch: *stretch,
                        tabular: *tabular,
                        stroke: outlined.map(|c| (c, *stroke_width)),
                        stroke_behind: *stroke_behind,
                        glyphs: glyphs.as_deref(),
                        mark_line: mark_line.unwrap_or(1.0),
                        unit_origin_y: *unit_origin_y,
                        mark_fill: *mark_fill,
                        mark_text: mark_text.as_deref().and_then(color),
                    };
                    let along = path.as_deref().map(|p| (p, *path_offset));
                    self.text(&mut out, &mut tally, parent, place, style, along);
                }
            }
        }
        // a push left open by a list that ends early still closes
        while stack.len() > 1 {
            if stack.pop().unwrap().1 {
                out.ops.push(Op::Pop);
            }
        }
        tally.segments = out.segments.len();
        self.room = (out.ops.len(), out.segments.len());
        out.short = (self.media.as_ref()).and_then(|m| m.short().map(str::to_owned));
        (out, tally)
    }

    /// A text laid out as the stage lays it out: its layout, box width and height, and alignment.
    fn lay_out(
        &mut self,
        s: &TextStyle,
        text: &str,
        unit_of: &[Option<usize>],
    ) -> (parley::Layout<Rgba>, f64, f64, Alignment) {
        let mut b = self.layout.ranged_builder(&mut self.fonts, text, 1.0, true);
        b.push_default(StyleProperty::FontFamily(FontFamily::Source(
            s.family.into(),
        )));
        b.push_default(StyleProperty::FontSize(s.size));
        b.push_default(StyleProperty::FontWeight(FontWeight::new(s.weight)));
        b.push_default(StyleProperty::LineHeight(LineHeight::FontSizeRelative(
            s.line_height.unwrap_or(1.15) as f32,
        )));
        // the stage's .layer.text: -0.01em unless the element sets its own (em)
        b.push_default(StyleProperty::LetterSpacing(
            s.letter_spacing.unwrap_or(-0.01) as f32 * s.size,
        ));
        b.push_default(StyleProperty::Brush(s.brush));
        if let Some(p) = s.stretch {
            b.push_default(StyleProperty::FontWidth(
                parley::FontWidth::from_percentage(p as f32),
            ));
        }
        if s.tabular {
            b.push_default(StyleProperty::FontFeatures(parley::FontFeatures::Source(
                "\"tnum\" 1".into(),
            )));
        }
        if let Some(lang) = s.locale.and_then(|l| parley::Language::parse(l).ok()) {
            // which face a character falls back to, and its forms (简体, 繁體, 日本語), follow the project's language
            b.push_default(StyleProperty::Locale(Some(lang)));
        }
        if !s.wrap {
            b.push_default(StyleProperty::TextWrapMode(TextWrapMode::NoWrap));
        }
        // a weight wave: each unit laid out at its own weight, as a span of its own is in the browser
        let mut i = 0;
        while i < text.len() {
            let w = unit_of
                .get(i)
                .copied()
                .flatten()
                .and_then(|u| s.units.get(u)?.weight);
            let start = i;
            i += text[i..].chars().next().map_or(1, char::len_utf8);
            if let Some(w) = w {
                while i < text.len() && unit_of[i].and_then(|u| s.units.get(u)?.weight) == Some(w) {
                    i += text[i..].chars().next().map_or(1, char::len_utf8);
                }
                b.push(
                    StyleProperty::FontWeight(FontWeight::new(w as f32)),
                    start..i,
                );
            }
        }
        let mut layout = b.build(text);
        layout.break_all_lines(if s.wrap { s.w.map(|w| w as f32) } else { None });
        unfaced(&layout, text, &mut self.no_glyph);
        let alignment = match s.align {
            Some("left") | Some("start") => Alignment::Left,
            Some("right") | Some("end") => Alignment::Right,
            _ => Alignment::Center,
        };
        // a text with a width is a box of that width with its lines aligned in it; one without is as wide as its
        // longest line
        // hugging: as wide as its longest line (laid out at `w`), never wider
        let box_w = match s.w {
            Some(w) if s.hug => w.min(layout.width() as f64),
            Some(w) => w,
            None => layout.width() as f64,
        };
        layout.set_alignment(alignment, AlignmentOptions::default());
        // balanced: the narrowest width that keeps as many lines (its box stays as wide)
        let mut wrap_w = box_w as f32;
        if s.balance && s.wrap && layout.len() > 1 {
            let n = layout.len();
            let (mut lo, mut hi) = (wrap_w / n as f32, wrap_w);
            for _ in 0..14 {
                let mid = (lo + hi) / 2.0;
                layout.break_all_lines(Some(mid));
                if layout.len() > n {
                    lo = mid;
                } else {
                    hi = mid;
                }
            }
            wrap_w = hi.ceil().min(box_w as f32);
        }
        layout.break_all_lines(Some(if s.wrap { wrap_w } else { f32::MAX }));
        let box_h = layout.height() as f64;
        (layout, box_w, box_h, alignment)
    }

    /// A text's size as [`Painter::paint`] would lay it out: what a `<Row>` and `size()` place by
    /// ([`crate::format::Comp::frame_lay`]). Zero for anything else.
    pub fn measure(&mut self, item: &Item, locale: Option<&str>) -> [f64; 2] {
        let [w, h, ..] = self.laid(item, None, locale);
        [w, h]
    }

    /// As [`Painter::measure`] ([w, h, 0, 0]), or with a run of the text (bytes from, to): its box on the line it
    /// starts on, [x, y, w, h] from the text box's top left, as a browser gives an inline span's `offsetLeft` …
    /// (`spanOf("line", …)`). Zero when the run is not in it.
    pub fn laid(
        &mut self,
        item: &Item,
        span: Option<[usize; 2]>,
        locale: Option<&str>,
    ) -> [f64; 4] {
        let Item::Text {
            text,
            family,
            size,
            weight,
            align,
            w,
            reveal,
            wrap,
            letter_spacing,
            units,
            split,
            typed,
            hold,
            line_height,
            balance,
            hug,
            stretch,
            tabular,
            ..
        } = item
        else {
            return [0.0; 4];
        };
        let s = TextStyle {
            text,
            family,
            size: *size as f32,
            weight: *weight as f32,
            brush: [0.0; 4],
            gradients: [None; 2],
            align: align.as_deref(),
            w: *w,
            reveal: *reveal,
            wrap: *wrap,
            letter_spacing: *letter_spacing,
            locale,
            units,
            words: matches!(split.as_deref(), Some("words" | "auto")),
            cjk_alone: split.as_deref() == Some("auto"),
            lines: split.as_deref() == Some("lines"),
            typed: *typed,
            hold: *hold,
            caret: 0.0,
            line_height: *line_height,
            unit_mask: false,
            balance: *balance,
            hug: *hug,
            marks: &[],
            mark: None,
            stretch: *stretch,
            tabular: *tabular,
            stroke: None,
            stroke_behind: false,
            glyphs: None,
            mark_line: 1.0,
            unit_origin_y: None,
            mark_fill: false,
            mark_text: None,
        };
        let shown = match typed.map(|n| n.max(0.0)) {
            Some(n) if !hold => {
                &text[..text
                    .char_indices()
                    .nth(n.ceil() as usize)
                    .map_or(text.len(), |(i, _)| i)]
            }
            _ => text.as_str(),
        };
        let Some([a, b]) = span else {
            let key = size_key(&s, shown);
            let [w, h] = match self.sizes.get(&key) {
                Some(size) => *size,
                None => {
                    let (_, w, h, _) = self.lay_out(&s, shown, &[]);
                    if self.sizes.len() >= SIZES {
                        self.sizes.clear();
                    }
                    self.sizes.insert(key, [w, h]);
                    [w, h]
                }
            };
            return [w * reveal, h, 0.0, 0.0];
        };
        let (layout, box_w, _, alignment) = self.lay_out(&s, text, &[]);
        let range = a..b.max(a + 1);
        for line in layout.lines() {
            let lw = (line.metrics().advance - line.metrics().hanging_advance) as f64;
            let first = line.items().find_map(|i| match i {
                PositionedLayoutItem::GlyphRun(g) => Some(g.offset() as f64),
                _ => None,
            });
            let dx = match alignment {
                Alignment::Left => 0.0,
                Alignment::Right => box_w - lw,
                _ => (box_w - lw) / 2.0,
            } - first.unwrap_or(0.0);
            let (mut x0, mut x1, mut foot, mut head) = (f64::MAX, f64::MIN, 0.0f64, f64::MAX);
            let mut seen = None;
            for item in line.items() {
                let PositionedLayoutItem::GlyphRun(run) = item else {
                    continue;
                };
                // a run split where its style changes (a unit's own look) is walked once, from its first part
                if seen.replace(run.run().index()) == Some(run.run().index()) {
                    continue;
                }
                let r = run.run();
                let mut x = run.offset() as f64 + dx;
                for c in r.visual_clusters() {
                    let adv = c.advance() as f64;
                    if range.contains(&c.text_range().start) {
                        x0 = x0.min(x);
                        x1 = x1.max(x + adv);
                        foot = foot.max(run.baseline() as f64 + r.font_metrics().descent as f64);
                        head = head.min(run.baseline() as f64 - r.font_metrics().ascent as f64);
                    }
                    x += adv;
                }
            }
            if x1 > x0 {
                return [x0, head, x1 - x0, foot - head];
            }
        }
        [0.0; 4]
    }

    /// A text's glyphs as one outline, laid out as it is drawn and centred on its place (a text is placed by its box's
    /// centre): what an `<Outline>` of it is, for path operations. Each glyph's contours are subpaths in reading order.
    pub fn text_outline(&mut self, item: &Item, locale: Option<&str>) -> BezPath {
        let Item::Text {
            text,
            family,
            size,
            weight,
            align,
            w,
            wrap,
            letter_spacing,
            line_height,
            balance,
            hug,
            stretch,
            tabular,
            path,
            path_offset,
            ..
        } = item
        else {
            return BezPath::new();
        };
        let s = TextStyle {
            text,
            family,
            size: *size as f32,
            weight: *weight as f32,
            brush: [0.0; 4],
            gradients: [None; 2],
            align: align.as_deref(),
            w: *w,
            reveal: 1.0,
            wrap: *wrap,
            letter_spacing: *letter_spacing,
            locale,
            units: &[],
            words: false,
            cjk_alone: false,
            lines: false,
            typed: None,
            hold: false,
            caret: 0.0,
            line_height: *line_height,
            unit_mask: false,
            balance: *balance,
            hug: *hug,
            marks: &[],
            mark: None,
            stretch: *stretch,
            tabular: *tabular,
            stroke: None,
            stroke_behind: false,
            glyphs: None,
            mark_line: 1.0,
            unit_origin_y: None,
            mark_fill: false,
            mark_text: None,
        };
        let (layout, box_w, box_h, alignment) = self.lay_out(&s, text, &[]);
        let along = path
            .as_deref()
            .map(|p| Along::new(p, *path_offset, alignment, box_w, &layout));
        let mut out = BezPath::new();
        for line in layout.lines() {
            let lw = (line.metrics().advance - line.metrics().hanging_advance) as f64;
            let first = line.items().find_map(|i| match i {
                PositionedLayoutItem::GlyphRun(g) => Some(g.offset() as f64),
                _ => None,
            });
            let dx = match alignment {
                Alignment::Left => 0.0,
                Alignment::Right => box_w - lw,
                _ => (box_w - lw) / 2.0,
            } - first.unwrap_or(0.0)
                - box_w / 2.0;
            for item in line.items() {
                let PositionedLayoutItem::GlyphRun(run) = item else {
                    continue;
                };
                let r = run.run();
                let font = r.font();
                let coords: Vec<i16> = r.normalized_coords().iter().map(|c| c.to_bits()).collect();
                for g in run.positioned_glyphs() {
                    let key = GlyphKey {
                        font: font.data.id(),
                        index: font.index,
                        glyph: g.id,
                        size: r.font_size().to_bits(),
                        coords: coords.clone(),
                    };
                    let glyph = self
                        .outlines
                        .entry(key)
                        .or_insert_with(|| {
                            Arc::new(outline(
                                font.data.as_ref(),
                                font.index,
                                g.id,
                                r.font_size(),
                                &coords,
                            ))
                        })
                        .clone();
                    let at = match &along {
                        Some(a) => {
                            let adv = g.advance as f64;
                            match a.at(g.x as f64 + dx + box_w / 2.0 + adv / 2.0, adv, g.y as f64) {
                                Some(k) => k,
                                None => continue,
                            }
                        }
                        None => Affine::translate((g.x as f64 + dx, g.y as f64 - box_h / 2.0)),
                    };
                    out.extend(at * &*glyph);
                }
            }
        }
        out
    }

    /// Lays out a text as the stage's `.layer.text` lays it out and adds each glyph as a filled outline.
    fn text(
        &mut self,
        out: &mut Prims,
        tally: &mut Tally,
        parent: Affine,
        place: &Place,
        s: TextStyle,
        along: Option<(&BezPath, scene::PathOffset)>,
    ) {
        // typed out: the characters not yet typed take no room (unless held), so a centred line grows from its centre
        let typed = s.typed.map(|n| n.max(0.0));
        let text = match typed {
            Some(n) if !s.hold => {
                let k = n.ceil() as usize;
                &s.text[..s
                    .text
                    .char_indices()
                    .nth(k)
                    .map_or(s.text.len(), |(i, _)| i)]
            }
            _ => s.text,
        };
        // each byte's character index, for a typed text
        let char_at: Vec<usize> = if typed.is_some() {
            let mut v = vec![0; text.len() + 1];
            for (ci, (i, ch)) in text.char_indices().enumerate() {
                v[i..i + ch.len_utf8()].fill(ci);
            }
            v
        } else {
            vec![]
        };
        // where the caret goes: after the last glyph shown (its right edge and baseline, in the text's space)
        let mut caret_at: Option<(f64, f64)> = None;
        // quantized as Blink lays out: the strut's ascent and descent (the first available font's, not a fallback's)
        // rounded to whole pixels and the half leading above the baseline floored, so every run sits on the baseline
        // the browser's does
        // a split text: which unit each byte of it belongs to (none for white space)
        let unit_of: Vec<Option<usize>> = if s.units.is_empty() {
            vec![]
        } else if s.lines {
            // each laid-out line a unit: known once the text is laid out as a whole
            let (layout, ..) = self.lay_out(&s, text, &[]);
            let mut out = vec![None; text.len() + 1];
            for (n, line) in layout.lines().enumerate() {
                let r = line.text_range();
                for (i, ch) in text[r.clone()].char_indices() {
                    if !ch.is_whitespace() {
                        let at = r.start + i;
                        out[at..at + ch.len_utf8()].fill(Some(n));
                    }
                }
            }
            out
        } else {
            let mut out = vec![None; text.len() + 1];
            let (mut n, mut in_word) = (0usize, false);
            for (i, ch) in text.char_indices() {
                if ch.is_whitespace() {
                    if in_word {
                        n += 1;
                    }
                    in_word = false;
                    continue;
                }
                if s.cjk_alone && format::is_cjk(ch) {
                    if in_word {
                        n += 1;
                    }
                    in_word = false;
                    out[i..i + ch.len_utf8()].fill(Some(n));
                    n += 1;
                } else if s.words {
                    in_word = true;
                    out[i..i + ch.len_utf8()].fill(Some(n));
                } else {
                    out[i..i + ch.len_utf8()].fill(Some(n));
                    n += 1;
                }
            }
            out
        };
        let (layout, box_w, box_h, alignment) = self.lay_out(&s, text, &unit_of);
        // Centre the visible slice in its slot. Keep glyphs and paints in the full line's coordinates.
        let shown = box_w * s.reveal;
        let m = parent * placed(place, shown, box_h);
        if s.reveal < 1.0 {
            if shown <= 0.0 || m.determinant() == 0.0 {
                return;
            }
            // Only cut horizontally. A short line height can leave ascenders outside the line box.
            let frame = Rect::new(0., 0., out.width as f64, out.height as f64);
            let band = m.inverse().transform_rect_bbox(frame.inflate(1., 1.));
            out.ops.push(Op::Push {
                opacity: 1.0,
                clip: Some((
                    m * Affine::translate((0., band.y0)),
                    [shown as f32, band.height() as f32],
                    [0.0; 4],
                )),
                grade: None,
                blend: scene::LayerBlend::Normal,
                blend_space: None,
                mask: None,
                streak: None,
                blur: 0.0,
                warp: None,
                filter: None,
                displace: [0.0; 2],
                cached: None,
            });
        }
        // One paint space for the whole text, across glyphs and lines.
        let [paint, stroke_paint] = out.lay(s.gradients, box_w, box_h, m);
        let along = along.map(|(path, offset)| Along::new(path, offset, alignment, box_w, &layout));
        // the blur of the layer the glyphs are going into now (0: none open)
        let mut soft = 0.0f32;
        // an outline behind the words: every glyph's outline goes down first and the glyphs themselves wait here, so
        // none covers its neighbour. Faded, the two fade as one picture, or the outline would show through
        let behind = s.stroke_behind && s.stroke.is_some();
        let mut faces: Vec<Op> = vec![];
        let faded = behind && s.mark.is_none() && place.opacity < 1.0;
        if faded {
            out.ops.push(Op::Push {
                opacity: place.opacity as f32,
                clip: None,
                grade: None,
                blend: scene::LayerBlend::Normal,
                blend_space: None,
                mask: None,
                streak: None,
                blur: 0.0,
                warp: None,
                filter: None,
                displace: [0.0; 2],
                cached: None,
            });
        }
        for line in layout.lines() {
            // the white space a wrapped line ends with hangs past it, as CSS lets it: not aligned with the line
            let lw = (line.metrics().advance - line.metrics().hanging_advance) as f64;
            let first = line.items().find_map(|i| match i {
                PositionedLayoutItem::GlyphRun(g) => Some(g.offset() as f64),
                _ => None,
            });
            let dx = match alignment {
                Alignment::Left => 0.0,
                Alignment::Right => box_w - lw,
                _ => (box_w - lw) / 2.0,
            } - first.unwrap_or(0.0);
            // the marked run's underline on this line: under its glyphs, from its start for its share of the run
            if let Some((range, mark, k)) = &s.mark
                && *k > 0.0
                && s.mark_line > 0.0
                && along.is_none()
            {
                let (mut x0, mut x1, mut foot, mut head) = (f64::MAX, f64::MIN, 0.0f64, f64::MAX);
                let mut seen = None;
                for item in line.items() {
                    let PositionedLayoutItem::GlyphRun(run) = item else {
                        continue;
                    };
                    if seen.replace(run.run().index()) == Some(run.run().index()) {
                        continue;
                    }
                    let r = run.run();
                    let mut x = run.offset() as f64 + dx;
                    for c in r.visual_clusters() {
                        let adv = c.advance() as f64;
                        if range.contains(&c.text_range().start) {
                            x0 = x0.min(x);
                            x1 = x1.max(x + adv);
                            foot =
                                foot.max(run.baseline() as f64 + r.font_metrics().descent as f64);
                            head = head.min(run.baseline() as f64 - r.font_metrics().ascent as f64);
                        }
                        x += adv;
                    }
                }
                if x1 > x0 && s.mark_fill {
                    // the box of an inline span's background: its content area, padded 0.06em at each end
                    let em = s.size as f64;
                    let (x0, x1) = (x0 - 0.06 * em, x1 + 0.06 * em);
                    let bar = kurbo::Rect::new(x0, head, x0 + (x1 - x0) * *k as f64, foot);
                    path_prim(
                        out,
                        [None; 2],
                        m,
                        &kurbo::Shape::to_path(&bar, 0.1),
                        Some(*mark),
                        None,
                        0.0,
                        place.opacity.min(1.0) as f32,
                    );
                } else if x1 > x0 {
                    let em = s.size as f64;
                    let bottom = foot + 0.04 * em;
                    let bar = kurbo::Rect::new(
                        x0,
                        bottom - 0.09 * em * s.mark_line,
                        x0 + (x1 - x0) * *k as f64,
                        bottom,
                    );
                    path_prim(
                        out,
                        [None; 2],
                        m,
                        &kurbo::Shape::to_path(&bar, 0.1),
                        Some(*mark),
                        None,
                        0.0,
                        place.opacity.min(1.0) as f32,
                    );
                }
            }
            // each unit's extent along this line, so a unit scales and turns about its own middle (a word as one
            // inline-block, as the stage's spans are)
            let mut spans: HashMap<usize, (f64, f64)> = HashMap::new();
            if !unit_of.is_empty() {
                let mut seen = None;
                for item in line.items() {
                    let PositionedLayoutItem::GlyphRun(run) = item else {
                        continue;
                    };
                    if seen.replace(run.run().index()) == Some(run.run().index()) {
                        continue;
                    }
                    let mut x = run.offset() as f64;
                    for c in run.run().visual_clusters() {
                        let adv = c.advance() as f64;
                        if let Some(u) = unit_of.get(c.text_range().start).copied().flatten() {
                            let e = spans.entry(u).or_insert((f64::MAX, f64::MIN));
                            *e = (e.0.min(x), e.1.max(x + adv));
                        }
                        x += adv;
                    }
                }
            }
            // where each glyph run starts among its shaped run's glyphs: a run splits where its style changes
            let (mut seen, mut before) = (None, 0usize);
            for item in line.items() {
                let PositionedLayoutItem::GlyphRun(run) = item else {
                    continue;
                };
                let r = run.run();
                let count = run.glyphs().count();
                let base = if seen == Some(r.index()) { before } else { 0 };
                seen = Some(r.index());
                before = base + count;
                let font = r.font();
                let coords: Vec<i16> = r.normalized_coords().iter().map(|c| c.to_bits()).collect();
                let run_brush = run.style().brush;
                // each glyph's place in the text, for a split text's units
                let starts: Vec<(usize, f32)> = if unit_of.is_empty()
                    && char_at.is_empty()
                    && s.mark.is_none()
                    && s.marks.is_empty()
                {
                    vec![]
                } else {
                    r.visual_clusters()
                        .flat_map(|c| {
                            let (at, adv) = (c.text_range().start, c.advance());
                            c.glyphs().map(move |_| (at, adv))
                        })
                        .collect()
                };
                for (gi, g) in run.positioned_glyphs().enumerate() {
                    let gi = base + gi;
                    tally.glyphs += 1;
                    // a unit shown as another character (a decode's scramble): it, centred in this one's advance
                    let mut swap_dx = 0.0;
                    let mut gid = g.id;
                    if let Some(&(byte, adv)) = starts.get(gi)
                        && let Some(k) = unit_of
                            .get(byte)
                            .copied()
                            .flatten()
                            .and_then(|u| s.units.get(u)?.glyph)
                    {
                        if k <= -2 {
                            continue;
                        }
                        let pick = s.glyphs.filter(|_| k >= 0).and_then(|gs| {
                            let n = gs.chars().count();
                            gs.chars().nth(k as usize % n.max(1))
                        });
                        if let Some(c) = pick {
                            let Some((other, other_adv)) =
                                glyph_of(font.data.as_ref(), font.index, c, r.font_size(), &coords)
                            else {
                                continue;
                            };
                            gid = other;
                            swap_dx = (adv - other_adv) as f64 / 2.0;
                        }
                    }
                    let key = GlyphKey {
                        font: font.data.id(),
                        index: font.index,
                        glyph: gid,
                        size: r.font_size().to_bits(),
                        coords: coords.clone(),
                    };
                    let outline = self
                        .outlines
                        .entry(key.clone())
                        .or_insert_with(|| {
                            Arc::new(outline(
                                font.data.as_ref(),
                                font.index,
                                gid,
                                r.font_size(),
                                &coords,
                            ))
                        })
                        .clone();
                    let colour = self
                        .colours
                        .entry(key)
                        .or_insert_with(|| {
                            if let Some(c) = colr::colour_glyph(
                                font.data.as_ref(),
                                font.index,
                                gid,
                                r.font_size(),
                                &coords,
                            ) {
                                GlyphPaint::Layers(Arc::new(c))
                            } else if gid != 0
                                && outline.elements().is_empty()
                                && let Some(format) =
                                    fonts::unsupported_colour(font.data.as_ref(), font.index, gid)
                            {
                                GlyphPaint::Unsupported(format)
                            } else {
                                GlyphPaint::Outline
                            }
                        })
                        .clone();
                    if outline.elements().is_empty() && matches!(colour, GlyphPaint::Outline) {
                        continue;
                    }
                    let mut at = match &along {
                        Some(a) => {
                            let adv = g.advance as f64;
                            let Some(k) = a.at(g.x as f64 + dx + adv / 2.0, adv, g.y as f64) else {
                                continue;
                            };
                            parent * k * Affine::translate((swap_dx, 0.0))
                        }
                        None => m * Affine::translate((g.x as f64 + dx + swap_dx, g.y as f64)),
                    };
                    let mut opacity = if faded { 1.0 } else { place.opacity.min(1.0) };
                    if let (Some(n), Some(&(byte, _))) = (typed, starts.get(gi)) {
                        let ci = char_at.get(byte).copied().unwrap_or(0) as f64;
                        if ci >= n.ceil() {
                            continue;
                        }
                        // the one typing in fades up from 15%, as the stage draws it
                        let a = (n - ci).clamp(0.0, 1.0);
                        opacity *= if a < 1.0 { a.max(0.15) } else { 1.0 };
                        let right = g.x as f64 + dx + g.advance as f64;
                        if caret_at.is_none_or(|(x, y)| (g.y as f64) > y || right > x) {
                            caret_at = Some((right, g.y as f64));
                        }
                    }
                    let mut blur = 0.0f32;
                    let mut masked = false;
                    let mut turn: Option<(f64, f64, f64)> = None;
                    if let Some(&(byte, adv)) = starts.get(gi)
                        && let Some(u) = unit_of.get(byte).copied().flatten()
                        && let Some(look) = s.units.get(u)
                    {
                        // scaled about the middle of its advance, half way up the em box (or at its origin down the
                        // line's box)
                        let cy = match s.unit_origin_y {
                            Some(o) => {
                                let lm = line.metrics();
                                let (top, foot) =
                                    (lm.block_min_coord as f64, lm.block_max_coord as f64);
                                top + o * (foot - top) - g.y as f64
                            }
                            None => -(s.size as f64) * 0.35,
                        };
                        let cx = match spans.get(&u) {
                            Some(&(x0, x1)) => (x0 + x1) / 2.0 - g.x as f64,
                            None => adv as f64 / 2.0,
                        };
                        if let Some(deg) = look.rotate_x.filter(|d| d.abs() > 1e-6) {
                            turn = Some((cx, cy, deg.to_radians()));
                        }
                        at = at
                            * Affine::translate((cx, cy + look.dy))
                            * Affine::scale(look.scale)
                            * Affine::translate((-cx, -cy));
                        opacity *= look.opacity.clamp(0.0, 1.0);
                        masked = s.unit_mask;
                        let k = m.as_coeffs();
                        blur = (look.blur * (k[0] * k[3] - k[1] * k[2]).abs().sqrt()) as f32;
                        blur = if blur >= 0.25 { blur.min(200.0) } else { 0.0 };
                    }
                    if opacity <= 0.0 {
                        continue;
                    }
                    if let GlyphPaint::Unsupported(format) = colour {
                        let note = format!(
                            "unsupported {format} glyph {gid} in {}. Use a COLR or outline font.",
                            s.family
                        );
                        if !self.unsupported_glyphs.contains(&note) {
                            self.unsupported_glyphs.push(note.clone());
                            out.missing.push(note);
                        }
                        continue;
                    }
                    // glyphs in a row as soft as one another share one blurred layer
                    if blur != soft {
                        out.ops.append(&mut faces);
                        if soft > 0.0 {
                            out.ops.push(Op::Pop);
                        }
                        if blur > 0.0 {
                            out.ops.push(Op::Push {
                                opacity: 1.0,
                                clip: None,
                                grade: None,
                                blend: scene::LayerBlend::Normal,
                                blend_space: None,
                                mask: None,
                                streak: None,
                                blur,
                                warp: None,
                                filter: None,
                                displace: [0.0; 2],
                                cached: None,
                            });
                        }
                        soft = blur;
                    }
                    // a marked glyph turns to the mark's colour as its underline runs (color-mix in sRGB)
                    let marked = starts
                        .get(gi)
                        .and_then(|(byte, _)| s.marks.iter().find(|m| m.range.contains(byte)));
                    let (brush, glyph_paint) = match (marked, &s.mark, starts.get(gi)) {
                        (Some(mark), ..) => (mark.color, None),
                        (_, Some((range, _, k)), Some(&(byte, _)))
                            if range.contains(&byte) && s.mark_fill =>
                        {
                            match s.mark_text {
                                Some(c) if *k > 0.5 => (c, None),
                                _ => (run_brush, paint),
                            }
                        }
                        (_, Some((range, c, k)), Some(&(byte, _)))
                            if range.contains(&byte) && *k > 0.0 =>
                        {
                            (
                                std::array::from_fn(|i| run_brush[i] + (c[i] - run_brush[i]) * k),
                                None,
                            )
                        }
                        _ => (run_brush, paint),
                    };
                    // an emoji: its layers, each a glyph outline in its own colour or gradient (colr.rs)
                    if let GlyphPaint::Layers(c) = &colour {
                        // its layers overlap: faded, they fade as one picture
                        let fills = c.layers().count();
                        let layer = opacity < 1.0 && (fills > 1 || fills < c.steps.len());
                        if layer {
                            out.ops.push(Op::Push {
                                opacity: opacity as f32,
                                clip: None,
                                grade: None,
                                blend: scene::LayerBlend::Normal,
                                blend_space: None,
                                mask: None,
                                streak: None,
                                blur: 0.0,
                                warp: None,
                                filter: None,
                                displace: [0.0; 2],
                                cached: None,
                            });
                        }
                        let alpha = if layer { 1.0 } else { opacity as f32 };
                        for a in &c.approximated {
                            let a = format!("emoji: {a}");
                            if !out.missing.contains(&a) {
                                out.missing.push(a);
                            }
                        }
                        for step in &c.steps {
                            let l = match step {
                                colr::Step::Fill(l) => l,
                                colr::Step::Push { blend, mask } => {
                                    out.ops.push(Op::Push {
                                        opacity: 1.0,
                                        clip: None,
                                        grade: None,
                                        blend: *blend,
                                        blend_space: None,
                                        mask: *mask,
                                        streak: None,
                                        blur: 0.0,
                                        warp: None,
                                        filter: None,
                                        displace: [0.0; 2],
                                        cached: None,
                                    });
                                    continue;
                                }
                                colr::Step::MaskEnd => {
                                    out.ops.push(Op::MaskEnd);
                                    continue;
                                }
                                colr::Step::Pop => {
                                    out.ops.push(Op::Pop);
                                    continue;
                                }
                            };
                            let (fill_color, paint) = match &l.fill {
                                colr::Fill::Colour(c) => (*c, None),
                                colr::Fill::Text(a) => (brush.map(|v| v * a), None),
                                colr::Fill::Gradient(g) => {
                                    out.gradients.push(paint::Laid {
                                        from_px: g.from_px * at.inverse(),
                                        ..g.clone()
                                    });
                                    ([0.0, 0.0, 0.0, 1.0], Some(out.gradients.len() as u32 - 1))
                                }
                            };
                            let f = flatten(&(at * l.path.clone()), &mut out.segments);
                            if f.1 == 0 {
                                continue;
                            }
                            out.ops.push(Op::Path(PathPrim {
                                paint,
                                stroke_paint: None,
                                bounds: bounds_of(&out.segments, &[f]),
                                fill: f,
                                stroke: (0, 0),
                                fill_color,
                                stroke_color: [0.0; 4],
                                opacity: alpha,
                                text: false,
                                matrix: IDENTITY,
                            }));
                        }
                        if layer {
                            out.ops.push(Op::Pop);
                        }
                        continue;
                    }
                    let hollow = brush[3] <= 0.0;
                    // a unit turned in depth: its outline seen through perspective(6em) from in front of its origin
                    let outline = match turn {
                        Some((cx, cy, a)) => {
                            Arc::new(turned(&outline, cx, cy, a, 6.0 * s.size as f64))
                        }
                        None => outline,
                    };
                    let mut f = if hollow {
                        (0, 0)
                    } else {
                        flatten(&(at * (*outline).clone()), &mut out.segments)
                    };
                    // its outline, centred on the glyph's edges as -webkit-text-stroke draws it
                    let mut sk = match s.stroke {
                        Some((_, width)) => {
                            let style = Stroke::new(width)
                                .with_join(kurbo::Join::Miter)
                                .with_miter_limit(4.0);
                            let edge =
                                kurbo::stroke(outline.iter(), &style, &Default::default(), 0.05);
                            flatten(&(at * edge), &mut out.segments)
                        }
                        None => (0, 0),
                    };
                    if masked {
                        // the stage's `.m`: the line's box, padded 0.06em above and 0.14em below
                        let em = s.size as f64;
                        let lm = line.metrics();
                        let (top, bottom) = (
                            lm.block_min_coord as f64 - 0.06 * em,
                            lm.block_max_coord as f64 + 0.14 * em,
                        );
                        if f.1 > 0 {
                            f = clip_band(&mut out.segments, f, m, top, bottom);
                        }
                        if sk.1 > 0 {
                            sk = clip_band(&mut out.segments, sk, m, top, bottom);
                        }
                        if f.1 == 0 && sk.1 == 0 {
                            continue;
                        }
                    }
                    if f.1 == 0 && sk.1 == 0 {
                        continue;
                    }
                    let glyph = PathPrim {
                        paint: glyph_paint,
                        stroke_paint,
                        bounds: bounds_of(&out.segments, &[f, sk]),
                        fill: f,
                        stroke: sk,
                        fill_color: brush,
                        stroke_color: s.stroke.map_or([0.0; 4], |(c, _)| c),
                        opacity: opacity as f32,
                        text: true,
                        matrix: IDENTITY,
                    };
                    if behind && f.1 > 0 && sk.1 > 0 {
                        faces.push(Op::Path(PathPrim {
                            stroke: (0, 0),
                            bounds: bounds_of(&out.segments, &[f]),
                            ..glyph.clone()
                        }));
                        out.ops.push(Op::Path(PathPrim {
                            fill: (0, 0),
                            ..glyph
                        }));
                    } else {
                        out.ops.push(Op::Path(glyph));
                    }
                }
            }
        }
        out.ops.append(&mut faces);
        if soft > 0.0 {
            out.ops.push(Op::Pop);
        }
        if faded {
            out.ops.push(Op::Pop);
        }
        // the caret (the stage's .caret): 0.07em wide and 1em tall, 0.04em after the text, its foot 0.12em under the
        // baseline, in the text's colour
        if typed.is_some() && s.caret > 0.0 {
            let em = s.size as f64;
            let (x, y) = caret_at.unwrap_or_else(|| {
                let x = match alignment {
                    Alignment::Left => 0.0,
                    Alignment::Right => box_w,
                    _ => box_w / 2.0,
                };
                let base = layout
                    .lines()
                    .next()
                    .map_or(em * 0.9, |l| l.metrics().baseline as f64);
                (x, base)
            });
            let bar = kurbo::Rect::new(
                x + 0.04 * em,
                y + 0.12 * em - em,
                x + 0.11 * em,
                y + 0.12 * em,
            );
            path_prim(
                out,
                [paint, None],
                m,
                &kurbo::Shape::to_path(&bar, 0.1),
                Some(s.brush),
                None,
                0.0,
                (place.opacity.min(1.0) as f32) * s.caret,
            );
        }
        if s.reveal < 1.0 {
            out.ops.push(Op::Pop);
        }
    }
}

/// A paint: a colour, or a gradient (with its stops' average standing in as the colour).
fn paint_of(css: Option<&str>) -> (Option<Rgba>, Option<paint::Gradient>) {
    match css {
        Some(c) if paint::Gradient::is_gradient(c) => match paint::Gradient::parse(c) {
            Ok(g) => (Some(g.average()), Some(g)),
            Err(_) => (None, None),
        },
        Some(c) => (color(c), None),
        None => (None, None),
    }
}

impl Prims {
    /// Fill and stroke share the box, but each has its own gradient.
    fn lay(
        &mut self,
        gradients: [Option<&paint::Gradient>; 2],
        w: f64,
        h: f64,
        to_px: Affine,
    ) -> [Option<u32>; 2] {
        gradients.map(|g| {
            self.gradients.push(g?.lay(w, h, to_px));
            Some(self.gradients.len() as u32 - 1)
        })
    }
}

fn mul3(a: &[f64; 9], b: &[f64; 9]) -> [f64; 9] {
    let mut o = [0.0; 9];
    for r in 0..3 {
        for c in 0..3 {
            o[r * 3 + c] = (0..3).map(|k| a[r * 3 + k] * b[k * 3 + c]).sum();
        }
    }
    o
}

/// The inverse of a 3 × 3 map (None when it has none).
pub fn inv3(m: &[f64; 9]) -> Option<[f64; 9]> {
    let [a, b, c, d, e, f, g, h, i] = *m;
    let (ca, cb, cc) = (e * i - f * h, f * g - d * i, d * h - e * g);
    let det = a * ca + b * cb + c * cc;
    if det.abs() < 1e-12 {
        return None;
    }
    let k = 1.0 / det;
    Some([
        ca * k,
        (c * h - b * i) * k,
        (b * f - c * e) * k,
        cb * k,
        (a * i - c * g) * k,
        (c * d - a * f) * k,
        cc * k,
        (b * g - a * h) * k,
        (a * e - b * d) * k,
    ])
}

fn is_svg(src: &str) -> bool {
    let s = src.split(['?', '#']).next().unwrap_or(src);
    s.len() > 4 && s[s.len() - 4..].eq_ignore_ascii_case(".svg")
}

/// The box an SVG picture is drawn into, as an `<Image>` gives it.
struct SvgBox<'a> {
    w: f64,
    h: f64,
    fit: &'a str,
    paint: Option<u32>,
    stroke_paint: Option<u32>,
    radius: f64,
    fill: Option<Rgba>,
    stroke: Option<Rgba>,
    stroke_width: f64,
    opacity: f32,
}

/// An SVG picture as vectors: the box's fill, the shapes fitted inside its border as `object-fit` fits them (clipped
/// to the box when they overflow it or it is rounded), then the border. Several shapes fading together are laid down
/// as one layer, so where they overlap they fade as one picture does.
fn draw_svg(out: &mut Prims, m: Affine, svg: Option<&svg::Svg>, src: &str, b: SvgBox) {
    let border = if b.stroke.is_some() {
        b.stroke_width.max(0.0)
    } else {
        0.0
    };
    let radius = b.radius.max(0.0).min(b.w / 2.0).min(b.h / 2.0);
    let size = [b.w as f32, b.h as f32];
    if let Some(fill) = b.fill {
        out.ops.push(Op::Box(BoxPrim {
            shadows: None,
            paint: b.paint,
            stroke_paint: None,
            transform: m,
            size,
            radius: radius as f32,
            corners: None,
            border: 0.0,
            fill,
            stroke: [0.0; 4],
            opacity: b.opacity,
        }));
    }
    if let Some(svg) = svg.filter(|s| !s.shapes.is_empty()) {
        for a in &svg.approximated {
            out.missing.push(format!("{src}: {a}"));
        }
        let (sw, sh) = (svg.size.0.max(1e-6), svg.size.1.max(1e-6));
        let (cw, ch) = ((b.w - 2.0 * border).max(0.0), (b.h - 2.0 * border).max(0.0));
        let (kx, ky) = match b.fit {
            "fill" => (cw / sw, ch / sh),
            "contain" => {
                let k = (cw / sw).min(ch / sh);
                (k, k)
            }
            "none" => (1.0, 1.0),
            "scale-down" => {
                let k = (cw / sw).min(ch / sh).min(1.0);
                (k, k)
            }
            _ => {
                let k = (cw / sw).max(ch / sh);
                (k, k)
            }
        };
        let (dw, dh) = (sw * kx, sh * ky);
        let inner = m
            * Affine::translate((border + (cw - dw) / 2.0, border + (ch - dh) / 2.0))
            * Affine::scale_non_uniform(kx, ky);
        let overflows = dw > cw + 1e-6 || dh > ch + 1e-6;
        let layer = overflows || radius > 0.0 || (b.opacity < 1.0 && svg.shapes.len() > 1);
        if layer {
            let r = (radius - border).max(0.0) as f32;
            out.ops.push(Op::Push {
                opacity: b.opacity,
                clip: (overflows || radius > 0.0).then(|| {
                    (
                        m * Affine::translate((border, border)),
                        [cw as f32, ch as f32],
                        [r; 4],
                    )
                }),
                grade: None,
                blend: scene::LayerBlend::Normal,
                blend_space: None,
                mask: None,
                streak: None,
                blur: 0.0,
                warp: None,
                filter: None,
                displace: [0.0; 2],
                cached: None,
            });
        }
        let opacity = if layer { 1.0 } else { b.opacity };
        for s in &svg.shapes {
            let paint = s.gradient.as_ref().map(|g| {
                out.gradients.push(paint::Laid {
                    from_px: g.from_px * inner.inverse(),
                    ..g.clone()
                });
                out.gradients.len() as u32 - 1
            });
            path_prim(
                out,
                [paint, None],
                inner,
                &s.path,
                s.fill,
                s.stroke,
                s.stroke_width,
                opacity,
            );
        }
        if layer {
            out.ops.push(Op::Pop);
        }
    }
    if let Some(stroke) = b.stroke {
        out.ops.push(Op::Box(BoxPrim {
            shadows: None,
            paint: None,
            stroke_paint: b.stroke_paint,
            transform: m,
            size,
            radius: radius as f32,
            corners: None,
            border: border as f32,
            fill: [0.0; 4],
            stroke,
            opacity: b.opacity,
        }));
    }
}

/// A path filled and stroked (as SVG strokes it: centred on the outline, round caps and joins), placed by `m`.
#[allow(clippy::too_many_arguments)]
fn path_prim(
    out: &mut Prims,
    [paint, stroke_paint]: [Option<u32>; 2],
    m: Affine,
    path: &BezPath,
    fill: Option<Rgba>,
    stroke: Option<Rgba>,
    stroke_width: f64,
    opacity: f32,
) {
    let f = fill
        .map(|_| flatten(&(m * path.clone()), &mut out.segments))
        .unwrap_or((0, 0));
    let s = stroke
        .map(|_| {
            let style = Stroke::new(stroke_width)
                .with_caps(kurbo::Cap::Round)
                .with_join(kurbo::Join::Round);
            let k = m.as_coeffs();
            let outline = kurbo::stroke(
                path.iter(),
                &style,
                &Default::default(),
                TOLERANCE / k[0].hypot(k[1]).max(1e-6),
            );
            flatten(&(m * outline), &mut out.segments)
        })
        .unwrap_or((0, 0));
    out.ops.push(Op::Path(PathPrim {
        bounds: bounds_of(&out.segments, &[f, s]),
        fill: f,
        stroke: s,
        fill_color: fill.unwrap_or([0.0; 4]),
        stroke_color: stroke.unwrap_or([0.0; 4]),
        opacity,
        text: false,
        matrix: IDENTITY,
        paint,
        stroke_paint,
    }));
}

/// How a stylesheet's @font-face names a face: its family, unicode-range, weight (absent for a variable face that
/// covers a range of weights) and style.
#[derive(Default, Clone, Copy)]
pub struct FaceInfo<'a> {
    pub family: Option<&'a str>,
    pub ranges: &'a [(u32, u32)],
    pub weight: Option<f32>,
    pub italic: bool,
}

struct TextStyle<'a> {
    text: &'a str,
    family: &'a str,
    size: f32,
    weight: f32,
    brush: Rgba,
    gradients: [Option<&'a paint::Gradient>; 2],
    align: Option<&'a str>,
    w: Option<f64>,
    reveal: f64,
    wrap: bool,
    letter_spacing: Option<f64>,
    locale: Option<&'a str>,
    units: &'a [crate::scene::UnitLook],
    words: bool,
    /// split by word, with each Chinese, Japanese or Korean character a unit of its own
    cjk_alone: bool,
    /// split by laid-out line: each line a unit
    lines: bool,
    typed: Option<f64>,
    hold: bool,
    caret: f32,
    line_height: Option<f64>,
    unit_mask: bool,
    balance: bool,
    hug: bool,
    /// a run marked: its bytes, its colour, how far it has turned to it and its underline has run (0–1)
    mark: Option<(std::ops::Range<usize>, Rgba, f32)>,
    marks: &'a [scene::TextMark],
    stretch: Option<f64>,
    tabular: bool,
    /// its outline's colour and width
    stroke: Option<(Rgba, f64)>,
    /// that outline drawn behind all the words, not over each
    stroke_behind: bool,
    /// what a unit's `glyph` picks from
    glyphs: Option<&'a str>,
    /// the mark's underline thickness, times its own
    mark_line: f64,
    /// where a unit scales and turns about, down its line's box
    unit_origin_y: Option<f64>,
    /// a highlighter's box behind the marked run, not a line under it; and the run's colour once it is half way
    mark_fill: bool,
    mark_text: Option<Rgba>,
}

/// Where each glyph of a text running along a path goes: its middle at its distance along the line, from the point
/// `offset` (a fraction or pixels) where the text's `align` point sits, turned to the path, its baseline on it
/// (a later line's that much further out).
struct Along {
    flat: format::Flat,
    from: f64,
    base: f64,
}

impl Along {
    fn new(
        path: &BezPath,
        offset: scene::PathOffset,
        alignment: Alignment,
        box_w: f64,
        layout: &parley::Layout<Rgba>,
    ) -> Self {
        let flat = format::Flat::new(path);
        let anchor = match alignment {
            Alignment::Left => 0.0,
            Alignment::Right => box_w,
            _ => box_w / 2.0,
        };
        let base = layout
            .lines()
            .next()
            .map_or(0.0, |l| l.metrics().baseline as f64);
        Self {
            from: offset.distance(flat.length()) - anchor,
            flat,
            base: base - offset.shift,
        }
    }

    /// For a glyph `adv` wide whose middle is `x` along its line and whose baseline is at `y` in the text's box:
    /// from its origin to the path's space. None past an open path's ends.
    fn at(&self, x: f64, adv: f64, y: f64) -> Option<Affine> {
        let (p, turn) = self.flat.at_length(self.from + x)?;
        Some(
            Affine::translate(p.to_vec2())
                * Affine::rotate(turn)
                * Affine::translate((-adv / 2.0, y - self.base)),
        )
    }
}

/// A path turned `a` radians about the horizontal line through (cx, cy) and seen from `p` in front of that point (CSS
/// `perspective(p) rotateX(a)` with its origin there): each point moved, its curves kept as curves.
fn turned(path: &BezPath, cx: f64, cy: f64, a: f64, p: f64) -> BezPath {
    let (sin, cos) = a.sin_cos();
    let map = |q: Point| {
        let (x, y) = (q.x - cx, q.y - cy);
        // CSS's rotateX, y down and z towards the eye: a positive turn tips the top away
        let z = y * sin;
        let k = p / (p - z).max(p * 0.05);
        Point::new(cx + x * k, cy + y * cos * k)
    };
    let mut out = BezPath::new();
    for el in path.elements() {
        out.push(match *el {
            PathEl::MoveTo(a) => PathEl::MoveTo(map(a)),
            PathEl::LineTo(a) => PathEl::LineTo(map(a)),
            PathEl::QuadTo(a, b) => PathEl::QuadTo(map(a), map(b)),
            PathEl::CurveTo(a, b, c) => PathEl::CurveTo(map(a), map(b), map(c)),
            PathEl::ClosePath => PathEl::ClosePath,
        });
    }
    out
}

/// Adds to `out` each character of `text` that no face draws, once: shaped with a face's .notdef (glyph 0) when its
/// family list has a face but none with that character, or in no glyph run at all when no face of its list (nor a
/// fallback) is registered, which leaves it blank.
fn unfaced(layout: &parley::Layout<Rgba>, text: &str, out: &mut String) {
    let mut drawn = vec![false; text.len()];
    for line in layout.lines() {
        for item in line.items() {
            let PositionedLayoutItem::GlyphRun(run) = item else {
                continue;
            };
            for c in run.run().visual_clusters() {
                // a ligature's later characters are clusters with no glyphs of their own: drawn by the first
                if c.glyphs().all(|g| g.id != 0) {
                    drawn[c.text_range()].fill(true);
                }
            }
        }
    }
    for (i, ch) in text.char_indices() {
        if !drawn[i] && !ch.is_whitespace() && !ch.is_control() && !unseen(ch) && !out.contains(ch)
        {
            out.push(ch);
        }
    }
}

/// A character that draws nothing in any font (Unicode's Default_Ignorable_Code_Point): direction marks, joiners,
/// variation selectors. No face having it leaves nothing out.
fn unseen(ch: char) -> bool {
    matches!(ch,
        '\u{ad}' | '\u{34f}' | '\u{61c}' | '\u{115f}'..='\u{1160}' | '\u{17b4}'..='\u{17b5}'
        | '\u{180b}'..='\u{180f}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}'
        | '\u{3164}' | '\u{fe00}'..='\u{fe0f}' | '\u{feff}' | '\u{ffa0}' | '\u{fff0}'..='\u{fff8}'
        | '\u{1bca0}'..='\u{1bca3}' | '\u{1d173}'..='\u{1d17a}' | '\u{e0000}'..='\u{e0fff}')
}

/// A character's glyph in a face, and its advance at `size` px: none when the face has no glyph for it.
fn glyph_of(data: &[u8], index: u32, c: char, size: f32, coords: &[i16]) -> Option<(u32, f32)> {
    let font = skrifa::FontRef::from_index(data, index).ok()?;
    let gid = font.charmap().map(c)?;
    let coords: Vec<NormalizedCoord> = coords
        .iter()
        .map(|&c| NormalizedCoord::from_bits(c))
        .collect();
    let adv = font
        .glyph_metrics(Size::new(size), LocationRef::new(&coords))
        .advance_width(gid)?;
    Some((gid.to_u32(), adv))
}

/// A glyph's outline at `size` px, y down, its origin on the baseline.
fn outline(data: &[u8], index: u32, glyph: u32, size: f32, coords: &[i16]) -> BezPath {
    struct Pen(BezPath);
    impl OutlinePen for Pen {
        fn move_to(&mut self, x: f32, y: f32) {
            self.0.move_to((x as f64, -y as f64));
        }
        fn line_to(&mut self, x: f32, y: f32) {
            self.0.line_to((x as f64, -y as f64));
        }
        fn quad_to(&mut self, cx: f32, cy: f32, x: f32, y: f32) {
            self.0
                .quad_to((cx as f64, -cy as f64), (x as f64, -y as f64));
        }
        fn curve_to(&mut self, c0x: f32, c0y: f32, c1x: f32, c1y: f32, x: f32, y: f32) {
            self.0.curve_to(
                (c0x as f64, -c0y as f64),
                (c1x as f64, -c1y as f64),
                (x as f64, -y as f64),
            );
        }
        fn close(&mut self) {
            self.0.close_path();
        }
    }
    let mut pen = Pen(BezPath::new());
    let Ok(font) = skrifa::FontRef::from_index(data, index) else {
        return pen.0;
    };
    let coords: Vec<NormalizedCoord> = coords
        .iter()
        .map(|&c| NormalizedCoord::from_bits(c))
        .collect();
    if let Some(g) = font.outline_glyphs().get(skrifa::GlyphId::new(glyph)) {
        let _ = g.draw(
            DrawSettings::unhinted(Size::new(size), LocationRef::new(&coords)),
            &mut pen,
        );
    }
    pen.0
}

/// Flattens a path in frame pixels into line segments appended to `segs`; answers their range. Every subpath is
/// closed, as a fill closes it; horizontal segments cover nothing and are left out.
fn flatten(path: &BezPath, segs: &mut Vec<[f32; 4]>) -> (u32, u32) {
    flatten_tol(path, TOLERANCE, true, segs)
}

/// `drop_flat`: leave out horizontal segments, which cover nothing, only when the segments are already in pixels (a
/// shared path may be rotated).
fn flatten_tol(
    path: &BezPath,
    tolerance: f64,
    drop_flat: bool,
    segs: &mut Vec<[f32; 4]>,
) -> (u32, u32) {
    let start = segs.len() as u32;
    let (mut first, mut last) = (Point::ZERO, Point::ZERO);
    let edge = |segs: &mut Vec<[f32; 4]>, a: Point, b: Point| {
        if a != b && (!drop_flat || a.y != b.y) {
            segs.push([a.x as f32, a.y as f32, b.x as f32, b.y as f32]);
        }
    };
    kurbo::flatten(path.iter(), tolerance, |el| match el {
        PathEl::MoveTo(p) => {
            edge(segs, last, first);
            first = p;
            last = p;
        }
        PathEl::LineTo(p) => {
            edge(segs, last, p);
            last = p;
        }
        PathEl::ClosePath => {
            edge(segs, last, first);
            last = first;
        }
        _ => {}
    });
    edge(segs, last, first);
    (start, segs.len() as u32 - start)
}

/// Keeps what the last `range` of `segs` (the edges of a filled path, in pixels) covers between y0 and y1 of the space
/// `m` places in pixels: each edge pressed into the band (a part beyond it laid along its edge), which leaves every
/// point inside covered as it was and nothing outside covered. Returns the new range, in place of the old.
fn clip_band(
    segs: &mut Vec<[f32; 4]>,
    range: (u32, u32),
    m: Affine,
    y0: f64,
    y1: f64,
) -> (u32, u32) {
    let back = m.inverse();
    let edges: Vec<[f32; 4]> = segs.drain(range.0 as usize..).collect();
    let start = segs.len() as u32;
    let press = |p: Point| m * Point::new(p.x, p.y.clamp(y0, y1));
    for e in edges {
        let (a, b) = (
            back * Point::new(e[0] as f64, e[1] as f64),
            back * Point::new(e[2] as f64, e[3] as f64),
        );
        let mut cuts = [0.0, 1.0, 1.0, 1.0];
        let mut n = 1;
        for y in [y0, y1] {
            let k = (y - a.y) / (b.y - a.y);
            if k > 0.0 && k < 1.0 {
                cuts[n] = k;
                n += 1;
            }
        }
        cuts[1..n].sort_by(f64::total_cmp);
        cuts[n] = 1.0;
        for w in cuts[..=n].windows(2) {
            let (p, q) = (press(a.lerp(b, w[0])), press(a.lerp(b, w[1])));
            let (p, q) = ([p.x as f32, p.y as f32], [q.x as f32, q.y as f32]);
            // a flat edge covers nothing, as flatten leaves them out
            if p[1] != q[1] {
                segs.push([p[0], p[1], q[0], q[1]]);
            }
        }
    }
    (start, segs.len() as u32 - start)
}

fn shape_stroke(path: &BezPath, style: &Stroke, tol: f64) -> Result<BezPath, String> {
    if style.dash_pattern.is_empty() {
        return Ok(kurbo::stroke(path.iter(), style, &Default::default(), tol));
    }
    let mut budget = scene::MAX_DASH_ELEMENTS;
    let dashed = scene::dashed(path, style, &mut budget)?;
    let solid = Stroke {
        dash_pattern: Default::default(),
        ..*style
    };
    Ok(kurbo::stroke(
        dashed.iter(),
        &solid,
        &Default::default(),
        tol,
    ))
}

/// The pixels a set of segment ranges may touch, a pixel wider each way for the edges' partial coverage.
fn bounds_of(segs: &[[f32; 4]], ranges: &[(u32, u32)]) -> [f32; 4] {
    let mut r = Rect::new(f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    for &(s, n) in ranges {
        for g in &segs[s as usize..(s + n) as usize] {
            r = r
                .union_pt((g[0] as f64, g[1] as f64))
                .union_pt((g[2] as f64, g[3] as f64));
        }
    }
    if r.x0 > r.x1 {
        return [0.0; 4];
    }
    let r = r.inflate(1.0, 1.0);
    [
        r.x0.floor() as f32,
        r.y0.floor() as f32,
        r.x1.ceil() as f32,
        r.y1.ceil() as f32,
    ]
}

/// The stage's `.layer` transform: `translate(x, y) translate(-50%, -50%) rotate() scale()` and the anchor's offset,
/// about the box's centre (CSS's transform-origin), which comes to T(x, y) · R · S · T(−anchor).
/// Where a picture lies in a w × h box with a border, fitted as CSS `object-fit` fits it (centred), and the map from
/// the box's space to its texture coordinates, turned as the picture is shown: (uv affine, dest x0 y0 x1 y1).
pub fn fitted(
    pic: &media::Picture,
    fit: &str,
    w: f64,
    h: f64,
    border: f64,
) -> ([f32; 6], [f32; 4]) {
    let (sw, sh) = pic.shown();
    let (sw, sh) = (sw.max(1) as f64, sh.max(1) as f64);
    let (cw, ch) = ((w - 2.0 * border).max(0.0), (h - 2.0 * border).max(0.0));
    let (kx, ky) = match fit {
        "fill" => (cw / sw, ch / sh),
        "contain" => {
            let k = (cw / sw).min(ch / sh);
            (k, k)
        }
        "none" => (1.0, 1.0),
        "scale-down" => {
            let k = (cw / sw).min(ch / sh).min(1.0);
            (k, k)
        }
        _ => {
            let k = (cw / sw).max(ch / sh);
            (k, k)
        }
    };
    let (dw, dh) = ((sw * kx).max(1e-6), (sh * ky).max(1e-6));
    let (x0, y0) = (border + (cw - dw) / 2.0, border + (ch - dh) / 2.0);
    // box space to the shown picture's (u', v') in 0..1
    let shown = Affine::new([1.0 / dw, 0.0, 0.0, 1.0 / dh, -x0 / dw, -y0 / dh]);
    // the shown picture to the stored one: a quarter turn clockwise shows stored (u, v) at (1 − v, u)
    let turn = match pic.turn {
        1 => Affine::new([0.0, -1.0, 1.0, 0.0, 0.0, 1.0]),
        2 => Affine::new([-1.0, 0.0, 0.0, -1.0, 1.0, 1.0]),
        3 => Affine::new([0.0, 1.0, -1.0, 0.0, 1.0, 0.0]),
        _ => Affine::IDENTITY,
    };
    let k = (turn * shown).as_coeffs();
    (
        k.map(|x| x as f32),
        [x0 as f32, y0 as f32, (x0 + dw) as f32, (y0 + dh) as f32],
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_filter_without_steps_or_uin_keeps_the_original_shader_output() {
        let mut cache = shader::Cache::default();
        let mut f: scene::Filter = serde_json::from_str(
            r#"{"frag":"void main() { gl_FragColor = vec4(0.5, 0.25, 0.0, 1.0); }"}"#,
        )
        .unwrap();
        let original = cache.get(&f.frag).unwrap();
        let legacy = filter_op(&mut cache, &f, Affine::IDENTITY, |_| unreachable!()).unwrap();
        assert_eq!(legacy.shader.wgsl, original.wgsl);
        f.linear = true;
        let linear = filter_op(&mut cache, &f, Affine::IDENTITY, |_| unreachable!()).unwrap();
        assert_ne!(linear.shader.wgsl, original.wgsl);
    }

    /// what edges cover, signed (the shoelace sum over them)
    fn area(segs: &[[f32; 4]]) -> f64 {
        segs.iter()
            .map(|e| (e[0] as f64 + e[2] as f64) / 2.0 * (e[3] as f64 - e[1] as f64))
            .sum()
    }

    #[test]
    fn a_band_keeps_what_a_shape_covers_inside_it_however_the_space_is_turned() {
        let square = kurbo::Shape::to_path(&kurbo::Rect::new(0.0, -10.0, 4.0, 10.0), 0.1);
        for m in [
            Affine::IDENTITY,
            Affine::translate((50.0, 20.0)) * Affine::rotate(0.7) * Affine::scale(3.0),
        ] {
            let mut segs = vec![[9.0, 9.0, 9.0, 10.0]];
            let f = flatten(&(m * square.clone()), &mut segs);
            let whole = area(&segs[f.0 as usize..]).abs();
            let f = clip_band(&mut segs, f, m, 0.0, 5.0);
            assert_eq!(segs[0], [9.0, 9.0, 9.0, 10.0], "what came before is kept");
            let kept = area(&segs[f.0 as usize..]).abs();
            let k = m.determinant().abs();
            assert!((whole - 80.0 * k).abs() < 1e-3 * k, "{whole}");
            assert!((kept - 20.0 * k).abs() < 1e-3 * k, "{kept}");
            // wholly outside: nothing
            let f = flatten(&(m * square.clone()), &mut segs);
            let f = clip_band(&mut segs, f, m, 20.0, 30.0);
            assert!(area(&segs[f.0 as usize..]).abs() < 1e-3 * k);
        }
    }
}

#[cfg(test)]
mod unseen_tests {
    use super::*;

    #[test]
    fn a_group_at_no_opacity_draws_nothing_and_costs_no_layer() {
        let ops = |o: f64| {
            let boxed = |x: f64| serde_json::json!({"kind": "box", "place": {"x": x, "y": 10.0}, "w": 10.0, "h": 10.0, "fill": "#ff0000"});
            let push = |o: f64| serde_json::json!({"kind": "push", "matrix": [1.0, 0.0, 0.0, 1.0, 0.0, 0.0], "opacity": o});
            let pop = serde_json::json!({"kind": "pop"});
            // a group at `o` holding a box and a half-seen group with a box of its own, then a box beside it
            let items = vec![
                push(o),
                boxed(10.0),
                push(0.5),
                boxed(20.0),
                pop.clone(),
                pop,
                boxed(40.0),
            ];
            let frame: Frame = serde_json::from_value(
                serde_json::json!({"width": 64.0, "height": 64.0, "items": items}),
            )
            .unwrap();
            Painter::new(false).paint(&frame).0.ops
        };
        let count = |ops: &[Op]| {
            let pushes = ops.iter().filter(|o| matches!(o, Op::Push { .. })).count();
            let pops = ops.iter().filter(|o| matches!(o, Op::Pop)).count();
            (pushes, pops, ops.len() - pushes - pops)
        };
        // the inner group holds one box at an opacity: the box is drawn at it, with no layer of its own
        assert_eq!(count(&ops(0.5)), (1, 1, 3));
        // only the box beside the group is left
        assert_eq!(count(&ops(0.0)), (0, 0, 1));
    }
}

#[cfg(test)]
mod span_tests {
    use super::*;

    /// A size kept is not handed out once another face draws the text, or for the same words in another look.
    #[test]
    fn a_text_measured_again_is_as_large_as_measured_first() {
        let item = |look: &str| {
            let src = format!(
                r##"export default (<Composition id="t" width={{400}} height={{400}} fps={{10}} duration={{1}}><Text id="line" text={{"😀 one two"}} font="sans" {look} /></Composition>);"##
            );
            let comp = crate::format::compile(&src).comp.unwrap();
            comp.frame(0.0).items.remove(0)
        };
        let looks = [
            "size={40}",
            "size={41}",
            "size={40} letterSpacing={0.2}",
            "size={40} w={90} wrap",
            "size={40} w={90} wrap hug",
            "size={40} w={90} wrap lineHeight={2}",
        ]
        .map(item);
        let give = |p: &mut Painter| {
            let face = FaceInfo {
                family: Some("Noto Color Emoji"),
                ranges: &[],
                weight: None,
                italic: false,
            };
            let bytes = include_bytes!("../fixture/fonts/noto-color-emoji-subset.ttf");
            p.add_font(bytes, face).unwrap();
        };
        let first = |i: &Item| {
            let mut p = Painter::new(false);
            give(&mut p);
            p.measure(i, None)
        };
        let mut p = Painter::new(false);
        let bare = looks.each_ref().map(|i| p.measure(i, None));
        give(&mut p);
        for _ in 0..2 {
            assert_eq!(
                looks.each_ref().map(|i| p.measure(i, None)),
                looks.each_ref().map(first)
            );
        }
        assert_ne!(bare, looks.each_ref().map(first));
    }

    #[test]
    fn a_runs_box_is_on_its_line_after_the_text_before_it() {
        let src = r##"export default (<Composition id="t" width={400} height={400} fps={10} duration={1}><Text id="line" text={"mark one mark"} size={40} /></Composition>);"##;
        let out = crate::format::compile(src);
        let comp = out.comp.unwrap();
        let item = comp
            .frame(0.0)
            .items
            .into_iter()
            .find(|i| matches!(i, Item::Text { .. }))
            .unwrap();
        // the machine's own faces: the repository carries none
        let mut p = Painter::new(true);
        let [w, h, ..] = p.laid(&item, None, None);
        if w == 0.0 {
            eprintln!("no font on this machine to lay a text out with");
            return;
        }
        let a = p.laid(&item, Some([0, 4]), None);
        let b = p.laid(&item, Some([9, 13]), None);
        assert!(w > 0.0 && h > 0.0);
        // the same word twice: the same width, the second further along the line, both on it
        assert!((a[2] - b[2]).abs() < 0.5 && a[2] > 10.0, "{a:?} {b:?}");
        assert!(b[0] > a[0] + a[2], "{a:?} {b:?}");
        // its content area (ascent to descent), which may stand a little past a tight line box, as a browser's does
        assert!(
            a[1].abs() < 0.1 * 40.0 && (a[1] + a[3] - h).abs() < 0.1 * 40.0,
            "{a:?} {h}"
        );
        assert!((b[0] + b[2] - w).abs() < 1.0, "{b:?} {w}");
    }
}

#[cfg(test)]
mod outline_tests {
    use super::*;

    /// Each path a text draws, in order: whether it fills and whether it strokes; and how many layers it opens.
    fn drawn(attrs: &str) -> (Vec<(bool, bool)>, usize) {
        let out = crate::format::compile(&format!(
            r##"export default (<Composition id="film" width={{320}} height={{240}} fps={{30}} duration={{1}}>
              <Text id="t" text="MOGA" x={{160}} y={{120}} size={{60}} color="#fff" stroke="#000" strokeWidth={{8}} {attrs} />
            </Composition>);"##
        ));
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let mut painter = Painter::new(false);
        let runtime = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../runtime");
        let faces = fonts::stage_faces(&runtime).unwrap();
        assert!(fonts::add_used(&mut painter, &faces, "MOGA").unwrap() > 0);
        let frame = out.comp.unwrap().frame_lay(0.0, &mut painter);
        let (prims, _) = painter.paint(&frame);
        let paths = prims
            .ops
            .iter()
            .filter_map(|o| match o {
                Op::Path(p) => Some((p.fill.1 > 0, p.stroke.1 > 0)),
                _ => None,
            })
            .collect();
        (
            paths,
            prims
                .ops
                .iter()
                // the layer a steady text is kept in (#2228) is not one the outline asks for
                .filter(|o| matches!(o, Op::Push { cached: None, .. }))
                .count(),
        )
    }

    #[test]
    fn an_outline_behind_a_text_is_under_every_glyph_and_fades_with_them() {
        assert_eq!(drawn("").0, vec![(true, true); 4]);
        let (paths, layers) = drawn("strokeBehind");
        // every outline first, so no letter's covers the one before it
        assert_eq!(
            paths,
            [vec![(false, true); 4], vec![(true, false); 4]].concat()
        );
        assert_eq!(layers, 0);
        assert_eq!(drawn("strokeBehind opacity={0.5}").1, 1);
    }

    /// #1728: an `<Outline>` sampled with the painter is the glyphs it draws, a ring's hole and all, where the text is.
    #[test]
    fn an_outline_is_the_text_s_glyphs_where_it_is_drawn() {
        let src = r##"export default (<Composition id="t" width={400} height={400} fps={10} duration={1}><Outline id="o" fill="#fff"><Text id="w" text="O" x={300} y={100} size={120} /></Outline></Composition>);"##;
        let comp = crate::format::compile(src).comp.unwrap();
        // the machine's own faces: the repository carries none
        let mut p = Painter::new(true);
        let frame = comp.frame_lay(0.0, &mut p);
        let Some(Item::Geometry { path, .. }) = frame.flat_items().first().copied() else {
            panic!("{:#?}", frame.items)
        };
        if path.elements().is_empty() {
            eprintln!("no font on this machine to lay a text out with");
            return;
        }
        let rings = path
            .elements()
            .iter()
            .filter(|e| matches!(e, kurbo::PathEl::MoveTo(_)))
            .count();
        assert_eq!(rings, 2, "an O is two contours");
        let b = kurbo::Shape::bounding_box(&**path);
        assert!(
            (b.center().x - 300.0).abs() < 15.0 && (b.center().y - 100.0).abs() < 30.0,
            "{b:?}"
        );
        assert!((40.0..130.0).contains(&b.height()), "{b:?}");
    }

    /// #1731: a text along a ring has its glyphs on the ring, their feet on it and their tops outside it.
    #[test]
    fn a_text_on_a_ring_sits_on_the_ring() {
        let src = r##"export default (<Composition id="t" width={400} height={400} fps={10} duration={1}><Layer id="l"><Ellipse id="ring" x={200} y={200} w={200} h={200} /><Text id="w" path={ref('ring')} text="ROUND AND ROUND AND ROUND AND" size={20} /><Outline id="o" in={ref('w')} fill="#fff" /><Draw id="d" in={[ref('o')]} /><Output id="out" in={ref('d')} /></Layer></Composition>);"##;
        let out = crate::format::compile(src);
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let mut p = Painter::new(true);
        let frame = comp.frame_lay(0.0, &mut p);
        let Some(path) = frame.flat_items().into_iter().find_map(|i| match i {
            Item::Geometry { path, .. } => Some(path.clone()),
            _ => None,
        }) else {
            panic!("{:#?}", frame.items)
        };
        if path.elements().is_empty() {
            eprintln!("no font on this machine to lay a text out with");
            return;
        }
        let r: Vec<f64> = path
            .elements()
            .iter()
            .filter_map(|e| e.end_point())
            .map(|q| q.distance(Point::new(200.0, 200.0)))
            .collect();
        let (lo, hi) = r
            .iter()
            .fold((f64::MAX, f64::MIN), |(a, b), &v| (a.min(v), b.max(v)));
        // its descenders and its caps: from a little inside the ring to about a cap height outside it
        assert!(lo > 100.0 - 8.0 && hi < 100.0 + 20.0, "{lo}..{hi}");
        // centred on the ring's start (its right) and going round both ways from it, past the top and the foot
        let ends: Vec<Point> = path
            .elements()
            .iter()
            .filter_map(|e| e.end_point())
            .collect();
        assert!(ends.iter().any(|q| q.x > 290.0));
        assert!(ends.iter().any(|q| q.y < 110.0) && ends.iter().any(|q| q.y > 290.0));
    }
}

#[cfg(test)]
mod no_glyph_tests {
    use super::*;

    /// #1735: a character none of the faces has is said, once, and one a face has is not.
    #[test]
    fn a_character_no_face_has_is_said_once() {
        let src = r##"export default (<Composition id="t" width={400} height={200} fps={10} duration={1}><Text id="hi" text={"😀 ᚠᚠ"} size={40} font="sans" /></Composition>);"##;
        let comp = crate::format::compile(src).comp.unwrap();
        let mut p = Painter::new(false);
        p.add_font(
            include_bytes!("../fixture/fonts/noto-color-emoji-subset.ttf"),
            FaceInfo {
                family: Some("Noto Color Emoji"),
                ranges: &[],
                weight: None,
                italic: false,
            },
        )
        .unwrap();
        p.paint(&comp.frame(0.0));
        assert_eq!(p.no_glyph(), "ᚠ");
        // a mark that is never seen is not a missing character: direction marks, joiners, variation selectors
        let marks = crate::format::compile("export default (<Composition id=\"t\" width={400} height={200} fps={10} duration={1}><Text id=\"hi\" text={\"😀\u{200e}\u{2060}😀\u{fe0f}\u{200d}\u{feff}\u{ad} \u{200b}\u{2066}ᚠ\u{2069}\"} size={40} font=\"sans\" /></Composition>);").comp.unwrap();
        p.paint(&marks.frame(0.0));
        assert_eq!(p.no_glyph(), "ᚠ");
        // nor when there is no face at all
        let mut bare = Painter::new(false);
        bare.paint(&marks.frame(0.0));
        assert_eq!(bare.no_glyph(), "😀ᚠ");
        // each frame says its own
        let none = crate::format::compile(r##"export default (<Composition id="t" width={400} height={200} fps={10} duration={1}><Text id="hi" text={"😀"} size={40} font="sans" /></Composition>);"##).comp.unwrap();
        p.paint(&none.frame(0.0));
        assert_eq!(p.no_glyph(), "");
    }
}

#[cfg(test)]
mod emoji_tests {
    use super::*;

    /// An emoji in a text whose own font does not have it is drawn from the colour face the painter was given, as a
    /// browser falls back to its emoji font: its layers in their own colours, gradients among them, not the text's.
    #[test]
    fn an_emoji_falls_back_to_the_colour_face_and_draws_in_its_own_colours() {
        let src = r##"export default (<Composition id="t" width={400} height={200} fps={10} duration={1}><Text id="hi" text={"😀"} size={80} color="#00ff00" font="sans" /></Composition>);"##;
        let comp = crate::format::compile(src).comp.unwrap();
        let frame = comp.frame(0.0);
        let mut p = Painter::new(false);
        let families = p
            .add_font(
                include_bytes!("../fixture/fonts/noto-color-emoji-subset.ttf"),
                FaceInfo {
                    family: Some("Noto Color Emoji"),
                    ranges: &[],
                    weight: None,
                    italic: false,
                },
            )
            .unwrap();
        assert_eq!(families, ["Noto Color Emoji"]);
        let (prims, _) = p.paint(&frame);
        let paths: Vec<&PathPrim> = prims
            .ops
            .iter()
            .filter_map(|o| match o {
                Op::Path(p) => Some(p),
                _ => None,
            })
            .collect();
        assert!(paths.len() > 3, "{} layers", paths.len());
        assert!(paths.iter().any(|p| p.paint.is_some()), "a gradient layer");
        // none in the text's green: the face's own palette
        assert!(
            paths
                .iter()
                .all(|p| p.paint.is_some() || p.fill_color != [0.0, 1.0, 0.0, 1.0]),
        );
        // drawn about 80 px wide, where the text is
        let x0 = paths.iter().map(|p| p.bounds[0]).fold(f32::MAX, f32::min);
        let x1 = paths.iter().map(|p| p.bounds[2]).fold(f32::MIN, f32::max);
        assert!((60.0..110.0).contains(&(x1 - x0)), "{x0}..{x1}");
    }
}

/// The faces a frame's kept copies are named with ([`Painter::faces_of`], #2899).
#[cfg(test)]
mod faces_of_tests {
    use super::*;

    const EMOJI: &[u8] = include_bytes!("../fixture/fonts/noto-color-emoji-subset.ttf");

    fn give(p: &mut Painter, family: &str, ranges: &[(u32, u32)]) {
        let face = FaceInfo {
            family: Some(family),
            ranges,
            weight: None,
            italic: false,
        };
        p.add_font(EMOJI, face).unwrap();
    }

    fn named(p: &mut Painter, source: &str) -> String {
        let comp = crate::format::compile(source).comp.unwrap();
        let frame = comp.frame_lay(0.0, p);
        protocol::frame_key(&frame, "", p, &Default::default()).unwrap()
    }

    /// Steady words, in a steady element's own layer.
    const WORDS: &str = r##"export default (<Composition id="t" width={400} height={200} fps={10} duration={1}><Text id="hi" text={"ab"} size={40} font="Mine" /></Composition>);"##;

    #[test]
    fn a_frame_keeps_its_name_whatever_faces_were_added_for_others() {
        // the emoji faces draw no letter: given for their own characters, as the stage's sheets give them
        let emoji = [(0x1f600, 0x1f64f)];
        let mut one = Painter::new(false);
        give(&mut one, "Mine", &[(0x61, 0x7a)]);
        let name = named(&mut one, WORDS);
        give(&mut one, "Another", &emoji);
        assert_eq!(named(&mut one, WORDS), name, "a face for other words");
        // another session: more faces, in another order, one of them twice
        let mut two = Painter::new(false);
        give(&mut two, "Another", &emoji);
        give(&mut two, "Third", &emoji);
        give(&mut two, "Mine", &[(0x61, 0x7a)]);
        give(&mut two, "Third", &emoji);
        assert_eq!(named(&mut two, WORDS), name, "another session");
    }

    #[test]
    fn a_frame_drawn_without_a_face_its_words_need_is_not_the_one_drawn_with_it() {
        let mut p = Painter::new(false);
        let without = named(&mut p, WORDS);
        give(&mut p, "mine", &[(0x61, 0x61)]);
        let some = named(&mut p, WORDS);
        assert_ne!(some, without, "a face came for one letter");
        give(&mut p, "Mine", &[(0x62, 0x62)]);
        assert_ne!(named(&mut p, WORDS), some, "and one for the other");
    }
}

#[cfg(test)]
mod hold_tests {
    use super::*;
    use media::{Backend, Decoder, Error, Layout, Pace, Picture, Timing};
    use std::path::Path;

    /// A clip whose frames are one pixel of 100 (a.mp4) or 200 (anything else), taking 40 ms each to decode.
    struct Slow;
    struct SlowClip(Timing, u8);
    impl Backend for Slow {
        fn name(&self) -> &'static str {
            "slow"
        }
        // it only sleeps, so it takes turns with no other backend's decoders (the tests running beside it)
        fn turns(&self) -> std::sync::Arc<media::Turns> {
            media::Turns::new(4)
        }
        fn open_clip(
            &self,
            path: &Path,
            _: Option<crate::colour::Source>,
        ) -> Result<Box<dyn Decoder>, Error> {
            let n = 300;
            let timing = Timing {
                times: (0..n).map(|i| i as f64 / 30.0).collect(),
                end: n as f64 / 30.0,
            };
            let v = if path.ends_with("a.mp4") { 100 } else { 200 };
            Ok(Box::new(SlowClip(timing, v)))
        }
    }
    impl Decoder for SlowClip {
        fn timing(&self) -> &Timing {
            &self.0
        }
        fn frame(&mut self, _: usize) -> Result<Picture, Error> {
            std::thread::sleep(std::time::Duration::from_millis(40));
            Ok(Picture::new(1, 1, Layout::Rgba8, vec![self.1; 4], 0))
        }
    }

    fn shown(p: &mut Painter, frame: &Frame) -> Vec<u8> {
        let (prims, _) = p.paint(frame);
        prims
            .ops
            .iter()
            .filter_map(|o| match o {
                Op::Picture(q) => Some(prims.pictures[q.picture as usize].pixels[0]),
                _ => None,
            })
            .collect()
    }

    /// #1534: in a real-time preview, a cut on a track whose incoming clip is not decoded yet shows the track's picture
    /// from the frame before, and nothing waits; exact waits and shows the incoming clip.
    #[test]
    fn in_real_time_a_track_holds_its_picture_until_the_clip_cut_to_is_decoded() {
        let src = r#"export default (<Composition id="t" width={64} height={64} fps={30} duration={4}>
            <Video id="a" duration={1} src="a.mp4" track="v1" w={64} h={64} x={32} y={32} />
            <Video id="b" start={1} duration={3} src="b.mp4" track="v1" w={64} h={64} x={32} y={32} />
        </Composition>);"#;
        let compiled = crate::format::compile(src);
        assert_eq!(
            compiled.errors(),
            0,
            "{}",
            serde_json::to_string(&compiled).unwrap()
        );
        let comp = compiled.comp.unwrap();
        for real_time in [true, false] {
            let mut p = Painter::new(false);
            let mut m = media::Media::new(Box::new(Slow), "/").pace(Pace::Live);
            m.set_real_time(real_time);
            p.media = Some(m);
            // a plays: drawn once its first frame is back
            let mut k = 0;
            while shown(&mut p, &comp.frame(k as f64 / 30.0)) != [100] {
                assert!(
                    real_time && k < 25,
                    "a never shown (real time {real_time}, k {k})"
                );
                k += 1;
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            // and plays on up to the cut
            for k in k + 1..30 {
                assert_eq!(shown(&mut p, &comp.frame(k as f64 / 30.0)), [100]);
            }
            if !real_time {
                // exact: the cut waits for b
                assert_eq!(shown(&mut p, &comp.frame(1.0)), [200]);
                continue;
            }
            let t = std::time::Instant::now();
            assert_eq!(shown(&mut p, &comp.frame(1.0)), [100], "the track holds a");
            assert!(t.elapsed().as_millis() < 30, "{:?}", t.elapsed());
            let mut k = 31;
            while shown(&mut p, &comp.frame(k as f64 / 30.0)) != [200] {
                assert!(k < 60, "b never shown");
                k += 1;
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
        }
    }
}
