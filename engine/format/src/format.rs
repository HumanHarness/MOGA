//! MOGA's source format, compiled in process: a TSX subset parsed by oxc into the engine's own types (no JSON between
//! the source and the GPU), with errors and lint as a person or an agent can act on them, and a source map so an edit
//! in the timeline is written back into the source as a splice.
//!
//! ```tsx
//! export default (
//!   <Composition id="film" width={1920} height={1080} fps={30} duration={4} background="#f8f6fc">
//!     <Rect id="card" x={960} y={540} w={640} h={320} radius={28} fill="#b0bff4"
//!       opacity={[{ at: 0, value: 0 }, { at: 0.6, value: 1, ease: "out" }]} />
//!     <Morph id="star" x={700} y={540} fill="#6b4f8a"
//!       progress={[{ at: 0.4, value: 0 }, { at: 1.4, value: 1, spring: { bounce: 0.3, duration: 0.8 } }]}>
//!       <Star id="from" points={6} radius={90} inner={0.6} />
//!       <Ellipse id="to" w={180} h={180} />
//!     </Morph>
//!     <Text id="title" text="Frames on the GPU" x={1080} y={500} size={64} color="#2a3a6a" />
//!   </Composition>
//! );
//! ```
//!
//! A value takes one of three forms: a literal (a number, a string, `true`/`false`), a keyframe list
//! `[{ at, value, ease?, spring?, in?, out?, handles? }]`, or, for a keyframeable number, an expression of time `t => 540 + 40 * sin(t * 2)`
//! (arithmetic, `PI`, a few pure functions and `token("shape.corner.large")`, a token that is a number; shown in the
//! timeline but not draggable), or keyframes under an expression, `{ keys: [...], expr: (value, t) => value +
//! wiggle(2, 30) }`, whose keys stay draggable and which may loop them (`loopOut("cycle")`, `loopIn`) or read them at
//! another time (`valueAt(t - 0.2)`; `crate::eval::expr`). For a whole cycle, write `{ keys: [...], loop: "cycle" }`.
//! Anything else (a variable, a call, a spread) is an error. State across frames belongs in a Solver node.
//! Every element carries an `id`, which is how edits find it.
//!
//! A key pins its value at its time; the segment into it eases as the key says (`crate::eval::keys`):
//! `ease: "hold" | "linear" | "smooth" | "bezier" | "in" | "out" | "inOut"`, a curve (`"outBack(1.4)"`,
//! `"inOutSine"`, `"steps(8)"`), an M3 token (`"{md.sys.motion.easing.emphasized}"`) or a CSS cubic bezier
//! (`[0.2, 0, 0, 1]`); `spring: { bounce, duration }`, `{ stiffness, damping }` or `"{md.sys.motion.spring.…}"`.
//! A `"bezier"` segment goes through the handles `out: [seconds, value]` of the key before and `in: [-seconds,
//! value]` of its own; `handles: "auto" | "linked" | "broken"` (written handles are broken unless it says linked).
//! `position` keys a point moving along a path (`crate::eval::path`): `{ at, value: [x, y], path: { in: [dx, dy],
//! out: [dx, dy] } }`, or `[x, y, z]` throughout for a camera in depth (and its `target`, which may also be one
//! still point), the tangents in px from the key (smooth through the points when left out); its ease, spring
//! and `in`/`out` handles time the travel along the curve, `[seconds, fraction of the segment]`.
//!
//! A colour may be an M3 Expressive token, `fill="{md.sys.color.primary}"` (in colour keys too), read in the
//! composition's scheme and theme (`crate::eval::tokens`): `<Composition theme="dark" seed="forest-green"
//! variant="vibrant">`, light, classic-blue and tonal-spot when left out. A host flips [`Comp::theme`] to show the
//! other theme without compiling again.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use kurbo::BezPath;

use oxc_allocator::Allocator;
use oxc_ast::ast::*;
use oxc_span::{GetSpan, SourceType, Span};
use serde::Serialize;

use crate::eval::own_tokens::OwnTokens;
use crate::eval::tokens::{self, Scheme, Theme};
use crate::paint::KeySpace;
use crate::parse::{composition_rate, frame_seconds, number, string_number, time};
use crate::scene::{BlendSpace, Frame, Item, LayerBlend, MaskMode, Place};
use crate::taper::Taper;
use crate::time::{Rate, TICKS, ticks};

// ---------------------------------------------------------------------------------------------------------------------
// what compiles

/// Change clocks in whole ticks when possible. At rates such as 29 fps, frame
/// boundaries fall between ticks. Add frame indices for two exact frame times.
/// A sample even one tick earlier must stay earlier. Leave subframes in seconds.
pub(crate) fn shifted(t: f64, by: f64, fps: f64) -> f64 {
    if by == 0.0 || t == 0.0 || !by.is_finite() || !t.is_finite() {
        return t + by;
    }
    let seconds = |n: i64| n as f64 / TICKS as f64;
    let (a, b) = (ticks(t), ticks(by));
    if seconds(a) == t
        && seconds(b) == by
        && let Some(sum) = a.checked_add(b)
    {
        return seconds(sum);
    }
    let rate = Rate::from_f64(fps);
    let (i, j) = (rate.nearest_frame(a), rate.nearest_frame(b));
    if rate.seconds(i) == t && rate.seconds(j) == by {
        rate.seconds(i + j)
    } else {
        t + by
    }
}

/// The index of the frame that holds `t`. A nonstandard rate can put an
/// exact frame boundary between ticks, just after its nearest tick.
fn frame_index(rate: Rate, t: f64) -> i64 {
    let f = rate.frame_at(ticks(t));
    if rate.seconds(f + 1) <= t { f + 1 } else { f }
}

fn on_frame(rate: Rate, t: f64) -> f64 {
    rate.seconds(frame_index(rate, t))
}

/// A composition, compiled: the engine's own representation, evaluated at any time by [`Comp::frame`].
#[derive(Debug, Clone)]
pub struct Comp {
    pub id: String,
    pub width: f64,
    pub height: f64,
    /// frames per second, exactly (`rate.fps()`): 29.97 is written and read as 30000/1001
    pub fps: f64,
    pub rate: Rate,
    pub duration: f64,
    /// the colour scheme its tokens are read in (`seed`, `variant`)
    pub scheme: Scheme,
    /// light or dark (`theme`): what a host flips to show the other one, with no compiling again
    pub theme: Theme,
    /// the language its words are drawn in (`compile_in`): which face a character falls back to, and its forms. None
    /// for the language it is written in
    pub lang: Option<String>,
    pub background: Option<String>,
    pub blend_space: Option<BlendSpace>,
    /// its sound's master: `loudness`, `loudnessGain` and `truePeak` as written
    pub master: crate::sounds::Master,
    pub nodes: Vec<Node>,
    /// Component inputs retained for inspection, separate from the enclosing group's attributes.
    pub instance_inputs: HashMap<String, Props>,
    /// the elements that place a composition this one imports (`<Intro id="intro" />`), with its file: what is inside
    /// one is that composition's, picked on the frame only once it is opened (`crate::boxes::Under::nested`)
    pub nested: HashMap<String, String>,
    /// standard library paths, keyed by their element and parameter values (not by any text), so a thousand stars of
    /// three sizes are built three times
    pub paths: PathCache,
    /// the Studio's viewpoint (#1769): drawn from it in place of the composition's own cameras; none for a render
    pub viewpoint: Option<Viewpoint>,
}

/// An element's parameters by name. Read many times a frame (every element, every parameter), so hashed with FxHash's
/// multiply-and-rotate instead of SipHash: the names are the program's own, not an attacker's.
pub type Props = HashMap<&'static str, Param, std::hash::BuildHasherDefault<Fx>>;

#[derive(Default)]
pub struct Fx(u64);

impl std::hash::Hasher for Fx {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, bytes: &[u8]) {
        for chunk in bytes.chunks(8) {
            let mut b = [0u8; 8];
            b[..chunk.len()].copy_from_slice(chunk);
            self.0 = (self.0.rotate_left(5) ^ u64::from_le_bytes(b))
                .wrapping_mul(0x51_7c_c1_b7_27_22_0a_95);
        }
    }
    fn write_u8(&mut self, i: u8) {
        self.0 = (self.0.rotate_left(5) ^ i as u64).wrapping_mul(0x51_7c_c1_b7_27_22_0a_95);
    }
    fn write_u64(&mut self, i: u64) {
        self.0 = (self.0.rotate_left(5) ^ i).wrapping_mul(0x51_7c_c1_b7_27_22_0a_95);
    }
    fn write_usize(&mut self, i: usize) {
        self.0 = (self.0.rotate_left(5) ^ i as u64).wrapping_mul(0x51_7c_c1_b7_27_22_0a_95);
    }
}

#[derive(Default)]
pub struct PathCache(
    std::sync::Mutex<HashMap<u64, Arc<BezPath>, std::hash::BuildHasherDefault<Fx>>>,
    /// morphs' shapes matched up, keyed by the shapes
    std::sync::Mutex<HashMap<u64, Arc<crate::morph::Prepared>, std::hash::BuildHasherDefault<Fx>>>,
);

impl Clone for PathCache {
    fn clone(&self) -> Self {
        Self::default()
    }
}

impl std::fmt::Debug for PathCache {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "PathCache({})", self.len())
    }
}

impl PathCache {
    pub fn len(&self) -> usize {
        self.0.lock().map_or(0, |m| m.len())
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// the shapes of a morph matched up, once for each set of shapes
    fn morph(&self, key: u64, paths: impl FnOnce() -> Vec<BezPath>) -> Arc<crate::morph::Prepared> {
        if let Some(p) = self.1.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
            return p.clone();
        }
        let p = Arc::new(crate::morph::Prepared::new(&paths()));
        let mut m = self.1.lock().unwrap_or_else(|e| e.into_inner());
        if m.len() > 1024 {
            m.clear();
        }
        m.entry(key).or_insert(p).clone()
    }

    /// the path for `key` (a hash of everything it is made from), built once
    fn get(&self, key: u64, build: impl FnOnce() -> BezPath) -> Arc<BezPath> {
        if let Some(p) = self.0.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
            return p.clone();
        }
        // built unlocked: a boolean builds its children's paths through the same cache
        let p = Arc::new(build());
        let mut m = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if m.len() > 4096 {
            m.clear();
        }
        m.entry(key).or_insert(p).clone()
    }
}

fn path_key(d: &str) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    d.hash(&mut h);
    h.finish()
}

/// a cache key for a run of numbers: each folded in through splitmix64's finaliser, which spreads every bit of its
/// input over the whole word (cheaper than SipHash, which guards against inputs chosen to collide; these are not)
fn key_of(parts: &[u64]) -> u64 {
    parts.iter().fold(parts.len() as u64, |h, &p| {
        let mut z = (h ^ p).wrapping_add(0x9e37_79b9_7f4a_7c15);
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    })
}

const FLAT: f64 = 0.05;

/// a path as polygons, for boolean operations and offsets
fn contours(path: &BezPath, m: kurbo::Affine) -> Vec<Vec<[f64; 2]>> {
    flat_contours(&(m * path.clone()), FLAT)
}

fn flat_contours(path: &BezPath, tolerance: f64) -> Vec<Vec<[f64; 2]>> {
    let mut out: Vec<Vec<[f64; 2]>> = vec![];
    kurbo::flatten(path.iter(), tolerance, |el| match el {
        kurbo::PathEl::MoveTo(p) => out.push(vec![[p.x, p.y]]),
        kurbo::PathEl::LineTo(p) => {
            if let Some(c) = out.last_mut() {
                c.push([p.x, p.y])
            }
        }
        _ => {}
    });
    out.retain(|c| c.len() >= 3);
    out
}

fn from_shapes(shapes: Vec<Vec<Vec<[f64; 2]>>>) -> BezPath {
    let mut p = BezPath::new();
    for c in shapes.into_iter().flatten() {
        for (i, q) in c.iter().enumerate() {
            if i == 0 {
                p.move_to((q[0], q[1]))
            } else {
                p.line_to((q[0], q[1]))
            }
        }
        p.close_path();
    }
    p
}

/// Resolve parity before antialiasing, so even coincident edges cancel completely.
/// The renderer strokes the original path and can still share it with a nonzero fill.
pub fn even_odd_fill(path: &BezPath, tolerance: f64) -> BezPath {
    use i_overlay::core::fill_rule::FillRule;
    use i_overlay::float::simplify::SimplifyShape;
    let contours = flat_contours(path, tolerance);
    from_shapes(contours.simplify_shape(FillRule::EvenOdd))
}

/// the union, intersection, difference (from the first) or exclusive or of paths, each already placed
pub fn boolean(rule: Kind, parts: &[Vec<Vec<[f64; 2]>>]) -> BezPath {
    use i_overlay::core::fill_rule::FillRule;
    use i_overlay::core::overlay_rule::OverlayRule;
    use i_overlay::float::single::SingleFloatOverlay;
    let rule = match rule {
        Kind::Intersect => OverlayRule::Intersect,
        Kind::Subtract => OverlayRule::Difference,
        Kind::Xor => OverlayRule::Xor,
        _ => OverlayRule::Union,
    };
    let Some((first, rest)) = parts.split_first() else {
        return BezPath::new();
    };
    let mut acc = first.clone();
    for next in rest {
        acc = acc
            .overlay(next, rule, FillRule::NonZero)
            .into_iter()
            .flatten()
            .collect();
    }
    from_shapes(vec![acc])
}

/// a path grown (or, below zero, shrunk) by `by`, its corners rounded
pub fn offset(path: &BezPath, by: f64) -> BezPath {
    use i_overlay::mesh::float::outline::offset::OutlineOffset;
    use i_overlay::mesh::float::style::{LineJoin, OutlineStyle};
    let style = OutlineStyle::new(by).line_join(LineJoin::Round(0.1));
    from_shapes(contours(path, kurbo::Affine::IDENTITY).outline(&style))
}

mod trim;
pub use trim::trim;
use trim::trim_by;

/// A path flattened to lines, each with its length so far along it: where on it a particle is born and where a text
/// running along it puts each glyph.
pub struct Flat {
    lines: Vec<kurbo::Line>,
    along: Vec<f64>,
    bounds: kurbo::Rect,
    closed: bool,
}

impl Flat {
    pub fn new(path: &BezPath) -> Self {
        let mut lines = vec![];
        let (mut start, mut last) = (kurbo::Point::ZERO, kurbo::Point::ZERO);
        let mut closed = false;
        kurbo::flatten(path.iter(), 0.25, |el| match el {
            kurbo::PathEl::MoveTo(p) => (start, last) = (p, p),
            kurbo::PathEl::LineTo(p) => {
                lines.push(kurbo::Line::new(last, p));
                last = p;
            }
            kurbo::PathEl::ClosePath => {
                if last != start {
                    lines.push(kurbo::Line::new(last, start));
                }
                last = start;
                closed = true;
            }
            _ => {}
        });
        // one that ends where it starts goes round as a closed one does
        closed |= !lines.is_empty() && last.distance(start) < 1e-6;
        let mut total = 0.0;
        let along = lines
            .iter()
            .map(|l| {
                total += l.length();
                total
            })
            .collect();
        Self {
            lines,
            along,
            bounds: kurbo::Shape::bounding_box(path),
            closed,
        }
    }

    pub fn length(&self) -> f64 {
        self.along.last().copied().unwrap_or(0.0)
    }

    /// The point `d` along it and the way it runs there (radians); a closed path goes round again, an open one has
    /// none before its start or past its end.
    pub fn at_length(&self, d: f64) -> Option<(kurbo::Point, f64)> {
        let total = self.length();
        if total <= 0.0 {
            return None;
        }
        let d = if self.closed {
            d.rem_euclid(total)
        } else if (0.0..=total).contains(&d) {
            d
        } else {
            return None;
        };
        let k = self
            .along
            .partition_point(|&a| a < d)
            .min(self.lines.len() - 1);
        let before = if k == 0 { 0.0 } else { self.along[k - 1] };
        let l = self.lines[k];
        let p = kurbo::ParamCurve::eval(&l, ((d - before) / l.length().max(1e-12)).clamp(0.0, 1.0));
        let v = l.p1 - l.p0;
        Some((p, v.y.atan2(v.x)))
    }

    fn winding(&self, p: kurbo::Point) -> i32 {
        self.lines
            .iter()
            .map(|l| {
                let (a, b) = (l.p0, l.p1);
                let side = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y);
                match (a.y <= p.y, b.y <= p.y) {
                    (true, false) if side > 0.0 => 1,
                    (false, true) if side < 0.0 => -1,
                    _ => 0,
                }
            })
            .sum()
    }

    /// Where a particle is born, from its own random numbers: a point of the area drawn from the box until one falls
    /// inside (the nonzero rule, as it is filled), or of the edge by length. A path with no area, a line, gives birth
    /// along itself.
    fn birth(&self, on_edge: bool, pick: impl Fn(u64) -> f64) -> [f64; 2] {
        if self.lines.is_empty() {
            return [self.bounds.center().x, self.bounds.center().y];
        }
        if !on_edge {
            for j in 0..64 {
                let p = kurbo::Point::new(
                    self.bounds.x0 + pick(2 * j) * self.bounds.width(),
                    self.bounds.y0 + pick(2 * j + 1) * self.bounds.height(),
                );
                if self.winding(p) != 0 {
                    return [p.x, p.y];
                }
            }
        }
        let d = pick(128) * self.length();
        let (p, _) = self
            .at_length(d.min(self.length()))
            .unwrap_or((self.bounds.center(), 0.0));
        [p.x, p.y]
    }
}

/// The standard library's path makers, each centred on (0, 0).
fn build(kind: Kind, [a, b, c, d]: [f64; 4]) -> BezPath {
    use kurbo::Shape as _;
    let ring = |n: usize, r: &dyn Fn(usize) -> f64| {
        let mut p = BezPath::new();
        for i in 0..n {
            let th = (i as f64 / n as f64) * std::f64::consts::TAU - std::f64::consts::FRAC_PI_2;
            let pt = (r(i) * th.cos(), r(i) * th.sin());
            if i == 0 { p.move_to(pt) } else { p.line_to(pt) }
        }
        p.close_path();
        p
    };
    match kind {
        // w, h, radius
        Kind::Rect => kurbo::RoundedRect::new(
            -a / 2.0,
            -b / 2.0,
            a / 2.0,
            b / 2.0,
            c.min(a / 2.0).min(b / 2.0).max(0.0),
        )
        .to_path(0.05),
        // Keep the rightmost start even when h > w (Ellipse diagonalises to the major axis).
        Kind::Ellipse => kurbo::Arc::new(
            (0.0, 0.0),
            (a / 2.0, b / 2.0),
            0.0,
            std::f64::consts::TAU,
            0.0,
        )
        .to_path(0.05),
        // sides, radius
        Kind::Polygon => ring(a.round().clamp(3.0, 256.0) as usize, &|_| b),
        // points, radius, inner (a fraction of radius)
        Kind::Star => ring(2 * a.round().clamp(2.0, 256.0) as usize, &|i| {
            if i % 2 == 0 { b } else { b * c }
        }),
        _ => {
            let _ = d;
            BezPath::new()
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Kind {
    Rect,
    Ellipse,
    Polygon,
    Star,
    Path,
    Morph,
    Camera,
    /// never drawn: a transform (and a time range) other layers follow through `parent`
    Null,
    Audio,
    Union,
    Intersect,
    Subtract,
    Xor,
    Repeat,
    /// a text split into units, its other nodes drawn once for each: its first child (or the text its `of` names) is the
    /// text, laid out and not drawn itself; each of the rest is placed at a unit's centre and reads that unit as `p`
    Units,
    /// a text's glyphs as a Path (its first child, or the text its `in` names): laid out as the text is drawn, centred
    /// where the text is placed, each glyph's contours in reading order, so path operations, trims and morphs take it
    Outline,
    /// a Path drawn from `start` to `end` of its length (0 to 1), moved along it by `offset`; with `each`, every subpath
    /// (a glyph's strokes) trimmed one after another in turn, as a hand writes them
    Trim,
    Image,
    Video,
    Text,
    Group,
    Row,
    Column,
    Grade,
    /// an effect of a layer: its picture blurred (`radius`, a Gaussian's standard deviation), as a grade blurs it
    Blur,
    /// an effect of a layer: a blurred copy of its picture in one colour (or its own), added under it
    Glow,
    /// an effect of a layer: a blurred copy of its picture's shape in one colour, moved, laid under it
    Shadow,
    /// an effect of a layer: its picture moved pixel by pixel by a map, another node of the layer (`map`): the map's
    /// red moves it across by up to `x` px, its green down by up to `y`, mid grey not at all (After Effects'
    /// Displacement Map)
    Displace,
    /// particles: points born at `rate` a second from `x y`, each sent out at `speed` px/s (between half and all of
    /// it) in a direction `spread` degrees about `angle`, living `life` seconds; `seed` picks the same ones every time
    Emitter,
    /// particles moved by `gravity` (px/s², down) and slowed by `drag` (1/s), worked out exactly for any time, so a
    /// frame still depends only on `t`. Optional `wind` adds fixed-step horizontal acceleration.
    Solver,
    /// a node (`of`) drawn at each living particle (`in`), each copy reading its particle's index as `i`; with
    /// `shrink`, smaller as it ages
    Instances,
    /// a w × h box drawn by its own fragment shader (`frag`, GLSL as WebGL writes it: see `crate::shader`), each
    /// uniform it declares given by the attribute of its name
    Shader,
    /// a w × h box of procedural noise (`type` fractal, turbulent, cells or grain), drawn by the engine's own shader
    /// (`format/noise.rs`): a map for `<Displace>`, a grain over a picture, a texture
    Noise,
    /// a page or a component an outside renderer draws (gpu-engine.md, "Browser content"): a w × h picture at the
    /// element's own time; for now its frames baked ahead, `frames` naming each by its number (`{n}`)
    Html,
    /// an effect of a sound (`<HighPass>`, `<Compressor>`…, inside an `<Audio>` or a `<Video>`), which one held as its
    /// `effect` prop (a tag of [`crate::sound_effects::KINDS`]); heard, never drawn: crate::sounds writes it on the
    /// sound's track. Last, so the other kinds keep the numbers frame keys are made of.
    SoundEffect,
}

/// What carries a track clip's time: the clip itself, or, for a group with no time of its own, the one element inside it
/// that has one, through groups with none. A nested composition put on a track is such a wrapping (its box, its fit, a
/// crop, then the clock that plays it: engine/convert-core.ts `composition`), and the timeline reads and writes its time
/// there (core/tsx-tracks.ts `clockPath`).
fn clock(clip: &Node) -> &Node {
    fn timed(n: &Node) -> bool {
        n.props.contains_key("start") || n.props.contains_key("duration")
    }
    fn walk<'a>(n: &'a Node, found: &mut Vec<&'a Node>) {
        for c in &n.children {
            if timed(c) {
                found.push(c);
            } else if c.kind == Kind::Group {
                walk(c, found);
            }
        }
    }
    if clip.kind != Kind::Group || timed(clip) {
        return clip;
    }
    let mut found = vec![];
    walk(clip, &mut found);
    match found[..] {
        [one] => one,
        _ => clip,
    }
}

#[derive(Debug, Clone)]
pub struct Node {
    pub id: String,
    /// A Glow or Shadow's extra shape or colour fill, never a selectable element.
    pub(crate) effect_pass: bool,
    /// The group an effect puts the picture it takes in, written nowhere: what it holds is still selected and edited.
    pub(crate) effect_picture: bool,
    /// the track it is a clip of (`unfold_tracks`); empty for any other element
    pub(crate) track: String,
    /// The `param:<name>`s its page declares as strings: given as written, also when the words name a colour ("silver").
    pub(crate) page_words: Vec<&'static str>,
    /// a `<Layer>` or a component placed: one layer, where a `<Group>` only folds the rows of those it holds
    pub(crate) whole: bool,
    pub kind: Kind,
    pub props: Props,
    pub children: Vec<Node>,
    /// the layer it follows (`parent`), with the one that follows in turn: resolved once the composition is read
    pub parent: Option<Arc<Node>>,
    pub motion_path: Option<Arc<Node>>,
    /// the picture it is seen through (`matte`), from when it is found until it is laid under it (`matte::laid`)
    pub(crate) matte: Option<Arc<Node>>,
    /// an instance inside a component that gives on words the component is given itself: filled in once they are known
    given: Option<Arc<Given>>,
    /// its outline, kept when nothing under it moves (see `still`)
    pub memo: Memo,
}

/// A component placed inside another with a text or list parameter of that one: what it holds, as its own file writes
/// it, and what it is given, in the terms of the component around it. What reads a word (a condition, a list drawn item
/// by item) is worked out when it is filled in, so it waits for the word.
#[derive(Debug)]
struct Given {
    body: Arc<Vec<Node>>,
    nums: Vec<Expr>,
    texts: Vec<TextArg>,
}

impl Given {
    /// None when every word is known: what it holds is as it will be.
    fn waiting(body: Arc<Vec<Node>>, nums: Vec<Expr>, texts: Vec<TextArg>) -> Option<Arc<Given>> {
        texts
            .iter()
            .any(|a| matches!(a.track, Some(Param::Arg(_))))
            .then(|| Arc::new(Given { body, nums, texts }))
    }
}

mod box_shadow;
mod camera_path;
mod cameras;
mod controls;
mod follow;
mod layout;
mod matte;
mod motion;
mod motion_path;
mod noise;
mod particle_forces;
mod particle_limit;
mod picture_effects;
mod repeat;
mod steady;
#[cfg(test)]
mod testing;
mod text_marks;
mod viewpoint;
pub use steady::forget as forget_steady;
pub use steady::{Account as SteadyAccount, set_account as set_steady_account};
pub use viewpoint::{CameraPoses, Pose, Poses, Viewpoint};

impl Compiler<'_, '_> {
    /// A `<Draw>` or `<Output>`: its id and the nodes its `in` names, `ref("id")` each.
    fn wire(&mut self, el: &JSXElement, output: bool) {
        let tag = if output { "Output" } else { "Draw" };
        let layer = self.layer.clone().unwrap_or_default();
        let mut id = None;
        let mut refs = None;
        for a in &el.opening_element.attributes {
            let JSXAttributeItem::Attribute(a) = a else {
                self.error(
                    "not-literal",
                    &format!("<{tag}> takes `id` and `in`, written out"),
                    a.span(),
                    Some(&layer),
                    None,
                    None,
                );
                continue;
            };
            match (attr_name(a).as_str(), &a.value) {
                ("id", Some(JSXAttributeValue::StringLiteral(s)))
                    if !s.value.as_str().unwrap_or("").is_empty() =>
                {
                    id = s.value.as_str().map(str::to_owned)
                }
                ("in", Some(JSXAttributeValue::ExpressionContainer(c))) => {
                    refs = c
                        .expression
                        .as_expression()
                        .map(|x| self.refs(unparen(x), tag, &layer, output));
                }
                (name, _) => self.error(
                    "unknown-prop",
                    &format!("<{tag}> takes `id` and `in`, not `{name}`"),
                    a.span,
                    Some(&layer),
                    Some(&name.to_owned()),
                    Some(if output {
                        "a layer's transform, matte and blend are written on its <Layer> tag".into()
                    } else {
                        "Draw only lists what it stacks: in={[ref(\"a\"), ref(\"b\")]}".into()
                    }),
                ),
            }
        }
        let Some(id) = id else {
            let mut d = self.diag(
                Severity::Error,
                "missing-id",
                format!("<{tag}> has no id; every element needs one, so edits and references can find it"),
                el.opening_element.span,
            );
            d.suggestion = Some(format!(
                "add id=\"{}\"",
                if output { "out" } else { "draw" }
            ));
            self.out.diagnostics.push(d);
            return;
        };
        let refs = refs.unwrap_or_else(|| {
            self.error(
                "node-arity",
                &format!("<{tag}> `{id}` names nothing; write what it takes in `in`"),
                el.opening_element.span,
                Some(&layer),
                Some("in"),
                Some(if output {
                    "in={ref(\"draw\")}".into()
                } else {
                    "in={[ref(\"a\"), ref(\"b\")]}".into()
                }),
            );
            vec![]
        });
        self.wires.push(Wire {
            output,
            map: vec![],
            id,
            span: el.span,
            refs,
        });
    }

    /// An effect's `in`: the one picture it takes, a `<Draw>` or another effect of its layer.
    /// A sound effect's tag kept as its `effect`, each attribute it is written with checked against what its kind
    /// takes (`crate::sound_effects`), and its place: inside an `<Audio>` or a `<Video>`.
    fn sound_effect(&mut self, el: &JSXElement, tag: &str, id: &str, props: &mut Props) {
        let Some(k) = crate::sound_effects::kind(tag) else {
            return;
        };
        if !self.in_sound {
            self.error(
                "node-stage",
                &format!("<{tag}> `{id}` is a sound effect: it changes a sound, so it is held by an <Audio> or a <Video>"),
                el.opening_element.span,
                Some(id),
                None,
                Some(format!("put it inside the <Audio> or <Video> whose sound it changes: <Audio src=…><{tag} /></Audio>")),
            );
        }
        props.insert("effect", Param::Fixed(Value::Str(k.tag.to_owned())));
        for a in &el.opening_element.attributes {
            let JSXAttributeItem::Attribute(a) = a else {
                continue;
            };
            let name = attr_name(a);
            if name == "id" {
                continue;
            }
            let choice = k.choice.filter(|c| c.id == name);
            let Some(p) = k.params.iter().find(|p| p.id == name) else {
                if let Some(c) = choice {
                    if let Some(Param::Fixed(Value::Str(v))) = props.get(c.id)
                        && !c.values.contains(&v.as_str())
                    {
                        let v = v.clone();
                        self.error(
                            "out-of-range",
                            &format!(
                                "<{tag}> `{}` is one of {}; not \"{v}\"",
                                c.id,
                                c.values.join(", ")
                            ),
                            a.span,
                            Some(id),
                            Some(c.id),
                            closest(&v, c.values).map(|n| format!("did you mean \"{n}\"?")),
                        );
                    }
                } else {
                    let names: Vec<&str> = k
                        .params
                        .iter()
                        .map(|p| p.id)
                        .chain(k.choice.map(|c| c.id))
                        .collect();
                    self.error(
                        "unknown-prop",
                        &format!("<{tag}> takes {}; not `{name}`", names.join(", ")),
                        a.span,
                        Some(id),
                        Some(&name),
                        closest(&name, &names).map(|n| format!("did you mean `{n}`?")),
                    );
                }
                continue;
            };
            if !p.keys && !matches!(props.get(p.id), Some(Param::Fixed(_)) | None) {
                self.error(
                    "not-keyable",
                    &format!(
                        "<{tag}> `{}` holds one value for the whole sound; it takes no keyframes",
                        p.id
                    ),
                    a.span,
                    Some(id),
                    Some(p.id),
                    Some(format!("{}={{{}}}", p.id, p.default_value)),
                );
            }
            if let Some(Param::Fixed(Value::Num(v))) = props.get(p.id)
                && !(p.min_value..=p.max_value).contains(v)
            {
                let v = *v;
                self.error(
                    "out-of-range",
                    &format!(
                        "<{tag}> `{}` is from {} to {} {}; not {v}",
                        p.id, p.min_value, p.max_value, p.units
                    ),
                    a.span,
                    Some(id),
                    Some(p.id),
                    None,
                );
            }
        }
    }

    fn effect_in(&mut self, el: &JSXElement, tag: &str, id: &str) {
        let Some(layer) = self.layer.clone() else {
            self.error(
                "node-stage",
                &format!("<{tag}> `{id}` is an effect: it takes a layer's picture, so it is a node of a <Layer>"),
                el.opening_element.span,
                Some(id),
                None,
                Some("put it in a <Layer>, after its <Draw>, with in={ref(\"draw\")}".into()),
            );
            return;
        };
        let value = el.opening_element.attributes.iter().find_map(|a| match a {
            JSXAttributeItem::Attribute(a) if attr_name(a) == "in" => Some(a),
            _ => None,
        });
        let refs = match value.and_then(|v| v.value.as_ref()) {
            Some(JSXAttributeValue::ExpressionContainer(c)) => match c.expression.as_expression() {
                Some(x) => self.refs(unparen(x), tag, &layer, true),
                None => vec![],
            },
            _ => vec![],
        };
        if self.in_order.contains(&el.span.start) {
            if let Some(a) = value {
                self.error(
                    "node-stage",
                    &format!("<{tag}> `{id}` is an effect of `{layer}`, whose effects run in the order written: it takes no `in`"),
                    a.span,
                    Some(id),
                    Some("in"),
                    Some("take `in` out, and write the effect below the ones it comes after".into()),
                );
            }
        } else if refs.len() != 1 {
            self.error(
                "node-arity",
                &format!("<{tag}> `{id}` takes exactly one picture: a <Draw> or another effect"),
                el.opening_element.span,
                Some(id),
                Some("in"),
                Some("in={ref(\"draw\")}".into()),
            );
        }
        // a displacement's map: one node of the layer
        let map = if tag == "Displace" {
            let value = el.opening_element.attributes.iter().find_map(|a| match a {
                JSXAttributeItem::Attribute(a) if attr_name(a) == "map" => Some(a),
                _ => None,
            });
            let map = match value.and_then(|v| v.value.as_ref()) {
                Some(JSXAttributeValue::ExpressionContainer(c)) => {
                    match c.expression.as_expression() {
                        Some(x) => self.refs(unparen(x), tag, &layer, true),
                        None => vec![],
                    }
                }
                _ => vec![],
            };
            if map.len() != 1 {
                self.error(
                    "node-arity",
                    &format!("<Displace> `{id}` is moved by exactly one map: a node of its layer"),
                    el.opening_element.span,
                    Some(id),
                    Some("map"),
                    Some("map={ref(\"noise\")}".into()),
                );
            }
            map
        } else {
            vec![]
        };
        self.effects.push(Wire {
            output: false,
            id: id.to_owned(),
            span: el.span,
            refs,
            map,
        });
    }

    /// A name an input gives that is no node of the layer: a note's (`note-ref`, a note is never a picture), else
    /// `node-missing` with the nearest node's name.
    fn missing(
        &mut self,
        r: &str,
        said: String,
        span: Span,
        layer: &str,
        param: &str,
        ids: &[&str],
    ) {
        if self.notes.contains(r) {
            self.error(
                "note-ref",
                &format!("`{r}` is a note or a section: read by people and agents, never drawn or taken as an input"),
                span,
                Some(layer),
                Some(param),
                closest(r, ids).map(|c| format!("did you mean ref(\"{c}\")?")),
            );
        } else {
            self.error(
                "node-missing",
                &said,
                span,
                Some(layer),
                Some(param),
                closest(r, ids).map(|c| format!("did you mean ref(\"{c}\")?")),
            );
        }
    }

    /// A `<Note>` (an `id`, its `text` and what it is `about`, anywhere an element is), a `<Section>` (an `id`, a
    /// `title` and what it holds, `of`: the graph view's titled area around nodes) or a `<Marker>` (an `id`, a moment `at` in
    /// seconds and an optional `text`, only straight in the composition): read by people and agents, never drawn
    /// (tsx-format.md, notes and markers). Its attributes are checked; nothing of it reaches the picture.
    fn note(&mut self, el: &JSXElement, tag: &str, parent: &str) {
        let marker = tag == "Marker";
        let section = tag == "Section";
        // what names what it is about: a note's `about`, a section's `of`
        let names = if section { "of" } else { "about" };
        let words = if section { "title" } else { "text" };
        let takes = match tag {
            "Marker" => "`id`, `at` and `text`",
            "Section" => "`id`, `title` and `of`",
            _ => "`id`, `text` and `about`",
        };
        if marker && (self.layer.is_some() || self.in_component || parent != self.top) {
            self.error(
                "marker-place",
                &format!("<Marker> is written straight in the composition, not inside `{parent}`"),
                el.opening_element.name.span(),
                Some(parent),
                None,
                Some("move it beside the layers, under <Composition>".into()),
            );
        }
        let mut id = None;
        let mut at = None;
        for a in &el.opening_element.attributes {
            let JSXAttributeItem::Attribute(a) = a else {
                self.error(
                    "not-literal",
                    &format!("<{tag}> takes {takes}, written out"),
                    a.span(),
                    Some(parent),
                    None,
                    None,
                );
                continue;
            };
            let name = attr_name(a);
            match (name.as_str(), &a.value) {
                ("id", Some(JSXAttributeValue::StringLiteral(s)))
                    if !s.value.as_str().unwrap_or("").is_empty() =>
                {
                    id = s.value.as_str().map(str::to_owned)
                }
                (n, Some(JSXAttributeValue::StringLiteral(_))) if n == words => {}
                (n, Some(JSXAttributeValue::ExpressionContainer(c))) if !marker && n == names => {
                    if let Some(x) = c.expression.as_expression() {
                        let x = unparen(x);
                        let one = !matches!(x, Expression::ArrayExpression(_));
                        let layer = self.layer.clone();
                        for (r, span) in self.refs(x, tag, parent, one) {
                            self.abouts.push((layer.clone(), r, span, section));
                        }
                    }
                }
                ("at", Some(value)) if marker => {
                    at = match value {
                        JSXAttributeValue::StringLiteral(s) => {
                            s.value.as_str().and_then(|s| frame_seconds(s, self.rate))
                        }
                        JSXAttributeValue::ExpressionContainer(c) => c
                            .expression
                            .as_expression()
                            .and_then(|x| time(x, self.rate)),
                        _ => None,
                    }
                    .filter(|t| *t >= 0.);
                    if at.is_none() {
                        self.error(
                            "not-literal",
                            r#"<Marker>'s `at` takes non-negative seconds or frames, e.g. at={1.5} or at="45f""#,
                            a.span,
                            Some(parent),
                            Some("at"),
                            None,
                        );
                    }
                }
                (n, _) if n == words => self.error(
                    "not-literal",
                    &format!("<{tag}>'s `{words}` is written as a string: {words}=\"…\""),
                    a.span,
                    Some(parent),
                    Some(words),
                    None,
                ),
                (other, _) => self.error(
                    "unknown-prop",
                    &format!("<{tag}> takes {takes}, not `{other}`"),
                    a.span,
                    Some(parent),
                    Some(&other.to_owned()),
                    None,
                ),
            }
        }
        if let Some(at) = at
            && let Some((_, duration)) = self.clip.first().copied()
            && at > duration
        {
            let mut d = self.diag(
                Severity::Warning,
                "out-of-range",
                format!("<Marker> marks {at} s, past the composition's end at {duration} s; the play bar never reaches it"),
                el.opening_element.span,
            );
            d.element = Some(parent.to_owned());
            d.param = Some("at".into());
            self.out.diagnostics.push(d);
        }
        if marker && at.is_none() {
            self.error(
                "missing-at",
                "<Marker> has no `at`: the moment it marks, in seconds or frames",
                el.opening_element.span,
                Some(parent),
                None,
                Some("add at={0}".into()),
            );
        }
        match id {
            Some(id) => {
                self.notes.insert(id);
            }
            None => {
                let mut d = self.diag(
                    Severity::Error,
                    "missing-id",
                    format!("<{tag}> has no id; every element needs one, so edits and references can find it"),
                    el.opening_element.span,
                );
                d.suggestion = Some(format!("add id=\"{}\"", tag.to_lowercase()));
                self.out.diagnostics.push(d);
            }
        }
    }

    /// Each `about` a `<Note>` wrote names what is there: a node of its own layer, or, straight in the composition,
    /// what the composition holds (`note-about`, with the nearest name).
    fn check_abouts(&mut self, comp: &JSXElement) {
        let top: Vec<String> = comp
            .children
            .iter()
            .filter_map(|c| match c {
                JSXChild::Element(e) => literal_id(e),
                _ => None,
            })
            .collect();
        for (layer, r, span, section) in std::mem::take(&mut self.abouts) {
            let names: Vec<String> = match &layer {
                Some(l) => self
                    .elsewhere
                    .iter()
                    .filter(|(_, at)| *at == l)
                    .map(|(n, _)| n.clone())
                    .collect(),
                None => top.clone(),
            };
            if names.contains(&r) {
                continue;
            }
            let near: Vec<&str> = names.iter().map(String::as_str).collect();
            let place = match &layer {
                Some(l) => format!("a node of layer `{l}`"),
                None => "in the composition".into(),
            };
            self.error(
                if section { "section-of" } else { "note-about" },
                &if section {
                    format!("a <Section> holds `{r}`, which is not {place}")
                } else {
                    format!("a <Note> is about `{r}`, which is not {place}")
                },
                span,
                layer.as_deref(),
                Some(if section { "of" } else { "about" }),
                closest(&r, &near).map(|c| format!("did you mean ref(\"{c}\")?")),
            );
        }
    }

    /// `ref("a")`, or `[ref("a"), ref("b")]` where a list is taken: the ids named, each with where it is written.
    fn one_ref(x: &Expression) -> Option<(String, Span)> {
        let Expression::CallExpression(c) = x else {
            return None;
        };
        let Expression::Identifier(f) = &c.callee else {
            return None;
        };
        if f.name != "ref" || c.arguments.len() != 1 {
            return None;
        }
        match c.arguments[0].as_expression().map(unparen) {
            Some(Expression::StringLiteral(s)) => {
                Some((s.value.as_str().unwrap_or("").to_owned(), c.span))
            }
            _ => None,
        }
    }

    fn refs(&mut self, x: &Expression, tag: &str, layer: &str, one: bool) -> Vec<(String, Span)> {
        let shape = if one {
            "in={ref(\"draw\")}"
        } else {
            "in={[ref(\"a\"), ref(\"b\")]}"
        };
        let items: Vec<&Expression> = match x {
            Expression::ArrayExpression(a) if !one => a
                .elements
                .iter()
                .filter_map(|e| e.as_expression())
                .collect(),
            other => vec![other],
        };
        let mut out = vec![];
        for it in items {
            match Self::one_ref(unparen(it)) {
                Some(r) => out.push(r),
                None => self.error(
                    "bad-ref",
                    &format!("<{tag}>'s `in` names nodes as {shape}"),
                    it.span(),
                    Some(layer),
                    Some("in"),
                    None,
                ),
            }
        }
        out
    }

    /// What a `<Layer>` draws: the nodes its `<Draw>` lists, in that order, when its `<Output>` shows that Draw.
    /// Nothing else is drawn, and each node left out, each name that is not a node above, and a missing Draw or
    /// Output is said where it is written.
    fn drawn(&mut self, el: &JSXElement, layer: &str, nodes: Vec<Node>) -> Vec<Node> {
        let wires = std::mem::take(&mut self.wires);
        let effects = std::mem::take(&mut self.effects);
        let (outs, draws): (Vec<&Wire>, Vec<&Wire>) = wires.iter().partition(|w| w.output);
        // where each node is written, for what comes below what
        let mut at: HashMap<String, u32> = HashMap::new();
        for ch in &el.children {
            if let JSXChild::Element(e) = ch
                && let Some(id) = literal_id(e)
            {
                at.entry(id).or_insert(e.span.start);
            }
        }
        let close = el
            .closing_element
            .as_ref()
            .map(|c| c.span.start)
            .unwrap_or(el.span.end);
        let indent = {
            let line = self.src[..close as usize]
                .rfind('\n')
                .map(|i| i + 1)
                .unwrap_or(0);
            let pad: String = self.src[line..close as usize]
                .chars()
                .take_while(|c| *c == ' ')
                .collect();
            format!("{pad}  ")
        };
        if draws.len() != 1 || outs.len() != 1 {
            let listed: Vec<String> = nodes.iter().map(|n| format!("ref(\"{}\")", n.id)).collect();
            let mut text = String::new();
            if draws.is_empty() {
                text += &format!(
                    "{indent}<Draw id=\"draw\" in={{[{}]}} />\n",
                    listed.join(", ")
                );
            }
            if outs.is_empty() {
                let d = draws.first().map(|w| w.id.as_str()).unwrap_or("draw");
                text += &format!("{indent}<Output id=\"out\" in={{ref(\"{d}\")}} />\n");
            }
            let line_start = self.src[..close as usize]
                .rfind('\n')
                .map(|i| i as u32 + 1)
                .unwrap_or(close);
            let fix = (!text.is_empty()).then(|| Splice {
                start: line_start,
                end: line_start,
                text,
            });
            for (code, n, what) in [
                (
                    "draw-missing",
                    draws.len(),
                    "a <Draw> listing the nodes it stacks",
                ),
                (
                    "output-missing",
                    outs.len(),
                    "an <Output> naming the picture it shows",
                ),
            ] {
                if n == 1 {
                    continue;
                }
                let mut d = self.diag(
                    Severity::Error,
                    code,
                    if n == 0 {
                        format!("<Layer> `{layer}` draws nothing: it has no {}", &what[2..])
                    } else {
                        format!("<Layer> `{layer}` has {n}; it takes exactly one: {what}")
                    },
                    el.opening_element.span,
                );
                d.element = Some(layer.to_owned());
                if n == 0 {
                    d.suggestion = Some(format!("write {what} before </Layer>"));
                    // one splice writes both; it is applied once
                    d.fix = fix.clone();
                    if let Some(f) = fix.clone() {
                        self.fix(f);
                    }
                }
                self.out.diagnostics.push(d);
            }
            return vec![];
        }
        let (draw, out) = (draws[0], outs[0]);
        let ids: Vec<&str> = nodes.iter().map(|n| n.id.as_str()).collect();
        let mut ok = self.unresolved(layer, &nodes, &ids);
        let mut drawn = vec![];
        for (r, span) in &draw.refs {
            match nodes.iter().find(|n| n.id == *r) {
                Some(n) if at.get(r).is_some_and(|a| *a > draw.span.start) => {
                    let _ = n;
                    ok = false;
                    self.error(
                        "node-order",
                        &format!("`{r}` is written below the <Draw> that takes it; an input is written above"),
                        *span,
                        Some(layer),
                        Some("in"),
                        Some(format!("move `{r}` above <Draw>")),
                    );
                }
                Some(n) if n.is_points() => {
                    ok = false;
                    self.error(
                        "node-type",
                        &format!("<Draw> stacks what is drawn; `{r}` is particles"),
                        *span,
                        Some(layer),
                        Some("in"),
                        Some(format!(
                            "draw a node at each one: <Instances id=\"{r}-drawn\" in={{ref(\"{r}\")}} of={{ref(\"dot\")}} />, and list that"
                        )),
                    );
                }
                Some(_) if effects.iter().any(|e| e.id == *r) => {
                    ok = false;
                    self.error(
                        "node-type",
                        &format!(
                            "<Draw> stacks what is drawn; `{r}` is an effect, which takes a picture"
                        ),
                        *span,
                        Some(layer),
                        Some("in"),
                        Some(format!(
                            "take `{r}` out of <Draw>; give it in={{ref(\"{}\")}}",
                            draw.id
                        )),
                    );
                }
                Some(n) => {
                    if n.is_path()
                        && !n.props.contains_key("fill")
                        && !n.props.contains_key("stroke")
                    {
                        let mut d = self.diag(
                            Severity::Warning,
                            "draws-nothing",
                            format!("`{r}` is a Path with no fill or stroke: <Draw> lists it, and it draws nothing"),
                            *span,
                        );
                        d.element = Some(layer.to_owned());
                        d.suggestion = Some(format!(
                            "give `{r}` a fill or a stroke, or take it into a path operation"
                        ));
                        self.out.diagnostics.push(d);
                    }
                    drawn.push(n.clone())
                }
                None => {
                    ok = false;
                    self.missing(
                        r,
                        format!("<Draw> names `{r}`, which is not a node of layer `{layer}`"),
                        *span,
                        layer,
                        "in",
                        &ids,
                    );
                }
            }
        }
        if draw.refs.is_empty() {
            ok = false;
        }
        // what Output shows: Draw, or the last of a chain of effects that starts at Draw, each written above what
        // takes it
        let mut chain: Vec<&Wire> = vec![];
        if let [(r, span)] = out.refs.as_slice() {
            let (mut r, mut span, mut by, mut at) =
                (r.clone(), *span, out.id.clone(), out.span.start);
            loop {
                let above = if r == draw.id {
                    draw.span.start
                } else if let Some(e) = effects.iter().find(|e| e.id == r) {
                    e.span.start
                } else {
                    ok = false;
                    self.error(
                        "node-type",
                        &format!("`{by}` takes a picture; `{r}` is not one (in this layer <Draw> `{}` and the effects after it make one)", draw.id),
                        span,
                        Some(layer),
                        Some("in"),
                        Some(format!("in={{ref(\"{}\")}}", draw.id)),
                    );
                    break;
                };
                if above > at {
                    ok = false;
                    self.error(
                        "node-order",
                        &format!("`{r}` is written below `{by}`, which takes it; an input is written above"),
                        span,
                        Some(layer),
                        Some("in"),
                        Some(format!("move `{r}` above `{by}`")),
                    );
                    break;
                }
                if r == draw.id {
                    break;
                }
                let e = effects.iter().find(|e| e.id == r).unwrap();
                if chain.iter().any(|c| c.id == e.id) {
                    ok = false;
                    break;
                }
                chain.push(e);
                match e.refs.as_slice() {
                    [(next, s)] => {
                        (by, at) = (r.clone(), e.span.start);
                        (r, span) = (next.clone(), *s);
                    }
                    // said where the effect is read
                    _ => {
                        ok = false;
                        break;
                    }
                }
            }
        } else {
            ok = false;
        }
        for e in &effects {
            if !chain.iter().any(|c| c.id == e.id) {
                let mut d = self.diag(
                    Severity::Warning,
                    "unused",
                    format!(
                        "`{}` is not shown: <Output> `{}` does not reach it",
                        e.id, out.id
                    ),
                    e.span,
                );
                d.element = Some(layer.to_owned());
                d.suggestion = Some(format!(
                    "name `{}` in <Output>'s in, or in the effect after it",
                    e.id
                ));
                self.out.diagnostics.push(d);
            }
        }
        if out.span.start < draw.span.start {
            ok = false;
            self.error(
                "node-order",
                &format!(
                    "<Output> `{}` is written above the <Draw> it shows; an input is written above",
                    out.id
                ),
                out.span,
                Some(layer),
                None,
                Some("move <Output> to the end of the layer".into()),
            );
        }
        // each map: a node of this layer that draws (not an effect), written above the effect it moves
        for e in &effects {
            for (r, span) in &e.map {
                match nodes.iter().find(|n| n.id == *r) {
                    None => {
                        ok = false;
                        self.missing(
                            r,
                            format!(
                                "`{}` is moved by `{r}`, which is not a node of layer `{layer}`",
                                e.id
                            ),
                            *span,
                            layer,
                            "map",
                            &ids,
                        );
                    }
                    Some(_) if effects.iter().any(|f| f.id == *r) => {
                        ok = false;
                        self.error(
                            "node-type",
                            &format!("a map is drawn; `{r}` is an effect, which takes a picture"),
                            *span,
                            Some(layer),
                            Some("map"),
                            Some(
                                "name a node above <Draw>: a shape, a <Shader> or an <Image>"
                                    .into(),
                            ),
                        );
                    }
                    Some(_) if at.get(r).is_some_and(|a| *a > e.span.start) => {
                        ok = false;
                        self.error(
                            "node-order",
                            &format!("`{r}` is written below `{}`, which takes it; an input is written above", e.id),
                            *span,
                            Some(layer),
                            Some("map"),
                            Some(format!("move `{r}` above `{}`", e.id)),
                        );
                    }
                    Some(_) => {}
                }
            }
        }
        let taken: std::collections::HashSet<String> = self
            .read
            .iter()
            .filter(|n| takes_in(n.kind) || matches!(n.kind, Kind::Emitter | Kind::Text))
            .flat_map(|n| n.children.iter().map(|c| c.id.clone()))
            .chain(
                effects
                    .iter()
                    .flat_map(|e| e.map.iter().map(|(r, _)| r.clone())),
            )
            .collect();
        let guides: HashSet<_> = nodes
            .iter()
            .filter_map(|n| match n.props.get("motionPath") {
                Some(Param::Fixed(Value::Str(id))) => Some(id),
                _ => None,
            })
            .collect();
        for n in &nodes {
            if guides.contains(&n.id) && !draw.refs.iter().any(|(r, _)| *r == n.id) {
                // A guide is available to its siblings even when Draw leaves its stroke out.
                let mut guide = n.clone();
                guide.props.insert("when", Param::Fixed(Value::Num(0.)));
                drawn.push(guide);
                continue;
            }
            if effects.iter().any(|e| e.id == n.id) {
                continue;
            }
            if !draw.refs.iter().any(|(r, _)| *r == n.id) && !taken.contains(&n.id) {
                let mut d = self.diag(
                    Severity::Warning,
                    "unused",
                    format!(
                        "`{}` is not drawn: <Draw> `{}` does not list it and no node takes it",
                        n.id, draw.id
                    ),
                    at.get(&n.id)
                        .map(|a| Span::new(*a, *a))
                        .unwrap_or(draw.span),
                );
                d.element = Some(layer.to_owned());
                d.suggestion = Some(format!(
                    "add ref(\"{}\") to <Draw>'s in, connect it, or delete it",
                    n.id
                ));
                self.out.diagnostics.push(d);
            }
        }
        if !ok {
            return vec![];
        }
        // each effect grades or blurs what is drawn before it in the layer, in the chain's order from Draw: an
        // adjustment (a `<Grade>` with no children) at the end of the layer
        for e in chain.iter().rev() {
            let Some(n) = nodes.iter().find(|n| n.id == e.id) else {
                continue;
            };
            let map = e
                .map
                .first()
                .and_then(|(r, _)| nodes.iter().find(|m| m.id == *r));
            drawn = through(n, map, drawn);
        }
        drawn
    }

    /// The references that named no node above them in this layer: one below it (`node-order`), one of another layer
    /// (`node-cross-layer`) or none (`node-missing`). False when there were any.
    fn unresolved(&mut self, layer: &str, nodes: &[Node], ids: &[&str]) -> bool {
        for n in nodes {
            self.elsewhere.insert(n.id.clone(), layer.to_owned());
        }
        let pending = std::mem::take(&mut self.pending);
        for (by, r, span) in &pending {
            if ids.contains(&r.as_str()) {
                self.error(
                    "node-order",
                    &format!(
                        "`{r}` is written below `{by}`, which takes it; an input is written above"
                    ),
                    *span,
                    Some(layer),
                    Some("in"),
                    Some(format!("move `{r}` above `{by}`")),
                );
            } else if let Some(other) = self
                .elsewhere
                .get(r)
                .filter(|l| l.as_str() != layer)
                .cloned()
            {
                self.error(
                    "node-cross-layer",
                    &format!("`{by}` takes `{r}`, a node of layer `{other}`; a node takes only nodes of its own layer"),
                    *span,
                    Some(layer),
                    Some("in"),
                    Some("a picture never crosses layers: use a composition or a matte".into()),
                );
            } else {
                self.missing(
                    r,
                    format!("`{by}` names `{r}`, which is not a node of layer `{layer}`"),
                    *span,
                    layer,
                    "in",
                    ids,
                );
            }
        }
        pending.is_empty()
    }
}

/// Takes the layers with an error out of what is drawn, wherever a folder holds them: each draws nothing, and the
/// rest draws as it would without it.
fn drop_broken(nodes: &mut Vec<Node>, broken: &std::collections::HashSet<String>) {
    if broken.is_empty() {
        return;
    }
    nodes.retain(|n| !(n.kind == Kind::Group && n.children.is_empty() && broken.contains(&n.id)));
    for n in nodes.iter_mut().filter(|n| n.kind == Kind::Group) {
        drop_broken(&mut n.children, broken);
    }
}

/// Whether an element of this kind takes its inputs as references, `in={[ref("a"), ref("b")]}`.
fn takes_in(kind: Kind) -> bool {
    matches!(
        kind,
        Kind::Units
            | Kind::Outline
            | Kind::Trim
            | Kind::Union
            | Kind::Intersect
            | Kind::Subtract
            | Kind::Xor
            | Kind::Morph
            | Kind::Repeat
            | Kind::Row
            | Kind::Column
            | Kind::Solver
            | Kind::Instances
    )
}

/// A node made here, not written: what an effect draws as.
fn made(id: String, kind: Kind, props: Props, children: Vec<Node>) -> Node {
    Node {
        id,
        kind,
        props,
        children,
        parent: None,
        motion_path: None,
        matte: None,
        given: None,
        effect_pass: false,
        effect_picture: false,
        track: String::new(),
        page_words: vec![],
        whole: false,
        memo: Memo::default(),
    }
}

/// A file's top-level `const`s that write a value (keys, a number, a colour, a list), by name: where each value is
/// written. Functions and anything exported are not values an attribute names. A value declared with other names in
/// one `const`, or with a type, is not shared either: an editor writing it back would read that statement otherwise
/// (core/tsx-shared.ts), so an attribute naming it is refused, with why.
fn shared_values(
    program: &oxc_ast::ast::Program,
) -> HashMap<String, Result<(u32, u32), &'static str>> {
    let mut out = HashMap::new();
    for st in &program.body {
        if let Statement::VariableDeclaration(v) = st {
            for (name, at) in crate::parse::shared_form(v, &program.comments) {
                out.insert(name.to_string(), at.map(|s| (s.start, s.end)));
            }
        }
    }
    out
}

/// The group of its own an effect puts the picture it takes in.
fn picture_of(effect: &Node, content: Vec<Node>) -> Node {
    let mut picture = made(
        format!("{}:picture", effect.id),
        Kind::Group,
        Props::default(),
        content,
    );
    picture.effect_picture = true;
    picture
}

/// What a layer draws once `effect` has taken the picture `content` draws: a blur, a grade or a shader filter an
/// adjustment after it; a shadow a blurred copy of its shape under it, moved; a glow a blurred copy under it, added;
/// each a group of its own.
fn through(effect: &Node, map: Option<&Node>, mut content: Vec<Node>) -> Vec<Node> {
    let take = |k: &str| effect.props.get(k).cloned();
    let fixed = |v: Value| Param::Fixed(v);
    match effect.kind {
        Kind::Blur => {
            let mut props = Props::default();
            if let Some(r) = take("radius") {
                props.insert("blur", r);
            }
            content.push(made(effect.id.clone(), Kind::Grade, props, vec![]));
            content
        }
        Kind::Glow | Kind::Shadow => {
            let glow = effect.kind == Kind::Glow;
            let picture = picture_of(effect, content);
            let mut props = Props::default();
            props.insert(
                "blur",
                take(if glow { "radius" } else { "blur" }).unwrap_or(fixed(Value::Num(if glow {
                    12.0
                } else {
                    8.0
                }))),
            );
            props.insert(
                "opacity",
                take("opacity").unwrap_or(fixed(Value::Num(if glow { 1.0 } else { 0.5 }))),
            );
            if glow {
                props.insert("blend", fixed(Value::Str("add".into())));
            } else {
                props.insert("x", take("x").unwrap_or(fixed(Value::Num(0.0))));
                props.insert("y", take("y").unwrap_or(fixed(Value::Num(4.0))));
            }
            let mut shape = picture.clone();
            shape.id = format!("{}:shape", effect.id);
            shape.effect_pass = true;
            shape.effect_picture = false;
            let color = take("color").or((!glow).then(|| fixed(Value::Str("#000000".into()))));
            let copy = match color {
                // the picture's alpha, in one colour: a colour as large as anything is drawn, through it
                Some(color) => {
                    props.insert("mask", fixed(Value::Str("alpha".into())));
                    let mut fill = Props::default();
                    fill.insert("w", fixed(Value::Num(1e5)));
                    fill.insert("h", fixed(Value::Num(1e5)));
                    fill.insert("fill", color);
                    let mut color = made(format!("{}:color", effect.id), Kind::Rect, fill, vec![]);
                    color.effect_pass = true;
                    made(effect.id.clone(), Kind::Group, props, vec![shape, color])
                }
                None => made(effect.id.clone(), Kind::Group, props, vec![shape]),
            };
            // both laid under the picture: a shadow seen where it is moved out, a glow (added) around its edges
            vec![copy, picture]
        }
        Kind::Displace => {
            // the map, drawn first in its own texture, moves what follows it (a group masked by it, as a mask is)
            let Some(map) = map else { return content };
            let mut props = Props::default();
            props.insert("mask", fixed(Value::Str("displace".into())));
            props.insert("displaceX", take("x").unwrap_or(fixed(Value::Num(10.0))));
            props.insert("displaceY", take("y").unwrap_or(fixed(Value::Num(10.0))));
            let mut m = map.clone();
            m.id = format!("{}:map", effect.id);
            // the picture in a group of its own: an adjustment in it (a grade or a filter before this effect)
            // takes what is drawn before it in its container, which would otherwise be the map too
            let picture = picture_of(effect, content);
            vec![made(
                effect.id.clone(),
                Kind::Group,
                props,
                vec![m, picture],
            )]
        }
        Kind::Shader => {
            // marked a filter: an adjustment drawing what is before it through its shader, not a box of its own
            let mut filter = effect.clone();
            filter.props.insert(FILTER, fixed(Value::Bool(true)));
            content.push(filter);
            content
        }
        _ => {
            content.push(effect.clone());
            content
        }
    }
}

/// The prop a `<Shader in={ref(..)}>` is marked with once it is drawn as its layer's filter.
const FILTER: &str = "moga:filter";
/// Set only on the group that holds an imported composition. Absence means inherit.
const SRGB: &str = "moga:srgb";

impl Node {
    /// Particles: what an `<Emitter>` or a `<Solver>` makes, drawn only by an `<Instances>`.
    fn is_points(&self) -> bool {
        matches!(self.kind, Kind::Emitter | Kind::Solver)
    }

    /// An adjustment: a `<Grade>` with no children, or a shader filter; it opens a layer for what is drawn before it in
    /// its container and closes it where it stands.
    fn adjusts(&self) -> bool {
        (self.kind == Kind::Grade && self.children.is_empty())
            || (self.kind == Kind::Shader && self.props.contains_key(FILTER))
    }
}

/// Whether this element is an effect of a layer: it takes a picture (`in={ref("draw")}`) and gives one.
fn is_effect(kind: Kind, takes_picture: bool) -> bool {
    matches!(
        kind,
        Kind::Blur | Kind::Glow | Kind::Shadow | Kind::Displace
    ) || (matches!(kind, Kind::Grade | Kind::Shader) && takes_picture)
}

/// Whether a node of this kind takes what is drawn (a copy or a layout of it), not Paths.
fn takes_drawn(kind: Kind) -> bool {
    matches!(kind, Kind::Repeat | Kind::Units | Kind::Row | Kind::Column)
}

/// Where line `n` (from 1) of a `<Shader>`'s `frag` is written, its indent left out.
fn frag_line(e: &JSXElement, n: usize) -> Option<Span> {
    frag_span(e, |i, _| i == n)
}

fn frag_span(e: &JSXElement, matches: impl Fn(usize, &str) -> bool) -> Option<Span> {
    let value = e.opening_element.attributes.iter().find_map(|a| match a {
        JSXAttributeItem::Attribute(a) if attr_name(a) == "frag" => a.value.as_ref(),
        _ => None,
    })?;
    let (start, raw) = match value {
        JSXAttributeValue::StringLiteral(s) => (s.span.start + 1, s.value.as_str()?.to_owned()),
        JSXAttributeValue::ExpressionContainer(c) => {
            match c.expression.as_expression().map(unparen)? {
                Expression::TemplateLiteral(tl) if tl.quasis.len() == 1 => {
                    let q = &tl.quasis[0];
                    (q.span.start, q.value.raw.to_string())
                }
                Expression::StringLiteral(s) => (s.span.start + 1, s.value.as_str()?.to_owned()),
                _ => return None,
            }
        }
        _ => return None,
    };
    let mut at = 0usize;
    for (i, line) in raw.split('\n').enumerate() {
        if matches(i + 1, line) {
            let pad = line.len() - line.trim_start().len();
            let text = line.trim();
            let from = start + (at + pad) as u32;
            return Some(Span::new(from, from + text.len().max(1) as u32));
        }
        at += line.len() + 1;
    }
    None
}

/// Where the attribute `name` of an element is written.
fn attr_span(e: &JSXElement, name: &str) -> Option<Span> {
    e.opening_element.attributes.iter().find_map(|a| match a {
        JSXAttributeItem::Attribute(a) if attr_name(a) == name => Some(a.span),
        _ => None,
    })
}

fn has_attr(e: &JSXElement, name: &str) -> bool {
    e.opening_element
        .attributes
        .iter()
        .any(|a| matches!(a, JSXAttributeItem::Attribute(a) if attr_name(a) == name))
}

impl Compiler<'_, '_> {
    /// A node's inputs, when it names them (`in={[ref("ring"), ref("bar")]}`): each written above it in its layer, as
    /// many as it takes; a path operation's each a Path, a copy's or a layout's anything drawn, in order. `None` when it
    /// has no `in` (its children are its inputs, the older form).
    fn inputs(&mut self, el: &JSXElement, kind: Kind, tag: &str, id: &str) -> Option<Vec<Node>> {
        if !takes_in(kind) {
            return None;
        }
        let value = el.opening_element.attributes.iter().find_map(|a| match a {
            JSXAttributeItem::Attribute(a) if attr_name(a) == "in" => Some(a),
            _ => None,
        })?;
        let Some(layer) = self.layer.clone() else {
            self.error(
                "bad-ref",
                &format!("<{tag}> `{id}` names its inputs, which only a node in a <Layer> does"),
                value.span,
                Some(id),
                Some("in"),
                Some("put it and its inputs in a <Layer>, or write the inputs inside it".into()),
            );
            return Some(vec![]);
        };
        let refs = match &value.value {
            Some(JSXAttributeValue::ExpressionContainer(c)) => match c.expression.as_expression() {
                Some(x) => self.refs(unparen(x), tag, &layer, false),
                None => vec![],
            },
            _ => {
                self.error(
                    "bad-ref",
                    &format!("<{tag}>'s `in` names nodes as in={{[ref(\"a\"), ref(\"b\")]}}"),
                    value.span,
                    Some(id),
                    Some("in"),
                    None,
                );
                vec![]
            }
        };
        let mut taken = vec![];
        let particles = matches!(kind, Kind::Solver | Kind::Instances);
        for (r, span) in &refs {
            match self.read.iter().find(|n| n.id == *r) {
                Some(n) if particles != n.is_points() => self.error(
                    "node-type",
                    &if particles {
                        format!("<{tag}> `{id}` takes particles; `{r}` is not (an <Emitter> or a <Solver> makes them)")
                    } else {
                        format!("<{tag}> `{id}` takes what is drawn; `{r}` is particles, drawn by an <Instances>")
                    },
                    *span,
                    Some(id),
                    Some("in"),
                    None,
                ),
                Some(n) if kind == Kind::Outline && n.kind != Kind::Text => self.error(
                    "node-type",
                    &format!("<Outline> `{id}` takes a <Text>; `{r}` is not one"),
                    *span,
                    Some(id),
                    Some("in"),
                    None,
                ),
                Some(n) if kind == Kind::Outline => taken.push(n.clone()),
                Some(n) if !takes_drawn(kind) && !particles && !n.is_path() => self.error(
                    "node-type",
                    &format!("<{tag}> `{id}` takes Paths; `{r}` is not one"),
                    *span,
                    Some(id),
                    Some("in"),
                    Some(
                        "a shape, a Path or a path operation is a Path; text and copies are not"
                            .into(),
                    ),
                ),
                Some(n) => taken.push(n.clone()),
                None => self.pending.push((id.to_owned(), r.clone(), *span)),
            }
        }
        let n = refs.len();
        let (least, most, says) = match kind {
            Kind::Subtract => (2, usize::MAX, "two or more Paths: the first minus the rest"),
            Kind::Morph => (2, 2, "exactly two Paths: from and to"),
            Kind::Repeat => (
                1,
                usize::MAX,
                "one or more nodes: what each copy draws, in order",
            ),
            Kind::Units => (
                1,
                usize::MAX,
                "one or more nodes: what each unit draws, in order",
            ),
            Kind::Row | Kind::Column => (
                1,
                usize::MAX,
                "one or more nodes: what it lays out, in order",
            ),
            Kind::Solver | Kind::Instances => (1, 1, "exactly one set of particles"),
            Kind::Outline => (1, 1, "exactly one <Text>"),
            Kind::Trim => (1, 1, "exactly one Path"),
            _ => (1, usize::MAX, "one or more Paths"),
        };
        if n < least || n > most {
            self.error(
                "node-arity",
                &format!("<{tag}> `{id}` takes {says}; it names {n}"),
                value.span,
                Some(id),
                Some("in"),
                None,
            );
        }
        if kind == Kind::Instances {
            taken.extend(self.instanced(el, id, &layer));
        }
        Some(taken)
    }

    /// A `<Units>`'s text, first among its children: the `<Text>` its `of` names (in a `<Layer>`), or the first it holds.
    fn unit_source(&mut self, el: &JSXElement, id: &str, children: &mut Vec<Node>) {
        let is_text = |n: &Node| n.kind == Kind::Text;
        if !self.named_source(
            el,
            id,
            children,
            ("Units", "of", "splits a text", "a <Text>"),
            is_text,
        ) && children.first().is_none_or(|c| !is_text(c))
        {
            self.error(
                "node-arity",
                &format!("<Units> `{id}` splits a text: name it in `of`, or write the <Text> as its first child"),
                el.opening_element.span,
                Some(id),
                Some("of"),
                None,
            );
        }
    }

    /// The path an `<Emitter>` gives birth on, its only child: the one its `from` names (in a `<Layer>`), or the one it
    /// holds. With none it emits from its point.
    fn emitter_source(&mut self, el: &JSXElement, id: &str, children: &mut Vec<Node>) {
        let named = self.named_source(
            el,
            id,
            children,
            ("Emitter", "from", "emits from a path", "a Path"),
            Node::is_path,
        );
        if !named && (children.len() > 1 || children.first().is_some_and(|c| !c.is_path())) {
            self.error(
                "node-type",
                &format!(
                    "<Emitter> `{id}` emits from one path: hold one shape, or name it in `from`"
                ),
                el.opening_element.span,
                Some(id),
                Some("from"),
                None,
            );
        }
    }

    /// A node a `<Units>` or an `<Emitter>` reads by `attr` in a `<Layer>`, put first among its children. False when it
    /// names none.
    fn named_source(
        &mut self,
        el: &JSXElement,
        id: &str,
        children: &mut Vec<Node>,
        (tag, attr, does, kind): (&str, &str, &str, &str),
        fits: impl Fn(&Node) -> bool,
    ) -> bool {
        let Some(value) = el.opening_element.attributes.iter().find_map(|a| match a {
            JSXAttributeItem::Attribute(a) if attr_name(a) == attr => Some(a),
            _ => None,
        }) else {
            return false;
        };
        let Some(layer) = self.layer.clone() else {
            self.error(
                "bad-ref",
                &format!("<{tag}> `{id}` names what it reads in `{attr}`, which only a node in a <Layer> does"),
                value.span,
                Some(id),
                Some(attr),
                Some(format!("write {kind} as its first child")),
            );
            return true;
        };
        let refs = match &value.value {
            Some(JSXAttributeValue::ExpressionContainer(c)) => match c.expression.as_expression() {
                Some(x) => self.refs(unparen(x), tag, &layer, true),
                None => vec![],
            },
            _ => vec![],
        };
        let [(r, span)] = refs.as_slice() else {
            self.error(
                "node-arity",
                &format!("<{tag}> `{id}` {does}: name exactly one in `{attr}`"),
                value.span,
                Some(id),
                Some(attr),
                Some(format!("{attr}={{ref(\"name\")}}")),
            );
            return true;
        };
        match self.read.iter().find(|n| n.id == *r) {
            Some(n) if fits(n) => children.insert(0, n.clone()),
            Some(_) => self.error(
                "node-type",
                &format!("<{tag}> `{id}` {does}; `{r}` is not {kind}"),
                *span,
                Some(id),
                Some(attr),
                None,
            ),
            None => self.pending.push((id.to_owned(), r.clone(), *span)),
        }
        true
    }

    /// What an `<Instances>` draws at each particle: the one node its `of` names, written above it.
    fn instanced(&mut self, el: &JSXElement, id: &str, layer: &str) -> Option<Node> {
        let value = el.opening_element.attributes.iter().find_map(|a| match a {
            JSXAttributeItem::Attribute(a) if attr_name(a) == "of" => Some(a),
            _ => None,
        });
        let refs = match value.and_then(|v| v.value.as_ref()) {
            Some(JSXAttributeValue::ExpressionContainer(c)) => match c.expression.as_expression() {
                Some(x) => self.refs(unparen(x), "Instances", layer, true),
                None => vec![],
            },
            _ => vec![],
        };
        let [(r, span)] = refs.as_slice() else {
            self.error(
                "node-arity",
                &format!(
                    "<Instances> `{id}` draws exactly one node at each particle: name it in `of`"
                ),
                el.opening_element.span,
                Some(id),
                Some("of"),
                Some("of={ref(\"dot\")}".into()),
            );
            return None;
        };
        match self.read.iter().find(|n| n.id == *r) {
            Some(n) if n.is_points() => {
                self.error(
                    "node-type",
                    &format!(
                        "<Instances> `{id}` draws a node at each particle; `{r}` is particles"
                    ),
                    *span,
                    Some(id),
                    Some("of"),
                    None,
                );
                None
            }
            Some(n) => Some(n.clone()),
            None => {
                self.pending.push((id.to_owned(), r.clone(), *span));
                None
            }
        }
    }
}

/// An element's `id="…"`, as written.
fn literal_id(e: &JSXElement) -> Option<String> {
    e.opening_element.attributes.iter().find_map(|a| match a {
        JSXAttributeItem::Attribute(a) if attr_name(a) == "id" => match &a.value {
            Some(JSXAttributeValue::StringLiteral(s)) => s.value.as_str().map(str::to_owned),
            _ => None,
        },
        _ => None,
    })
}

/// Why a `<Layer>` cannot hold an element with this tag, if it cannot: a layer holds nodes (shapes, text, path
/// operations, copies and layout), never a picture, a sound, a control or another layer.
fn layer_refuses(tag: &str) -> Option<&'static str> {
    match tag {
        "Layer" => Some("a layer is never inside a layer"),
        "Video" | "Image" => Some("a picture is a layer of its own"),
        "Audio" => Some("a sound is a layer of its own"),
        "Camera" | "Null" => Some("a control is a layer of its own"),
        "Composition" => Some("a composition is a file of its own, imported as a layer"),
        _ => None,
    }
}

/// An element's outline, worked out once when neither it nor anything under it changes with time. A copy starts empty.
#[derive(Default)]
pub struct Memo(
    std::sync::OnceLock<bool>,
    std::sync::OnceLock<(Arc<BezPath>, u64)>,
    /// a sketch of which names its props has (see `seen`): most names a frame asks for are not there, and this says
    /// so without hashing them
    std::sync::OnceLock<u64>,
    /// Arc lengths of an unchanging guide in its own coordinates.
    std::sync::OnceLock<Box<Flat>>,
    /// its steady key, when it draws the same at every time it is drawn (`steady`)
    std::sync::OnceLock<Option<u128>>,
    /// An `<Emitter>`'s births so far under a keyed `rate`: how many were born by each step of its own time
    /// (`particle_limit::Table`), grown as later times are asked for; one table for a rate of the time alone, one
    /// for each copy and unit a rate reading `i` or a unit is read in
    std::sync::Mutex<HashMap<[u64; 3], particle_limit::Table>>,
    /// what a picture with effects draws, on its own clock (`Node::layered`)
    std::sync::OnceLock<Vec<Node>>,
);

/// A name's bit in `Memo`'s sketch of an element's prop names.
#[inline(always)]
fn seen(k: &str) -> u64 {
    let b = k.as_bytes();
    let (first, last) = (
        *b.first().unwrap_or(&0) as u32,
        *b.last().unwrap_or(&0) as u32,
    );
    1 << ((b.len() as u32 * 7 + first * 3 + last) & 63)
}

impl Clone for Memo {
    fn clone(&self) -> Self {
        Self::default()
    }
}

impl std::fmt::Debug for Memo {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Memo")
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Num(f64),
    Str(String),
    Bool(bool),
    /// SVG path data, parsed once when the source is compiled, and the key it is cached under
    Path(Arc<BezPath>, u64),
    Transition {
        duration: f64,
        ease: Arc<Ease>,
    },
    /// points in space, x y z (z 0 when left out)
    Points(Arc<Vec<[f64; 3]>>),
    BoxShadow(Arc<[crate::paint::BoxShadow]>),
    Dash(Arc<[f64]>),
    Taper(Arc<Taper>),
    Attractor {
        x: f64,
        y: f64,
        strength: f64,
    },
    Marks(Arc<Vec<(String, String)>>),
    Pixels(f64),
    /// a share of the element's own size: `anchorX="50%"` on a text
    Share(f64),
    /// a spring by its stiffness and damping ratio (`followSpring={{ bounce: 0.2, duration: 0.6 }}`)
    Spring {
        k: f64,
        z: f64,
    },
}

#[derive(Debug, Clone)]
pub enum Param {
    Fixed(Value),
    Keys(Vec<Key>),
    /// a position's keys along a motion path (`position`), read as `x` and `y`
    Path(Arc<Motion>),
    /// `t => 540 + 40 * sin(t * 2)`: drawn every frame, shown in the timeline, not draggable
    Expr(Program),
    /// inside a component: a string or colour parameter, by its index, filled in by each instance
    Arg(usize),
    Colors(Vec<ColorKey>),
    Steps(Vec<(f64, Value)>),
    /// path data with numbers worked out in it: `` d={`M${ax},${ay} Q${cx},${cy} ${bx},${by}`} ``
    PathOf(Arc<PathOf>),
    /// outline keyframes, `d={[{ at: 0, value: "M…" }, …]}`: each anchor and handle moves from key to key
    Outlines(Arc<Vec<OutlineKey>>),
    /// `side === "right" ? "#e53935" : accent`: one of two colours (each may be another choice), by a number not 0
    ColorIf(Arc<(Program, Param, Param)>),
    /// `(t, p) => mix("#f06", "#0af", p.u)`, `t => hsl(t * 90, 0.8, 0.6)`: a colour worked out each frame, copy or unit
    ColorFn(Arc<ColorExpr>),
    /// `(t, p) => pick(rand(p.i) * 3, "Serif", "Mono", "Black")`: one of some words (a font), by a number worked out
    Pick(Arc<(Program, Vec<String>)>),
}

/// A colour computed from numbers: a colour written as itself (or a token, a parameter, a choice), built from its
/// channels, two mixed, or one of two.
#[derive(Debug, Clone)]
pub enum ColorExpr {
    Of(Param),
    /// `hsl(h, s, l)` (h in degrees, s and l 0 to 1), `oklch(l, c, h)`, `rgb(r, g, b)` (0 to 255); an alpha 0 to 1 last
    Hsl([Program; 4]),
    Oklch([Program; 4]),
    Rgb([Program; 4]),
    /// `mix(a, b, k)`: k of the way from a to b, in OKLab (as a person sees the in-between)
    Mix(Box<ColorExpr>, Box<ColorExpr>, Program),
    If(Program, Box<ColorExpr>, Box<ColorExpr>),
}

/// A template of path data: the text between the numbers, and each number's expression (one fewer).
#[derive(Debug, Clone, PartialEq)]
pub struct PathOf {
    parts: Vec<String>,
    values: Vec<Program>,
}

impl PathOf {
    fn map(&self, f: impl Fn(&Program) -> Program) -> Param {
        Param::PathOf(Arc::new(PathOf {
            parts: self.parts.clone(),
            values: self.values.iter().map(f).collect(),
        }))
    }

    fn still(&self) -> bool {
        self.values
            .iter()
            .all(|p| !p.uses_t && !p.uses_i && !p.uses_arg && !p.uses_u)
    }

    /// The path data at `at`, each number to a thousandth.
    fn text(&self, at: &At) -> String {
        let mut out = String::new();
        for (n, part) in self.parts.iter().enumerate() {
            out.push_str(part);
            if let Some(p) = self.values.get(n) {
                let v = p.run_unit(at.t, at.i, at.unit);
                out.push_str(&fmt_num((v * 1000.0).round() / 1000.0));
            }
        }
        out
    }
}

/// A text's white space as CSS `white-space: pre-line` shows it: each run of spaces and tabs is one space, a line
/// break stays a line break, and the spaces at either end of a line go.
pub fn collapse_spaces(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut space = false;
    for ch in text.chars() {
        match ch {
            ' ' | '\t' | '\x0c' => space = true,
            '\r' => {}
            '\n' => {
                out.push('\n');
                space = false;
            }
            _ => {
                if space && !out.is_empty() && !out.ends_with('\n') {
                    out.push(' ');
                }
                out.push(ch);
                space = false;
            }
        }
    }
    out
}

/// The easing and colour space apply to the segment ending at this key.
#[derive(Debug, Clone)]
pub struct ColorKey {
    pub at: f64,
    pub raw: String,
    value: KeyColor,
    ease: Ease,
    space: KeySpace,
}

/// A colour or gradient key. Resolve tokens in the scheme and theme being drawn.
#[derive(Debug, Clone, PartialEq)]
pub enum KeyColor {
    Rgba([f32; 4]),
    Token(Arc<str>),
    /// one in a light theme, another in a dark one: a token of the project's own
    Themed(Arc<[KeyColor; 2]>),
    Gradient(Arc<crate::paint::Gradient>),
}

impl KeyColor {
    fn gradient(&self, css: &str) -> Option<std::borrow::Cow<'_, crate::paint::Gradient>> {
        let Self::Gradient(g) = self else { return None };
        Some(if css.contains('{') || light_dark(css).is_some() {
            std::borrow::Cow::Owned(crate::paint::Gradient::parse(&shown(css)).ok()?)
        } else {
            std::borrow::Cow::Borrowed(g)
        })
    }

    fn rgba(&self) -> Option<[f32; 4]> {
        Some(match self {
            Self::Gradient(_) => return None,
            Self::Rgba(c) => *c,
            Self::Themed(both) => return both[(LOOK.get().1 == Theme::Dark) as usize].rgba(),
            Self::Token(name) => {
                let (scheme, theme) = LOOK.get();
                let v = tokens::color(name, scheme, theme).unwrap_or(0);
                let c = |shift: u32| ((v >> shift) & 0xff) as f32 / 255.0;
                [c(16), c(8), c(0), 1.0]
            }
        })
    }
}

/// A colour as written, with a colour token read in the scheme and theme being drawn.
/// The two colours of a CSS `light-dark(a, b)`.
fn light_dark(css: &str) -> Option<(&str, &str)> {
    let both = css.trim().strip_prefix("light-dark(")?.strip_suffix(')')?;
    let mut depth = 0;
    let (i, _) = both.char_indices().find(|&(_, c)| {
        depth += (c == '(') as i32 - (c == ')') as i32;
        c == ',' && depth == 0
    })?;
    Some((both[..i].trim(), both[i + 1..].trim()))
}

fn shown(css: &str) -> String {
    let (scheme, theme) = LOOK.get();
    // CSS light-dark(a, b): a in a light theme, b in a dark one (either a token or a colour)
    let css = match light_dark(css) {
        Some((_, dark)) if theme == Theme::Dark => dark,
        Some((light, _)) => light,
        None => css,
    };
    if crate::paint::Gradient::is_gradient(css) {
        return with_tokens(css, |name| {
            tokens::resolve(name, scheme, theme).unwrap_or_else(|| "transparent".into())
        });
    }
    tokens::resolve(css, scheme, theme).unwrap_or_else(|| css.to_owned())
}

/// The text with each colour token in it (`{md.sys.color.primary}`) put as `f` gives it: a gradient's stops.
fn with_tokens(css: &str, mut f: impl FnMut(&str) -> String) -> String {
    let mut out = String::new();
    let mut rest = css;
    while let Some(a) = rest.find('{') {
        let Some(b) = rest[a..].find('}') else { break };
        out.push_str(&rest[..a]);
        out.push_str(&f(&rest[a..a + b + 1]));
        rest = &rest[a + b + 1..];
    }
    out.push_str(rest);
    out
}

/// A parameter a component declares (`export const params = { size: { type: "number", default: 80, … } }`), as a
/// geometry node group declares its interface. The id is what keyframes attach to; the name can change.
#[derive(Debug, Clone, Serialize)]
pub struct ParamDecl {
    pub id: String,
    pub name: &'static str,
    #[serde(rename = "type")]
    pub ty: Type,
    pub default: Option<f64>,
    #[serde(rename = "defaultText", skip_serializing_if = "Option::is_none")]
    pub default_text: Option<String>,
    #[serde(rename = "defaultBool", skip_serializing_if = "Option::is_none")]
    pub default_bool: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    /// words a person reads, translated through `locales/`
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub translate: bool,
}

/// A component: its declared parameters and the elements it draws, compiled once and placed by each instance.
#[derive(Debug, Clone)]
pub struct Component {
    pub params: Vec<ParamDecl>,
    pub body: Vec<Node>,
    /// a shader file: its one element is a `<Shader>` that reads `uIn`, so each instance is a filter of its layer
    /// (`<Vignette id="v" in={ref("draw")} amount={0.4} />`), the shader's node itself rather than a group around it
    pub filter: bool,
    /// a composition file placed as one (`Comp::as_component`): its path; none for a component's
    pub composition: Option<String>,
}

/// A name that lives as long as the program: parameter names are keys of a node's props, as built-in names are.
fn intern(s: &str) -> &'static str {
    use std::collections::HashSet;
    use std::sync::{Mutex, OnceLock};
    static NAMES: OnceLock<Mutex<HashSet<&'static str>>> = OnceLock::new();
    let mut set = NAMES
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    if let Some(n) = set.get(s) {
        return n;
    }
    let n: &'static str = Box::leak(s.to_owned().into_boxed_str());
    set.insert(n);
    n
}

/// A premultiplied sRGB colour as a page reads it: straight alpha, each channel 0–255.
fn straight(c: crate::Rgba) -> [u8; 4] {
    let a = c[3].clamp(0.0, 1.0);
    let un = |v: f32| {
        (if a > 0.0 {
            (v / a).clamp(0.0, 1.0)
        } else {
            0.0
        } * 255.0)
            .round() as u8
    };
    [un(c[0]), un(c[1]), un(c[2]), (a * 255.0).round() as u8]
}

/// Text a page parameter writes as a colour (a token, `transparent`, or a CSS colour), not as a string. A token begins
/// it, `{name.of.one}`: JSON and a sentence with a brace in it are strings.
fn looks_like_colour(s: &str) -> bool {
    let s = s.trim();
    let token = s
        .strip_prefix('{')
        .and_then(|s| s.split_once('}'))
        .is_some_and(|(name, _)| {
            !name.is_empty()
                && name
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
        });
    s == "transparent" || token || crate::color(s).is_some()
}

/// A value computed from `t` (seconds). Plain arithmetic and a few pure functions, so a frame still depends on `t` alone.
#[derive(Debug, Clone, PartialEq)]
pub enum Expr {
    Num(f64),
    T,
    /// the index of the copy being drawn, inside `<Repeat>`; 0 elsewhere
    I,
    /// in a split text's unit look (`unitY` …): the unit's index, and how many units there are; `Units` is also how
    /// many copies a `<Repeat>` makes (`p.n`)
    U,
    Units,
    /// inside a `<Units>`: what the unit being drawn is (`UNIT_FIELDS`): its box, its word and line, what it is
    UnitInfo(usize),
    /// a component's declared parameter, by its index; replaced by the value an instance gives it
    Arg(usize),
    /// A layout measurement in the calling scope. Resolve the target before prefixing local ids.
    LayoutArg(usize, usize),
    /// a keyframed value an instance gave a parameter
    Keys(Arc<Vec<Key>>),
    /// The expression's own keys, shifted with its element. Referenced inputs keep their clock.
    LocalKeys(Arc<Vec<Key>>),
    Neg(Box<Expr>),
    Bin(Op, Box<Expr>, Box<Expr>),
    Call(Func, Vec<Expr>),
    /// `c ? a : b`: a where c is true (not 0), else b
    Cond(Box<Expr>, Box<Expr>, Box<Expr>),
    /// a number from a component's string parameter (by its index), worked out when an instance fills it in
    Text(TextFn, usize),
    /// `size("id").w` (h, x, y): an element's size as laid out this frame, and where its row or column lays it (from
    /// the row's centre); 0 until it has been laid out this frame
    Size(Arc<str>, usize),
    /// `positionOf("id").x` (y, z: 0, 1, 2) or `depthOf("id")` (3): where an element is this frame, its centre in its
    /// container, or its distance ahead of the eye of the camera filming there, along its view axis
    Measure(Arc<str>, usize),
    /// `valueAt(t')`: the value's own keyframes at another time (never its expression: that would be state)
    KeysAt(Arc<Vec<Key>>, Box<Expr>),
    /// `loopOut(mode, n)` (true) or `loopIn(mode, n)`: the value's own keyframes repeated past their ends, at `t`
    Loop(Arc<Vec<Key>>, Loop, bool, usize),
    /// `ease(name, s)`: how far an ease has gone at progress s
    Ease(Arc<Ease>, Box<Expr>),
    /// `sum(items, (item, j) => …)`: over a list parameter (by its index), the body once for each item, its item and
    /// index in the two places from `slot`; added up when an instance fills the list in, a size it reads of an element
    /// a `map` draws read from that item's copy
    Sum(usize, usize, Box<Expr>, Listed),
    /// `num(values[j])`: a number from a list parameter's item (by the list's index and the item's), worked out when
    /// an instance fills the list in and the index is known
    TextAt(TextFn, usize, Box<Expr>),
    /// `spanOf("line", "word").x` (y, w, h): a run of a text, its box on the line it starts on from the text box's
    /// top left (a browser's `offsetLeft` … of an inline span); 0 when the text has no such run
    Span(Arc<str>, SpanText, usize),
}

/// The ids of what the component's `map`s draw once for each item: known when its whole body is read, after the sums
/// in it that read them.
type Listed = Arc<std::sync::OnceLock<HashSet<String>>>;

/// Which run of a text `spanOf` reads.
#[derive(Debug, Clone, PartialEq)]
pub enum SpanText {
    /// each looked for after the one before; the last is the run
    Found(Arc<[String]>),
    /// a string parameter, by its index, until an instance fills it in
    Arg(usize),
    /// item i of a list parameter (by its index), each item before it looked for first
    Item(usize, Box<Expr>),
}

/// Where a component's own `duration` and `start` are among an instance's values: its last two, after its parameters
/// and whatever a `map` or `sum` puts in between.
const ARG_DURATION: usize = usize::MAX - 1;
const ARG_START: usize = usize::MAX;

/// The id of what holds a `map`'s template until an instance copies it (`Node::filled`).
const EACH: &str = "\u{0}each";

/// The numbers written in a text, in order: `-12.5` in "x -12.5px" (a sign only right before the digits).
fn numbers_in(s: &str) -> impl Iterator<Item = f64> + '_ {
    let b = s.as_bytes();
    let mut i = 0;
    std::iter::from_fn(move || {
        while i < b.len() {
            let start = i;
            let neg = b[i] == b'-'
                && b.get(i + 1)
                    .is_some_and(|c| c.is_ascii_digit() || *c == b'.');
            let mut j = i + neg as usize;
            let digits = |j: &mut usize| {
                let from = *j;
                while *j < b.len() && b[*j].is_ascii_digit() {
                    *j += 1;
                }
                *j > from
            };
            let whole = digits(&mut j);
            let frac = j < b.len() && b[j] == b'.' && {
                let mut k = j + 1;
                let f = digits(&mut k);
                if f {
                    j = k;
                }
                f
            };
            if whole || frac {
                i = j;
                return s[start..j].parse().ok();
            }
            i += 1;
        }
        None
    })
}

/// Retain time-varying nonnumeric arguments until they reach the node that samples them.
#[derive(Debug, Clone, Default)]
struct TextArg {
    base: String,
    track: Option<Param>,
}

/// Every word a fixed or stepped string attribute takes over time.
fn words(param: Option<&Param>) -> Vec<&str> {
    match param {
        Some(Param::Fixed(Value::Str(s))) => vec![s.as_str()],
        Some(Param::Steps(keys)) => keys
            .iter()
            .filter_map(|(_, v)| match v {
                Value::Str(s) => Some(s.as_str()),
                _ => None,
            })
            .collect(),
        _ => vec![],
    }
}

/// A space whose reading decodes a file's own codes: a camera Log space (a colour interpretation id, which is also a
/// colour space transform's built-in space) or a space of the project's colour configuration (`ocio:<name>`).
fn decodes_codes(space: &str) -> bool {
    (space != "working" && space != "inherit" && CST_SPACES.contains(&space))
        || space.strip_prefix("ocio:").is_some_and(|n| !n.is_empty())
}

fn step_at(keys: &[(f64, Value)], t: f64) -> Option<&Value> {
    keys.iter()
        .rev()
        .find(|(at, _)| *at <= t)
        .or_else(|| keys.first())
        .map(|k| &k.1)
}

/// A list parameter's items, as an instance holds them: joined by the unit separator.
const LIST_SEP: char = '\u{1f}';

fn list_items(s: &str) -> Vec<&str> {
    if s.is_empty() {
        vec![]
    } else {
        s.split(LIST_SEP).collect()
    }
}

/// The values an instance gives, with one copy of a `map` or `sum` in the two places from `slot`: its item and its
/// index.
fn with_item(
    args: &[Expr],
    texts: &[TextArg],
    slot: usize,
    item: &str,
    n: usize,
) -> (Vec<Expr>, Vec<TextArg>) {
    let mut args = args.to_vec();
    let mut texts = texts.to_vec();
    let at = slot.min(args.len().saturating_sub(2));
    args.splice(at..at, [Expr::Num(0.0), Expr::Num(n as f64)]);
    let at = slot.min(texts.len());
    texts.splice(
        at..at,
        [item.to_owned(), n.to_string()].map(|base| TextArg { base, track: None }),
    );
    (args, texts)
}

/// One unit of a text as a `<Units>` splits it: its bytes, its box from the text box's top left, the word and line it
/// is in, and what it is.
struct UnitRun {
    range: [usize; 2],
    at: [f64; 4],
    word: usize,
    line: usize,
    punct: bool,
    cjk: bool,
}

/// A text's units, split by character (`chars`), by word (`words`), Chinese, Japanese and Korean by character and the
/// rest by word (`auto`), or by laid-out line (`lines`), white space in none; `span` measures a run's box.
fn unit_runs(text: &str, split: &str, span: impl Fn([usize; 2]) -> [f64; 4]) -> Vec<UnitRun> {
    let mut runs: Vec<[usize; 2]> = vec![];
    let mut words: Vec<usize> = vec![];
    let (mut word, mut in_word, mut start) = (0usize, false, 0usize);
    let by_char = split == "chars" || split == "lines";
    for (i, c) in text.char_indices() {
        let end = i + c.len_utf8();
        if c.is_whitespace() {
            if in_word {
                if !by_char {
                    runs.push([start, i]);
                    words.push(word);
                }
                word += 1;
            }
            in_word = false;
            continue;
        }
        let alone = by_char || (split == "auto" && is_cjk(c));
        if alone {
            if in_word && !by_char {
                runs.push([start, i]);
                words.push(word);
                word += 1;
                in_word = false;
            }
            runs.push([i, end]);
            words.push(word);
            if split == "auto" {
                word += 1;
            } else {
                in_word = true;
            }
        } else if !in_word {
            in_word = true;
            start = i;
        }
    }
    if in_word && !by_char {
        runs.push([start, text.len()]);
        words.push(word);
    }
    let boxes: Vec<[f64; 4]> = runs.iter().map(|r| span(*r)).collect();
    // lines by where each run's box sits: a new line wherever one starts below the last
    let mut lines = Vec::with_capacity(runs.len());
    let (mut line, mut top) = (0usize, None::<f64>);
    for b in &boxes {
        match top {
            Some(y) if b[1] > y + b[3].max(1.0) * 0.5 => {
                line += 1;
                top = Some(b[1]);
            }
            None => top = Some(b[1]),
            _ => {}
        }
        lines.push(line);
    }
    let mut out: Vec<UnitRun> = runs
        .iter()
        .zip(&boxes)
        .zip(words.iter().zip(&lines))
        .map(|((r, b), (w, l))| {
            let s = &text[r[0]..r[1]];
            UnitRun {
                range: *r,
                at: *b,
                word: *w,
                line: *l,
                punct: s.chars().all(|c| {
                    c.is_ascii_punctuation()
                        || matches!(
                            c,
                            '，' | '。'
                                | '、'
                                | '！'
                                | '？'
                                | '：'
                                | '；'
                                | '“'
                                | '”'
                                | '‘'
                                | '’'
                                | '（'
                                | '）'
                                | '《'
                                | '》'
                                | '…'
                                | '—'
                        )
                }),
                cjk: s.chars().any(is_cjk),
            }
        })
        .collect();
    if split == "lines" {
        // one unit a line: from its first run to its last, its box around theirs
        let mut merged: Vec<UnitRun> = vec![];
        for u in out {
            match merged.last_mut() {
                Some(m) if m.line == u.line => {
                    let (x0, y0) = (m.at[0].min(u.at[0]), m.at[1].min(u.at[1]));
                    let (x1, y1) = (
                        (m.at[0] + m.at[2]).max(u.at[0] + u.at[2]),
                        (m.at[1] + m.at[3]).max(u.at[1] + u.at[3]),
                    );
                    m.at = [x0, y0, x1 - x0, y1 - y0];
                    m.range[1] = u.range[1];
                    m.punct &= u.punct;
                    m.cjk |= u.cjk;
                }
                _ => merged.push(UnitRun { word: u.line, ..u }),
            }
        }
        out = merged;
    }
    out
}

/// What `p` reads of the unit a `<Units>` is drawing, by name: its box's centre from the text's place and its size,
/// the word and line it is in (from 0), and 1 when it is a punctuation mark or a Chinese, Japanese or Korean character.
/// A particle shares x and y with a text unit and supplies the last four fields.
const UNIT_FIELDS: [&str; 12] = [
    "x", "y", "w", "h", "word", "line", "punct", "cjk", "age", "life", "vx", "vy",
];

/// The unit a `<Units>` is drawing: its own text, what `p` reads of it (`UNIT_FIELDS`), and the text it is a unit of,
/// whose look a `<Text>` in it with no `text` of its own takes.
pub(crate) struct UnitNow {
    text: String,
    info: [f64; UNIT_FIELDS.len()],
    /// the text it is a unit of; none for a particle, whose `p.x`, `p.y` are where it was born
    source: Option<std::rc::Rc<Item>>,
}

thread_local! {
    /// inside a `<Units>`: the unit being drawn
    static UNIT: std::cell::RefCell<Option<UnitNow>> = const { std::cell::RefCell::new(None) };
    /// the scheme and theme of the composition being drawn: what its colour tokens read as
    static LOOK: std::cell::Cell<(Scheme, Theme)> = const { std::cell::Cell::new((Scheme { seed: 0, variant: 0 }, Theme::Light)) };
    /// what is laid out so far this frame
    static LAID: std::cell::RefCell<LaidOut> = Default::default();
    /// Which element each `size("id")` read so far in the container being drawn names, none when there is no such
    /// element (an expanded sum can read the same absent copy thousands of times): cleared as `SCOPE` changes.
    static NEAREST: std::cell::RefCell<HashMap<String, Option<*const Node>>> = Default::default();
    /// while the preview asks where elements are drawn: each element's run of items, as it draws it
    static MARKS: std::cell::RefCell<Option<Vec<crate::boxes::Mark>>> = const { std::cell::RefCell::new(None) };
    /// while the preview asks what is under a point: the camera filming the composition (set by the outermost
    /// container drawn, none when it has no perspective camera) and where each element it sees stands in its space
    static SURFACES: std::cell::RefCell<Option<Surfaces>> = const { std::cell::RefCell::new(None) };
    /// the containers being drawn, innermost last, with the time each is at: where `positionOf` and `depthOf` find
    /// the element they name (see `Scope`)
    static SCOPE: std::cell::RefCell<Vec<(*const Node, usize, At)>> = const { std::cell::RefCell::new(Vec::new()) };
    /// how many measures are being worked out inside one another: a guard against a loop the compiler missed
    static MEASURING: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
    /// the one piece of a line in depth being drawn, when its pieces are ordered among the other elements one by one
    static PIECE: std::cell::Cell<Option<usize>> = const { std::cell::Cell::new(None) };
    /// how the frame being drawn measures text (its `Cx`), while it is drawn (see `Drawing`)
    static CX: std::cell::Cell<*const ()> = const { std::cell::Cell::new(std::ptr::null()) };
    /// a text split by line is being laid out to count its lines
    static PROBING: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// while `Comp::frame_lay` draws a frame: what turns a text into its glyphs' outline
    static OUTLINER: std::cell::Cell<Option<*const (dyn Fn(&Item) -> BezPath + 'static)>> = const { std::cell::Cell::new(None) };
}

/// x, y (from its row's centre), w, h of the elements laid out, by id: two containers may each hold one of the same id.
type LaidOut = HashMap<Arc<str>, Vec<(*const Node, [f64; 4])>>;

/// The element `size("id")` names where it is read: the nearest, from the container being drawn outward.
fn nearest(id: &str) -> Option<*const Node> {
    if let Some(n) = NEAREST.with(|m| m.borrow().get(id).copied()) {
        return n;
    }
    let found = SCOPE.with(|s| {
        s.borrow().iter().rev().find_map(|&(ptr, len, _)| {
            // SAFETY: as in `measure_of`
            let siblings = unsafe { std::slice::from_raw_parts(ptr, len) };
            let n = holding(siblings, id, &mut vec![])?;
            let own = (n.id != id).then(|| n.children.iter().find(|c| c.id == id));
            Some(own.flatten().unwrap_or(n) as *const Node)
        })
    });
    NEAREST.with(|m| m.borrow_mut().insert(id.to_owned(), found));
    found
}

/// What is laid out of `id`: of the element `of`, or of any so named when none is found from here.
fn laid_as(id: &str, of: Option<*const Node>) -> Option<[f64; 4]> {
    LAID.with(|m| {
        let m = m.borrow();
        let all = m.get(id)?;
        match of {
            Some(n) => all.iter().find(|(p, _)| *p == n),
            None => all.last(),
        }
        .map(|(_, v)| *v)
    })
}

/// An element's place and size as laid out this frame (`size("id")`). One not laid out yet (drawn after what reads
/// it: a plate under the row it backs) is laid out now, from the containers being drawn: its size, and where its row
/// lays it when its row is laid out with it.
fn laid_of(id: &str, field: usize) -> f64 {
    let of = nearest(id);
    if let Some(v) = laid_as(id, of) {
        return v[field];
    }
    let cx = CX.get();
    let depth = MEASURING.get();
    if of.is_none() || cx.is_null() || depth > 16 {
        return 0.0;
    }
    MEASURING.set(depth + 1);
    // SAFETY: `Drawing` holds the pointer only while the `Cx` it points at is borrowed by the frame being drawn
    let cx = unsafe { &*(cx as *const Cx) };
    let scopes: Vec<(*const Node, usize, At)> = SCOPE.with(|s| s.borrow().clone());
    for &(ptr, len, at) in scopes.iter().rev() {
        // SAFETY: as in `measure_of`
        let siblings = unsafe { std::slice::from_raw_parts(ptr, len) };
        let at = At {
            dx: 0.0,
            dy: 0.0,
            cam: None,
            exposure: None,
            ..at
        };
        if let Some((n, at)) = holder(siblings, id, at) {
            let (size, _) = n.extent(at, cx);
            if n.id == id && laid_as(id, of).is_none() {
                lay(n, None, size);
            }
            break;
        }
    }
    MEASURING.set(depth);
    laid_as(id, of).map_or(0.0, |v| v[field])
}

/// A text's laid-out size as the frame being drawn measures it (its `Cx`), or estimated outside a frame.
fn drawn_text_size(item: &Item) -> [f64; 2] {
    let cx = CX.get();
    if cx.is_null() {
        return Cx {
            paths: &PathCache::default(),
            measure: None,
        }
        .text_size(item);
    }
    // SAFETY: as in `laid_of`
    let cx = unsafe { &*(cx as *const Cx) };
    cx.text_size(item)
}

/// `spanOf`: of the text `id` (before \u{1} in `key`), the box of the last of the runs after it (each looked for
/// after the one before), field x, y, w or h.
fn span_of(key: &str, field: usize) -> f64 {
    let (id, runs) = key.split_once('\u{1}').unwrap_or((key, ""));
    let cx = CX.get();
    let depth = MEASURING.get();
    if cx.is_null() || depth > 16 {
        return 0.0;
    }
    // SAFETY: as in `laid_of`
    let cx = unsafe { &*(cx as *const Cx) };
    fn find<'a>(n: &'a Node, id: &str) -> Option<&'a Node> {
        if n.id == id {
            return Some(n);
        }
        n.children.iter().find_map(|c| find(c, id))
    }
    let scopes: Vec<(*const Node, usize, At)> = SCOPE.with(|s| s.borrow().clone());
    for &(ptr, len, at) in scopes.iter().rev() {
        // SAFETY: as in `measure_of`
        let siblings = unsafe { std::slice::from_raw_parts(ptr, len) };
        let at = At {
            dx: 0.0,
            dy: 0.0,
            cam: None,
            exposure: None,
            ..at
        };
        let Some((n, at)) = holder(siblings, id, at) else {
            continue;
        };
        let Some(n) = find(n, id).filter(|n| n.kind == Kind::Text) else {
            return 0.0;
        };
        MEASURING.set(depth + 1);
        let item = n.text_item(Place::ORIGIN, at);
        MEASURING.set(depth);
        let Item::Text { text, .. } = &item else {
            return 0.0;
        };
        let mut from = 0;
        let mut run = None;
        for w in list_items(runs).into_iter().filter(|w| !w.is_empty()) {
            let Some(i) = text.get(from..).and_then(|rest| rest.find(w)) else {
                return 0.0;
            };
            run = Some([from + i, from + i + w.len()]);
            from += i + w.len();
        }
        return run.map_or(0.0, |r| cx.span_box(&item, r)[field]);
    }
    0.0
}

/// The element among `nodes` that is `id` or lays it out (the row or column it is directly in), at its own time.
fn holder<'a>(nodes: &'a [Node], id: &str, at: At) -> Option<(&'a Node, At)> {
    let mut groups = vec![];
    let n = holding(nodes, id, &mut groups)?;
    // a group's time is asked only of those it is in: a film holds many more, each with expressions of its own (#3210)
    let at = groups.iter().rev().fold(at, |at, g| g.group_time(at));
    Some((n, at))
}

/// As [`holder`], with the groups it is in, the innermost first, in place of its time.
fn holding<'a>(nodes: &'a [Node], id: &str, groups: &mut Vec<&'a Node>) -> Option<&'a Node> {
    if let Some(n) = nodes.iter().find(|n| n.id == id) {
        return Some(n);
    }
    nodes.iter().find_map(|n| match n.kind {
        Kind::Group => {
            let found = holding(&n.children, id, groups)?;
            groups.push(n);
            Some(found)
        }
        // a row lays out its own children (and says where); one deeper is laid out by what holds it
        Kind::Row | Kind::Column if n.children.iter().any(|c| c.id == id) => Some(n),
        Kind::Row | Kind::Column => holding(&n.children, id, groups),
        _ => None,
    })
}

/// A frame being drawn: `size("id")` lays out with its `Cx` while it is held.
struct Drawing;

impl Drawing {
    fn enter(cx: &Cx) -> Drawing {
        CX.set(cx as *const Cx as *const ());
        Drawing
    }
}

impl Drop for Drawing {
    fn drop(&mut self) {
        CX.set(std::ptr::null());
    }
}

/// A container being drawn, on `SCOPE` while it is: popped when dropped, so the slice it points at outlives its entry.
struct Scope;

impl Scope {
    fn enter(children: &[Node], at: At) -> Scope {
        NEAREST.with(|m| m.borrow_mut().clear());
        SCOPE.with(|s| s.borrow_mut().push((children.as_ptr(), children.len(), at)));
        Scope
    }

    /// The folders an element drawn in the depth around them is in (the innermost first): what it reads by id is still
    /// looked for beside it first.
    fn folders(folders: &[&Node], at: At) -> Vec<Scope> {
        let outward = folders.iter().rev();
        outward.map(|f| Scope::enter(&f.children, at)).collect()
    }
}

impl Drop for Scope {
    fn drop(&mut self) {
        NEAREST.with(|m| m.borrow_mut().clear());
        SCOPE.with(|s| s.borrow_mut().pop());
    }
}

/// What live keys read (`depthOf("hero")`, `positionOf("hero").x`), each (id, field) once; a key holds its index.
static LIVE: std::sync::Mutex<Vec<(Arc<str>, usize)>> = std::sync::Mutex::new(Vec::new());

fn live_index(id: &Arc<str>, field: usize) -> u32 {
    let mut live = LIVE.lock().unwrap_or_else(|e| e.into_inner());
    let i = live
        .iter()
        .position(|(n, f)| n == id && *f == field)
        .unwrap_or_else(|| {
            live.push((id.clone(), field));
            live.len() - 1
        });
    i as u32
}

#[derive(Clone, Copy)]
struct Start {
    seconds: f64,
    rate: Rate,
}

impl Start {
    fn later(self, t: f64) -> f64 {
        shifted(t, self.seconds, self.rate.fps())
    }
}

/// An element's values written in its own time, read on its container's clock from here on: what the engine draws
/// asks for a value at its container's time, and only what it holds is drawn at its own (`Node::group_time`).
fn own_time(props: &mut Props, rate: Rate) {
    let Some(&Param::Fixed(Value::Num(seconds))) = props.get("start") else {
        return;
    };
    if seconds == 0.0 {
        return;
    }
    let s = Start { seconds, rate };
    for (k, v) in props.iter_mut() {
        if !matches!(*k, "start" | "duration") && !life_curve(k) {
            *v = retimed(v, s);
        }
    }
}

/// Keys on the container clock, shifted by the element's start.
fn later(keys: &[Key], s: Start) -> Vec<Key> {
    keys.iter()
        .map(|k| Key {
            at: s.later(k.at),
            ..k.clone()
        })
        .collect()
}

/// A value written in an element's own time, read on its container's clock: the element starts `s` seconds in, so its
/// keys are `s` later and its expressions read `t − s` (tsx-format.md, an element's own time).
fn retimed(p: &Param, s: Start) -> Param {
    let program = |q: &Program| {
        q.written()
            .map_or_else(|| q.clone(), |e| Program::new(&e.retimed(s)))
    };
    fn colour(c: &ColorExpr, s: Start, program: &dyn Fn(&Program) -> Program) -> ColorExpr {
        match c {
            ColorExpr::Of(p) => ColorExpr::Of(retimed(p, s)),
            ColorExpr::Hsl(p) => ColorExpr::Hsl(p.each_ref().map(program)),
            ColorExpr::Oklch(p) => ColorExpr::Oklch(p.each_ref().map(program)),
            ColorExpr::Rgb(p) => ColorExpr::Rgb(p.each_ref().map(program)),
            ColorExpr::Mix(a, b, w) => ColorExpr::Mix(
                Box::new(colour(a, s, program)),
                Box::new(colour(b, s, program)),
                program(w),
            ),
            ColorExpr::If(test, a, b) => ColorExpr::If(
                program(test),
                Box::new(colour(a, s, program)),
                Box::new(colour(b, s, program)),
            ),
        }
    }
    match p {
        Param::Keys(k) => Param::Keys(later(k, s)),
        Param::Path(m) => Param::Path(Arc::new(Motion {
            keys: m
                .keys
                .iter()
                .map(|k| PathKey {
                    at: s.later(k.at),
                    ..k.clone()
                })
                .collect(),
            dims: m.dims,
        })),
        Param::Expr(q) => Param::Expr(program(q)),
        Param::Colors(v) => Param::Colors(
            v.iter()
                .map(|key| ColorKey {
                    at: s.later(key.at),
                    ..key.clone()
                })
                .collect(),
        ),
        Param::Steps(v) => {
            Param::Steps(v.iter().map(|(at, x)| (s.later(*at), x.clone())).collect())
        }
        Param::PathOf(f) => f.map(program),
        Param::Outlines(keys) => Param::Outlines(Arc::new(
            keys.iter()
                .map(|k| OutlineKey {
                    at: s.later(k.at),
                    ..k.clone()
                })
                .collect(),
        )),
        Param::ColorIf(c) => Param::ColorIf(Arc::new((
            program(&c.0),
            retimed(&c.1, s),
            retimed(&c.2, s),
        ))),
        Param::ColorFn(c) => Param::ColorFn(Arc::new(colour(c, s, &program))),
        Param::Pick(c) => Param::Pick(Arc::new((program(&c.0), c.1.clone()))),
        Param::Fixed(_) | Param::Arg(_) => p.clone(),
    }
}

fn sample_keys(keys: &[Key], t: f64) -> f64 {
    crate::eval::keys::sample_live(keys, t, &|i, _| {
        let m = LIVE
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(i as usize)
            .cloned();
        m.map_or(0.0, |(id, f)| measure_of(&id, f))
    })
}

/// `positionOf("id").x` (field 0, 1, 2 for x, y, z) or `depthOf("id")` (3) this frame: the element found in the
/// nearest container being drawn that holds it, at that container's time; 0 when none does.
fn measure_of(id: &str, field: usize) -> f64 {
    let scopes: Vec<(*const Node, usize, At)> = SCOPE.with(|s| s.borrow().clone());
    let depth = MEASURING.get();
    if depth > 16 {
        return 0.0;
    }
    MEASURING.set(depth + 1);
    let found = scopes.iter().rev().find_map(|&(ptr, len, at)| {
        // SAFETY: a `Scope` holds this entry only while `contents` borrows the slice it points at (it is dropped
        // before that borrow ends), and nothing changes the nodes while a frame is drawn
        let siblings = unsafe { std::slice::from_raw_parts(ptr, len) };
        let at = At {
            dx: 0.0,
            dy: 0.0,
            cam: None,
            exposure: None,
            ..at
        };
        Some((within(siblings, id, at)?, siblings, at))
    });
    let Some(([x, y, z], siblings, at)) = found else {
        MEASURING.set(depth);
        return 0.0;
    };
    let v = match field {
        0 => x,
        1 => y,
        2 => z,
        _ => filming(siblings, at).map_or(0.0, |c| {
            let (eye, axes) = pose(c, siblings, at);
            let f = axes[2];
            f[0] * (x - eye[0]) + f[1] * (y - eye[1]) + f[2] * (z - eye[2])
        }),
    };
    MEASURING.set(depth);
    v
}

/// Where element `id` is among `nodes` at `at`, in their container's space: one of them, or one inside a group of
/// them at that group's own time, carried out through the group's place (a group not placed passes it through).
fn within(nodes: &[Node], id: &str, at: At) -> Option<[f64; 3]> {
    if let Some(n) = nodes.iter().find(|n| n.id == id) {
        return Some(n.world(at));
    }
    fn holds(g: &Node, id: &str) -> bool {
        g.kind == Kind::Group && g.children.iter().any(|c| c.id == id || holds(c, id))
    }
    // the one that holds it first, then its time: as in `holder`
    let g = nodes.iter().find(|g| holds(g, id))?;
    let [x, y, z] = within(&g.children, id, g.group_time(at))?;
    if !g.placed() {
        return Some([x, y, z]);
    }
    let (x, y, z, _, _) = g.carry(at, x, y, z, 0.0, 1.0);
    Some([x, y, z])
}

fn lay(n: &Node, x: Option<[f64; 2]>, size: [f64; 2]) {
    LAID.with(|m| {
        let mut m = m.borrow_mut();
        let all = m.entry(Arc::from(&*n.id)).or_default();
        let i = all.iter().position(|(p, _)| std::ptr::eq(*p, n));
        let i = i.unwrap_or_else(|| {
            all.push((n, [0.0; 4]));
            all.len() - 1
        });
        let e = &mut all[i].1;
        if let Some([px, py]) = x {
            e[0] = px;
            e[1] = py;
        }
        e[2] = size[0];
        e[3] = size[1];
    });
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Op {
    Add,
    Sub,
    /// A change of clock inserted by the compiler. Written subtraction keeps its numeric meaning.
    Elapsed(Rate),
    Mul,
    Div,
    Rem,
    /// comparisons give 1 (true) or 0 (false)
    Lt,
    Le,
    Gt,
    Ge,
    Eq,
    Ne,
    /// as JavaScript's on numbers: `a && b` is b when a is true (not 0), else a; `a || b` is a when a is true, else b
    And,
    Or,
}

/// What a number from a string parameter says of it.
#[derive(Debug, Clone, PartialEq)]
pub enum TextFn {
    /// `len(s)`: its characters
    Len,
    /// `empty(s)`: 1 when it has none
    Empty,
    /// `cjk(s)`: 1 when it has Chinese, Japanese or Korean
    Cjk,
    /// `words(s)`: its words, not counting Chinese, Japanese or Korean characters (which part words as spaces do)
    Words,
    /// `unitsOf(s)`: the units it rises in a word or character at a time: each word, and each Chinese, Japanese or
    /// Korean character on its own (`unitsOf(s) - words(s)` of them)
    Units,
    /// `side === "right"`: 1 when it is this text
    Is(Arc<str>),
    /// `items.length`: a list parameter's items
    Count,
    /// `num(s, k)`: the k-th number written in it (from 0), 0 when it has none
    Num(usize),
    /// `has(s, "click")`: 1 when it holds this text
    Has(Arc<str>),
}

impl TextFn {
    fn of(&self, s: &str) -> f64 {
        let yes = |c: bool| if c { 1.0 } else { 0.0 };
        match self {
            TextFn::Len => s.chars().count() as f64,
            TextFn::Empty => yes(s.is_empty()),
            TextFn::Cjk => yes(s.chars().any(is_cjk)),
            TextFn::Words | TextFn::Units => {
                let (mut n, mut in_word) = (0usize, false);
                for c in s.chars() {
                    if is_cjk(c) {
                        n += (*self == TextFn::Units) as usize;
                        in_word = false;
                    } else if c.is_whitespace() {
                        in_word = false;
                    } else if !in_word {
                        n += 1;
                        in_word = true;
                    }
                }
                n as f64
            }
            TextFn::Is(v) => yes(s == &**v),
            TextFn::Count => list_items(s).len() as f64,
            TextFn::Num(k) => numbers_in(s).nth(*k).unwrap_or(0.0),
            TextFn::Has(v) => yes(s.contains(&**v)),
        }
    }
}

/// Han, kana, Hangul and their punctuation and full-width forms
pub fn is_cjk(c: char) -> bool {
    matches!(c as u32,
        0x1100..=0x11ff | 0x2e80..=0x2fdf | 0x3000..=0x30ff | 0x3130..=0x318f | 0x31f0..=0x31ff
        | 0x3400..=0x4dbf | 0x4e00..=0x9fff | 0xac00..=0xd7af | 0xf900..=0xfaff | 0xff00..=0xffef
        | 0x20000..=0x2fa1f)
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Func {
    Sin,
    Cos,
    Abs,
    Min,
    Max,
    Floor,
    Pow,
    Sqrt,
    Clamp,
    Mix,
    /// a number in [0, 1) that depends only on its argument: `rand(i)` scatters copies the same way every frame
    Rand,
    /// smooth noise in about [-1, 1] along x, the same for the same seed every run (Perlin's, in one dimension)
    Noise,
    /// `hash(a, b)`: a number in [0, 1) from two integers, as the motion packs' `hash` (kinetic.ts) gives it
    Hash,
    /// `seeded(seed, n)`: draw n (from 0) of mulberry32 seeded with `seed`, as the packs' `rng(seed)` gives in turn
    Seeded,
    /// `atan2(y, x)`, `hypot(x, y)`, `round`, `ceil`, `tan`, `sign`: for a shape worked out from its parameters
    Atan2,
    Hypot,
    Round,
    Ceil,
    Tan,
    Sign,
}

/// name, function, how many arguments
const FUNCS: &[(&str, Func, usize)] = &[
    ("sin", Func::Sin, 1),
    ("cos", Func::Cos, 1),
    ("abs", Func::Abs, 1),
    ("min", Func::Min, 2),
    ("max", Func::Max, 2),
    ("floor", Func::Floor, 1),
    ("pow", Func::Pow, 2),
    ("sqrt", Func::Sqrt, 1),
    ("clamp", Func::Clamp, 3),
    ("mix", Func::Mix, 3),
    ("rand", Func::Rand, 1),
    ("noise", Func::Noise, 2),
    ("hash", Func::Hash, 2),
    ("seeded", Func::Seeded, 2),
    ("atan2", Func::Atan2, 2),
    ("hypot", Func::Hypot, 2),
    ("round", Func::Round, 1),
    ("ceil", Func::Ceil, 1),
    ("tan", Func::Tan, 1),
    ("sign", Func::Sign, 1),
];

/// An expression compiled to a stack program, as Blender's simple expressions are: no script runs, a frame evaluates
/// a few instructions.
#[derive(Debug, Clone)]
pub struct Program {
    code: Vec<Inst>,
    keys: Vec<Arc<Vec<Key>>>,
    eases: Vec<Arc<Ease>>,
    /// the elements it reads the laid-out size of
    names: Vec<Arc<str>>,
    /// as written, for an instance to put its values in or a `map`'s copy to name its own elements in; `None` once
    /// nothing can change it ([`Program::settled`]): a composition's instances hold a program for each value they
    /// fill, and a tree for each of them was most of a compiled composition (68 MB of kinetic-type's 136 MB)
    expr: Option<Arc<Expr>>,
    /// reads a laid-out size, position or run of an element by its id, which an instance prefixes and a `map`'s copy
    /// renames
    reads_layout: bool,
    /// reads a component's parameter, so it is only complete inside an instance
    pub uses_arg: bool,
    /// false when the value is the same at every time, so a cache keyed on parameters can keep it
    pub uses_t: bool,
    /// reads `i`, so each copy in a `<Repeat>` gets its own value
    pub uses_i: bool,
    /// reads `u` or `units`: a split text's unit look timed by the expression itself, not by `stagger`
    pub uses_u: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Inst {
    Num(f64),
    T,
    I,
    U,
    Units,
    UnitInfo(usize),
    /// a keyframe list from the program's table
    Keys(usize),
    Neg,
    Bin(Op),
    Call(Func),
    /// pops b, a, c: a where c is true, else b
    Select,
    /// a laid-out size from the program's table of names, and which of x, y, w, h
    Size(usize, usize),
    /// where an element is this frame (`Expr::Measure`), from the program's table of names
    Measure(usize, usize),
    /// pops a time: a keyframe list from the table at it
    KeysAt(usize),
    /// a keyframe list from the table, looped: how, past its end (true) or before its start, over how many segments
    Loop(usize, Loop, bool, usize),
    /// pops a progress: an ease from the program's table of eases at it
    Ease(usize),
    /// a run of a text's box (`Expr::Span`): its id and runs from the table of names, and which of x, y, w, h
    Span(usize, usize),
}

/// Two programs are the same when they run the same: what they were written as is not compared, as a settled one
/// no longer has it.
impl PartialEq for Program {
    fn eq(&self, other: &Self) -> bool {
        self.code == other.code
            && self.keys == other.keys
            && self.eases == other.eases
            && self.names == other.names
            && self.uses_arg == other.uses_arg
            && self.uses_t == other.uses_t
            && self.uses_i == other.uses_i
            && self.uses_u == other.uses_u
            && self.reads_layout == other.reads_layout
    }
}

impl Program {
    /// Whether what it reads besides the time is only where it is read: a copy's or a unit's index and count
    /// (`At::i`, `At::unit`), not a parameter or anything laid out (a unit's size and place are), so its value at a time
    /// is the same wherever those are the same.
    pub(crate) fn reads_only_time_and_place(&self) -> bool {
        !(self.uses_arg || self.reads_layout)
            && !self.code.iter().any(|i| {
                matches!(
                    i,
                    Inst::UnitInfo(_) | Inst::Size(..) | Inst::Measure(..) | Inst::Span(..)
                )
            })
    }

    /// Whether it reads which copy of a `<Repeat>` or unit of a split text it is in.
    pub(crate) fn reads_place(&self) -> bool {
        self.uses_i || self.uses_u || self.code.iter().any(|i| matches!(i, Inst::UnitInfo(_)))
    }

    /// Whether it reads nothing but the time (and its own keys and eases): its value at a time is the same wherever it
    /// is read, in every copy of a `<Repeat>`, every unit of a split text, and whatever is laid out around it.
    pub(crate) fn reads_only_time(&self) -> bool {
        !(self.uses_arg || self.uses_i || self.uses_u || self.reads_layout)
            && !self.code.iter().any(|i| {
                matches!(
                    i,
                    Inst::I
                        | Inst::U
                        | Inst::Units
                        | Inst::UnitInfo(_)
                        | Inst::Size(..)
                        | Inst::Measure(..)
                        | Inst::Span(..)
                )
            })
    }

    pub fn new(e: &Expr) -> Program {
        struct Tables {
            keys: Vec<Arc<Vec<Key>>>,
            names: Vec<Arc<str>>,
            eases: Vec<Arc<Ease>>,
        }
        fn emit(e: &Expr, code: &mut Vec<Inst>, tb: &mut Tables) {
            match e {
                Expr::KeysAt(k, at) => {
                    emit(at, code, tb);
                    code.push(Inst::KeysAt(tb.keys.len()));
                    tb.keys.push(k.clone());
                }
                Expr::Loop(k, how, out, n) => {
                    code.push(Inst::Loop(tb.keys.len(), *how, *out, *n));
                    tb.keys.push(k.clone());
                }
                Expr::Ease(ease, s) => {
                    emit(s, code, tb);
                    code.push(Inst::Ease(tb.eases.len()));
                    tb.eases.push(ease.clone());
                }
                Expr::Size(id, f) => {
                    code.push(Inst::Size(tb.names.len(), *f));
                    tb.names.push(id.clone());
                }
                Expr::Measure(id, f) => {
                    code.push(Inst::Measure(tb.names.len(), *f));
                    tb.names.push(id.clone());
                }
                Expr::Span(id, SpanText::Found(runs), f) => {
                    code.push(Inst::Span(tb.names.len(), *f));
                    tb.names.push(Arc::from(format!(
                        "{id}\u{1}{}",
                        runs.join(&LIST_SEP.to_string())
                    )));
                }
                Expr::Span(..) => code.push(Inst::Num(0.0)),
                Expr::Num(n) => code.push(Inst::Num(*n)),
                Expr::T => code.push(Inst::T),
                Expr::I => code.push(Inst::I),
                Expr::U => code.push(Inst::U),
                Expr::Units => code.push(Inst::Units),
                Expr::UnitInfo(f) => code.push(Inst::UnitInfo(*f)),
                // unfilled: the parameter's place holds nothing
                Expr::Arg(_)
                | Expr::LayoutArg(..)
                | Expr::Text(..)
                | Expr::Sum(..)
                | Expr::TextAt(..) => code.push(Inst::Num(0.0)),
                Expr::Keys(k) | Expr::LocalKeys(k) => {
                    code.push(Inst::Keys(tb.keys.len()));
                    tb.keys.push(k.clone());
                }
                Expr::Neg(a) => {
                    emit(a, code, tb);
                    code.push(Inst::Neg);
                }
                Expr::Bin(op, a, b) => {
                    emit(a, code, tb);
                    emit(b, code, tb);
                    code.push(Inst::Bin(*op));
                }
                Expr::Call(f, args) => {
                    args.iter().for_each(|a| emit(a, code, tb));
                    code.push(Inst::Call(*f));
                }
                Expr::Cond(c, a, b) => {
                    emit(c, code, tb);
                    emit(a, code, tb);
                    emit(b, code, tb);
                    code.push(Inst::Select);
                }
            }
        }
        let written = Arc::new(e.clone());
        let e = e.fold();
        let mut code = vec![];
        let mut tb = Tables {
            keys: vec![],
            names: vec![],
            eases: vec![],
        };
        emit(&e, &mut code, &mut tb);
        let Tables { keys, names, eases } = tb;
        Program {
            uses_arg: e.has(&|x| {
                matches!(
                    x,
                    Expr::Arg(_)
                        | Expr::LayoutArg(..)
                        | Expr::Text(..)
                        | Expr::Sum(..)
                        | Expr::TextAt(..)
                        | Expr::Span(_, SpanText::Arg(_) | SpanText::Item(..), _)
                )
            }),
            reads_layout: written
                .has(&|x| matches!(x, Expr::Size(..) | Expr::Measure(..) | Expr::Span(..))),
            expr: Some(written),
            keys,
            names,
            eases,
            // a laid-out size changes as the frame does, as time does
            uses_t: code.contains(&Inst::T)
                || code.iter().any(|i| {
                    matches!(
                        i,
                        Inst::Keys(_)
                            | Inst::Size(..)
                            | Inst::Measure(..)
                            | Inst::Span(..)
                            | Inst::KeysAt(_)
                            | Inst::Loop(..)
                    )
                }),
            uses_i: code.contains(&Inst::I),
            uses_u: code
                .iter()
                .any(|c| matches!(c, Inst::U | Inst::Units | Inst::UnitInfo(_))),
            code,
        }
    }

    /// The program as written, unless it was settled.
    fn written(&self) -> Option<&Expr> {
        self.expr.as_deref()
    }

    /// Whether an instance or a `map`'s copy may still change it: it reads a parameter, or an element by its id.
    fn open(&self) -> bool {
        self.uses_arg || self.reads_layout
    }

    /// Itself, without what it was written as once nothing can change it: what an instance filled in, where most
    /// of a composition's programs are made, keeps only its instructions.
    fn settled(mut self) -> Program {
        if !self.open() {
            self.expr = None;
        }
        self
    }

    /// Filled in for an instance, or itself when nothing in it is the instance's.
    fn filled(&self, nums: &[Expr], texts: &[TextArg], prefix: &str) -> Program {
        match self.written() {
            Some(e) if self.open() => Program::new(&e.fill(nums, texts, prefix)).settled(),
            _ => self.clone(),
        }
    }

    /// For copy `n` of a `map`'s template, or itself when it names none of the template's elements.
    fn copied(&self, own: &dyn Fn(&str) -> bool, n: usize) -> Program {
        match self.written() {
            Some(e) if self.reads_layout => Program::new(&e.copy_ids(own, n)),
            _ => self.clone(),
        }
    }

    pub fn run(&self, t: f64, i: f64) -> f64 {
        self.run_unit(t, i, [0.0, 0.0])
    }

    /// as `run`, for unit `unit[0]` of `unit[1]` of a split text
    pub fn run_unit(&self, t: f64, i: f64, unit: [f64; 2]) -> f64 {
        let mut st: Vec<f64> = Vec::with_capacity(8);
        for inst in &self.code {
            match *inst {
                Inst::Num(n) => st.push(n),
                Inst::T => st.push(t),
                Inst::I => st.push(i),
                Inst::U => st.push(unit[0]),
                Inst::Units => st.push(unit[1]),
                Inst::UnitInfo(f) => {
                    st.push(UNIT.with(|u| u.borrow().as_ref().map_or(0.0, |u| u.info[f])))
                }
                Inst::Keys(k) => st.push(sample_keys(&self.keys[k], t)),
                Inst::Size(k, f) => st.push(laid_of(&self.names[k], f)),
                Inst::Measure(k, f) => st.push(measure_of(&self.names[k], f)),
                Inst::Span(k, f) => st.push(span_of(&self.names[k], f)),
                Inst::KeysAt(k) => {
                    let at = st.pop().unwrap_or(0.0);
                    st.push(value_at(&self.keys[k], at));
                }
                Inst::Loop(k, how, out, n) => st.push(if out {
                    loop_out(&self.keys[k], how, n, t)
                } else {
                    loop_in(&self.keys[k], how, n, t)
                }),
                Inst::Ease(e) => {
                    let s = st.pop().unwrap_or(0.0);
                    st.push(ease(&self.eases[e], s).unwrap_or(s));
                }
                Inst::Neg => {
                    let a = st.pop().unwrap_or(0.0);
                    st.push(-a);
                }
                Inst::Bin(op) => {
                    let b = st.pop().unwrap_or(0.0);
                    let a = st.pop().unwrap_or(0.0);
                    st.push(bin(op, a, b));
                }
                Inst::Select => {
                    let b = st.pop().unwrap_or(0.0);
                    let a = st.pop().unwrap_or(0.0);
                    let c = st.pop().unwrap_or(0.0);
                    st.push(if truthy(c) { a } else { b });
                }
                Inst::Call(f) => {
                    let n = FUNCS
                        .iter()
                        .find(|(_, g, _)| *g == f)
                        .map_or(1, |(.., n)| *n);
                    let at = st.len().saturating_sub(n);
                    let v = call(f, &st[at..]);
                    st.truncate(at);
                    st.push(v);
                }
            }
        }
        st.pop().unwrap_or(0.0)
    }
}

/// as JavaScript reads a number as a condition: 0 and NaN are false
fn truthy(v: f64) -> bool {
    v != 0.0 && !v.is_nan()
}

fn bin(op: Op, a: f64, b: f64) -> f64 {
    let yes = |c: bool| if c { 1.0 } else { 0.0 };
    match op {
        Op::Add => a + b,
        Op::Sub => a - b,
        Op::Elapsed(rate) => shifted(a, -b, rate.fps()),
        Op::Mul => a * b,
        Op::Div => a / b,
        Op::Rem => a % b,
        Op::Lt => yes(a < b),
        Op::Le => yes(a <= b),
        Op::Gt => yes(a > b),
        Op::Ge => yes(a >= b),
        Op::Eq => yes(a == b),
        Op::Ne => yes(a != b),
        Op::And => {
            if truthy(a) {
                b
            } else {
                a
            }
        }
        Op::Or => {
            if truthy(a) {
                a
            } else {
                b
            }
        }
    }
}

/// splitmix64 of z, as a number in [0, 1)
fn mix64(z: u64) -> f64 {
    let mut z = z.wrapping_add(0x9e37_79b9_7f4a_7c15);
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^= z >> 31;
    (z >> 11) as f64 / (1u64 << 53) as f64
}

fn call(f: Func, a: &[f64]) -> f64 {
    match f {
        Func::Sin => a[0].sin(),
        Func::Cos => a[0].cos(),
        Func::Abs => a[0].abs(),
        Func::Min => a[0].min(a[1]),
        Func::Max => a[0].max(a[1]),
        Func::Floor => a[0].floor(),
        Func::Atan2 => a[0].atan2(a[1]),
        Func::Hypot => a[0].hypot(a[1]),
        // as JavaScript's Math.round: halves go up
        Func::Round => (a[0] + 0.5).floor(),
        Func::Ceil => a[0].ceil(),
        Func::Tan => a[0].tan(),
        Func::Sign => {
            if a[0] > 0.0 {
                1.0
            } else if a[0] < 0.0 {
                -1.0
            } else {
                0.0
            }
        }
        Func::Pow => a[0].powf(a[1]),
        Func::Sqrt => a[0].sqrt(),
        Func::Clamp => a[0].clamp(a[1].min(a[2]), a[2].max(a[1])),
        Func::Mix => a[0] + (a[1] - a[0]) * a[2],
        Func::Rand => mix64((a[0] * 1000.0).round() as i64 as u64),
        Func::Noise => {
            // a gradient at each whole x, from x and the seed; between them, the two slopes blended by a quintic
            let (x, seed) = (a[0], (a[1] * 1000.0).round() as i64 as u64);
            let x0 = x.floor();
            let f = x - x0;
            let slope = |k: f64| {
                let h = mix64(
                    (k as i64 as u64).wrapping_mul(0x2545_f491_4f6c_dd1d)
                        ^ seed.wrapping_mul(0x9e37_79b9),
                );
                h * 2.0 - 1.0
            };
            let fade = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
            let v = slope(x0) * f + (slope(x0 + 1.0) * (f - 1.0) - slope(x0) * f) * fade;
            // a one-dimensional gradient noise reaches ±0.5: doubled, it spans about [-1, 1]
            (2.0 * v).clamp(-1.0, 1.0)
        }
        Func::Hash => {
            let (a, b) = (int32(a[0]), int32(a[1]));
            let mut x =
                a.wrapping_mul(0x9e37_79b1) ^ b.wrapping_add(0x632b_e5ab).wrapping_mul(0x85eb_ca6b);
            x = (x ^ (x >> 15)).wrapping_mul(0x2c1b_3c6d);
            x = (x ^ (x >> 12)).wrapping_mul(0x297a_2d39);
            (x ^ (x >> 15)) as f64 / 4_294_967_296.0
        }
        Func::Seeded => {
            let seed = match int32(a[0]) {
                0 => 1,
                s => s,
            };
            let n = a[1].max(0.0).floor() as u32;
            let s = seed.wrapping_add(0x6d2b_79f5u32.wrapping_mul(n.wrapping_add(1)));
            let mut t = (s ^ (s >> 15)).wrapping_mul(s | 1);
            t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
            (t ^ (t >> 14)) as f64 / 4_294_967_296.0
        }
    }
}

/// A number as JavaScript's `x | 0` and `x >>> 0` take it: whole, modulo 2^32.
fn int32(x: f64) -> u32 {
    if x.is_finite() {
        (x.trunc().rem_euclid(4_294_967_296.0)) as u32
    } else {
        0
    }
}

impl Expr {
    fn has(&self, f: &dyn Fn(&Expr) -> bool) -> bool {
        f(self)
            || match self {
                Expr::Neg(a) => a.has(f),
                Expr::Bin(_, a, b) => a.has(f) || b.has(f),
                Expr::Call(_, args) => args.iter().any(|a| a.has(f)),
                Expr::Cond(c, a, b) => c.has(f) || a.has(f) || b.has(f),
                Expr::KeysAt(_, a)
                | Expr::Ease(_, a)
                | Expr::Sum(_, _, a, _)
                | Expr::TextAt(_, _, a)
                | Expr::Span(_, SpanText::Item(_, a), _) => a.has(f),
                _ => false,
            }
    }

    /// with each parameter replaced by the value an instance gave it
    fn fill(&self, args: &[Expr], texts: &[TextArg], prefix: &str) -> Expr {
        match self {
            Expr::Arg(ARG_DURATION) => args
                .len()
                .checked_sub(2)
                .map_or(Expr::Num(0.0), |k| args[k].clone()),
            Expr::Arg(ARG_START) => args.last().cloned().unwrap_or(Expr::Num(0.0)),
            Expr::LayoutArg(k, field) => match args.get(*k) {
                Some(Expr::Size(id, _)) => Expr::Size(id.clone(), *field),
                Some(Expr::Arg(i)) => Expr::LayoutArg(*i, *field),
                _ => Expr::Num(0.0),
            },
            Expr::Arg(k) => args.get(*k).cloned().unwrap_or(Expr::Num(0.0)),
            // unrolled: each item's body, its sizes read from that item's copy of what a `map` made
            Expr::Sum(k, slot, body, listed) => {
                let list = texts.get(*k).map(|a| a.base.clone()).unwrap_or_default();
                let own = |id: &str| listed.get().is_some_and(|l| l.contains(id));
                list_items(&list)
                    .iter()
                    .enumerate()
                    .map(|(n, item)| {
                        let (args, texts) = with_item(args, texts, *slot, item, n);
                        body.copy_ids(&own, n).fill(&args, &texts, prefix)
                    })
                    .reduce(|a, b| Expr::Bin(Op::Add, Box::new(a), Box::new(b)))
                    .unwrap_or(Expr::Num(0.0))
            }
            Expr::Text(f, k) => match texts.get(*k).and_then(|a| a.track.as_ref()) {
                Some(Param::Steps(keys)) => Expr::Keys(Arc::new(
                    keys.iter()
                        .map(|(at, v)| {
                            Key::new(
                                *at,
                                f.of(match v {
                                    Value::Str(s) => s,
                                    _ => "",
                                }),
                                Ease::Hold,
                            )
                        })
                        .collect(),
                )),
                _ => Expr::Num(f.of(texts.get(*k).map_or("", |a| a.base.as_str()))),
            },
            Expr::TextAt(f, k, at) => {
                let list = texts.get(*k).map_or("", |a| a.base.as_str());
                let item = match at.fill(args, texts, prefix).fold() {
                    Expr::Num(n) if n >= 0.0 => {
                        list_items(list).get(n as usize).copied().unwrap_or("")
                    }
                    _ => "",
                };
                Expr::Num(f.of(item))
            }
            Expr::Neg(a) => Expr::Neg(Box::new(a.fill(args, texts, prefix))),
            Expr::Bin(op, a, b) => Expr::Bin(
                *op,
                Box::new(a.fill(args, texts, prefix)),
                Box::new(b.fill(args, texts, prefix)),
            ),
            Expr::Call(f, xs) => {
                Expr::Call(*f, xs.iter().map(|a| a.fill(args, texts, prefix)).collect())
            }
            Expr::Cond(c, a, b) => Expr::Cond(
                Box::new(c.fill(args, texts, prefix)),
                Box::new(a.fill(args, texts, prefix)),
                Box::new(b.fill(args, texts, prefix)),
            ),
            Expr::KeysAt(k, a) => Expr::KeysAt(k.clone(), Box::new(a.fill(args, texts, prefix))),
            Expr::Ease(e, a) => Expr::Ease(e.clone(), Box::new(a.fill(args, texts, prefix))),
            // the instance's own element: its id under the instance's
            Expr::Size(id, f) => Expr::Size(Arc::from(format!("{prefix}/{id}")), *f),
            Expr::Measure(id, f) => Expr::Measure(Arc::from(format!("{prefix}/{id}")), *f),
            Expr::Span(id, run, f) => {
                let run = match run {
                    SpanText::Arg(k) => SpanText::Found(Arc::from([texts
                        .get(*k)
                        .map(|a| a.base.clone())
                        .unwrap_or_default()])),
                    SpanText::Item(k, at) => {
                        let list = list_items(texts.get(*k).map_or("", |a| a.base.as_str()));
                        match at.fill(args, texts, prefix).fold() {
                            Expr::Num(n) if n >= 0.0 && (n as usize) < list.len() => {
                                SpanText::Found(
                                    list[..=n as usize].iter().map(|s| s.to_string()).collect(),
                                )
                            }
                            Expr::Num(_) => SpanText::Found(Arc::from([])),
                            at => SpanText::Item(*k, Box::new(at)),
                        }
                    }
                    found => found.clone(),
                };
                Expr::Span(Arc::from(format!("{prefix}/{id}")), run, *f)
            }
            e => e.clone(),
        }
    }

    /// as in copy n of what a `map` made: each size or position it reads of an element `own` names, of that
    /// element's copy n
    fn copy_ids(&self, own: &dyn Fn(&str) -> bool, n: usize) -> Expr {
        let go = |a: &Expr| Box::new(a.copy_ids(own, n));
        match self {
            Expr::Size(id, f) if own(id) => Expr::Size(Arc::from(format!("{id}-{n}")), *f),
            Expr::Measure(id, f) if own(id) => Expr::Measure(Arc::from(format!("{id}-{n}")), *f),
            Expr::Span(id, run, f) => Expr::Span(
                if own(id) {
                    Arc::from(format!("{id}-{n}"))
                } else {
                    id.clone()
                },
                match run {
                    SpanText::Item(k, a) => SpanText::Item(*k, go(a)),
                    run => run.clone(),
                },
                *f,
            ),
            Expr::Neg(a) => Expr::Neg(go(a)),
            Expr::Bin(op, a, b) => Expr::Bin(*op, go(a), go(b)),
            Expr::Call(f, xs) => Expr::Call(*f, xs.iter().map(|a| a.copy_ids(own, n)).collect()),
            Expr::Cond(c, a, b) => Expr::Cond(go(c), go(a), go(b)),
            Expr::KeysAt(k, a) => Expr::KeysAt(k.clone(), go(a)),
            Expr::Ease(e, a) => Expr::Ease(e.clone(), go(a)),
            Expr::TextAt(f, k, a) => Expr::TextAt(f.clone(), *k, go(a)),
            // a sum's own sizes are of its items' copies, which it names as it adds them up
            e => e.clone(),
        }
    }

    /// The same value read by an element whose own time starts `s` seconds into its container's: `t` (its own time)
    /// is the container's less `s`, and keys looped at `t` are `s` later. A key read at another time (`valueAt`)
    /// keeps its own time, as its argument does.
    fn retimed(&self, s: Start) -> Expr {
        let go = |a: &Expr| Box::new(a.retimed(s));
        match self {
            Expr::T => Expr::Bin(
                Op::Elapsed(s.rate),
                Box::new(Expr::T),
                Box::new(Expr::Num(s.seconds)),
            ),
            Expr::LocalKeys(k) => Expr::LocalKeys(Arc::new(later(k, s))),
            Expr::Loop(k, how, out, n) => Expr::Loop(Arc::new(later(k, s)), *how, *out, *n),
            Expr::Neg(a) => Expr::Neg(go(a)),
            Expr::Bin(op, a, b) => Expr::Bin(*op, go(a), go(b)),
            Expr::Call(f, xs) => Expr::Call(*f, xs.iter().map(|a| a.retimed(s)).collect()),
            Expr::Cond(c, a, b) => Expr::Cond(go(c), go(a), go(b)),
            Expr::KeysAt(k, a) => Expr::KeysAt(k.clone(), go(a)),
            Expr::Ease(e, a) => Expr::Ease(e.clone(), go(a)),
            Expr::Sum(k, slot, a, l) => Expr::Sum(*k, *slot, go(a), l.clone()),
            Expr::TextAt(f, k, a) => Expr::TextAt(f.clone(), *k, go(a)),
            Expr::Span(id, SpanText::Item(k, a), f) => {
                Expr::Span(id.clone(), SpanText::Item(*k, go(a)), *f)
            }
            e => e.clone(),
        }
    }

    /// constant parts worked out once, at compile time
    fn fold(&self) -> Expr {
        let e = match self {
            Expr::Neg(a) => Expr::Neg(Box::new(a.fold())),
            Expr::Bin(op, a, b) => Expr::Bin(*op, Box::new(a.fold()), Box::new(b.fold())),
            Expr::Call(f, args) => Expr::Call(*f, args.iter().map(Expr::fold).collect()),
            // a condition known when compiled leaves only its branch
            Expr::Cond(c, a, b) => match c.fold() {
                Expr::Num(v) => return if truthy(v) { a.fold() } else { b.fold() },
                c => Expr::Cond(Box::new(c), Box::new(a.fold()), Box::new(b.fold())),
            },
            Expr::KeysAt(k, a) => Expr::KeysAt(k.clone(), Box::new(a.fold())),
            Expr::Ease(e, a) => Expr::Ease(e.clone(), Box::new(a.fold())),
            Expr::Sum(k, slot, a, l) => Expr::Sum(*k, *slot, Box::new(a.fold()), l.clone()),
            Expr::TextAt(f, k, a) => Expr::TextAt(f.clone(), *k, Box::new(a.fold())),
            e => e.clone(),
        };
        let constant = match &e {
            Expr::Neg(a) => matches!(**a, Expr::Num(_)),
            Expr::Bin(_, a, b) => matches!(**a, Expr::Num(_)) && matches!(**b, Expr::Num(_)),
            Expr::Call(_, args) => args.iter().all(|a| matches!(a, Expr::Num(_))),
            Expr::Ease(_, a) | Expr::KeysAt(_, a) => matches!(**a, Expr::Num(_)),
            _ => false,
        };
        if constant { Expr::Num(e.eval(0.0)) } else { e }
    }

    pub fn eval(&self, t: f64) -> f64 {
        match self {
            Expr::Num(n) => *n,
            Expr::T => t,
            Expr::I
            | Expr::U
            | Expr::Units
            | Expr::UnitInfo(_)
            | Expr::Arg(_)
            | Expr::LayoutArg(..)
            | Expr::Text(..)
            | Expr::Sum(..)
            | Expr::TextAt(..) => 0.0,
            Expr::Keys(k) | Expr::LocalKeys(k) => sample_keys(k, t),
            Expr::Size(id, f) => laid_of(id, *f),
            Expr::Measure(id, f) => measure_of(id, *f),
            Expr::Span(id, SpanText::Found(runs), f) => span_of(
                &format!("{id}\u{1}{}", runs.join(&LIST_SEP.to_string())),
                *f,
            ),
            Expr::Span(..) => 0.0,
            Expr::KeysAt(k, a) => value_at(k, a.eval(t)),
            Expr::Loop(k, how, true, n) => loop_out(k, *how, *n, t),
            Expr::Loop(k, how, false, n) => loop_in(k, *how, *n, t),
            Expr::Ease(e, s) => {
                let s = s.eval(t);
                ease(e, s).unwrap_or(s)
            }
            Expr::Neg(a) => -a.eval(t),
            Expr::Bin(op, a, b) => bin(*op, a.eval(t), b.eval(t)),
            Expr::Call(f, args) => {
                let v: Vec<f64> = args.iter().map(|a| a.eval(t)).collect();
                call(*f, &v)
            }
            Expr::Cond(c, a, b) => {
                if truthy(c.eval(t)) {
                    a.eval(t)
                } else {
                    b.eval(t)
                }
            }
        }
    }
}

use crate::eval::expr::{Loop, ease, loop_in, loop_out, value_at};
/// Keys and how a segment eases into its key are the engine's one key model (`crate::eval::keys`): what the source
/// writes compiles to it, and the timeline edits it.
pub use crate::eval::keys::{Ease, Handle, HandleMode, Key};
use crate::eval::outline_keys::{self, OutlineKey};
pub use crate::eval::path::{PathKey, sample_path};

/// A position key's point and its spatial tangents (in, out), parsed beside its timing.
type PathPoint = ([f64; 3], Option<[f64; 3]>, Option<[f64; 3]>);

/// A point moving along a motion path (`position`, a camera's `target`): its keys, kept in three dimensions, and how
/// many the source writes (2: `[x, y]`, with z left to `z`; 3: `[x, y, z]`).
#[derive(Debug, Clone, PartialEq)]
pub struct Motion {
    pub keys: Vec<PathKey<3>>,
    pub dims: usize,
}

// ---------------------------------------------------------------------------------------------------------------------
// what each element takes

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Type {
    Number,
    Marks,
    /// a component's list of strings: `items: { type: "list", default: ["a", "b"] }`, which `items.map(…)` draws
    /// once for each
    List,
    /// a position moving along a motion path: keys of points, see `crate::eval::path`
    Motion,
    MotionPath,
    String,
    Color,
    #[serde(rename = "boolean")]
    Bool,
    Layout,
    Transition,
    Reference,
    PathData,
    Points,
    FillRule,
    LineCap,
    LineJoin,
    BoxShadow,
    TrimBy,
    Dash,
    Taper,
    Attractor,
    Split,
    /// which of a split text's units goes first: one of `ORDERS`
    Order,
    /// a curve from 0 to 1, as a key's ease writes it (a named curve, cubic-bezier or an easing token), not a hold,
    /// spring or handles
    Curve,
    /// where an `<Emitter>` with a path gives birth: `area` or `edge`
    On,
    Velocity,
    Orient,
    Align,
    Blend,
    BlendSpace,
    Mask,
    Fit,
    LogPreset,
    /// a colour space transform's end: `working`, a camera Log space, or `ocio:<name>` of the project's configuration
    ColourSpace,
    /// how a sound at another speed sounds: `keep` its pitch (time stretched) or `shift` it with its speed
    Pitch,
    /// light or dark
    Theme,
    /// a scheme's seed colour, one of `eval::tokens::SEEDS`
    Seed,
    /// how a scheme spreads from its seed, one of `eval::tokens::VARIANTS`
    Variant,
    /// a `<Noise>`'s pattern, one of `noise::KINDS`
    NoiseKind,
    /// a `<Noise>`'s channels, one of `noise::COLORS`
    NoiseColor,
    /// a spring, as a key's `spring` writes it: `{ bounce, duration }`, `{ stiffness, damping }` or a spring token
    Spring,
}

#[derive(Clone, Copy)]
struct Spec {
    /// The renderer can lay a gradient over this colour's box.
    gradient: bool,
    geometric: bool,
    /// words a person reads (`Compiler::words`)
    words: bool,
    name: &'static str,
    ty: Type,
    /// can be keyframed
    keys: bool,
    range: Option<(f64, f64)>,
}

/// What a component's own `const` is lowered as: a number, which may change over time
const COMPONENT_CONST: Spec = p("const", Type::Number, true, None);

const fn p(name: &'static str, ty: Type, keys: bool, range: Option<(f64, f64)>) -> Spec {
    Spec {
        gradient: false,
        geometric: false,
        words: false,
        name,
        ty,
        keys,
        range,
    }
}

const fn paint(name: &'static str) -> Spec {
    Spec {
        gradient: true,
        ..p(name, Type::Color, false, None)
    }
}

const PLACE: &[Spec] = &[
    p("x", Type::Number, true, None),
    p("y", Type::Number, true, None),
    p("anchorX", Type::Number, true, Some((f64::MIN, f64::MAX))),
    p("anchorY", Type::Number, true, Some((f64::MIN, f64::MAX))),
    // x and y together, moving along a path with its own tangents (keys only; a still position is x and y)
    p("position", Type::Motion, true, None),
    p("motionPath", Type::MotionPath, false, None),
    p("motionProgress", Type::Number, true, Some((0., 1.))),
    p("rotate", Type::Number, true, None),
    // turned in depth about its centre (degrees, as CSS rotateX / rotateY; After Effects' X and Y Rotation), seen at an
    // angle by its container's camera; a group's turn, the camera's tilt and pan (docs/decisions/camera.md, point 5)
    p("rotateX", Type::Number, true, None),
    p("rotateY", Type::Number, true, None),
    p("scale", Type::Number, true, Some((0.0, 100.0))),
    // a stretch along its own x or y, on top of scale
    p("scaleX", Type::Number, true, Some((-1e4, 1e4))),
    p("scaleY", Type::Number, true, Some((-1e4, 1e4))),
    // a stretch in depth, on top of scale: what follows it (`parent`) or is in it (a group seen through its container's
    // camera) stands at its z times this, a line's points in depth spread by it, a page drawn outside reads it as
    // `scaleZ`; a flat layer looks the same
    p("scaleZ", Type::Number, true, Some((-1e4, 1e4))),
    p("opacity", Type::Number, true, Some((0.0, 1.0))),
    // depth, for a container's camera: nearer is larger, and drawn over what is farther
    p("z", Type::Number, true, None),
    // not seen through the camera: drawn where it is, as on a screen in front of the lens
    p("fixed", Type::Bool, false, None),
    // Explicit layer switch. Absent preserves legacy fixed, ordering and camera gaps.
    p("threeD", Type::Bool, false, None),
    p("originZ", Type::Number, true, None),
    // above 0: drawn over everything else under its container's camera wherever its depth puts it (a carrier that must
    // never go behind a card it flies past), still placed, sized and blurred by its depth, and under what is fixed
    p("front", Type::Number, true, Some((0.0, 1.0))),
    // drawn and laid out only while true (not 0): `when={!empty(kicker)}`; false takes its gap in a row with it
    p("when", Type::Number, true, None),
    // motion blur: smeared along its move while a shutter is open this many degrees of a frame (180: half a frame)
    p("motionBlur", Type::Number, false, Some((0.0, 720.0))),
    p("motionBlurOff", Type::Bool, false, None),
    // Gaussian blur, its standard deviation in its own units (CSS `filter: blur()`)
    p("blur", Type::Number, true, Some((0.0, 1e3))),
    // follows another layer of its container (by id), as After Effects' parenting: placed in its space, turned and
    // scaled with it; never its opacity, time or effects (docs/decisions/camera.md, point 6)
    p("parent", Type::String, false, None),
    // seen only where another layer of its container is drawn (After Effects' track matte), after its own effects and
    // transform: that layer's alpha, its light (`luma`), or where it is not drawn (`inverse`)
    p("matte", Type::Reference, false, None),
    p("matteMode", Type::Mask, false, None),
    // the timeline's layer switches (docs/decisions/tsx-format.md#switches): not drawn nor heard, with what is in it;
    // while any element is solo, only what is solo, in one, or holds one is drawn and heard; its sound silenced; kept
    // from edits (the operations'); its label colour. Not a layer's node's: its layer's (`switch-on-node`)
    p("off", Type::Bool, false, None),
    p("solo", Type::Bool, false, None),
    p("muted", Type::Bool, false, None),
    p("locked", Type::Bool, false, None),
    p("label", Type::String, false, None),
    // what people call it, any text beside its id (docs/decisions/tsx-format.md#ids): for the timeline and the
    // operations' answers, never drawn
    p("displayName", Type::String, false, None),
];

/// Whether this element or one in it is solo.
fn holds_solo(n: &Node) -> bool {
    n.bool("solo") || n.children.iter().any(holds_solo)
}

/// The layer switches read once the composition is: an element off, or (while any is solo, `solo`) neither solo, in a
/// solo one, nor holding one, is not drawn (`when` 0) nor heard; one muted, or in a muted one, is not heard (an
/// `<Audio>`'s or a `<Video>`'s sound, `volume` 0). `locked` and `label` are for people and the operations, and change nothing drawn.
fn switch(nodes: &mut [Node], solo: bool, in_solo: bool, muted: bool) {
    for n in nodes {
        let own = n.bool("solo");
        let hidden =
            n.bool("off") || (solo && !own && !in_solo && !n.children.iter().any(holds_solo));
        if hidden {
            n.props.insert("when", Param::Fixed(Value::Num(0.0)));
        }
        let quiet = muted || hidden || n.bool("muted");
        if quiet && matches!(n.kind, Kind::Audio | Kind::Video) {
            n.props.insert("volume", Param::Fixed(Value::Num(0.0)));
        }
        if hidden || quiet {
            // what it remembers of its props (their names' sketch, whether it is still) is of the props before
            n.memo = Memo::default();
        }
        switch(&mut n.children, solo, in_solo || own, quiet);
    }
}

/// The prop a track's `volume` is carried on to the sounds on it (sounds.rs): a level its clips' own volume, keyed or
/// still, is multiplied by. Never written: `track_volume` puts it there.
pub(crate) const TRACK_GAIN: &str = "trackGain";

/// A track's volume (a fader in its header, 1: as its clips are) on every `<Audio>` and `<Video>` in its clips, as
/// [`TRACK_GAIN`]: their own volume stays theirs, keys and all, and the track's scales what they give. Taken off the
/// track, which draws and sounds nothing itself.
fn track_volume(track: &mut Node) {
    let Some(Param::Fixed(Value::Num(v))) = track.props.remove("volume") else {
        return;
    };
    fn on(nodes: &mut [Node], v: f64) {
        for n in nodes {
            if matches!(n.kind, Kind::Audio | Kind::Video) {
                let g = match n.props.get(TRACK_GAIN) {
                    Some(Param::Fixed(Value::Num(g))) => g * v,
                    _ => v,
                };
                n.props.insert(TRACK_GAIN, Param::Fixed(Value::Num(g)));
                n.memo = Memo::default();
            }
            on(&mut n.children, v);
        }
    }
    if v != 1.0 {
        on(&mut track.children, v);
    }
}

/// A track composition's clips in the order they draw, once `switch` has read each track's switches onto them: track 1
/// first, each track's clips as written. A track draws nothing itself, so its clips stand in its place; one switched off
/// (or not solo while another is) passes that on, as its clips are what is not drawn.
fn unfold_tracks(tracks: Vec<Node>) -> Vec<Node> {
    let mut out = vec![];
    for track in tracks {
        let hidden =
            matches!(track.props.get("when"), Some(Param::Fixed(Value::Num(v))) if *v == 0.0);
        for mut clip in track.children {
            clip.track.clone_from(&track.id);
            if hidden {
                clip.props.insert("when", Param::Fixed(Value::Num(0.0)));
                clip.memo = Memo::default();
            }
            out.push(clip);
        }
    }
    out
}

/// The layer switches (PLACE's last five), which a layer's node does not take.
const SWITCHES: [&str; 5] = ["off", "solo", "muted", "locked", "label"];
/// The label colours a `label` names (studio/ui/labels.ts LABELS).
const LABELS: [&str; 8] = [
    "amber", "blue", "clay", "green", "pink", "purple", "red", "teal",
];
/// how a drawn element's picture mixes with what is under it (a group's `blend`, on one element)
const BLEND: Spec = p("blend", Type::Blend, true, None);
const DRAW: &[Spec] = &[
    paint("fill"),
    paint("stroke"),
    p("strokeWidth", Type::Number, true, Some((0.0, 1e4))),
    p("fillRule", Type::FillRule, false, None),
    p("lineCap", Type::LineCap, false, None),
    p("lineJoin", Type::LineJoin, false, None),
    p("miterLimit", Type::Number, false, Some((1.0, f64::MAX))),
    p("dash", Type::Dash, false, None),
    p("dashOffset", Type::Number, true, Some((f64::MIN, f64::MAX))),
    p("trimBy", Type::TrimBy, false, None),
    p("taper", Type::Taper, false, None),
];
const PATH_OPS: &[Spec] = &[
    p("trimOffset", Type::Number, true, None),
    p("trimStart", Type::Number, true, Some((0.0, 1.0))),
    p("trimEnd", Type::Number, true, Some((0.0, 1.0))),
    p("offset", Type::Number, true, Some((-1e4, 1e4))),
];
/// one corner's own radius, in place of `radius` there (CSS border-radius): a chat bubble's tail corner is square
const CORNERS: [Spec; 4] = [
    p("radiusTopLeft", Type::Number, true, Some((0.0, 1e5))),
    p("radiusTopRight", Type::Number, true, Some((0.0, 1e5))),
    p("radiusBottomRight", Type::Number, true, Some((0.0, 1e5))),
    p("radiusBottomLeft", Type::Number, true, Some((0.0, 1e5))),
];
const RECT: &[Spec] = &[
    p("w", Type::Number, true, Some((0.0, 1e5))),
    p("h", Type::Number, true, Some((0.0, 1e5))),
    p("radius", Type::Number, true, Some((0.0, 1e5))),
    p("boxShadow", Type::BoxShadow, false, None),
    CORNERS[0],
    CORNERS[1],
    CORNERS[2],
    CORNERS[3],
];
const ELLIPSE: &[Spec] = &[
    p("w", Type::Number, true, Some((0.0, 1e5))),
    p("h", Type::Number, true, Some((0.0, 1e5))),
];
const POLYGON: &[Spec] = &[
    p("sides", Type::Number, true, Some((3.0, 256.0))),
    p("radius", Type::Number, true, Some((0.0, 1e5))),
];
const STAR: &[Spec] = &[
    p("points", Type::Number, true, Some((2.0, 256.0))),
    p("radius", Type::Number, true, Some((0.0, 1e5))),
    p("inner", Type::Number, true, Some((0.0, 1.0))),
];
/// any outline, as SVG path data, in its own units around (0, 0); or a line through `points`, which may lie in depth:
/// seen through a container's perspective camera each point is projected, and the stroke is as thick as its distance
/// draws it
const PATH: &[Spec] = &[
    p("d", Type::PathData, true, None),
    p("points", Type::Points, false, None),
];
/// one outline turning into the next: its children are paths, `progress` runs from 0 (the first) to n − 1 (the last)
const MORPH: &[Spec] = &[p("progress", Type::Number, true, Some((-1e4, 1e4)))];
/// a page or component drawn by an outside renderer: what it is (`src`), its box, and where its baked frames are
/// (`frames`, a path with `{n}` for the frame number, five digits)
/// a page, drawn at its own time, `offset` seconds in
const HTML: &[Spec] = &[
    p("src", Type::String, false, None),
    p("w", Type::Number, true, Some((0.0, 1e5))),
    p("h", Type::Number, true, Some((0.0, 1e5))),
    p("frames", Type::String, false, None),
    p("offset", Type::Number, false, None),
];
pub const LOG_PRESETS: &[&str] = &[
    "inherit",
    "slog3-sgamut3",
    "slog3-sgamut3cine",
    "vlog-vgamut",
    "clog2-cgamut",
    "clog3-cgamut",
    "logc3-awg3",
    "logc4-awg4",
    "applelog",
    "applelog2-awg",
    "dlog-dgamut",
    "flog-fgamut",
    "flog2-fgamut",
    "flog2c-fgamutc",
];
/// The built-in spaces a colour space transform (`cstSource`, `cstTarget`) names: the working space, and each camera
/// Log curve with its gamut as code values (the interpretations' ids). A project's configuration adds `ocio:<name>`.
pub const CST_SPACES: &[&str] = &[
    "working",
    "slog3-sgamut3",
    "slog3-sgamut3cine",
    "vlog-vgamut",
    "clog2-cgamut",
    "clog3-cgamut",
    "logc3-awg3",
    "logc4-awg4",
    "applelog",
    "applelog2-awg",
    "dlog-dgamut",
    "flog-fgamut",
    "flog2-fgamut",
    "flog2c-fgamutc",
];
const FITS: &[&str] = &["cover", "contain", "fill", "none", "scale-down"];
/// how a sound at another speed sounds (engine/src/mix.rs `Pitch`)
const PITCHES: &[&str] = &["keep", "shift"];
const IMAGE: &[Spec] = &[
    p("src", Type::String, false, None),
    p("w", Type::Number, true, Some((0.0, 1e5))),
    p("h", Type::Number, true, Some((0.0, 1e5))),
    p("fit", Type::Fit, true, None),
    p("logPreset", Type::LogPreset, true, None),
    p("logEnabled", Type::Bool, true, None),
    p("logStrength", Type::Number, true, Some((0.0, 100.0))),
    p("cstSource", Type::ColourSpace, true, None),
    p("cstTarget", Type::ColourSpace, true, None),
    p("cstEnabled", Type::Bool, true, None),
    p("cstStrength", Type::Number, true, Some((0.0, 100.0))),
    p("radius", Type::Number, true, Some((0.0, 1e5))),
    paint("fill"),
    paint("stroke"),
    p("strokeWidth", Type::Number, true, Some((0.0, 1e4))),
];
/// its box, its fragment shader, and how finely it draws (a share of the box's pixels: a soft field needs few); each
/// `u…` attribute gives the uniform of its name (a number, keys or an expression; or a colour), `name_i` an array's
/// element i
const SHADER: &[Spec] = &[
    p("w", Type::Number, true, Some((0.0, 1e5))),
    p("h", Type::Number, true, Some((0.0, 1e5))),
    p("frag", Type::String, false, None),
    p("resolution", Type::Number, false, Some((0.05, 1.0))),
    // a filter's: how far it draws outside what its layer drew (px), and whether it works in linear light
    p("reach", Type::Number, true, Some((0.0, 1e4))),
    p("linear", Type::Bool, false, None),
];
/// procedural noise in a w × h box (`format/noise.rs`): `type` (fractal, turbulent, cells, grain), `size` (px a
/// feature spans; a grain's size), `octaves` and `roughness` (each finer layer's strength), `seed`, `evolution` (keyed)
/// plus `speed` a second, `contrast` and `brightness` about mid grey, `color` (mono or rgb: a pattern per channel), and
/// `rate` (a grain's new patterns a second). `speed` and `rate` are one value each: the pattern at t is the value times
/// t, so a key would make it jump (summing them over time is for later)
const NOISE: &[Spec] = &[
    p("w", Type::Number, true, Some((0.0, 1e5))),
    p("h", Type::Number, true, Some((0.0, 1e5))),
    p("type", Type::NoiseKind, false, None),
    p("size", Type::Number, true, Some((0.5, 1e5))),
    p("octaves", Type::Number, true, Some((1.0, 10.0))),
    p("roughness", Type::Number, true, Some((0.0, 1.0))),
    p("seed", Type::Number, false, None),
    p("evolution", Type::Number, true, None),
    p("speed", Type::Number, false, None),
    p("contrast", Type::Number, true, Some((0.0, 100.0))),
    p("brightness", Type::Number, true, Some((-1.0, 1.0))),
    p("color", Type::NoiseColor, false, None),
    p("rate", Type::Number, false, Some((1.0, 240.0))),
    p("resolution", Type::Number, false, Some((0.05, 1.0))),
];
/// a filter's `<Step>`: its shader and its picture's share of the filter's size; each `u…` attribute gives a uniform, or
/// names an earlier step whose picture it reads (`uBlur={ref("blur")}`)
const STEP: &[Spec] = &[
    p("w", Type::Number, false, None),
    p("h", Type::Number, false, None),
    p("frag", Type::String, false, None),
    p("resolution", Type::Number, false, Some((0.05, 1.0))),
];
use crate::scene::{MAX_FILTER_STEPS as MOST_STEPS, MAX_FIXED_PIXELS, MAX_STEP_SIDE};
/// A sampler reads either a project file or the index of an earlier step.
const PICTURE_FILE: &str = "moga:picture:";
const READS: &str = "moga:read:";
/// a video is an image whose picture follows time: from its `start`, `offset` seconds into the clip, at `speed` (keyed,
/// integrated over time; 0 holds a frame), or showing `time` seconds of it (a time remap)
const VIDEO: &[Spec] = &[
    p("src", Type::String, false, None),
    p("w", Type::Number, true, Some((0.0, 1e5))),
    p("h", Type::Number, true, Some((0.0, 1e5))),
    p("fit", Type::Fit, true, None),
    p("logPreset", Type::LogPreset, true, None),
    p("logEnabled", Type::Bool, true, None),
    p("logStrength", Type::Number, true, Some((0.0, 100.0))),
    p("cstSource", Type::ColourSpace, true, None),
    p("cstTarget", Type::ColourSpace, true, None),
    p("cstEnabled", Type::Bool, true, None),
    p("cstStrength", Type::Number, true, Some((0.0, 100.0))),
    p("radius", Type::Number, true, Some((0.0, 1e5))),
    paint("fill"),
    paint("stroke"),
    p("strokeWidth", Type::Number, true, Some((0.0, 1e4))),
    p("start", Type::Number, false, None),
    p("offset", Type::Number, false, Some((0.0, 1e6))),
    // keyed, its source time is its integral (`Node::own_time`); 0 holds a frame
    p("speed", Type::Number, true, Some((0.0, 100.0))),
    // the source time it shows, as a value of its own (a time remap), in place of speed and offset
    p("time", Type::Number, true, Some((0.0, 1e6))),
    // its own sound at another speed: its pitch kept (the default) or moved with its speed
    p("pitch", Type::Pitch, false, None),
    // its own sound's level and fades, as an `<Audio>`'s (sounds.rs reads them on any element it hears)
    p("volume", Type::Number, true, Some((0.0, 10.0))),
    p("duckedFrom", Type::Number, true, Some((0.0, 10.0))),
    p("fadeIn", Type::Number, false, Some((0.0, 1e4))),
    p("fadeOut", Type::Number, false, Some((0.0, 1e4))),
    // the track composition's track it is on: what a real-time preview holds while it is not decoded yet
    p("track", Type::String, false, None),
];
const REPEAT: &[Spec] = &[
    p("stagger", Type::Number, false, Some((0.0, 60.0))),
    p("rotateEach", Type::Number, true, None),
    p("scaleEach", Type::Number, true, Some((0.0, 100.0))),
    p("opacityEach", Type::Number, true, Some((0.0, 1.0))),
    p("count", Type::Number, true, Some((0.0, 100000.0))),
    p("columns", Type::Number, true, Some((1.0, 100000.0))),
    p("gap", Type::Number, true, None),
    p("gapY", Type::Number, true, None),
];
/// a text's units, each drawing what the node holds: split by character, word, `auto` (Chinese, Japanese and Korean by
/// character, the rest by word) or line
const UNITS: &[Spec] = &[p("split", Type::Split, false, None)];
const TRIM: &[Spec] = &[
    p("start", Type::Number, true, Some((0.0, 1.0))),
    p("end", Type::Number, true, Some((0.0, 1.0))),
    p("offset", Type::Number, true, None),
    p("each", Type::Bool, false, None),
];
const TEXT: &[Spec] = &[
    Spec {
        words: true,
        ..p("text", Type::String, true, None)
    },
    p("font", Type::String, false, None),
    p("size", Type::Number, true, Some((1.0, 2000.0))),
    p("weight", Type::Number, false, Some((1.0, 1000.0))),
    paint("color"),
    p("align", Type::Align, true, None),
    p("w", Type::Number, true, Some((0.0, 1e5))),
    p("reveal", Type::Number, true, Some((0.0, 1.0))),
    p("wrap", Type::Bool, false, None),
    p("letterSpacing", Type::Number, true, Some((-1.0, 1.0))),
    // a counter: `value` written where the text says `{}`, rounded to `digits` places
    p("value", Type::Number, true, None),
    p("digits", Type::Number, true, Some((0.0, 6.0))),
    // typed out: how many of its characters show (a fraction: the last one fading in), the rest taking no room unless
    // `hold`; and a caret after the last one shown, at this opacity
    p("typed", Type::Number, true, Some((0.0, 1e6))),
    p("hold", Type::Bool, false, None),
    p("caret", Type::Number, true, Some((0.0, 1.0))),
    // a text animator: split into "chars" or "words", each unit reads unitY, unitScale, unitOpacity and unitBlur `stagger`
    // seconds after the one before
    p("split", Type::Split, false, None),
    p("stagger", Type::Number, false, Some((-60.0, 60.0))),
    // which unit goes first (start, end, center, edges, random by staggerSeed), and how the delays spread over the
    // units: a curve from the first unit's delay to the last's (linear unless set)
    p("staggerFrom", Type::Order, false, None),
    p("staggerSeed", Type::Number, false, None),
    p("staggerEase", Type::Curve, false, None),
    p("unitY", Type::Number, true, None),
    p("unitScale", Type::Number, true, Some((0.0, 100.0))),
    p("unitOpacity", Type::Number, true, Some((0.0, 1.0))),
    p("unitBlur", Type::Number, true, Some((0.0, 1e3))),
    p("unitWeight", Type::Number, true, Some((1.0, 1000.0))),
    // each unit seen only inside its line's box (a little more above and below), so a unit moved by unitY rises out of
    // a mask
    p("unitMask", Type::Bool, false, None),
    // its lines this many times its size apart (1.15 unless set)
    p("lineHeight", Type::Number, false, Some((0.5, 5.0))),
    // wrapped lines balanced, as CSS text-wrap: balance
    p("balance", Type::Bool, false, None),
    // its box only as wide as its longest line, up to w (CSS fit-content)
    p("hug", Type::Bool, false, None),
    // a run of its words marked (the first place they are found): in markColor as markProgress goes 0 → 1, a line
    // in markColor running under them
    p("mark", Type::String, false, None),
    p("marks", Type::Marks, false, None),
    p("markColor", Type::Color, false, None),
    p("markProgress", Type::Number, true, Some((0.0, 1.0))),
    // how thick its line is, times its own: 0 colours the run with no line
    p("markLine", Type::Number, true, Some((0.0, 10.0))),
    // "line" (a line under the run, the run turning to markColor) or "fill" (a highlighter: a box of markColor growing
    // behind it, 0.06em past each end, its words turning to markText once the box is half way)
    p("markStyle", Type::String, false, None),
    p("markText", Type::Color, false, None),
    // its width on the face's wdth axis, in % (CSS font-stretch)
    p("stretch", Type::Number, true, Some((25.0, 400.0))),
    // figures all one width (CSS font-variant-numeric: tabular-nums)
    p("tabular", Type::Bool, false, None),
    // in capitals (CSS text-transform: uppercase)
    p("upper", Type::Bool, false, None),
    // its glyphs outlined (CSS -webkit-text-stroke); color="transparent" leaves them hollow
    paint("stroke"),
    p("strokeWidth", Type::Number, true, Some((0.0, 1e3))),
    // the outline behind all its words, so only the half outside them shows and thin strokes keep their colour (CSS
    // paint-order: stroke): a caption's edge
    p("strokeBehind", Type::Bool, false, None),
    // a unit shown as another character: `unitGlyph` k ≥ 0 shows glyphs[k] in its place (a decode's scramble), -1 its
    // own character, -2 nothing
    p("glyphs", Type::String, false, None),
    p("unitGlyph", Type::Number, true, None),
    // each unit turned about the horizontal line through its origin, in degrees (a flip in), through perspective(6em)
    p("unitRotateX", Type::Number, true, None),
    // where each unit scales and turns about, down its line's box: 0 its top, 1 its foot
    p("unitOriginY", Type::Number, false, Some((-2.0, 3.0))),
    p("pathOffset", Type::Number, true, None),
    p("baselineShift", Type::Number, true, None),
];
const COMP: &[Spec] = &[
    p("width", Type::Number, false, Some((1.0, 16384.0))),
    p("height", Type::Number, false, Some((1.0, 16384.0))),
    p("fps", Type::Number, false, Some((1.0, 120.0))),
    p("duration", Type::Number, false, Some((0.0, 86400.0))),
    p("background", Type::Color, false, None),
    p("blend", Type::BlendSpace, false, None),
    p("theme", Type::Theme, false, None),
    p("seed", Type::Seed, false, None),
    p("variant", Type::Variant, false, None),
    // "tracks": an editing composition whose clips sit on `<Track>`s (timeline.md, two kinds of composition)
    p("timeline", Type::String, false, None),
    // its sound's master (media.md#loudness): the integrated loudness it was brought to (LUFS), the gain that took it
    // there (dB, written by normalize_loudness), and the true-peak ceiling its limiter holds (dBTP)
    p("loudness", Type::Number, false, Some((-70.0, 0.0))),
    p("loudnessGain", Type::Number, false, Some((-60.0, 20.0))),
    p("truePeak", Type::Number, false, Some((-20.0, 0.0))),
];
/// a track of a track composition: a folder of clips with the track's switches, and nothing drawn or timed of its own
/// (timeline.md, state); `sync` says whether a ripple moves it, for the operations only
const TRACK: &[Spec] = &[
    p("off", Type::Bool, false, None),
    p("solo", Type::Bool, false, None),
    p("muted", Type::Bool, false, None),
    p("locked", Type::Bool, false, None),
    p("sync", Type::Bool, false, None),
    p("label", Type::String, false, None),
    // what people call it, any text beside its id; its number is still its place
    p("displayName", Type::String, false, None),
    // its fader: what is heard of every sound on it, 1 as its clips have it (0 to 2, +6 dB at most), not keyed
    p("volume", Type::Number, false, Some((0.0, 2.0))),
];
const EASES: &[&str] = &["hold", "linear", "smooth", "bezier", "in", "out", "inOut"];
const ALIGNS: &[&str] = &["left", "center", "right"];
const ORDERS: &[&str] = &["start", "end", "center", "edges", "random"];
const BLENDS: &[&str] = &[
    "normal",
    "multiply",
    "screen",
    "add",
    "overlay",
    "softLight",
    "difference",
    "exclusion",
    "darken",
    "lighten",
    "colorDodge",
    "colorBurn",
    "hardLight",
    "subtract",
    "divide",
    "hue",
    "saturation",
    "color",
    "luminosity",
];
const MASKS: &[&str] = &["alpha", "luma", "inverse"];
const SPLITS: &[&str] = &["chars", "words", "auto", "lines"];
/// a group is a container: its own time (from `start`, for `duration`, at `speed`, from `offset` into its children's
/// time), a blend mode, and a mask (its first child)
const GROUP: &[Spec] = &[
    p("start", Type::Number, false, None),
    p("duration", Type::Number, false, Some((0.0, 86400.0))),
    p("speed", Type::Number, true, Some((-100.0, 100.0))),
    p("offset", Type::Number, false, None),
    p("blend", Type::Blend, true, None),
    // its children's time as a value of its own (a time remap), in place of speed and offset
    p("time", Type::Number, true, None),
    // its children seen only on frames of this rate, as a composition keeps its own frames inside another
    p("fps", Type::Number, false, Some((0.0, 1000.0))),
    // a w × h box from (0, 0), which `clip` keeps its children inside
    p("w", Type::Number, true, Some((0.0, 1e5))),
    p("h", Type::Number, true, Some((0.0, 1e5))),
    p("clip", Type::Bool, false, None),
    p("radius", Type::Number, true, Some((0.0, 1e5))),
    // turned in depth (PLACE's `rotateX`, `rotateY`) about its origin, the pivot `originZ` in front of (+) or behind
    // (−) the plane, seen from `perspective` away (0: no perspective); the group is drawn flat, then laid down turned
    p("perspective", Type::Number, true, Some((0.0, 1e6))),
];
/// children laid side by side (`<Row>`) or one under another (`<Column>`), as Figma's auto layout and CSS flex lay them:
/// `gap` between them (a child as long as zero takes its gap with it), `padding` around them (or `paddingX`, `paddingY`,
/// or each side's: `paddingLeft`, `paddingRight`, `paddingTop`, `paddingBottom`), `justify` along the line
/// ("start", "center", "end" or "between", which parts them evenly across the room left) and `align` across it
/// ("start", "center" or "end"; "left", "top", "right" and "bottom" too). It hugs its children unless given `w` or `h`, and draws `fill`,
/// `stroke` and `radius` behind them, and `clip` keeps them inside its box; it turns and scales about `originX`, `originY` (shares of its box, ½ by
/// default). Each child keeps its own x and y as a nudge from where it is laid.
const ROW: &[Spec] = &[
    p("transition", Type::Transition, false, None),
    p("gap", Type::Number, true, Some((-1e5, 1e5))),
    p("padding", Type::Number, true, Some((0.0, 1e5))),
    p("paddingX", Type::Number, true, Some((0.0, 1e5))),
    p("paddingY", Type::Number, true, Some((0.0, 1e5))),
    p("paddingLeft", Type::Number, true, Some((0.0, 1e5))),
    p("paddingRight", Type::Number, true, Some((0.0, 1e5))),
    p("paddingTop", Type::Number, true, Some((0.0, 1e5))),
    p("paddingBottom", Type::Number, true, Some((0.0, 1e5))),
    p("justify", Type::String, false, None),
    p("align", Type::String, false, None),
    p("w", Type::Number, true, Some((0.0, 1e5))),
    p("h", Type::Number, true, Some((0.0, 1e5))),
    p("radius", Type::Number, true, Some((0.0, 1e5))),
    p("boxShadow", Type::BoxShadow, false, None),
    CORNERS[0],
    CORNERS[1],
    CORNERS[2],
    CORNERS[3],
    p("clip", Type::Bool, false, None),
    p("originX", Type::Number, true, Some((-1e3, 1e3))),
    p("originY", Type::Number, true, Some((-1e3, 1e3))),
    DRAW[0],
    DRAW[1],
    DRAW[2],
];
/// how its container sees the elements in it: from (x, y, z), `lens` pixels from the picture plane (0: flat, no
/// perspective), magnified by `zoom`, turned by `roll`; not drawn itself. Filming from `start` for `duration` (seconds of
/// its container, default all of it); at each time the last camera in a container that is filming is the one used
/// (docs/decisions/camera.md, point 1).
const CAMERA: &[Spec] = &[
    // the point it looks at (After Effects' point of interest), moving along its own path like a position
    p("target", Type::Motion, true, None),
    p("orient", Type::Orient, false, None),
    // (PLACE's `rotateX` and `rotateY` turn it about its eye: tilt, up is positive, and pan, right is positive,
    // degrees, after `target` aims it)
    p("start", Type::Number, false, None),
    p("duration", Type::Number, false, Some((0.0, 86400.0))),
    p("lens", Type::Number, true, Some((0.0, 1e6))),
    Spec {
        geometric: true,
        ..p("zoom", Type::Number, true, Some((0.0, 1e3)))
    },
    p("roll", Type::Number, true, None),
    p("aperture", Type::Number, true, Some((0.0, 1e3))),
    // the distance in focus, px from the eye along the view axis (After Effects' Focus Distance; default `lens`)
    p("focusDistance", Type::Number, true, Some((0.0, 1e7))),
    p("focusOn", Type::Reference, false, None),
    // the layer its eye follows, through `followSpring`; its own x, y, z are then an offset from that layer's centre
    // (docs/decisions/camera.md §4c)
    p("follow", Type::Reference, false, None),
    p("followSpring", Type::Spring, false, None),
    // motion blur for everything it sees: how long the shutter is open, in degrees of a frame (180: half a frame)
    p("shutter", Type::Number, false, Some((0.0, 720.0))),
];
/// a null (After Effects' null object): never drawn, a transform other layers follow through `parent`, live from
/// `start` for `duration`
const NULL: &[Spec] = &[
    p("value", Type::Number, true, None),
    p("start", Type::Number, false, None),
    p("duration", Type::Number, false, Some((0.0, 86400.0))),
];
/// an adjustment (After Effects' adjustment layer): grades everything drawn before it in its container, as
/// core/grade.ts does: `exposure` (stops), `contrast` (-1 to 1), `saturation` (0 to 2), `temperature` and `tint` (-1 to
/// 1), then on display values (0 to 1) levels (`inputBlack`, `inputWhite`, `gamma`, `outputBlack`, `outputWhite`, as
/// After Effects' Levels), the master `curve` ([in, out] points), a `threshold` (luma at or past it white, the rest
/// black) and a `gradientMap` (a CSS gradient whose stops luma 0 to 1 picks from), and a `.cube` `lut` (display values
/// in) taken `lutMix` of the way; its `opacity` mixes the graded picture over the untouched one; `blur` softens it (a Gaussian, standard deviation in px). It covers the whole frame and has no box of
/// its own, unless it holds shapes: then it changes only what is behind them (CSS backdrop-filter), through their
/// alpha, and what is drawn after it is left alone.
const GRADE: &[Spec] = &[
    p("blur", Type::Number, true, Some((0.0, 1e3))),
    p("exposure", Type::Number, true, Some((-8.0, 8.0))),
    p("contrast", Type::Number, true, Some((-1.0, 1.0))),
    p("saturation", Type::Number, true, Some((0.0, 2.0))),
    p("temperature", Type::Number, true, Some((-1.0, 1.0))),
    p("tint", Type::Number, true, Some((-1.0, 1.0))),
    p("lut", Type::String, false, None),
    p("lutMix", Type::Number, true, Some((0.0, 1.0))),
    p("inputBlack", Type::Number, true, Some((0.0, 1.0))),
    p("inputWhite", Type::Number, true, Some((0.0, 1.0))),
    p("gamma", Type::Number, true, Some((0.1, 10.0))),
    p("outputBlack", Type::Number, true, Some((0.0, 1.0))),
    p("outputWhite", Type::Number, true, Some((0.0, 1.0))),
    p("curve", Type::Points, false, None),
    p("threshold", Type::Number, true, Some((0.0, 1.0))),
    paint("gradientMap"),
];
/// an effect: the picture it takes, blurred
const BLUR: &[Spec] = &[p("radius", Type::Number, true, Some((0.0, 1e3)))];
/// an effect: its picture's blurred copy added under it, in `color` when set (its own colours when not)
const GLOW: &[Spec] = &[
    p("radius", Type::Number, true, Some((0.0, 1e3))),
    p("color", Type::Color, false, None),
    p("opacity", Type::Number, true, Some((0.0, 1.0))),
];
/// particles born and sent out (`seed` an integer, not keyed; `rate` births a second, keyed or not: births follow
/// its running total, `particle_limit::Births`)
const EMITTER: &[Spec] = &[
    p("rate", Type::Number, true, Some((0.0, 100_000.0))),
    p("seed", Type::Number, false, None),
    p("x", Type::Number, true, None),
    p("y", Type::Number, true, None),
    p("angle", Type::Number, true, None),
    p("spread", Type::Number, true, Some((0.0, 360.0))),
    p("speed", Type::Number, true, None),
    p("life", Type::Number, true, Some((0.0, 3600.0))),
    p("speedVariance", Type::Number, true, Some((0.0, 1.0))),
    p("lifeVariance", Type::Number, true, Some((0.0, 1.0))),
    p("sizeVariance", Type::Number, true, Some((0.0, 1.0))),
    p("on", Type::On, false, None),
];
/// particles moved
const SOLVER: &[Spec] = &[
    p("gravity", Type::Number, true, None),
    p("wind", Type::Number, true, None),
    p("turbulence", Type::Number, true, Some((0., f64::MAX))),
    p("attractor", Type::Attractor, false, None),
    p("drag", Type::Number, true, Some((0.0, 100.0))),
];
/// Life keys keep their 0..1 domain when the element or a container moves in time.
fn life_curve(name: &str) -> bool {
    matches!(name, "opacityOverLife" | "scaleOverLife")
}

/// a node drawn at each particle
const INSTANCES: &[Spec] = &[
    p("scale", Type::Number, true, None),
    p("shrink", Type::Bool, false, None),
    p("align", Type::Velocity, false, None),
    p("opacityOverLife", Type::Number, true, Some((0.0, 1.0))),
    p("scaleOverLife", Type::Number, true, None),
];
/// an effect: its picture moved by a map node's red (across, up to `x` px) and green (down, up to `y`)
const DISPLACE: &[Spec] = &[
    p("x", Type::Number, true, None),
    p("y", Type::Number, true, None),
];
/// an effect: its picture's shape, blurred, in `color`, moved by `x` `y` and laid under it (CSS drop-shadow)
const SHADOW: &[Spec] = &[
    p("blur", Type::Number, true, Some((0.0, 1e3))),
    p("color", Type::Color, false, None),
    p("x", Type::Number, true, None),
    p("y", Type::Number, true, None),
    p("opacity", Type::Number, true, Some((0.0, 1.0))),
];
/// sound: played, not drawn
const AUDIO: &[Spec] = &[
    p("src", Type::String, false, None),
    p("volume", Type::Number, true, Some((0.0, 10.0))),
    // its volume before duck_music laid a dip over it (ops/registry/duck.ts): kept so ducking again starts from it
    // and taking the dip away puts it back; nothing plays it
    p("duckedFrom", Type::Number, true, Some((0.0, 10.0))),
    p("start", Type::Number, false, None),
    p("offset", Type::Number, false, Some((0.0, 1e6))),
    p("fadeIn", Type::Number, false, Some((0.0, 1e4))),
    p("fadeOut", Type::Number, false, Some((0.0, 1e4))),
    // keyed, the file's second it plays is its integral (`Node::own_time`); 0 holds still, silent
    p("speed", Type::Number, true, Some((0.0, 100.0))),
    p("pitch", Type::Pitch, false, None),
];

fn makes_path(kind: Kind) -> bool {
    matches!(
        kind,
        Kind::Rect
            | Kind::Ellipse
            | Kind::Polygon
            | Kind::Star
            | Kind::Path
            | Kind::Morph
            | Kind::Union
            | Kind::Intersect
            | Kind::Subtract
            | Kind::Xor
            | Kind::Outline
            | Kind::Trim
    )
}

/// Query the exact attributes checked by this compiler. Wiring is described separately by the graph editor.
pub fn node_attributes(tag: &str) -> String {
    if tag == "Step" {
        let params: serde_json::Map<_, _> = STEP
            .iter()
            .map(|s| {
                let mut v = serde_json::json!({"type": s.ty, "keyable": s.keys});
                if let Some(range) = s.range {
                    v["range"] = serde_json::json!(range);
                }
                (s.name.to_owned(), v)
            })
            .collect();
        return serde_json::Value::Object(params).to_string();
    }
    let Some(kind) = tag_kind(tag) else {
        return "null".into();
    };
    // a sound effect: its own values, each in its own range, with its unit and default
    if let Some(k) = crate::sound_effects::kind(tag).filter(|_| kind == Kind::SoundEffect) {
        let mut params = serde_json::Map::new();
        for p in k.params {
            params.insert(
                p.id.to_owned(),
                serde_json::json!({"type": "number", "keyable": p.keys, "range": [p.min_value, p.max_value], "unit": p.units, "default": p.default_value}),
            );
        }
        if let Some(c) = k.choice {
            params.insert(
                c.id.into(),
                serde_json::json!({"type": "string", "keyable": false, "choices": c.values}),
            );
        }
        return serde_json::Value::Object(params).to_string();
    }
    let mut params = serde_json::Map::new();
    for spec in specs(Some(kind)) {
        let mut property = serde_json::json!({"type":spec.ty,"keyable":spec.keys});
        if let Some(range) = spec.range {
            property["range"] = serde_json::json!(range);
        }
        params.insert(spec.name.to_owned(), property);
    }
    serde_json::Value::Object(params).to_string()
}

fn specs(kind: Option<Kind>) -> Vec<&'static Spec> {
    let own: &[Spec] = match kind {
        None => COMP,
        Some(Kind::Rect) => RECT,
        Some(Kind::Ellipse) => ELLIPSE,
        Some(Kind::Polygon) => POLYGON,
        Some(Kind::Star) => STAR,
        Some(Kind::Path) => PATH,
        Some(Kind::Morph) => MORPH,
        Some(Kind::Camera) => CAMERA,
        Some(Kind::Null) => NULL,
        Some(Kind::Audio) => AUDIO,
        Some(Kind::Repeat) => REPEAT,
        Some(Kind::Units) => UNITS,
        Some(Kind::Trim) => TRIM,
        Some(Kind::Image) => IMAGE,
        Some(Kind::Shader) => SHADER,
        Some(Kind::Noise) => NOISE,
        Some(Kind::Video) => VIDEO,
        Some(Kind::Html) => HTML,
        Some(Kind::Outline | Kind::Union | Kind::Intersect | Kind::Subtract | Kind::Xor) => &[],
        Some(Kind::Text) => TEXT,
        Some(Kind::Group) => GROUP,
        Some(Kind::Row | Kind::Column) => ROW,
        Some(Kind::Grade) => GRADE,
        Some(Kind::Blur) => BLUR,
        Some(Kind::Glow) => GLOW,
        Some(Kind::Displace) => DISPLACE,
        Some(Kind::Emitter) => EMITTER,
        Some(Kind::Solver) => SOLVER,
        Some(Kind::Instances) => INSTANCES,
        Some(Kind::Shadow) => SHADOW,
        Some(Kind::SoundEffect) => sound_effect_specs(),
    };
    // Trim has its own start, end and offset. All path makers share the same paint.
    let (draw, ops): (&[Spec], &[Spec]) = match kind {
        Some(Kind::Trim) => (DRAW, &[]),
        Some(k) if makes_path(k) => (DRAW, PATH_OPS),
        _ => (&[], &[]),
    };
    let place: &[Spec] = if kind.is_some() { PLACE } else { &[] };
    // what draws a picture of its own blends it with what is under it, as a group does (a group has its own `blend`)
    let blend: &[Spec] = match kind {
        Some(
            Kind::Rect
            | Kind::Ellipse
            | Kind::Polygon
            | Kind::Star
            | Kind::Path
            | Kind::Morph
            | Kind::Union
            | Kind::Intersect
            | Kind::Subtract
            | Kind::Xor
            | Kind::Text
            | Kind::Image
            | Kind::Video
            | Kind::Shader
            | Kind::Noise
            | Kind::Html
            | Kind::Repeat
            | Kind::Row
            | Kind::Column,
        ) => &[BLEND],
        _ => &[],
    };
    // every layer has a time of its own (a trim's `start` is a share of its path, and it is never a layer)
    let time: &[Spec] = match kind {
        None | Some(Kind::Trim) => &[],
        Some(_) => &TIME,
    };
    place
        .iter()
        .chain(own.iter())
        .chain(draw)
        .chain(ops)
        .chain(blend.iter())
        .chain(
            time.iter()
                .filter(|s| !own.iter().any(|o| o.name == s.name)),
        )
        .collect()
}

/// An element's own time: from `start` (seconds of its container's time) for `duration` (to its container's end when
/// not written). Its values, and what it holds, count from its own start (tsx-format.md, an element's own time).
const TIME: [Spec; 2] = [
    p("start", Type::Number, false, None),
    p("duration", Type::Number, false, Some((0.0, 86400.0))),
];

/// Whether `start` and `duration` are its own time (a trim's `start` is a share of its path).
fn timed_kind(kind: Kind) -> bool {
    kind != Kind::Trim
}

// Element recognition and spelling suggestions share the same names.
const TAGS: &[(&str, Kind)] = &[
    ("Rect", Kind::Rect),
    ("Ellipse", Kind::Ellipse),
    ("Polygon", Kind::Polygon),
    ("Star", Kind::Star),
    ("Path", Kind::Path),
    ("Morph", Kind::Morph),
    ("Camera", Kind::Camera),
    ("Null", Kind::Null),
    ("Audio", Kind::Audio),
    ("Repeat", Kind::Repeat),
    ("Units", Kind::Units),
    ("Outline", Kind::Outline),
    ("Trim", Kind::Trim),
    ("Image", Kind::Image),
    ("Shader", Kind::Shader),
    ("Noise", Kind::Noise),
    ("Video", Kind::Video),
    ("Html", Kind::Html),
    ("Union", Kind::Union),
    ("Intersect", Kind::Intersect),
    ("Subtract", Kind::Subtract),
    ("Xor", Kind::Xor),
    ("Text", Kind::Text),
    ("Group", Kind::Group),
    // A Layer draws as a group. layer-holds restricts its children.
    ("Layer", Kind::Group),
    ("Row", Kind::Row),
    ("Column", Kind::Column),
    ("Grade", Kind::Grade),
    ("Blur", Kind::Blur),
    ("Glow", Kind::Glow),
    ("Displace", Kind::Displace),
    ("Emitter", Kind::Emitter),
    ("Solver", Kind::Solver),
    ("Instances", Kind::Instances),
    ("Shadow", Kind::Shadow),
];

fn tag_kind(tag: &str) -> Option<Kind> {
    TAGS.iter()
        .find(|(name, _)| *name == tag)
        .map(|(_, kind)| *kind)
        .or_else(|| {
            crate::sound_effects::kind(tag)
                .filter(|k| k.tag == tag)
                .map(|_| Kind::SoundEffect)
        })
}

/// What a sound effect takes, as the format reads it: every value of every kind, each in the widest range any kind
/// gives it, and an `<Eq>`'s `shape`. Which of them one effect takes, and its own range, are checked where its tag is
/// known (`Compiler::sound_effect`); the engine keeps each value in its kind's range.
fn sound_effect_specs() -> &'static [Spec] {
    static SPECS: std::sync::LazyLock<Vec<Spec>> = std::sync::LazyLock::new(|| {
        let mut all: Vec<Spec> = vec![];
        for p in crate::sound_effects::KINDS.iter().flat_map(|k| k.params) {
            match all.iter_mut().find(|s| s.name == p.id) {
                Some(s) => {
                    let (lo, hi) = s.range.unwrap_or((p.min_value, p.max_value));
                    s.range = Some((lo.min(p.min_value), hi.max(p.max_value)));
                    s.keys |= p.keys;
                }
                None => all.push(self::p(
                    p.id,
                    Type::Number,
                    p.keys,
                    Some((p.min_value, p.max_value)),
                )),
            }
        }
        for c in crate::sound_effects::KINDS.iter().filter_map(|k| k.choice) {
            if !all.iter().any(|s| s.name == c.id) {
                all.push(self::p(c.id, Type::String, false, None));
            }
        }
        all
    });
    &SPECS
}

// ---------------------------------------------------------------------------------------------------------------------
// diagnostics

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Error,
    Warning,
}

/// One finding, where it is and what to do about it; written to MCP as it is (`serde_json`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    /// the file it is in, when it is not the one compiled (a component it imports)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    pub severity: Severity,
    /// stable, for an agent to act on: `unknown-prop`, `not-literal`, `missing-id`, `out-of-range`…
    pub code: &'static str,
    pub message: String,
    pub line: u32,
    pub column: u32,
    pub end_line: u32,
    pub end_column: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub element: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub param: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expected: Option<String>,
    /// "did you mean", or the supported way to write it
    #[serde(skip_serializing_if = "Option::is_none")]
    pub suggestion: Option<String>,
    /// a fix lint applied to the source (`fixed` holds the source after every fix)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix: Option<Splice>,
}

/// Bytes `start..end` of the source replaced by `text`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Splice {
    pub start: u32,
    pub end: u32,
    pub text: String,
}

/// What a value in the source is, for an editor: where its literal is, so a timeline edit becomes a splice.
#[derive(Debug, Clone, Serialize)]
pub struct Editable {
    /// `card/opacity`, `card/opacity/keys/1/value`, `card/opacity/keys/1/at`
    pub path: String,
    pub start: u32,
    pub end: u32,
    /// a `t => …` expression: shown, but an editor edits it as text rather than by dragging
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub computed: bool,
}

#[derive(Debug, Default, Serialize)]
pub struct Output {
    #[serde(skip)]
    pub comp: Option<Comp>,
    #[serde(skip)]
    bindings: Vec<ControlBinding>,
    pub diagnostics: Vec<Diagnostic>,
    pub editable: Vec<Editable>,
    /// the source with lint's fixes applied, when there were any
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fixed: Option<String>,
    /// when the file is a component: the parameters it declares, as the timeline shows them
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub params: Vec<ParamDecl>,
    /// the words a person reads, as written: what `locales/<lang>.json` translates
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub words: Vec<Words>,
    #[serde(skip)]
    pub component: Option<Component>,
}

/// Words a person reads, as the source writes them: a `<Text>`'s, or a component's parameter that says
/// `translate: true`.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize)]
pub struct Words {
    pub source: String,
    /// `title/text`, `badge/label`, `params/label`
    pub path: String,
    /// the file they are written in; none for the entry
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    /// compiled in another language, which has no translation of them: they are drawn as written
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub missing: bool,
}

#[derive(Debug)]
struct ControlBinding {
    sources: Vec<String>,
    element: String,
    attr: &'static str,
    program: Program,
}

impl Output {
    pub fn errors(&self) -> usize {
        self.diagnostics
            .iter()
            .filter(|d| d.severity == Severity::Error)
            .count()
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// compiling

/// Parses, checks and compiles `source`, a file with no imports. The composition is there when there are no errors.
pub fn compile(source: &str) -> Output {
    compile_files("main.tsx", &|p| {
        (p == "main.tsx").then(|| source.to_owned())
    })
}

/// A file named on the command line, as `compile_files` takes it: imports are resolved by `/`, so Windows' backslash becomes
/// `/` (which Windows reads as well).
pub fn entry_path(path: &str) -> String {
    if cfg!(windows) {
        path.replace('\\', "/")
    } else {
        path.to_string()
    }
}

/// Compiles the file at `entry` and every component it imports, reading each through `read` (a path in, its text out,
/// None when there is no such file). Imports are static: relative (`import Badge from "./badge.tsx"`), or of a package
/// of the project by its name (`import Card from "@moga/motion/title-card.tsx"`, the project's copy in
/// `packages/@moga/motion/`); a cycle is an error. A file whose default export is a component (not a `<Composition>`)
/// compiles on its own too: its declared parameters come back in `params`.
pub fn compile_files(entry: &str, read: &dyn Fn(&str) -> Option<String>) -> Output {
    compile_in(entry, None, read)
}

/// `compile_files` with its words in another language: each `Words` is drawn as the project's `locales/<lang>.json`
/// translates it (`{ "source": "translation" }`), and as written where that has no translation of it. None: as written.
pub fn compile_in(
    entry: &str,
    lang: Option<&str>,
    read: &dyn Fn(&str) -> Option<String>,
) -> Output {
    let (root, config) = project_root(entry, read);
    let in_root = |rel: &str| match root.as_str() {
        "" => rel.to_owned(),
        root => format!("{root}/{rel}"),
    };
    let packages = config["packages"]
        .as_object()
        .map(|m| m.keys().filter(|k| k.starts_with('@')).cloned().collect())
        .unwrap_or_default();
    let tokens_at = config["tokens"]
        .as_str()
        .map(|rel| in_root(rel.trim_start_matches("./")));
    let tokens = match OwnTokens::read(tokens_at.as_deref().and_then(read).as_deref()) {
        Ok(t) => t,
        Err(e) => {
            let at = tokens_at.unwrap_or_default();
            let message = format!("{at} is not a tree of design tokens: {e}");
            return failed(at, "bad-tokens", message);
        }
    };
    let mut messages = HashMap::new();
    if let Some(lang) = lang {
        let at = in_root(&format!("locales/{lang}.json"));
        let found =
            read(&at).ok_or_else(|| ("missing-file", format!("there are no translations at {at}")));
        match found.and_then(|text| {
            serde_json::from_str(&text).map_err(|e| {
                (
                    "bad-locale",
                    format!("{at} is not {{ \"source\": \"translation\" }}: {e}"),
                )
            })
        }) {
            Ok(m) => messages = m,
            Err((code, message)) => return failed(at, code, message),
        }
    }
    let project = std::cell::RefCell::new(Project {
        read,
        done: HashMap::new(),
        chain: vec![],
        pages_said: std::collections::HashSet::new(),
        root,
        packages,
        tokens: std::rc::Rc::new(tokens),
        lang: lang.map(str::to_owned),
        messages,
        words: vec![],
        noted: Default::default(),
    });
    let Some(source) = read(entry) else {
        return failed(
            entry.into(),
            "missing-file",
            format!("there is no file at {entry}"),
        );
    };
    let mut out = compile_file(&source, entry, None, &project, Rate::new(30, 1));
    out.words = project.into_inner().words;
    out
}

/// What compiling answers when a file it cannot do without is not there or does not read.
fn failed(file: String, code: &'static str, message: String) -> Output {
    let mut out = Output::default();
    out.diagnostics.push(Diagnostic {
        file: Some(file),
        severity: Severity::Error,
        code,
        message,
        line: 1,
        column: 1,
        end_line: 1,
        end_column: 1,
        element: None,
        param: None,
        expected: None,
        suggestion: None,
        fix: None,
    });
    out
}

struct Project<'r> {
    read: &'r dyn Fn(&str) -> Option<String>,
    /// A component inherits the frame rate of each composition that uses it.
    done: HashMap<(String, Rate), Option<Arc<Component>>>,
    /// the files being compiled, outermost first: an import of one of them is a cycle
    chain: Vec<String>,
    /// the pages of `Html` elements whose own issues were said: each once, however many elements use it
    pages_said: std::collections::HashSet<String>,
    /// the project's folder (where its moga.json is; the entry's folder when none is found), "" for the current one
    root: String,
    /// the packages its moga.json names by package name (`@moga/motion`); keys that are a component's tag are 0.x
    /// packages, not imported by name
    packages: std::collections::BTreeSet<String>,
    /// MOGA's video tokens and the project's own, from the file its moga.json names (`tokens`)
    tokens: std::rc::Rc<OwnTokens>,
    /// the language it is compiled in, when not the one it is written in, and that language's translations
    lang: Option<String>,
    messages: HashMap<String, String>,
    /// the words read so far, each place once
    words: Vec<Words>,
    noted: std::collections::HashSet<Words>,
}

/// The project an entry file is in: the nearest folder up from it with a moga.json (read through `read`), and that
/// moga.json (null when there is none, or it does not parse).
fn project_root(entry: &str, read: &dyn Fn(&str) -> Option<String>) -> (String, serde_json::Value) {
    let mut parts: Vec<&str> = entry.split('/').collect();
    parts.pop();
    let start = parts.join("/");
    loop {
        let dir = parts.join("/");
        let at = if dir.is_empty() {
            "moga.json".to_owned()
        } else {
            format!("{dir}/moga.json")
        };
        if let Some(text) = read(&at) {
            return (dir, serde_json::from_str(&text).unwrap_or_default());
        }
        // up a folder; never past the first part of an absolute path
        if parts.is_empty() || parts == [""] {
            return (start, Default::default());
        }
        parts.pop();
    }
}

/// A package import's name and its file inside the package: `@moga/motion/title-card.tsx` →
/// (`@moga/motion`, `title-card.tsx`).
fn package_spec(spec: &str) -> Option<(String, String)> {
    let rest = spec.strip_prefix('@')?;
    let mut it = rest.splitn(3, '/');
    let (scope, name, file) = (it.next()?, it.next()?, it.next()?);
    (!scope.is_empty() && !name.is_empty() && !file.is_empty())
        .then(|| (format!("@{scope}/{name}"), file.to_owned()))
}

/// `file` names the file in diagnostics when it is not the entry.
fn compile_file(
    source: &str,
    path: &str,
    file: Option<String>,
    project: &std::cell::RefCell<Project<'_>>,
    rate: Rate,
) -> Output {
    let alloc = Allocator::default();
    let parsed = oxc_parser::Parser::new(&alloc, source, SourceType::tsx()).parse();
    let mut c = Compiler {
        src: source,
        rate,
        lines: line_starts(source),
        out: Output::default(),
        fixes: vec![],
        file,
        path: path.to_owned(),
        project,
        components: HashMap::new(),
        scope: vec![],
        shared: shared_values(&parsed.program),
        in_component: false,
        listed: Listed::default(),
        shader_root: false,
        in_sound: false,
        filter_instance: false,
        in_order: HashSet::new(),
        locals: vec![],
        controls: HashMap::new(),
        typed: HashMap::new(),
        reading: None,
        own: None,
        per: false,
        clip: vec![],
        layer: None,
        wires: vec![],
        effects: vec![],
        read: vec![],
        pending: vec![],
        elsewhere: HashMap::new(),
        contained: 0,
        broken: Default::default(),
        notes: Default::default(),
        top: String::new(),
        tracks: None,
        tracks_read: 0,
        abouts: vec![],
        emitters: HashMap::new(),
        reference_spans: HashMap::new(),
        measures: vec![],
        instance_inputs: HashMap::new(),
        nested: Default::default(),
    };
    for d in parsed.diagnostics.errors() {
        let at = d.labels.first().map(|l| l.offset() as u32).unwrap_or(0);
        let mut diag = c.diag(
            Severity::Error,
            "syntax",
            d.message.to_string(),
            Span::new(at, at),
        );
        diag.suggestion = d.help.as_ref().map(|h| h.to_string());
        c.out.diagnostics.push(diag);
    }
    if c.out.errors() == 0 {
        project.borrow_mut().chain.push(path.to_owned());
        let mut root = None;
        let mut params = None;
        for st in &parsed.program.body {
            match st {
                Statement::ExportDefaultDeclaration(d) => root = Some(&d.declaration),
                Statement::ExportDeclaration(n) => {
                    if let Declaration::VariableDeclaration(v) = &n.declaration {
                        for d in &v.declarations {
                            if matches!(&d.id, BindingPattern::BindingIdentifier(b) if b.name == "params")
                            {
                                params = d.init.as_ref().map(unparen);
                            }
                        }
                    }
                }
                _ => {}
            }
        }
        // A composition sets the clock before its imports and its own duration, in either attribute order.
        if let Some(Expression::JSXElement(e)) = root.and_then(|d| d.as_expression()).map(unparen) {
            c.rate = composition_rate(e);
        }
        c.imports(&parsed.program);
        match root {
            Some(ExportDefaultDeclarationKind::FunctionDeclaration(f)) => {
                let body = f.body.as_ref().and_then(|b| {
                    b.statements.iter().find_map(|s| match s {
                        Statement::ReturnStatement(r) => r.argument.as_ref().map(unparen),
                        _ => None,
                    })
                });
                let consts = f.body.as_ref().map_or(&[][..], |b| &b.statements[..]);
                c.component(params, consts, body, f.span);
            }
            Some(d) => match d.as_expression().map(unparen) {
                Some(Expression::JSXElement(e)) => {
                    if params.is_some() {
                        c.error("params-on-composition", "`params` belongs to a component; a composition takes none", e.span, None, None, None);
                    }
                    c.out.comp = c.comp(e)
                }
                Some(Expression::ArrowFunctionExpression(f)) => {
                    let body = f.body.as_expression().map(unparen).or_else(|| {
                        f.body.as_function_body().and_then(|b| {
                            b.statements.iter().find_map(|s| match s {
                                Statement::ReturnStatement(r) => r.argument.as_ref().map(unparen),
                                _ => None,
                            })
                        })
                    });
                    let consts = f
                        .body
                        .as_function_body()
                        .map_or(&[][..], |b| &b.statements[..]);
                    c.component(params, consts, body, f.span);
                }
                Some(other) => c.error(
                    "not-composition",
                    "the default export must be a <Composition> element, or a component: `export default (props) => (<Group …>…</Group>)`",
                    other.span(),
                    None,
                    None,
                    None,
                ),
                None => {}
            },
            None => c.error(
                "no-export",
                "nothing is exported: write `export default (<Composition …>…</Composition>);`",
                Span::new(0, 0),
                None,
                None,
                None,
            ),
        }
        project.borrow_mut().chain.pop();
    }
    if !c.fixes.is_empty() {
        c.out.fixed = Some(apply(source, &c.fixes));
    }
    if c.out.errors() > c.contained {
        c.out.comp = None;
        c.out.component = None;
    }
    if c.file.is_none() {
        c.check_particle_limits();
    }
    c.out
}

fn unparen<'b, 'a>(e: &'b Expression<'a>) -> &'b Expression<'a> {
    match e {
        Expression::ParenthesizedExpression(p) => unparen(&p.expression),
        e => e,
    }
}

/// `from`'s folder joined with a relative `spec`, `.` and `..` worked out.
fn resolve(from: &str, spec: &str) -> String {
    let mut parts: Vec<&str> = from.split('/').collect();
    parts.pop();
    for seg in spec.split('/') {
        match seg {
            "." | "" => {}
            ".." => {
                if parts.last().is_some_and(|p| *p != "..") && !parts.is_empty() {
                    parts.pop();
                } else {
                    parts.push("..");
                }
            }
            s => parts.push(s),
        }
    }
    parts.join("/")
}

struct Compiler<'s, 'r> {
    src: &'s str,
    rate: Rate,
    lines: Vec<u32>,
    out: Output,
    fixes: Vec<Splice>,
    file: Option<String>,
    path: String,
    project: &'s std::cell::RefCell<Project<'r>>,
    /// imported components, by the name this file gives them
    components: HashMap<String, Arc<Component>>,
    /// inside a component: the parameters it declares, which its elements' values may name
    scope: Vec<ParamDecl>,
    /// a file's own `const`s of written values (`const fade = [{ at: 0, value: 0 }, …]`): where each value is written,
    /// so an attribute naming one (`opacity={fade}`) reads it there, and a key edited on any element that names it is
    /// written back into the one definition every such element shares
    shared: HashMap<String, Result<(u32, u32), &'static str>>,
    /// compiling a component, whose `duration` and `start` (outside a group of its own that times them) are its
    /// instance's: two arguments after its parameters, filled in by each instance
    in_component: bool,
    /// what its `map`s draw, for its sums (`Expr::Sum`)
    listed: Listed,
    /// compiling a component whose one element is a `<Shader>`: one that reads `uIn` is a shader file, whose
    /// instances take the picture (`Component::filter`)
    shader_root: bool,
    /// reading the attributes of a shader file's instance, which takes `in` as an effect does
    filter_instance: bool,
    /// where each effect of a `<Video>` or an `<Image>` is written: it takes the picture above it, and names none
    in_order: HashSet<u32>,
    /// reading what an `<Audio>` or a `<Video>` holds: its sound's effects, and nothing else
    in_sound: bool,
    /// an expression's own `const` names, innermost last, each as what it computes
    locals: Vec<(String, Expr)>,
    /// the keyframes under the expression being compiled (`{ keys, expr: (value, t) => … }`): `value`, and what
    /// `loopOut`, `loopIn` and `valueAt` read
    own: Option<Arc<Vec<Key>>>,
    /// the expression being compiled is `(t, p) => …`: `p.i`, `p.n` and `p.u` read the copy or unit it runs for
    per: bool,
    /// Numeric inputs already compiled on this composition clock, indexed by element and attribute.
    typed: HashMap<String, HashMap<String, (Type, Param)>>,
    controls: HashMap<String, HashMap<&'static str, Expr>>,
    /// Only numeric arrows may read controls. Remember the source even when the expression folds to a constant.
    reading: Option<Vec<String>>,
    /// the clips elements are in, innermost last: (start, duration) in seconds, which an expression reads as `start`
    /// and `duration`
    clip: Vec<(f64, f64)>,
    emitters: HashMap<String, Span>,
    /// Where a parent or focus reference is written, for diagnostics after settling.
    reference_spans: HashMap<String, Span>,
    /// every `depthOf` and `positionOf` written, checked once the composition's ids are all known (`check_measures`)
    measures: Vec<Measured>,
    instance_inputs: HashMap<String, Props>,
    nested: HashMap<String, String>,
    /// the `<Layer>` being read, when inside one: what a layer may hold is checked against it (`layer-holds`)
    layer: Option<String>,
    /// the `<Draw>` and `<Output>` read in the layer being read, in source order
    wires: Vec<Wire>,
    /// the effects read in the layer being read (`<Blur>`, a `<Grade>` with `in`), each with the picture it takes
    effects: Vec<Wire>,
    /// the nodes of the layer being read, as far as it has been read: what an `in={[ref(…)]}` can name
    read: Vec<Node>,
    /// each `ref` a node's `in` wrote that names no node above it, (node, id, where), said once the layer is read
    pending: Vec<(String, String, Span)>,
    /// every node of a layer read so far, with its layer: a reference to one from another layer is `node-cross-layer`
    elsewhere: HashMap<String, String>,
    /// errors found inside a `<Layer>`: each stops only its layer from drawing, never the file (`contained`)
    contained: usize,
    /// the layers with an error: read, so what follows them still resolves, then left out of the picture
    broken: std::collections::HashSet<String>,
    /// the ids of the `<Note>`s and `<Marker>`s read: a reference to one says it is a note (`note-ref`)
    notes: std::collections::HashSet<String>,
    /// the composition's id: what a `<Marker>` is written straight in
    top: String,
    /// a track composition (`timeline="tracks"`) is being read: its frame rate, which overlaps and gaps are counted in
    tracks: Option<f64>,
    /// the `<Track>`s read so far: the first is track 1, the main track
    tracks_read: usize,
    /// each name a `<Note>`'s `about` or a `<Section>`'s `of` gives, with the layer it is in (None: straight in the
    /// composition) and whether it is a section's,
    /// checked once the composition is read (`check_abouts`): a layer's note is about its nodes, the composition's
    /// about what it holds
    abouts: Vec<(Option<String>, String, Span, bool)>,
}

/// A `<Draw>` or an `<Output>` in a layer: its id, where it is, and the nodes its `in` names.
struct Wire {
    output: bool,
    id: String,
    span: Span,
    refs: Vec<(String, Span)>,
    /// a `<Displace>`'s map: the node it is moved by
    map: Vec<(String, Span)>,
}

/// A measure an expression reads: in element `el`'s `param`, where element `id` is (its depth, when `depth`).
struct Measured {
    el: String,
    param: &'static str,
    id: Arc<str>,
    depth: bool,
    layout: bool,
    span: Span,
}

impl Compiler<'_, '_> {
    fn line_col(&self, offset: u32) -> (u32, u32) {
        let line = self.lines.partition_point(|&s| s <= offset).max(1) - 1;
        let start = self.lines[line] as usize;
        let col = self.src[start..offset as usize].chars().count();
        (line as u32 + 1, col as u32 + 1)
    }

    fn diag(
        &self,
        severity: Severity,
        code: &'static str,
        message: String,
        span: Span,
    ) -> Diagnostic {
        let (line, column) = self.line_col(span.start);
        let (end_line, end_column) = self.line_col(span.end);
        Diagnostic {
            file: self.file.clone(),
            severity,
            code,
            message,
            line,
            column,
            end_line,
            end_column,
            element: None,
            param: None,
            expected: None,
            suggestion: None,
            fix: None,
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn error(
        &mut self,
        code: &'static str,
        message: &str,
        span: Span,
        element: Option<&str>,
        param: Option<&str>,
        suggestion: Option<String>,
    ) {
        let mut d = self.diag(Severity::Error, code, message.to_string(), span);
        d.element = element.map(str::to_owned);
        d.param = param.map(str::to_owned);
        d.suggestion = suggestion;
        self.out.diagnostics.push(d);
    }

    /// An `Html` element against its page (docs/decisions/html-pages.md): the page at `src` (a project path, or a folder
    /// with an `index.html`) is read through the project's reader, its block's parameters taken (`html_page.rs`), and
    /// each `param:<name>` checked: a name the page does not declare is `html/param-unknown`, a literal that is not of
    /// the declared type (or is outside its min and max) `html/param-type`; an expression or keyframes are checked by
    /// what they give, at render. What is wrong in the page itself (its block, a network load, a real-time clock) is
    /// said against the page's own file, once per page. A page that cannot be read (no such file, or a source compiled
    /// on its own, with no project to read from) is not checked here. A parameter the page says to translate is given in
    /// the language compiled in, its default as well. Gives the parameters the page declares as strings (`page_words`).
    fn page_check(&mut self, el: &JSXElement, id: &str, props: &mut Props) -> Vec<&'static str> {
        use crate::html_page::{self, ParamValue};
        let attrs: Vec<&JSXAttribute> = el
            .opening_element
            .attributes
            .iter()
            .filter_map(|i| match i {
                JSXAttributeItem::Attribute(a) => Some(&**a),
                _ => None,
            })
            .collect();
        let literal = |a: &JSXAttribute| -> Option<ParamValue> {
            match &a.value {
                Some(JSXAttributeValue::StringLiteral(l)) => {
                    Some(ParamValue::Text(l.value.as_str().unwrap_or("").to_owned()))
                }
                Some(JSXAttributeValue::ExpressionContainer(c)) => {
                    match c.expression.as_expression().map(unparen) {
                        Some(Expression::StringLiteral(l)) => {
                            Some(ParamValue::Text(l.value.as_str().unwrap_or("").to_owned()))
                        }
                        Some(Expression::NumericLiteral(n)) => Some(ParamValue::Num(n.value)),
                        Some(Expression::UnaryExpression(u))
                            if u.operator == UnaryOperator::UnaryNegation =>
                        {
                            match unparen(&u.argument) {
                                Expression::NumericLiteral(n) => Some(ParamValue::Num(-n.value)),
                                _ => None,
                            }
                        }
                        _ => None,
                    }
                }
                _ => None,
            }
        };
        let Some(src) =
            attrs
                .iter()
                .find(|a| attr_name(a) == "src")
                .and_then(|a| match literal(a) {
                    Some(ParamValue::Text(t)) => Some(t),
                    _ => None,
                })
        else {
            return vec![];
        };
        if src.contains("://") || src.starts_with("data:") {
            return vec![];
        }
        let (root, read) = {
            let p = self.project.borrow();
            (p.root.clone(), p.read)
        };
        let path = resolve(
            &format!("{root}{}x", if root.is_empty() { "" } else { "/" }),
            &src,
        );
        let index = format!("{}/index.html", path.trim_end_matches('/'));
        let Some((page_path, page)) = read(&path)
            .map(|t| (path.clone(), t))
            .or_else(|| read(&index).map(|t| (index, t)))
        else {
            return vec![];
        };
        let declared = html_page::page_params(&page);
        // the page's own issues, against its file, once per page
        if self
            .project
            .borrow_mut()
            .pages_said
            .insert(page_path.clone())
        {
            let starts = line_starts(&page);
            let at = |o: usize| -> (u32, u32) {
                let o = o.min(page.len()) as u32;
                let i = starts.partition_point(|s| *s <= o).saturating_sub(1);
                (i as u32 + 1, o - starts[i] + 1)
            };
            let mut issues = declared.issues.clone();
            for i in html_page::page_issues(&page) {
                if !issues.contains(&i) {
                    issues.push(i);
                }
            }
            for i in issues {
                let (line, column) = at(i.span.0);
                let (end_line, end_column) = at(i.span.1);
                self.out.diagnostics.push(Diagnostic {
                    file: Some(page_path.clone()),
                    severity: match i.severity {
                        html_page::Severity::Error => Severity::Error,
                        // a review is said, never refused: a warning
                        html_page::Severity::Warn | html_page::Severity::Review => {
                            Severity::Warning
                        }
                    },
                    code: i.code,
                    message: i.message,
                    line,
                    column,
                    end_line,
                    end_column,
                    element: Some(id.to_owned()),
                    param: None,
                    expected: None,
                    suggestion: (!i.fix.is_empty()).then_some(i.fix),
                    fix: None,
                });
            }
        }
        let names: Vec<&str> = declared.params.keys().map(String::as_str).collect();
        for a in &attrs {
            let full = attr_name(a);
            let Some(name) = full.strip_prefix("param:") else {
                continue;
            };
            let Some(p) = declared.params.get(name) else {
                let message = if names.is_empty() {
                    format!(
                        "the page {page_path} declares no parameters, so {full} is not passed to it"
                    )
                } else {
                    format!(
                        "the page {page_path} declares no parameter `{name}`, so it is not passed to it"
                    )
                };
                let suggestion =
                    closest(name, &names)
                        .map(|n| format!("param:{n}"))
                        .or_else(|| {
                            (!names.is_empty()).then(|| format!("one of: {}", names.join(", ")))
                        });
                self.error(
                    "html/param-unknown",
                    &message,
                    a.span,
                    Some(id),
                    Some(&full),
                    suggestion,
                );
                continue;
            };
            if let Some(v) = literal(a)
                && let Some(why) = html_page::param_value_issue(name, p, &v)
            {
                self.error("html/param-type", &why, a.span, Some(id), Some(&full), None);
            }
        }
        for (name, p) in declared.params.iter().filter(|(_, p)| p.translate) {
            let full = intern(&format!("param:{name}"));
            let written = match (props.get(full), &p.default) {
                (Some(Param::Fixed(Value::Str(s))), _) => s.clone(),
                (None, ParamValue::Text(s)) => s.clone(),
                _ => continue,
            };
            let said = self.words(&written, &format!("{id}/{full}"));
            if said != written {
                props.insert(full, Param::Fixed(Value::Str(said)));
            }
        }
        declared
            .params
            .iter()
            .filter(|(_, p)| matches!(p.ty, html_page::ParamType::String))
            .map(|(name, _)| intern(&format!("param:{name}")))
            .collect()
    }

    /// `import Badge from "./badge.tsx"`: each import compiled (once per project) and named for this file's elements.
    fn imports(&mut self, program: &oxc_ast::ast::Program<'_>) {
        for st in &program.body {
            let Statement::ImportDeclaration(imp) = st else {
                continue;
            };
            let spec = imp.source.value.as_str().unwrap_or("").to_owned();
            let local = imp.specifiers.as_ref().and_then(|ss| {
                ss.iter().find_map(|s| match s {
                    ImportDeclarationSpecifier::ImportDefaultSpecifier(d) => {
                        Some(d.local.name.to_string())
                    }
                    _ => None,
                })
            });
            let Some(local) = local else {
                self.error(
                    "bad-import",
                    "import a component by its default export: `import Badge from \"./badge.tsx\"`",
                    imp.span,
                    None,
                    None,
                    None,
                );
                continue;
            };
            let package = package_spec(&spec).filter(|_| spec.ends_with(".tsx"));
            if package.is_none()
                && (!(spec.starts_with("./") || spec.starts_with("../")) || !spec.ends_with(".tsx"))
            {
                self.error(
                    "bad-import",
                    &format!("\"{spec}\" is not a relative path to a .tsx file or a file of a package (\"@moga/motion/title-card.tsx\"); imports are static"),
                    imp.source.span,
                    None,
                    None,
                    Some(format!("\"./{}.tsx\"", local.to_lowercase())),
                );
                continue;
            }
            let path = match &package {
                // the project's copy of the package: named in moga.json, or there among its files
                Some((name, file)) => {
                    let (root, named) = {
                        let p = self.project.borrow();
                        (p.root.clone(), p.packages.contains(name))
                    };
                    let path = if root.is_empty() {
                        format!("packages/{name}/{file}")
                    } else {
                        format!("{root}/packages/{name}/{file}")
                    };
                    if !named && (self.project.borrow().read)(&path).is_none() {
                        self.error(
                            "unknown-package",
                            &format!("\"{name}\" is not a package of this project: moga.json's packages does not name it"),
                            imp.source.span,
                            None,
                            None,
                            Some(format!("moga hub-import {name}")),
                        );
                        continue;
                    }
                    path
                }
                None => resolve(&self.path, &spec),
            };
            let chain = self.project.borrow().chain.clone();
            if let Some(at) = chain.iter().position(|p| *p == path) {
                let mut cycle = chain[at..].to_vec();
                cycle.push(path.clone());
                self.error(
                    "import-cycle",
                    &format!("importing \"{spec}\" closes a cycle: {}", cycle.join(" → ")),
                    imp.source.span,
                    None,
                    None,
                    Some("move what both files need into a third file that imports neither".into()),
                );
                continue;
            }
            let key = (path.clone(), self.rate);
            let done = self.project.borrow().done.get(&key).cloned();
            let component = match done {
                Some(c) => c,
                None => {
                    let text = (self.project.borrow().read)(&path);
                    let Some(text) = text else {
                        self.error(
                            "missing-file",
                            &format!("there is no file at {path}"),
                            imp.source.span,
                            None,
                            None,
                            None,
                        );
                        continue;
                    };
                    let out =
                        compile_file(&text, &path, Some(path.clone()), self.project, self.rate);
                    // a composition placed in another is a component of no parameters: a group the composition's size,
                    // its ground and its elements kept inside it
                    let c = match out.comp {
                        Some(comp) => Some(Arc::new(Component {
                            composition: Some(path.clone()),
                            ..comp.as_component()
                        })),
                        None => out.component.map(Arc::new),
                    };
                    self.out.diagnostics.extend(out.diagnostics);
                    self.project.borrow_mut().done.insert(key, c.clone());
                    c
                }
            };
            if let Some(c) = component {
                self.components.insert(local, c);
            }
        }
    }

    /// A component file: `export const params = {…}` and `export default (props) => (<Group …>…</Group>)`.
    fn component(
        &mut self,
        params: Option<&Expression>,
        consts: &[Statement],
        body: Option<&Expression>,
        span: Span,
    ) {
        self.in_component = true;
        if let Some(p) = params {
            self.scope = self.params(p);
        }
        // `const mid = (ax + bx) / 2;` before the return: a number worked out from the parameters, for any value
        // below to name
        for st in consts {
            let Statement::VariableDeclaration(v) = st else {
                continue;
            };
            if v.kind != VariableDeclarationKind::Const {
                continue;
            }
            for d in &v.declarations {
                let (BindingPattern::BindingIdentifier(name), Some(init)) = (&d.id, &d.init) else {
                    continue;
                };
                if let Some(e) = self.lower(unparen(init), &COMPONENT_CONST, "component") {
                    self.locals.push((name.name.to_string(), e));
                }
            }
        }
        let Some(Expression::JSXElement(root)) = body else {
            self.error(
                "not-composition",
                "a component returns one element: `(props) => (<Group id=\"root\">…</Group>)`",
                body.map_or(span, |b| b.span()),
                None,
                None,
                None,
            );
            return;
        };
        self.shader_root = tag_name(root) == "Shader";
        let body: Vec<Node> = self.element(root, "component").into_iter().collect();
        let mut listed = HashSet::new();
        body.iter().for_each(|n| n.listed(&mut listed));
        let _ = self.listed.set(listed);
        // it reads its layer's picture itself, or in one of its steps
        let reads = |n: &Node| {
            matches!(n.props.get("frag"), Some(Param::Fixed(Value::Str(f)))
                if crate::shader::prepare(f).is_ok_and(|p| p.takes_in))
        };
        let filter = matches!(body.as_slice(), [n] if n.kind == Kind::Shader
            && (reads(n) || n.children.iter().any(reads) || std::iter::once(n).chain(&n.children).any(|s| s.props.keys().any(|k| k.starts_with(PICTURE_FILE)))));
        self.out.params = self.scope.clone();
        self.out.component = Some(Component {
            params: self.scope.clone(),
            body,
            filter,
            composition: None,
        });
    }

    /// `{ size: { type: "number", default: 80, min: 0, max: 400, group: "Look", id: "size" }, … }`
    /// Into a `map` or `sum` over a list parameter: its item (a string) and index (a number) are named in the two
    /// places the scope has next. Some((the list's index, the first place)).
    fn each_enter(
        &mut self,
        list: &IdentifierReference,
        f: &ArrowFunctionExpression,
        el: &str,
    ) -> Option<(usize, usize)> {
        let Some(k) = self
            .scope
            .iter()
            .rposition(|d| d.name == list.name.as_str() && d.ty == Type::List)
        else {
            self.error(
                "bad-list",
                &format!("`{}` is not a list parameter of the component", list.name),
                list.span,
                Some(el),
                None,
                None,
            );
            return None;
        };
        let names: Vec<Option<String>> = f
            .params
            .items
            .iter()
            .map(|p| match &p.pattern {
                BindingPattern::BindingIdentifier(b) => Some(b.name.to_string()),
                _ => None,
            })
            .collect();
        if names.is_empty() || names.len() > 2 || names.iter().any(Option::is_none) {
            self.error(
                "bad-list",
                "name the item and its index: `(item, n) => …`",
                f.params.span,
                Some(el),
                None,
                None,
            );
            return None;
        }
        let slot = self.scope.len();
        let decl = |name: &str, ty| ParamDecl {
            id: name.to_owned(),
            name: intern(name),
            ty,
            default: None,
            default_text: None,
            default_bool: None,
            min: None,
            max: None,
            group: None,
            translate: false,
        };
        self.scope
            .push(decl(names[0].as_deref().unwrap(), Type::String));
        let index = names
            .get(1)
            .cloned()
            .flatten()
            .unwrap_or_else(|| "\u{0}".into());
        self.scope.push(decl(&index, Type::Number));
        // the index shadows `i` (a copy's index in a Repeat) when named so, as in `items.map((item, i) => …)`
        self.locals.push((index, Expr::Arg(slot + 1)));
        Some((k, slot))
    }

    fn each_leave(&mut self) {
        self.scope.truncate(self.scope.len() - 2);
        self.locals.pop();
    }

    /// A list parameter's items: an array of strings.
    fn list(&mut self, a: &ArrayExpression, el: &str) -> Option<Vec<String>> {
        let mut out = vec![];
        for e in &a.elements {
            match e.as_expression().map(unparen) {
                Some(Expression::StringLiteral(s)) => {
                    out.push(s.value.as_str().unwrap_or("").replace(LIST_SEP, " "))
                }
                _ => {
                    self.error(
                        "bad-list",
                        "a list is an array of strings: [\"one\", \"two\"]",
                        e.span(),
                        Some(el),
                        None,
                        None,
                    );
                    return None;
                }
            }
        }
        Some(out)
    }

    fn params(&mut self, x: &Expression) -> Vec<ParamDecl> {
        let Expression::ObjectExpression(o) = x else {
            self.error(
                "bad-params",
                "params is an object: `{ size: { type: \"number\", default: 80 } }`",
                x.span(),
                None,
                None,
                None,
            );
            return vec![];
        };
        let mut out: Vec<ParamDecl> = vec![];
        for prop in &o.properties {
            let ObjectPropertyKind::ObjectProperty(prop) = prop else {
                self.error(
                    "bad-params",
                    "write each parameter out; a spread is not allowed",
                    prop.span(),
                    None,
                    None,
                    None,
                );
                continue;
            };
            let Some(name) = prop.key.static_name() else {
                continue;
            };
            let name = name.display().to_string();
            // Existing components can already declare these names (e.g. Pulse.radius).
            // As with layer switches, a declared parameter wins on that instance.
            if matches!(name.as_str(), "t" | "i" | "PI")
                || specs(Some(Kind::Group)).iter().any(|s| {
                    s.name == name
                        && !SWITCHES.contains(&s.name)
                        && !matches!(s.name, "radius" | "anchorX" | "anchorY")
                })
            {
                self.error(
                    "bad-params",
                    &format!("`{name}` is taken (by time, the copy index, PI, or a group's own attribute); name the parameter otherwise"),
                    prop.key.span(),
                    None,
                    Some(&name),
                    None,
                );
                continue;
            }
            let Expression::ObjectExpression(d) = unparen(&prop.value) else {
                self.error(
                    "bad-params",
                    &format!(
                        "`{name}` is described by an object: {{ type: \"number\", default: 0 }}"
                    ),
                    prop.value.span(),
                    None,
                    Some(&name),
                    None,
                );
                continue;
            };
            let mut decl = ParamDecl {
                id: name.clone(),
                name: intern(&name),
                ty: Type::Number,
                default: None,
                default_text: None,
                default_bool: None,
                min: None,
                max: None,
                group: None,
                translate: false,
            };
            let mut default_span = None;
            let mut translate_span = None;
            for f in &d.properties {
                let ObjectPropertyKind::ObjectProperty(f) = f else {
                    continue;
                };
                let key = f
                    .key
                    .static_name()
                    .map(|k| k.display().to_string())
                    .unwrap_or_default();
                let text = match unparen(&f.value) {
                    Expression::StringLiteral(s) => s.value.as_str().map(str::to_owned),
                    _ => None,
                };
                match key.as_str() {
                    "type" => {
                        decl.ty = match text.as_deref() {
                            Some("number") => Type::Number,
                            Some("color") => Type::Color,
                            Some("string") => Type::String,
                            Some("list") => Type::List,
                            Some("boolean") => Type::Bool,
                            Some("layout") => Type::Layout,
                            other => {
                                let got = other.unwrap_or("");
                                let sug = closest(
                                    got,
                                    &["number", "color", "string", "list", "boolean", "layout"],
                                )
                                .map(|n| format!("did you mean \"{n}\"?"));
                                self.error("bad-params", &format!("a parameter's type is number, color, string, list, boolean or layout, not \"{got}\""), f.value.span(), None, Some(&name), sug);
                                Type::Number
                            }
                        }
                    }
                    "default" => {
                        default_span = Some(f.value.span());
                        decl.default = number(&f.value);
                        if let Expression::BooleanLiteral(b) = unparen(&f.value) {
                            decl.default_bool = Some(b.value);
                        }
                        decl.default_text = match unparen(&f.value) {
                            Expression::ArrayExpression(a) => {
                                self.list(a, &name).map(|l| l.join(&LIST_SEP.to_string()))
                            }
                            _ => text,
                        };
                    }
                    "min" => decl.min = number(&f.value),
                    "max" => decl.max = number(&f.value),
                    "group" => decl.group = text,
                    "translate" => match unparen(&f.value) {
                        Expression::BooleanLiteral(b) => {
                            decl.translate = b.value;
                            translate_span = Some(f.value.span());
                        }
                        _ => self.error(
                            "bad-params",
                            "translate is true or false",
                            f.value.span(),
                            None,
                            Some(&name),
                            None,
                        ),
                    },
                    "id" => match text {
                        Some(id) if !id.is_empty() => decl.id = id,
                        _ => self.error(
                            "bad-params",
                            "a parameter's id is a non-empty string",
                            f.value.span(),
                            None,
                            Some(&name),
                            None,
                        ),
                    },
                    other => {
                        let sug = closest(
                            other,
                            &["type", "default", "min", "max", "group", "id", "translate"],
                        )
                        .map(|n| format!("did you mean `{n}`?"));
                        self.error("bad-params", &format!("a parameter takes type, default, min, max, group, id and translate, not `{other}`"), f.key.span(), None, Some(&name), sug);
                    }
                }
            }
            if let Some(span) = default_span
                && (decl.ty == Type::Layout
                    || (decl.ty == Type::Bool) != decl.default_bool.is_some())
            {
                self.error(
                    "bad-params",
                    if decl.ty == Type::Layout {
                        "a layout target is supplied by the caller, omit its default"
                    } else {
                        "a boolean default belongs to a boolean parameter and must be true or false"
                    },
                    span,
                    None,
                    Some(&name),
                    None,
                );
            }
            if decl.translate {
                if matches!(decl.ty, Type::String | Type::List) {
                    if let Some(text) = decl.default_text.take() {
                        decl.default_text =
                            Some(self.words_in(&text, decl.ty, &format!("params/{name}")));
                    }
                } else {
                    self.error(
                        "bad-params",
                        "only a string or a list has words to translate",
                        translate_span.unwrap_or(prop.span),
                        None,
                        Some(&name),
                        None,
                    );
                }
            }
            if out.iter().any(|p| p.id == decl.id) {
                self.error(
                    "bad-params",
                    &format!("two parameters share the id \"{}\"", decl.id),
                    prop.span,
                    None,
                    Some(&name),
                    None,
                );
            }
            out.push(decl);
        }
        out
    }

    /// How an instance's attributes are checked: a group's own, then the component's parameters.
    fn instance_specs(c: &Component) -> Vec<Spec> {
        c.params
            .iter()
            .map(|d| Spec {
                gradient: false,
                geometric: false,
                words: d.translate,
                name: d.name,
                ty: d.ty,
                keys: matches!(d.ty, Type::Number | Type::Bool | Type::String | Type::Color),
                range: match (d.min, d.max) {
                    (None, None) => None,
                    (lo, hi) => Some((lo.unwrap_or(f64::MIN), hi.unwrap_or(f64::MAX))),
                },
            })
            .collect()
    }

    fn comp(&mut self, e: &JSXElement) -> Option<Comp> {
        let tag = tag_name(e);
        if tag != "Composition" {
            self.error(
                "not-composition",
                &format!("the default export must be a <Composition>, not <{tag}>"),
                e.opening_element.span,
                None,
                None,
                None,
            );
            return None;
        }
        let (id, props) = self.attrs(e, None, &[]);
        let num = |k: &str, d: f64| match props.get(k) {
            Some(Param::Fixed(Value::Num(v))) => *v,
            _ => d,
        };
        // a video's encoders take whole, even sides: a size that is not stops a render, so it is refused as it is written
        for side in ["width", "height"] {
            let n = num(side, 2.0);
            if n.fract() != 0.0 || n as u64 % 2 != 0 {
                let even = (n / 2.0).round().max(1.0) * 2.0;
                let span = attr_span(e, side).unwrap_or(e.opening_element.span);
                self.error(
                    "odd-size",
                    &format!(
                        "`{side}` is {} here; a composition's sides are whole and even (1920 × 1080, vertical 1080 × 1920, square 1080 × 1080, 4k 3840 × 2160)",
                        fmt_num(n)
                    ),
                    span,
                    id.as_deref(),
                    Some(side),
                    Some(format!("{side}={{{}}}", fmt_num(even))),
                );
            }
        }
        // what `start` and `duration` read in an expression of an element directly in it
        self.clip = vec![(0.0, num("duration", 5.0))];
        let background = match props.get("background") {
            Some(Param::Fixed(Value::Str(s))) => Some(s.clone()),
            _ => None,
        };
        let word = |k: &str| match props.get(k) {
            Some(Param::Fixed(Value::Str(s))) => Some(s.as_str()),
            _ => None,
        };
        let opt = |k: &str| match props.get(k) {
            Some(Param::Fixed(Value::Num(v))) => Some(*v),
            _ => None,
        };
        let scheme = Scheme::named(word("seed"), word("variant")).unwrap_or_default();
        let theme = word("theme").and_then(Theme::named).unwrap_or_default();
        self.top = id.clone().unwrap_or_else(|| "composition".into());
        self.tracks_read = 0;
        self.tracks = match word("timeline") {
            None => None,
            Some("tracks") => Some(num("fps", 30.0)),
            Some(other) => {
                let span = attr_span(e, "timeline").unwrap_or(e.opening_element.span);
                self.error(
                    "bad-value",
                    &format!("`timeline` is \"tracks\" or left out (a layer composition), not \"{other}\""),
                    span,
                    Some(&self.top.clone()),
                    Some("timeline"),
                    Some("timeline=\"tracks\"".into()),
                );
                None
            }
        };
        let mut nodes = self.children(e, id.as_deref().unwrap_or("composition"));
        self.check_abouts(e);
        self.settle(&mut nodes, num("width", 1920.0));
        self.check_measures(&nodes);
        drop_broken(&mut nodes, &self.broken);
        self.find_mattes(&mut nodes);
        let solo = nodes.iter().any(holds_solo);
        if self.tracks.is_some() {
            nodes.iter_mut().for_each(track_volume);
        }
        switch(&mut nodes, solo, false, false);
        if self.tracks.is_some() {
            nodes = unfold_tracks(nodes);
        }
        matte::laid(&mut nodes);
        Some(Comp {
            id: id.unwrap_or_default(),
            width: num("width", 1920.0),
            height: num("height", 1080.0),
            fps: self.rate.fps(),
            rate: self.rate,
            duration: num("duration", 5.0),
            background,
            blend_space: word("blend").map(|b| {
                if b == "srgb" {
                    BlendSpace::Srgb
                } else {
                    BlendSpace::Linear
                }
            }),
            scheme,
            theme,
            lang: self.project.borrow().lang.clone(),
            master: crate::sounds::Master {
                loudness: opt("loudness"),
                gain: opt("loudnessGain"),
                true_peak: opt("truePeak"),
            },
            nodes,
            instance_inputs: std::mem::take(&mut self.instance_inputs),
            nested: std::mem::take(&mut self.nested),
            paths: PathCache::default(),
            viewpoint: None,
        })
    }

    /// A focus target must be reachable by `within` from this camera. Check the qualified
    /// ids after component expansion, then include the reference in cycle detection.
    fn check_focus(&mut self, c: &Node, id: &str, siblings: &[Node], param: &'static str) {
        fn reachable(nodes: &[Node], id: &str) -> bool {
            nodes
                .iter()
                .any(|n| n.id == id || (n.kind == Kind::Group && reachable(&n.children, id)))
        }
        let span = self
            .reference_spans
            .get(&format!("{}/{param}", c.id))
            .copied()
            .unwrap_or_default();
        if !reachable(siblings, id) {
            self.error(
                "unknown-ref",
                &format!("no element named \"{id}\" in this camera's container"),
                span,
                Some(&c.id),
                Some(param),
                None,
            );
            return;
        }
        if param == "follow" && id == c.id {
            self.error(
                "measure-cycle",
                &format!("Camera \"{id}\" cannot follow itself"),
                span,
                Some(&c.id),
                Some(param),
                None,
            );
            return;
        }
        self.measures.push(Measured {
            el: c.id.clone(),
            param,
            id: Arc::from(id),
            depth: false,
            layout: false,
            span,
        });
    }

    /// Each `depthOf` and `positionOf` names an element of the composition, and none reads, through others, where its
    /// own element is (an element placed by where it is placed, or a camera aimed by depths it gives itself).
    fn check_measures(&mut self, nodes: &[Node]) {
        let measures = std::mem::take(&mut self.measures);
        if measures.is_empty() {
            return;
        }
        fn walk<'n>(nodes: &'n [Node], out: &mut Vec<&'n Node>) {
            for n in nodes {
                out.push(n);
                walk(&n.children, out);
            }
        }
        let mut all = vec![];
        walk(nodes, &mut all);
        let ids: Vec<&str> = all
            .iter()
            .map(|n| n.id.as_str())
            .filter(|i| !i.is_empty())
            .collect();
        let cameras: Vec<&str> = all
            .iter()
            .filter(|n| n.kind == Kind::Camera)
            .map(|n| n.id.as_str())
            .collect();
        // Measures of camera pose depend only on these parameters. Explicit focusOn references also form edges.
        const POSE: [&str; 10] = [
            "follow",
            "motionProgress",
            "x",
            "y",
            "z",
            "lens",
            "target",
            "rotateX",
            "rotateY",
            "parent",
        ];
        let is_camera = |id: &str| cameras.contains(&id);
        // what each element's place depends on: the elements its measures read, and the layer it follows
        let mut edges: HashMap<String, Vec<(String, usize)>> = HashMap::new();
        for (k, m) in measures.iter().enumerate() {
            if !ids.contains(&&*m.id) {
                let sug = closest(&m.id, &ids).map(|s| format!("did you mean \"{s}\"?"));
                self.error(
                    "unknown-ref",
                    &format!("\"{}\" is no element of this composition", m.id),
                    m.span,
                    Some(&m.el),
                    Some(m.param),
                    sug,
                );
                continue;
            }
            if m.layout && ids.iter().filter(|id| **id == &*m.id).count() != 1 {
                self.error(
                    "ambiguous-ref",
                    &format!("layout target `{}` is not unique in the caller", m.id),
                    m.span,
                    Some(&m.el),
                    Some(m.param),
                    None,
                );
                continue;
            }
            if m.el.is_empty()
                || (is_camera(&m.el) && m.param != "focusOn" && !POSE.contains(&m.param))
            {
                continue;
            }
            let e = edges.entry(m.el.clone()).or_default();
            e.push((m.id.to_string(), k));
            if m.depth {
                e.extend(cameras.iter().map(|c| (c.to_string(), k)));
            }
        }
        for n in &all {
            if let Some(up) = n.placement_source() {
                edges
                    .entry(n.id.clone())
                    .or_default()
                    .push((up.id.clone(), usize::MAX));
            }
        }
        // a loop: from each element, follow what it reads until it comes back
        let mut done: Vec<String> = vec![];
        for start in edges.keys().cloned().collect::<Vec<_>>() {
            let mut path: Vec<(String, usize)> = vec![(start.clone(), usize::MAX)];
            let mut stack = vec![(start.clone(), 0usize)];
            while let Some((at, next)) = stack.pop() {
                let outs = edges.get(&at).map(Vec::as_slice).unwrap_or(&[]);
                let Some((to, k)) = outs.get(next).cloned() else {
                    path.pop();
                    continue;
                };
                stack.push((at, next + 1));
                if let Some(i) = path.iter().position(|(p, _)| *p == to) {
                    let names: Vec<&str> = path[i..]
                        .iter()
                        .map(|(p, _)| p.as_str())
                        .chain([to.as_str()])
                        .collect();
                    let key = names[..names.len() - 1]
                        .iter()
                        .min()
                        .map(|s| s.to_string())
                        .unwrap_or_default();
                    // a loop of parents alone is `settle`'s to name
                    let measured =
                        k != usize::MAX || path[i + 1..].iter().any(|(_, k)| *k != usize::MAX);
                    if measured && !done.contains(&key) {
                        done.push(key);
                        let m = measures
                            .get(k)
                            .or_else(|| path[i + 1..].iter().find_map(|(_, k)| measures.get(*k)));
                        let (span, el, param) = m
                            .map_or((Span::default(), names[0].to_owned(), "parent"), |m| {
                                (m.span, m.el.clone(), m.param)
                            });
                        self.error(
                            "measure-cycle",
                            &format!(
                                "where these are placed depends on itself: {}",
                                names.join(" → ")
                            ),
                            span,
                            Some(&el),
                            Some(param),
                            Some("read where another element is, or key this one".into()),
                        );
                    }
                    continue;
                }
                if path.len() > all.len() + 1 {
                    continue;
                }
                path.push((to.clone(), k));
                stack.push((to, 0));
            }
        }
    }

    /// What can be known only once the whole composition is read, in every container: a lens written in mm in px of
    /// its width, and each layer's `parent` found among its container's layers (a chain followed, a cycle refused).
    fn settle(&mut self, nodes: &mut [Node], width: f64) {
        for n in nodes.iter_mut() {
            if let Some(Param::Fixed(Value::Str(mm))) = n.props.get("lens")
                && let Ok(mm) = mm.trim_end_matches("mm").parse::<f64>()
            {
                n.props
                    .insert("lens", Param::Fixed(Value::Num(width * mm / 36.0)));
            }
            self.settle(&mut n.children, width);
        }
        for c in nodes.iter().filter(|n| n.kind == Kind::Camera) {
            for param in ["focusOn", "follow"] {
                if let Some(Param::Fixed(Value::Str(id))) = c.props.get(param) {
                    self.check_focus(c, id, nodes, param);
                }
            }
        }
        self.bind_siblings(nodes);
    }

    fn children(&mut self, e: &JSXElement, parent: &str) -> Vec<Node> {
        let mut nodes = vec![];
        for ch in &e.children {
            match ch {
                JSXChild::Text(t) if t.value.trim().is_empty() => {}
                // a comment: {/* … */}
                JSXChild::ExpressionContainer(c)
                    if matches!(c.expression, JSXExpression::EmptyExpression(_)) => {}
                JSXChild::Element(el) => {
                    let n = self.element(el, parent);
                    if let Some(n) = &n
                        && self.layer.as_deref() == Some(parent)
                    {
                        self.read.push(n.clone());
                    }
                    nodes.extend(n);
                }
                JSXChild::ExpressionContainer(c)
                    if self.in_component && Self::mapped(c).is_some() =>
                {
                    let (list, f) = Self::mapped(c).unwrap();
                    nodes.extend(self.each(list, f, parent));
                }
                other => {
                    self.error("not-literal", "only elements can be children here; a computed child belongs in a Code layer", other.span(), Some(parent), None, None);
                }
            }
        }
        nodes
    }

    /// `{items.map((item, n) => <… />)}`: the list and the function drawing each item.
    fn mapped<'a, 'b>(
        c: &'b JSXExpressionContainer<'a>,
    ) -> Option<(&'b IdentifierReference<'a>, &'b ArrowFunctionExpression<'a>)> {
        let Expression::CallExpression(call) = unparen(c.expression.as_expression()?) else {
            return None;
        };
        let Expression::StaticMemberExpression(m) = &call.callee else {
            return None;
        };
        let (Expression::Identifier(list), "map", Some(Expression::ArrowFunctionExpression(f))) = (
            &m.object,
            m.property.name.as_str(),
            call.arguments.first().and_then(|a| a.as_expression()),
        ) else {
            return None;
        };
        Some((list, f))
    }

    /// What a `map` draws for each item: a template an instance copies once per item (`Node::filled`), held in a
    /// node the copies replace.
    fn each(
        &mut self,
        list: &IdentifierReference,
        f: &ArrowFunctionExpression,
        parent: &str,
    ) -> Option<Node> {
        let (k, slot) = self.each_enter(list, f, parent)?;
        let body = f.body.as_expression().map(unparen);
        let template = match body {
            Some(Expression::JSXElement(el)) => self.element(el, parent),
            _ => {
                self.error(
                    "bad-list",
                    "a map draws one element for each item: `items.map((item, n) => <Row id=\"row\" …/>)`",
                    f.span,
                    Some(parent),
                    None,
                    None,
                );
                None
            }
        };
        self.each_leave();
        Some(Node {
            id: EACH.into(),
            kind: Kind::Group,
            props: Props::from_iter([
                ("list", Param::Fixed(Value::Num(k as f64))),
                ("slot", Param::Fixed(Value::Num(slot as f64))),
            ]),
            children: vec![template?],
            parent: None,
            motion_path: None,
            matte: None,
            given: None,
            effect_pass: false,
            effect_picture: false,
            track: String::new(),
            page_words: vec![],
            whole: false,
            memo: Memo::default(),
        })
    }

    /// A `<Track>` of a track composition: a folder of clips with the track's switches, which `switch` reads onto what it
    /// holds; tracks draw bottom first, so in the order written, and a track's clips in time order (timeline.md §2, §3).
    /// One clip at a time on a track (`track/overlap`, I5), written in time order (`track/order`, fixed by sorting them),
    /// and no stretch of track 1 that shows the ground (`film/gap`).
    fn track(&mut self, el: &JSXElement, parent: &str) -> Option<Node> {
        let Some(fps) = self
            .tracks
            .filter(|_| parent == self.top && !self.in_component)
        else {
            let fix = if parent == self.top && !self.in_component {
                "write timeline=\"tracks\" on the <Composition>"
            } else {
                "move it straight into a <Composition timeline=\"tracks\">"
            };
            self.error(
                "track/place",
                "<Track> goes straight in a <Composition timeline=\"tracks\">",
                el.opening_element.name.span(),
                Some(parent),
                None,
                Some(fix.into()),
            );
            return None;
        };
        self.tracks_read += 1;
        let number = self.tracks_read;
        let (id, mut props) = self.read_attrs(el, None, &[], TRACK.iter().collect());
        props.remove("sync");
        let id = id.unwrap_or_default();
        let mut clips: Vec<(Span, Node)> = vec![];
        let mut only_clips = true;
        for ch in &el.children {
            match ch {
                JSXChild::Text(t) if t.value.trim().is_empty() => {}
                JSXChild::Element(e) => match self.element(e, &id) {
                    Some(n) => clips.push((e.span, n)),
                    None => only_clips = false,
                },
                JSXChild::ExpressionContainer(c)
                    if matches!(c.expression, JSXExpression::EmptyExpression(_)) =>
                {
                    only_clips = false
                }
                other => {
                    only_clips = false;
                    self.error(
                        "not-literal",
                        "a track holds its clips, each an element",
                        other.span(),
                        Some(&id),
                        None,
                        None,
                    )
                }
            }
        }
        let end = self.clip.first().map_or(5.0, |c| c.1);
        let frame = |t: f64| (t * fps).round() as i64;
        let fixed = |n: &Node, k: &str| match n.props.get(k) {
            Some(Param::Fixed(Value::Num(v))) => Some(*v),
            _ => None,
        };
        // each clip's frames, from its start to its end (its container's when it has no duration), read where its time is
        let times: Vec<(i64, i64)> = clips
            .iter()
            .map(|(_, n)| {
                let n = clock(n);
                let start = fixed(n, "start").unwrap_or(0.0);
                let stop = fixed(n, "duration").map_or(end, |d| shifted(start, d, self.rate.fps()));
                (frame(start), frame(stop))
            })
            .collect();
        let mut order: Vec<usize> = (0..clips.len()).collect();
        order.sort_by_key(|&k| times[k].0);
        if let Some(k) = (1..clips.len()).find(|&k| times[k].0 < times[k - 1].0) {
            let (span, n) = &clips[k];
            let mut d = self.diag(
                Severity::Warning,
                "track/order",
                format!("`{}` starts before the clip written above it on track {number}: a track's clips are written in time order", n.id),
                *span,
            );
            d.element = Some(n.id.clone());
            d.suggestion = Some("write the track's clips in the order they play".into());
            // the clips sorted, each keeping the space written after its place; only when nothing else is between them
            if only_clips {
                let src = |sp: Span| self.src[sp.start as usize..sp.end as usize].to_owned();
                let mut text = String::new();
                for (i, &k) in order.iter().enumerate() {
                    text += &src(clips[k].0);
                    if let Some((next, _)) = clips.get(i + 1) {
                        text += &self.src[clips[i].0.end as usize..next.start as usize];
                    }
                }
                let fix = Splice {
                    start: clips[0].0.start,
                    end: clips[clips.len() - 1].0.end,
                    text,
                };
                d.fix = Some(fix.clone());
                self.fix(fix);
            }
            self.out.diagnostics.push(d);
        }
        // a camera and a grade are a layer composition's tools: a track composition is fixed 2D, and a track is for
        // cutting clips in order (timeline.md, two kinds of composition). One already on a track still draws as written
        for (span, n) in &clips {
            let what = match n.kind {
                Kind::Camera => "a camera",
                Kind::Grade => "an adjustment (grade)",
                _ => continue,
            };
            let mut d = self.diag(
                Severity::Warning,
                "track/compositing",
                format!("`{}` is {what} on track {number}: a track composition is for cutting, in fixed 2D; cameras and grading belong to a layer composition", n.id),
                *span,
            );
            d.element = Some(n.id.clone());
            d.suggestion = Some("put it in a layer composition with what it films or grades, and nest that on a track".into());
            self.out.diagnostics.push(d);
        }
        let mut reach: Option<usize> = None;
        let mut shown = 0;
        for &k in &order {
            let (from, to) = times[k];
            if let Some(j) = reach
                && from < times[j].1
            {
                let (span, n) = &clips[k];
                let mut d = self.diag(
                    Severity::Error,
                    "track/overlap",
                    format!(
                        "`{}` overlaps `{}` on track {number} (`{id}`): a track plays one clip at a time",
                        n.id, clips[j].1.id
                    ),
                    *span,
                );
                d.element = Some(n.id.clone());
                d.suggestion = Some("trim one of them, or move it to another track".into());
                self.out.diagnostics.push(d);
            }
            if number == 1 && from > shown {
                self.film_gap(&clips[k].1.id, clips[k].0, shown, from, fps);
            }
            shown = shown.max(to);
            if reach.is_none_or(|j| to > times[j].1) {
                reach = Some(k);
            }
        }
        if number == 1 && shown < frame(end) {
            self.film_gap(&id, el.opening_element.span, shown, frame(end), fps);
        }
        Some(Node {
            id,
            kind: Kind::Group,
            props,
            children: clips.into_iter().map(|(_, n)| n).collect(),
            parent: None,
            motion_path: None,
            matte: None,
            given: None,
            effect_pass: false,
            effect_picture: false,
            track: String::new(),
            page_words: vec![],
            whole: false,
            memo: Memo::default(),
        })
    }

    /// A stretch of the main track with no clip, where the film shows its ground (`film/gap`): a warning, as a gap may be
    /// meant.
    fn film_gap(&mut self, element: &str, span: Span, from: i64, to: i64, fps: f64) {
        let s = |f: i64| fmt_num(f as f64 / fps);
        let mut d = self.diag(
            Severity::Warning,
            "film/gap",
            format!("track 1 shows nothing from {} s to {} s", s(from), s(to)),
            span,
        );
        d.element = Some(element.to_owned());
        d.suggestion = Some("close the gap, or fill it with a clip".into());
        self.out.diagnostics.push(d);
    }

    /// A `<Group>` folds rows in the timeline and draws nothing of its own: it takes its id, its name, its label and the switches.
    fn folder(&mut self, el: &JSXElement, id: &str) {
        const TAKES: [&str; 7] = [
            "id",
            "displayName",
            "label",
            "off",
            "solo",
            "muted",
            "locked",
        ];
        for a in &el.opening_element.attributes {
            let JSXAttributeItem::Attribute(a) = a else {
                continue;
            };
            let name = attr_name(a);
            if TAKES.contains(&name.as_str()) {
                continue;
            }
            self.error(
                "group-folder",
                &format!("<Group> `{id}` is a folder in the timeline: it takes no `{name}`"),
                a.span,
                Some(id),
                Some(&name),
                Some(
                    "put it on the layer it holds; for several layers together, move them to a composition of their own and place that"
                        .into(),
                ),
            );
        }
    }

    /// One element and what it holds.
    fn element(&mut self, el: &JSXElement, parent: &str) -> Option<Node> {
        let tag = tag_name(el);
        if let Some(layer) = self.layer.clone() {
            if let Some(why) = layer_refuses(&tag) {
                self.error(
                    "layer-holds",
                    &format!("<Layer> `{layer}` holds <{tag}>: {why}"),
                    el.opening_element.name.span(),
                    Some(&layer),
                    None,
                    Some(if tag == "Layer" {
                        "put it beside this layer, in the composition".into()
                    } else {
                        "make it a layer of its own, beside this one; several pictures together are a composition".into()
                    }),
                );
                return None;
            }
            if tag == "Draw" || tag == "Output" {
                self.wire(el, tag == "Output");
                return None;
            }
        }
        if tag == "Track" && !self.components.contains_key(&tag) {
            return self.track(el, parent);
        }
        if self.tracks.is_some()
            && parent == self.top
            && !self.in_component
            && !matches!(tag.as_str(), "Note" | "Section" | "Marker")
        {
            self.error(
                "track/place",
                &format!("<{tag}> is straight in a track composition, which holds only <Track>s"),
                el.opening_element.name.span(),
                Some(parent),
                None,
                Some("put it in a <Track>".into()),
            );
            return None;
        }
        if let Some(c) = self.components.get(&tag).cloned() {
            return self.instance(el, &tag, &c);
        }
        // a component imported under the name is that component; else a note, a section or a marker, never drawn
        if matches!(tag.as_str(), "Note" | "Section" | "Marker") {
            self.note(el, &tag, parent);
            return None;
        }
        if tag == "Step" {
            self.error(
                "node-stage",
                "a <Step> is a step of a shader filter: it goes inside its <Shader>",
                el.opening_element.name.span(),
                Some(parent),
                None,
                Some("put it in the <Shader in={ref(\"draw\")}> that reads its picture".into()),
            );
            return None;
        }
        let Some(kind) = tag_kind(&tag) else {
            let mut names: Vec<_> = TAGS.iter().map(|(name, _)| *name).collect();
            names.extend(["Composition", "Track", "Note", "Section", "Marker"]);
            if self.layer.is_some() {
                names.extend(["Draw", "Output"]);
            }
            names.extend(self.components.keys().map(String::as_str));
            let suggestion = closest(&tag, &names).map(|t| format!("did you mean <{t}>?"));
            self.error(
                "unknown-element",
                &format!("<{tag}> is not an element the engine draws (inside `{parent}`)"),
                el.opening_element.name.span(),
                None,
                None,
                suggestion,
            );
            return None;
        };
        let (rig, defaults) = if kind == Kind::Null {
            self.rig(el)
        } else {
            Default::default()
        };
        let (id, mut props) = self.attrs(el, Some(kind), &rig);
        for (key, value) in defaults {
            props.entry(key).or_insert(value);
        }
        if timed_kind(kind) {
            own_time(&mut props, self.rate);
        }
        let id = id.unwrap_or_default();
        if tag == "Group" {
            self.folder(el, &id);
        }
        self.remember_inputs(&id, &props, None);
        if !rig.is_empty() && self.controls.contains_key(&id) {
            self.typed.insert(
                id.clone(),
                rig.iter()
                    .filter_map(|s| Some((s.name.to_owned(), (s.ty, props.get(s.name)?.clone()))))
                    .collect(),
            );
        }
        let mut page_words = vec![];
        if kind == Kind::Html {
            page_words = self.page_check(el, &id, &mut props);
        }
        if kind == Kind::SoundEffect {
            self.sound_effect(el, &tag, &id, &mut props);
        }
        if is_effect(kind, self.takes_picture(el)) {
            self.effect_in(el, &tag, &id);
        }
        let boolean = matches!(
            kind,
            Kind::Union | Kind::Intersect | Kind::Subtract | Kind::Xor | Kind::Morph | Kind::Trim
        );
        let children = if matches!(
            kind,
            Kind::Group
                | Kind::Repeat
                | Kind::Units
                | Kind::Outline
                | Kind::Trim
                | Kind::Row
                | Kind::Column
                | Kind::Grade
                | Kind::Solver
                | Kind::Instances
                | Kind::Emitter
        ) || boolean
        {
            // a group is a clip: what is in it reads its start and duration
            let fixed = |k: &str| match props.get(k) {
                Some(Param::Fixed(Value::Num(v))) => Some(*v),
                _ => None,
            };
            let outer = self.clip.last().copied().unwrap_or((0.0, 5.0));
            let clip = match (kind, fixed("start"), fixed("duration")) {
                (Kind::Group, start, duration) if start.is_some() || duration.is_some() => {
                    let start = start.unwrap_or(0.0);
                    (
                        start,
                        duration.unwrap_or(shifted(outer.1, -start, self.rate.fps()).max(0.0)),
                    )
                }
                _ => outer,
            };
            // inside a component, a container that does not time itself leaves its instance's time to what it holds
            let timed = !(self.in_component && self.clip.is_empty() && clip == outer);
            if timed {
                self.clip.push(clip);
            }
            let outer_layer = if tag == "Layer" {
                self.layer.replace(id.clone())
            } else {
                self.layer.clone()
            };
            let outer_wires = std::mem::take(&mut self.wires);
            let (outer_read, outer_pending) = if tag == "Layer" {
                (
                    std::mem::take(&mut self.read),
                    std::mem::take(&mut self.pending),
                )
            } else {
                (vec![], vec![])
            };
            let errors_before = self.out.errors();
            // Untimed component groups share the instance clock. Keep each group's inputs
            // local to its children, while graph nodes read the inputs of their layer's siblings.
            let outer_inputs = (self.in_component && self.layer.is_none()).then(|| {
                (
                    std::mem::take(&mut self.controls),
                    std::mem::take(&mut self.typed),
                )
            });
            let written = self.children(el, &id);
            if let Some((controls, typed)) = outer_inputs {
                self.controls = controls;
                self.typed = typed;
            }
            let mut children = match self.inputs(el, kind, &tag, &id) {
                Some(taken) => {
                    if !written.is_empty() {
                        self.error(
                            "unexpected-children",
                            &format!("<{tag}> `{id}` takes its inputs from `in`; it holds no children as well"),
                            el.span,
                            Some(&id),
                            Some("in"),
                            Some("write each input as a node above it, and name it in `in`".into()),
                        );
                    }
                    taken
                }
                None => written,
            };
            if kind == Kind::Units {
                self.unit_source(el, &id, &mut children);
            }
            if kind == Kind::Emitter {
                self.emitters.insert(id.clone(), el.opening_element.span);
                self.emitter_source(el, &id, &mut children);
            }
            if matches!(kind, Kind::Row | Kind::Column) {
                for ch in children.iter().filter(|c| !c.has_extent()) {
                    let mut d = self.diag(
                        Severity::Warning,
                        "no-size",
                        format!("<{tag}> `{id}` lays out `{}`, which has no size: it takes no room and sits on the next one", ch.id),
                        el.opening_element.span,
                    );
                    d.element = Some(ch.id.clone());
                    d.suggestion = Some("give it a w and h, or put a shape or text in it".into());
                    self.out.diagnostics.push(d);
                }
            }
            if tag == "Layer" {
                children = self.drawn(el, &id, children);
                // an error in a layer stops that layer, and only that layer, from drawing (nodes.md, lint)
                let found = self.out.errors() - errors_before;
                if found > 0 {
                    if self.layer.as_deref() == Some(id.as_str()) && outer_layer.is_none() {
                        self.contained += found;
                    }
                    children.clear();
                    self.broken.insert(id.clone());
                }
            }
            self.wires = outer_wires;
            if tag == "Layer" {
                self.read = outer_read;
                self.pending = outer_pending;
            }
            self.layer = outer_layer;
            if timed {
                self.clip.pop();
            }
            if kind == Kind::Outline && !has_attr(el, "in") {
                for ch in children.iter().filter(|c| c.kind != Kind::Text) {
                    self.error(
                        "node-type",
                        &format!("<Outline> `{id}` takes a <Text>; `{}` is not one", ch.id),
                        el.opening_element.span,
                        Some(&id),
                        None,
                        None,
                    );
                }
            }
            if boolean && !has_attr(el, "in") {
                for ch in &children {
                    if !ch.is_path() {
                        self.error(
                                "not-a-path",
                                &format!(
                                    "<{tag}> combines paths; `{}` is not one (Rect, Ellipse, Polygon, Star, Path, Morph, Union, Intersect, Subtract, Xor, Outline, Trim, and groups or components of them are)",
                                    ch.id
                                ),
                                el.opening_element.span,
                                Some(&id),
                                None,
                                None,
                            );
                    }
                }
            }
            children
        } else if matches!(kind, Kind::Audio | Kind::Video)
            || (kind == Kind::Image && picture_effects::holds(el))
        {
            // a picture's effects are nodes of its layer, each taking the picture above it
            let pictures = kind != Kind::Audio && self.layer.is_none() && self.in_order(el);
            let errors_before = self.out.errors();
            let outside = pictures.then(|| {
                self.layer = Some(id.clone());
                (
                    std::mem::take(&mut self.wires),
                    std::mem::take(&mut self.read),
                    std::mem::take(&mut self.pending),
                )
            });
            // a sound's effects, in the order they run
            let outer = std::mem::replace(&mut self.in_sound, kind != Kind::Image);
            let mut held = self.children(el, &id);
            self.in_sound = outer;
            let mut effects = vec![];
            if let Some((wires, read, pending)) = outside {
                effects = self.picture_effects(el, &tag, &id, &held);
                self.layer = None;
                (self.wires, self.read, self.pending) = (wires, read, pending);
                // an error in a layer stops that layer, and only that layer, from drawing (nodes.md, lint)
                let found = self.out.errors() - errors_before;
                if found > 0 {
                    self.contained += found;
                    self.broken.insert(id.clone());
                }
                held.retain(|n| n.kind == Kind::SoundEffect);
            }
            // worked out for the whole file before anything runs on it, so nothing comes before it
            for ch in held.iter().skip(1).filter(|c| {
                matches!(c.props.get("effect"), Some(Param::Fixed(Value::Str(e))) if e == crate::sound_effects::OFFLINE)
            }) {
                self.error(
                    "node-order",
                    &format!(
                        "<{}> `{}` works on the whole file before the sound's other effects run: it comes first in `{id}`",
                        crate::sound_effects::OFFLINE,
                        ch.id
                    ),
                    el.opening_element.span,
                    Some(&ch.id),
                    None,
                    Some(format!("move <{}> to be the first thing inside `{id}`", crate::sound_effects::OFFLINE)),
                );
            }
            for ch in held.iter().filter(|c| c.kind != Kind::SoundEffect) {
                self.error(
                    "node-type",
                    &format!(
                        "<{tag}> `{id}` holds only its sound's effects; `{}` is not one",
                        ch.id
                    ),
                    el.opening_element.span,
                    Some(&id),
                    None,
                    Some("put it beside this layer, in the composition".into()),
                );
            }
            held.retain(|c| c.kind == Kind::SoundEffect);
            held.extend(effects);
            held
        } else if kind == Kind::Shader {
            self.steps(el, &id, &mut props)
        } else {
            if el
                .children
                .iter()
                .any(|c| !matches!(c, JSXChild::Text(t) if t.value.trim().is_empty()))
            {
                self.error(
                        "unexpected-children",
                        &format!("<{tag}> takes no children; only <Layer>, <Group>, <Row>, <Column>, <Repeat>, <Morph> and the path combiners (<Union>, <Intersect>, <Subtract>, <Xor>) do"),
                        el.span,
                        Some(&id),
                        None,
                        Some(if kind == Kind::Text {
                            "write the words as text=\"…\"".into()
                        } else {
                            "wrap them in a <Group>".into()
                        }),
                    );
            }
            let mut children = vec![];
            if kind == Kind::Text {
                self.named_source(
                    el,
                    &id,
                    &mut children,
                    ("Text", "path", "runs along a path", "a Path"),
                    Node::is_path,
                );
            }
            children
        };
        if kind == Kind::Shader
            && let Some(Param::Fixed(Value::Str(frag))) = props.get("frag")
        {
            // a shader file's one <Shader> takes its picture from each instance's `in`
            let in_file = self.in_component && self.shader_root;
            let role = crate::shader::Role::final_shader(
                !children.is_empty() || props.keys().any(|k| k.starts_with(PICTURE_FILE)),
                on(&props, "linear"),
            );
            match crate::shader::check_as(frag, role) {
                Err(e) => self.bad_shader(el, &id, &e),
                Ok(p) if p.takes_in && !self.takes_picture(el) && !in_file => self.error(
                    "bad-shader",
                    &format!("<Shader> `{id}` reads `uIn`, a picture, but takes none"),
                    el.opening_element.span,
                    Some(&id),
                    Some("frag"),
                    Some(
                        "make it a filter of its layer: in={ref(\"draw\")}, after its <Draw>"
                            .into(),
                    ),
                ),
                Ok(p) => {
                    self.uniforms_given(el, &id, &p);
                    self.pictures_given(el, &id, &p);
                }
            }
            // a box has no layer's picture to work on, and nothing outside it to reach
            if !self.takes_picture(el) && !in_file {
                for k in ["reach", "linear"].iter().filter(|k| has_attr(el, k)) {
                    self.error(
                        "unknown-prop",
                        &format!("`{k}` is a filter's; <Shader> `{id}` is a box of its own"),
                        el.opening_element.span,
                        Some(&id),
                        Some(k),
                        Some(
                            "make it a filter of its layer: in={ref(\"draw\")}, after its <Draw>"
                                .into(),
                        ),
                    );
                }
            }
        }
        // a page reads its own length (`moga.duration`): the clip it is in
        if kind == Kind::Html && !props.contains_key("duration") {
            let start = match props.get("start") {
                Some(Param::Fixed(Value::Num(s))) => *s,
                _ => 0.0,
            };
            let duration = match self.clip.last() {
                Some(clip) => Param::Fixed(Value::Num(
                    shifted(clip.1, -start, self.rate.fps()).max(0.0),
                )),
                None => Param::Expr(Program::new(&Expr::Bin(
                    Op::Elapsed(self.rate),
                    Box::new(Expr::Arg(ARG_DURATION)),
                    Box::new(Expr::Num(start)),
                ))),
            };
            props.insert("duration", duration);
        }
        // what it holds counts from its own start too: a group reads it in its own time, anything else on its
        // container's clock
        let mut children = children;
        if kind != Kind::Group
            && timed_kind(kind)
            && let Some(&Param::Fixed(Value::Num(s))) = props.get("start")
            && s != 0.0
        {
            for c in &mut children {
                c.later(Start {
                    seconds: s,
                    rate: self.rate,
                });
            }
        }
        Some(Node {
            id,
            kind,
            props,
            children,
            parent: None,
            motion_path: None,
            matte: None,
            given: None,
            effect_pass: false,
            effect_picture: false,
            track: String::new(),
            page_words,
            whole: tag == "Layer",
            memo: Memo::default(),
        })
    }

    /// A shader file's instance: its `<Shader>` with each parameter filled in, under the instance's id, an effect of
    /// its layer taking the picture its `in` names, exactly as a `<Shader in={ref(..)}>` written out would be.
    #[allow(clippy::too_many_arguments)]
    fn filter_of(
        &mut self,
        el: &JSXElement,
        tag: &str,
        id: String,
        own: Props,
        c: &Component,
        nums: &[Expr],
        texts: &[TextArg],
    ) -> Option<Node> {
        if self.takes_picture(el) {
            self.effect_in(el, tag, &id);
        } else {
            self.error(
                "node-arity",
                &format!("<{tag}> `{id}` is a shader filter: it takes its layer's picture, and names none"),
                el.opening_element.span,
                Some(&id),
                Some("in"),
                Some("put it in a <Layer> after its <Draw>, with in={ref(\"draw\")}".into()),
            );
        }
        // a filter has its parameters and `in`; where it sits and how it shows are its layer's
        for k in own.keys() {
            let span = el
                .opening_element
                .attributes
                .iter()
                .find_map(|a| match a {
                    JSXAttributeItem::Attribute(a) if attr_name(a) == *k => Some(a.span),
                    _ => None,
                })
                .unwrap_or(el.opening_element.span);
            let names: Vec<&str> = c.params.iter().map(|d| d.name).collect();
            self.error(
                "unknown-prop",
                &format!("<{tag}> is a shader filter; `{k}` is its layer's, not its own"),
                span,
                Some(&id),
                Some(k),
                Some(if names.is_empty() {
                    "write it on the <Layer>".into()
                } else {
                    format!(
                        "<{tag}> takes `in` and {}; write `{k}` on the <Layer>",
                        names.join(", ")
                    )
                }),
            );
        }
        let mut node = c.body[0].filled(&id, nums, texts);
        node.id = id;
        Some(node)
    }

    fn bad_shader(&mut self, el: &JSXElement, id: &str, e: &crate::shader::ShaderError) {
        let span = e
            .line
            .and_then(|l| frag_line(el, l))
            .unwrap_or(el.opening_element.span);
        self.error(
            "bad-shader",
            &format!("the shader does not compile: {e}"),
            span,
            Some(id),
            Some("frag"),
            Some("a fragment shader as WebGL writes it: `uniform float uSpeed;` and `void main() { gl_FragColor = …; }`, with `uRes` and `uT` given".into()),
        )
    }

    /// The `<Step>`s of a filter, in order, each read and checked, and the steps whose pictures they and the filter
    /// itself read written into their props ([`READS`]). Each reads only those above it.
    fn steps(&mut self, el: &JSXElement, id: &str, props: &mut Props) -> Vec<Node> {
        let mut steps: Vec<Node> = vec![];
        let mut pixels = 0;
        let mut spans = vec![];
        let mut used = HashSet::new();
        let filter = self.takes_picture(el) || (self.in_component && self.shader_root);
        for c in &el.children {
            let step = match c {
                JSXChild::Text(t) if t.value.trim().is_empty() => continue,
                JSXChild::ExpressionContainer(c)
                    if matches!(c.expression, JSXExpression::EmptyExpression(_)) =>
                {
                    continue;
                }
                JSXChild::Element(e) if tag_name(e) == "Step" && filter => e,
                other => {
                    self.error(
                        "unexpected-children",
                        &if filter {
                            format!("<Shader> `{id}` holds only its <Step>s")
                        } else {
                            format!("<Shader> `{id}` is a box of its own, which takes no children; only a filter is drawn in steps")
                        },
                        other.span(),
                        Some(id),
                        None,
                        Some("make it a filter of its layer, with in={ref(\"draw\")}, and write each step as a <Step> in it".into()),
                    );
                    continue;
                }
            };
            if steps.len() == MOST_STEPS {
                self.error(
                    "node-arity",
                    &format!("<Shader> `{id}` has more than {MOST_STEPS} steps"),
                    step.opening_element.span,
                    Some(id),
                    None,
                    Some("do more in each step, or put a second filter after it".into()),
                );
                break;
            }
            let (sid, mut own) =
                self.read_attrs(step, Some(Kind::Shader), &[], STEP.iter().collect());
            let sid = sid.unwrap_or_default();
            if has_attr(step, "w") || has_attr(step, "h") {
                let side = |k: &str| match own.get(k) {
                    Some(Param::Fixed(Value::Num(v)))
                        if v.fract() == 0.0 && (1.0..=f64::from(MAX_STEP_SIDE)).contains(v) =>
                    {
                        Some(*v as u32)
                    }
                    _ => None,
                };
                let bad = match (side("w"), side("h")) {
                    _ if has_attr(step, "resolution") => Some("resolution"),
                    (None, _) => Some("w"),
                    (_, None) => Some("h"),
                    (Some(w), Some(h)) => {
                        pixels += w * h;
                        (pixels > MAX_FIXED_PIXELS).then_some("w")
                    }
                };
                if let Some(k) = bad {
                    self.error("out-of-range", "a fixed step needs both w and h (whole pixels from 1 to 2048), no resolution, and at most 4194304 fixed pixels across the filter",
                        attr_span(step, k).unwrap_or(step.opening_element.span), Some(&sid), Some(k), None);
                }
            }
            self.reads(step, &sid, &steps, &mut own, &mut used);
            match own.get("frag") {
                Some(Param::Fixed(Value::Str(frag))) => {
                    let role = crate::shader::Role {
                        filter: false,
                        step: true,
                        linear: on(props, "linear"),
                    };
                    match crate::shader::check_as(frag, role) {
                        Err(e) => self.bad_shader(step, &sid, &e),
                        Ok(p) => {
                            self.uniforms_given(step, &sid, &p);
                            self.pictures_given(step, &sid, &p);
                        }
                    }
                }
                _ => self.error(
                    "bad-shader",
                    &format!("<Step> `{sid}` has no shader"),
                    step.opening_element.span,
                    Some(&sid),
                    Some("frag"),
                    Some("write it as frag={`void main() { gl_FragColor = …; }`}".into()),
                ),
            }
            spans.push(step.opening_element.span);
            steps.push(made(sid, Kind::Shader, own, vec![]));
        }
        self.reads(el, id, &steps, props, &mut used);
        for (i, s) in steps.iter().enumerate().filter(|(i, _)| !used.contains(i)) {
            let mut d = self.diag(
                Severity::Warning,
                "unused",
                format!(
                    "no step after `{}` reads its picture, so it draws nothing",
                    s.id
                ),
                spans[i],
            );
            d.element = Some(s.id.clone());
            d.suggestion = Some(format!("read it by name: uBlur={{ref(\"{}\")}}", s.id));
            self.out.diagnostics.push(d);
        }
        steps
    }

    /// Each `uBlur={ref("blur")}` of a step or a filter, into its props as the place of the step it names among those
    /// above it.
    fn reads(
        &mut self,
        el: &JSXElement,
        id: &str,
        above: &[Node],
        props: &mut Props,
        used: &mut HashSet<usize>,
    ) {
        for a in &el.opening_element.attributes {
            let JSXAttributeItem::Attribute(a) = a else {
                continue;
            };
            let name = attr_name(a);
            if is_uniform(&name)
                && let Some(src) = Self::picture_file(a)
            {
                if !(self.takes_picture(el) || self.in_component && self.shader_root)
                    && tag_name(el) != "Step"
                {
                    self.error(
                        "bad-shader",
                        "only a filter or its step can read a picture file",
                        a.span,
                        Some(id),
                        Some(&name),
                        None,
                    );
                } else if !crate::scene::picture_path(&src) {
                    self.error(
                        "bad-shader",
                        "give a PNG, JPEG or WebP under media/",
                        a.span,
                        Some(id),
                        Some(&name),
                        None,
                    );
                } else {
                    props.insert(
                        intern(&format!("{PICTURE_FILE}{name}")),
                        Param::Fixed(Value::Str(src)),
                    );
                }
                continue;
            }
            let Some((of, span)) = Self::step_ref(a).filter(|_| is_uniform(&name)) else {
                continue;
            };
            if let Some(i) = above.iter().position(|s| s.id == of) {
                used.insert(i);
                props.insert(
                    intern(&format!("{READS}{name}")),
                    Param::Fixed(Value::Num(i as f64)),
                );
                continue;
            }
            let names: Vec<&str> = above.iter().map(|s| s.id.as_str()).collect();
            self.error(
                "node-missing",
                &format!("`{id}` reads `{of}`, which is no <Step> above it"),
                span,
                Some(id),
                Some(&name),
                Some(match closest(&of, &names) {
                    Some(n) => format!("did you mean ref(\"{n}\")?"),
                    None => {
                        "a step reads the picture of one written before it, in the same <Shader>"
                            .into()
                    }
                }),
            );
        }
    }

    /// A project picture named directly by a sampler attribute.
    fn picture_file(a: &JSXAttribute) -> Option<String> {
        let s = match &a.value {
            Some(JSXAttributeValue::StringLiteral(s)) => s.value.as_str()?,
            Some(JSXAttributeValue::ExpressionContainer(c)) => {
                match unparen(c.expression.as_expression()?) {
                    Expression::StringLiteral(s) => s.value.as_str()?,
                    _ => return None,
                }
            }
            _ => return None,
        };
        let s = s.strip_prefix('/').unwrap_or(s);
        s.starts_with("media/").then(|| s.to_owned())
    }

    fn step_ref(a: &JSXAttribute) -> Option<(String, Span)> {
        match &a.value {
            Some(JSXAttributeValue::ExpressionContainer(c)) => {
                Self::one_ref(unparen(c.expression.as_expression()?))
            }
            _ => None,
        }
    }

    /// Each sampler names an earlier step or a picture file.
    fn pictures_given(&mut self, el: &JSXElement, id: &str, p: &crate::shader::Prepared) {
        let given: Vec<(String, Span)> = el
            .opening_element
            .attributes
            .iter()
            .filter_map(|a| match a {
                JSXAttributeItem::Attribute(a) => {
                    let name = attr_name(a);
                    (is_uniform(&name)
                        && (Self::step_ref(a).is_some() || Self::picture_file(a).is_some()))
                    .then_some((name, a.span))
                }
                _ => None,
            })
            .collect();
        for name in p
            .pictures
            .iter()
            .filter(|n| !given.iter().any(|g| g.0 == **n))
        {
            self.error(
                "bad-shader",
                &format!("`{id}` reads `{name}`, but gives no step or picture file for it"),
                frag_span(el, |_, line| {
                    line.contains("sampler2D")
                        && line
                            .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
                            .any(|word| word == name)
                })
                .unwrap_or(el.opening_element.span),
                Some(id),
                Some(name),
                Some(format!(
                    "name the <Step> it reads: {name}={{ref(\"blur\")}}"
                )),
            );
        }
        for (name, span) in given.iter().filter(|g| !p.pictures.contains(&g.0)) {
            let mut d = self.diag(
                Severity::Warning,
                "shader-uniform-unknown",
                format!("`{id}` declares no `uniform sampler2D {name};`, so the picture it names is not read"),
                *span,
            );
            d.element = Some(id.to_owned());
            d.param = Some(name.clone());
            d.suggestion = Some(format!("declare it in `frag`: `uniform sampler2D {name};`"));
            self.out.diagnostics.push(d);
        }
    }

    /// A `<Shader>`'s uniforms against its attributes: one it declares that no attribute gives reads 0
    /// (`shader-uniform-unset`), and an attribute naming no uniform it declares changes nothing
    /// (`shader-uniform-unknown`). Both draw; each is most often a typo on one side.
    fn uniforms_given(&mut self, el: &JSXElement, id: &str, p: &crate::shader::Prepared) {
        let declared: Vec<(&str, bool)> = p
            .uniforms
            .iter()
            .filter(|u| {
                !matches!(u.name.as_str(), "uRes" | "uT" | "uPx" | crate::shader::BOX)
                    && !u.name.starts_with(crate::shader::PICTURE)
            })
            .map(|u| (u.name.as_str(), u.count > 1))
            .collect();
        // `uC_0` gives element 0 of the array `uC`
        let names = |given: &str| -> Option<String> {
            if declared.iter().any(|(d, _)| *d == given) {
                return Some(given.to_owned());
            }
            let (base, i) = given.rsplit_once('_')?;
            (!i.is_empty()
                && i.chars().all(|c| c.is_ascii_digit())
                && declared.iter().any(|(d, array)| *array && *d == base))
            .then(|| base.to_owned())
        };
        let mut given = HashSet::new();
        for a in &el.opening_element.attributes {
            let JSXAttributeItem::Attribute(a) = a else {
                continue;
            };
            let name = attr_name(a);
            if !is_uniform(&name)
                || matches!(name.as_str(), "uRes" | "uT" | "uPx")
                || (Self::step_ref(a).is_some() || Self::picture_file(a).is_some())
            {
                continue;
            }
            match names(&name) {
                Some(d) => {
                    given.insert(d);
                }
                None => {
                    let all: Vec<&str> = declared.iter().map(|(d, _)| *d).collect();
                    let mut d = self.diag(
                        Severity::Warning,
                        "shader-uniform-unknown",
                        format!("<Shader> `{id}` declares no `uniform … {name};`, so `{name}` changes nothing"),
                        a.name.span(),
                    );
                    d.element = Some(id.to_owned());
                    d.param = Some(name.clone());
                    d.suggestion = closest(&name, &all)
                        .map(|n| format!("did you mean `{n}`?"))
                        .or_else(|| Some(format!("declare it in `frag`: `uniform float {name};`")));
                    self.out.diagnostics.push(d);
                }
            }
        }
        for (u, _) in &declared {
            if given.contains(*u) {
                continue;
            }
            let mut d = self.diag(
                Severity::Warning,
                "shader-uniform-unset",
                format!("<Shader> `{id}` declares `{u}`, but no attribute gives it, so it reads 0"),
                el.opening_element.span,
            );
            d.element = Some(id.to_owned());
            d.param = Some((*u).to_owned());
            d.suggestion = Some(format!("give it a value: {u}={{…}}"));
            self.out.diagnostics.push(d);
        }
    }

    // Called only after every argument was checked. A forward or self reference
    // cannot resolve. Keep layout, per-copy values and retimed sources local.
    fn remember_inputs(&mut self, id: &str, props: &Props, component: Option<&Component>) {
        if self.clip.len() != usize::from(!self.in_component)
            || self.layer.is_some()
            || [
                "start", "duration", "time", "speed", "offset", "loop", "inPoint",
            ]
            .iter()
            .any(|k| props.contains_key(k))
        {
            return;
        }
        let mut inputs = HashMap::new();
        for (&name, param) in props {
            let expr = match param {
                Param::Fixed(Value::Num(n)) => Expr::Num(*n),
                Param::Keys(keys) if keys.iter().all(|k| k.live.is_none()) => {
                    Expr::Keys(Arc::new(keys.clone()))
                }
                // Bound substitution while allowing chains of simple numeric mappings.
                Param::Expr(p)
                    if !p.uses_arg
                        && !p.uses_i
                        && !p.uses_u
                        && !p.reads_layout
                        && p.code.len() <= 256
                        && p.keys
                            .iter()
                            .flat_map(|keys| keys.iter())
                            .all(|k| k.live.is_none()) =>
                {
                    let Some(expr) = p.written() else { continue };
                    expr.clone()
                }
                _ => continue,
            };
            inputs.insert(name, expr);
        }
        if let Some(c) = component {
            for d in &c.params {
                if d.ty == Type::Number && !props.contains_key(d.name) {
                    inputs.insert(d.name, Expr::Num(d.default.unwrap_or(0.)));
                }
            }
        }
        {
            self.controls.insert(id.to_owned(), inputs);
        }
    }

    /// A component placed: a group (with a group's own attributes) holding the component's elements, each value that
    /// names a parameter filled in with what this instance gives it.
    fn instance(&mut self, el: &JSXElement, tag: &str, c: &Component) -> Option<Node> {
        let extra = Self::instance_specs(c);
        self.filter_instance = c.filter;
        let (id, props) = self.attrs(el, Some(Kind::Group), &extra);
        self.filter_instance = false;
        let id = id.unwrap_or_default();
        self.remember_inputs(&id, &props, Some(c));
        if let Some(path) = c.composition.as_ref().filter(|_| !self.in_component) {
            self.nested.insert(id.clone(), path.clone());
        }
        if el
            .children
            .iter()
            .any(|ch| !matches!(ch, JSXChild::Text(t) if t.value.trim().is_empty()))
        {
            self.error(
                "unexpected-children",
                &format!("<{tag}> is a component and takes no children; give it its parameters"),
                el.span,
                Some(&id),
                None,
                None,
            );
        }
        let mut nums = vec![];
        let mut texts = vec![];
        for d in &c.params {
            if !self.in_component && d.ty != Type::Layout {
                let input = props.get(d.name).cloned().or_else(|| {
                    (d.ty == Type::Bool)
                        .then(|| Param::Fixed(Value::Bool(d.default_bool.unwrap_or(false))))
                });
                if let Some(value) = input {
                    self.instance_inputs
                        .entry(id.clone())
                        .or_default()
                        .insert(d.name, value);
                }
            }
            nums.push(match props.get(d.name) {
                Some(Param::Fixed(Value::Bool(b))) => Expr::Num(if *b { 1.0 } else { 0.0 }),
                Some(Param::Steps(keys)) if d.ty==Type::Bool => Expr::Keys(Arc::new(keys.iter().map(|(at,v)| Key::new(*at, if matches!(v,Value::Bool(true)){1.}else{0.}, Ease::Hold)).collect())),
                None if d.ty == Type::Bool => Expr::Num(if d.default_bool.unwrap_or(false) {
                    1.0
                } else {
                    0.0
                }),
                Some(Param::Fixed(Value::Num(v))) => Expr::Num(*v),
                Some(Param::Keys(k)) => Expr::Keys(Arc::new(k.clone())),
                Some(Param::Expr(p)) => p
                    .written()
                    .cloned()
                    .expect("a call's values are parsed from it here; only what an instance fills in is settled"),
                _ => Expr::Num(d.default.unwrap_or(0.0)),
            });
            texts.push(TextArg {
                track: props
                    .get(d.name)
                    .filter(|p| {
                        matches!(
                            p,
                            Param::Steps(_)
                                | Param::Colors(_)
                                | Param::Arg(_)
                                | Param::ColorIf(_)
                                | Param::ColorFn(_)
                        )
                    })
                    .cloned(),
                base: match props.get(d.name) {
                    Some(Param::Fixed(Value::Str(s))) => s.clone(),
                    _ => d.default_text.clone().unwrap_or_default(),
                },
            });
        }
        let mut own: Props = props
            .into_iter()
            .filter(|(k, _)| !c.params.iter().any(|d| d.name == *k))
            .collect();
        own_time(&mut own, self.rate);
        // its own time: from its `start` for its `duration`, or to the end of the clip it is in
        let fixed = |k: &str| match own.get(k) {
            Some(Param::Fixed(Value::Num(v))) => Some(*v),
            _ => None,
        };
        let start = fixed("start").unwrap_or(0.0);
        nums.push(match (fixed("duration"), self.clip.last()) {
            (Some(d), _) => Expr::Num(d),
            (None, Some(c)) => Expr::Num(shifted(c.1, -start, self.rate.fps()).max(0.0)),
            // inside another component, outside a group of its own: to the end of that one's instance
            (None, None) => Expr::Bin(
                Op::Elapsed(self.rate),
                Box::new(Expr::Arg(ARG_DURATION)),
                Box::new(Expr::Num(start)),
            ),
        });
        nums.push(Expr::Num(start));
        if c.filter {
            return self.filter_of(el, tag, id, own, c, &nums, &texts);
        }
        Some(Node {
            children: Node::filled_all(&c.body, &id, &nums, &texts),
            given: Given::waiting(Arc::new(c.body.clone()), nums, texts),
            id,
            kind: Kind::Group,
            props: own,
            parent: None,
            motion_path: None,
            matte: None,
            effect_pass: false,
            effect_picture: false,
            track: String::new(),
            page_words: vec![],
            whole: true,
            memo: Memo::default(),
        })
    }

    /// The attributes of an element, checked against what it takes.
    fn attrs(
        &mut self,
        e: &JSXElement,
        kind: Option<Kind>,
        extra: &[Spec],
    ) -> (Option<String>, Props) {
        // a component's own parameters first: one named as a layer switch (`label`) is the parameter on its instance
        let mut all: Vec<&Spec> = extra.iter().collect();
        all.extend(specs(kind));
        self.read_attrs(e, kind, extra, all)
    }

    /// The attributes of an element that takes `specs`, read and checked.
    fn read_attrs(
        &mut self,
        e: &JSXElement,
        kind: Option<Kind>,
        extra: &[Spec],
        specs: Vec<&Spec>,
    ) -> (Option<String>, Props) {
        let mut id = None;
        let mut props = Props::default();
        // the element's id first, so every other finding can name it
        for a in &e.opening_element.attributes {
            if let JSXAttributeItem::Attribute(a) = a
                && attr_name(a) == "id"
            {
                match &a.value {
                    Some(JSXAttributeValue::StringLiteral(s))
                        if !s.value.as_str().unwrap_or("").is_empty() =>
                    {
                        id = s.value.as_str().map(str::to_owned)
                    }
                    _ => self.error(
                        "bad-id",
                        "an id is a non-empty string: id=\"card\"",
                        a.span,
                        None,
                        Some("id"),
                        None,
                    ),
                }
            }
        }
        let tag = tag_name(e);
        if id.is_none() {
            let mut d = self.diag(
                Severity::Error,
                "missing-id",
                format!(
                    "<{tag}> has no id; every element needs one, so edits and keyframes can find it"
                ),
                e.opening_element.span,
            );
            d.suggestion = Some(format!("add id=\"{}\"", tag.to_lowercase()));
            self.out.diagnostics.push(d);
        }
        let el = id.clone().unwrap_or_else(|| tag.clone());
        for a in &e.opening_element.attributes {
            let a = match a {
                JSXAttributeItem::Attribute(a) => a,
                JSXAttributeItem::SpreadAttribute(s) => {
                    self.error(
                        "not-literal",
                        "a spread is not allowed: write each attribute",
                        s.span,
                        Some(&el),
                        None,
                        None,
                    );
                    continue;
                }
            };
            let name = attr_name(a);
            // a path operation's inputs are references, read by the element itself (`inputs`)
            if name == "id"
                || (kind == Some(Kind::Null)
                    && (name == "controls"
                        || extra.iter().any(|s| s.ty == Type::Points && s.name == name)))
                || (name == "in" && self.filter_instance)
                || (name == "map" && kind == Some(Kind::Displace))
                || (name == "of" && matches!(kind, Some(Kind::Instances | Kind::Units)))
                || (name == "from" && kind == Some(Kind::Emitter))
                || (name == "path" && kind == Some(Kind::Text))
                || (name == "in"
                    && kind.is_some_and(|k| {
                        takes_in(k)
                            || matches!(
                                k,
                                Kind::Blur
                                    | Kind::Glow
                                    | Kind::Shadow
                                    | Kind::Grade
                                    | Kind::Shader
                                    | Kind::Displace
                            )
                    }))
            {
                continue;
            }
            // a step's picture, read by `reads`
            if kind == Some(Kind::Shader)
                && is_uniform(&name)
                && (Self::step_ref(a).is_some() || Self::picture_file(a).is_some())
            {
                continue;
            }
            // a shader's uniform: a colour when written as one (or as a colour parameter), else a number
            let uniform = (kind == Some(Kind::Shader) && is_uniform(&name)).then(|| {
                // a string, a colour parameter, or a choice (`c ? a : b`, `t => …`) between them
                fn colour_like(c: &Compiler, x: &Expression) -> bool {
                    match unparen(x) {
                        Expression::ArrayExpression(a)=>a.elements.first().and_then(|it|it.as_expression()).is_some_and(|it| matches!(unparen(it),Expression::ObjectExpression(o) if o.properties.iter().any(|p|matches!(p,ObjectPropertyKind::ObjectProperty(k) if key_name(&k.key)=="value" && matches!(unparen(&k.value),Expression::StringLiteral(_)))))) ,
                        Expression::StringLiteral(_) => true,
                        Expression::Identifier(i) => c
                            .scope
                            .iter()
                            .any(|d| d.name == i.name.as_str() && d.ty == Type::Color),
                        Expression::ConditionalExpression(k) => {
                            colour_like(c, &k.consequent) && colour_like(c, &k.alternate)
                        }
                        Expression::ArrowFunctionExpression(f) => {
                            f.body.as_expression().is_some_and(|b| {
                                matches!(unparen(b), Expression::ConditionalExpression(_))
                                    && colour_like(c, b)
                            })
                        }
                        _ => false,
                    }
                }
                let colour = match &a.value {
                    Some(JSXAttributeValue::StringLiteral(_)) => true,
                    Some(JSXAttributeValue::ExpressionContainer(c)) => c
                        .expression
                        .as_expression()
                        .is_some_and(|x| colour_like(self, x)),
                    _ => false,
                };
                Spec {
                    gradient: false,
                    geometric: false,
                    words: false,
                    name: intern(&name),
                    ty: if colour { Type::Color } else { Type::Number },
                    keys: true,
                    range: None,
                }
            });
            // a page's parameter (`param:<name>`, docs/decisions/html-pages.md): a colour when written as one, a
            // string when written as other text, else a number
            let page_param = (kind == Some(Kind::Html)
                && name.strip_prefix("param:").is_some_and(|n| {
                    n.chars()
                        .next()
                        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_' || c == '$')
                        && n.chars()
                            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$')
                }))
            .then(|| {
                let text = |t: &str| {
                    if looks_like_colour(t) {
                        Type::Color
                    } else {
                        Type::String
                    }
                };
                let ty =
                    match &a.value {
                        Some(JSXAttributeValue::StringLiteral(l)) => {
                            text(l.value.as_str().unwrap_or(""))
                        }
                        Some(JSXAttributeValue::ExpressionContainer(c)) => {
                            match c.expression.as_expression().map(unparen) {
                                Some(Expression::StringLiteral(l)) => {
                                    text(l.value.as_str().unwrap_or(""))
                                }
                                Some(Expression::TemplateLiteral(_)) => Type::String,
                                Some(Expression::ArrayExpression(arr))
                                    if arr.elements.iter().any(|e| {
                                        e.as_expression().is_some_and(|x| match unparen(x) {
                                            Expression::ObjectExpression(o) => {
                                                o.properties.iter().any(|p| {
                                                    p.as_property().is_some_and(|p| {
                                                        key_name(&p.key) == "value"
                                                            && matches!(
                                                                unparen(&p.value),
                                                                Expression::StringLiteral(_)
                                                            )
                                                    })
                                                })
                                            }
                                            _ => false,
                                        })
                                    }) =>
                                {
                                    Type::Color
                                }
                                Some(Expression::Identifier(i))
                                    if self.scope.iter().any(|d| {
                                        d.name == i.name.as_str() && d.ty == Type::Color
                                    }) =>
                                {
                                    Type::Color
                                }
                                Some(Expression::Identifier(i))
                                    if self.scope.iter().any(|d| {
                                        d.name == i.name.as_str() && d.ty == Type::String
                                    }) =>
                                {
                                    Type::String
                                }
                                _ => Type::Number,
                            }
                        }
                        _ => Type::Number,
                    };
                Spec {
                    gradient: false,
                    geometric: false,
                    words: false,
                    name: intern(&name),
                    ty,
                    keys: ty != Type::String,
                    range: None,
                }
            });
            let Some(spec) = specs
                .iter()
                .copied()
                .find(|s| s.name == name)
                .or(uniform.as_ref())
                .or(page_param.as_ref())
            else {
                let names: Vec<&str> = specs.iter().map(|s| s.name).collect();
                let suggestion = (name == "focus" && names.contains(&"focusDistance"))
                    .then(|| "a camera focuses `focusDistance` px ahead of its eye (After Effects' Focus Distance); to follow an element, use `focusOn={ref(\"id\")}`".to_owned())
                    .or_else(|| closest(&name, &names).map(|n| format!("did you mean `{n}`?")))
                    .or_else(|| Some(format!("<{tag}> takes {}", names.join(", "))));
                self.error(
                    "unknown-prop",
                    &format!("<{tag}> has no `{name}`"),
                    a.name.span(),
                    Some(&el),
                    Some(&name),
                    suggestion,
                );
                continue;
            };
            // the layer switches are a layer's, or any element's drawn on the clock: never a layer's node's
            let param = extra.iter().any(|s| s.name == name);
            if matches!(name.as_str(), "matte" | "matteMode")
                && !param
                && let Some(layer) = self.layer.clone()
            {
                self.error(
                    "matte-on-node",
                    &format!("a layer's node has no matte: `{name}` goes on its layer `{layer}`"),
                    a.name.span(),
                    Some(&el),
                    Some(&name),
                    Some(format!("write `{name}` on <Layer> `{layer}`")),
                );
                continue;
            }
            if SWITCHES.contains(&name.as_str())
                && !param
                && let Some(layer) = self.layer.clone()
            {
                self.error(
                    "switch-on-node",
                    &format!(
                        "a layer's node has no switches: `{name}` goes on its layer `{layer}`"
                    ),
                    a.name.span(),
                    Some(&el),
                    Some(&name),
                    Some(format!("write `{name}` on <Layer> `{layer}`")),
                );
                continue;
            }
            // what has a time of its own is a layer: a node is drawn in its layer's time
            if matches!(name.as_str(), "start" | "duration")
                && !param
                && kind.is_some_and(timed_kind)
                && let Some(layer) = self.layer.clone()
            {
                self.error(
                    "time-on-node",
                    &format!(
                        "a layer's node has no time of its own: `{name}` goes on its layer `{layer}`"
                    ),
                    a.name.span(),
                    Some(&el),
                    Some(&name),
                    Some(format!("write `{name}` on <Layer> `{layer}`")),
                );
                continue;
            }
            if name == "label"
                && !param
                && let Some(JSXAttributeValue::StringLiteral(v)) = &a.value
                && !LABELS.contains(&v.value.as_str().unwrap_or(""))
            {
                self.error(
                    "switch-value",
                    &format!("`label` is a label colour: {}", LABELS.join(", ")),
                    a.span,
                    Some(&el),
                    Some(&name),
                    None,
                );
                continue;
            }
            let path = format!("{el}/{name}");
            // a shader's vector: `uOrigin={[x, y]}`, each number its own value under the name and its place
            if uniform.is_some()
                && let Some(JSXAttributeValue::ExpressionContainer(c)) = &a.value
                && let Some(Expression::ArrayExpression(arr)) =
                    c.expression.as_expression().map(unparen)
                && (2..=4).contains(&arr.elements.len())
                && arr.elements.iter().all(|e| {
                    e.as_expression()
                        .is_some_and(|x| !matches!(unparen(x), Expression::ObjectExpression(_)))
                })
            {
                for (n, e) in arr.elements.iter().enumerate() {
                    let part = Spec {
                        gradient: false,
                        geometric: false,
                        words: false,
                        name: intern(&format!("{name}{VECTOR_SEP}{n}")),
                        ty: Type::Number,
                        keys: true,
                        range: None,
                    };
                    let x = unparen(e.as_expression().unwrap());
                    if let Some(param) = self.expr(x, &part, &el, &format!("{path}/{n}")) {
                        props.insert(part.name, param);
                    }
                }
                continue;
            }
            let param = match &a.value {
                None if spec.ty == Type::Bool => Some(Param::Fixed(Value::Bool(true))),
                None => {
                    self.error(
                        "missing-value",
                        &format!("`{name}` needs a value"),
                        a.span,
                        Some(&el),
                        Some(&name),
                        None,
                    );
                    None
                }
                Some(JSXAttributeValue::StringLiteral(s)) => self.literal_at(
                    s.value.as_str().unwrap_or(""),
                    s.span,
                    spec,
                    &el,
                    &path,
                    true,
                ),
                Some(JSXAttributeValue::ExpressionContainer(c)) => {
                    match c.expression.as_expression() {
                        Some(x) => self.expr(unparen(x), spec, &el, &path),
                        None => {
                            self.error(
                                "missing-value",
                                &format!("`{name}` is empty"),
                                c.span,
                                Some(&el),
                                Some(&name),
                                None,
                            );
                            None
                        }
                    }
                }
                Some(other) => {
                    self.error(
                        "not-literal",
                        &format!("`{name}` takes a literal, not an element"),
                        other.span(),
                        Some(&el),
                        Some(&name),
                        None,
                    );
                    None
                }
            };
            if let Some(param) = param {
                props.insert(spec.name, param);
            }
        }
        if kind == Some(Kind::Camera)
            && props.contains_key("focusOn")
            && props.contains_key("focusDistance")
        {
            self.error(
                "camera-focus-conflict",
                "choose either focusOn or focusDistance on a Camera",
                e.opening_element.span,
                id.as_deref(),
                Some("focusOn"),
                None,
            );
        }
        if kind == Some(Kind::Camera) && props.contains_key("follow") {
            for (other, why) in [
                (
                    "parent",
                    "a Camera that follows a layer is carried by it already; remove parent, or follow the layer parent named",
                ),
                (
                    "orient",
                    "a Camera that follows a layer cannot also turn along its own path; remove orient, or aim it with target",
                ),
            ] {
                if props.contains_key(other) {
                    self.error(
                        "camera-follow-conflict",
                        why,
                        e.opening_element.span,
                        id.as_deref(),
                        Some("follow"),
                        None,
                    );
                }
            }
        }
        if kind == Some(Kind::Camera)
            && props.contains_key("followSpring")
            && !props.contains_key("follow")
        {
            let mut d = self.diag(
                Severity::Warning,
                "follow-spring-unused",
                "followSpring springs only a Camera that follows a layer: add follow={ref(\"id\")}, or remove it".into(),
                e.opening_element.span,
            );
            d.element = id.clone();
            d.param = Some("followSpring".into());
            self.out.diagnostics.push(d);
        }
        if kind == Some(Kind::Camera)
            && props.contains_key("orient")
            && props.contains_key("target")
        {
            self.error("camera-orient-target", "a Camera cannot follow its path and aim at a target together; remove target for orient=\"path\", or remove orient to aim at the target", e.opening_element.span, id.as_deref(), Some("orient"), None);
        }
        if kind != Some(Kind::Text)
            && let Some(Param::Fixed(Value::Share(_))) = props.get("anchorX")
        {
            self.error(
                "wrong-type",
                "`anchorX` as a share of the width, such as \"50%\", is for a <Text>; elsewhere it is px from the left edge",
                attr_span(e, "anchorX").unwrap_or(e.opening_element.span),
                id.as_deref(),
                Some("anchorX"),
                None,
            );
        }
        if matches!(kind, Some(Kind::Row | Kind::Column))
            && let Some(anchor) = ["anchorX", "anchorY"]
                .into_iter()
                .find(|k| props.contains_key(*k))
            && let Some(origin) = ["originX", "originY"]
                .into_iter()
                .find(|k| props.contains_key(*k))
        {
            self.error(
                "anchor-and-origin",
                &format!("choose pixel anchors or proportional origins for this layout, found both `{anchor}` and `{origin}`"),
                attr_span(e, anchor).unwrap_or(e.opening_element.span),
                id.as_deref(),
                Some(anchor),
                Some("remove anchorX and anchorY, or remove originX and originY".into()),
            );
        }
        // A camera or configuration source on the colour space transform reads the file's own codes; such a preset on
        // the same layer would decode them first, and the transform would decode linear light a second time.
        if matches!(kind, Some(Kind::Image | Kind::Video))
            && let Some(source) = words(props.get("cstSource"))
                .into_iter()
                .find(|w| decodes_codes(w))
            && let Some(preset) = words(props.get("logPreset"))
                .into_iter()
                .find(|w| decodes_codes(w))
            && !matches!(
                props.get("logEnabled"),
                Some(Param::Fixed(Value::Bool(false)))
            )
        {
            self.error(
                "cst-double-decode",
                &format!("cstSource \"{source}\" decodes the file's own codes, and logPreset \"{preset}\" has already decoded them: the transform would decode linear light a second time"),
                attr_span(e, "cstSource").unwrap_or(e.opening_element.span),
                id.as_deref(),
                Some("cstSource"),
                Some("set cstSource=\"working\" to start from the preset's decoding, or logPreset=\"inherit\" with logEnabled={false} to let the transform decode".into()),
            );
        }
        // a position and its own x or y would say two things about one place
        if let Some(Param::Path(m)) = props.get("position") {
            let sides: &[&str] = if m.dims == 3 {
                &["x", "y", "z"]
            } else {
                &["x", "y"]
            };
            for &side in sides {
                if props.contains_key(side) {
                    let span = e.opening_element.attributes.iter().find_map(|a| match a {
                        JSXAttributeItem::Attribute(a) if attr_name(a) == side => Some(a.span),
                        _ => None,
                    });
                    let el = id.clone().unwrap_or_default();
                    self.error(
                        "position-and-xy",
                        &format!("`{side}` and `position` both place this element; a position moving along a path holds {}", if sides.len() == 3 { "x, y and z" } else { "x and y" }),
                        span.unwrap_or(e.opening_element.span),
                        Some(&el),
                        Some(side),
                        Some(format!("remove `{side}`, or key it inside `position` as value: [{}]", sides.join(", "))),
                    );
                }
            }
        }
        // where a reference to a sibling is written, for what `settle` finds wrong with it
        self.check_motion(&props, e.opening_element.span, id.as_deref());
        for name in ["parent", "focusOn", "follow", "motionPath", "matte"] {
            if let Some(Param::Fixed(Value::Str(_))) = props.get(name) {
                let span = e.opening_element.attributes.iter().find_map(|a| match a {
                    JSXAttributeItem::Attribute(a) if attr_name(a) == name => Some(a.span),
                    _ => None,
                });
                let el = id.clone().unwrap_or_default();
                self.reference_spans.insert(
                    format!("{el}/{name}"),
                    span.unwrap_or(e.opening_element.span),
                );
            }
        }
        (id, props)
    }

    fn gradient(
        &mut self,
        v: &str,
        span: Span,
        spec: &Spec,
        el: &str,
    ) -> Option<crate::paint::Gradient> {
        // Validate tokens now, resolve them in the theme being drawn at sampling time.
        let mut ok = true;
        let plain = with_tokens(v, |name| {
            ok &= self.color_token(name, span, spec, el).is_some();
            "#000".into()
        });
        if !ok {
            return None;
        }
        crate::paint::Gradient::parse(&plain).map_err(|e| {
            self.error("bad-gradient", &format!("`{v}`: {e}"), span, Some(el), Some(spec.name), Some("as CSS writes one: linear-gradient(135deg, #b0bff4, #4e5f99 80%) or radial-gradient(circle at 30% 20%, white, transparent 70%)".into()));
        }).ok()
    }

    /// A string value inside an expression or a file's const: see `string_at`.
    fn string(&mut self, v: &str, span: Span, spec: &Spec, el: &str, path: &str) -> Option<Param> {
        self.string_at(v, span, spec, el, path, false)
    }

    /// A string attribute: a string, a colour, a shape or an alignment, or a number written as a string (lint fixes
    /// `"12px"` and `"12"` to `{12}` written as an attribute, `12` inside an expression or a file's const).
    fn string_at(
        &mut self,
        v: &str,
        span: Span,
        spec: &Spec,
        el: &str,
        path: &str,
        attribute: bool,
    ) -> Option<Param> {
        // the project's own colours as their values
        let own = (spec.ty == Type::Color).then(|| self.own_css(v)).flatten();
        let v = own.as_deref().unwrap_or(v);
        match spec.ty {
            // an element followed is a measure now (docs/decisions/camera.md, point 4a)
            Type::Number | Type::Motion if spec.name == "target" && v.trim().starts_with('@') => {
                let id = v.trim().trim_start_matches('@');
                self.error("bad-target", &format!("`target` is a point, as {{[x, y, z]}}; to follow \"{id}\", key it to `positionOf(\"{id}\")`"), span, Some(el), Some("target"), None);
                None
            }
            // a focal length on 36 mm film, turned into px by the composition's width once it is known (`settle`)
            Type::Number if spec.name == "lens" && v.trim().ends_with("mm") => {
                match v.trim().trim_end_matches("mm").trim().parse::<f64>() {
                    Ok(mm) if mm > 0.0 && mm <= 2000.0 => {
                        Some(Param::Fixed(Value::Str(format!("{mm}mm"))))
                    }
                    _ => {
                        self.error("bad-lens", &format!("`lens` \"{v}\": a focal length is written as \"50mm\" (above 0 to 2000 mm), or as px, {{1600}}"), span, Some(el), Some("lens"), None);
                        None
                    }
                }
            }
            Type::Number if spec.name == "pathOffset" && v.trim().ends_with("px") => {
                match v.trim().strip_suffix("px")?.trim().parse::<f64>() {
                    Ok(px) if px.is_finite() => Some(Param::Fixed(Value::Pixels(px))),
                    _ => {
                        self.type_error(span, spec, el, v);
                        None
                    }
                }
            }
            // a point of the text's own box, whatever its words measure (`Node::anchor_along_x`)
            Type::Number if spec.name == "anchorX" && v.trim().ends_with('%') => {
                match v.trim().strip_suffix('%')?.trim().parse::<f64>() {
                    Ok(share) if share.is_finite() => {
                        Some(Param::Fixed(Value::Share(share / 100.0)))
                    }
                    _ => {
                        self.type_error(span, spec, el, v);
                        None
                    }
                }
            }
            Type::Number => {
                // A Trim's start is a keyed fraction, as distinct from a layer's fixed start.
                if !spec.keys
                    && matches!(spec.name, "start" | "duration")
                    && let Some(n) = frame_seconds(v, self.rate)
                {
                    return Some(self.fixed_number(n, span, spec, el, path));
                }
                match string_number(v) {
                    Some(n) => {
                        let text = if attribute {
                            format!("{{{}}}", fmt_num(n))
                        } else {
                            fmt_num(n)
                        };
                        let mut d = self.diag(
                            Severity::Warning,
                            "number-as-string",
                            format!("`{}` is a number: wrote {text} for \"{v}\"", spec.name),
                            span,
                        );
                        d.element = Some(el.into());
                        d.param = Some(spec.name.into());
                        d.fix = Some(Splice {
                            start: span.start,
                            end: span.end,
                            text: text.clone(),
                        });
                        self.fix(d.fix.clone().unwrap());
                        self.out.diagnostics.push(d);
                        Some(self.fixed_number(n, span, spec, el, path))
                    }
                    None => {
                        self.type_error(span, spec, el, &format!("\"{v}\""));
                        None
                    }
                }
            }
            Type::Bool
            | Type::Layout
            | Type::Reference
            | Type::MotionPath
            | Type::Dash
            | Type::Marks
            | Type::Transition => {
                self.type_error(span, spec, el, &format!("\"{v}\""));
                None
            }
            Type::BoxShadow => match crate::paint::BoxShadow::parse(v) {
                Ok(list) => Some(Param::Fixed(Value::BoxShadow(list.into()))),
                Err(reason) => {
                    self.error(
                        "bad-box-shadow",
                        reason,
                        span,
                        Some(el),
                        Some(spec.name),
                        Some("boxShadow=\"0 8px 16px #0003, inset 0 1px 2px #fff\"".into()),
                    );
                    None
                }
            },
            Type::Color if spec.gradient && crate::paint::Gradient::is_gradient(v) => {
                self.gradient(v, span, spec, el)?;
                Some(Param::Fixed(Value::Str(v.to_owned())))
            }
            Type::Color if light_dark(v).is_some() => {
                let (a, b) = light_dark(v).unwrap();
                let ok = [a, b].iter().all(|c| {
                    if spec.gradient && crate::paint::Gradient::is_gradient(c) {
                        self.gradient(c, span, spec, el).is_some()
                    } else if tokens::reference(c).is_some() {
                        self.color_token(c, span, spec, el).is_some()
                    } else {
                        crate::color(c).is_some() || ::color::parse_color(c).is_ok()
                    }
                });
                if !ok {
                    self.error(
                        "bad-color",
                        &format!("`{v}`: light-dark takes two colours or colour tokens"),
                        span,
                        Some(el),
                        Some(spec.name),
                        None,
                    );
                }
                ok.then(|| Param::Fixed(Value::Str(v.trim().to_owned())))
            }
            Type::Color if tokens::reference(v).is_some() => self
                .color_token(v, span, spec, el)
                .map(|_| Param::Fixed(Value::Str(v.trim().to_owned()))),
            Type::Color
                if crate::color(v).is_none()
                    && ::color::parse_color(v.trim()).is_err()
                    && v != "none" =>
            {
                self.error("bad-color", &format!("`{v}` is not a colour"), span, Some(el), Some(spec.name), Some("a CSS colour: #b0bff4, rgb(176 191 244), oklch(…), or a name such as white".into()));
                None
            }
            Type::Spring => match self.motion(v) {
                Some(Ease::Spring { k, z }) => Some(Param::Fixed(Value::Spring { k, z })),
                _ => {
                    self.error(
                        "unknown-ease",
                        &format!("there is no spring token \"{v}\""),
                        span,
                        Some(el),
                        Some(spec.name),
                        Some("{ bounce: 0.2, duration: 0.6 } or \"{md.sys.motion.spring.expressive.spatial.default}\"".into()),
                    );
                    None
                }
            },
            Type::Curve => match self.motion(v).or_else(|| Ease::named(v)) {
                Some(Ease::Linear | Ease::Curve(_) | Ease::CubicBezier(_)) => {
                    let tokens = self.own_tokens();
                    let own = tokens.ease(v).and_then(|(_, written)| written);
                    Some(Param::Fixed(Value::Str(own.unwrap_or(v).to_owned())))
                }
                _ => {
                    let suggestion = closest(v, &["linear", "in", "out", "inOut"])
                        .map(|n| format!("did you mean \"{n}\"?"))
                        .or_else(|| Some("linear, in, out, inOut, a curve such as \"out(3)\", cubic-bezier(x1, y1, x2, y2) or an easing token".into()));
                    self.error(
                        "bad-value",
                        &format!("{} is a curve from 0 to 1, not \"{v}\"", spec.name),
                        span,
                        Some(el),
                        Some(spec.name),
                        suggestion,
                    );
                    None
                }
            },
            Type::PathData => match BezPath::from_svg(v) {
                Ok(p) => Some(Param::Fixed(Value::Path(Arc::new(p), path_key(v)))),
                Err(e) => {
                    self.error(
                        "bad-path",
                        &format!("`{}` is not SVG path data: {e}", spec.name),
                        span,
                        Some(el),
                        Some(spec.name),
                        Some("write it as an SVG <path d>: M 0 0 L 100 0 C 120 0 … Z".into()),
                    );
                    None
                }
            },
            Type::ColourSpace => {
                if CST_SPACES.contains(&v)
                    || v.strip_prefix("ocio:")
                        .is_some_and(|n| !n.trim().is_empty())
                {
                    return Some(Param::Fixed(Value::Str(v.to_owned())));
                }
                let suggestion = closest(v, CST_SPACES).map(|n| format!("did you mean \"{n}\"?"));
                self.error(
                    "bad-value",
                    &format!(
                        "{} is working, a camera Log space or ocio:<a space of the project's configuration>, not \"{v}\"",
                        spec.name
                    ),
                    span,
                    Some(el),
                    Some(spec.name),
                    suggestion,
                );
                None
            }
            Type::FillRule
            | Type::LineCap
            | Type::TrimBy
            | Type::LineJoin
            | Type::Blend
            | Type::BlendSpace
            | Type::Mask
            | Type::Fit
            | Type::LogPreset
            | Type::Pitch
            | Type::Split
            | Type::Order
            | Type::Orient
            | Type::On
            | Type::Velocity
            | Type::Theme
            | Type::Seed
            | Type::Variant
            | Type::NoiseKind
            | Type::NoiseColor => {
                let (names, what): (&[&str], _) = match spec.ty {
                    Type::FillRule => (&["nonzero", "evenodd"], "fillRule is nonzero or evenodd"),
                    Type::LineCap => (
                        &["butt", "round", "square"],
                        "lineCap is butt, round or square",
                    ),
                    Type::TrimBy => (&["length", "parameter"], "trimBy is length or parameter"),
                    Type::LineJoin => (
                        &["miter", "round", "bevel"],
                        "lineJoin is miter, round or bevel",
                    ),
                    Type::BlendSpace => {
                        (&["linear", "srgb"], "composition blend is linear or srgb")
                    }
                    Type::Blend => (
                        BLENDS,
                        "blend is normal, multiply, screen, add, overlay, softLight, difference, exclusion, darken, lighten, colorDodge, colorBurn, hardLight, subtract, divide, hue, saturation, color or luminosity",
                    ),
                    Type::Theme => (&["light", "dark"], "theme is light or dark"),
                    Type::Seed => (
                        &tokens::SEEDS,
                        "seed is classic-blue, forest-green, mist-purple or warm-amber",
                    ),
                    Type::Variant => (
                        &tokens::VARIANTS,
                        "variant is tonal-spot, vibrant, expressive or fidelity",
                    ),
                    Type::Mask => (MASKS, "mask is alpha, luma or inverse"),
                    Type::Split => (SPLITS, "split is chars, words, auto or lines"),
                    Type::Order => (ORDERS, "staggerFrom is start, end, center, edges or random"),
                    Type::Orient => (&["path"], "orient is path"),
                    Type::LogPreset => (
                        LOG_PRESETS,
                        "logPreset is inherit, a camera colour interpretation id or ocio: and a space of the project's colour configuration",
                    ),
                    Type::Pitch => (PITCHES, "pitch is keep or shift"),
                    Type::Velocity => (&["velocity"], "align is velocity"),
                    Type::On => (&["area", "edge"], "on is area or edge"),
                    Type::NoiseKind => (noise::KINDS, "type is fractal, turbulent, cells or grain"),
                    Type::NoiseColor => (noise::COLORS, "color is mono or rgb"),
                    _ => (FITS, "fit is cover, contain, fill, none or scale-down"),
                };
                // a space of the project's colour configuration, which only the engine reading the project can
                // check (docs/decisions/colour.md#input-space)
                let config_space = spec.ty == Type::LogPreset
                    && v.strip_prefix("ocio:")
                        .is_some_and(|n| !n.trim().is_empty());
                if names.contains(&v) || config_space {
                    return Some(Param::Fixed(Value::Str(v.to_owned())));
                }
                let suggestion = closest(v, names).map(|n| format!("did you mean \"{n}\"?"));
                self.error(
                    "bad-value",
                    &format!("{what}, not \"{v}\""),
                    span,
                    Some(el),
                    Some(spec.name),
                    suggestion,
                );
                None
            }
            Type::Align if !ALIGNS.contains(&v) => {
                let suggestion = closest(v, ALIGNS).map(|n| format!("did you mean \"{n}\"?"));
                self.error(
                    "bad-value",
                    &format!("align is left, center or right, not \"{v}\""),
                    span,
                    Some(el),
                    Some(spec.name),
                    suggestion,
                );
                None
            }
            _ => Some(Param::Fixed(Value::Str(v.to_owned()))),
        }
    }

    /// Words a person reads, noted as written and answered in the language compiled in.
    fn words(&mut self, source: &str, path: &str) -> String {
        if source.trim().is_empty() {
            return source.to_owned();
        }
        let mut project = self.project.borrow_mut();
        let said = project
            .messages
            .get(source)
            .filter(|t| !t.is_empty())
            .cloned();
        let words = Words {
            source: source.to_owned(),
            path: path.to_owned(),
            file: self.file.clone(),
            missing: project.lang.is_some() && said.is_none(),
        };
        if project.noted.insert(words.clone()) {
            project.words.push(words);
        }
        said.unwrap_or_else(|| source.to_owned())
    }

    /// `words` of a value of this type: a string, or each item of a list.
    fn words_in(&mut self, text: &str, ty: Type, path: &str) -> String {
        if ty != Type::List {
            return self.words(text, path);
        }
        let items: Vec<String> = text
            .split(LIST_SEP)
            .map(|item| self.words(item, path).replace(LIST_SEP, " "))
            .collect();
        items.join(&LIST_SEP.to_string())
    }

    /// A string written in the source: its words translated when a person reads them. `attribute`: see `string_at`.
    fn literal_at(
        &mut self,
        v: &str,
        span: Span,
        spec: &Spec,
        el: &str,
        path: &str,
        attribute: bool,
    ) -> Option<Param> {
        if spec.words {
            let said = self.words(v, path);
            return self.string_at(&said, span, spec, el, path, attribute);
        }
        self.string_at(v, span, spec, el, path, attribute)
    }

    /// A string written inside an expression or a file's const: see `literal_at`.
    fn literal(&mut self, v: &str, span: Span, spec: &Spec, el: &str, path: &str) -> Option<Param> {
        self.literal_at(v, span, spec, el, path, false)
    }

    fn own_tokens(&self) -> std::rc::Rc<OwnTokens> {
        self.project.borrow().tokens.clone()
    }

    /// A colour, or a gradient, with the project's own tokens in it as their values; None when it names none.
    fn own_css(&self, css: &str) -> Option<String> {
        css.contains('{')
            .then(|| self.own_tokens().css(css, light_dark(css)))?
    }

    /// An ease or a spring named by a token: the project's own first.
    fn motion(&self, name: &str) -> Option<Ease> {
        let own = self.own_tokens().ease(name).map(|(e, _)| e);
        own.or_else(|| Ease::token(name))
    }

    /// Every token an ease can name, or a spring alone: what a misspelt one is told to pick from.
    fn motions(&self, springs: bool) -> Vec<String> {
        let kit = Ease::TOKENS
            .iter()
            .filter(|t| !springs || t.contains(".spring."))
            .map(|t| t.to_string());
        kit.chain(self.own_tokens().eases(springs)).collect()
    }

    /// A colour token (`"{md.sys.color.primary}"`), checked: Some(its name) when it is one of M3 Expressive's colours.
    fn color_token<'s>(
        &mut self,
        v: &'s str,
        span: Span,
        spec: &Spec,
        el: &str,
    ) -> Option<&'s str> {
        let name = tokens::reference(v)?;
        if tokens::color(name, Scheme::default(), Theme::Light).is_some() {
            return Some(name);
        }
        let own = self.own_tokens();
        let kit = tokens::names().map(|n| -> &str { n });
        let names: Vec<&str> = kit.chain(own.colors()).collect();
        let hint = closest(name, &names)
            .map(|n| format!("did you mean \"{{{n}}}\"?"))
            .unwrap_or_else(|| "a colour token such as \"{md.sys.color.primary}\"".into());
        self.error(
            "unknown-token",
            &format!("`{v}` is not a colour token"),
            span,
            Some(el),
            Some(spec.name),
            Some(hint),
        );
        None
    }

    fn type_error(&mut self, span: Span, spec: &Spec, el: &str, got: &str) {
        let mut d = self.diag(
            Severity::Error,
            "wrong-type",
            format!("`{}` is a {}, not {got}", spec.name, type_name(spec.ty)),
            span,
        );
        d.element = Some(el.into());
        d.param = Some(spec.name.into());
        d.expected = Some(type_name(spec.ty).into());
        self.out.diagnostics.push(d);
    }

    fn check_range(&mut self, n: f64, span: Span, spec: &Spec, el: &str) {
        if let Some((lo, hi)) = spec.range
            && !(lo..=hi).contains(&n)
        {
            if hi == f64::MAX {
                let expected = if lo == f64::MIN {
                    "a finite number".to_owned()
                } else {
                    format!("a finite number of at least {}", fmt_num(lo))
                };
                self.error(
                    "out-of-range",
                    &format!("`{}` must be {expected}", spec.name),
                    span,
                    Some(el),
                    Some(spec.name),
                    None,
                );
                return;
            }
            let mut d = self.diag(
                Severity::Error,
                "out-of-range",
                format!(
                    "`{}` is {} here; it goes from {} to {}",
                    spec.name,
                    fmt_num(n),
                    fmt_num(lo),
                    fmt_num(hi)
                ),
                span,
            );
            d.element = Some(el.into());
            d.param = Some(spec.name.into());
            d.expected = Some(format!("{}..{}", fmt_num(lo), fmt_num(hi)));
            self.out.diagnostics.push(d);
        }
    }

    /// A fix lint applies, once per place: a value read by several elements (a layer's missing child, a file's
    /// shared const) is found once by each, and two splices of one place would write it twice.
    fn fix(&mut self, f: Splice) {
        if !self
            .fixes
            .iter()
            .any(|x| x.start < f.end.max(f.start + 1) && f.start < x.end.max(x.start + 1))
        {
            self.fixes.push(f);
        }
    }

    fn fixed_number(&mut self, n: f64, span: Span, spec: &Spec, el: &str, path: &str) -> Param {
        self.check_range(n, span, spec, el);
        self.record_literal(span, path.into());
        Param::Fixed(Value::Num(n))
    }

    fn expr(&mut self, x: &Expression, spec: &Spec, el: &str, path: &str) -> Option<Param> {
        // looked for inside out: a parameter or a local name (a component's `const`, a `map`'s index) of the same
        // name hides the file's const
        if let Expression::Identifier(name) = x
            && !self.scope.iter().any(|d| d.name == name.name.as_str())
            && !self.locals.iter().any(|(n, _)| n == name.name.as_str())
            && let Some(&shared) = self.shared.get(name.name.as_str())
        {
            return match shared {
                Ok((start, end)) => self.shared_value(start, end, spec, el, path),
                Err(why) => {
                    let n = name.name.as_str();
                    self.error(
                        "shared-form",
                        &format!("`{n}` {why}, so elements cannot share it"),
                        x.span(),
                        Some(el),
                        Some(spec.name),
                        Some(format!(
                            "declare it alone and without a type: `const {n} = …;`"
                        )),
                    );
                    None
                }
            };
        }
        if spec.ty == Type::Attractor {
            let value = particle_forces::attractor(x);
            if value.is_none() {
                self.error(
                    "bad-attractor",
                    "Give attractor exactly x, y and strength as finite numbers",
                    x.span(),
                    Some(el),
                    Some(spec.name),
                    Some("attractor={{ x: 240, y: -60, strength: 100 }}".into()),
                );
            }
            return value.map(Param::Fixed);
        }
        if spec.ty == Type::Taper {
            return match read_taper(x) {
                Ok(taper) => Some(Param::Fixed(Value::Taper(Arc::new(taper)))),
                Err((span, message)) => {
                    self.error(
                        "bad-taper",
                        &message,
                        span,
                        Some(el),
                        Some(spec.name),
                        Some("taper={{ startLength: 25, startWidth: 0 }}".into()),
                    );
                    None
                }
            };
        }
        if spec.ty == Type::Transition {
            return self.transition(x, spec, el, path);
        }
        if spec.ty == Type::Spring {
            return match self.spring(unparen(x), el, spec, path)? {
                Ease::Spring { k, z } => Some(Param::Fixed(Value::Spring { k, z })),
                _ => None,
            };
        }
        if let Expression::CallExpression(call) = x
            && let Some((id, attr)) = controls::read(call)
            && self.on_control_clock()
            && let Some((ty, param)) = self.typed.get(id).and_then(|r| r.get(attr))
            && (*ty == spec.ty
                || (*ty == Type::String
                    && matches!(
                        spec.ty,
                        Type::Fit | Type::LogPreset | Type::ColourSpace | Type::Align | Type::Blend
                    )))
            && (spec.keys || matches!(param, Param::Fixed(_)))
        {
            if let Param::Fixed(Value::Str(v)) = param
                && spec.ty != Type::Color
            {
                return self.string(&v.clone(), x.span(), spec, el, path);
            }
            return Some(param.clone());
        }
        // a token that is a number, as the whole value
        if let Expression::CallExpression(call) = x
            && spec.ty == Type::Number
            && matches!(&call.callee, Expression::Identifier(f) if f.name == "token")
        {
            let Expr::Num(n) = self.token(call, spec, el)? else {
                return None;
            };
            self.check_range(n, x.span(), spec, el);
            return Some(Param::Fixed(Value::Num(n)));
        }
        if let Some(n) = number(x) {
            if spec.ty != Type::Number {
                self.type_error(x.span(), spec, el, &format!("the number {}", fmt_num(n)));
                return None;
            }
            return Some(self.fixed_number(n, x.span(), spec, el, path));
        }
        match x {
            Expression::StringLiteral(s) => {
                self.literal(s.value.as_str().unwrap_or(""), s.span, spec, el, path)
            }
            // a colour picked over time: `t => (t < 1 ? "#fff" : accent)`
            Expression::ArrowFunctionExpression(f)
                if spec.ty == Type::Color
                    && f.params.items.len() == 1
                    && matches!(&f.params.items[0].pattern, BindingPattern::BindingIdentifier(b) if b.name == "t")
                    && matches!(
                        f.body.as_expression().map(unparen),
                        Some(Expression::ConditionalExpression(_))
                    ) =>
            {
                self.expr(unparen(f.body.as_expression()?), spec, el, path)
            }
            // a font picked each frame, copy or unit: `(t, p) => pick(rand(p.i) * 3, "Serif", "Mono", "Black")`
            Expression::ArrowFunctionExpression(f)
                if spec.ty == Type::String && spec.name == "font" =>
            {
                let params = &f.params.items;
                let named = |k: usize, n: &str| matches!(&params[k].pattern, BindingPattern::BindingIdentifier(b) if b.name == n);
                let ok = f.params.rest.is_none()
                    && match params.len() {
                        1 => named(0, "t"),
                        2 => named(0, "t") && (named(1, "p") || named(1, "i")),
                        _ => false,
                    };
                let Some(body) = f.body.as_expression().filter(|_| ok) else {
                    self.error(
                        "bad-expression",
                        "`font` takes `t => …` or `(t, p) => …` picking a font: `pick(k, \"A\", \"B\", …)` (the k-th, from 0) or `c ? \"A\" : \"B\"`",
                        f.params.span,
                        Some(el),
                        Some(spec.name),
                        None,
                    );
                    return None;
                };
                let was = std::mem::replace(&mut self.per, params.len() == 2 && named(1, "p"));
                let mut words = vec![];
                let index = self.pick_expr(unparen(body), spec, el, &mut words);
                self.per = was;
                let index = index?;
                self.out.editable.push(Editable {
                    path: path.into(),
                    start: f.span.start,
                    end: f.span.end,
                    computed: true,
                });
                Some(Param::Pick(Arc::new((Program::new(&index), words))))
            }
            // a colour worked out: `t => hsl(t * 90, 0.8, 0.6)`, `(t, p) => mix(a, b, p.u)`
            Expression::ArrowFunctionExpression(f) if spec.ty == Type::Color => {
                let params = &f.params.items;
                let named = |k: usize, n: &str| matches!(&params[k].pattern, BindingPattern::BindingIdentifier(b) if b.name == n);
                let ok = f.params.rest.is_none()
                    && match params.len() {
                        1 => named(0, "t"),
                        2 => named(0, "t") && (named(1, "p") || named(1, "i")),
                        _ => false,
                    };
                let Some(body) = f.body.as_expression().filter(|_| ok) else {
                    self.error(
                        "bad-expression",
                        &format!(
                            "`{}` takes `t => …` or `(t, p) => …` giving a colour: a colour or token, `hsl(h, s, l)`, `oklch(l, c, h)`, `rgb(r, g, b)` (each with an alpha last if wanted), `mix(a, b, k)` or `c ? a : b`",
                            spec.name
                        ),
                        f.params.span,
                        Some(el),
                        Some(spec.name),
                        Some("t => mix(\"#f06\", \"#0af\", t)".into()),
                    );
                    return None;
                };
                let was = std::mem::replace(&mut self.per, params.len() == 2 && named(1, "p"));
                let before = self.out.editable.len();
                let c = self.color_expr(unparen(body), spec, el, path);
                self.per = was;
                self.out.editable.truncate(before);
                let c = c?;
                self.out.editable.push(Editable {
                    path: path.into(),
                    start: f.span.start,
                    end: f.span.end,
                    computed: true,
                });
                Some(match c {
                    ColorExpr::Of(p) => p,
                    c => Param::ColorFn(Arc::new(c)),
                })
            }
            // one of two colours, by a condition
            Expression::ConditionalExpression(c) if spec.ty == Type::Color => {
                let test = Program::new(&self.lower(unparen(&c.test), spec, el)?);
                let before = self.out.editable.len();
                let a = self.expr(unparen(&c.consequent), spec, el, path);
                let b = self.expr(unparen(&c.alternate), spec, el, path);
                self.out.editable.truncate(before);
                let (a, b) = (a?, b?);
                self.out.editable.push(Editable {
                    path: path.into(),
                    start: c.span.start,
                    end: c.span.end,
                    computed: true,
                });
                Some(Param::ColorIf(Arc::new((test, a, b))))
            }
            // path data with numbers worked out in it
            Expression::TemplateLiteral(tl)
                if spec.ty == Type::PathData && !tl.expressions.is_empty() =>
            {
                let parts: Vec<String> = tl
                    .quasis
                    .iter()
                    .map(|q| {
                        q.value
                            .cooked
                            .as_ref()
                            .and_then(|c| c.as_str())
                            .map_or_else(|| q.value.raw.to_string(), str::to_owned)
                    })
                    .collect();
                let mut values = vec![];
                for e in &tl.expressions {
                    values.push(Program::new(&self.lower(unparen(e), spec, el)?));
                }
                // the text around the numbers must read as path data with any numbers in their places
                let probe: String = parts.join("0");
                if let Err(e) = BezPath::from_svg(&probe) {
                    self.error(
                        "bad-path",
                        &format!(
                            "`{}` is not SVG path data with numbers put in it: {e}",
                            spec.name
                        ),
                        tl.span,
                        Some(el),
                        Some(spec.name),
                        Some("d={`M ${ax} ${ay} Q ${cx} ${cy} ${bx} ${by}`}".into()),
                    );
                    return None;
                }
                self.out.editable.push(Editable {
                    path: path.into(),
                    start: tl.span.start,
                    end: tl.span.end,
                    computed: true,
                });
                Some(Param::PathOf(Arc::new(PathOf { parts, values })))
            }
            // a long string over lines, as a shader's source: a template with nothing put in it
            Expression::TemplateLiteral(tl)
                if tl.expressions.is_empty() && tl.quasis.len() == 1 =>
            {
                let q = &tl.quasis[0];
                let text = q
                    .value
                    .cooked
                    .as_ref()
                    .and_then(|c| c.as_str())
                    .map_or_else(|| q.value.raw.to_string(), str::to_owned);
                self.literal(&text, tl.span, spec, el, path)
            }
            Expression::CallExpression(c)
                if matches!(spec.ty, Type::Layout | Type::Reference | Type::MotionPath)
                    || (spec.ty == Type::String && spec.name == "parent") =>
            {
                let Some((target, span)) = Self::one_ref(x) else {
                    self.type_error(c.span, spec, el, "a call other than ref with a literal id");
                    return None;
                };
                if target.is_empty() || target.contains('/') {
                    self.type_error(c.span, spec, el, "an empty or qualified id");
                    return None;
                }
                // The composition graph writes parent={ref("rig")}. Resolve it with
                // the same sibling and cycle checks as the literal parent="rig".
                if matches!(spec.ty, Type::Reference | Type::MotionPath)
                    || (spec.name == "parent" && spec.ty == Type::String)
                {
                    return Some(Param::Fixed(Value::Str(target)));
                }
                self.measures.push(Measured {
                    el: el.to_owned(),
                    param: spec.name,
                    id: Arc::from(target.as_str()),
                    depth: false,
                    layout: true,
                    span,
                });
                Some(Param::Expr(Program::new(&Expr::Size(Arc::from(target), 0))))
            }
            Expression::BooleanLiteral(b) if spec.ty == Type::Bool => {
                Some(Param::Fixed(Value::Bool(b.value)))
            }
            Expression::ArrayExpression(arr)
                if spec.keys
                    && matches!(
                        spec.ty,
                        Type::Bool
                            | Type::String
                            | Type::Align
                            | Type::Fit
                            | Type::LogPreset
                            | Type::ColourSpace
                            | Type::Blend
                    ) =>
            {
                self.step_keys(arr, spec, el, path)
            }
            Expression::ArrayExpression(arr)
                if spec.ty == Type::Color && spec.name != "background" =>
            {
                self.color_keys(arr, spec, el, path)
            }
            Expression::ArrayExpression(arr) if spec.ty == Type::PathData => {
                self.outline_keys(arr, spec, el, path)
            }
            Expression::ArrayExpression(arr) if spec.ty == Type::Marks => {
                self.text_marks(arr, el, path)
            }
            Expression::ArrayExpression(arr) if spec.ty == Type::List => self
                .list(arr, el)
                .map(|l| l.join(&LIST_SEP.to_string()))
                .map(|l| {
                    if spec.words {
                        self.words_in(&l, Type::List, path)
                    } else {
                        l
                    }
                })
                .map(|l| Param::Fixed(Value::Str(l))),
            // a still point: one key, nothing to travel
            Expression::ArrayExpression(arr)
                if spec.ty == Type::Motion
                    && arr
                        .elements
                        .iter()
                        .all(|e| e.as_expression().map(unparen).and_then(number).is_some()) =>
            {
                match self.point(x, path) {
                    Some((p, dims)) => Some(Param::Path(Arc::new(Motion {
                        keys: vec![PathKey::new(0.0, p, Ease::Linear)],
                        dims,
                    }))),
                    None => {
                        self.type_error(arr.span, spec, el, "a list of that many numbers");
                        None
                    }
                }
            }
            Expression::ArrayExpression(arr) if spec.ty == Type::Motion => {
                self.keys(arr, spec, el, path)
            }
            Expression::ArrayExpression(arr) if spec.ty == Type::Dash => {
                let lengths: Option<Vec<_>> = arr
                    .elements
                    .iter()
                    .map(|e| {
                        e.as_expression()
                            .and_then(number)
                            .filter(|n| n.is_finite() && *n >= 0.0)
                    })
                    .collect();
                let Some(mut lengths) = lengths else {
                    self.type_error(arr.span, spec, el, "an invalid dash pattern");
                    return None;
                };
                // CSS repeats an odd list twice. A zero cycle is a solid stroke, never a dash iterator.
                if lengths.len() % 2 == 1 {
                    lengths.extend_from_within(..);
                }
                let period = lengths.iter().sum::<f64>();
                if !period.is_finite() {
                    self.error(
                        "bad-value",
                        "the dash period must be finite",
                        arr.span,
                        Some(el),
                        Some(spec.name),
                        None,
                    );
                    return None;
                }
                if period == 0.0 {
                    lengths.clear();
                }
                Some(Param::Fixed(Value::Dash(lengths.into())))
            }
            Expression::ArrayExpression(arr) if spec.ty == Type::Points => {
                let mut out = vec![];
                for e in &arr.elements {
                    let xs: Option<Vec<f64>> = match e.as_expression().map(unparen) {
                        Some(Expression::ArrayExpression(q)) => q
                            .elements
                            .iter()
                            .map(|v| v.as_expression().and_then(number))
                            .collect(),
                        _ => None,
                    };
                    match xs.as_deref() {
                        Some([x, y]) => out.push([*x, *y, 0.0]),
                        Some([x, y, z]) => out.push([*x, *y, *z]),
                        _ => {
                            self.error(
                                "bad-points",
                                &format!("`{}` takes points of two or three numbers", spec.name),
                                arr.span,
                                Some(el),
                                Some(spec.name),
                                Some("points={[[0, 0], [100, 40, -200]]}".into()),
                            );
                            return None;
                        }
                    }
                }
                Some(Param::Fixed(Value::Points(Arc::new(out))))
            }
            Expression::ArrayExpression(arr) => {
                if !spec.keys {
                    self.error(
                        "not-keyframeable",
                        &format!("`{}` cannot be keyframed", spec.name),
                        arr.span,
                        Some(el),
                        Some(spec.name),
                        Some("give it one value".into()),
                    );
                    return None;
                }
                self.keys(arr, spec, el, path)
            }
            Expression::ObjectExpression(o) if spec.ty == Type::Number && spec.keys => {
                self.keyed(o, spec, el, path)
            }
            Expression::ArrowFunctionExpression(f) if spec.ty == Type::Number && spec.keys => {
                self.arrow(f, spec, el, path)
            }
            // inside a component, a value may name a parameter
            Expression::Identifier(id)
                if spec.ty != Type::Number
                    && self.scope.iter().any(|d| d.name == id.name.as_str()) =>
            {
                let k = self
                    .scope
                    .iter()
                    .rposition(|d| d.name == id.name.as_str())
                    .unwrap();
                let d = &self.scope[k];
                // a string parameter may be SVG path data (`d={mark}`), checked when an instance gives it
                if d.ty != spec.ty
                    && !(spec.ty == Type::String && d.ty == Type::Color)
                    && !(spec.ty == Type::PathData && d.ty == Type::String)
                    // a list's item may be a colour: `{swatches.map((c, i) => <Rect fill={c} />)}`
                    && !(spec.ty == Type::Color && d.ty == Type::String)
                {
                    self.type_error(
                        id.span,
                        spec,
                        el,
                        &format!("the {} parameter `{}`", type_name(d.ty), d.name),
                    );
                    return None;
                }
                if matches!(d.ty, Type::Bool | Type::Layout) {
                    return Some(Param::Expr(Program::new(&Expr::Arg(k))));
                }
                Some(Param::Arg(k))
            }
            Expression::Identifier(_)
            | Expression::BinaryExpression(_)
            | Expression::LogicalExpression(_)
            | Expression::ConditionalExpression(_)
            | Expression::UnaryExpression(_)
            | Expression::CallExpression(_)
            | Expression::StaticMemberExpression(_)
                if !self.scope.is_empty() && spec.ty == Type::Number =>
            {
                if !spec.keys {
                    self.error(
                        "not-keyframeable",
                        &format!(
                            "`{}` takes a fixed number; it cannot follow a parameter",
                            spec.name
                        ),
                        x.span(),
                        Some(el),
                        Some(spec.name),
                        None,
                    );
                    return None;
                }
                let program = Program::new(&self.lower(x, spec, el)?);
                self.out.editable.push(Editable {
                    path: path.into(),
                    start: x.span().start,
                    end: x.span().end,
                    computed: true,
                });
                Some(Param::Expr(program))
            }
            _ => {
                let what = match x {
                    Expression::Identifier(_) => "a variable",
                    Expression::CallExpression(_) => "a call",
                    Expression::TemplateLiteral(_) => "a template string",
                    Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_) => {
                        "a function (only keyframeable numbers take `t => …`)"
                    }
                    _ => "a computed value",
                };
                self.error(
                    "not-literal",
                    &format!("`{}` must be written as a literal, not {what}", spec.name),
                    x.span(),
                    Some(el),
                    Some(spec.name),
                    Some("write the value itself, or move the computation into a Code layer and keyframe its declared parameter".into()),
                );
                None
            }
        }
    }

    /// A value a file's `const` writes, read where it is written: parsed again from the source over the same offsets, so
    /// its spans (errors, and the keys and literals an editor writes back) are the definition's own.
    fn shared_value(
        &mut self,
        start: u32,
        end: u32,
        spec: &Spec,
        el: &str,
        path: &str,
    ) -> Option<Param> {
        let mut text = " ".repeat(start as usize);
        text.push_str(&self.src[start as usize..end as usize]);
        let alloc = Allocator::default();
        let x = oxc_parser::Parser::new(&alloc, &text, SourceType::tsx())
            .parse_expression()
            .ok()?;
        self.expr(unparen(&x), spec, el, path)
    }

    /// A picked word's body: the index of the word it picks, its words added to `words` as they are found.
    fn pick_expr(
        &mut self,
        x: &Expression,
        spec: &Spec,
        el: &str,
        words: &mut Vec<String>,
    ) -> Option<Expr> {
        match x {
            Expression::StringLiteral(s) => {
                words.push(s.value.as_str().unwrap_or("").to_owned());
                Some(Expr::Num((words.len() - 1) as f64))
            }
            Expression::ConditionalExpression(c) => {
                let test = self.lower(unparen(&c.test), spec, el)?;
                let a = self.pick_expr(unparen(&c.consequent), spec, el, words)?;
                let b = self.pick_expr(unparen(&c.alternate), spec, el, words)?;
                Some(Expr::Cond(Box::new(test), Box::new(a), Box::new(b)))
            }
            Expression::CallExpression(call)
                if matches!(&call.callee, Expression::Identifier(f) if f.name == "pick")
                    && call.arguments.len() >= 2 =>
            {
                let k = self.lower(unparen(call.arguments[0].as_expression()?), spec, el)?;
                let first = words.len();
                for a in &call.arguments[1..] {
                    match a.as_expression().map(unparen) {
                        Some(Expression::StringLiteral(s)) => {
                            words.push(s.value.as_str().unwrap_or("").to_owned())
                        }
                        _ => {
                            self.error(
                                "bad-expression",
                                "`pick(k, …)` picks among words written as they are: `pick(k, \"Serif\", \"Mono\")`",
                                a.span(),
                                Some(el),
                                Some(spec.name),
                                None,
                            );
                            return None;
                        }
                    }
                }
                let n = (words.len() - first) as f64;
                // the k-th of its words, from 0, k clamped into them
                Some(Expr::Bin(
                    Op::Add,
                    Box::new(Expr::Num(first as f64)),
                    Box::new(Expr::Call(
                        Func::Clamp,
                        vec![
                            Expr::Call(Func::Floor, vec![k]),
                            Expr::Num(0.0),
                            Expr::Num(n - 1.0),
                        ],
                    )),
                ))
            }
            _ => {
                self.error(
                    "bad-expression",
                    "a picked font is a word written as it is, `pick(k, \"A\", \"B\", …)` or `c ? \"A\" : \"B\"`",
                    x.span(),
                    Some(el),
                    Some(spec.name),
                    None,
                );
                None
            }
        }
    }

    /// A colour expression's body: what it is built from, each number compiled as any expression is.
    fn color_expr(
        &mut self,
        x: &Expression,
        spec: &Spec,
        el: &str,
        path: &str,
    ) -> Option<ColorExpr> {
        let num = |me: &mut Self, a: &oxc_ast::ast::Argument| -> Option<Program> {
            let e = a.as_expression()?;
            Some(Program::new(&me.lower(unparen(e), spec, el)?))
        };
        match x {
            Expression::CallExpression(call) if matches!(&call.callee, Expression::Identifier(f) if matches!(f.name.as_str(), "hsl" | "oklch" | "rgb")) =>
            {
                let Expression::Identifier(f) = &call.callee else {
                    unreachable!()
                };
                if !(3..=4).contains(&call.arguments.len()) {
                    self.error(
                        "bad-expression",
                        &format!("`{}` takes three numbers and an alpha if wanted", f.name),
                        call.span,
                        Some(el),
                        Some(spec.name),
                        None,
                    );
                    return None;
                }
                let mut ps = Vec::with_capacity(4);
                for a in &call.arguments {
                    ps.push(num(self, a)?);
                }
                if ps.len() == 3 {
                    ps.push(Program::new(&Expr::Num(1.0)));
                }
                let ps: [Program; 4] = ps.try_into().ok()?;
                Some(match f.name.as_str() {
                    "hsl" => ColorExpr::Hsl(ps),
                    "oklch" => ColorExpr::Oklch(ps),
                    _ => ColorExpr::Rgb(ps),
                })
            }
            Expression::CallExpression(call) if matches!(&call.callee, Expression::Identifier(f) if f.name == "mix") =>
            {
                if call.arguments.len() != 3 {
                    self.error(
                        "bad-expression",
                        "`mix(a, b, k)` takes two colours and how far from the first to the second",
                        call.span,
                        Some(el),
                        Some(spec.name),
                        None,
                    );
                    return None;
                }
                let a =
                    self.color_expr(unparen(call.arguments[0].as_expression()?), spec, el, path)?;
                let b =
                    self.color_expr(unparen(call.arguments[1].as_expression()?), spec, el, path)?;
                let k = num(self, &call.arguments[2])?;
                Some(ColorExpr::Mix(Box::new(a), Box::new(b), k))
            }
            Expression::ConditionalExpression(c) => {
                let test = Program::new(&self.lower(unparen(&c.test), spec, el)?);
                let a = self.color_expr(unparen(&c.consequent), spec, el, path)?;
                let b = self.color_expr(unparen(&c.alternate), spec, el, path)?;
                Some(ColorExpr::If(test, Box::new(a), Box::new(b)))
            }
            _ => self.expr(x, spec, el, path).map(ColorExpr::Of),
        }
    }

    /// `t => expr`, with one parameter named `t` and an expression body
    fn arrow(
        &mut self,
        f: &ArrowFunctionExpression,
        spec: &Spec,
        el: &str,
        path: &str,
    ) -> Option<Param> {
        let params = &f.params.items;
        let named = |k: usize, n: &str| matches!(&params[k].pattern, BindingPattern::BindingIdentifier(b) if b.name == n);
        let unit = spec.name.starts_with("unit");
        // under keyframes, `value` comes first: (value, t) or (value, t, i)
        let keyed = self.own.is_some();
        let lead = keyed as usize;
        let ok = (!keyed || (!params.is_empty() && named(0, "value")))
            && match params.len() - lead.min(params.len()) {
                1 => named(lead, "t"),
                2 => {
                    named(lead, "t")
                        && (named(lead + 1, "i")
                            || named(lead + 1, "p")
                            || (unit && named(lead + 1, "u")))
                }
                3 => unit && named(lead, "t") && named(lead + 1, "u") && named(lead + 2, "units"),
                _ => false,
            };
        if !ok || f.params.rest.is_some() {
            self.error(
                "bad-expression",
                &format!(
                    "`{}` takes {}`t => …` (`t` in seconds), or `(t, p) => …` once per copy or unit (`p.i` its index, `p.n` how many, `p.u` 0 to 1 along them), or `(t, i) => …` inside `<Repeat>`{}",
                    spec.name,
                    if keyed { "`value` first, then " } else { "" },
                    if unit {
                        ", or `(t, u, units) => …` (`u` the unit's index, `units` how many)"
                    } else {
                        ""
                    }
                ),
                f.params.span,
                Some(el),
                Some(spec.name),
                Some("t => …".into()),
            );
            return None;
        }
        if spec.ty == Type::Number && !keyed && path == format!("{el}/{}", spec.name) {
            self.reading = Some(vec![]);
        }
        let per = params.len() == lead + 2 && named(lead + 1, "p");
        let was = std::mem::replace(&mut self.per, per);
        let lowered = match f.body.as_expression() {
            Some(x) => self.lower(x, spec, el),
            None => self.block(f.body.as_function_body()?, spec, el),
        };
        self.per = was;
        let sources = self.reading.take().unwrap_or_default();
        let program = Program::new(&lowered?);
        let linked = !sources.is_empty();
        if linked {
            let element = self
                .layer
                .as_ref()
                .map_or_else(|| el.to_owned(), |layer| format!("{layer}/{el}"));
            self.out.bindings.push(ControlBinding {
                sources,
                element,
                attr: spec.name,
                program: program.clone(),
            });
        }
        if !linked && !program.uses_t && !program.uses_i && !program.uses_arg && !program.uses_u {
            let mut d = self.diag(
                Severity::Warning,
                "constant-expression",
                format!(
                    "`{}` does not use `t`, so it is the same at every time; write the number",
                    spec.name
                ),
                f.span,
            );
            d.element = Some(el.into());
            d.param = Some(spec.name.into());
            d.suggestion = Some(fmt_num(program.run(0.0, 0.0)));
            self.out.diagnostics.push(d);
        }
        self.out.editable.push(Editable {
            path: path.into(),
            start: f.span.start,
            end: f.span.end,
            computed: linked || program.uses_t || program.uses_i || program.uses_arg,
        });
        Some(Param::Expr(program))
    }

    /// `{ const k = …; const m = …; return …; }`: each name stands for what it computes (no reassignment), in order
    fn block(&mut self, body: &FunctionBody, spec: &Spec, el: &str) -> Option<Expr> {
        let shape = "a block takes `const` names, then one `return`: `{ const k = clamp(t / 0.4, 0, 1); return k * k; }`";
        let before = self.locals.len();
        let mut out = None;
        let mut ok = true;
        for (n, st) in body.statements.iter().enumerate() {
            let last = n + 1 == body.statements.len();
            match st {
                Statement::VariableDeclaration(v)
                    if v.kind == VariableDeclarationKind::Const && !last =>
                {
                    for d in &v.declarations {
                        let (BindingPattern::BindingIdentifier(name), Some(init)) =
                            (&d.id, &d.init)
                        else {
                            self.error(
                                "bad-expression",
                                shape,
                                d.span,
                                Some(el),
                                Some(spec.name),
                                None,
                            );
                            ok = false;
                            continue;
                        };
                        let taken = ["t", "i", "u", "units", "PI", "duration", "start", "value"]
                            .contains(&name.name.as_str())
                            || self.scope.iter().any(|p| p.name == name.name.as_str());
                        if taken {
                            self.error(
                                "bad-expression",
                                &format!(
                                    "`{}` is already a name here; give the `const` another",
                                    name.name
                                ),
                                name.span,
                                Some(el),
                                Some(spec.name),
                                None,
                            );
                            ok = false;
                            continue;
                        }
                        match self.lower(init, spec, el) {
                            Some(e) => self.locals.push((name.name.to_string(), e)),
                            None => ok = false,
                        }
                    }
                }
                Statement::ReturnStatement(r) if last => match &r.argument {
                    Some(a) => out = self.lower(a, spec, el),
                    None => {
                        self.error(
                            "bad-expression",
                            shape,
                            r.span,
                            Some(el),
                            Some(spec.name),
                            None,
                        );
                    }
                },
                other => {
                    self.error(
                        "bad-expression",
                        shape,
                        other.span(),
                        Some(el),
                        Some(spec.name),
                        None,
                    );
                    ok = false;
                }
            }
        }
        if body.statements.is_empty() {
            self.error(
                "bad-expression",
                shape,
                body.span,
                Some(el),
                Some(spec.name),
                None,
            );
        }
        self.locals.truncate(before);
        out.filter(|_| ok)
    }

    /// `wiggle(freq, amp, seed?)`: noise `freq` times a second, `amp` either way; without a seed, one from the element
    /// and the parameter, so two wiggles differ and each is the same every run
    fn wiggle(&mut self, c: &CallExpression, spec: &Spec, el: &str) -> Option<Expr> {
        if !(2..=3).contains(&c.arguments.len()) {
            self.error(
                "bad-expression",
                &format!(
                    "`wiggle` takes 2 or 3 arguments (freq, amp, seed), not {}",
                    c.arguments.len()
                ),
                c.span,
                Some(el),
                Some(spec.name),
                None,
            );
            return None;
        }
        let mut args = vec![];
        for a in &c.arguments {
            args.push(a.as_expression().and_then(|a| self.lower(a, spec, el)));
        }
        let mut args = args.into_iter().collect::<Option<Vec<Expr>>>()?;
        let seed = if args.len() == 3 {
            args.pop()?
        } else {
            // FNV-1a of "element/parameter", kept to a whole number a float holds exactly
            let mut h: u64 = 0xcbf2_9ce4_8422_2325;
            for b in format!("{el}/{}", spec.name).bytes() {
                h = (h ^ b as u64).wrapping_mul(0x0100_0000_01b3);
            }
            Expr::Num((h % 1_000_000) as f64)
        };
        let amp = args.pop()?;
        let freq = args.pop()?;
        let at = Expr::Bin(Op::Mul, Box::new(Expr::T), Box::new(freq));
        Some(Expr::Bin(
            Op::Mul,
            Box::new(amp),
            Box::new(Expr::Call(Func::Noise, vec![at, seed])),
        ))
    }

    /// What an expression reads of time (`crate::eval::expr`): `valueAt(t')`, `loopOut(mode, n)`, `loopIn(mode, n)` of
    /// the value's own keyframes, and `ease(name, s)`.
    fn time_call(&mut self, name: &str, c: &CallExpression, spec: &Spec, el: &str) -> Option<Expr> {
        let bad = |me: &mut Self, msg: String, span: Span, sug: Option<String>| -> Option<Expr> {
            me.error("bad-expression", &msg, span, Some(el), Some(spec.name), sug);
            None
        };
        let args: Vec<&Expression> = c
            .arguments
            .iter()
            .filter_map(|a| a.as_expression())
            .map(unparen)
            .collect();
        if args.len() != c.arguments.len() {
            return bad(
                self,
                format!("`{name}` takes plain arguments"),
                c.span,
                None,
            );
        }
        if name == "ease" {
            if let [Expression::ArrayExpression(a), progress] = args.as_slice() {
                let mut points = [0.; 4];
                let valid = a.elements.len() == 4
                    && a.elements.iter().enumerate().all(|(i, item)| {
                        let Some(n) = item.as_expression().and_then(number) else {
                            return false;
                        };
                        points[i] = n;
                        n.is_finite() && (i % 2 == 1 || (0.0..=1.0).contains(&n))
                    });
                if !valid {
                    return bad(
                        self,
                        "ease([x1,y1,x2,y2], progress) needs four finite numbers with x in 0..1"
                            .into(),
                        c.span,
                        None,
                    );
                }
                return Some(Expr::Ease(
                    Arc::new(Ease::CubicBezier(points)),
                    Box::new(self.lower(progress, spec, el)?),
                ));
            }
            let (Some(Expression::StringLiteral(n)), Some(s), 2 | 3) =
                (args.first(), args.get(1), args.len())
            else {
                return bad(
                    self,
                    "`ease` takes a curve's name and a progress from 0 to 1, `ease(\"out(3)\", s)`, or seconds into a move and how long it takes, `ease(\"out(3)\", t - 0.2, 0.6)`"
                        .into(),
                    c.span,
                    None,
                );
            };
            let n = n.value.as_str().unwrap_or("");
            let Some(e) = self
                .motion(n)
                .or_else(|| Ease::named(n))
                .filter(|e| *e != Ease::Bezier)
            else {
                return bad(
                    self,
                    format!("`{n}` is not an ease"),
                    args[0].span(),
                    Some("a curve such as \"out(3)\", \"inOutSine\", \"outBack(1.4)\", linear, smooth, hold, or a motion token \"{md.sys.motion.spring.…}\"".into()),
                );
            };
            let mut s = self.lower(s, spec, el)?;
            // seconds into a move: a curve over its duration, a spring over the time it takes to settle (as the
            // stage's ctx.ease(ease, s, dur) moves; a spring is as long as it is)
            if let Some(d) = args.get(2) {
                let d = match e {
                    Ease::Spring { k, z } => Expr::Num(crate::eval::ease::settle_time(k, z, 1e-3)),
                    _ => self.lower(d, spec, el)?,
                };
                s = Expr::Bin(Op::Div, Box::new(s), Box::new(d));
            }
            return Some(Expr::Ease(Arc::new(e), Box::new(s)));
        }
        let Some(own) = self.own.clone() else {
            return bad(
                self,
                format!("`{name}` reads this value's own keyframes, and it has none"),
                c.span,
                Some(format!(
                    "write the keys and the expression together: {{ keys: [{{ at: 0, value: 0 }}, {{ at: 1, value: 100 }}], expr: (value, t) => {name}(…) }}"
                )),
            );
        };
        if name == "valueAt" {
            if args.len() != 1 {
                return bad(
                    self,
                    "`valueAt` takes a time: `valueAt(t - 0.2)`".into(),
                    c.span,
                    None,
                );
            }
            let at = self.lower(args[0], spec, el)?;
            return Some(Expr::KeysAt(own, Box::new(at)));
        }
        // loopOut(mode = "cycle", segments = 0)
        if args.len() > 2 {
            return bad(
                self,
                format!("`{name}` takes a mode and how many segments: `{name}(\"cycle\", 0)`"),
                c.span,
                None,
            );
        }
        let how = match args.first() {
            None => Some(Loop::Cycle),
            Some(Expression::StringLiteral(m)) => Loop::named(m.value.as_str().unwrap_or("")),
            Some(_) => None,
        };
        let Some(how) = how else {
            let sug = match args.first() {
                Some(Expression::StringLiteral(m)) => {
                    closest(m.value.as_str().unwrap_or(""), &Loop::NAMES)
                        .map(|n| format!("did you mean \"{n}\"?"))
                }
                _ => None,
            };
            return bad(
                self,
                format!("`{name}` loops as \"cycle\", \"pingpong\", \"offset\" or \"continue\""),
                args[0].span(),
                sug,
            );
        };
        let segments = match args.get(1) {
            None => Some(0),
            Some(x) => number(x)
                .filter(|n| *n >= 0.0 && n.fract() == 0.0)
                .map(|n| n as usize),
        };
        let Some(segments) = segments else {
            return bad(
                self,
                format!(
                    "`{name}`'s second argument is how many segments to loop, a whole number (0: all)"
                ),
                args[1].span(),
                None,
            );
        };
        Some(Expr::Loop(own, how, name == "loopOut", segments))
    }

    /// Numeric keys with either an expression or a shorthand for looping the whole span.
    fn keyed(&mut self, o: &ObjectExpression, spec: &Spec, el: &str, path: &str) -> Option<Param> {
        enum Playback<'a, 'b> {
            Expr(&'a ArrowFunctionExpression<'b>),
            Loop(Loop),
        }
        let shape = r#"give `keys` and exactly one of `expr: (value, t) => …`, `loop: "cycle"` or `loop: "pingpong"`"#;
        let (mut keys, mut playback) = (None, None);
        for prop in &o.properties {
            let ObjectPropertyKind::ObjectProperty(prop) = prop else {
                self.error(
                    "not-literal",
                    shape,
                    prop.span(),
                    Some(el),
                    Some(spec.name),
                    None,
                );
                return None;
            };
            match (key_name(&prop.key).as_str(), unparen(&prop.value)) {
                ("keys", Expression::ArrayExpression(a)) if keys.is_none() => keys = Some(a),
                ("expr", Expression::ArrowFunctionExpression(f)) if playback.is_none() => {
                    playback = Some(Playback::Expr(f));
                }
                ("loop", Expression::StringLiteral(mode)) if playback.is_none() => {
                    let name = mode.value.as_str().unwrap_or("");
                    let Some(how @ (Loop::Cycle | Loop::PingPong)) = Loop::named(name) else {
                        self.error(
                            "bad-expression",
                            shape,
                            mode.span,
                            Some(el),
                            Some(spec.name),
                            closest(name, &["cycle", "pingpong"])
                                .map(|n| format!("did you mean `{n}`?")),
                        );
                        return None;
                    };
                    playback = Some(Playback::Loop(how));
                }
                (other, v) => {
                    let sug = closest(other, &["keys", "expr", "loop"])
                        .filter(|n| n != other)
                        .map(|n| format!("did you mean `{n}`?"));
                    self.error(
                        "bad-expression",
                        shape,
                        v.span(),
                        Some(el),
                        Some(spec.name),
                        sug,
                    );
                    return None;
                }
            }
        }
        let (Some(keys), Some(playback)) = (keys, playback) else {
            self.error(
                "bad-expression",
                shape,
                o.span,
                Some(el),
                Some(spec.name),
                None,
            );
            return None;
        };
        let Param::Keys(keys) = self.keys(keys, spec, el, path)? else {
            return None;
        };
        let keys = Arc::new(keys);
        match playback {
            Playback::Loop(how) => Some(Param::Expr(Program::new(&Expr::Loop(keys, how, true, 0)))),
            Playback::Expr(expr) => {
                self.own = Some(keys);
                let out = self.arrow(expr, spec, el, path);
                self.own = None;
                out
            }
        }
    }

    fn lower(&mut self, x: &Expression, spec: &Spec, el: &str) -> Option<Expr> {
        let bad = |c: &mut Self, msg: &str, span: Span, sug: Option<String>| {
            c.error("bad-expression", msg, span, Some(el), Some(spec.name), sug);
            None
        };
        match x {
            Expression::NumericLiteral(n) => Some(Expr::Num(n.value)),
            Expression::ParenthesizedExpression(p) => self.lower(&p.expression, spec, el),
            Expression::Identifier(i) if self.locals.iter().any(|(n, _)| n == i.name.as_str()) => {
                self.locals
                    .iter()
                    .rev()
                    .find(|(n, _)| n == i.name.as_str())
                    .map(|(_, e)| e.clone())
            }
            Expression::Identifier(i) if i.name == "value" && self.own.is_some() => {
                Some(Expr::LocalKeys(self.own.clone()?))
            }
            Expression::Identifier(i)
                if (i.name == "duration" || i.name == "start")
                    && self.in_component
                    && self.clip.is_empty() =>
            {
                Some(Expr::Arg(if i.name == "start" {
                    ARG_START
                } else {
                    ARG_DURATION
                }))
            }
            Expression::Identifier(i) if i.name == "duration" || i.name == "start" => {
                let (start, duration) = self.clip.last().copied().unwrap_or((0.0, 5.0));
                Some(Expr::Num(if i.name == "start" { start } else { duration }))
            }
            Expression::Identifier(i) if i.name == "t" => Some(Expr::T),
            Expression::Identifier(i) if i.name == "i" => Some(Expr::I),
            Expression::Identifier(i) if i.name == "u" && spec.name.starts_with("unit") => {
                Some(Expr::U)
            }
            Expression::Identifier(i) if i.name == "units" && spec.name.starts_with("unit") => {
                Some(Expr::Units)
            }
            Expression::Identifier(i) if i.name == "PI" => Some(Expr::Num(std::f64::consts::PI)),
            Expression::Identifier(i) if self.scope.iter().any(|d| d.name == i.name.as_str()) => {
                let k = self
                    .scope
                    .iter()
                    .rposition(|d| d.name == i.name.as_str())
                    .unwrap();
                if !matches!(self.scope[k].ty, Type::Number | Type::Bool) {
                    return bad(
                        self,
                        &format!(
                            "`{}` is a {} parameter; only number parameters can be computed with",
                            i.name,
                            type_name(self.scope[k].ty)
                        ),
                        i.span,
                        None,
                    );
                }
                Some(Expr::Arg(k))
            }
            // p.i, p.n, p.u in `(t, p) => …`: the unit's (in a split text's unit look) or the copy's index, how many
            // there are, and 0 to 1 along them
            Expression::StaticMemberExpression(m)
                if self.per && matches!(&m.object, Expression::Identifier(o) if o.name == "p") =>
            {
                let unit = spec.name.starts_with("unit");
                let (i, n) = if unit {
                    (Expr::U, Expr::Units)
                } else {
                    (Expr::I, Expr::Units)
                };
                match m.property.name.as_str() {
                    "i" => Some(i),
                    "n" => Some(n),
                    f if UNIT_FIELDS.contains(&f) => Some(Expr::UnitInfo(
                        UNIT_FIELDS.iter().position(|k| *k == f).unwrap(),
                    )),
                    "u" => Some(Expr::Bin(
                        Op::Div,
                        Box::new(i),
                        Box::new(Expr::Call(
                            Func::Max,
                            vec![
                                Expr::Bin(Op::Sub, Box::new(n), Box::new(Expr::Num(1.0))),
                                Expr::Num(1.0),
                            ],
                        )),
                    )),
                    other => bad(
                        self,
                        &format!(
                            "`p` has no `{other}`: it has `i` (the index), `n` (how many) and `u` (0 to 1 along them), and in a <Units> `x`, `y`, `w`, `h`, `word`, `line`, `punct` and `cjk`, or in an <Instances> copy `x`, `y`, `age`, `life`, `vx` and `vy`"
                        ),
                        m.property.span,
                        Some("p.i".into()),
                    ),
                }
            }
            // items.length: how many items a list parameter has
            Expression::StaticMemberExpression(m)
                if m.property.name == "length"
                    && matches!(&m.object, Expression::Identifier(o) if self.scope.iter().any(|d| d.name == o.name.as_str() && d.ty == Type::List)) =>
            {
                let Expression::Identifier(o) = &m.object else {
                    unreachable!()
                };
                let k = self
                    .scope
                    .iter()
                    .rposition(|d| d.name == o.name.as_str())
                    .unwrap();
                Some(Expr::Text(TextFn::Count, k))
            }
            // positionOf("id").x: where an element is this frame
            Expression::StaticMemberExpression(m) if matches!(&m.object, Expression::CallExpression(c) if matches!(&c.callee, Expression::Identifier(f) if f.name == "positionOf")) =>
            {
                let Expression::CallExpression(c) = &m.object else {
                    unreachable!()
                };
                let id = self.measured(c, "positionOf", spec, el)?;
                let Some(f) = ["x", "y", "z"]
                    .iter()
                    .position(|k| *k == m.property.name.as_str())
                else {
                    return bad(
                        self,
                        "`positionOf(…)` has x, y and z",
                        m.property.span,
                        None,
                    );
                };
                Some(Expr::Measure(id, f))
            }
            // spanOf("line", "word").x: a run of a text's box (x, y, w, h)
            Expression::StaticMemberExpression(m) if matches!(&m.object, Expression::CallExpression(c) if matches!(&c.callee, Expression::Identifier(f) if f.name == "spanOf")) =>
            {
                let Expression::CallExpression(c) = &m.object else {
                    unreachable!()
                };
                let shape = "`spanOf` takes a text's id and a run of it: `spanOf(\"line\", \"word\").x`, `spanOf(\"line\", word)` (a string parameter) or `spanOf(\"line\", marks, i)` (item i of a list, each item before it looked for first)";
                let args: Vec<&Expression> = c
                    .arguments
                    .iter()
                    .filter_map(|a| a.as_expression().map(unparen))
                    .collect();
                let param = |c: &Self, x: &Expression, ty: Type| match x {
                    Expression::Identifier(o) => c
                        .scope
                        .iter()
                        .rposition(|d| d.name == o.name.as_str() && d.ty == ty),
                    _ => None,
                };
                let (id, run) = match args[..] {
                    [Expression::StringLiteral(id), Expression::StringLiteral(w)] => (
                        id,
                        SpanText::Found(Arc::from([self.words(
                            w.value.as_str().unwrap_or(""),
                            &format!("{el}/{}", spec.name),
                        )])),
                    ),
                    [Expression::StringLiteral(id), w]
                        if param(self, w, Type::String).is_some() =>
                    {
                        (id, SpanText::Arg(param(self, w, Type::String).unwrap()))
                    }
                    [Expression::StringLiteral(id), list, i]
                        if param(self, list, Type::List).is_some() =>
                    {
                        let k = param(self, list, Type::List).unwrap();
                        (id, SpanText::Item(k, Box::new(self.lower(i, spec, el)?)))
                    }
                    _ => return bad(self, shape, c.span, None),
                };
                let Some(f) = ["x", "y", "w", "h"]
                    .iter()
                    .position(|k| *k == m.property.name.as_str())
                else {
                    return bad(self, "`spanOf(…)` has x, y, w and h", m.property.span, None);
                };
                Some(Expr::Span(
                    Arc::from(id.value.as_str().unwrap_or("")),
                    run,
                    f,
                ))
            }
            // size("id").w: an element's laid-out size (w, h) or where its row lays it (x, y)
            Expression::StaticMemberExpression(m) if matches!(&m.object, Expression::CallExpression(c) if matches!(&c.callee, Expression::Identifier(f) if f.name == "size")) =>
            {
                let Expression::CallExpression(c) = &m.object else {
                    unreachable!()
                };
                if let [arg] = c.arguments.as_slice()
                    && let Some(Expression::Identifier(name)) = arg.as_expression().map(unparen)
                    && let Some(k) = self
                        .scope
                        .iter()
                        .rposition(|d| d.name == name.name.as_str() && d.ty == Type::Layout)
                    && let Some(f) = ["x", "y", "w", "h"]
                        .iter()
                        .position(|a| *a == m.property.name.as_str())
                {
                    return Some(Expr::LayoutArg(k, f));
                }
                let id = match c
                    .arguments
                    .first()
                    .and_then(|a| a.as_expression())
                    .map(unparen)
                {
                    Some(Expression::StringLiteral(s)) if c.arguments.len() == 1 => {
                        s.value.as_str().unwrap_or("").to_owned()
                    }
                    _ => {
                        return bad(
                            self,
                            "`size` takes an element's id, as `size(\"title\").w`",
                            c.span,
                            None,
                        );
                    }
                };
                let Some(f) = ["x", "y", "w", "h"]
                    .iter()
                    .position(|k| *k == m.property.name.as_str())
                else {
                    return bad(
                        self,
                        "`size(…)` has x, y (where its row lays it), w and h",
                        m.property.span,
                        None,
                    );
                };
                Some(Expr::Size(Arc::from(id.as_str()), f))
            }
            // keyframes inside an expression: a value that changes over time, to compute with
            Expression::ArrayExpression(arr) => {
                let before = self.out.editable.len();
                let k = self.keys(arr, spec, el, "");
                self.out.editable.truncate(before);
                match k? {
                    Param::Keys(k) => Some(Expr::LocalKeys(Arc::new(k))),
                    _ => None,
                }
            }
            Expression::StaticMemberExpression(m)
                if matches!(&m.object, Expression::Identifier(o) if o.name == "Math")
                    && m.property.name == "PI" =>
            {
                Some(Expr::Num(std::f64::consts::PI))
            }
            Expression::Identifier(i) => {
                let mut names = vec!["t", "i", "PI", "duration", "start"];
                if self.own.is_some() {
                    names.push("value");
                }
                names.extend(self.scope.iter().map(|d| d.name));
                let sug = closest(&i.name, &names).map(|s| format!("did you mean `{s}`?"));
                bad(
                    self,
                    &format!(
                        "`{}` is not known here; an expression sees `t` (seconds), `i` (the copy's index), `PI`, `start` and `duration` (its clip's), `value` (under keyframes) and a component's declared parameters",
                        i.name
                    ),
                    i.span,
                    sug,
                )
            }
            Expression::UnaryExpression(u) if u.operator == UnaryOperator::UnaryNegation => {
                Some(Expr::Neg(Box::new(self.lower(&u.argument, spec, el)?)))
            }
            Expression::UnaryExpression(u) if u.operator == UnaryOperator::UnaryPlus => {
                self.lower(&u.argument, spec, el)
            }
            Expression::LogicalExpression(b)
                if matches!(b.operator, LogicalOperator::And | LogicalOperator::Or) =>
            {
                let op = if b.operator == LogicalOperator::And {
                    Op::And
                } else {
                    Op::Or
                };
                let l = self.lower(&b.left, spec, el);
                let r = self.lower(&b.right, spec, el);
                Some(Expr::Bin(op, Box::new(l?), Box::new(r?)))
            }
            Expression::ConditionalExpression(c) => {
                let test = self.lower(&c.test, spec, el);
                let a = self.lower(&c.consequent, spec, el);
                let b = self.lower(&c.alternate, spec, el);
                Some(Expr::Cond(Box::new(test?), Box::new(a?), Box::new(b?)))
            }
            Expression::UnaryExpression(u) if u.operator == UnaryOperator::LogicalNot => {
                let a = self.lower(&u.argument, spec, el)?;
                Some(Expr::Bin(Op::Eq, Box::new(a), Box::new(Expr::Num(0.0))))
            }
            // a string parameter against a string: `side === "right"` (or !==)
            Expression::BinaryExpression(b)
                if b.operator.is_equality()
                    && matches!(
                        (unparen(&b.left), unparen(&b.right)),
                        (Expression::Identifier(_), Expression::StringLiteral(_))
                            | (Expression::StringLiteral(_), Expression::Identifier(_))
                    ) =>
            {
                let ((Expression::Identifier(a), Expression::StringLiteral(v))
                | (Expression::StringLiteral(v), Expression::Identifier(a))) =
                    (unparen(&b.left), unparen(&b.right))
                else {
                    unreachable!()
                };
                let Some(k) = self
                    .scope
                    .iter()
                    .rposition(|d| d.name == a.name.as_str() && d.ty == Type::String)
                else {
                    return bad(
                        self,
                        &format!(
                            "only a string parameter of the component is compared with a string, as `side === \"right\"`; `{}` is not one",
                            a.name
                        ),
                        b.span,
                        None,
                    );
                };
                let is = Expr::Text(TextFn::Is(Arc::from(v.value.as_str().unwrap_or(""))), k);
                Some(match b.operator {
                    BinaryOperator::StrictInequality | BinaryOperator::Inequality => {
                        Expr::Bin(Op::Eq, Box::new(is), Box::new(Expr::Num(0.0)))
                    }
                    _ => is,
                })
            }
            Expression::BinaryExpression(b) => {
                let op = match b.operator {
                    BinaryOperator::Addition => Op::Add,
                    BinaryOperator::Subtraction => Op::Sub,
                    BinaryOperator::Multiplication => Op::Mul,
                    BinaryOperator::Division => Op::Div,
                    BinaryOperator::Remainder => Op::Rem,
                    BinaryOperator::LessThan => Op::Lt,
                    BinaryOperator::LessEqualThan => Op::Le,
                    BinaryOperator::GreaterThan => Op::Gt,
                    BinaryOperator::GreaterEqualThan => Op::Ge,
                    BinaryOperator::StrictEquality | BinaryOperator::Equality => Op::Eq,
                    BinaryOperator::StrictInequality | BinaryOperator::Inequality => Op::Ne,
                    o => {
                        return bad(
                            self,
                            &format!(
                                "`{}` is not supported; use + - * / %, comparisons (< <= > >= === !==), && || ! and `c ? a : b`",
                                o.as_str()
                            ),
                            b.span,
                            None,
                        );
                    }
                };
                let l = self.lower(&b.left, spec, el);
                let r = self.lower(&b.right, spec, el);
                Some(Expr::Bin(op, Box::new(l?), Box::new(r?)))
            }
            Expression::CallExpression(c) => {
                let name = match &c.callee {
                    Expression::Identifier(i) => Some(i.name.as_str()),
                    Expression::StaticMemberExpression(m) if matches!(&m.object, Expression::Identifier(o) if o.name == "Math") => {
                        Some(m.property.name.as_str())
                    }
                    _ => None,
                };
                let Some(name) = name else {
                    return bad(
                        self,
                        "call a function by its name, such as `sin(t)`",
                        c.callee.span(),
                        None,
                    );
                };
                if name == "prop" && matches!(&c.callee, Expression::Identifier(_)) {
                    let literal = |i| match c
                        .arguments
                        .get(i)
                        .and_then(|a: &Argument| a.as_expression())
                        .map(unparen)
                    {
                        Some(Expression::StringLiteral(s)) => s.value.as_str(),
                        _ => None,
                    };
                    if c.arguments.len() == 2
                        && let Some(attr) = literal(1)
                        && let Some(id) = literal(0)
                            .map(str::to_owned)
                            .or_else(|| self.selected_element(c))
                        && self.on_control_clock()
                        && let Some(value) =
                            self.controls.get(&id).and_then(|props| props.get(attr))
                        && let Some(reads) = self.reading.as_mut()
                    {
                        reads.push(if attr == "value" {
                            id.to_owned()
                        } else {
                            format!("{id}.{attr}")
                        });
                        return Some(value.clone());
                    }
                    return bad(
                        self,
                        "prop needs an earlier top-level numeric attribute on the composition clock, without layout, retiming or a cycle",
                        c.span,
                        Some(r#"t => prop("wind", "value")"#.into()),
                    );
                }
                if name == "wiggle" {
                    return self.wiggle(c, spec, el);
                }
                if name == "sum" {
                    let list = c
                        .arguments
                        .first()
                        .and_then(|a| a.as_expression())
                        .map(unparen);
                    let f = c
                        .arguments
                        .get(1)
                        .and_then(|a| a.as_expression())
                        .map(unparen);
                    let (
                        Some(Expression::Identifier(list)),
                        Some(Expression::ArrowFunctionExpression(f)),
                        2,
                    ) = (list, f, c.arguments.len())
                    else {
                        return bad(
                            self,
                            "`sum` takes a list parameter and what each item adds: `sum(items, (item, j) => …)`",
                            c.span,
                            None,
                        );
                    };
                    let Some((k, slot)) = self.each_enter(list, f, el) else {
                        return None;
                    };
                    let body = f.body.as_expression().map(unparen);
                    let out = match body {
                        Some(b) => self.lower(b, spec, el),
                        _ => bad(
                            self,
                            "write what each item adds as an expression: `(item, j) => …`",
                            f.span,
                            None,
                        ),
                    };
                    self.each_leave();
                    return Some(Expr::Sum(k, slot, Box::new(out?), self.listed.clone()));
                }
                if matches!(name, "valueAt" | "loopOut" | "loopIn" | "ease") {
                    return self.time_call(name, c, spec, el);
                }
                if name == "token" {
                    return self.token(c, spec, el);
                }
                if name == "depthOf" {
                    let id = self.measured(c, name, spec, el)?;
                    return Some(Expr::Measure(id, 3));
                }
                if name == "positionOf" {
                    return bad(
                        self,
                        "`positionOf(\"id\")` is a point: read one of its x, y and z, as `positionOf(\"hero\").x`",
                        c.span,
                        None,
                    );
                }
                let second = c
                    .arguments
                    .get(1)
                    .and_then(|a| a.as_expression())
                    .map(unparen);
                let text = match (name, second) {
                    ("len", None) => Some(TextFn::Len),
                    ("empty", None) => Some(TextFn::Empty),
                    ("cjk", None) => Some(TextFn::Cjk),
                    ("words", None) => Some(TextFn::Words),
                    ("unitsOf", None) => Some(TextFn::Units),
                    ("num", None) => Some(TextFn::Num(0)),
                    ("num", Some(k)) => match number(k) {
                        Some(k) if k >= 0.0 && k.fract() == 0.0 => Some(TextFn::Num(k as usize)),
                        _ => {
                            return bad(
                                self,
                                "`num(s, k)` reads the k-th number in s: k is a whole number, as `num(pos, 1)`",
                                k.span(),
                                None,
                            );
                        }
                    },
                    ("has", Some(Expression::StringLiteral(v))) => {
                        Some(TextFn::Has(Arc::from(v.value.as_str().unwrap_or(""))))
                    }
                    ("has", _) => {
                        return bad(
                            self,
                            "`has(s, \"text\")` asks whether s holds a text written out",
                            c.span,
                            None,
                        );
                    }
                    _ => None,
                };
                if let Some(f) = text {
                    let arg = c
                        .arguments
                        .first()
                        .and_then(|a| a.as_expression())
                        .map(unparen);
                    let k = match arg {
                        Some(Expression::Identifier(a)) => self
                            .scope
                            .iter()
                            .rposition(|d| d.name == a.name.as_str() && d.ty == Type::String),
                        _ => None,
                    };
                    // an item of a list: `num(values[j])`
                    if let Some(Expression::ComputedMemberExpression(m)) = arg
                        && let Expression::Identifier(list) = &m.object
                        && let Some(k) = self
                            .scope
                            .iter()
                            .rposition(|d| d.name == list.name.as_str() && d.ty == Type::List)
                    {
                        let at = self.lower(&m.expression, spec, el)?;
                        return Some(Expr::TextAt(f, k, Box::new(at)));
                    }
                    return match k {
                        Some(k) => Some(Expr::Text(f, k)),
                        None => bad(
                            self,
                            &format!(
                                "`{name}` takes one string parameter of the component, as `{name}(title)`"
                            ),
                            c.span,
                            None,
                        ),
                    };
                }
                let Some(&(_, f, n)) = FUNCS.iter().find(|(k, ..)| *k == name) else {
                    let names: Vec<&str> = FUNCS.iter().map(|(k, ..)| *k).collect();
                    let sug = closest(name, &names).map(|s| format!("did you mean `{s}`?"));
                    return bad(
                        self,
                        &format!(
                            "`{name}` is not a function here; there are {}",
                            names.join(", ")
                        ),
                        c.callee.span(),
                        sug,
                    );
                };
                if c.arguments.len() != n {
                    return bad(
                        self,
                        &format!(
                            "`{name}` takes {n} argument{}, not {}",
                            if n == 1 { "" } else { "s" },
                            c.arguments.len()
                        ),
                        c.span,
                        None,
                    );
                }
                let mut args = vec![];
                let mut ok = true;
                for a in &c.arguments {
                    match a.as_expression().and_then(|a| self.lower(a, spec, el)) {
                        Some(e) => args.push(e),
                        None => ok = false,
                    }
                }
                ok.then_some(Expr::Call(f, args))
            }
            other => bad(
                self,
                "an expression may use numbers, `t`, `PI`, + - * / %, comparisons, && || !, `c ? a : b`, parentheses, the functions sin, cos, abs, min, max, floor, pow, sqrt, clamp, mix, rand, noise, wiggle, ease(name, s), `token(\"shape.corner.large\")`, `start` and `duration`, under keyframes `value`, valueAt, loopOut and loopIn, keyframes (`[{ at, value }, …]`) `size(\"id\").x` (y, w, h): where a row lays an element and how big it is, and `positionOf(\"id\").x` (y, z) and `depthOf(\"id\")`: where an element is and how far ahead of the camera",
                other.span(),
                None,
            ),
        }
    }

    /// `token("shape.corner.large")`: a token that is one number (px, seconds, a number), read when compiling.
    /// The element a measure (`depthOf`, `positionOf`) names, noted for `settle` to check once every id is known.
    fn measured(
        &mut self,
        c: &CallExpression,
        name: &str,
        spec: &Spec,
        el: &str,
    ) -> Option<Arc<str>> {
        let arg = c
            .arguments
            .first()
            .and_then(|a| a.as_expression())
            .map(unparen);
        let Some(Expression::StringLiteral(lit)) = arg.filter(|_| c.arguments.len() == 1) else {
            self.error(
                "bad-expression",
                &format!("`{name}` takes an element's id in quotes, as `{name}(\"hero\")`"),
                c.span,
                Some(el),
                Some(spec.name),
                None,
            );
            return None;
        };
        let id: Arc<str> = Arc::from(lit.value.as_str().unwrap_or(""));
        self.measures.push(Measured {
            layout: false,
            el: el.to_owned(),
            param: spec.name,
            id: id.clone(),
            depth: name == "depthOf",
            span: c.span,
        });
        Some(id)
    }

    fn token(&mut self, c: &CallExpression, spec: &Spec, el: &str) -> Option<Expr> {
        let arg = c
            .arguments
            .first()
            .and_then(|a| a.as_expression())
            .map(unparen);
        let Some(Expression::StringLiteral(lit)) = arg.filter(|_| c.arguments.len() == 1) else {
            let msg =
                "`token` takes one token's name in quotes, as `token(\"shape.corner.large\")`";
            self.error(
                "bad-expression",
                msg,
                c.span,
                Some(el),
                Some(spec.name),
                None,
            );
            return None;
        };
        let written = lit.value.as_str().unwrap_or("");
        let own = self.own_tokens();
        if let Some(v) = own.number(written).or_else(|| tokens::number(written)) {
            return Some(Expr::Num(v));
        }
        let bare = tokens::reference(written).unwrap_or(written.trim());
        let full = if bare.starts_with("md.") || own.is_color(bare) {
            bare.to_owned()
        } else {
            format!("md.sys.{bare}")
        };
        let (msg, sug) = if own.is_color(&full)
            || tokens::color(&full, Scheme::default(), Theme::Light).is_some()
        {
            (
                format!(
                    "`{bare}` is a colour, not a number; give it as a colour, as `fill=\"{{{full}}}\"`"
                ),
                None,
            )
        } else {
            let kit = tokens::number_names().map(|n| -> &str { n });
            let names: Vec<&str> = kit.chain(own.numbers()).collect();
            let sug = closest(&full, &names)
                .or_else(|| closest(bare, &names))
                .map(|s| format!("did you mean `{}`?", s.trim_start_matches("md.sys.")));
            (
                format!(
                    "`{bare}` is no token that is a number (a size in px, a duration in seconds, a number)"
                ),
                sug,
            )
        };
        self.error(
            "bad-expression",
            &msg,
            lit.span,
            Some(el),
            Some(spec.name),
            sug,
        );
        None
    }

    fn key_field<'a, 'ast>(
        &mut self,
        field: &'a ObjectPropertyKind<'ast>,
        el: &str,
        spec: &Spec,
    ) -> Option<&'a ObjectProperty<'ast>> {
        if let ObjectPropertyKind::ObjectProperty(p) = field
            && !p.key.is_computed()
        {
            return Some(p);
        }
        self.error(
            "not-literal",
            "write keyframe fields directly, without spreads or computed names",
            field.span(),
            Some(el),
            Some(spec.name),
            None,
        );
        None
    }

    fn unknown_key_field(&mut self, field: &ObjectProperty, el: &str, spec: &Spec) {
        let key = key_name(&field.key);
        let names: &[&str] = match spec.ty {
            Type::Motion => &[
                "at", "value", "ease", "spring", "in", "out", "handles", "path",
            ],
            Type::Number => &["at", "value", "ease", "spring", "in", "out", "handles"],
            Type::Color => &["at", "value", "ease", "colorSpace"],
            _ => &["at", "value", "ease"],
        };
        self.error(
            "unknown-prop",
            &format!("a keyframe has no `{key}`"),
            field.key.span(),
            Some(el),
            Some(spec.name),
            closest(&key, names).map(|n| format!("did you mean `{n}`?")),
        );
    }

    /// `[{ at: 0, value: 0 }, { at: 0.6, value: 1, ease: "out" }, { at: 2, value: 3, spring: { bounce: 0.3, duration: 0.8 } }]`
    /// `[{ at: 0, value: "#fff" }, { at: 1, value: "{md.sys.color.primary}" }]`
    fn step_keys(
        &mut self,
        arr: &ArrayExpression,
        spec: &Spec,
        el: &str,
        path: &str,
    ) -> Option<Param> {
        let mut keys = vec![];
        for item in &arr.elements {
            let (mut at, mut value) = (None, None);
            let mut ok = true;
            if let Some(Expression::ObjectExpression(obj)) = item.as_expression().map(unparen) {
                for field in &obj.properties {
                    let p = self.key_field(field, el, spec)?;
                    let v = unparen(&p.value);
                    match (key_name(&p.key).as_str(), v) {
                        ("at", _) if at.is_none() => at = time(v, self.rate),
                        ("value", Expression::BooleanLiteral(b))
                            if spec.ty == Type::Bool && value.is_none() =>
                        {
                            value = Some(Value::Bool(b.value))
                        }
                        ("value", Expression::StringLiteral(s))
                            if spec.ty != Type::Bool && value.is_none() =>
                        {
                            if let Some(Param::Fixed(x)) =
                                self.literal(s.value.as_str().unwrap_or(""), s.span, spec, el, path)
                            {
                                value = Some(x)
                            }
                        }
                        ("ease", Expression::StringLiteral(s))
                            if s.value.as_str() == Some("hold") => {}
                        ("at" | "value" | "ease", _) => ok = false,
                        _ => {
                            self.unknown_key_field(p, el, spec);
                            return None;
                        }
                    }
                }
            }
            if let (true, Some(a), Some(v)) = (ok, at, value) {
                keys.push((a, v));
            } else {
                self.error("bad-keyframe","a discrete key needs at and a value of the declared type; only hold is allowed",item.span(),Some(el),Some(spec.name),None);
                return None;
            }
        }
        keys.sort_by(|a, b| a.0.total_cmp(&b.0));
        if keys.is_empty() || keys.windows(2).any(|p| p[0].0 == p[1].0) {
            self.error(
                "bad-keyframe",
                "give at least one key and distinct times",
                arr.span,
                Some(el),
                Some(spec.name),
                None,
            );
            return None;
        }
        Some(Param::Steps(keys))
    }

    /// `d={[{ at: 0, value: "M0 0 L100 0" }, { at: 1, value: "M0 0 C40 -60 60 -60 100 0", ease: "out" }]}`: every
    /// key's outline lifted to cubics and checked to have the first key's structure (eval/outline_keys.rs).
    fn outline_keys(
        &mut self,
        arr: &ArrayExpression,
        spec: &Spec,
        el: &str,
        path: &str,
    ) -> Option<Param> {
        let mut out: Vec<OutlineKey> = vec![];
        for item in &arr.elements {
            let mut ease = Ease::Linear;
            let (mut at, mut value) = (None, None);
            let Some(Expression::ObjectExpression(o)) = item.as_expression().map(unparen) else {
                self.error(
                    "bad-keyframe",
                    "an outline keyframe is { at: 0.5, value: \"M0 0 L100 0\" }",
                    item.span(),
                    Some(el),
                    Some(spec.name),
                    None,
                );
                return None;
            };
            for prop in &o.properties {
                let prop = self.key_field(prop, el, spec)?;
                let v = unparen(&prop.value);
                match (key_name(&prop.key).as_str(), v) {
                    ("at", _) => at = time(v, self.rate),
                    ("value", Expression::StringLiteral(s)) => {
                        let d = s.value.as_str().unwrap_or("");
                        match BezPath::from_svg(d) {
                            Ok(p) => value = Some((p, d.to_string(), s.span)),
                            Err(e) => {
                                self.error(
                                    "bad-path",
                                    &format!("`{}` is not SVG path data: {e}", spec.name),
                                    s.span,
                                    Some(el),
                                    Some(spec.name),
                                    Some(
                                        "write it as an SVG <path d>: M 0 0 L 100 0 C 120 0 … Z"
                                            .into(),
                                    ),
                                );
                                return None;
                            }
                        }
                    }
                    ("ease", _) => {
                        ease = self.ease(v, el, spec, path)?;
                        if ease == Ease::Bezier {
                            self.error(
                                "bad-keyframe",
                                "an outline's key eases by a name or [x1, y1, x2, y2]; it has no handles",
                                v.span(),
                                Some(el),
                                Some(spec.name),
                                None,
                            );
                            return None;
                        }
                    }
                    ("value", _) => {
                        self.error(
                            "bad-keyframe",
                            "an outline key takes at, value (path data) and ease",
                            prop.span,
                            Some(el),
                            Some(spec.name),
                            None,
                        );
                        return None;
                    }
                    _ => {
                        self.unknown_key_field(prop, el, spec);
                        return None;
                    }
                }
            }
            let (Some(at), Some((p, raw, span))) = (at, value) else {
                self.error(
                    "bad-keyframe",
                    "an outline keyframe is { at: 0.5, value: \"M0 0 L100 0\" }",
                    item.span(),
                    Some(el),
                    Some(spec.name),
                    None,
                );
                return None;
            };
            let cubic = outline_keys::lift(&p);
            if let Some(first) = out.first() {
                let (want, got) = (
                    outline_keys::structure(&first.cubic),
                    outline_keys::structure(&cubic),
                );
                if want != got {
                    self.error(
                        "outline-keys",
                        &format!(
                            "the key at {}s has {}, the key at {}s has {}: an outline's keys move the same anchors",
                            fmt_num(at),
                            outline_keys::describe(&got),
                            fmt_num(first.at),
                            outline_keys::describe(&want)
                        ),
                        span,
                        Some(el),
                        Some(spec.name),
                        Some("give every key the same anchors, or turn one outline into another with <Morph>".into()),
                    );
                    return None;
                }
            }
            out.push(OutlineKey {
                at,
                key: path_key(&raw),
                path: Arc::new(p),
                cubic: Arc::new(cubic),
                ease,
                raw,
            });
        }
        out.sort_by(|a, b| a.at.total_cmp(&b.at));
        if out.is_empty() || out.windows(2).any(|k| k[0].at == k[1].at) {
            self.error(
                "bad-keyframe",
                "give at least one outline key and distinct times",
                arr.span,
                Some(el),
                Some(spec.name),
                None,
            );
            return None;
        }
        Some(Param::Outlines(Arc::new(out)))
    }

    /// A key whose colour is one in a light theme and another in a dark one.
    fn themed(
        &mut self,
        light: &str,
        dark: &str,
        span: Span,
        spec: &Spec,
        el: &str,
    ) -> Option<KeyColor> {
        if spec.gradient && crate::paint::Gradient::is_gradient(light) {
            self.gradient(dark, span, spec, el)?;
            let light = self.gradient(light, span, spec, el)?;
            return Some(KeyColor::Gradient(Arc::new(light)));
        }
        let one = |css: &str| match tokens::reference(css) {
            Some(name) => KeyColor::Token(name.into()),
            None => KeyColor::Rgba(crate::color(css).unwrap_or([0.0; 4])),
        };
        Some(KeyColor::Themed(Arc::new([one(light), one(dark)])))
    }

    fn color_keys(
        &mut self,
        arr: &ArrayExpression,
        spec: &Spec,
        el: &str,
        path: &str,
    ) -> Option<Param> {
        let mut out = vec![];
        for item in &arr.elements {
            let mut raw = String::new();
            let mut curve = Ease::Linear;
            let mut space = None;
            let (mut at, mut value) = (None, None);
            if let Some(Expression::ObjectExpression(o)) = item.as_expression().map(unparen) {
                for prop in &o.properties {
                    let prop = self.key_field(prop, el, spec)?;
                    let v = unparen(&prop.value);
                    match key_name(&prop.key).as_str() {
                        "at" => at = time(v, self.rate),
                        "value" => {
                            if let Expression::StringLiteral(s) = v {
                                let css = s.value.as_str().unwrap_or("");
                                let own = self.own_css(css);
                                let css = own.as_deref().unwrap_or(css);
                                raw = css.to_string();
                                if own.is_some()
                                    && let Some((light, dark)) = light_dark(css)
                                {
                                    value = Some(self.themed(light, dark, s.span, spec, el)?);
                                    continue;
                                }
                                if spec.gradient && crate::paint::Gradient::is_gradient(css) {
                                    value = Some(KeyColor::Gradient(Arc::new(
                                        self.gradient(css, s.span, spec, el)?,
                                    )));
                                    continue;
                                }
                                if tokens::reference(css).is_some() {
                                    value = self
                                        .color_token(css, s.span, spec, el)
                                        .map(|n| KeyColor::Token(n.into()));
                                    continue;
                                }
                                value = Some(KeyColor::Rgba(crate::color(css).unwrap_or([0.0; 4])));
                                if crate::color(css).is_none()
                                    && ::color::parse_color(css.trim()).is_err()
                                    && css != "none"
                                {
                                    self.error(
                                        "bad-color",
                                        &format!("`{css}` is not a colour"),
                                        s.span,
                                        Some(el),
                                        Some(spec.name),
                                        None,
                                    );
                                }
                            }
                        }
                        "colorSpace" => {
                            let name = match v {
                                Expression::StringLiteral(s) => s.value.as_str(),
                                _ => None,
                            };
                            space = match (space, name) {
                                (None, Some("oklab")) => Some(KeySpace::Oklab),
                                (None, Some("lch")) => Some(KeySpace::Lch),
                                _ => {
                                    self.error(
                                        "bad-keyframe",
                                        "a colour key takes one colorSpace, \"oklab\" or \"lch\"",
                                        v.span(),
                                        Some(el),
                                        Some(spec.name),
                                        None,
                                    );
                                    return None;
                                }
                            };
                        }
                        "ease" => {
                            curve = self.ease(v, el, spec, path)?;
                            if curve == Ease::Bezier {
                                self.error(
                                    "bad-keyframe",
                                    "use a cubic bezier array for colour",
                                    v.span(),
                                    Some(el),
                                    Some(spec.name),
                                    None,
                                );
                                return None;
                            }
                        }
                        _ => {
                            self.unknown_key_field(prop, el, spec);
                            return None;
                        }
                    }
                }
            }
            match (at, value) {
                (Some(a), Some(v)) => out.push(ColorKey {
                    at: a,
                    value: v,
                    ease: curve,
                    raw,
                    space: space.unwrap_or_default(),
                }),
                _ => {
                    self.error(
                        "bad-keyframe",
                        "a colour keyframe is { at: 0.5, value: \"#b0bff4\" }",
                        item.span(),
                        Some(el),
                        Some(spec.name),
                        None,
                    );
                    return None;
                }
            }
        }
        out.sort_by(|a, b| a.at.total_cmp(&b.at));
        if out.is_empty() || out.windows(2).any(|k| k[0].at == k[1].at) {
            self.error(
                "bad-keyframe",
                "give at least one colour key and distinct times",
                arr.span,
                Some(el),
                Some(spec.name),
                None,
            );
            return None;
        }
        for pair in out.windows(2) {
            let compatible = match (&pair[0].value, &pair[1].value) {
                (KeyColor::Gradient(a), KeyColor::Gradient(b)) => a.compatible(b),
                (KeyColor::Gradient(_), _) | (_, KeyColor::Gradient(_)) => {
                    Err("a gradient key cannot be mixed with a solid colour key")
                }
                _ => Ok(()),
            };
            if let Err(reason) = compatible {
                self.error(
                    "bad-gradient",
                    reason,
                    arr.span,
                    Some(el),
                    Some(spec.name),
                    None,
                );
                return None;
            }
        }
        Some(Param::Colors(out))
    }

    fn keys(&mut self, arr: &ArrayExpression, spec: &Spec, el: &str, path: &str) -> Option<Param> {
        let mut keys = vec![];
        // a position's keys: each one's point and spatial tangents, beside its timing in `keys`
        let motion = spec.ty == Type::Motion;
        let mut points: Vec<PathPoint> = vec![];
        let mut timing_handles = vec![];
        // how many components each point and tangent is written with: all alike
        let mut dims: Vec<(usize, Span)> = vec![];
        let mut ok = true;
        for (i, item) in arr.elements.iter().enumerate() {
            let Some(Expression::ObjectExpression(o)) = item.as_expression().map(unparen) else {
                self.error(
                    "bad-keyframe",
                    "a keyframe is an object: { at: 0.5, value: 1 }",
                    item.span(),
                    Some(el),
                    Some(spec.name),
                    None,
                );
                ok = false;
                continue;
            };
            let (mut at, mut value, mut ease) = (None, None, Ease::Linear);
            let (mut input, mut out, mut mode) = (None, None, None);
            let (mut point, mut path_in, mut path_out) = (None, None, None);
            let mut live = None;
            for prop in &o.properties {
                let prop = self.key_field(prop, el, spec)?;
                let key = key_name(&prop.key);
                let v = unparen(&prop.value);
                let kp = format!("{path}/keys/{i}/{key}");
                match key.as_str() {
                    "value" if motion => match self.point(v, &kp) {
                        Some((xyz, n)) => {
                            point = Some(xyz);
                            dims.push((n, v.span()));
                            value = Some(0.0);
                        }
                        None => {
                            self.error(
                                "not-literal",
                                "a position key's `value` is a point: [x, y] or [x, y, z]",
                                v.span(),
                                Some(el),
                                Some(spec.name),
                                None,
                            );
                            ok = false;
                        }
                    },
                    "path" if motion => {
                        let Expression::ObjectExpression(po) = v else {
                            self.error(
                                "not-literal",
                                "a key's path is its tangents: { in: [dx, dy], out: [dx, dy] }",
                                v.span(),
                                Some(el),
                                Some(spec.name),
                                None,
                            );
                            ok = false;
                            continue;
                        };
                        for pp in &po.properties {
                            let pp = self.key_field(pp, el, spec)?;
                            let side = key_name(&pp.key);
                            let pv = unparen(&pp.value);
                            match (side.as_str(), self.point(pv, &format!("{kp}/{side}"))) {
                                ("in", Some((d, n))) => {
                                    path_in = Some(d);
                                    dims.push((n, pv.span()));
                                }
                                ("out", Some((d, n))) => {
                                    path_out = Some(d);
                                    dims.push((n, pv.span()));
                                }
                                ("in" | "out", None) => {
                                    self.error("not-literal", &format!("a path's `{side}` tangent is [dx, dy] (or [dx, dy, dz]) in px from the key"), pv.span(), Some(el), Some(spec.name), None);
                                    ok = false;
                                }
                                (other, _) => {
                                    let suggestion = closest(other, &["in", "out"])
                                        .map(|n| format!("did you mean `{n}`?"));
                                    self.error(
                                        "unknown-prop",
                                        &format!("a key's path has no `{other}`"),
                                        pp.key.span(),
                                        Some(el),
                                        Some(spec.name),
                                        suggestion,
                                    );
                                    ok = false;
                                }
                            }
                        }
                    }
                    "at" | "value" => match if key == "at" && !life_curve(spec.name) {
                        time(v, self.rate)
                    } else {
                        number(v)
                    } {
                        Some(n) => {
                            self.record_literal(v.span(), kp);
                            if key == "at" {
                                if life_curve(spec.name) && !(0.0..=1.0).contains(&n) {
                                    self.error(
                                        "bad-keyframe",
                                        "a life key's `at` is age / life, from 0 to 1",
                                        v.span(),
                                        Some(el),
                                        Some(spec.name),
                                        None,
                                    );
                                    ok = false;
                                }
                                at = Some(n);
                            } else {
                                self.check_range(n, v.span(), spec, el);
                                value = Some(n);
                            }
                        }
                        // a live key: `value: depthOf("hero")` or `positionOf("hero").x`, read on each frame
                        None if key == "value"
                            && matches!(
                                v,
                                Expression::CallExpression(_)
                                    | Expression::StaticMemberExpression(_)
                            ) =>
                        {
                            match self.lower(v, spec, el) {
                                Some(Expr::Measure(id, f)) => {
                                    value = Some(0.0);
                                    live = Some(live_index(&id, f));
                                }
                                // `token("size.title")`
                                Some(Expr::Num(n)) => {
                                    self.check_range(n, v.span(), spec, el);
                                    value = Some(n);
                                }
                                Some(_) => {
                                    self.error(
                                        "bad-keyframe",
                                        "a key's `value` is a number or one measure read on each frame",
                                        v.span(),
                                        Some(el),
                                        Some(spec.name),
                                        Some("depthOf(\"hero\") or positionOf(\"hero\").x; anything more goes in an expression".into()),
                                    );
                                    ok = false;
                                }
                                None => ok = false,
                            }
                        }
                        None => {
                            self.error(
                                "not-literal",
                                if key == "at" && life_curve(spec.name) {
                                    "a life key's `at` is age / life, from 0 to 1"
                                } else if key == "at" {
                                    r#"a keyframe's `at` takes seconds or whole frames like "30f""#
                                } else {
                                    "a keyframe's `value` is a number literal"
                                },
                                v.span(),
                                Some(el),
                                Some(spec.name),
                                None,
                            );
                            ok = false;
                        }
                    },
                    "ease" => match self.ease(v, el, spec, &kp) {
                        Some(e) => ease = e,
                        None => ok = false,
                    },
                    "spring" => match self.spring(v, el, spec, &kp) {
                        Some(e) => ease = e,
                        None => ok = false,
                    },
                    "in" | "out" => match self.handle(v, el, spec, &kp, key == "out") {
                        Some(h) => {
                            if motion {
                                timing_handles.push((i, key == "out", prop.key.span()));
                            }
                            if key == "out" {
                                out = Some(h)
                            } else {
                                input = Some(h)
                            }
                        }
                        None => ok = false,
                    },
                    "handles" => match v {
                        Expression::StringLiteral(s) => match s.value.as_str().unwrap_or("") {
                            "auto" => mode = Some(HandleMode::Auto),
                            "linked" => mode = Some(HandleMode::Linked),
                            "broken" => mode = Some(HandleMode::Broken),
                            other => {
                                let suggestion = closest(other, &["auto", "linked", "broken"])
                                    .map(|n| format!("did you mean \"{n}\"?"));
                                self.error("unknown-handles", &format!("handles are \"auto\", \"linked\" or \"broken\", not \"{other}\""), s.span, Some(el), Some(spec.name), suggestion);
                                ok = false;
                            }
                        },
                        _ => {
                            self.error(
                                "not-literal",
                                "handles are a name: \"linked\"",
                                v.span(),
                                Some(el),
                                Some(spec.name),
                                None,
                            );
                            ok = false;
                        }
                    },
                    _ => {
                        self.unknown_key_field(prop, el, spec);
                        ok = false;
                    }
                }
            }
            match (at, value) {
                (Some(at), Some(value)) => {
                    let mut key = Key::new(at, value, ease);
                    key.geometric = spec.geometric;
                    // a key whose handles are written keeps them as written, unless it says they are linked
                    key.mode = mode.unwrap_or(if input.is_some() || out.is_some() {
                        HandleMode::Broken
                    } else {
                        HandleMode::Auto
                    });
                    key.input = input.unwrap_or_default();
                    key.out = out.unwrap_or_default();
                    key.live = live;
                    keys.push(key);
                    points.push((point.unwrap_or_default(), path_in, path_out));
                }
                _ => {
                    // no start read from "wherever it was": every key says where and what
                    let missing = if at.is_none() { "at" } else { "value" };
                    self.error(
                        "bad-keyframe",
                        &format!("this keyframe has no `{missing}`"),
                        o.span,
                        Some(el),
                        Some(spec.name),
                        Some("{ at: 0.5, value: 1 }".into()),
                    );
                    ok = false;
                }
            }
        }
        if keys.is_empty() && ok {
            self.error(
                "bad-keyframe",
                "an empty keyframe list",
                arr.span,
                Some(el),
                Some(spec.name),
                Some("give it one value instead".into()),
            );
            return None;
        }
        if keys.windows(2).any(|w| w[1].at < w[0].at) {
            self.error(
                "bad-keyframe",
                "keyframes go in order of `at`",
                arr.span,
                Some(el),
                Some(spec.name),
                None,
            );
            return None;
        }
        if motion {
            // A segment takes its timing from the arrival key, including the departure key's out handle.
            if ok {
                for (i, outgoing, span) in timing_handles {
                    let end = i + usize::from(outgoing);
                    if end > 0 && keys.get(end).is_some_and(|k| k.ease == Ease::Bezier) {
                        continue;
                    }
                    let side = if outgoing { "out" } else { "in" };
                    let suggestion = format!(
                        r#"For path.{side} write path: {{ {side}: [dx, dy] }}. For timing use ease: "bezier" on the segment's last key."#
                    );
                    self.error(
                        "bad-keyframe",
                        &format!("this segment does not use the `{side}` timing handle"),
                        span,
                        Some(el),
                        Some(spec.name),
                        Some(suggestion),
                    );
                    ok = false;
                }
            }
            let n = dims.first().map(|d| d.0).unwrap_or(2);
            if let Some((m, span)) = dims.iter().find(|d| d.0 != n) {
                self.error(
                    "bad-keyframe",
                    &format!(
                        "this path's points are [x, y{}], and this one has {m} numbers",
                        if n == 3 { ", z" } else { "" }
                    ),
                    *span,
                    Some(el),
                    Some(spec.name),
                    Some(format!("write every point and tangent with {n} numbers")),
                );
                return None;
            }
            let path = keys
                .into_iter()
                .zip(points)
                .map(|(k, (value, path_in, path_out))| PathKey {
                    at: k.at,
                    value,
                    ease: k.ease,
                    mode: k.mode,
                    input: k.input,
                    out: k.out,
                    path_in,
                    path_out,
                })
                .collect();
            return ok.then(|| {
                Param::Path(Arc::new(Motion {
                    keys: path,
                    dims: n,
                }))
            });
        }
        ok.then_some(Param::Keys(keys))
    }

    /// `[x, y]` or `[x, y, z]` of number literals, each editable at `{path}/0`, `{path}/1`…: the point (z 0 when it is
    /// not written) and how many numbers it had.
    fn point(&mut self, x: &Expression, path: &str) -> Option<([f64; 3], usize)> {
        let Expression::ArrayExpression(a) = x else {
            return None;
        };
        let items: Vec<&Expression> = a
            .elements
            .iter()
            .filter_map(|e| e.as_expression())
            .collect();
        if !(2..=3).contains(&items.len())
            || a.elements.len() != items.len()
            || !items.iter().all(|e| number(unparen(e)).is_some())
        {
            return None;
        }
        let mut p = [0.0; 3];
        for (i, e) in items.iter().enumerate() {
            p[i] = self.editable_number(unparen(e), format!("{path}/{i}"))?;
        }
        Some((p, items.len()))
    }

    fn editable_number(&mut self, x: &Expression, path: String) -> Option<f64> {
        let n = number(x)?;
        self.record_literal(x.span(), path);
        Some(n)
    }

    /// A literal the timeline may drag, recorded with its path so write-back finds it.
    fn record_literal(&mut self, span: Span, path: String) {
        self.out.editable.push(Editable {
            path,
            start: span.start,
            end: span.end,
            computed: false,
        });
    }

    /// How a segment eases into its key: a name (`"out"`, `"smooth"`, `"outBack(1.4)"`), an M3 motion token
    /// (`"{md.sys.motion.easing.emphasized}"`), or a CSS cubic bezier (`[0.2, 0, 0, 1]`).
    fn ease(&mut self, v: &Expression, el: &str, spec: &Spec, path: &str) -> Option<Ease> {
        match v {
            Expression::StringLiteral(s) => {
                let name = s.value.as_str().unwrap_or("");
                let found = if name.starts_with('{') {
                    self.motion(name)
                } else {
                    Ease::named(name)
                };
                if found.is_none() {
                    // never silently linear
                    let suggestion = if name.starts_with('{') {
                        closest(name, &self.motions(false)).map(|n| format!("did you mean \"{n}\"?"))
                    } else {
                        closest(name, EASES).map(|n| format!("did you mean \"{n}\"?"))
                    }
                    .or_else(|| Some("hold, linear, smooth, bezier, in, out, inOut, a curve such as \"outBack(1.4)\", a motion token, [x1, y1, x2, y2], or spring: { bounce, duration }".into()));
                    self.error(
                        "unknown-ease",
                        &format!("there is no ease \"{name}\""),
                        s.span,
                        Some(el),
                        Some(spec.name),
                        suggestion,
                    );
                }
                found
            }
            Expression::ArrayExpression(a) => {
                let mut p = [0.0; 4];
                let items: Vec<&Expression> = a
                    .elements
                    .iter()
                    .filter_map(|e| e.as_expression())
                    .collect();
                if items.len() != 4 || a.elements.len() != 4 {
                    self.error(
                        "bad-ease",
                        "a cubic bezier is four numbers: [x1, y1, x2, y2]",
                        v.span(),
                        Some(el),
                        Some(spec.name),
                        None,
                    );
                    return None;
                }
                for (i, x) in items.into_iter().enumerate() {
                    let x = unparen(x);
                    let Some(n) = self.editable_number(x, format!("{path}/{i}")) else {
                        self.error(
                            "not-literal",
                            "a cubic bezier's points are number literals",
                            x.span(),
                            Some(el),
                            Some(spec.name),
                            None,
                        );
                        return None;
                    };
                    if i % 2 == 0 && !(0.0..=1.0).contains(&n) {
                        self.error("out-of-range", &format!("a cubic bezier's x{} is {}; it goes from 0 to 1, or time would run backwards", i / 2 + 1, fmt_num(n)), x.span(), Some(el), Some(spec.name), None);
                        return None;
                    }
                    p[i] = n;
                }
                Some(Ease::CubicBezier(p))
            }
            _ => {
                self.error(
                    "not-literal",
                    "an ease is a name: \"out\", or [x1, y1, x2, y2]",
                    v.span(),
                    Some(el),
                    Some(spec.name),
                    None,
                );
                None
            }
        }
    }

    /// A key's handle: `[dt, dv]`, seconds and the value's own units from the key (the outgoing one forwards in
    /// time, the incoming one backwards).
    fn handle(
        &mut self,
        v: &Expression,
        el: &str,
        spec: &Spec,
        path: &str,
        outgoing: bool,
    ) -> Option<Handle> {
        let side = if outgoing { "out" } else { "in" };
        let Expression::ArrayExpression(a) = v else {
            self.error(
                "not-literal",
                &format!(
                    "a handle is [seconds, value]: {side}: [{}0.2, 0]",
                    if outgoing { "" } else { "-" }
                ),
                v.span(),
                Some(el),
                Some(spec.name),
                None,
            );
            return None;
        };
        let items: Vec<&Expression> = a
            .elements
            .iter()
            .filter_map(|e| e.as_expression())
            .collect();
        if items.len() != 2 || a.elements.len() != 2 {
            self.error(
                "bad-handle",
                "a handle is two numbers: [seconds, value]",
                v.span(),
                Some(el),
                Some(spec.name),
                None,
            );
            return None;
        }
        let (dt_x, dv_x) = (unparen(items[0]), unparen(items[1]));
        let (Some(dt), Some(dv)) = (
            self.editable_number(dt_x, format!("{path}/0")),
            self.editable_number(dv_x, format!("{path}/1")),
        ) else {
            self.error(
                "not-literal",
                "a handle's seconds and value are number literals",
                v.span(),
                Some(el),
                Some(spec.name),
                None,
            );
            return None;
        };
        if (outgoing && dt < 0.0) || (!outgoing && dt > 0.0) {
            let want = if outgoing { "0 or more" } else { "0 or less" };
            self.error(
                "out-of-range",
                &format!(
                    "the {side} handle's seconds are {}; they are {want}, pointing {} in time",
                    fmt_num(dt),
                    if outgoing { "forwards" } else { "backwards" }
                ),
                dt_x.span(),
                Some(el),
                Some(spec.name),
                None,
            );
            return None;
        }
        Some(Handle { dt, dv })
    }

    /// A spring: by feel (`{ bounce: 0.3, duration: 0.8 }`), by its physics (`{ stiffness: 800, damping: 0.6 }`, the
    /// damping ratio), or an M3 spring token (`"{md.sys.motion.spring.expressive.spatial.fast}"`).
    fn spring(&mut self, v: &Expression, el: &str, spec: &Spec, path: &str) -> Option<Ease> {
        if let Expression::StringLiteral(s) = v {
            let name = s.value.as_str().unwrap_or("");
            let found = self
                .motion(name)
                .filter(|e| matches!(e, Ease::Spring { .. }));
            if found.is_none() {
                let suggestion =
                    closest(name, &self.motions(true)).map(|n| format!("did you mean \"{n}\"?"));
                self.error(
                    "unknown-ease",
                    &format!("there is no spring token \"{name}\""),
                    s.span,
                    Some(el),
                    Some(spec.name),
                    suggestion,
                );
            }
            return found;
        }
        let Expression::ObjectExpression(o) = v else {
            self.error(
                "not-literal",
                "a spring is { bounce: 0.3, duration: 0.8 }",
                v.span(),
                Some(el),
                Some(spec.name),
                None,
            );
            return None;
        };
        let (mut bounce, mut duration, mut stiffness, mut damping) = (None, None, None, None);
        for prop in &o.properties {
            let prop = self.key_field(prop, el, spec)?;
            let key = key_name(&prop.key);
            let x = unparen(&prop.value);
            let value = if key == "duration" {
                time(x, self.rate)
            } else {
                number(x)
            };
            let Some(n) = value else {
                self.error(
                    "not-literal",
                    &format!("a spring's `{key}` is a number literal"),
                    prop.value.span(),
                    Some(el),
                    Some(spec.name),
                    None,
                );
                return None;
            };
            self.record_literal(x.span(), format!("{path}/{key}"));
            let (ok, range) = match key.as_str() {
                "bounce" => ((0.0..1.0).contains(&n), "0 to below 1"),
                "duration" => (n > 0.0 && n <= 60.0, "above 0 to 60 s"),
                "stiffness" => (n > 0.0 && n <= 100_000.0, "above 0 to 100000"),
                "damping" => (
                    n > 0.0 && n <= 10.0,
                    "above 0 to 10 (damping ratio c/(2√(km)), so k=400, m=1, c=40 gives 1)",
                ),
                other => {
                    let suggestion =
                        closest(other, &["bounce", "duration", "stiffness", "damping"])
                            .map(|n| format!("did you mean `{n}`?"))
                            .or_else(|| {
                                Some(
                                    "a spring takes bounce and duration, or stiffness and damping"
                                        .into(),
                                )
                            });
                    self.error(
                        "unknown-prop",
                        &format!("a spring has no `{other}`"),
                        prop.key.span(),
                        Some(el),
                        Some(spec.name),
                        suggestion,
                    );
                    return None;
                }
            };
            if !ok {
                self.error(
                    "out-of-range",
                    &format!("a spring's {key} is {}; it goes from {range}", fmt_num(n)),
                    prop.value.span(),
                    Some(el),
                    Some(spec.name),
                    None,
                );
                return None;
            }
            match key.as_str() {
                "bounce" => bounce = Some(n),
                "duration" => duration = Some(n),
                "stiffness" => stiffness = Some(n),
                _ => damping = Some(n),
            }
        }
        if (bounce.is_some() || duration.is_some()) && (stiffness.is_some() || damping.is_some()) {
            self.error("bad-ease", "a spring is written by feel (bounce, duration) or by its physics (stiffness, damping), not both", v.span(), Some(el), Some(spec.name), None);
            return None;
        }
        if stiffness.is_some() || damping.is_some() {
            return Some(Ease::Spring {
                k: stiffness.unwrap_or(380.0),
                z: damping.unwrap_or(1.0),
            });
        }
        Some(Ease::felt(bounce.unwrap_or(0.0), duration.unwrap_or(0.5)))
    }
}

fn tag_name(e: &JSXElement) -> String {
    match &e.opening_element.name {
        JSXElementName::Identifier(i) => i.name.to_string(),
        JSXElementName::IdentifierReference(i) => i.name.to_string(),
        other => format!("{other:?}").chars().take(24).collect(),
    }
}

fn attr_name(a: &JSXAttribute) -> String {
    match &a.name {
        JSXAttributeName::Identifier(i) => i.name.to_string(),
        JSXAttributeName::NamespacedName(n) => format!("{}:{}", n.namespace.name, n.name.name),
    }
}

fn read_taper(x: &Expression) -> Result<Taper, (Span, String)> {
    let Expression::ObjectExpression(obj) = unparen(x) else {
        return Err((x.span(), "Give taper a literal object".into()));
    };
    let mut taper = Taper::default();
    let mut seen = HashSet::new();
    for field in &obj.properties {
        let ObjectPropertyKind::ObjectProperty(p) = field else {
            return Err((
                field.span(),
                "Write the taper fields without a spread".into(),
            ));
        };
        let key = key_name(&p.key);
        if key.is_empty() || !seen.insert(key.clone()) {
            return Err((
                p.span,
                format!("Write taper.{key} once with a literal name"),
            ));
        }
        let value = unparen(&p.value);
        if key == "lengthUnits" {
            taper.pixels = match value {
                Expression::StringLiteral(s) if s.value == "pixels" => true,
                Expression::StringLiteral(s) if s.value == "percent" => false,
                _ => {
                    return Err((
                        value.span(),
                        "taper.lengthUnits takes percent or pixels".into(),
                    ));
                }
            };
            continue;
        }
        let (slot, lo, hi) = match key.as_str() {
            "startLength" => (&mut taper.start.length, 0., f64::MAX),
            "endLength" => (&mut taper.end.length, 0., f64::MAX),
            "startWidth" => (&mut taper.start.width, 0., 100.),
            "endWidth" => (&mut taper.end.width, 0., 100.),
            "startEase" => (&mut taper.start.ease, -100., 100.),
            "endEase" => (&mut taper.end.ease, -100., 100.),
            _ => return Err((p.span, format!("Unknown taper field `{key}`"))),
        };
        let Some(n) = number(value).filter(|n| (lo..=hi).contains(n)) else {
            let range = if hi == f64::MAX {
                "of 0 or more".into()
            } else {
                format!("from {lo} to {hi}")
            };
            return Err((value.span(), format!("taper.{key} takes a number {range}")));
        };
        *slot = n;
    }
    Ok(taper)
}

fn key_name(k: &PropertyKey) -> String {
    k.literal_name()
        .map(|name| name.display().to_string())
        .unwrap_or_default()
}

fn type_name(t: Type) -> &'static str {
    match t {
        Type::Number => "number",
        Type::String => "string",
        Type::List => "list of strings",
        Type::Marks => "an array of {text, color} pairs",
        Type::Color => "colour",
        Type::Bool => "true or false",
        Type::Layout => "a layout target as ref(…)",
        Type::Transition => "a layout transition, { duration, ease } or { spring }",
        Type::Reference => "an element as ref(…)",
        Type::MotionPath => r#"a sibling Path as ref("route")"#,
        Type::PathData => "SVG path data",
        Type::FillRule => "nonzero or evenodd",
        Type::LineCap => "butt, round or square",
        Type::TrimBy => "length or parameter",
        Type::LineJoin => "miter, round or bevel",
        Type::Dash => "list of finite, non-negative lengths",
        Type::BoxShadow => "box shadow string",
        Type::Taper => "stroke taper object",
        Type::Attractor => "a point { x, y, strength }",
        Type::Points => "a list of points, [x, y] or [x, y, z]",
        Type::Motion => "a point, [x, y] or [x, y, z], or its keys: [{ at, value: [x, y, z] }]",
        Type::Align => "alignment",
        Type::Blend => "blend mode",
        Type::BlendSpace => "blending colour space",
        Type::Mask => "mask mode",
        Type::Fit => "fit",
        Type::LogPreset => "camera Log preset",
        Type::ColourSpace => "colour space",
        Type::Pitch => "keep or shift",
        Type::Split => "split",
        Type::Order => "unit order",
        Type::Curve => "curve",
        Type::Orient => "path",
        Type::On => "area or edge",
        Type::Velocity => "velocity",
        Type::Theme => "theme",
        Type::Seed => "seed colour",
        Type::Variant => "scheme variant",
        Type::NoiseKind => "fractal, turbulent, cells or grain",
        Type::NoiseColor => "mono or rgb",
        Type::Spring => "a spring { bounce, duration }",
    }
}

fn fmt_num(n: f64) -> String {
    let s = format!("{n}");
    s.strip_suffix(".0").map(str::to_owned).unwrap_or(s)
}

fn line_starts(s: &str) -> Vec<u32> {
    std::iter::once(0)
        .chain(s.match_indices('\n').map(|(i, _)| i as u32 + 1))
        .collect()
}

/// The closest of `names` to `s`, if it is close enough to be a slip.
fn closest<S: AsRef<str>>(s: &str, names: &[S]) -> Option<String> {
    let lower = s.to_lowercase();
    names
        .iter()
        .map(|n| (levenshtein(&lower, &n.as_ref().to_lowercase()), n.as_ref()))
        .filter(|(d, n)| {
            *d <= (n.len() / 3).max(1) || n.to_lowercase().starts_with(&lower) && lower.len() >= 2
        })
        .min_by_key(|(d, _)| *d)
        .map(|(_, n)| n.to_owned())
}

/// Edit distance, a swap of two neighbours counting as one edit (`otu` is one from `out`).
fn levenshtein(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let mut d = vec![vec![0usize; b.len() + 1]; a.len() + 1];
    for (i, row) in d.iter_mut().enumerate() {
        row[0] = i;
    }
    for j in 0..=b.len() {
        d[0][j] = j;
    }
    for i in 1..=a.len() {
        for j in 1..=b.len() {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            d[i][j] = (d[i - 1][j] + 1)
                .min(d[i][j - 1] + 1)
                .min(d[i - 1][j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                d[i][j] = d[i][j].min(d[i - 2][j - 2] + 1);
            }
        }
    }
    d[a.len()][b.len()]
}

/// The source with `splices` applied (they must not overlap).
pub fn apply(source: &str, splices: &[Splice]) -> String {
    let mut s: Vec<&Splice> = splices.iter().collect();
    s.sort_by_key(|x| x.start);
    let mut out = String::with_capacity(source.len());
    let mut at = 0usize;
    for x in s {
        out.push_str(&source[at..x.start as usize]);
        out.push_str(&x.text);
        at = x.end as usize;
    }
    out.push_str(&source[at..]);
    out
}

/// A timeline edit written back into the source: the literal at `path` replaced by `value`, nothing else touched.
/// Answers the new source, or why not (the value is not a literal the editor may change).
pub fn write_back(source: &str, path: &str, value: f64) -> Result<String, String> {
    let out = compile(source);
    let e = out
        .editable
        .iter()
        .find(|e| e.path == path)
        .ok_or_else(|| format!("`{path}` is not a value written in the source"))?;
    // A bare JSX string needs braces when replaced by numeric seconds. An expression already has them.
    let literal = &source[e.start as usize..e.end as usize];
    let mut text = fmt_num(value);
    if literal.starts_with(['\'', '"']) && source[..e.start as usize].trim_end().ends_with('=') {
        text = format!("{{{text}}}");
    }
    Ok(apply(
        source,
        &[Splice {
            start: e.start,
            end: e.end,
            text,
        }],
    ))
}

// ---------------------------------------------------------------------------------------------------------------------
// evaluating

impl Comp {
    /// Every character the composition's texts use: what its faces must cover.
    pub fn chars(&self) -> String {
        fn walk(nodes: &[Node], out: &mut String) {
            for n in nodes {
                if let Some(Param::Fixed(Value::Str(t))) = n.props.get("text") {
                    out.push_str(t);
                }
                walk(&n.children, out);
            }
        }
        let mut s = String::new();
        walk(&self.nodes, &mut s);
        s
    }

    /// The frame at time `t` (seconds): every value sampled, a pure function of `t`. Texts are measured by an estimate;
    /// [`Comp::frame_lay`] measures them as they are laid out.
    pub fn frame(&self, t: f64) -> Frame {
        self.sampled(t, None)
    }

    /// Whether any element is a video clip: a film with none has nothing to read ahead.
    pub fn has_clips(&self) -> bool {
        self.nodes.iter().any(Node::has_video)
    }

    /// Whether any element is a picture file.
    pub fn has_pictures(&self) -> bool {
        self.nodes.iter().any(Node::has_picture)
    }

    /// Whether an element may be drawn with a blend mode whose shader reads what is under it (moga-gpu's `blend_fs`):
    /// any but `screen` and `add`, which the GPU's own blending does. `multiply` counts, as over a ground that is not
    /// opaque it reads it. So does a mode worked out while the film plays.
    pub fn may_read_backdrop(&self) -> bool {
        self.nodes.iter().any(Node::may_read_backdrop)
    }

    /// Frame for decoder preroll only. Keep the original scope for references and sample
    /// whole video subtrees so trimming, masks, layout and nested clocks use the draw path.
    pub fn clip_frame_lay(&self, t: f64, lay: &mut dyn Lay) -> Frame {
        let measured = lay.measured();
        self.with_lay(lay, |measure| {
            self.sample_roots(t, Some(measure), Some(measured), Holding::Clips)
        })
    }

    /// [`Comp::clip_frame_lay`], with the whole subtrees of picture files too: what a preview reads ahead.
    pub fn media_frame_lay(&self, t: f64, lay: &mut dyn Lay) -> Frame {
        let measured = lay.measured();
        self.with_lay(lay, |measure| {
            self.sample_roots(t, Some(measure), Some(measured), Holding::Media)
        })
    }

    /// The frame at `t`, a text's size (for a `<Row>` and `size()`) and its glyphs (for an `<Outline>`) by `lay`: the
    /// painter that will draw it, so the layout is the one drawn.
    pub fn frame_lay(&self, t: f64, lay: &mut dyn Lay) -> Frame {
        let measured = lay.measured();
        self.with_lay(lay, |measure| {
            self.sampled_as(t, Some(measure), Some(measured))
        })
    }

    /// Sample a frame or query its bounds with the same glyphs and measurements as the painter.
    pub fn with_lay<R>(&self, lay: &mut dyn Lay, sample: impl FnOnce(&Measure) -> R) -> R {
        let cell = std::cell::RefCell::new(lay);
        let lang = self.lang.as_deref();
        let outline = |item: &Item| cell.borrow_mut().outline(item, lang);
        let outline: &(dyn Fn(&Item) -> BezPath + '_) = &outline;
        // SAFETY: the lifetime is erased only for the thread-local, which is cleared before `outline` goes out of scope
        let erased: *const (dyn Fn(&Item) -> BezPath + 'static) =
            unsafe { std::mem::transmute(outline as *const (dyn Fn(&Item) -> BezPath + '_)) };
        // put back on the way out, an unwind included, so the pointer never outlives `outline`
        struct Restore(Option<*const (dyn Fn(&Item) -> BezPath + 'static)>);
        impl Drop for Restore {
            fn drop(&mut self) {
                OUTLINER.with(|o| o.set(self.0));
            }
        }
        let _restore = Restore(OUTLINER.with(|o| o.replace(Some(erased))));
        sample(&|item: &Item, run: Option<[usize; 2]>| cell.borrow_mut().laid(item, run, lang))
    }

    /// Where the elements named are drawn at `t` (core/preview-boxes.ts `boxes`); one not drawn is left out.
    /// The frame at `t` as the Studio's solo and hide show it ([`crate::boxes::shown`]).
    pub fn frame_shown(
        &self,
        t: f64,
        solo: &[&str],
        hidden: &[&str],
        measure: Option<&Measure>,
    ) -> Frame {
        let (frame, marks) = self.marked(t, measure);
        crate::boxes::shown(frame, &marks, solo, hidden)
    }

    /// The frame at `t` as solo and hide show it, laid out by `lay` as [`Comp::frame_lay`] lays it out: the elements
    /// they show whole or leave out whole steady as there.
    pub fn frame_shown_lay(
        &self,
        t: f64,
        solo: &[&str],
        hidden: &[&str],
        lay: &mut dyn Lay,
    ) -> Frame {
        if solo.is_empty() && hidden.is_empty() {
            return self.frame_lay(t, lay);
        }
        let measured = lay.measured();
        self.with_lay(lay, |measure| {
            let _shown = steady::Shown::enter(solo, hidden);
            MARKS.with(|m| *m.borrow_mut() = Some(vec![]));
            let frame = self.sampled_as(t, Some(measure), Some(measured));
            let marks = MARKS.with(|m| m.borrow_mut().take()).unwrap_or_default();
            crate::boxes::shown(frame, &marks, solo, hidden)
        })
    }

    pub fn boxes(
        &self,
        t: f64,
        ids: &[&str],
        measure: Option<&Measure>,
    ) -> Vec<crate::boxes::PreviewBox> {
        let (frame, marks, s) = self.stood(t, measure);
        let cx = Cx {
            paths: &self.paths,
            measure,
        };
        let units = |i: &Item| match i {
            Item::Text {
                text,
                split: Some(split),
                ..
            } => unit_runs(text, split, |r| cx.span_box(i, r))
                .into_iter()
                .map(|u| u.at)
                .collect(),
            _ => vec![],
        };
        crate::boxes::boxes(
            &frame,
            &marks,
            &s.stands,
            ids,
            &|i: &Item| cx.text_size(i),
            &units,
        )
    }

    /// The page the element `id` draws at `t` and the part of it under `area` ([`crate::boxes::page`]).
    pub fn page(
        &self,
        t: f64,
        id: &str,
        area: [f64; 4],
        measure: Option<&Measure>,
    ) -> Option<(Item, crate::boxes::PageUnder)> {
        let (mut frame, marks) = self.marked(t, measure);
        let under = crate::boxes::page(&frame, &marks, id, area)?;
        Some((frame.items.swap_remove(under.item), under))
    }

    /// What is drawn under a frame point at `t`, front to back, as solo and hide show it ([`crate::boxes::hit`]).
    pub fn hit(
        &self,
        t: f64,
        x: f64,
        y: f64,
        solo: &[&str],
        hidden: &[&str],
        measure: Option<&Measure>,
    ) -> Vec<crate::boxes::Under> {
        let (frame, marks, surfaces) = self.surfaced(t, measure);
        let cx = Cx {
            paths: &self.paths,
            measure,
        };
        crate::boxes::hit(
            &frame,
            &marks,
            &surfaces,
            x,
            y,
            solo,
            hidden,
            &self.nested,
            &|i: &Item| cx.text_size(i),
        )
    }

    /// The frame at `t` and the run of items each element drew in it.
    pub fn marked(&self, t: f64, measure: Option<&Measure>) -> (Frame, Vec<crate::boxes::Mark>) {
        MARKS.with(|m| *m.borrow_mut() = Some(vec![]));
        let frame = self.sampled(t, measure);
        (
            frame,
            MARKS.with(|m| m.borrow_mut().take()).unwrap_or_default(),
        )
    }

    /// The frame at `t`, the run of items each element drew in it, and where each element the camera filming it sees
    /// stands in that camera's space.
    pub fn surfaced(
        &self,
        t: f64,
        measure: Option<&Measure>,
    ) -> (Frame, Vec<crate::boxes::Mark>, Vec<crate::boxes::Surface>) {
        let (frame, marks, s) = self.stood(t, measure);
        (frame, marks, s.list)
    }

    /// The frame at `t`, the run of items each element drew in it, and what it noted of the cameras' spaces.
    fn stood(
        &self,
        t: f64,
        measure: Option<&Measure>,
    ) -> (Frame, Vec<crate::boxes::Mark>, Surfaces) {
        SURFACES.with(|s| *s.borrow_mut() = Some(Surfaces::default()));
        let (frame, marks) = self.marked(t, measure);
        let s = SURFACES.with(|s| s.borrow_mut().take()).unwrap_or_default();
        (frame, marks, s)
    }

    fn sampled(&self, t: f64, measure: Option<&Measure>) -> Frame {
        self.sampled_as(t, measure, None)
    }

    /// The frame at `t`, its steady elements handed out as sampled before (`steady`) when `measured` names
    /// how its texts are measured; with None, and while the preview asks where each element is drawn, sampled anew.
    fn sampled_as(&self, t: f64, measure: Option<&Measure>, measured: Option<u64>) -> Frame {
        self.sample_roots(t, measure, measured, Holding::Anything)
    }

    fn sample_roots(
        &self,
        t: f64,
        measure: Option<&Measure>,
        measured: Option<u64>,
        only: Holding,
    ) -> Frame {
        // the preview asking where each element is drawn reads every element's own run of items: nothing is steady
        let marking = MARKS.with(|m| m.borrow().is_some()) && !steady::Shown::now();
        let shared = measured.filter(|_| !marking).map(|measured| {
            steady::shared(
                [self.width, self.height],
                self.fps,
                (self.scheme, self.theme, self.blend_space),
                measured,
            )
        });
        let _held = steady::Frame::enter(shared);
        // nothing is laid out yet this frame: size("id") lays out what it reads
        LAID.with(|m| m.borrow_mut().clear());
        // its colour tokens, and those of every composition inside it, read in its scheme and theme
        LOOK.set((self.scheme, self.theme));
        let mut items = vec![];
        let at = At {
            fps: self.fps,
            size: [self.width, self.height],
            ..t.into()
        };
        let cx = Cx {
            paths: &self.paths,
            measure,
        };
        let _drawing = Drawing::enter(&cx);
        let view = self.viewpoint.map(|v| v.cam(at.size));
        let only = match self.nodes.iter().any(|node| node.kind == Kind::Camera) {
            false if view.is_none() => only,
            _ => Holding::Anything,
        };
        let whole = Whole { view, only };
        contents(&self.nodes, at, false, &cx, &mut items, Some(whole));
        Frame {
            width: self.width,
            height: self.height,
            ground: self.background.as_deref().map(shown),
            blend_space: self.blend_space.unwrap_or_default(),
            lang: self.lang.clone(),
            codes: false,
            smaller: None,
            items,
        }
    }
}

/// How a text's laid-out size is measured.
/// With a run of its text (bytes from, to): that run's box on the line it starts on, [x, y, w, h] from the text box's
/// top left; without, [w, h, 0, 0].
pub type Measure<'a> = dyn Fn(&Item, Option<[usize; 2]>) -> [f64; 4] + 'a;

/// What lays out a frame's texts as they will be drawn: their sizes and runs ([`Measure`]), and their glyphs as one
/// outline, centred on the text's place (what an `<Outline>` of it is).
pub trait Lay {
    /// `lang`: the language its words are drawn in (`Comp::lang`).
    fn laid(&mut self, item: &Item, run: Option<[usize; 2]>, lang: Option<&str>) -> [f64; 4];
    fn outline(&mut self, item: &Item, lang: Option<&str>) -> BezPath;
    /// Changes whenever the same text would measure or outline differently (a face added): held elements sampled
    /// with one measure are not handed out to another.
    fn measured(&self) -> u64 {
        0
    }
}

/// A text's glyphs as one outline, by the painter drawing this frame; without one (a check, a test) each character as
/// its box, as `Cx::text_size` estimates it.
pub(crate) fn text_outline(item: &Item) -> BezPath {
    if let Some(f) = OUTLINER.with(|o| o.get()) {
        // SAFETY: set only by `Comp::with_lay` for as long as the closure it points at is borrowed by that call
        let f = unsafe { &*f };
        return f(item);
    }
    let Item::Text {
        text,
        size,
        align,
        path,
        path_offset,
        ..
    } = item
    else {
        return BezPath::new();
    };
    let lines: Vec<&str> = text.split('\n').collect();
    let h = size * 1.15;
    // on a path: each character's middle along it from the offset, the first line's foot on it
    let along = path.as_deref().map(|p| {
        let flat = Flat::new(p);
        (path_offset.distance(flat.length()), flat)
    });
    let foot = lines.len() as f64 * h / 2.0 - h * 0.9;
    let mut out = BezPath::new();
    for (row, line) in lines.iter().enumerate() {
        let em = |c: char| if (c as u32) >= 0x2e80 { 1.0 } else { 0.55 } * size;
        let width: f64 = line.chars().map(em).sum();
        let mut x = match (along.is_some(), align.as_deref()) {
            (true, Some("left" | "start")) => 0.0,
            (true, Some("right" | "end")) => -width,
            _ => -width / 2.0,
        };
        let y = row as f64 * h - lines.len() as f64 * h / 2.0;
        for c in line.chars() {
            let rect = kurbo::Rect::new(x, y + h * 0.2, x + em(c) * 0.9, y + h * 0.9);
            x += em(c);
            if c.is_whitespace() {
                continue;
            }
            let at = match &along {
                Some((from, flat)) => match flat.at_length(from + rect.center().x) {
                    Some((p, turn)) => {
                        kurbo::Affine::translate(p.to_vec2())
                            * kurbo::Affine::rotate(turn)
                            * kurbo::Affine::translate((-rect.center().x, foot + path_offset.shift))
                    }
                    None => continue,
                },
                None => kurbo::Affine::IDENTITY,
            };
            out.extend(at * kurbo::Shape::to_path(&rect, 0.1));
        }
    }
    out
}

/// What sampling a frame reads besides time: the path cache, and how a text is measured.
struct Cx<'a> {
    paths: &'a PathCache,
    measure: Option<&'a Measure<'a>>,
}

impl Cx<'_> {
    /// A text's laid-out size: by the painter when there is one, otherwise estimated from its characters (a CJK
    /// character an em wide, any other 0.55 em; lines 1.15 em).
    fn text_size(&self, item: &Item) -> [f64; 2] {
        if let Some(m) = self.measure {
            let [w, h, ..] = m(item, None);
            return [w, h];
        }
        let Item::Text {
            text,
            size,
            w,
            reveal,
            ..
        } = item
        else {
            return [0.0, 0.0];
        };
        let lines = text.split('\n');
        let width = lines
            .clone()
            .map(|l| {
                l.chars()
                    .map(|c| if (c as u32) >= 0x2e80 { 1.0 } else { 0.55 })
                    .sum::<f64>()
            })
            .fold(0.0, f64::max)
            * size;
        [
            w.unwrap_or(width) * reveal,
            lines.count() as f64 * size * 1.15,
        ]
    }

    /// A run of a text's box ([`Measure`]): by the painter, otherwise estimated as `text_size` does, on one line.
    fn span_box(&self, item: &Item, run: [usize; 2]) -> [f64; 4] {
        if let Some(m) = self.measure {
            return m(item, Some(run));
        }
        let Item::Text { text, size, .. } = item else {
            return [0.0; 4];
        };
        let em = |s: &str| {
            s.chars()
                .map(|c| if (c as u32) >= 0x2e80 { 1.0 } else { 0.55 })
                .sum::<f64>()
                * size
        };
        let line_start = text[..run[0]].rfind('\n').map_or(0, |i| i + 1);
        let row = text[..run[0]].matches('\n').count() as f64;
        [
            em(&text[line_start..run[0]]),
            row * size * 1.15,
            em(&text[run[0]..run[1]]),
            size * 1.15,
        ]
    }
}

/// Where a value is read: at time `t`, for copy `i` of a `<Repeat>`, which sits `dx`, `dy` from its centre.
#[derive(Debug, Clone, Copy, Default)]
pub struct At {
    pub t: f64,
    pub i: f64,
    /// in a split text's unit look: the unit's index and how many there are; in a `<Repeat>`'s copy, the copy's index
    /// and how many copies
    pub unit: [f64; 2],
    pub dx: f64,
    pub dy: f64,
    /// the composition's frame rate, which picks a video's still
    pub fps: f64,
    /// the nearest sized group's frame, or the composition's, for a camera here
    pub size: [f64; 2],
    /// the camera an element is seen through, when its container has one with perspective
    pub cam: Option<Cam>,
    /// Shutter open in the current container, before this element's placement.
    pub exposure: Option<motion::Exposure>,
    /// how far the groups it is in stretch depth (`scaleZ` of each, multiplied; None: 1): its z is read times this
    pub depth: Option<f64>,
}

impl At {
    /// a z read here, stretched by the groups it is in
    fn deep(&self, z: f64) -> f64 {
        z * self.depth.unwrap_or(1.0)
    }
}

/// What a frame sampled for a hit notes of the space of the camera filming it ([`crate::boxes::Surface`]).
#[derive(Default)]
struct Surfaces {
    /// the camera the outermost container is filmed by, once it is drawn
    root: Option<Option<Cam>>,
    list: Vec<crate::boxes::Surface>,
    /// every element seen in depth, by the filming camera or a lens of its own (`Stand`)
    stands: Vec<crate::boxes::Stand>,
}

/// A container's camera, as core/depth.ts has it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Cam {
    /// Keep the frame where this camera films, even when it sees through a smaller group.
    pub frame: [f64; 2],
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub lens: f64,
    pub zoom: f64,
    pub roll: f64,
    /// how long its shutter is open, in degrees of a frame (0: no motion blur)
    pub shutter: f64,
    /// depth of field: the blur (px) of something infinitely far when the focus is at life size
    pub aperture: f64,
    /// the depth in focus
    pub focus: f64,
    /// where it looks: right, down and forward, unit vectors in its container (looking along −z when not turned)
    pub axes: [[f64; 3]; 3],
}

const AHEAD: [[f64; 3]; 3] = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, -1.0]];

impl Default for Cam {
    fn default() -> Self {
        Cam {
            frame: [0.0; 2],
            x: 0.0,
            y: 0.0,
            z: 0.0,
            lens: 0.0,
            zoom: 1.0,
            roll: 0.0,
            shutter: 0.0,
            aperture: 0.0,
            focus: 0.0,
            axes: AHEAD,
        }
    }
}

thread_local! {
    /// draw what a turned camera sees as facing it (the A of camera.md's first A/B), not as planes at an angle
    pub static FACING: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

fn spin([x, y, z]: [f64; 3], degrees: f64) -> [f64; 3] {
    let (s, c) = degrees.to_radians().sin_cos();
    [x * c - y * s, x * s + y * c, z]
}

fn tilt_plane([x, y, z]: [f64; 3], rx: f64, ry: f64) -> [f64; 3] {
    if rx == 0. && ry == 0. {
        return [x, y, z];
    }
    let (sy, cy) = ry.to_radians().sin_cos();
    let (sx, cx) = rx.to_radians().sin_cos();
    let (x, z) = (x * cy + z * sy, z * cy - x * sy);
    [x, y * cx - z * sx, y * sx + z * cx]
}

/// Right, down and forward of a camera looking along forward, then panned and tilted.
fn aim(forward: [f64; 3], pan: f64, tilt: f64) -> [[f64; 3]; 3] {
    let n = (forward[0].powi(2) + forward[1].powi(2) + forward[2].powi(2)).sqrt();
    let f = if n > 1e-9 {
        forward.map(|v| v / n)
    } else {
        [0.0, 0.0, -1.0]
    };
    // as angles: yaw to the right of −z, pitch up (y is down)
    let yaw = f[0].atan2(-f[2]) + pan.to_radians();
    let pitch = (-f[1]).clamp(-1.0, 1.0).asin() + tilt.to_radians();
    let (sy, cy) = yaw.sin_cos();
    let (sp, cp) = pitch.sin_cos();
    let f = [sy * cp, -sp, -cy * cp];
    let r = [cy, 0.0, sy];
    // down = right × forward
    let d = [
        r[1] * f[2] - r[2] * f[1],
        r[2] * f[0] - r[0] * f[2],
        r[0] * f[1] - r[1] * f[0],
    ];
    [r, d, f]
}

impl Cam {
    /// whether it looks anywhere but straight along −z
    pub fn turned(&self) -> bool {
        self.axes != AHEAD
    }

    /// a point in its own space: right, down, and how far ahead of the eye (the eye is `lens` in front of z)
    fn view(&self, x: f64, y: f64, z: f64) -> [f64; 3] {
        let v = [x - self.x, y - self.y, z - (self.z + self.lens)];
        self.axes.map(|a| a[0] * v[0] + a[1] * v[1] + a[2] * v[2])
    }

    /// the depth a point has along the view axis, as the z that depth would be when not turned (z itself then)
    fn depth_z(&self, x: f64, y: f64, z: f64) -> f64 {
        self.z + self.lens - self.view(x, y, z)[2]
    }

    /// The plane at depth z, as a projective map (row by row) from its (x, y) to the frame.
    fn plane(&self, z: f64) -> [f64; 9] {
        self.plane_through([0.0, 0.0, z], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0])
    }

    /// Its whole projection, the container's 3D space to its frame: a projective map row by row (3 × 4) from
    /// (x, y, z, 1), the third row how far ahead of the eye a point is (the preview's axis handles, #2000).
    pub fn view_map(&self) -> [f64; 12] {
        let a = self.plane_through([0.0; 3], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]);
        let b = self.plane_through([0.0; 3], [0.0, 0.0, 1.0], [1.0, 0.0, 0.0]);
        [
            a[0], a[1], b[0], a[2], a[3], a[4], b[3], a[5], a[6], a[7], b[6], a[8],
        ]
    }

    /// The plane through `origin` whose x and y run along `u` and `v` (unit vectors in its container), as a projective
    /// map (row by row) from its (x, y) to the frame: a point (x, y) of it is `origin + x·u + y·v`.
    fn plane_through(&self, origin: [f64; 3], u: [f64; 3], v: [f64; 3]) -> [f64; 9] {
        let [w, h] = self.frame;
        let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        // the view axes read along the plane's own: how far right, down and ahead one step along u and along v goes
        let [r, d, f] = self.axes.map(|a| [dot(a, u), dot(a, v)]);
        let o = self.view(origin[0], origin[1], origin[2]);
        let k = self.lens * self.zoom;
        let (sn, cs) = (-self.roll).to_radians().sin_cos();
        // screen right and down, rolled: the rows a point's view is read through
        let sx = [
            cs * r[0] - sn * d[0],
            cs * r[1] - sn * d[1],
            cs * o[0] - sn * o[1],
        ];
        let sy = [
            sn * r[0] + cs * d[0],
            sn * r[1] + cs * d[1],
            sn * o[0] + cs * o[1],
        ];
        let ahead = [f[0], f[1], o[2]];
        let row = |a: [f64; 3], c: f64| {
            [
                k * a[0] + c * ahead[0],
                k * a[1] + c * ahead[1],
                k * a[2] + c * ahead[2],
            ]
        };
        let [a, b] = [row(sx, w / 2.0), row(sy, h / 2.0)];
        [
            a[0], a[1], a[2], b[0], b[1], b[2], ahead[0], ahead[1], ahead[2],
        ]
    }

    fn focus_distance(&self) -> f64 {
        self.lens + self.z - self.focus
    }

    /// depth-of-field blur (px) of something at depth z (core/depth.ts lensBlur)
    fn lens_blur(&self, z: f64) -> f64 {
        if self.aperture <= 0.0 {
            return 0.0;
        }
        let d = self.lens + self.z - z;
        let df = self.focus_distance();
        if d <= 0.0 || df <= 0.0 {
            120.0
        } else {
            (self.aperture * self.lens * (1.0 / d - 1.0 / df).abs()).min(120.0)
        }
    }

    /// where a point at depth z lands: its centre on screen, its scale, and how much of it shows (none once it has
    /// passed the camera)
    fn project(&self, x: f64, y: f64, z: f64) -> (f64, f64, f64, f64) {
        let [w, h] = self.frame;
        let [vx, vy, d] = self.view(x, y, z);
        let s = self.lens / d * self.zoom;
        let (sn, cs) = (-self.roll).to_radians().sin_cos();
        let (dx, dy) = (vx * s, vy * s);
        let seen = ((d - 0.05 * self.lens) / (0.2 * self.lens)).clamp(0.0, 1.0);
        (
            w / 2.0 + dx * cs - dy * sn,
            h / 2.0 + dx * sn + dy * cs,
            s,
            seen,
        )
    }
}

impl From<f64> for At {
    fn from(t: f64) -> At {
        At {
            t,
            fps: 30.0,
            ..At::default()
        }
    }
}

impl Comp {
    /// Imported nodes keep their qualified ids. Layer nodes can have local ids. Follow a path through the groups the compiler places around a node,
    /// keeping each group's clock. Bare ids retain their original first-match lookup.
    pub(crate) fn node_at(&self, id: &str, t: f64) -> Option<(&Node, &[Node], At)> {
        fn find<'a>(
            nodes: &'a [Node],
            full: &str,
            id: &str,
            at: At,
        ) -> Option<(&'a Node, &'a [Node], At)> {
            nodes.iter().find_map(|n| {
                if n.id == full || n.id == id {
                    return Some((n, nodes, at));
                }
                let inner = if n.kind == Kind::Group {
                    n.group_time(at)
                } else {
                    at
                };
                let target = match id.split_once('/') {
                    Some((parent, child)) if parent == n.id => child,
                    _ => id,
                };
                find(&n.children, full, target, inner)
            })
        }
        let at = At {
            t,
            fps: self.fps,
            size: [self.width, self.height],
            ..At::default()
        };
        find(&self.nodes, id, id, at)
    }

    /// What attribute `attr` of element `id` is at composition time `t`, at the element's own time (a group's `start`,
    /// `speed`, `offset`, `time` and `fps` applied on the way down), for an editor that shows values: a number as
    /// written, keyed or worked out, or a string or a true or false as written. None when there is no such element,
    /// or the value is of another kind (a colour over time, path data, points, a component's argument).
    pub fn value_at(&self, id: &str, attr: &str, t: f64) -> Option<serde_json::Value> {
        let (n, siblings, at) = self.node_at(id, t)?;
        let _scope = Scope::enter(siblings, at);
        let number = |v: f64| serde_json::Number::from_f64(v).map(serde_json::Value::Number);
        // what an instance gives a parameter is read in its own time, as what it holds reads it
        let given = self.instance_inputs.get(&n.id).and_then(|s| s.get(attr));
        let at = if given.is_some() {
            n.group_time(at)
        } else {
            at
        };
        match given.or_else(|| n.prop(attr)) {
            Some(Param::Fixed(Value::Str(s))) => Some(serde_json::Value::String(s.clone())),
            Some(Param::Fixed(Value::Bool(b))) => Some(serde_json::Value::Bool(*b)),
            Some(Param::Fixed(Value::Num(v))) => number(*v),
            Some(Param::Fixed(Value::Attractor { x, y, strength })) => {
                Some(serde_json::json!({ "x": x, "y": y, "strength": strength }))
            }
            Some(Param::Keys(keys)) => number(sample_keys(keys, at.t)),
            Some(Param::Steps(keys)) => match step_at(keys, at.t)? {
                Value::Str(s) => Some(s.clone().into()),
                Value::Bool(b) => Some((*b).into()),
                _ => None,
            },
            Some(p @ (Param::Colors(_) | Param::ColorIf(_) | Param::ColorFn(_))) => {
                n.color_of(Some(p), at).map(Into::into)
            }
            Some(Param::Expr(p)) => number(p.run_unit(at.t, at.i, at.unit)),
            None if attr == "focusDistance"
                && n.kind == Kind::Camera
                && n.prop("focusOn").is_some() =>
            {
                number(camera(n, siblings, at).focus_distance())
            }
            None if matches!(attr, "x" | "y" | "z")
                && (matches!(n.prop("position"), Some(Param::Path(_)))
                    || (attr != "z" && n.motion_path.is_some())) =>
            {
                number(n.num_when(attr, at.t, at.i, at.unit, 0.0))
            }
            _ => None,
        }
    }
}

/// What `Comp::tune` replaced on an element: its own params, given back by `Comp::untune`.
#[derive(Debug)]
pub struct Tuned {
    id: String,
    was: Vec<(&'static str, Option<Param>)>,
}

impl Comp {
    /// Sets params of element `id` to still values in the compiled composition, as written in the source they would
    /// read: a held drag on the frame or a value dragged in a panel is drawn on the next frame with nothing compiled
    /// again. A value is a number (in the param's range), true or false, a plain colour or a point, or one keyframe
    /// changed or several (`{ key: { at, value?, to? } }` or a list of them: its value, its moment), for a param that can be
    /// keyed or a colour, so that every frame reads it again. What it replaced comes back for `untune`. None, with nothing
    /// changed, when there is no such element or one value is not of that kind: the host then sets the values in the
    /// source and compiles it.
    pub fn tune(&mut self, id: &str, values: &[(&str, &serde_json::Value)]) -> Option<Tuned> {
        let n = find_node(&self.nodes, id)?;
        let specs = specs(Some(n.kind));
        let inputs = self.instance_inputs.get(id);
        let mut params: Vec<(&'static str, Param)> = values
            .iter()
            .map(|&(k, v)| {
                if (n.motion_path.is_some() && matches!(k, "x" | "y" | "position"))
                    || (k == "motionProgress" && n.motion_path.is_none())
                {
                    return None;
                }
                // a param that can be keyed, or a colour, is read again every frame; the others (timing, layout, a
                // seed) are worked out once when the composition is read
                let spec = specs
                    .iter()
                    .find(|s| s.name == k && (s.keys || s.ty == Type::Color))?;
                // a component's input is read inside it, not off the element
                if inputs.is_some_and(|i| i.contains_key(k)) {
                    return None;
                }
                // one keyframe of a keyed param changed: its value, or its moment
                if let serde_json::Value::Object(o) = v {
                    let edit = o.get("key")?;
                    return Some((spec.name, edit_key(n.props.get(spec.name)?, edit)?));
                }
                let param = match (spec.ty, v) {
                    (Type::PathData, serde_json::Value::String(d)) => Param::Fixed(Value::Path(
                        Arc::new(BezPath::from_svg(d).ok()?),
                        path_key(d),
                    )),
                    (Type::Number, serde_json::Value::Number(n)) => {
                        let n = n.as_f64().filter(|n| n.is_finite())?;
                        if spec.range.is_some_and(|(lo, hi)| n < lo || n > hi) {
                            return None;
                        }
                        Param::Fixed(Value::Num(n))
                    }
                    (Type::Bool, serde_json::Value::Bool(b)) => Param::Fixed(Value::Bool(*b)),
                    (Type::Color, serde_json::Value::String(c))
                        if crate::paint::Gradient::is_gradient(c)
                            || tokens::reference(c).is_some()
                            || light_dark(c).is_some() =>
                    {
                        return None;
                    }
                    (Type::Color, serde_json::Value::String(c))
                        if c == "none"
                            || crate::color(c).is_some()
                            || ::color::parse_color(c.trim()).is_ok() =>
                    {
                        Param::Fixed(Value::Str(c.trim().to_owned()))
                    }
                    // a point, as a camera's target: still, one key with nothing to travel
                    (Type::Motion, serde_json::Value::Array(a)) if (2..=3).contains(&a.len()) => {
                        let mut p = [0.0; 3];
                        for (i, v) in a.iter().enumerate() {
                            p[i] = v.as_f64().filter(|n| n.is_finite())?;
                        }
                        Param::Path(Arc::new(Motion {
                            keys: vec![PathKey::new(0.0, p, Ease::Linear)],
                            dims: a.len(),
                        }))
                    }
                    _ => return None,
                };
                Some((spec.name, param))
            })
            .collect::<Option<_>>()?;
        let mut was = vec![];
        set_in(&mut self.nodes, id, &mut |n| {
            for (k, p) in params.drain(..) {
                was.push((k, n.props.insert(k, p)));
            }
        });
        Some(Tuned {
            id: id.to_string(),
            was,
        })
    }

    /// Gives an element back the params `tune` replaced (untune them in the reverse order they were tuned).
    pub fn untune(&mut self, tuned: Tuned) {
        let Tuned { id, mut was } = tuned;
        set_in(&mut self.nodes, &id, &mut |n| {
            for (k, p) in was.drain(..).rev() {
                match p {
                    Some(p) => n.props.insert(k, p),
                    None => n.props.remove(k),
                };
            }
        });
    }
}

/// `keys` with keyframes changed: `edit` is one change or a list of them (`{ at, value?, to? }`: the keyframe at moment
/// `at` on the element's own clock as the source writes it, given `value` and moved to `to`; each `at` names a keyframe
/// as it was, before any of them moved). None when one has no keyframe there or its value does not fit it.
fn edit_key(keys: &Param, edit: &serde_json::Value) -> Option<Param> {
    let edits: Vec<&serde_json::Value> = match edit {
        serde_json::Value::Array(list) => list.iter().collect(),
        one => vec![one],
    };
    // (keyframe at, moved to, value) for each change
    let mut changes = vec![];
    for e in &edits {
        let at = e.get("at")?.as_f64()?;
        let to = match e.get("to") {
            Some(t) => Some(t.as_f64().filter(|t| t.is_finite())?),
            None => None,
        };
        changes.push((at, to, e.get("value")));
    }
    // each change's keyframe, found among the keyframes as they were
    fn which(
        times: &[f64],
        changes: &[(f64, Option<f64>, Option<&serde_json::Value>)],
    ) -> Option<Vec<usize>> {
        let found: Vec<usize> = changes
            .iter()
            .map(|(at, ..)| times.iter().position(|t| (t - at).abs() < 1e-6))
            .collect::<Option<_>>()?;
        let mut seen = found.clone();
        seen.sort_unstable();
        seen.dedup();
        (seen.len() == found.len()).then_some(found)
    }
    match keys {
        Param::Keys(keys) => {
            let mut keys = keys.clone();
            let times: Vec<f64> = keys.iter().map(|k| k.at).collect();
            for ((i, (_, to, value)), edit) in which(&times, &changes)?
                .into_iter()
                .zip(&changes)
                .zip(&edits)
            {
                if edit.get("copy").and_then(|v| v.as_bool()) == Some(true) {
                    keys.push(keys[i].clone());
                }
                let k = &mut keys[i];
                if let Some(v) = value {
                    k.value = v.as_f64().filter(|v| v.is_finite())?;
                    k.live = None;
                }
                if let Some(to) = to {
                    k.at = *to;
                }
            }
            keys.sort_by(|a, b| a.at.total_cmp(&b.at));
            if keys.windows(2).any(|w| (w[1].at - w[0].at).abs() < 1e-6) {
                return None;
            }
            Some(Param::Keys(keys))
        }
        Param::Path(m) => {
            let mut m = (**m).clone();
            let times: Vec<f64> = m.keys.iter().map(|k| k.at).collect();
            for ((i, (_, to, value)), edit) in which(&times, &changes)?
                .into_iter()
                .zip(&changes)
                .zip(&edits)
            {
                if edit.get("copy").and_then(|v| v.as_bool()) == Some(true) {
                    m.keys.push(m.keys[i].clone());
                }
                let k = &mut m.keys[i];
                if let Some(v) = value {
                    let p = v.as_array().filter(|p| p.len() == m.dims)?;
                    for (c, n) in p.iter().enumerate() {
                        k.value[c] = n.as_f64().filter(|n| n.is_finite())?;
                    }
                }
                if let Some(to) = to {
                    k.at = *to;
                }
            }
            m.keys.sort_by(|a, b| a.at.total_cmp(&b.at));
            if m.keys.windows(2).any(|w| (w[1].at - w[0].at).abs() < 1e-6) {
                return None;
            }
            Some(Param::Path(Arc::new(m)))
        }
        _ => None,
    }
}

/// The element `id` among `nodes`, at any depth.
// The Studio qualifies a repeated node id with its layer. An imported component's
// children already carry the full id, so try that spelling first.
fn local_id<'a>(parent: &Node, id: &'a str) -> Option<&'a str> {
    id.strip_prefix(&parent.id)?.strip_prefix('/')
}

fn find_node<'a>(nodes: &'a [Node], id: &str) -> Option<&'a Node> {
    nodes.iter().find_map(|n| {
        if n.id == id {
            Some(n)
        } else {
            find_node(&n.children, id).or_else(|| find_node(&n.children, local_id(n, id)?))
        }
    })
}

/// Runs `set` on the element `id` among `nodes` (at any depth), then refreshes what was worked out from it: its own
/// and its containers' memos (an outline is its own and everything under it), and the copies of it that the layers
/// following it (`parent`) hold. Whether there was one.
fn set_in(nodes: &mut [Node], id: &str, set: &mut dyn FnMut(&mut Node)) -> bool {
    let Some(at) = nodes.iter().position(|n| n.id == id) else {
        return nodes.iter_mut().any(|n| {
            let found = set_in(&mut n.children, id, set)
                || local_id(n, id).is_some_and(|local| set_in(&mut n.children, local, set));
            if found {
                n.memo = Memo::default();
            }
            found
        });
    };
    set(&mut nodes[at]);
    nodes[at].memo = Memo::default();
    // a layer follows a copy of its parent (chain), made when the composition was read: made again from the siblings
    fn again(up: &Arc<Node>, nodes: &[Node]) -> Arc<Node> {
        let Some(n) = nodes.iter().find(|n| n.id == up.id) else {
            return up.clone();
        };
        let mut copy = n.clone();
        copy.children.clear();
        copy.bind_placement(up.placement_source().map(|p| again(p, nodes)));
        Arc::new(copy)
    }
    if nodes.iter().any(|n| n.placement_source().is_some()) {
        let fresh: Vec<Option<Arc<Node>>> = nodes
            .iter()
            .map(|n| n.placement_source().map(|p| again(p, nodes)))
            .collect();
        for (n, p) in nodes.iter_mut().zip(fresh) {
            n.bind_placement(p);
        }
    }
    true
}

impl Comp {
    /// When frame `n` starts, in seconds: from the exact rate, so frame 1798 of a 29.97 film is where it should be.
    pub fn time_of(&self, n: i64) -> f64 {
        self.rate.seconds(n)
    }

    /// How many frames the composition has: every frame that starts before its end.
    pub fn frames(&self) -> i64 {
        let end = ticks(self.duration);
        if end <= 0 {
            0
        } else {
            self.rate.frame_at(end - 1) + 1
        }
    }
}

impl Comp {
    fn as_component(self) -> Component {
        let num = |v: f64| Param::Fixed(Value::Num(v));
        let mut children = vec![];
        if let Some(bg) = self.background.filter(|b| b != "transparent") {
            children.push(Node {
                parent: None,
                motion_path: None,
                matte: None,
                given: None,
                effect_pass: false,
                effect_picture: false,
                track: String::new(),
                page_words: vec![],
                whole: false,
                memo: Memo::default(),
                id: "ground".into(),
                kind: Kind::Rect,
                props: Props::from_iter([
                    ("x", num(self.width / 2.0)),
                    ("y", num(self.height / 2.0)),
                    ("w", num(self.width)),
                    ("h", num(self.height)),
                    ("fill", Param::Fixed(Value::Str(bg))),
                ]),
                children: vec![],
            });
        }
        children.extend(self.nodes);
        let mut props = Props::from_iter([
            ("w", num(self.width)),
            ("h", num(self.height)),
            ("clip", Param::Fixed(Value::Bool(true))),
            ("duration", num(self.duration)),
            ("fps", num(self.fps)),
        ]);
        if let Some(space) = self.blend_space {
            props.insert(SRGB, Param::Fixed(Value::Bool(space == BlendSpace::Srgb)));
        }
        Component {
            params: vec![],
            filter: false,
            composition: None,
            body: vec![Node {
                parent: None,
                motion_path: None,
                matte: None,
                given: None,
                effect_pass: false,
                effect_picture: false,
                track: String::new(),
                page_words: vec![],
                whole: false,
                memo: Memo::default(),
                id: self.id,
                kind: Kind::Group,
                props,
                children,
            }],
        }
    }
}

impl Node {
    /// This element in an instance: its id under the instance's, each parameter it names given the instance's value.
    fn filled(&self, prefix: &str, nums: &[Expr], texts: &[TextArg]) -> Node {
        let id = format!("{prefix}/{}", self.id);
        let (children, given) = match &self.given {
            None => (Node::filled_all(&self.children, prefix, nums, texts), None),
            // an instance that waited for a word: made again from its own file, with what it is given filled in
            Some(g) => {
                let own: Vec<Expr> = g.nums.iter().map(|e| e.fill(nums, texts, prefix)).collect();
                let words: Vec<TextArg> = g
                    .texts
                    .iter()
                    .map(|a| match &a.track {
                        Some(Param::Arg(i)) => texts.get(*i).cloned().unwrap_or_default(),
                        track => TextArg {
                            base: a.base.clone(),
                            track: track
                                .as_ref()
                                .map(|p| self.filled_param("", p, prefix, nums, texts)),
                        },
                    })
                    .collect();
                (
                    Node::filled_all(&g.body, &id, &own, &words),
                    Given::waiting(g.body.clone(), own, words),
                )
            }
        };
        Node {
            parent: None,
            motion_path: None,
            matte: None,
            given,
            effect_pass: self.effect_pass,
            effect_picture: self.effect_picture,
            track: self.track.clone(),
            page_words: self.page_words.clone(),
            whole: self.whole,
            memo: Memo::default(),
            id,
            kind: self.kind,
            props: self
                .props
                .iter()
                .map(|(k, v)| (*k, self.filled_param(k, v, prefix, nums, texts)))
                .collect(),
            children,
        }
    }

    /// One of its values in an instance: each parameter it names given the instance's value.
    fn filled_param(
        &self,
        k: &str,
        v: &Param,
        prefix: &str,
        nums: &[Expr],
        texts: &[TextArg],
    ) -> Param {
        match v {
            // Settle resolves references among the qualified ids of this instance.
            Param::Fixed(Value::Str(id))
                if (matches!(k, "parent" | "motionPath" | "matte")
                    || (self.kind == Kind::Camera && matches!(k, "focusOn" | "follow")))
                    && !id.is_empty() =>
            {
                Param::Fixed(Value::Str(format!("{prefix}/{id}")))
            }
            Param::Expr(p)
                if p.uses_arg
                    && let Some(Expr::Arg(i)) = p.written()
                    && let Some(Expr::Num(n)) = nums.get(*i)
                    && specs(Some(self.kind))
                        .iter()
                        .any(|s| s.name == k && s.ty == Type::Bool) =>
            {
                Param::Fixed(Value::Bool(truthy(*n)))
            }
            Param::Expr(p) => Param::Expr(p.filled(nums, texts, prefix)),
            Param::PathOf(f) => f.map(|p| p.filled(nums, texts, prefix)),
            Param::Pick(p) => Param::Pick(Arc::new((p.0.filled(nums, texts, prefix), p.1.clone()))),
            Param::ColorFn(c) => {
                fn fill(
                    n: &Node,
                    k: &str,
                    c: &ColorExpr,
                    prefix: &str,
                    nums: &[Expr],
                    texts: &[TextArg],
                ) -> ColorExpr {
                    let f = |p: &Program| p.filled(nums, texts, prefix);
                    match c {
                        ColorExpr::Of(p) => {
                            ColorExpr::Of(n.filled_param(k, p, prefix, nums, texts))
                        }
                        ColorExpr::Hsl(p) => ColorExpr::Hsl(p.each_ref().map(f)),
                        ColorExpr::Oklch(p) => ColorExpr::Oklch(p.each_ref().map(f)),
                        ColorExpr::Rgb(p) => ColorExpr::Rgb(p.each_ref().map(f)),
                        ColorExpr::Mix(a, b, w) => ColorExpr::Mix(
                            Box::new(fill(n, k, a, prefix, nums, texts)),
                            Box::new(fill(n, k, b, prefix, nums, texts)),
                            f(w),
                        ),
                        ColorExpr::If(test, a, b) => ColorExpr::If(
                            f(test),
                            Box::new(fill(n, k, a, prefix, nums, texts)),
                            Box::new(fill(n, k, b, prefix, nums, texts)),
                        ),
                    }
                }
                Param::ColorFn(Arc::new(fill(self, k, c, prefix, nums, texts)))
            }
            Param::Arg(i) => {
                if let Some(track) = texts.get(*i).and_then(|a| a.track.as_ref()) {
                    return track.clone();
                }
                let v = texts.get(*i).map(|a| a.base.clone()).unwrap_or_default();
                let path = specs(Some(self.kind))
                    .iter()
                    .any(|s| s.name == k && s.ty == Type::PathData);
                match path.then(|| BezPath::from_svg(&v)) {
                    Some(Ok(p)) => Param::Fixed(Value::Path(Arc::new(p), path_key(&v))),
                    Some(Err(_)) => {
                        Param::Fixed(Value::Path(Arc::new(BezPath::new()), path_key("")))
                    }
                    None => Param::Fixed(Value::Str(v)),
                }
            }
            Param::ColorIf(c) => {
                let (test, a, b) = &**c;
                let test = test.filled(nums, texts, prefix);
                let a = self.filled_param(k, a, prefix, nums, texts);
                let b = self.filled_param(k, b, prefix, nums, texts);
                // known in the instance: the colour it picks
                if !test.uses_t
                    && !test.uses_i
                    && !test.uses_arg
                    && !test.uses_u
                    && !test.reads_layout
                {
                    if test.run(0.0, 0.0) != 0.0 { a } else { b }
                } else {
                    Param::ColorIf(Arc::new((test, a, b)))
                }
            }
            v => v.clone(),
        }
    }

    /// Elements in an instance, each `map` drawn once for each item of its list.
    fn filled_all(nodes: &[Node], prefix: &str, nums: &[Expr], texts: &[TextArg]) -> Vec<Node> {
        let mut out = vec![];
        for n in nodes {
            if n.id != EACH {
                out.push(n.filled(prefix, nums, texts));
                continue;
            }
            let at = |k: &str| match n.props.get(k) {
                Some(Param::Fixed(Value::Num(v))) => *v as usize,
                _ => 0,
            };
            let (list, slot) = (at("list"), at("slot"));
            let Some(template) = n.children.first() else {
                continue;
            };
            let mut own = HashSet::new();
            template.ids(&mut own);
            let items = texts.get(list).map(|a| a.base.clone()).unwrap_or_default();
            for (k, item) in list_items(&items).into_iter().enumerate() {
                let (nums, texts) = with_item(nums, texts, slot, item, k);
                out.push(template.copied(&own, k).filled(prefix, &nums, &texts));
            }
        }
        out
    }

    /// The ids of what the `map`s in it draw.
    fn listed(&self, out: &mut HashSet<String>) {
        for c in &self.children {
            if self.id == EACH {
                c.ids(out);
            } else {
                c.listed(out);
            }
        }
    }

    fn ids(&self, out: &mut HashSet<String>) {
        out.insert(self.id.clone());
        self.children.iter().for_each(|c| c.ids(out));
    }

    /// Copy n of a `map`'s template: each id, and each size it reads of an element of the template, with `-n` after it.
    fn copied(&self, own: &HashSet<String>, n: usize) -> Node {
        Node {
            parent: None,
            motion_path: None,
            matte: None,
            given: self.given.as_ref().map(|g| {
                Arc::new(Given {
                    body: g.body.clone(),
                    nums: g
                        .nums
                        .iter()
                        .map(|e| e.copy_ids(&|id| own.contains(id), n))
                        .collect(),
                    texts: g.texts.clone(),
                })
            }),
            effect_pass: self.effect_pass,
            effect_picture: self.effect_picture,
            track: self.track.clone(),
            page_words: self.page_words.clone(),
            whole: self.whole,
            memo: Memo::default(),
            id: format!("{}-{n}", self.id),
            kind: self.kind,
            props: self
                .props
                .iter()
                .map(|(k, v)| {
                    let v = match v {
                        Param::Fixed(Value::Str(id))
                            if (matches!(*k, "motionPath" | "matte")
                                || (self.kind == Kind::Camera
                                    && matches!(*k, "focusOn" | "follow")))
                                && own.contains(id) =>
                        {
                            Param::Fixed(Value::Str(format!("{id}-{n}")))
                        }
                        Param::Expr(p) => Param::Expr(p.copied(&|id| own.contains(id), n)),
                        Param::PathOf(f) => f.map(|p| p.copied(&|id| own.contains(id), n)),
                        v => v.clone(),
                    };
                    (*k, v)
                })
                .collect(),
            children: self.children.iter().map(|c| c.copied(own, n)).collect(),
        }
    }

    /// a split text's units, each at its own time
    /// how its text splits into units: "chars" or "words"; "auto" splits each Chinese, Japanese or Korean character
    /// on its own and other text by word, so it comes to "chars" or "words" unless the text mixes them
    fn split(&self, t: At) -> Option<String> {
        let split = self.str("split")?;
        Some(if split == "auto" {
            let text = self.text(t);
            let cjk = text.chars().filter(|&c| is_cjk(c)).count();
            if cjk == 0 {
                "words".into()
            } else if cjk == text.chars().filter(|c| !c.is_whitespace()).count() {
                "chars".into()
            } else {
                split
            }
        } else {
            split
        })
    }

    /// How many lines a text split by line is laid out in: by the painter while a frame is drawn, otherwise by its
    /// written line breaks.
    fn line_count(&self, t: At, text: &str) -> usize {
        let cx = CX.get();
        if cx.is_null() || PROBING.get() {
            return text.split('\n').count();
        }
        // laid out without its units (which this counts), as the painter lays it out to find them
        PROBING.set(true);
        let probe = self.own_text_item(Place::ORIGIN, t);
        PROBING.set(false);
        // SAFETY: as in `laid_of`: the pointer is set only while the `Cx` it points at is borrowed by the frame
        let cx = unsafe { &*(cx as *const Cx) };
        unit_runs(text, "lines", |r| cx.span_box(&probe, r)).len()
    }

    /// When each of a split text's `n` units starts after the first, in seconds: `stagger` a step, the steps counted
    /// from where `staggerFrom` starts (the middle out for `center`, the ends in for `edges`, a shuffle by
    /// `staggerSeed` for `random`), spread over the steps by `staggerEase`.
    fn unit_delays(&self, t: At, n: usize) -> Vec<f64> {
        let each = self.num("stagger", t, 1.0 / 30.0);
        let from = self.str("staggerFrom");
        let last = n.saturating_sub(1);
        // how many steps out from the middle: the two middle units of an even count both go first
        let out = |i: usize| (2 * i).abs_diff(last) / 2;
        let (steps, rank): (usize, Box<dyn Fn(usize) -> usize>) = match from.as_deref() {
            Some("end") => (last, Box::new(move |i| last - i)),
            Some("center") => (last / 2, Box::new(out)),
            Some("edges") => (last / 2, Box::new(move |i| last / 2 - out(i))),
            Some("random") => {
                let seed = self.num("staggerSeed", t, 0.0).round() as i64 as u64;
                let mut order: Vec<usize> = (0..n).collect();
                order.sort_by(|&a, &b| {
                    let key = |i: usize| mix64(seed.wrapping_mul(0x1000_0001) ^ ((i as u64) << 3));
                    key(a).total_cmp(&key(b)).then(a.cmp(&b))
                });
                let mut rank = vec![0; n];
                for (r, &i) in order.iter().enumerate() {
                    rank[i] = r;
                }
                (last, Box::new(move |i| rank[i]))
            }
            _ => (last, Box::new(|i| i)),
        };
        let ease = self
            .str("staggerEase")
            .and_then(|e| Ease::token(&e).or_else(|| Ease::named(&e)));
        let spread = |u: f64| match &ease {
            Some(Ease::Curve(c)) => c.at(u),
            Some(Ease::CubicBezier(b)) => crate::eval::ease::bezier(u, *b),
            _ => u,
        };
        let even = !matches!(ease, Some(Ease::Curve(_) | Ease::CubicBezier(_)));
        (0..n)
            .map(|i| match steps {
                0 => 0.0,
                // evenly: whole steps, exactly as a stagger always timed them
                _ if even => each * rank(i) as f64,
                _ => each * steps as f64 * spread(rank(i) as f64 / steps as f64),
            })
            .collect()
    }

    fn units(&self, t: At) -> Vec<crate::scene::UnitLook> {
        let Some(split) = self.split(t) else {
            return vec![];
        };
        let text = self.text(t);
        let n = if split == "words" {
            text.split_whitespace().count()
        } else if split == "lines" {
            self.line_count(t, &text)
        } else if split == "auto" {
            TextFn::Units.of(&text) as usize
        } else {
            text.chars().filter(|c| !c.is_whitespace()).count()
        };
        let delays = self.unit_delays(t, n);
        // a look written `(t, u, units) => …` times each unit itself; otherwise unit u is the look `stagger` later
        let own = [
            "unitY",
            "unitScale",
            "unitOpacity",
            "unitBlur",
            "unitWeight",
            "unitGlyph",
            "unitRotateX",
        ]
        .iter()
        .any(|k| matches!(self.prop(k), Some(Param::Expr(p)) if p.uses_u));
        (0..n)
            .map(|i| {
                let at = At {
                    t: if own { t.t } else { t.t - delays[i] },
                    unit: [i as f64, n as f64],
                    ..t
                };
                crate::scene::UnitLook {
                    dy: self.num("unitY", at, 0.0),
                    scale: self.num("unitScale", at, 1.0),
                    opacity: self.num("unitOpacity", at, 1.0),
                    blur: self.num("unitBlur", at, 0.0),
                    weight: self
                        .props
                        .contains_key("unitWeight")
                        .then(|| self.num("unitWeight", at, 700.0)),
                    rotate_x: self
                        .props
                        .contains_key("unitRotateX")
                        .then(|| self.num("unitRotateX", at, 0.0)),
                    glyph: self
                        .props
                        .contains_key("unitGlyph")
                        .then(|| self.num("unitGlyph", at, -1.0).floor().clamp(-2.0, 1e6) as i32),
                }
            })
            .collect()
    }

    /// How soft it is drawn, px in its container: its own `blur` as it is scaled, and the depth of field of the camera
    /// that sees it (core/depth.ts lensBlur; a flat camera blurs `aperture` px for each unit of z away from focus).
    fn blur(&self, t: At, flat: Option<Cam>) -> f64 {
        if matches!(
            self.kind,
            Kind::Camera
                | Kind::Null
                | Kind::Audio
                | Kind::SoundEffect
                | Kind::Grade
                | Kind::Blur
                | Kind::Glow
                | Kind::Shadow
                | Kind::Displace
        ) {
            return 0.0;
        }
        let own = self.num("blur", t, 0.0);
        let own = if own > 0.0 {
            own * self.place(t).scale.abs()
        } else {
            0.0
        };
        let seen = !self.fixed() && (self.kind != Kind::Group || self.placed());
        // a line in depth is blurred piece by piece, each at its own distance
        let seen = seen && !(self.points().is_some() && t.cam.is_some());
        let z = match t.cam {
            Some(cam) => {
                let [x, y, z] = self.world(t);
                cam.depth_z(x, y, z)
            }
            None => self.world_z(t),
        };
        let lens = match (t.cam, flat) {
            (Some(cam), _) if seen && cam.aperture > 0.0 => cam.lens_blur(z),
            (None, Some(cam)) if seen && cam.aperture > 0.0 => {
                (cam.aperture * (z - cam.focus).abs()).min(120.0)
            }
            _ => 0.0,
        };
        // blurs one over another spread as the root of their squares
        own.hypot(lens)
    }

    fn points(&self) -> Option<&Arc<Vec<[f64; 3]>>> {
        match self.prop("points") {
            Some(Param::Fixed(Value::Points(p))) => Some(p),
            _ => None,
        }
    }

    /// A line through points in depth, seen through a perspective camera: each point placed (x, y, z, scale) and
    /// projected, its stroke as wide as each point's distance draws it, drawn from trimStart to trimEnd of its length in
    /// space. In pieces along its length (as core/depth.ts paints it), each an outline to fill in the container's units
    /// with the depth-of-field blur of its own distance.
    fn line_in_depth(&self, t: At, cam: Cam) -> Vec<(BezPath, f64)> {
        let pts = self.points().unwrap();
        let (k, kz, o) = (
            self.num("scale", t, 1.0),
            self.num("scale", t, 1.0) * self.num("scaleZ", t, 1.0),
            [
                self.num("x", t, 0.0) + t.dx,
                self.num("y", t, 0.0) + t.dy,
                self.num("z", t, 0.0),
            ],
        );
        let offset = |name, axis: usize| {
            self.prop(name).map_or(0., |_| {
                pts.iter().map(|q| q[axis]).reduce(f64::min).unwrap_or(0.) + self.num(name, t, 0.)
            })
        };
        let (ax, ay) = (offset("anchorX", 0), offset("anchorY", 1));
        let world: Vec<[f64; 3]> = pts
            .iter()
            .map(|q| {
                [
                    o[0] + (q[0] - ax) * k,
                    o[1] + (q[1] - ay) * k,
                    t.deep(o[2] + q[2] * kz),
                ]
            })
            .collect();
        if world.len() < 2 {
            return vec![];
        }
        // length along it at each point
        let mut at = vec![0.0];
        for w in world.windows(2) {
            let d = ((w[1][0] - w[0][0]).powi(2)
                + (w[1][1] - w[0][1]).powi(2)
                + (w[1][2] - w[0][2]).powi(2))
            .sqrt();
            at.push(at.last().unwrap() + d);
        }
        let total = *at.last().unwrap();
        if total <= 0.0 {
            return vec![];
        }
        // Depth ordering still partitions the line by physical distance. Map a
        // segment parameter onto that same distance before clipping the pieces.
        let parameter = self.trim_by_parameter();
        let distance = |u: f64| {
            if !parameter {
                return u * total;
            }
            let pos = u * (at.len() - 1) as f64;
            let i = (pos as usize).min(at.len() - 2);
            at[i] + (pos - i as f64) * (at[i + 1] - at[i])
        };
        let point = |s: f64| {
            let i = at.partition_point(|&x| x < s).clamp(1, world.len() - 1);
            let span = at[i] - at[i - 1];
            let u = if span > 0.0 {
                ((s - at[i - 1]) / span).clamp(0.0, 1.0)
            } else {
                0.0
            };
            let (p, q) = (world[i - 1], world[i]);
            [
                p[0] + (q[0] - p[0]) * u,
                p[1] + (q[1] - p[1]) * u,
                p[2] + (q[2] - p[2]) * u,
            ]
        };
        let half = self.num("strokeWidth", t, 8.0) * k / 2.0;
        let n = (total / 60.0).ceil().clamp(1.0, 96.0) as usize;
        let only = PIECE.with(|c| c.get());
        let mut out = vec![];
        for (start, end) in trim::intervals(
            self.num("trimStart", t, 0.0),
            self.num("trimEnd", t, 1.0),
            self.num("trimOffset", t, 0.0),
        ) {
            let (a, b) = (distance(start.min(end)), distance(start.max(end)));
            for index in 0..n {
                let p = if start > end { n - 1 - index } else { index };

                if only.is_some_and(|q| q != p) {
                    continue;
                }
                let (s0, s1) = (
                    a.max(p as f64 / n as f64 * total),
                    b.min((p + 1) as f64 / n as f64 * total),
                );
                if s1 - s0 < 1e-6 {
                    continue;
                }
                let mut piece = vec![point(s0)];
                piece.extend(
                    world
                        .iter()
                        .zip(&at)
                        .filter(|(_, x)| **x > s0 && **x < s1)
                        .map(|(q, _)| *q),
                );
                piece.push(point(s1));
                if start > end {
                    piece.reverse();
                }
                let seen: Vec<(f64, f64, f64)> = piece
                    .iter()
                    .map(|q| {
                        let (x, y, s, v) = cam.project(q[0], q[1], q[2]);
                        (x, y, if v > 0.0 { half * s } else { 0.0 })
                    })
                    .collect();
                let mean_z = piece.iter().map(|q| q[2]).sum::<f64>() / piece.len() as f64;
                out.push((stroke_outline(&seen), cam.lens_blur(mean_z)));
            }
        }
        out
    }

    /// Read on a clock `s` seconds earlier than the one it was written on (it is in something that starts `s` into
    /// its container's time): its values, its own start, and what it holds; a group's own time takes what it holds
    /// along with it.
    fn later(&mut self, s: Start) {
        let timed = timed_kind(self.kind);
        for (k, v) in self.props.iter_mut() {
            match (*k, &*v) {
                ("start", Param::Fixed(Value::Num(at))) if timed => {
                    *v = Param::Fixed(Value::Num(s.later(*at)));
                }
                ("start" | "duration", _) if timed => {}
                _ if life_curve(k) => {}
                _ => *v = retimed(v, s),
            }
        }
        if self.kind == Kind::Group {
            if !self.props.contains_key("start") {
                self.props
                    .insert("start", Param::Fixed(Value::Num(s.seconds)));
            }
        } else {
            for c in &mut self.children {
                c.later(s);
            }
        }
        self.memo = Memo::default();
    }

    fn has_video(&self) -> bool {
        self.kind == Kind::Video || self.children.iter().any(Node::has_video)
    }

    fn has_picture(&self) -> bool {
        self.kind == Kind::Image || self.children.iter().any(Node::has_picture)
    }

    fn may_read_backdrop(&self) -> bool {
        let reads = |v: &Value| !matches!(v, Value::Str(s) if ["normal", "screen", "add"].contains(&s.as_str()));
        let own = match self.prop("blend") {
            None => false,
            Some(Param::Fixed(v)) => reads(v),
            Some(Param::Steps(steps)) => steps.iter().any(|(_, v)| reads(v)),
            Some(_) => true,
        };
        own || self.children.iter().any(Node::may_read_backdrop)
    }

    /// whether it is drawn and laid out now: `when` true (not 0), or no `when`
    fn drawn(&self, t: At) -> bool {
        // nothing of it outside its own time, from `start` for `duration` (a trim's `start` is a share of its path)
        if self.kind != Kind::Trim
            && let Some(start) = self.window_start()
            && (t.t < start || t.t >= shifted(start, self.num("duration", t, f64::INFINITY), t.fps))
        {
            return false;
        }
        !self.props.contains_key("when") || truthy(self.num("when", t, 1.0))
    }

    /// Groups and cameras start at zero even without an explicit window.
    #[inline(always)]
    fn window_start(&self) -> Option<f64> {
        match (self.prop("start"), self.prop("duration")) {
            (None, None) if !matches!(self.kind, Kind::Group | Kind::Camera) => None,
            (Some(Param::Fixed(Value::Num(s))), _) => Some(*s),
            _ => Some(0.0),
        }
    }

    /// The time it shows at `t` (on its parent's clock) when it starts at `start`: its `time` as written (a time
    /// remap), else `offset` plus its `speed` integrated from `start` to `t`, so a keyed speed ramps the source
    /// rather than jumping it, and a speed of 0 holds a frame (docs/decisions/media.md#speed). A speed worked out by
    /// an expression or read live is taken as it is now over the whole stretch, as before.
    pub(crate) fn own_time(&self, t: At, start: f64) -> f64 {
        if self.props.contains_key("time") {
            return self.num("time", t, 0.0);
        }
        let ran = match self.prop("speed") {
            None => shifted(t.t, -start, t.fps),
            Some(Param::Keys(keys)) if keys.iter().all(|k| k.live.is_none()) => {
                crate::eval::keys::integral(keys, start, t.t)
            }
            Some(_) => shifted(t.t, -start, t.fps) * self.num("speed", t, 1.0),
        };
        shifted(ran, self.num("offset", t, 0.0), t.fps)
    }

    /// Whether what it holds plays at its own pace: no time remap, and a speed of 1 throughout.
    pub(crate) fn same_speed(&self) -> bool {
        !self.props.contains_key("time")
            && match self.prop("speed") {
                None => true,
                Some(Param::Fixed(Value::Num(v))) => *v == 1.0,
                Some(Param::Keys(keys)) => keys.iter().all(|k| k.live.is_none() && k.value == 1.0),
                Some(_) => false,
            }
    }

    /// a group's time for its children, as it draws them
    fn group_time(&self, t: At) -> At {
        let t = self.stretched(t);
        let start = self.num("start", t, 0.0);
        let inner_t = self.own_time(t, start);
        let fps = self.num("fps", t, 0.0);
        if fps > 0.0 {
            let rate = Rate::from_f64(fps);
            At {
                t: on_frame(rate, inner_t),
                fps: rate.fps(),
                ..t
            }
        } else {
            At { t: inner_t, ..t }
        }
    }

    /// What a group not placed itself holds is read stretched in depth by its `scaleZ` (a placed group is drawn flat).
    fn stretched(&self, t: At) -> At {
        if self.kind != Kind::Group || self.placed() || !self.props.contains_key("scaleZ") {
            return t;
        }
        At {
            depth: Some(t.deep(self.num("scaleZ", t, 1.0))),
            ..t
        }
    }

    /// whether it is drawn in front (`front` above 0): its own, or for a group that is not placed, that of the first of
    /// its elements that says
    fn in_front(&self, t: At) -> bool {
        if self.props.contains_key("front") {
            return self.num("front", t, 0.0) > 0.0;
        }
        let inner = self.group_time(t);
        self.kind == Kind::Group
            && !self.placed()
            && self.children.iter().any(|c| c.in_front(inner))
    }

    /// Whether it is a `<Group>` that only folds rows: it has no place, time, mask or blend of its own, so what it holds
    /// is as much its container's. One that holds a camera, or an adjustment (which changes only what is beside it),
    /// keeps that to itself.
    fn folds(&self) -> bool {
        self.kind == Kind::Group
            && !self.whole
            && !self.effect_pass
            && !self.effect_picture
            && !self.children.is_empty()
            && self.matte.is_none()
            && self.parent.is_none()
            && self
                .props
                .keys()
                .all(|k| *k == "when" || SWITCHES.contains(k))
            && !self
                .children
                .iter()
                .any(|c| c.kind == Kind::Camera || c.adjusts())
    }

    /// The line in depth this element draws, if it is one or holds only one in a group that is not placed itself.
    fn line(&self, t: At) -> Option<(&Node, At)> {
        if self.kind == Kind::Path && self.points().is_some_and(|p| p.len() > 1) && !self.fixed() {
            return Some((self, t));
        }
        if self.kind == Kind::Group && !self.placed() && self.children.len() == 1 {
            return self.children[0].line(self.group_time(t));
        }
        None
    }

    /// The depth of each piece a line in depth is drawn in (as `line_in_depth` cuts it), for ordering each piece
    /// among the other elements on its own: a line can pass behind one card and in front of the next.
    fn piece_depths(&self, t: At) -> Vec<f64> {
        let pts = self.points().unwrap();
        let (k, z) = (self.num("scale", t, 1.0), self.num("z", t, 0.0));
        let kz = k * self.num("scaleZ", t, 1.0);
        // its length along it as `line_in_depth` measures it, in its container (depth stretched by scaleZ)
        let at: Vec<f64> = std::iter::once(0.0)
            .chain(pts.windows(2).scan(0.0, |acc, w| {
                *acc += ((k * (w[1][0] - w[0][0])).powi(2)
                    + (k * (w[1][1] - w[0][1])).powi(2)
                    + (kz * (w[1][2] - w[0][2])).powi(2))
                .sqrt();
                Some(*acc)
            }))
            .collect();
        let total = *at.last().unwrap();
        let n = (total / 60.0).ceil().clamp(1.0, 96.0) as usize;
        let z_at = |s: f64| {
            let i = at.partition_point(|&x| x < s).clamp(1, pts.len() - 1);
            let span = at[i] - at[i - 1];
            let u = if span > 0.0 {
                ((s - at[i - 1]) / span).clamp(0.0, 1.0)
            } else {
                0.0
            };
            t.deep(z + kz * (pts[i - 1][2] + (pts[i][2] - pts[i - 1][2]) * u))
        };
        (0..n)
            .map(|p| {
                let (s0, s1) = (
                    p as f64 / n as f64 * total,
                    (p + 1) as f64 / n as f64 * total,
                );
                let mut zs = vec![z_at(s0)];
                zs.extend(
                    at.iter()
                        .zip(pts.iter())
                        .filter(|(x, _)| **x > s0 && **x < s1)
                        .map(|(_, q)| t.deep(z + kz * q[2])),
                );
                zs.push(z_at(s1));
                zs.iter().sum::<f64>() / zs.len() as f64
            })
            .collect()
    }

    /// whether it has a place of its own, rather than its container's
    fn placed(&self) -> bool {
        if self.placement_source().is_some() || self.prop("threeD").is_some() {
            return true;
        }
        // scaleZ alone leaves a group seen through: it stretches the depth of what it holds (`stretched`)
        [
            "x", "y", "z", "anchorX", "anchorY", "rotate", "scale", "scaleX", "scaleY",
        ]
        .iter()
        .any(|k| self.props.contains_key(k))
    }

    /// its depth for ordering: its own z, or for a group that is not placed, that of the first of its elements that has
    /// one
    fn depth(&self, t: At) -> Option<f64> {
        if self.screen_layer() {
            return None;
        }
        if let Some(pts) = self.points().filter(|p| !p.is_empty()) {
            // a line in depth stands where its points do, on average
            let k = self.num("scale", t, 1.0) * self.num("scaleZ", t, 1.0);
            let mean = pts.iter().map(|q| q[2]).sum::<f64>() / pts.len() as f64;
            return Some(t.deep(self.num("z", t, 0.0) + mean * k));
        }
        // under a turned camera every placed element has a depth along the view axis
        if let Some(cam) = t.cam.filter(|c| c.turned())
            && (self.kind != Kind::Group || self.placed())
        {
            let [x, y, z] = self.world(t);
            return Some(cam.depth_z(x, y, z));
        }
        if self.props.contains_key("z") || self.parent.is_some() {
            return Some(self.world_z(t));
        }
        if self.kind == Kind::Group && !self.placed() {
            let inner = self.group_time(t);
            return self.children.iter().find_map(|c| c.depth(inner));
        }
        None
    }

    /// an outline: a path maker, a path combiner, or a group (a placed component too) of nothing but outlines
    fn is_path(&self) -> bool {
        makes_path(self.kind)
            || (self.kind == Kind::Group
                && !self.children.is_empty()
                && self.children.iter().all(Node::is_path))
    }

    /// each child as a path, in this element's space, and a key for all of them
    fn placed_children(
        &self,
        t: At,
        paths: &PathCache,
    ) -> (Vec<(Arc<BezPath>, kurbo::Affine)>, Vec<u64>) {
        let t = At {
            dx: 0.0,
            dy: 0.0,
            cam: None,
            ..t
        };
        let mut key = Vec::with_capacity(1 + self.children.len() * 7);
        key.push(self.kind as u64);
        let mut parts = Vec::with_capacity(self.children.len());
        for ch in &self.children {
            let (path, k, m) = ch.placed_geometry(t, paths);
            key.push(k);
            key.extend(m.as_coeffs().map(f64::to_bits));
            parts.push((path, m));
        }
        (parts, key)
    }

    /// a number at `at`: as written, keyed, or worked out (inlined so a caller's `At`, which is large, is not copied
    /// whole to read three of its fields)
    #[inline(always)]
    pub(crate) fn num(&self, k: &str, at: impl Into<At>, d: f64) -> f64 {
        let at = at.into();
        self.num_when(k, at.t, at.i, at.unit, d)
    }

    /// its prop named `k`, passing over most names it has not without hashing them
    #[inline(always)]
    fn prop(&self, k: &str) -> Option<&Param> {
        let sketch = *self
            .memo
            .2
            .get_or_init(|| self.props.keys().fold(0, |m, k| m | seen(k)));
        if sketch & seen(k) == 0 {
            return None;
        }
        self.props.get(k)
    }

    fn num_when(&self, k: &str, t: f64, i: f64, unit: [f64; 2], d: f64) -> f64 {
        match self.prop(k) {
            Some(Param::Fixed(Value::Num(v))) => *v,
            Some(Param::Keys(keys)) => sample_keys(keys, t),
            Some(Param::Expr(p)) => p.run_unit(t, i, unit),
            Some(_) => d,
            // x, y and z are read off a position moving along a path (which they never stand beside)
            None => {
                let axis = match k {
                    "x" => 0,
                    "y" => 1,
                    "z" => 2,
                    _ => return d,
                };
                if axis < 2 && self.motion_path.is_some() {
                    return self.xy(At {
                        t,
                        i,
                        unit,
                        ..At::default()
                    })[axis];
                }
                match self.prop("position") {
                    Some(Param::Path(m)) if axis < m.dims => sample_path(&m.keys, t)[axis],
                    _ => d,
                }
            }
        }
    }

    /// a colour at `t`: as written, or between two colour keys
    fn color(&self, k: &str, t: At) -> Option<String> {
        self.color_of(self.prop(k), t)
    }

    fn color_of(&self, p: Option<&Param>, t: At) -> Option<String> {
        match p {
            Some(Param::ColorIf(c)) => {
                let (test, a, b) = &**c;
                let pick = test.run_unit(t.t, t.i, t.unit) != 0.0;
                self.color_of(Some(if pick { a } else { b }), t)
            }
            Some(Param::Colors(keys)) => {
                let i = keys.partition_point(|k| k.at <= t.t).saturating_sub(1);
                let a = keys.get(i)?;
                let c = if let Some(b) = keys.get(i + 1).filter(|_| t.t > a.at) {
                    let u = ease(&b.ease, (t.t - a.at) / (b.at - a.at).max(1e-9))?.clamp(0., 1.);
                    if let Some(g) = a.value.gradient(&a.raw) {
                        let b_ = b.value.gradient(&b.raw)?;
                        // its shape is written in it: the one of the theme drawn
                        return Some(match light_dark(&a.raw) {
                            Some(_) => g.mix(&shown(&a.raw), b_.as_ref(), u, b.space),
                            None => g.mix(&a.raw, b_.as_ref(), u, b.space),
                        });
                    }
                    b.space.mix(a.value.rgba()?, b.value.rgba()?, u as f32)
                } else if matches!(a.value, KeyColor::Gradient(_)) {
                    return Some(shown(&a.raw));
                } else {
                    a.value.rgba()?
                };
                if c[3] <= 0.0 {
                    return Some("transparent".into());
                }
                let un = |v: f32| ((v / c[3]).clamp(0.0, 1.0) * 255.0).round();
                Some(format!(
                    "rgba({}, {}, {}, {})",
                    un(c[0]),
                    un(c[1]),
                    un(c[2]),
                    c[3]
                ))
            }
            Some(Param::Fixed(Value::Str(s))) => Some(shown(s)),
            Some(Param::ColorFn(c)) => {
                let [r, g, b, a] = self.color_fn(c, t)?;
                if a <= 0.0 {
                    return Some("transparent".into());
                }
                let un = |v: f32| (v.clamp(0.0, 1.0) * 255.0).round();
                Some(format!(
                    "rgba({}, {}, {}, {})",
                    un(r),
                    un(g),
                    un(b),
                    a.clamp(0.0, 1.0)
                ))
            }
            _ => None,
        }
    }

    /// A computed colour at `t`: straight sRGB, 0 to 1, with its alpha.
    fn color_fn(&self, c: &ColorExpr, t: At) -> Option<[f32; 4]> {
        use color::{AlphaColor, Hsl, Oklab, Oklch, Srgb};
        let run = |p: &Program| p.run_unit(t.t, t.i, t.unit) as f32;
        let alpha = |p: &Program| run(p).clamp(0.0, 1.0);
        Some(match c {
            ColorExpr::Of(p) => {
                let [r, g, b, a] = crate::color(&self.color_of(Some(p), t)?)?;
                if a <= 0.0 {
                    [0.0; 4]
                } else {
                    [r / a, g / a, b / a, a]
                }
            }
            ColorExpr::Hsl([h, s, l, a]) => {
                let c = AlphaColor::<Hsl>::new([
                    run(h).rem_euclid(360.0),
                    run(s).clamp(0.0, 1.0) * 100.0,
                    run(l).clamp(0.0, 1.0) * 100.0,
                    alpha(a),
                ]);
                c.convert::<Srgb>().components
            }
            ColorExpr::Oklch([l, ch, h, a]) => {
                let c = AlphaColor::<Oklch>::new([
                    run(l).clamp(0.0, 1.0),
                    run(ch).max(0.0),
                    run(h).rem_euclid(360.0),
                    alpha(a),
                ]);
                c.convert::<Srgb>().components
            }
            ColorExpr::Rgb([r, g, b, a]) => [
                run(r).clamp(0.0, 255.0) / 255.0,
                run(g).clamp(0.0, 255.0) / 255.0,
                run(b).clamp(0.0, 255.0) / 255.0,
                alpha(a),
            ],
            ColorExpr::Mix(a, b, k) => {
                let (ca, cb) = (self.color_fn(a, t)?, self.color_fn(b, t)?);
                let k = run(k).clamp(0.0, 1.0);
                let la = AlphaColor::<Srgb>::new(ca).convert::<Oklab>().premultiply();
                let lb = AlphaColor::<Srgb>::new(cb).convert::<Oklab>().premultiply();
                let m: [f32; 4] = std::array::from_fn(|n| {
                    la.components[n] + (lb.components[n] - la.components[n]) * k
                });
                color::PremulColor::<Oklab>::new(m)
                    .un_premultiply()
                    .convert::<Srgb>()
                    .components
            }
            ColorExpr::If(test, a, b) => {
                if test.run_unit(t.t, t.i, t.unit) != 0.0 {
                    self.color_fn(a, t)?
                } else {
                    self.color_fn(b, t)?
                }
            }
        })
        .map(|[r, g, b, a]| {
            [
                r.clamp(0.0, 1.0),
                g.clamp(0.0, 1.0),
                b.clamp(0.0, 1.0),
                a.clamp(0.0, 1.0),
            ]
        })
    }

    fn str_at(&self, k: &str, t: f64) -> Option<String> {
        if let Some(Param::Steps(keys)) = self.prop(k) {
            return match step_at(keys, t) {
                Some(Value::Str(s)) => Some(s.clone()),
                _ => None,
            };
        }
        self.str(k)
    }

    pub(crate) fn str(&self, k: &str) -> Option<String> {
        match self.prop(k) {
            Some(Param::Fixed(Value::Str(s))) => Some(s.clone()),
            _ => None,
        }
    }

    /// As `str`, for a word that may be picked each frame, copy or unit (`pick(…)`, `c ? "a" : "b"`).
    fn str_in(&self, k: &str, t: At) -> Option<String> {
        match self.prop(k) {
            Some(Param::Pick(p)) => {
                let (index, words) = &**p;
                let i = index.run_unit(t.t, t.i, t.unit);
                let i = if i.is_finite() {
                    i.floor().clamp(0.0, (words.len().max(1) - 1) as f64)
                } else {
                    0.0
                };
                words.get(i as usize).cloned()
            }
            _ => self.str(k),
        }
    }

    /// A page's `param:<name>` values at `t`, by name (docs/decisions/html-pages.md, section 2): numbers, colours
    /// resolved to sRGB in the theme shown, strings.
    fn page_params(&self, t: At) -> Vec<(String, crate::outside::ParamValue)> {
        use crate::outside::ParamValue;
        let mut out: Vec<_> = self
            .props
            .iter()
            .filter_map(|(k, p)| {
                let name = k.strip_prefix("param:")?;
                let v = match p {
                    Param::Fixed(Value::Str(s)) if self.page_words.contains(k) => {
                        ParamValue::String(s.clone())
                    }
                    Param::Fixed(Value::Str(s)) => {
                        match self.color_of(Some(p), t).and_then(|c| crate::color(&c)) {
                            Some(c) => ParamValue::Color(straight(c)),
                            None if looks_like_colour(s) => ParamValue::Color([0, 0, 0, 0]),
                            None => ParamValue::String(s.clone()),
                        }
                    }
                    Param::Colors(_) | Param::ColorIf(_) | Param::ColorFn(_) => ParamValue::Color(
                        self.color_of(Some(p), t)
                            .and_then(|c| crate::color(&c))
                            .map(straight)
                            .unwrap_or([0, 0, 0, 0]),
                    ),
                    _ => ParamValue::Number(self.num(k, t, 0.0)),
                };
                Some((name.to_owned(), v))
            })
            .collect();
        // its depth stretch, for a page that draws in depth (three.js): `moga.params.scaleZ`, unless it names a
        // parameter so itself
        if self.props.contains_key("scaleZ") && !out.iter().any(|(n, _)| n == "scaleZ") {
            out.push((
                "scaleZ".into(),
                ParamValue::Number(self.num("scaleZ", t, 1.0)),
            ));
        }
        out.sort_by(|a, b| a.0.cmp(&b.0));
        out
    }

    fn screen_layer(&self) -> bool {
        matches!(self.prop("threeD"), Some(Param::Fixed(Value::Bool(false))))
    }

    fn fixed(&self) -> bool {
        if self.prop("threeD").is_some() {
            self.screen_layer()
        } else {
            self.bool("fixed")
        }
    }

    // A virtual camera belongs only to a layer explicitly switched on. Do not
    // project its legacy siblings, even when it enters or leaves the shot.
    fn view(&self, mut at: At, flat: Option<Cam>) -> At {
        if self.bool("threeD") && at.cam.is_none() && flat.is_none() {
            let [w, h] = at.size;
            at.cam = Some(Cam {
                frame: at.size,
                x: w / 2.,
                y: h / 2.,
                lens: w * 50. / 36.,
                ..Cam::default()
            });
        }
        at
    }

    fn bool(&self, k: &str) -> bool {
        matches!(self.prop(k), Some(Param::Fixed(Value::Bool(true))))
    }

    /// Rotate directions without stretching them. Parent space uses the same Rx · Ry · Rz as a plane.
    fn turn_vector(&self, t: At, v: [f64; 3]) -> [f64; 3] {
        let v = spin(v, self.num("rotate", t, 0.0));
        tilt_plane(v, self.num("rotateX", t, 0.0), self.num("rotateY", t, 0.0))
    }

    fn parent_vector(&self, t: At, mut v: [f64; 3]) -> [f64; 3] {
        let mut parent = self.parent.as_deref();
        while let Some(up) = parent {
            v = up.turn_vector(t, v);
            parent = up.parent.as_deref();
        }
        v
    }

    fn inherit_axes(&self, t: At) -> bool {
        self.parent.is_some()
            && !self.props.contains_key("target")
            && !self.follows_path()
            && (self.parent_turn(t).1
                || self.num("rotateY", t, 0.) != 0.
                || self.num("rotateX", t, 0.) != 0.)
    }

    fn parent_turn(&self, t: At) -> (f64, bool) {
        let (mut roll, mut tilted) = (0., false);
        let mut parent = self.parent.as_deref();
        while let Some(up) = parent {
            roll += up.num("rotate", t, 0.);
            tilted |= up.num("rotateX", t, 0.) != 0. || up.num("rotateY", t, 0.) != 0.;
            parent = up.parent.as_deref();
        }
        (roll, tilted)
    }

    /// Depth stretch acts on the local offset before rotation, never on a camera's axes.
    fn carry(
        &self,
        t: At,
        x: f64,
        y: f64,
        z: f64,
        rotate: f64,
        scale: f64,
    ) -> (f64, f64, f64, f64, f64) {
        let (r, s) = (self.num("rotate", t, 0.0), self.num("scale", t, 1.0));
        let x = x - self.num("anchorX", t, 0.);
        let y = y - self.num("anchorY", t, 0.);
        let [x, y, z] = self.turn_vector(t, [x * s, y * s, z * s * self.num("scaleZ", t, 1.0)]);
        let [tx, ty] = self.xy(t);
        let out = (
            tx + x,
            ty + y,
            t.deep(self.num("z", t, 0.0)) + z,
            rotate + r,
            scale * s,
        );
        match &self.parent {
            Some(up) => up.carry(t, out.0, out.1, out.2, out.3, out.4),
            None => out,
        }
    }

    /// Its centre in its container: x, y and z, carried by the layers it follows.
    fn world(&self, t: At) -> [f64; 3] {
        let [x, y] = self.xy(t);
        let (x, y, z) = (x + t.dx, y + t.dy, t.deep(self.num("z", t, 0.0)));
        match &self.parent {
            Some(up) => {
                let (x, y, z, _, _) = up.carry(t, x, y, z, 0.0, 1.0);
                [x, y, z]
            }
            None => [x, y, z],
        }
    }

    /// Its depth in its container: its own z, carried by the layers it follows.
    fn world_z(&self, t: At) -> f64 {
        if self.parent.is_some() {
            self.world(t)[2]
        } else {
            t.deep(self.num("z", t, 0.))
        }
    }

    fn place(&self, t: At) -> Place {
        let [x, y] = self.xy(t);
        let mut p = Place {
            x: x + t.dx,
            y: y + t.dy,
            rotate: self.num("rotate", t, 0.0),
            scale: self.num("scale", t, 1.0),
            scale_x: self.num("scaleX", t, 1.0),
            scale_y: self.num("scaleY", t, 1.0),
            anchor_x: self.anchored_x().then(|| self.num("anchorX", t, 0.0)),
            anchor_y: self.prop("anchorY").map(|_| self.num("anchorY", t, 0.0)),
            opacity: self.num("opacity", t, 1.0).clamp(0.0, 1.0),
            anchor_along_x: self.anchor_along_x(t),
        };
        let mut z = if self.screen_layer() {
            0.
        } else {
            t.deep(self.num("z", t, 0.0))
        };
        if let Some(up) = &self.parent {
            (p.x, p.y, z, p.rotate, p.scale) = up.carry(t, p.x, p.y, z, p.rotate, p.scale);
        }
        if let Some(cam) = t.cam
            && !self.fixed()
        {
            let (x, y, s, seen) = cam.project(p.x, p.y, z);
            p = Place {
                x,
                y,
                rotate: p.rotate - cam.roll,
                scale: p.scale * s,
                opacity: p.opacity * seen,
                ..p
            };
        }
        p
    }

    fn placed_geometry(&self, t: At, paths: &PathCache) -> (Arc<BezPath>, u64, kurbo::Affine) {
        let (path, key) = self.geometry(t, paths);
        let place = self.path_place(self.place(t), &path, t);
        (path, key, crate::placed(&place, 0., 0.))
    }

    /// Whether its `anchorX` is given in px; one given as a share of the width is `anchor_along_x`'s.
    fn anchored_x(&self) -> bool {
        !matches!(
            self.prop("anchorX"),
            None | Some(Param::Fixed(Value::Share(_)))
        )
    }

    /// Where along its width a box's `x` falls without an `anchorX` in px: its centre, except for a text whose
    /// `anchorX` is a share of its width, and for a text without a `w` of its own, which is as wide as its words and
    /// stands where its `align` says (left: its left edge at `x`, right: its right edge), as After Effects' point text,
    /// SVG's text-anchor and a canvas's textAlign place a line.
    fn anchor_along_x(&self, t: At) -> f64 {
        if let Some(Param::Fixed(Value::Share(share))) = self.prop("anchorX") {
            return *share;
        }
        if self.kind != Kind::Text || self.props.contains_key("w") {
            return 0.5;
        }
        match self.str_at("align", t.t).as_deref() {
            Some("left") => 0.0,
            Some("right") => 1.0,
            _ => 0.5,
        }
    }

    /// Geometry is drawn in path coordinates. Convert an explicit box-relative anchor to that
    /// space, keeping the original path origin on each omitted axis. A group already starts at zero.
    fn path_place(&self, mut p: Place, path: &BezPath, t: At) -> Place {
        if self.kind != Kind::Group && (p.anchor_x.is_some() || p.anchor_y.is_some()) {
            let (x, y) = match self.kind {
                // Keep the size of the authored box even with a partial outline.
                Kind::Rect | Kind::Ellipse => {
                    (-self.num("w", t, 100.) / 2., -self.num("h", t, 100.) / 2.)
                }
                _ => {
                    let b = kurbo::Shape::bounding_box(path);
                    (b.x0, b.y0)
                }
            };
            p.anchor_x = p.anchor_x.map(|a| x + a);
            p.anchor_y = p.anchor_y.map(|a| y + a);
        }
        p
    }

    /// This element as a path in its own space, and the key it is cached under: its kind and parameter values, then
    /// its children's keys and places for a boolean, then its offset and trim.
    fn geometry(&self, t: At, paths: &PathCache) -> (Arc<BezPath>, u64) {
        if self.still() {
            return self.memo.1.get_or_init(|| self.outline(t, paths)).clone();
        }
        self.outline(t, paths)
    }

    /// Whether this element's outline and everything under it (shapes and places) is the same at every time and in
    /// every copy, so `geometry` can keep it. Its own place and colours don't count: the outline is in its own space.
    fn still(&self) -> bool {
        fn fixed(p: &Param) -> bool {
            match p {
                Param::Fixed(_) | Param::Colors(_) => true,
                Param::Expr(p) => !p.uses_t && !p.uses_i && !p.uses_arg && !p.uses_u,
                Param::PathOf(f) => f.still(),
                Param::ColorIf(_) | Param::ColorFn(_) => true,
                // a picked font changes an outline of the text
                Param::Pick(p) => !p.0.uses_t && !p.0.uses_i && !p.0.uses_arg && !p.0.uses_u,
                // one key is one outline
                Param::Outlines(k) => k.len() == 1,
                Param::Keys(_) | Param::Steps(_) | Param::Path(_) | Param::Arg(_) => false,
            }
        }
        *self.memo.0.get_or_init(|| {
            self.props
                .iter()
                .all(|(k, p)| PLACE.iter().any(|s| s.name == *k) || fixed(p))
                && self
                    .children
                    .iter()
                    .all(|c| c.motion_path.is_none() && c.still() && c.props.values().all(fixed))
        })
    }

    fn trim_by_parameter(&self) -> bool {
        matches!(self.prop("trimBy"), Some(Param::Fixed(Value::Str(s))) if s == "parameter")
    }

    fn outline(&self, t: At, paths: &PathCache) -> (Arc<BezPath>, u64) {
        let base = match self.kind {
            Kind::Path => match self.prop("d") {
                Some(Param::Fixed(Value::Path(p, k))) => (p.clone(), *k),
                Some(Param::Outlines(keys)) => {
                    let (i, u) = outline_keys::at(keys, t.t);
                    if u == 0.0 {
                        (keys[i].path.clone(), keys[i].key)
                    } else {
                        let (a, b) = (&keys[i], &keys[i + 1]);
                        let k = key_of(&[a.key, b.key, u.to_bits()]);
                        (
                            paths.get(k, || outline_keys::blend(&a.cubic, &b.cubic, u)),
                            k,
                        )
                    }
                }
                Some(Param::PathOf(f)) => {
                    let d = f.text(&t);
                    let k = path_key(&d);
                    (
                        paths.get(k, || BezPath::from_svg(&d).unwrap_or_default()),
                        k,
                    )
                }
                // a line through points, flat: their x and y
                _ if self.points().is_some() => {
                    let pts = self.points().unwrap();
                    let k = key_of(
                        &pts.iter()
                            .flat_map(|q| [q[0].to_bits(), q[1].to_bits()])
                            .collect::<Vec<_>>(),
                    );
                    (
                        paths.get(k, || {
                            let mut b = BezPath::new();
                            for (i, q) in pts.iter().enumerate() {
                                if i == 0 {
                                    b.move_to((q[0], q[1]));
                                } else {
                                    b.line_to((q[0], q[1]));
                                }
                            }
                            b
                        }),
                        k,
                    )
                }
                // filled in from a component's parameter: parsed once per text
                Some(Param::Fixed(Value::Str(d))) => {
                    let k = path_key(d);
                    (paths.get(k, || BezPath::from_svg(d).unwrap_or_default()), k)
                }
                _ => (Arc::new(BezPath::new()), 0),
            },
            // a group's outlines together, each where the group places it, at the group's time
            Kind::Group => {
                let (parts, key) = self.placed_children(self.group_time(t), paths);
                let key = key_of(&key);
                (
                    paths.get(key, || {
                        let mut out = BezPath::new();
                        for (p, m) in &parts {
                            out.extend(*m * (**p).clone());
                        }
                        out
                    }),
                    key,
                )
            }
            Kind::Morph => {
                let (parts, key) = self.placed_children(t, paths);
                let key = key_of(&key);
                let prepared = paths.morph(key, || {
                    parts.iter().map(|(p, m)| *m * (**p).clone()).collect()
                });
                let progress = self.num("progress", t, 0.0);
                // only the matching is kept; the blend is a few hundred multiplies a frame
                let key = key_of(&[key, progress.to_bits()]);
                // a morph held at one progress (most of a poster's) is blended once
                (paths.get(key, || (*prepared.at(progress)).clone()), key)
            }
            Kind::Outline => {
                let Some(src) = self.children.first().filter(|c| c.kind == Kind::Text) else {
                    return (Arc::new(BezPath::new()), 0);
                };
                let place = src.place(At {
                    dx: 0.0,
                    dy: 0.0,
                    cam: None,
                    ..t
                });
                let mut item = src.text_item(place, t);
                // on a path its glyphs are placed by the path, not by the text's own place
                let on = src.text_path(t, paths);
                if let Item::Text { path, .. } = &mut item {
                    *path = on.as_ref().map(|(p, _)| p.clone());
                }
                let Item::Text {
                    text,
                    family,
                    size,
                    weight,
                    w,
                    letter_spacing,
                    stretch,
                    align,
                    path_offset,
                    ..
                } = &item
                else {
                    unreachable!()
                };
                // the outline is laid about its box's middle; the text stands by the point of its box its align
                // names (`anchor_along_x`), so the outline is moved from the middle to that point as the text is
                let along = place.anchor_x.is_none().then_some(place.anchor_along_x);
                let shift = match (&on, along) {
                    (None, Some(a)) if a != 0.5 => (0.5 - a) * drawn_text_size(&item)[0],
                    _ => 0.0,
                };
                let m = match on {
                    Some(_) => kurbo::Affine::IDENTITY,
                    None => {
                        crate::placed(&place, 0.0, 0.0) * kurbo::Affine::translate((shift, 0.0))
                    }
                };
                let mut key = vec![
                    Kind::Outline as u64,
                    path_key(text),
                    path_key(family),
                    size.to_bits(),
                    weight.to_bits(),
                    w.unwrap_or(-1.0).to_bits(),
                    letter_spacing.unwrap_or(0.0).to_bits(),
                    stretch.unwrap_or(100.0).to_bits(),
                    // the painter's glyphs and the estimate without one are different outlines
                    OUTLINER.with(|o| o.get().is_some()) as u64,
                    path_key(align.as_deref().unwrap_or("")),
                    on.as_ref().map_or(0, |(_, k)| *k),
                    path_offset.fraction.to_bits(),
                    path_offset.pixels.to_bits(),
                    path_offset.shift.to_bits(),
                ];
                key.extend(m.as_coeffs().map(f64::to_bits));
                let key = key_of(&key);
                (paths.get(key, || m * text_outline(&item)), key)
            }
            Kind::Trim => {
                let (parts, key) = self.placed_children(t, paths);
                let (start, end, offset) = (
                    self.num("start", t, 0.0).clamp(0.0, 1.0),
                    self.num("end", t, 1.0).clamp(0.0, 1.0),
                    self.num("offset", t, 0.0),
                );
                let each = self.bool("each");
                let parameter = self.trim_by_parameter();
                let key = key_of(&[
                    key_of(&key),
                    start.to_bits(),
                    end.to_bits(),
                    offset.to_bits(),
                    each as u64,
                    parameter as u64,
                ]);
                // Trim.offset shifts the span. Only shapes use offset to grow the path.
                return (
                    paths.get(key, || {
                        let mut whole = BezPath::new();
                        for (p, m) in &parts {
                            whole.extend(*m * (**p).clone());
                        }
                        trim_by(&whole, start, end, offset, each, parameter)
                    }),
                    key,
                );
            }
            Kind::Union | Kind::Intersect | Kind::Subtract | Kind::Xor => {
                let (parts, key) = self.placed_children(t, paths);
                let key = key_of(&key);
                let kind = self.kind;
                (
                    paths.get(key, || {
                        let polys: Vec<_> = parts.iter().map(|(p, m)| contours(p, *m)).collect();
                        boolean(kind, &polys)
                    }),
                    key,
                )
            }
            _ => {
                let p = match self.kind {
                    Kind::Rect => [
                        self.num("w", t, 100.0),
                        self.num("h", t, 100.0),
                        self.num("radius", t, 0.0),
                        0.0,
                    ],
                    Kind::Ellipse => [self.num("w", t, 100.0), self.num("h", t, 100.0), 0.0, 0.0],
                    Kind::Polygon => [
                        self.num("sides", t, 6.0).round(),
                        self.num("radius", t, 50.0),
                        0.0,
                        0.0,
                    ],
                    Kind::Star => [
                        self.num("points", t, 5.0).round(),
                        self.num("radius", t, 50.0),
                        self.num("inner", t, 0.5),
                        0.0,
                    ],
                    _ => return (Arc::new(BezPath::new()), 0),
                };
                let key = key_of(&[
                    self.kind as u64,
                    p[0].to_bits(),
                    p[1].to_bits(),
                    p[2].to_bits(),
                    p[3].to_bits(),
                ]);
                let kind = self.kind;
                (paths.get(key, || build(kind, p)), key)
            }
        };
        let (by, ts, te) = (
            self.num("offset", t, 0.0),
            self.num("trimStart", t, 0.0),
            self.num("trimEnd", t, 1.0),
        );
        if by == 0.0 && ts <= 0.0 && te >= 1.0 {
            return base;
        }
        let shift = self.num("trimOffset", t, 0.0);
        let parameter = self.trim_by_parameter();
        let key = key_of(&[
            base.1,
            by.to_bits(),
            ts.to_bits(),
            te.to_bits(),
            shift.to_bits(),
            parameter as u64,
        ]);
        let (path, _) = base;
        (
            paths.get(key, || {
                let grown = if by != 0.0 {
                    offset(&path, by)
                } else {
                    (*path).clone()
                };
                if ts > 0.0 || te < 1.0 {
                    trim_by(&grown, ts, te, shift, false, parameter)
                } else {
                    grown
                }
            }),
            key,
        )
    }

    /// Each corner's radius when any is set on its own (top left, top right, bottom right, bottom left).
    fn corners(&self, t: At) -> Option<[f64; 4]> {
        let names = CORNERS.map(|c| c.name);
        if !names.iter().any(|k| self.props.contains_key(k)) {
            return None;
        }
        let r = self.num("radius", t, 0.0);
        Some(names.map(|k| self.num(k, t, r)))
    }

    fn picture_files(&self) -> Vec<(String, String)> {
        let mut files: Vec<_> = self
            .props
            .iter()
            .filter_map(|(k, v)| {
                let name = k.strip_prefix(PICTURE_FILE)?;
                let Param::Fixed(Value::Str(src)) = v else {
                    return None;
                };
                Some((name.to_owned(), src.to_string()))
            })
            .collect();
        files.sort();
        files
    }

    fn reads(&self) -> Vec<(String, usize)> {
        let mut out: Vec<(String, usize)> = self
            .props
            .iter()
            .filter_map(|(k, v)| match v {
                Param::Fixed(Value::Num(i)) => {
                    Some((k.strip_prefix(READS)?.to_owned(), *i as usize))
                }
                _ => None,
            })
            .collect();
        out.sort();
        out
    }

    /// A shader's uniforms at `t`, each by the name it declares (a vector's parts in order; a colour as sRGB 0–1).
    fn uniforms(&self, t: At) -> Vec<(String, Vec<f64>)> {
        let mut vectors: std::collections::BTreeMap<&str, Vec<(usize, f64)>> = Default::default();
        for k in self.props.keys() {
            if let Some((base, n)) = k.split_once(VECTOR_SEP) {
                vectors
                    .entry(base)
                    .or_default()
                    .push((n.parse().unwrap_or(0), self.num(k, t, 0.0)));
            }
        }
        let mut out: Vec<(String, Vec<f64>)> = vectors
            .into_iter()
            .map(|(base, mut v)| {
                v.sort_by_key(|p| p.0);
                (base.to_string(), v.into_iter().map(|p| p.1).collect())
            })
            .collect();
        out.extend(
            self.props
                .keys()
                .filter(|k| {
                    is_uniform(k)
                        && !k.contains(VECTOR_SEP)
                        && !SHADER.iter().any(|s| s.name == **k)
                })
                .map(|k| {
                    let v = match self.props.get(*k) {
                        Some(
                            Param::Fixed(Value::Str(_))
                            | Param::Colors(_)
                            | Param::ColorIf(_)
                            | Param::ColorFn(_),
                        )
                        | Some(Param::Arg(_)) => self
                            .color(k, t)
                            .and_then(|c| crate::color(&c))
                            .map(|[r, g, b, a]| {
                                let k = if a > 0.0 { 1.0 / a } else { 0.0 };
                                vec![(r * k) as f64, (g * k) as f64, (b * k) as f64, a as f64]
                            })
                            .unwrap_or_default(),
                        _ => vec![self.num(k, t, 0.0)],
                    };
                    (k.to_string(), v)
                }),
        );
        out
    }

    /// An adjustment's grade at `t`.
    fn log_reading(&self, t: At) -> crate::scene::Log {
        let enabled = match self.prop("logEnabled") {
            Some(Param::Steps(keys)) => !matches!(step_at(keys, t.t), Some(Value::Bool(false))),
            Some(Param::Fixed(Value::Bool(b))) => *b,
            _ => true,
        };
        crate::scene::Log {
            preset: self.str_at("logPreset", t.t).filter(|id| id != "inherit"),
            strength: if enabled {
                self.num("logStrength", t, 100.).clamp(0., 100.) / 100.
            } else {
                0.
            },
        }
    }

    /// The layer's colour space transform at `t`: None when it is off or changes nothing (both ends `working`).
    fn cst_reading(&self, t: At) -> Option<crate::scene::Cst> {
        let enabled = match self.prop("cstEnabled") {
            Some(Param::Steps(keys)) => !matches!(step_at(keys, t.t), Some(Value::Bool(false))),
            Some(Param::Fixed(Value::Bool(b))) => *b,
            _ => true,
        };
        let source = self
            .str_at("cstSource", t.t)
            .unwrap_or_else(|| "working".into());
        let target = self
            .str_at("cstTarget", t.t)
            .unwrap_or_else(|| "working".into());
        let strength = self.num("cstStrength", t, 100.).clamp(0., 100.) / 100.;
        (source != "working" || target != "working").then_some(crate::scene::Cst {
            source,
            target,
            strength: if enabled { strength } else { 0. },
        })
    }

    fn grade(&self, t: At) -> crate::scene::Grade {
        crate::scene::Grade {
            exposure: self.num("exposure", t, 0.0),
            contrast: self.num("contrast", t, 0.0),
            saturation: self.num("saturation", t, 1.0),
            temperature: self.num("temperature", t, 0.0),
            tint: self.num("tint", t, 0.0),
            lut: self.str("lut"),
            lut_mix: self.num("lutMix", t, 1.0),
            mix: self.num("opacity", t, 1.0).clamp(0.0, 1.0),
            input_black: self.num("inputBlack", t, 0.0),
            input_white: self.num("inputWhite", t, 1.0),
            gamma: self.num("gamma", t, 1.0),
            output_black: self.num("outputBlack", t, 0.0),
            output_white: self.num("outputWhite", t, 1.0),
            curve: match self.prop("curve") {
                Some(Param::Fixed(Value::Points(p))) => p.iter().map(|q| [q[0], q[1]]).collect(),
                _ => vec![],
            },
            threshold: self
                .prop("threshold")
                .is_some()
                .then(|| self.num("threshold", t, 0.5)),
            gradient_map: self.color("gradientMap", t).map_or(vec![], |css| {
                if crate::paint::Gradient::is_gradient(&css) {
                    crate::paint::Gradient::parse(&css).map_or(vec![], |g| g.stops)
                } else {
                    // one colour: everything becomes it
                    crate::color(&css).map_or(vec![], |[r, g, b, a]| {
                        let c = if a > 0.0 {
                            [r / a, g / a, b / a, a]
                        } else {
                            [0.0; 4]
                        };
                        vec![(0.0, c), (1.0, c)]
                    })
                }
            }),
        }
    }

    /// A text's words at `t`: its `value` (rounded to `digits` places) written where it says `{}`, as a counter.
    fn text(&self, t: At) -> String {
        let text = collapse_spaces(&self.str_at("text", t.t).unwrap_or_default());
        let text = if self.bool("upper") {
            text.to_uppercase()
        } else {
            text
        };
        if !self.props.contains_key("value") {
            return text;
        }
        let digits = self.num("digits", t, 0.0).clamp(0.0, 6.0) as usize;
        let k = 10f64.powi(digits as i32);
        // + 0.0: a value rounded up to 0 from below is written 0, not -0
        let v = (self.num("value", t, 0.0) * k).round() / k + 0.0;
        text.replace("{}", &format!("{v:.digits$}"))
    }

    /// A text as drawn at `t`, at `place`.
    fn text_item(&self, place: Place, t: At) -> Item {
        let item = self.own_text_item(place, t);
        if self.prop("text").is_some() {
            return item;
        }
        // a <Text> with no words of its own in a <Units> draws the unit, in its text's look where it sets none
        UNIT.with(|u| {
            let u = u.borrow();
            let Some((u, source)) = u.as_ref().and_then(|u| Some((u, u.source.as_deref()?))) else {
                return item;
            };
            let (
                Item::Text {
                    place,
                    family,
                    size,
                    weight,
                    color,
                    reveal,
                    letter_spacing,
                    stretch,
                    stroke,
                    stroke_width,
                    ..
                },
                Item::Text {
                    family: f0,
                    size: s0,
                    weight: w0,
                    color: c0,
                    letter_spacing: l0,
                    stretch: st0,
                    stroke: k0,
                    stroke_width: kw0,
                    ..
                },
            ) = (item, source)
            else {
                unreachable!()
            };
            let own = |k: &str| self.props.contains_key(k);
            Item::Text {
                place,
                text: u.text.clone(),
                family: if own("font") { family } else { f0.clone() },
                size: if own("size") { size } else { *s0 },
                weight: if own("weight") { weight } else { *w0 },
                color: if own("color") { color } else { c0.clone() },
                align: None,
                w: None,
                reveal,
                wrap: false,
                letter_spacing: if own("letterSpacing") {
                    letter_spacing
                } else {
                    *l0
                },
                units: vec![],
                split: None,
                typed: None,
                hold: false,
                caret: 0.0,
                line_height: None,
                unit_mask: false,
                balance: false,
                hug: false,
                mark: None,
                marks: vec![],
                mark_color: None,
                mark_progress: 1.0,
                stretch: if own("stretch") { stretch } else { *st0 },
                tabular: false,
                stroke: if own("stroke") { stroke } else { k0.clone() },
                stroke_width: if own("strokeWidth") {
                    stroke_width
                } else {
                    *kw0
                },
                stroke_behind: self.bool("strokeBehind"),
                glyphs: None,
                mark_line: None,
                unit_origin_y: None,
                mark_fill: false,
                mark_text: None,
                path: None,
                path_offset: Default::default(),
            }
        })
    }

    fn own_text_item(&self, place: Place, t: At) -> Item {
        let text = self.text(t);
        let mark = self.str("mark").filter(|m| !m.is_empty()).and_then(|m| {
            let m = collapse_spaces(&m);
            text.find(&m).map(|i| [i, i + m.len()])
        });
        let reveal = self
            .prop("reveal")
            .map(|_| self.num("reveal", t, 1.0).clamp(0.0, 1.0));
        Item::Text {
            place,
            marks: self.text_marks(&text),
            text,
            family: family(&self.str_in("font", t).unwrap_or_else(|| "sans".into())),
            size: self.num("size", t, 48.0),
            weight: self.num("weight", t, 700.0),
            color: self.color("color", t).unwrap_or_else(|| "#000".into()),
            align: self.str_at("align", t.t),
            // Shape the full line at its natural width throughout a reveal, even when w is also set.
            w: self
                .prop("w")
                .filter(|_| reveal.is_none())
                .map(|_| self.num("w", t, 0.0)),
            reveal: reveal.unwrap_or(1.0),
            wrap: self.bool("wrap"),
            letter_spacing: self
                .props
                .get("letterSpacing")
                .map(|_| self.num("letterSpacing", t, 0.0)),
            units: self.units(t),
            split: self.split(t),
            typed: self.prop("typed").map(|_| self.num("typed", t, 0.0)),
            hold: self.bool("hold"),
            caret: self.num("caret", t, 0.0).clamp(0.0, 1.0),
            line_height: self
                .prop("lineHeight")
                .map(|_| self.num("lineHeight", t, 1.15)),
            unit_mask: self.bool("unitMask"),
            balance: self.bool("balance"),
            hug: self.bool("hug"),
            mark,
            mark_color: self.color("markColor", t),
            mark_progress: self.num("markProgress", t, 1.0).clamp(0.0, 1.0),
            stretch: self.prop("stretch").map(|_| self.num("stretch", t, 100.0)),
            tabular: self.bool("tabular"),
            stroke: self.color("stroke", t),
            stroke_width: self.num("strokeWidth", t, 1.0).max(0.0),
            stroke_behind: self.bool("strokeBehind"),
            glyphs: self.str("glyphs").filter(|g| !g.is_empty()),
            mark_line: self
                .prop("markLine")
                .map(|_| self.num("markLine", t, 1.0).max(0.0)),
            unit_origin_y: self
                .prop("unitOriginY")
                .map(|_| self.num("unitOriginY", t, 0.5)),
            mark_fill: self.str("markStyle").as_deref() == Some("fill"),
            mark_text: self.color("markText", t),
            path: None,
            path_offset: crate::scene::PathOffset {
                fraction: self.num("pathOffset", t, 0.0),
                pixels: match self.prop("pathOffset") {
                    Some(Param::Fixed(Value::Pixels(px))) => *px,
                    _ => 0.0,
                },
                shift: self.num("baselineShift", t, 0.0),
            },
        }
    }

    /// Whether a `<Row>` or `<Column>` can measure it (`extent`): a shape, a text, a picture, a laid-out row, or a group
    /// with a size or something sized in it.
    fn has_extent(&self) -> bool {
        match self.kind {
            Kind::Rect
            | Kind::Ellipse
            | Kind::Image
            | Kind::Video
            | Kind::Shader
            | Kind::Noise
            | Kind::Html
            | Kind::Text
            | Kind::Row
            | Kind::Column => true,
            Kind::Units => self.children.first().is_some_and(|c| c.kind == Kind::Text),
            Kind::Group => {
                self.props.contains_key("w")
                    || self.props.contains_key("h")
                    || self.children.iter().any(Node::has_extent)
            }
            _ => self.is_path(),
        }
    }

    /// The path a `<Text>` runs along (its child, from its `path` in a `<Layer>`), where the text's parent places it.
    fn text_path(&self, t: At, paths: &PathCache) -> Option<(Arc<BezPath>, u64)> {
        let shape = self.children.first()?;
        let t = At {
            dx: 0.0,
            dy: 0.0,
            cam: None,
            ..t
        };
        let (path, key, m) = shape.placed_geometry(t, paths);
        let mut k = vec![key];
        k.extend(m.as_coeffs().map(f64::to_bits));
        let key = key_of(&k);
        Some((paths.get(key, || m * (*path).clone()), key))
    }

    /// How large it is laid out in a `<Row>` or `<Column>` (its box, before its own scale and turn, as CSS lays out
    /// before transforms), and where its centre is from where it is placed (a group's box starts at its place, a path
    /// sits where its points are).
    fn extent(&self, t: At, cx: &Cx) -> ([f64; 2], [f64; 2]) {
        let (size, mut centre) = self.unanchored_extent(t, cx);
        if !self.anchored_x() {
            // a text stands by the point of its width its anchor or its align names
            centre[0] += size[0] * (0.5 - self.anchor_along_x(t));
        }
        let given = [self.anchored_x(), self.prop("anchorY").is_some()];
        for (i, name) in ["anchorX", "anchorY"].iter().enumerate() {
            if given[i] {
                let anchor = self.num(name, t, 0.);
                centre[i] = match self.kind {
                    Kind::Group | Kind::Repeat | Kind::Instances | Kind::Units => {
                        centre[i] - anchor
                    }
                    _ => size[i] / 2. - anchor,
                };
            }
        }
        (size, centre)
    }

    fn unanchored_extent(&self, t: At, cx: &Cx) -> ([f64; 2], [f64; 2]) {
        let wh = |d: f64| [self.num("w", t, d), self.num("h", t, d)];
        match self.kind {
            Kind::Rect
            | Kind::Ellipse
            | Kind::Image
            | Kind::Video
            | Kind::Shader
            | Kind::Noise
            | Kind::Html => (wh(100.0), [0.0, 0.0]),
            Kind::Text => (cx.text_size(&self.text_item(Place::ORIGIN, t)), [0.0, 0.0]),
            Kind::Row | Kind::Column => (self.laid(t, cx).1, [0.0, 0.0]),
            // a text's units take the room the text does
            // where the text's box is: about its x by the point its align or anchor names, as its units are drawn
            Kind::Units => match self.children.first().filter(|c| c.kind == Kind::Text) {
                Some(src) => {
                    let (size, [cx_, cy]) = src.extent(t, cx);
                    (
                        size,
                        [src.num("x", t, 0.0) + cx_, src.num("y", t, 0.0) + cy],
                    )
                }
                None => ([0.0, 0.0], [0.0, 0.0]),
            },
            // a group with a size of its own is that box from its origin; one without is as big as what it draws
            Kind::Group if self.props.contains_key("w") || self.props.contains_key("h") => {
                let [w, h] = wh(0.0);
                ([w, h], [w / 2.0, h / 2.0])
            }
            Kind::Group => self.contents_extent(self.group_time(t), cx),
            Kind::Polygon
            | Kind::Star
            | Kind::Path
            | Kind::Morph
            | Kind::Union
            | Kind::Intersect
            | Kind::Subtract
            | Kind::Xor
            | Kind::Outline
            | Kind::Trim => {
                let b = kurbo::Shape::bounding_box(&*self.geometry(t, cx.paths).0);
                if b.area() <= 0.0 && b.width() <= 0.0 && b.height() <= 0.0 {
                    return ([0.0, 0.0], [0.0, 0.0]);
                }
                ([b.width(), b.height()], [b.center().x, b.center().y])
            }
            _ => ([0.0, 0.0], [0.0, 0.0]),
        }
    }

    /// What a group draws, as one box around its children each placed, scaled and turned in it: its size, and its
    /// centre from the group's origin. A row lays a group of a letter on its slip by this.
    fn contents_extent(&self, t: At, cx: &Cx) -> ([f64; 2], [f64; 2]) {
        let (mut lo, mut hi) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
        for c in &self.children {
            if matches!(
                c.kind,
                Kind::Camera
                    | Kind::Null
                    | Kind::Audio
                    | Kind::SoundEffect
                    | Kind::Grade
                    | Kind::Blur
                    | Kind::Glow
                    | Kind::Shadow
                    | Kind::Displace
            ) || c.adjusts()
                || !c.drawn(t)
            {
                continue;
            }
            let ([w, h], [ox, oy]) = c.extent(t, cx);
            if w <= 0.0 && h <= 0.0 {
                continue;
            }
            let (x, y) = (c.num("x", t, 0.0), c.num("y", t, 0.0));
            let k = c.num("scale", t, 1.0);
            let (kx, ky) = (k * c.num("scaleX", t, 1.0), k * c.num("scaleY", t, 1.0));
            let (sn, cs) = c.num("rotate", t, 0.0).to_radians().sin_cos();
            for (px, py) in [(-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)] {
                let (bx, by) = ((ox + px * w) * kx, (oy + py * h) * ky);
                let p = [x + bx * cs - by * sn, y + bx * sn + by * cs];
                for a in 0..2 {
                    lo[a] = lo[a].min(p[a]);
                    hi[a] = hi[a].max(p[a]);
                }
            }
        }
        if lo[0] > hi[0] {
            return ([0.0, 0.0], [0.0, 0.0]);
        }
        (
            [hi[0] - lo[0], hi[1] - lo[1]],
            [(lo[0] + hi[0]) / 2.0, (lo[1] + hi[1]) / 2.0],
        )
    }

    fn paint(&self, t: At, cx: &Cx, items: &mut Vec<Item>) {
        self.paint_plane(t, cx, items, false);
    }

    fn layer_blend(&self, t: At) -> LayerBlend {
        match self.str_at("blend", t.t).as_deref() {
            Some("multiply") => LayerBlend::Multiply,
            Some("screen") => LayerBlend::Screen,
            Some("add") => LayerBlend::Add,
            Some("overlay") => LayerBlend::Overlay,
            Some("softLight") => LayerBlend::SoftLight,
            Some("difference") => LayerBlend::Difference,
            Some("exclusion") => LayerBlend::Exclusion,
            Some("darken") => LayerBlend::Darken,
            Some("lighten") => LayerBlend::Lighten,
            Some("colorDodge") => LayerBlend::ColorDodge,
            Some("colorBurn") => LayerBlend::ColorBurn,
            Some("hardLight") => LayerBlend::HardLight,
            Some("subtract") => LayerBlend::Subtract,
            Some("divide") => LayerBlend::Divide,
            Some("hue") => LayerBlend::Hue,
            Some("saturation") => LayerBlend::Saturation,
            Some("color") => LayerBlend::Color,
            Some("luminosity") => LayerBlend::Luminosity,
            _ => LayerBlend::Normal,
        }
    }

    fn paint_plane(&self, t: At, cx: &Cx, items: &mut Vec<Item>, projected: bool) {
        let start = items.len();
        // an element blended on its own is drawn in a layer of its own with that blend, as a group of one is
        let blend = match self.kind {
            Kind::Group => LayerBlend::Normal,
            _ if self.has_picture_effects() => LayerBlend::Normal,
            _ => self.layer_blend(t),
        };
        let own = blend != LayerBlend::Normal;
        if own {
            items.push(Item::Push {
                matrix: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
                opacity: 1.0,
                clip: None,
                corners: None,
                grade: None,
                blend,
                blend_space: None,
                mask: None,
                streak: None,
                blur: 0.0,
                warp: None,
                filter: None,
                displace: None,
            });
        }
        let inner = items.len();
        let anchor = self.draw(t, cx, items, projected);
        if own {
            if items.len() == inner {
                items.truncate(start);
            } else {
                items.push(Item::Pop);
            }
        }
        if items.len() > start && !self.id.is_empty() {
            MARKS.with(|m| {
                if let Some(m) = m.borrow_mut().as_mut() {
                    m.push(crate::boxes::Mark {
                        folded: false,
                        effect_pass: self.effect_pass,
                        id: self.id.clone(),
                        track: self.track.clone(),
                        start,
                        end: items.len(),
                        anchor,
                        size: self
                            .has_picture_effects()
                            .then(|| [self.num("w", t, 100.0), self.num("h", t, 100.0)]),
                        // a sound's effects are held, not drawn
                        container: self.children.iter().any(|c| c.kind != Kind::SoundEffect)
                            && !matches!(
                                self.kind,
                                Kind::Union
                                    | Kind::Intersect
                                    | Kind::Subtract
                                    | Kind::Xor
                                    | Kind::Morph
                                    | Kind::Outline
                                    | Kind::Trim
                                    | Kind::Text
                                    | Kind::Emitter
                            ),
                    })
                }
            });
        }
    }

    fn stroke_style(&self, t: At) -> kurbo::Stroke {
        let word = |name| match self.prop(name) {
            Some(Param::Fixed(Value::Str(s))) => Some(s.as_str()),
            _ => None,
        };
        let cap = match word("lineCap") {
            Some("butt") => kurbo::Cap::Butt,
            Some("square") => kurbo::Cap::Square,
            _ => kurbo::Cap::Round,
        };
        let join = match word("lineJoin") {
            Some("miter") => kurbo::Join::Miter,
            Some("bevel") => kurbo::Join::Bevel,
            _ => kurbo::Join::Round,
        };
        let style = kurbo::Stroke::new(self.num("strokeWidth", t, 2.0))
            .with_caps(cap)
            .with_join(join)
            .with_miter_limit(self.num("miterLimit", t, 4.0).max(1.0));
        if let Some(Param::Fixed(Value::Dash(lengths))) = self.prop("dash")
            && !lengths.is_empty()
        {
            let offset = self.num("dashOffset", t, 0.0);
            let phase = if offset.is_finite() {
                offset.rem_euclid(lengths.iter().sum())
            } else {
                0.0
            };
            let mut style = style.with_dashes(phase, lengths.iter());
            // Kurbo skips a zero-length segment. Give a dot a tangent at its dash precision,
            // borrowing from the following gap so the pattern keeps its period.
            if cap != kurbo::Cap::Butt {
                for pair in style.dash_pattern.chunks_exact_mut(2) {
                    if pair[0] == 0.0 {
                        pair[0] = pair[1].min(1e-6);
                        pair[1] -= pair[0];
                    }
                }
            }
            return style;
        }
        style
    }

    /// Return the local anchor for a container's selection box while its layout is known.
    fn draw(&self, t: At, cx: &Cx, items: &mut Vec<Item>, projected: bool) -> [f64; 2] {
        let place = self.place(t);
        match self.kind {
            // a plain rounded rectangle is drawn by its distance field, not as a path
            Kind::Rect
                if self.color("stroke", t).is_none()
                    && self.num("offset", t, 0.0) == 0.0
                    && self.num("trimStart", t, 0.0) <= 0.0
                    && self.num("trimEnd", t, 1.0) >= 1.0 =>
            {
                items.push(Item::Box {
                    place,
                    w: self.num("w", t, 100.0),
                    h: self.num("h", t, 100.0),
                    radius: self.num("radius", t, 0.0),
                    corners: self.corners(t),
                    shadows: self.shadows(),
                    fill: self.color("fill", t),
                    stroke: None,
                    stroke_width: 0.0,
                })
            }
            Kind::Path if self.points().is_some() && t.cam.is_some() && !self.fixed() => {
                let Some(stroke) = self.color("stroke", t) else {
                    return [0.; 2];
                };
                let opacity = self.num("opacity", t, 1.0).clamp(0.0, 1.0);
                let own = self.num("blur", t, 0.0);
                for (path, lens) in self.line_in_depth(t, t.cam.unwrap()) {
                    let blur = own.hypot(lens);
                    if blur > 0.0 {
                        items.push(Item::Push {
                            matrix: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
                            opacity: 1.0,
                            clip: None,
                            corners: None,
                            grade: None,
                            blend: Default::default(),
                            blend_space: None,
                            mask: None,
                            streak: None,
                            blur,
                            warp: None,
                            filter: None,
                            displace: None,
                        });
                    }
                    items.push(Item::Geometry {
                        place: Place {
                            x: 0.0,
                            y: 0.0,
                            rotate: 0.0,
                            scale: 1.0,
                            scale_x: 1.0,
                            scale_y: 1.0,
                            anchor_x: Some(0.0),
                            anchor_y: Some(0.0),
                            opacity,
                            anchor_along_x: 0.5,
                        },
                        path: Arc::new(path),
                        fill: Some(stroke.clone()),
                        even_odd: false,
                        taper: None,
                        stroke: None,
                        style: kurbo::Stroke::new(0.0),
                    });
                    if blur > 0.0 {
                        items.push(Item::Pop);
                    }
                }
            }
            Kind::Rect
            | Kind::Ellipse
            | Kind::Polygon
            | Kind::Star
            | Kind::Path
            | Kind::Morph
            | Kind::Union
            | Kind::Intersect
            | Kind::Subtract
            | Kind::Xor
            | Kind::Outline
            | Kind::Trim => {
                self.draw_path(place, t, cx, items);
            }
            _ if self.has_picture_effects() => return self.draw_layered(&place, t, cx, items),
            Kind::Image => items.push(Item::Image {
                log: self.log_reading(t),
                cst: self.cst_reading(t),
                place,
                w: self.num("w", t, 100.0),
                h: self.num("h", t, 100.0),
                src: self.str("src").unwrap_or_default(),
                fit: self.str_at("fit", t.t),
                radius: self.num("radius", t, 0.0),
                fill: self.color("fill", t),
                stroke: self.color("stroke", t),
                stroke_width: self.num("strokeWidth", t, 0.0),
            }),
            Kind::Video => {
                let start = self.num("start", t, 0.0);
                let local = self.own_time(
                    At {
                        t: t.t.max(start),
                        ..t
                    },
                    start,
                );
                items.push(Item::Video {
                    log: self.log_reading(t),
                    cst: self.cst_reading(t),
                    id: self.id.clone(),
                    track: self.str("track").unwrap_or_default(),
                    place,
                    w: self.num("w", t, 100.0),
                    h: self.num("h", t, 100.0),
                    src: self.str("src").unwrap_or_default(),
                    still: (local * t.fps + 1e-9).floor() as i64,
                    fps: t.fps,
                    fit: self.str_at("fit", t.t),
                    radius: self.num("radius", t, 0.0),
                    fill: self.color("fill", t),
                    stroke: self.color("stroke", t),
                    stroke_width: self.num("strokeWidth", t, 0.0),
                })
            }
            // the outside renderer's frame at the element's own time: baked frames as a picture, or a page (a URL or
            // an .html file of the project) drawn live by the renderer the engine runs with (none: nothing is drawn)
            Kind::Html => {
                let src = self.str("src").unwrap_or_default();
                let page = src.starts_with("http://")
                    || src.starts_with("https://")
                    || src.to_ascii_lowercase().ends_with(".html");
                // a page plays in its own time, from its start
                let local = self.own_time(t, self.num("start", t, 0.0));
                if self.str("frames").is_none() && page {
                    items.push(Item::Outside {
                        place,
                        w: self.num("w", t, 100.0),
                        h: self.num("h", t, 100.0),
                        src,
                        t: local,
                        fps: t.fps,
                        params: self.page_params(t),
                        duration: self.num("duration", t, 0.0),
                    });
                } else if let Some(frames) = self.str("frames") {
                    let n = (local * t.fps + 1e-6).floor().max(0.0) as i64;
                    items.push(Item::Image {
                        log: Default::default(),
                        cst: None,
                        place,
                        w: self.num("w", t, 100.0),
                        h: self.num("h", t, 100.0),
                        src: frames.replace("{n}", &format!("{n:05}")),
                        fit: Some("fill".into()),
                        radius: 0.0,
                        fill: None,
                        stroke: None,
                        stroke_width: 0.0,
                    });
                }
            }
            // seen through, or heard: nothing to draw
            Kind::Camera
            | Kind::Null
            | Kind::Audio
            | Kind::SoundEffect
            | Kind::Grade
            | Kind::Blur
            | Kind::Glow
            | Kind::Shadow
            | Kind::Displace
            | Kind::Emitter
            | Kind::Solver => {}
            Kind::Text => {
                let mut item = self.text_item(place, t);
                if let Item::Text { path, .. } = &mut item {
                    *path = self.text_path(t, cx.paths).map(|(p, _)| p);
                }
                items.push(item)
            }
            Kind::Shader => items.push(Item::Shader {
                place,
                w: self.num("w", t, 100.0),
                h: self.num("h", t, 100.0),
                frag: self.str("frag").unwrap_or_default(),
                resolution: self.num("resolution", t, 1.0).clamp(0.05, 1.0),
                time: t.t,
                uniforms: self.uniforms(t),
                fine: false,
            }),
            Kind::Noise => items.push(Item::Shader {
                place,
                w: self.num("w", t, 100.0),
                h: self.num("h", t, 100.0),
                frag: noise::FRAG.into(),
                resolution: self.num("resolution", t, 1.0).clamp(0.05, 1.0),
                time: t.t,
                uniforms: self.noise_uniforms(t),
                fine: true,
            }),
            Kind::Row | Kind::Column => {
                let (slots, [w, h]) = self.laid(t, cx);
                let anchored = place.anchor_x.is_some() || place.anchor_y.is_some();
                // A proportional origin changes only the pivot. Move its destination by the
                // same offset from the centre to keep the layout in place at rest.
                let mut layout = place;
                if !anchored {
                    let ox = self.num("originX", t, 0.5) * w;
                    let oy = self.num("originY", t, 0.5) * h;
                    layout.x = place.x + ox - w / 2.;
                    layout.y = place.y + oy - h / 2.;
                    layout.anchor_x = Some(ox);
                    layout.anchor_y = Some(oy);
                }
                let shadows = self.shadows();
                let clip = self.bool("clip");
                let child_clip = clip && shadows.is_some();
                let radii = || self.corners(t).unwrap_or([self.num("radius", t, 0.0); 4]);
                items.push(Item::Push {
                    matrix: crate::placed(&layout, w, h).as_coeffs(),
                    opacity: place.opacity,
                    clip: (clip && !child_clip).then_some([w, h]),
                    corners: (clip && !child_clip).then(radii),
                    grade: None,
                    blend: Default::default(),
                    blend_space: None,
                    mask: None,
                    streak: None,
                    blur: 0.0,
                    warp: None,
                    filter: None,
                    displace: None,
                });
                let (fill, stroke) = (self.color("fill", t), self.color("stroke", t));
                if fill.is_some() || stroke.is_some() || shadows.is_some() {
                    items.push(Item::Box {
                        place: crate::scene::Place {
                            x: w / 2.0,
                            y: h / 2.0,
                            rotate: 0.0,
                            scale: 1.0,
                            scale_x: 1.0,
                            scale_y: 1.0,
                            anchor_x: None,
                            anchor_y: None,
                            opacity: 1.0,
                            anchor_along_x: 0.5,
                        },
                        w,
                        h,
                        radius: self.num("radius", t, 0.0),
                        corners: self.corners(t),
                        shadows,
                        fill,
                        stroke,
                        stroke_width: self.num("strokeWidth", t, 0.0),
                    });
                }
                if child_clip {
                    items.push(box_shadow::layer(1.0, Some(([w, h], radii()))));
                }
                for (ch, [dx, dy]) in slots {
                    let at = At {
                        dx: dx + w / 2.0,
                        dy: dy + h / 2.0,
                        cam: None,
                        exposure: None,
                        ..t
                    };
                    contents(std::slice::from_ref(ch), at, false, cx, items, None);
                }
                if child_clip {
                    items.push(Item::Pop);
                }
                items.push(Item::Pop);
                if anchored {
                    return place.anchor(w, h);
                }
            }
            Kind::Group => {
                let local = self.group_time(t);
                let blend = self.layer_blend(t);
                let mask = match self.str("mask").as_deref() {
                    Some("alpha") => Some(MaskMode::Alpha),
                    Some("luma") => Some(MaskMode::Luma),
                    Some("inverse") => Some(MaskMode::Inverse),
                    Some("displace") => Some(MaskMode::Displace),
                    _ => None,
                };
                let size = [self.num("w", t, 0.0), self.num("h", t, 0.0)];
                let clip = self.bool("clip").then_some(size);
                // a group that is not placed itself (no x, y, z, rotate or scale) is only a container of time, mask
                // or blend: what it holds is still seen by the camera outside it
                let through = t.cam.filter(|_| !self.placed());
                let matrix = if through.is_some() {
                    [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]
                } else {
                    crate::placed(&place, 0., 0.).as_coeffs()
                };
                let warp = if projected || self.screen_layer() {
                    None
                } else {
                    turned(
                        self.num("rotateX", t, 0.0),
                        self.num("rotateY", t, 0.0),
                        self.num("perspective", t, 0.0),
                        self.num("originZ", t, 0.0),
                    )
                    .map(|h| around_anchor(h, place))
                };
                items.push(Item::Push {
                    matrix,
                    opacity: if through.is_some() {
                        self.num("opacity", t, 1.0).clamp(0.0, 1.0)
                    } else {
                        place.opacity
                    },
                    clip,
                    corners: clip
                        .and_then(|_| self.prop("radius").map(|_| [self.num("radius", t, 0.); 4])),
                    grade: None,
                    blend,
                    blend_space: match self.prop(SRGB) {
                        Some(Param::Fixed(Value::Bool(true))) => Some(BlendSpace::Srgb),
                        Some(Param::Fixed(Value::Bool(false))) => Some(BlendSpace::Linear),
                        _ => None,
                    },
                    mask,
                    streak: None,
                    blur: 0.0,
                    warp,
                    filter: None,
                    displace: (mask == Some(MaskMode::Displace))
                        .then(|| [self.num("displaceX", t, 0.0), self.num("displaceY", t, 0.0)]),
                });
                let inner = At {
                    t: local.t,
                    fps: local.fps,
                    dx: 0.0,
                    dy: 0.0,
                    size: if size.iter().all(|d| d.is_finite() && *d > 0.0) {
                        size
                    } else {
                        t.size
                    },
                    cam: through,
                    // seen through, its scaleZ stretches the depth of what it holds; placed, they are drawn flat
                    depth: through.and(local.depth),
                    ..t
                };
                contents(&self.children, inner, mask.is_some(), cx, items, None);
                items.push(Item::Pop);
            }
            Kind::Instances => {
                // its node at each particle living at t, around its place; each copy reads its particle's index as `i`
                let (Some(points), Some(of)) = (self.children.first(), self.children.get(1)) else {
                    return [0.; 2];
                };
                items.push(Item::Push {
                    matrix: crate::placed(&place, 0., 0.).as_coeffs(),
                    opacity: place.opacity,
                    clip: None,
                    corners: None,
                    grade: None,
                    blend: Default::default(),
                    blend_space: None,
                    mask: None,
                    streak: None,
                    blur: 0.0,
                    warp: None,
                    filter: None,
                    displace: None,
                });
                let scale = self.num("scale", t, 1.0);
                let shrink = self.bool("shrink");
                let align = self.str("align").as_deref() == Some("velocity");
                for p in particles(points, t, cx.paths) {
                    // its copy reads where the particle was born as `p.x`, `p.y`
                    let was = UNIT.with(|c| {
                        c.replace(Some(UnitNow {
                            text: String::new(),
                            info: [
                                p.born[0], p.born[1], 0., 0., 0., 0., 0., 0., p.age, p.life, p.vx,
                                p.vy,
                            ],
                            source: None,
                        }))
                    });
                    let age = p.age / p.life;
                    let at = At {
                        t: age,
                        i: p.index as f64,
                        ..t
                    };
                    let k = scale
                        * p.size
                        * self.num("scaleOverLife", at, 1.)
                        * if shrink { 1. - age } else { 1. };
                    let moving = p.vx != 0. || p.vy != 0.;
                    let matrix = if align && moving {
                        let speed = p.vx.hypot(p.vy);
                        let (x, y) = (p.vx / speed * k, p.vy / speed * k);
                        [x, y, -y, x, p.x, p.y]
                    } else {
                        [k, 0., 0., k, p.x, p.y]
                    };
                    let streak = t.exposure.and_then(|e| e.particle(p.vx, p.vy));
                    items.push(Item::Push {
                        matrix,
                        opacity: self.num("opacityOverLife", at, 1.).clamp(0., 1.),
                        clip: None,
                        corners: None,
                        grade: None,
                        blend: Default::default(),
                        blend_space: None,
                        mask: None,
                        streak,
                        blur: 0.0,
                        warp: None,
                        filter: None,
                        displace: None,
                    });
                    of.paint(
                        At {
                            i: p.index as f64,
                            dx: 0.0,
                            dy: 0.0,
                            exposure: None,
                            cam: None,
                            ..t
                        },
                        cx,
                        items,
                    );
                    UNIT.with(|c| *c.borrow_mut() = was);
                    items.push(Item::Pop);
                }
                items.push(Item::Pop);
            }
            Kind::Units => {
                // its text laid out where it is placed, not drawn; the rest of its children once at each unit's centre
                let Some((src, rest)) = self
                    .children
                    .split_first()
                    .filter(|(s, _)| s.kind == Kind::Text)
                else {
                    return [0.; 2];
                };
                items.push(Item::Push {
                    matrix: crate::placed(&place, 0., 0.).as_coeffs(),
                    opacity: place.opacity,
                    clip: None,
                    corners: None,
                    grade: None,
                    blend: Default::default(),
                    blend_space: None,
                    mask: None,
                    streak: None,
                    blur: 0.0,
                    warp: None,
                    filter: None,
                    displace: None,
                });
                let inner = At {
                    dx: 0.0,
                    dy: 0.0,
                    cam: None,
                    ..t
                };
                let item = std::rc::Rc::new(src.text_item(src.place(inner), inner));
                let Item::Text {
                    text,
                    place: tp,
                    align,
                    size,
                    path_offset,
                    ..
                } = &*item
                else {
                    unreachable!()
                };
                let [bw, bh] = cx.text_size(&item);
                // the text box's top left, where its runs are measured from (a text is placed by its box's centre)
                let [ax, ay] = tp.anchor(bw, bh);
                let (ox, oy) = (tp.x - ax, tp.y - ay);
                let split = self.str("split").unwrap_or_else(|| "auto".into());
                let runs = unit_runs(text, &split, |r| cx.span_box(&item, r));
                let n = runs.len();
                // a text on a path: each unit's middle at its distance along the line, turned to the path, as the
                // painter puts its glyphs (a unit's middle about 0.35 em above the baseline the path carries)
                let along = src.text_path(inner, cx.paths).map(|(p, _)| {
                    let flat = Flat::new(&p);
                    let anchor = match align.as_deref() {
                        Some("left" | "start") => 0.0,
                        Some("right" | "end") => bw,
                        _ => bw / 2.0,
                    };
                    let first = runs.first().map_or(0.0, |u| u.at[1] + u.at[3] / 2.0);
                    (path_offset.distance(flat.length()) - anchor, first, flat)
                });
                for (k, u) in runs.into_iter().enumerate() {
                    let [x, y, w, h] = u.at;
                    let unit_at = match &along {
                        Some((from, first, flat)) => {
                            let Some((p, turn)) = flat.at_length(from + x + w / 2.0) else {
                                continue;
                            };
                            kurbo::Affine::translate(p.to_vec2())
                                * kurbo::Affine::rotate(turn)
                                * kurbo::Affine::translate((
                                    0.0,
                                    y + h / 2.0 - first - 0.35 * size + path_offset.shift,
                                ))
                        }
                        None => kurbo::Affine::translate((ox + x + w / 2.0, oy + y + h / 2.0)),
                    };
                    let centre = unit_at * kurbo::Point::ZERO;
                    let info = [
                        centre.x,
                        centre.y,
                        w,
                        h,
                        u.word as f64,
                        u.line as f64,
                        u.punct as u8 as f64,
                        u.cjk as u8 as f64,
                        0.,
                        0.,
                        0.,
                        0.,
                    ];
                    let was = UNIT.with(|c| {
                        c.replace(Some(UnitNow {
                            text: text[u.range[0]..u.range[1]].to_owned(),
                            info,
                            source: Some(item.clone()),
                        }))
                    });
                    let at = At {
                        i: k as f64,
                        unit: [k as f64, n as f64],
                        dx: 0.0,
                        dy: 0.0,
                        cam: None,
                        ..t
                    };
                    items.push(Item::Push {
                        matrix: unit_at.as_coeffs(),
                        opacity: 1.0,
                        clip: None,
                        corners: None,
                        grade: None,
                        blend: Default::default(),
                        blend_space: None,
                        mask: None,
                        streak: None,
                        blur: 0.0,
                        warp: None,
                        filter: None,
                        displace: None,
                    });
                    for ch in rest {
                        ch.paint(at, cx, items);
                    }
                    items.push(Item::Pop);
                    UNIT.with(|c| *c.borrow_mut() = was);
                }
                items.push(Item::Pop);
            }
            Kind::Repeat => self.repeat(place, t, cx, items),
        }
        [place.anchor_x.unwrap_or(0.), place.anchor_y.unwrap_or(0.)]
    }
}

/// A particle living at some time: its index (the order it was born in), where it is, how old it is and how long it
/// lives.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Particle {
    pub index: usize,
    pub x: f64,
    pub y: f64,
    /// where it was born, which a copy of an `<Instances>` reads as `p.x`, `p.y`
    pub born: [f64; 2],
    /// Final velocity in local px/s, including the Solver's forces.
    pub vx: f64,
    pub vy: f64,
    /// Scale multiplier picked once at birth.
    pub size: f64,
    pub age: f64,
    pub life: f64,
}

/// Keep the newest candidates before testing each lifetime at birth.
const PARTICLES: usize = 100_000;

/// The particles an `<Emitter>`, or a `<Solver>` over one, has living at `t`, oldest first. Each is born at
/// n / rate and sent from the emitter's place at its birth; a solver's gravity and drag are worked out exactly
/// (v' = g − k v), so any time is drawn on its own and comes out the same whichever way the playhead arrived.
pub fn particles(points: &Node, t: At, paths: &PathCache) -> Vec<Particle> {
    let (emitter, gravity, drag) = match points.kind {
        Kind::Solver => match points.children.first() {
            Some(e) if e.kind == Kind::Emitter => (
                e,
                points.num("gravity", t, 0.0),
                points.num("drag", t, 0.0).max(0.0),
            ),
            _ => return vec![],
        },
        Kind::Emitter => (points, 0.0, 0.0),
        _ => return vec![],
    };
    let Some(window) = particle_limit::Window::new(emitter, t) else {
        return vec![];
    };
    let births = &window.births;
    let seed = window.seed;
    let rand = |n, k| particle_forces::draw(seed, n, k);
    let forces = particle_forces::Forces::new(points, gravity, drag, seed);
    let mut launches = Vec::new();
    // with a path, each is born on its area or its edge as the path is at that birth
    let from = emitter.children.first().map(|shape| {
        let on_edge = emitter.str("on").as_deref() == Some("edge");
        (shape, on_edge, HashMap::<u64, Flat>::new())
    });
    let mut from = from;
    let mut out = vec![];
    for n in window.candidates() {
        let born = births.born(n);
        let at = At { t: born, ..t };
        let life = particle_forces::life(emitter, at, seed, n);
        let age = t.t - born;
        if age < 0.0 || age >= life {
            continue;
        }
        let [bx, by] = {
            let (ex, ey) = (emitter.num("x", at, 0.0), emitter.num("y", at, 0.0));
            match &mut from {
                Some((shape, on_edge, births)) => {
                    let shape_at = At {
                        dx: 0.0,
                        dy: 0.0,
                        cam: None,
                        ..at
                    };
                    let (path, key, m) = shape.placed_geometry(shape_at, paths);
                    let mut k = vec![key];
                    k.extend(m.as_coeffs().map(f64::to_bits));
                    let births = births
                        .entry(key_of(&k))
                        .or_insert_with(|| Flat::new(&(m * (*path).clone())));
                    let pick = |j: u64| {
                        mix64(
                            seed.wrapping_mul(0x1000_0001)
                                ^ ((n as u64) << 3 | 2)
                                ^ j.wrapping_mul(0x9e37_79b9_7f4a_7c15),
                        )
                    };
                    let [x, y] = births.birth(*on_edge, pick);
                    [ex + x, ey + y]
                }
                None => [ex, ey],
            }
        };
        let angle =
            emitter.num("angle", at, -90.0) + (rand(n, 0) - 0.5) * emitter.num("spread", at, 30.0);
        let speed = emitter.num("speed", at, 200.0)
            * if emitter.prop("speedVariance").is_some() {
                particle_forces::factor(emitter, "speedVariance", at, seed, n, 1)
            } else {
                0.5 + 0.5 * rand(n, 1)
            };
        let (sn, cs) = angle.to_radians().sin_cos();
        let (vx, vy) = (cs * speed, sn * speed);
        if forces.is_some() {
            launches.push(kurbo::Vec2::new(vx, vy));
        }
        // how far a unit of starting speed carries it after `age`, slowed by drag
        let (decay, carry, fall) = if drag < 1e-9 {
            (1., age, age * age / 2.0)
        } else {
            let decay = (-drag * age).exp();
            let e = (1.0 - decay) / drag;
            (decay, e, (age - e) / drag)
        };
        out.push(Particle {
            index: n,
            x: bx + vx * carry,
            y: by + vy * carry + gravity * fall,
            born: [bx, by],
            vx: vx * decay,
            vy: vy * decay + gravity * carry,
            size: particle_forces::factor(emitter, "sizeVariance", at, seed, n, 4),
            age,
            life,
        });
    }
    let mut history = wind::History::default();
    if points.kind == Kind::Solver && points.prop("wind").is_some() {
        let record = forces.as_ref().is_some_and(|f| f.target.is_some());
        wind::apply(
            points,
            t,
            births,
            drag,
            &mut out,
            record.then_some(&mut history),
        );
    }
    if let Some(forces) = forces {
        forces.apply(points, t, &mut out, &launches, births, &history);
    }
    out
}

mod wind {
    //! A horizontal force shared by the living particles. Integrate one trajectory over their lifetimes, then
    //! subtract the part each one missed. Work is linear in steps plus particles, even for a dense emitter.

    use super::particle_limit::Births;
    use super::{At, Node, Particle};
    use crate::time::{TICKS, ticks};
    use std::cell::Cell;

    pub(super) const HZ: i64 = 120;
    const STEP: i64 = TICKS / HZ;
    // Keep eight seconds per drawing thread. Longer flights stream through the same integrator.
    const KEEP: usize = 8 * HZ as usize;

    #[derive(Clone, Copy, Default)]
    struct State {
        x: f64,
        v: f64,
        last_gust: Option<i64>,
    }

    /// Exact travel under constant drag and acceleration over one step.
    pub(super) struct Motion {
        pub decay: f64,
        pub carry: f64,
        pub fall: f64,
    }

    fn carry(drag: f64, dt: f64) -> f64 {
        if drag < 1e-9 {
            dt
        } else {
            -(-drag * dt).exp_m1() / drag
        }
    }

    impl Motion {
        fn new(drag: f64) -> Self {
            Self::over(drag, 1.0 / HZ as f64)
        }

        pub(super) fn over(drag: f64, dt: f64) -> Self {
            let carry = carry(drag, dt);
            let fall = if drag < 1e-9 {
                dt * dt / 2.0
            } else {
                (dt - carry) / drag
            };
            Self {
                decay: if drag < 1e-9 { 1.0 } else { (-drag * dt).exp() },
                carry,
                fall,
            }
        }

        fn advance(&self, mut s: State, step: i64, a: f64) -> State {
            s.x += s.v * self.carry + a * self.fall;
            s.v = s.v * self.decay + a * self.carry;
            if a != 0.0 {
                s.last_gust = Some(step);
            }
            s
        }
    }

    #[derive(Default)]
    struct Track {
        origin: i64,
        drag: f64,
        // Input on step n and the checkpoint just after it. Recheck samples because a curve edit can change
        // values before the edited key, and different instances may give the same expression different inputs.
        steps: Vec<(f64, State)>,
    }

    impl Track {
        fn start(&mut self, origin: i64, drag: f64) {
            if self.origin != origin || self.drag != drag {
                self.steps.clear();
                self.origin = origin;
                self.drag = drag;
            }
        }

        fn next(&mut self, motion: &Motion, step: i64, prev: State, a: f64) -> State {
            let index = (step - self.origin) as usize;
            if let Some(&(old, state)) = self.steps.get(index) {
                if a == old {
                    return state;
                }
                self.steps.truncate(index);
            }
            let state = motion.advance(prev, step, a);
            if index < KEEP {
                self.steps.push((a, state));
            }
            state
        }
    }

    thread_local! {
        static TRACK: Cell<Track> = Cell::default();
    }

    /// A particle first feels the wind on the first whole step after (or at) its birth.
    fn born(index: usize, births: &Births) -> i64 {
        let birth = ticks(births.born(index));
        birth / STEP + i64::from(birth % STEP != 0)
    }

    /// Only a position-dependent force needs intermediate gust displacements.
    #[derive(Default)]
    pub(super) struct History {
        origin: i64,
        states: Vec<State>,
    }

    impl History {
        pub(super) fn displacement(&self, birth: f64, time: f64, drag: f64) -> f64 {
            let start = ticks(birth).saturating_add(STEP - 1) / STEP;
            let end = ticks(time) / STEP;
            if self.states.is_empty() || end <= start {
                return 0.;
            }
            let initial = self.states[(start - self.origin) as usize];
            let now = self.states[(end - self.origin) as usize];
            now.x - initial.x - initial.v * carry(drag, (end - start) as f64 / HZ as f64)
        }

        /// Each step's displacement and velocity, folded into one word, from its first step.
        pub(super) fn samples(&self) -> (i64, Vec<u64>) {
            let states = self
                .states
                .iter()
                .map(|s| super::key_of(&[s.x.to_bits(), s.v.to_bits()]));
            (self.origin, states.collect())
        }
    }

    pub(super) fn apply(
        solver: &Node,
        at: At,
        births: &Births,
        drag: f64,
        particles: &mut [Particle],
        mut history: Option<&mut History>,
    ) {
        let Some(first) = particles.first() else {
            return;
        };
        let end = ticks(at.t) / STEP;
        let first_step = born(first.index, births);
        if end <= first_step {
            return;
        }
        // Align to whole seconds so the same checkpoints survive while older particles expire.
        let origin = first_step / HZ * HZ;
        let motion = Motion::new(drag);
        // Take the track out while evaluating expressions. A nested evaluation can use a fresh one.
        let mut track = TRACK.take();
        track.start(origin, drag);
        let mut step = origin;
        let mut state = State::default();
        if let Some(h) = &mut history {
            h.origin = origin;
            h.states.push(state);
        }
        let mut starts = Vec::with_capacity(particles.len());
        let mut advance = |until: i64| {
            while step < until {
                let a = solver.num(
                    "wind",
                    At {
                        t: step as f64 / HZ as f64,
                        ..at
                    },
                    0.0,
                );
                state = track.next(&motion, step, state, if a.is_finite() { a } else { 0.0 });
                if let Some(h) = &mut history {
                    h.states.push(state);
                }
                step += 1;
            }
            state
        };
        for p in particles.iter() {
            let start = born(p.index, births).min(end);
            starts.push((start, advance(start)));
        }
        let now = advance(end);
        TRACK.set(track);
        for (p, (start, birth)) in particles.iter_mut().zip(starts) {
            if now.last_gust.is_some_and(|last| last >= start) {
                // The trajectory before birth contributes its existing displacement plus the distance its
                // velocity would have covered under drag, without any further wind. Remove both.
                let age = (end - start) as f64 / HZ as f64;
                p.x += now.x - birth.x - birth.v * carry(drag, age);
                let decay = if drag < 1e-9 { 1. } else { (-drag * age).exp() };
                p.vx += now.v - birth.v * decay;
            }
        }
    }

    #[test]
    fn wind_checkpoints_stop_at_the_first_changed_step_and_stay_bounded() {
        let mut track = Track::default();
        let motion = Motion::new(0.);
        let mut state = State::default();
        for step in 0..(KEEP + 100) {
            state = track.next(&motion, step as i64, state, 1.);
        }
        assert_eq!(track.steps.len(), KEEP);
        let checkpoint = track.steps[119].1;
        let edited = track.next(&motion, 120, checkpoint, -1.);
        assert_eq!(track.steps.len(), 121);
        assert_eq!(track.steps[119].1.v, checkpoint.v);
        assert!(edited.v < checkpoint.v);
    }
}

/// How the composition itself is drawn, where a container inside it is not.
#[derive(Clone, Copy, Default)]
struct Whole {
    /// the Studio's viewpoint, in place of the composition's camera
    view: Option<Cam>,
    only: Holding,
}

/// The elements of a composition a frame is sampled of: those that hold, in themselves or in what is in them, ...
#[derive(Clone, Copy, Default)]
enum Holding {
    #[default]
    Anything,
    /// a video
    Clips,
    /// a video or a picture file
    Media,
}

impl Holding {
    fn takes(self, node: &Node) -> bool {
        match self {
            Holding::Anything => true,
            Holding::Clips => node.has_video(),
            Holding::Media => node.has_video() || node.has_picture(),
        }
    }
}

/// A container's elements as its camera sees them: under a camera with perspective, a folder (`Node::folds`) gives way to
/// what it holds, each with the folders it is in, the innermost first. A mask stays the one element it is.
fn unfolded<'a>(
    children: &'a [Node],
    inner: At,
    masked: bool,
    within: &mut Vec<&'a Node>,
    out: &mut Vec<(&'a Node, Vec<&'a Node>)>,
) {
    for (n, c) in children.iter().enumerate() {
        if inner.cam.is_some() && !(masked && n == 0) && c.folds() {
            if c.drawn(inner) {
                within.insert(0, c);
                unfolded(&c.children, inner, false, within, out);
                within.remove(0);
            }
        } else {
            out.push((c, within.clone()));
        }
    }
}

/// A container's elements at its own time: seen through its last camera (or the Studio's viewpoint, for the
/// composition itself), ordered by depth, the first one the mask when it is masked.
fn contents(
    children: &[Node],
    mut inner: At,
    masked: bool,
    cx: &Cx,
    items: &mut Vec<Item>,
    whole: Option<Whole>,
) {
    let Whole { view, only } = whole.unwrap_or_default();
    let _scope = Scope::enter(children, inner);
    // the composition's own elements may be steady (`steady`); the containers inside them are not
    let shared = steady::Frame::take();
    let ids = std::cell::OnceCell::new();
    // a viewpoint sees the whole space in perspective, at every time, with no blur of its own
    if view.is_some() {
        inner.cam = view;
        inner.exposure = None;
    }
    // the last camera in it sees its children: with perspective each is placed where its depth projects;
    // flat, the whole group is moved, turned and zoomed about the frame's centre
    let flat = filming(children, inner)
        .filter(|_| view.is_none())
        .and_then(|c| {
            let cam = camera(c, children, inner);
            // Sample the same camera even at a cut.
            inner.exposure = (cam.shutter > 0. && inner.fps > 0.).then(|| {
                let seconds = cam.shutter / 360. / inner.fps;
                let before = camera(
                    c,
                    children,
                    At {
                        t: inner.t - seconds,
                        ..inner
                    },
                );
                cam.exposure(before, seconds)
            });
            if cam.lens > 0.0 {
                inner.cam = Some(cam);
                None
            } else {
                Some(cam)
            }
        });
    // the outermost container drawn is the composition: its camera is the one a hit says points in
    SURFACES.with(|s| {
        if let Some(s) = s.borrow_mut().as_mut() {
            s.root.get_or_insert(inner.cam);
        }
    });
    if let Some(cam) = flat {
        items.push(Item::Push {
            matrix: cam.flat().as_coeffs(),
            opacity: 1.0,
            clip: None,
            corners: None,
            grade: None,
            blend: Default::default(),
            blend_space: None,
            mask: None,
            streak: None,
            blur: 0.0,
            warp: None,
            filter: None,
            displace: None,
        });
    }
    // depth orders what has it (nearer over farther), the rest keep their order; under a perspective camera an
    // element in front comes after every depth and a fixed one after that, and a line in depth is ordered piece by
    // piece (unless this is the inside of one piece already being drawn)
    let entire = PIECE.with(|c| c.get()).is_none();
    // what a folder holds stands in this depth, each element at its own: the folder is no one thing to place
    let mut level: Vec<(&Node, Vec<&Node>)> = vec![];
    unfolded(children, inner, masked, &mut vec![], &mut level);
    let mut order: Vec<(usize, &Node, Option<usize>)> = vec![];
    let mut keys: Vec<(u8, i64, usize, usize)> = vec![];
    let mut any = false;
    for (n, (c, folders)) in level.iter().enumerate() {
        let c = *c;
        let whole = c;
        let _folders = Scope::folders(folders, inner);
        if !only.takes(c) {
            continue;
        }
        // what is kept on the frame is the camera's: a viewpoint leaves it out
        if !c.drawn(inner) || !c.matted().drawn(inner) || (view.is_some() && c.matted().fixed()) {
            continue;
        }
        // a mask is drawn before everything it shows, wherever its depth is
        if masked && n == 0 {
            order.push((n, c, None));
            keys.push((0, i64::MIN, n, 0));
            continue;
        }
        let c = c.matted();
        let inner = c.view(inner, flat);
        let deep = inner.cam.is_some() && entire;
        let class = if !deep {
            0
        } else if c.fixed() {
            2
        } else if c.in_front(inner) {
            1
        } else {
            0
        };
        any |= class > 0;
        let key = |d: Option<f64>| (d.unwrap_or(0.0) * 100.0).round() as i64;
        match c.line(inner).filter(|_| deep && std::ptr::eq(c, whole)) {
            Some((line, at)) => {
                any = true;
                for (p, d) in line.piece_depths(at).into_iter().enumerate() {
                    order.push((n, c, Some(p)));
                    keys.push((class, key(Some(d)), n, p));
                }
            }
            None => {
                let d = c.depth(inner);
                any |= d.is_some();
                order.push((n, whole, None));
                keys.push((class, key(d), n, 0));
            }
        }
    }
    if any {
        let mut idx: Vec<usize> = (0..order.len()).collect();
        idx.sort_by_key(|&i| keys[i]);
        order = idx.into_iter().map(|i| order[i]).collect();
    }
    // each adjustment grades what is drawn before it: a layer for each opens before the first element, the last
    // adjustment's outermost, and closes, graded, where it stands
    // (a grade that holds shapes is a backdrop filter, laid where it stands; the others open a layer here)
    let grades: Vec<&Node> = order
        .iter()
        .map(|(_, c, _)| *c)
        .filter(|c| c.adjusts())
        .collect();
    for g in grades.iter().rev() {
        let filter = g.kind == Kind::Shader;
        items.push(Item::Push {
            matrix: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
            opacity: 1.0,
            clip: None,
            corners: None,
            grade: (!filter).then(|| g.grade(inner)),
            blend: Default::default(),
            blend_space: None,
            mask: None,
            streak: None,
            blur: if filter {
                0.0
            } else {
                g.num("blur", inner, 0.0).max(0.0)
            },
            warp: None,
            filter: filter.then(|| crate::scene::Filter {
                frag: g.str("frag").unwrap_or_default(),
                time: inner.t,
                uniforms: g.uniforms(inner),
                reads: g.reads(),
                files: g.picture_files(),
                steps: g
                    .children
                    .iter()
                    .map(|s| crate::scene::FilterStep {
                        frag: s.str("frag").unwrap_or_default(),
                        uniforms: s.uniforms(inner),
                        reads: s.reads(),
                        files: s.picture_files(),
                        size: s
                            .props
                            .contains_key("w")
                            .then(|| ["w", "h"].map(|k| s.num(k, inner, 0.0) as u32)),
                        resolution: s.num("resolution", inner, 1.0).clamp(0.05, 1.0),
                    })
                    .collect(),
                reach: g.num("reach", inner, 0.0).clamp(0.0, 1e4),
                linear: on(&g.props, "linear"),
            }),
            displace: None,
        });
    }
    // the ground is the first of what an adjustment changes; a composition inside another draws its own as an element
    if whole.is_some() && !grades.is_empty() {
        items.push(Item::Ground);
    }
    // a mask not drawn now lets nothing through (`inverse`: everything), rather than leaving what follows to be it
    if masked && !order.iter().any(|(n, ..)| *n == 0) {
        items.push(Item::MaskEnd);
    }
    for (n, ch, piece) in order {
        let from = items.len();
        let _folders = Scope::folders(&level[n].1, inner);
        // a lens of its own: the container has no camera with perspective, and it is switched into depth (`view`)
        let unlensed = inner.cam.is_none();
        let inner = ch.view(inner, flat);
        if ch.kind == Kind::Grade && !ch.children.is_empty() {
            // what is behind its shapes (all drawn so far where this container is laid), copied in, graded and
            // blurred, and shown through the shapes' alpha
            items.push(Item::Push {
                matrix: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
                opacity: 1.0,
                clip: None,
                corners: None,
                grade: Some(ch.grade(inner)),
                blend: Default::default(),
                blend_space: None,
                mask: Some(MaskMode::Alpha),
                streak: None,
                blur: ch.num("blur", inner, 0.0).max(0.0),
                warp: None,
                filter: None,
                displace: None,
            });
            for c in &ch.children {
                c.paint(inner, cx, items);
            }
            items.push(Item::MaskEnd);
            items.push(Item::Backdrop);
            items.push(Item::Pop);
            continue;
        }
        if ch.adjusts() {
            items.push(Item::Pop);
            continue;
        }
        // one that draws the same at every time, seen flat with no camera and drawn whole: its items as sampled the
        // first time, under its steady key and what this frame shares with every other
        let hold = shared
            .filter(|_| {
                view.is_none()
                    && flat.is_none()
                    && inner.cam.is_none()
                    && inner.exposure.is_none()
                    && piece.is_none()
                    && !(n == 0 && masked)
                    && steady::Shown::whole(ch)
            })
            .and_then(|shared| {
                // every id in the composition, gathered only while whether an element is steady is first worked out
                let named = |id: &str| {
                    ids.get_or_init(|| {
                        fn all<'a>(
                            nodes: &'a [Node],
                            out: &mut std::collections::HashSet<&'a str>,
                        ) {
                            for n in nodes {
                                out.insert(&n.id);
                                all(&n.children, out);
                            }
                        }
                        let mut out = std::collections::HashSet::new();
                        all(children, &mut out);
                        out
                    })
                    .contains(id)
                };
                ch.steady(&named).map(|key| steady::mix(key, shared))
            });
        // solo and hide keep or drop a steady element whole, by a run of its one item
        let mark = |items: &[Item]| {
            MARKS.with(|m| {
                if let Some(m) = m.borrow_mut().as_mut() {
                    m.push(crate::boxes::Mark {
                        folded: false,
                        effect_pass: ch.effect_pass,
                        id: ch.id.clone(),
                        track: ch.track.clone(),
                        start: items.len() - 1,
                        end: items.len(),
                        container: false,
                        anchor: [0.0; 2],
                        size: None,
                    });
                }
            })
        };
        if let Some(key) = hold
            && let Some(found) = steady::found(key)
        {
            items.push(found);
            mark(items);
            continue;
        }
        let mut sampled = Vec::new();
        // a steady element's runs are its own items' places, not the frame's: set aside while it is sampled
        let marks = hold.and_then(|_| MARKS.with(|m| m.borrow_mut().take()));
        {
            let items: &mut Vec<Item> = if hold.is_some() {
                &mut sampled
            } else {
                &mut *items
            };
            let mask = n == 0 && masked;
            let mut inner = inner;
            if mask {
                inner.exposure = None;
            }
            let streak = (!mask).then(|| ch.motion(&mut inner)).flatten();
            let blur = ch.blur(inner, flat);
            let layer = streak.is_some() || blur > 0.0;
            // the first item it draws: the pushes before it map its container's frame to the composition's
            let first = items.len();
            if layer {
                items.push(Item::Push {
                    matrix: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
                    opacity: 1.0,
                    clip: None,
                    corners: None,
                    grade: None,
                    blend: Default::default(),
                    blend_space: None,
                    mask: None,
                    streak,
                    blur,
                    warp: None,
                    filter: None,
                    displace: None,
                });
            }
            // a fixed element is drawn where it is on the frame: the flat camera's move undone for it
            let undo = flat.filter(|_| ch.fixed()).map(|cam| {
                let (s, c) = cam.roll.to_radians().sin_cos();
                let (cs, sn) = (c / cam.zoom.max(1e-9), s / cam.zoom.max(1e-9));
                let [w, h] = cam.frame;
                let (ex, ey) = (
                    cam.x - (cs * w - sn * h) / 2.0,
                    cam.y - (sn * w + cs * h) / 2.0,
                );
                [cs, sn, -sn, cs, ex, ey]
            });
            if let Some(matrix) = undo {
                items.push(Item::Push {
                    matrix,
                    opacity: 1.0,
                    clip: None,
                    corners: None,
                    grade: None,
                    blend: Default::default(),
                    blend_space: None,
                    mask: None,
                    streak: None,
                    blur: 0.0,
                    warp: None,
                    filter: None,
                    displace: None,
                });
            }
            if piece.is_some() {
                PIECE.with(|c| c.set(piece));
            }
            // under a turned camera an element is a plane at its depth, seen at an angle: drawn flat around its centre and
            // laid down through the plane's projective map (camera.md, point 5)
            // A group with a custom perspective/pivot still supplies its own local warp.
            let own_plane = ch.kind != Kind::Group
                || (ch.placed()
                    && !ch.props.contains_key("perspective")
                    && (ch.bool("threeD") || !ch.props.contains_key("originZ")));
            let (rx, ry) = if own_plane && inner.cam.is_some() {
                (ch.num("rotateX", inner, 0.), ch.num("rotateY", inner, 0.))
            } else {
                (0., 0.)
            };
            let (roll, tilted) = ch.parent_turn(inner);
            let angled = tilted || rx != 0. || ry != 0.;
            let plane = inner.cam.filter(|c| {
                (c.turned() || angled)
                    && !FACING.with(|f| f.get())
                    && piece.is_none()
                    && !ch.fixed()
                    && ch.points().is_none()
                    && !matches!(ch.kind, Kind::Camera | Kind::Null | Kind::Audio)
                    && (ch.kind != Kind::Group || ch.placed())
            });
            // the plane it lies on in its camera's space: turned with it, or at its depth (facing the camera when a
            // turned camera draws what it sees as facing it)
            let surface = inner
                .cam
                .filter(|_| {
                    piece.is_none()
                        && !ch.fixed()
                        && ch.points().is_none()
                        && !matches!(ch.kind, Kind::Camera | Kind::Null | Kind::Audio)
                        && (ch.kind != Kind::Group || ch.placed())
                })
                .map(|cam| {
                    let [x, y, z] = ch.world(inner);
                    let (origin, u, v) = if angled {
                        // place() already applies the parents' in-plane turns. Remove those
                        // before applying the actual (noncommuting) chain to the two axes.
                        let axis = |v| ch.parent_vector(inner, tilt_plane(spin(v, -roll), rx, ry));
                        let (u, v) = (axis([1., 0., 0.]), axis([0., 1., 0.]));
                        // Translate to the pivot, turn and translate back. The pivot
                        // offset is in the layer's parent space, before the parent chain.
                        let oz = ch.num("originZ", inner, 0.);
                        let normal = tilt_plane([0., 0., oz], rx, ry);
                        let mut shift = [-normal[0], -normal[1], oz - normal[2]];
                        let mut parent = ch.parent.as_deref();
                        while let Some(up) = parent {
                            let s = up.num("scale", inner, 1.);
                            shift = up.turn_vector(
                                inner,
                                [
                                    shift[0] * s,
                                    shift[1] * s,
                                    shift[2] * s * up.num("scaleZ", inner, 1.),
                                ],
                            );
                            parent = up.parent.as_deref();
                        }
                        let origin =
                            [0, 1, 2].map(|i| [x, y, z][i] + shift[i] - x * u[i] - y * v[i]);
                        (origin, u, v)
                    } else if cam.turned() && FACING.with(|f| f.get()) {
                        let [u, v, _] = cam.axes;
                        let origin = [0, 1, 2].map(|i| [x, y, z][i] - x * u[i] - y * v[i]);
                        (origin, u, v)
                    } else {
                        ([0., 0., z], [1., 0., 0.], [0., 1., 0.])
                    };
                    (cam, origin, u, v)
                });
            if let Some((cam, origin, u, v)) = surface.filter(|_| !ch.id.is_empty()) {
                SURFACES.with(|s| {
                    if let Some(s) = s.borrow_mut().as_mut()
                        && s.root == Some(Some(cam))
                    {
                        s.list.push(crate::boxes::Surface {
                            id: ch.id.clone(),
                            at: first,
                            plane: cam.plane_through(origin, u, v),
                            origin,
                            u,
                            v,
                        });
                    }
                });
            }
            // where it stands for the preview's axis handles (#2000): under whichever camera sees it, the filming one or
            // a lens of its own, its anchor as drawn and how a step of its own x, y and z moves it there
            if let Some((cam, origin, u, v)) =
                surface.filter(|_| !ch.id.is_empty() && ch.motion_path.is_none())
            {
                SURFACES.with(|s| {
                    if let Some(s) = s.borrow_mut().as_mut() {
                        let [x, y, _] = ch.world(inner);
                        let pivot = [0, 1, 2].map(|i| origin[i] + x * u[i] + y * v[i]);
                        // a step of its own x, y or z, through the groups stretching depth and the layers it follows:
                        // what Node::carry does to an offset, without the translations
                        let moves =
                            [[1., 0., 0.], [0., 1., 0.], [0., 0., inner.deep(1.)]].map(|mut m| {
                                let mut parent = ch.parent.as_deref();
                                while let Some(up) = parent {
                                    let k = up.num("scale", inner, 1.);
                                    m = up.turn_vector(
                                        inner,
                                        [
                                            m[0] * k,
                                            m[1] * k,
                                            m[2] * k * up.num("scaleZ", inner, 1.),
                                        ],
                                    );
                                    parent = up.parent.as_deref();
                                }
                                m
                            });
                        let [ox, oy] = ch.xy(inner);
                        // how it is turned, for the rotation rings: drawn as its plane is (the layers it follows turn it,
                        // their scales do not), about the point originZ puts in front of its anchor, carried as the
                        // turn's offset is above
                        let turn =
                            (own_plane && (angled || !FACING.with(|f| f.get()))).then(|| {
                                let [wx, wy, wz] = ch.world(inner);
                                let mut arm = [0., 0., ch.num("originZ", inner, 0.)];
                                let mut k = 1.;
                                let mut parent = ch.parent.as_deref();
                                while let Some(up) = parent {
                                    let s = up.num("scale", inner, 1.);
                                    k *= s;
                                    arm = up.turn_vector(
                                        inner,
                                        [
                                            arm[0] * s,
                                            arm[1] * s,
                                            arm[2] * s * up.num("scaleZ", inner, 1.),
                                        ],
                                    );
                                    parent = up.parent.as_deref();
                                }
                                let k = k * ch.num("scale", inner, 1.);
                                let sign = |v: f64| if v < 0. { -1. } else { 1. };
                                crate::boxes::Turn {
                                    angles: [rx, ry, ch.num("rotate", inner, 0.)],
                                    parent: [[1., 0., 0.], [0., 1., 0.], [0., 0., 1.]]
                                        .map(|e| ch.parent_vector(inner, e)),
                                    about: [wx + arm[0], wy + arm[1], wz + arm[2]],
                                    mirror: [
                                        sign(k * ch.num("scaleX", inner, 1.)),
                                        sign(k * ch.num("scaleY", inner, 1.)),
                                    ],
                                }
                            });
                        s.stands.push(crate::boxes::Stand {
                            id: ch.id.clone(),
                            at: first,
                            view: cam.view_map(),
                            pivot,
                            moves,
                            own: [ox, oy, ch.num("z", inner, 0.)],
                            plane: [u, v],
                            lens: if unlensed { "own" } else { "camera" },
                            turn,
                        });
                    }
                });
            }
            match plane {
                Some(cam) => {
                    let [x, y, z] = ch.world(inner);
                    let (sx, sy, s, seen) = cam.project(x, y, z);
                    if seen > 0.0 && s > 0.0 {
                        // the flat layer: the element at the scale its centre is seen, its centre where it is seen
                        let m = kurbo::Affine::translate((sx, sy))
                            * kurbo::Affine::scale(s)
                            * kurbo::Affine::translate((-x, -y));
                        let h = match surface {
                            Some((_, origin, u, v)) if angled => cam.plane_through(origin, u, v),
                            _ => cam.plane(z),
                        };
                        let mi = m.inverse().as_coeffs();
                        let mi = [mi[0], mi[2], mi[4], mi[1], mi[3], mi[5], 0.0, 0.0, 1.0];
                        let mut warp = [0.0; 9];
                        for r in 0..3 {
                            for c in 0..3 {
                                warp[r * 3 + c] =
                                    (0..3).map(|k| mi[r * 3 + k] * h[k * 3 + c]).sum();
                            }
                        }
                        items.push(Item::Push {
                            matrix: m.as_coeffs(),
                            opacity: seen,
                            clip: None,
                            corners: None,
                            grade: None,
                            blend: Default::default(),
                            blend_space: None,
                            mask: None,
                            streak: None,
                            blur: 0.0,
                            warp: Some(warp),
                            filter: None,
                            displace: None,
                        });
                        let flat = At { cam: None, ..inner };
                        ch.paint_plane(flat, cx, items, own_plane);
                        items.push(Item::Pop);
                    }
                }
                None => ch.paint(inner, cx, items),
            }
            if piece.is_some() {
                PIECE.with(|c| c.set(None));
            }
            if undo.is_some() {
                items.push(Item::Pop);
            }
            if layer {
                items.push(Item::Pop);
            }
            if n == 0 && masked {
                items.push(Item::MaskEnd);
            }
        }
        if let Some(key) = hold {
            if marks.is_some() {
                MARKS.with(|m| *m.borrow_mut() = marks);
            }
            items.push(steady::keep(key, sampled));
            mark(items);
        }
        // each folder it is in is picked, hidden and measured by what it holds, wherever that is drawn
        if items.len() > from && !level[n].1.is_empty() {
            MARKS.with(|m| {
                if let Some(m) = m.borrow_mut().as_mut() {
                    m.extend(level[n].1.iter().map(|folder| crate::boxes::Mark {
                        effect_pass: false,
                        id: folder.id.clone(),
                        track: folder.track.clone(),
                        start: from,
                        end: items.len(),
                        container: true,
                        folded: true,
                        anchor: [0.0; 2],
                        size: None,
                    }));
                }
            });
        }
    }
    if flat.is_some() {
        items.push(Item::Pop);
    }
}

/// A group's matrix already places its anchor. Apply its local perspective about that same
/// point by conjugating the warp with the translation to the anchor.
fn around_anchor(mut h: [f64; 9], place: Place) -> [f64; 9] {
    let (x, y) = (place.anchor_x.unwrap_or(0.), place.anchor_y.unwrap_or(0.));
    for row in h.chunks_exact_mut(3) {
        row[2] -= x * row[0] + y * row[1];
    }
    for col in 0..3 {
        h[col] += x * h[6 + col];
        h[3 + col] += y * h[6 + col];
    }
    h
}

/// A plane turned in depth about its origin and seen in perspective, as a projective map of the plane (row by row):
/// CSS `perspective(p) translateZ(oz) rotateX(x) rotateY(y) translateZ(−oz)`. None when it is not turned.
fn turned(x: f64, y: f64, perspective: f64, oz: f64) -> Option<[f64; 9]> {
    if x == 0.0 && y == 0.0 {
        return None;
    }
    let (sx, cx) = x.to_radians().sin_cos();
    let (sy, cy) = y.to_radians().sin_cos();
    // R = rotateX · rotateY, its columns
    let c1 = [cy, sx * sy, -cx * sy];
    let c2 = [0.0, cx, sx];
    let c3 = [sy, -sx * cy, cx * cy];
    let t = [-oz * c3[0], -oz * c3[1], oz - oz * c3[2]];
    let k = if perspective > 0.0 {
        1.0 / perspective
    } else {
        0.0
    };
    Some([
        c1[0],
        c2[0],
        t[0],
        c1[1],
        c2[1],
        t[1],
        -c1[2] * k,
        -c2[2] * k,
        1.0 - t[2] * k,
    ])
}

/// A stroke through points on screen (x, y, half its width there) as an outline to fill: a quad along each span and a
/// disc at each point, all wound the same way (positive area), so filling them nonzero joins them.
fn stroke_outline(seen: &[(f64, f64, f64)]) -> BezPath {
    let mut out = BezPath::new();
    let disc = |out: &mut BezPath, (x, y, r): (f64, f64, f64)| {
        if r > 0.0 {
            let n = (r.sqrt() * 6.0).clamp(12.0, 96.0) as usize;
            for i in 0..n {
                let a = i as f64 / n as f64 * std::f64::consts::TAU;
                let p = (x + r * a.cos(), y + r * a.sin());
                if i == 0 {
                    out.move_to(p);
                } else {
                    out.line_to(p);
                }
            }
            out.close_path();
        }
    };
    for w in seen.windows(2) {
        let ((x0, y0, r0), (x1, y1, r1)) = (w[0], w[1]);
        let (dx, dy) = (x1 - x0, y1 - y0);
        let len = dx.hypot(dy);
        if len > 1e-9 && (r0 > 0.0 || r1 > 0.0) {
            let (nx, ny) = (-dy / len, dx / len);
            let mut q = [
                (x0 + nx * r0, y0 + ny * r0),
                (x1 + nx * r1, y1 + ny * r1),
                (x1 - nx * r1, y1 - ny * r1),
                (x0 - nx * r0, y0 - ny * r0),
            ];
            let area: f64 = (0..4)
                .map(|i| {
                    let (p, n) = (q[i], q[(i + 1) % 4]);
                    p.0 * n.1 - n.0 * p.1
                })
                .sum();
            if area < 0.0 {
                q.reverse();
            }
            out.move_to(q[0]);
            for p in &q[1..] {
                out.line_to(*p);
            }
            out.close_path();
        }
        disc(&mut out, w[0]);
    }
    if let Some(last) = seen.last() {
        disc(&mut out, *last);
    }
    out
}

/// the camera filming a container at `t` (its own time): the last one whose `start` .. `start + duration` holds `t`
fn filming(children: &[Node], t: At) -> Option<&Node> {
    children
        .iter()
        .rev()
        .find(|c| c.kind == Kind::Camera && c.drawn(t))
}

/// The centre of the element `"@id"` names among `siblings`, in their container, carried by what it follows.
/// Where a camera is at `t` (its container's own time): its eye, carried by the layers it follows (`z` defaults to
/// `lens`, life size at z 0), and where it looks (right, down, forward), aimed at its target and turned by rotateX/Y.
fn eye_at(c: &Node, t: At) -> [f64; 3] {
    let lens = c.num("lens", t, 0.0);
    let (mut x, mut y, mut z) = (c.num("x", t, 0.0), c.num("y", t, 0.0), c.num("z", t, lens));
    if let Some(up) = &c.parent {
        (x, y, z, _, _) = up.carry(t, x, y, z, 0.0, 1.0);
    }
    [x, y, z]
}

fn pose(c: &Node, siblings: &[Node], t: At) -> ([f64; 3], [[f64; 3]; 3]) {
    let eye = eye_at(c, t);
    // a camera that follows a layer: its own x, y, z are an offset from where the spring has carried it
    let eye = follow::eye(c, siblings, t, eye).unwrap_or(eye);
    let target = match c.props.get("target") {
        Some(Param::Path(m)) => Some(sample_path(&m.keys, t.t)),
        _ => None,
    };
    let (pan, tilt) = (c.num("rotateY", t, 0.0), c.num("rotateX", t, 0.0));
    let axes = match target {
        Some(p) => aim([p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], pan, tilt),
        None if c.follows_path() => aim(c.path_direction(siblings, t, eye), pan, tilt),
        None if pan == 0.0 && tilt == 0.0 => AHEAD,
        None => aim([0.0, 0.0, -1.0], pan, tilt),
    };
    // A two-node camera aims at a container-space target after its eye moves.
    // For a free camera carry the full basis. Keep a pure roll on the flat fast path.
    let axes = if c.inherit_axes(t) {
        axes.map(|v| c.parent_vector(t, v))
    } else {
        axes
    };
    (eye, axes)
}

/// a camera at `t` (its container's own time), carried by the layers it follows, aimed at its target
fn camera(c: &Node, siblings: &[Node], t: At) -> Cam {
    let (eye, axes) = pose(c, siblings, t);
    let mut roll = c.num("roll", t, 0.0);
    if !c.inherit_axes(t) {
        roll += c.parent_turn(t).0;
    }
    let lens = c.num("lens", t, 0.0);
    let mut cam = Cam {
        frame: t.size,
        x: eye[0],
        y: eye[1],
        // the depth that is life size, `lens` ahead of the eye
        z: eye[2] - lens,
        lens,
        zoom: c.num("zoom", t, 1.0),
        roll,
        shutter: if c.bool("motionBlurOff") {
            0.
        } else {
            c.num("shutter", t, 0.0)
        },
        aperture: c.num("aperture", t, 0.0),
        // in focus: `focusDistance` ahead of the eye along its view axis (default `lens`: life size), as a depth
        focus: eye[2] - c.num("focusDistance", t, lens),
        axes,
    };
    if let Some(Param::Fixed(Value::Str(id))) = c.prop("focusOn")
        && let Some([x, y, z]) = within(
            siblings,
            id,
            At {
                dx: 0.,
                dy: 0.,
                cam: None,
                exposure: None,
                ..t
            },
        )
    {
        cam.focus = cam.depth_z(x, y, z);
    }
    cam
}

/// A `<Shader>` attribute naming one of its uniforms: `u` and a capital, digit or underscore after it (`uSpeed`,
/// `uC_0`).
/// Whether a switch is written on, the same at every time.
fn on(props: &Props, k: &str) -> bool {
    matches!(props.get(k), Some(Param::Fixed(Value::Bool(true))))
}

/// Between a shader vector's name and each number's place in its props (`uOrigin` 0 and 1).
const VECTOR_SEP: char = '\u{2}';

pub(crate) fn is_uniform(name: &str) -> bool {
    let mut c = name.chars();
    c.next() == Some('u')
        && c.next()
            .is_some_and(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// The stage's font families, by name; any other is one family, or a stack when it lists several.
fn family(font: &str) -> String {
    match font {
        "sans" => "Roboto, 'Noto Sans SC', 'Noto Color Emoji', sans-serif".into(),
        "serif" => "'Noto Serif', 'Noto Sans SC', 'Noto Color Emoji', serif".into(),
        "mono" => "'JetBrains Mono', 'Noto Sans SC', 'Noto Color Emoji', monospace".into(),
        "flex" => {
            "'Google Sans Flex Variable', 'Noto Sans SC', 'Noto Color Emoji', sans-serif".into()
        }
        // a CSS font stack (a component's own `font`), read as one
        other if other.contains(',') => {
            format!(
                "{}, 'Noto Sans SC', 'Noto Color Emoji', sans-serif",
                apple_system(other)
            )
        }
        other => format!("\"{other}\", 'Noto Sans SC', 'Noto Color Emoji', sans-serif"),
    }
}

/// A stack without `-apple-system` and `BlinkMacSystemFont`: the stage's Chromium matches neither (on a Mac too it
/// falls through them to the next family), and the system UI face is not one the engine can name.
fn apple_system(stack: &str) -> String {
    stack
        .split(',')
        .map(str::trim)
        .filter(|f| !matches!(*f, "-apple-system" | "BlinkMacSystemFont"))
        .collect::<Vec<_>>()
        .join(", ")
}

/// A keyframed value at `t`: held before the first key and after the last, each segment eased into its key.
pub use crate::eval::keys::sample;

/// `compile` for a test's film, whose `<Part>`s are files of their own (`testing`).
#[cfg(test)]
pub(crate) fn compile_parts(source: &str) -> Output {
    if source.contains("<Part ") {
        compile_parts_of([("main.tsx", source)])
    } else {
        compile(source)
    }
}

/// `compile_files` from `main.tsx`, with the parts in these files. A part of several elements holds them as a group the
/// engine makes does, with no folder between.
#[cfg(test)]
pub(crate) fn compile_parts_of<'a>(
    written: impl IntoIterator<Item = (&'a str, &'a str)>,
) -> Output {
    fn bare(nodes: &mut [Node], masks: &[(String, String)]) {
        for n in nodes {
            if let Some((_, how)) = masks
                .iter()
                .find(|(id, _)| n.id.rsplit('/').next() == Some(id))
            {
                n.props
                    .insert("mask", Param::Fixed(Value::Str(how.clone())));
                n.memo = Memo::default();
            }
            if let [root] = &mut n.children[..]
                && root.kind == Kind::Group
                && root.props.is_empty()
                && root.id == format!("{}/root", n.id)
            {
                n.children = std::mem::take(&mut root.children);
            }
            bare(&mut n.children, masks);
        }
    }
    let written: Vec<_> = written.into_iter().collect();
    let masks: Vec<_> = written
        .iter()
        .flat_map(|(_, s)| testing::masks(s))
        .collect();
    let files = testing::expand(written);
    let mut out = compile_files("main.tsx", &|p| files.get(p).cloned());
    if let Some(comp) = &mut out.comp {
        bare(&mut comp.nodes, &masks);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::compile_parts as compile;
    use super::*;

    #[test]
    fn a_film_may_read_its_backdrop_only_through_a_blend_mode_that_does() {
        let reads = |layers: &str| {
            let src = format!(
                r#"export default (<Composition id="c" width={{64}} height={{64}} fps={{30}} duration={{2}} blend="linear">{layers}</Composition>);"#
            );
            let out = compile(&src);
            let comp = out
                .comp
                .unwrap_or_else(|| panic!("{layers}: {:?}", out.diagnostics));
            comp.may_read_backdrop()
        };
        let rect = |blend: &str| {
            format!(r#"<Rect id="r" x={{9}} y={{9}} w={{9}} h={{9}} fill="red" {blend} />"#)
        };
        for plain in [
            "",
            r#"blend="normal""#,
            r#"blend="screen""#,
            r#"blend="add""#,
        ] {
            assert!(!reads(&rect(plain)), "{plain}");
        }
        for blend in [
            r#"blend="multiply""#,
            r#"blend="overlay""#,
            r#"blend="luminosity""#,
        ] {
            assert!(reads(&rect(blend)), "{blend}");
            let within = format!(
                r#"<Group id="l"><Group id="g">{}</Group></Group>"#,
                rect(blend)
            );
            assert!(reads(&within), "{within}");
        }
    }

    #[test]
    fn a_font_stack_is_read_as_one_without_apple_system() {
        assert_eq!(
            family("Inter, -apple-system, 'PingFang SC'"),
            "Inter, 'PingFang SC', 'Noto Sans SC', 'Noto Color Emoji', sans-serif"
        );
        assert_eq!(
            family("Inter"),
            "\"Inter\", 'Noto Sans SC', 'Noto Color Emoji', sans-serif"
        );
    }

    #[test]
    fn a_value_is_read_at_the_elements_own_time() {
        let src = r##"export default (
  <Composition id="c" width={640} height={360} fps={30} duration={4}>
    <Part id="g" start={1}>
      <Rect id="r" w={100} h={50} x={[{ at: 0, value: 0 }, { at: 2, value: 200 }]} y={(t) => t * 10} fill="#fff" />
    </Part>
  </Composition>
);"##;
        let out = compile(src);
        let comp = out.comp.expect("compiles");
        // at 2 s the group has run 1 s: halfway along x's keys
        assert_eq!(
            comp.value_at("g/r", "x", 2.0),
            Some(serde_json::json!(100.0))
        );
        assert_eq!(
            comp.value_at("g/r", "y", 2.0),
            Some(serde_json::json!(10.0))
        );
        assert_eq!(
            comp.value_at("g/r", "w", 0.0),
            Some(serde_json::json!(100.0))
        );
        assert_eq!(
            comp.value_at("g/r", "fill", 0.0),
            Some(serde_json::json!("#fff"))
        );
        assert_eq!(comp.value_at("g/r", "rotate", 0.0), None);
        assert_eq!(comp.value_at("nobody", "x", 0.0), None);
    }

    /// A file's `const` of keys, named by several elements, is one definition: each element reads it, and a key
    /// edited on any of them is written back into the const, so all of them change together. A const of a colour or
    /// number reads the same way; a function or an exported value is still no value an attribute may name.
    #[test]
    fn elements_share_a_files_const_keys() {
        let src = r##"const fade = [{ at: 0, value: 0 }, { at: 0.5, value: 1, ease: "linear" }];
const brand = "#ff0000";
const grow = (t) => t;
export default (
  <Composition id="c" width={640} height={360} fps={30} duration={1}>
    <Rect id="a" w={10} h={10} fill={brand} opacity={fade} />
    <Rect id="b" w={10} h={10} fill="#fff" opacity={fade} />
  </Composition>
);"##;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let comp = out.comp.as_ref().unwrap();
        for id in ["a", "b"] {
            assert_eq!(
                comp.value_at(id, "opacity", 0.25),
                Some(serde_json::json!(0.5))
            );
        }
        assert_eq!(
            comp.value_at("a", "fill", 0.0),
            Some(serde_json::json!("#ff0000"))
        );
        // both elements' key spans are the const's
        let span = |path: &str| {
            let e = out.editable.iter().find(|e| e.path == path).unwrap();
            (e.start, e.end)
        };
        assert_eq!(
            span("a/opacity/keys/1/value"),
            span("b/opacity/keys/1/value")
        );
        let edited = write_back(src, "a/opacity/keys/1/value", 0.5).unwrap();
        assert!(edited.starts_with("const fade = [{ at: 0, value: 0 }, { at: 0.5, value: 0.5,"));
        let comp = compile(&edited).comp.unwrap();
        assert_eq!(
            comp.value_at("b", "opacity", 0.5),
            Some(serde_json::json!(0.5))
        );

        let function = compile(&src.replace(
            "opacity={fade} />\n    <Rect id=\"b\"",
            "opacity={grow} />\n    <Rect id=\"b\"",
        ));
        assert!(function.diagnostics.iter().any(|d| d.code == "not-literal"));
        let exported = compile(&src.replace("const fade", "export const fade"));
        assert!(exported.diagnostics.iter().any(|d| d.code == "not-literal"));
    }

    /// Lint's fix of a number written as a string, in a const two elements name, is applied once, and written as a
    /// number where it stands (no `{…}` inside an expression): the fixed file compiles without the warning.
    #[test]
    fn a_fix_of_a_shared_value_is_applied_once() {
        let src = r##"const size = "64px";
export default (
  <Composition id="c" width={640} height={360} fps={30} duration={1}>
    <Rect id="a" w={size} h={10} fill="#fff" />
    <Rect id="b" w={size} h={10} fill="#fff" />
    <Rect id="d" w={"32px"} h={10} fill="#fff" />
  </Composition>
);"##;
        let fixed = compile(src).fixed.expect("a fix");
        assert!(fixed.starts_with("const size = 64;"), "{fixed}");
        assert!(fixed.contains("w={32}"), "{fixed}");
        let again = compile(&fixed);
        assert_eq!(again.errors(), 0, "{:?}", again.diagnostics);
        assert!(again.fixed.is_none());
        assert_eq!(
            again.comp.unwrap().value_at("b", "w", 0.0),
            Some(serde_json::json!(64.0))
        );
    }

    /// A value declared with other names in one `const`, or with a type, is not shared: an attribute naming it is
    /// refused with why, as an editor could not write it back without touching the rest of the statement.
    #[test]
    fn a_const_with_other_names_or_a_type_is_not_shared() {
        for head in [
            "const fade = [{ at: 0, value: 0 }, { at: 1, value: 1 }], other = 2;",
            "const fade: { at: number; value: number }[] = [{ at: 0, value: 0 }, { at: 1, value: 1 }];",
        ] {
            let out = compile(&format!(
                r##"{head}
export default (
  <Composition id="c" width={{640}} height={{360}} fps={{30}} duration={{1}}>
    <Rect id="a" w={{10}} h={{10}} fill="#fff" opacity={{fade}} />
  </Composition>
);"##
            ));
            assert!(
                out.diagnostics
                    .iter()
                    .any(|d| d.code == "shared-form" && d.param.as_deref() == Some("opacity")),
                "{head}: {:#?}",
                out.diagnostics
            );
        }
    }

    /// A name of the component's own (its `const`) hides a file's const of the same name, as JavaScript looks names
    /// up from the inside out: the attribute names the component's `k`, which is not a written value an attribute
    /// may name, and says so, rather than reading the file's `k` silently.
    #[test]
    fn a_local_name_hides_a_files_const_of_the_same_name() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "dot.tsx",
                r##"const k = [{ at: 0, value: 50 }, { at: 1, value: 90 }];
export default function Dot() {
  const k = 7;
  return <Rect id="dot" w={10} h={10} fill="#fff" x={k} />;
}"##,
            ),
            (
                "main.tsx",
                r##"import Dot from "./dot.tsx";
export default (
  <Composition id="t" width={400} height={400} fps={10} duration={1}>
    <Dot id="d" />
  </Composition>
);"##,
            ),
        ]);
        let read = |p: &str| files.get(p).map(|s| s.to_string());
        let out = compile_files("main.tsx", &read);
        assert!(
            out.diagnostics
                .iter()
                .any(|d| d.code == "not-literal" && d.param.as_deref() == Some("x")),
            "{:#?}",
            out.diagnostics
        );
    }

    /// A composition holding one `<Layer>` whose body is `body`.
    fn layer(body: &str) -> String {
        format!(
            r##"export default (
  <Composition id="c" width={{640}} height={{360}} fps={{30}} duration={{1}}>
    <Layer id="card" x={{320}} y={{180}}>
{body}
    </Layer>
  </Composition>
);"##
        )
    }

    const SHAPES: &str = r##"      <Ellipse id="ring" w={64} h={64} fill="#f5a524" />
      <Rect id="bar" w={30} h={90} fill="#2a3a6a" />"##;

    fn codes(out: &Output) -> Vec<&'static str> {
        out.diagnostics.iter().map(|d| d.code).collect()
    }

    #[test]
    fn frame_times_follow_the_composition_rate() {
        let src = r##"export default (
  <Composition id="r" width={640} height={360} duration="90f" fps={30}>
    <Marker id="cut" at="75f" />
    <Layer id="g" start="30f" duration={"45f"}>
      <Rect id="box" w={40} h={40} y={90} x={[{at:0,value:20},{at:"30f",value:100}]} fill="#fff" />
      <Draw id="draw" in={ref("box")} />
      <Output id="out" in={ref("draw")} />
    </Layer>
  </Composition>
);"##;
        for (fps, second) in [("30", 1.0), ("60", 0.5), ("29.97", 1.001)] {
            let out = compile(&src.replace("fps={30}", &format!("fps={{{fps}}}")));
            assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
            assert!(out.fixed.is_none());
            let c = out.comp.unwrap();
            assert_eq!(c.frames(), 90);
            assert_eq!(c.value_at("g", "start", 0.), Some(second.into()));
            assert_eq!(c.value_at("g", "duration", 0.), Some(c.time_of(45).into()));
            let x = |frame| {
                c.frame(c.time_of(frame))
                    .items
                    .iter()
                    .find_map(|item| match item {
                        Item::Box { place, .. } => Some(place.x),
                        _ => None,
                    })
            };
            assert_eq!(x(29), None);
            assert_eq!(x(30), Some(20.));
            assert!((x(45).unwrap() - 60.).abs() < 1e-10);
            assert_eq!(x(60), Some(100.));
            assert_eq!(x(75), None);
        }
        for path in ["g/start", "g/duration", "box/x/keys/1/at"] {
            let edited = write_back(src, path, 0.75).unwrap();
            assert_eq!(compile(&edited).errors(), 0, "{edited}");
        }
    }

    fn frame_cases(check: impl Fn(&Comp, i64, i64)) {
        for fps in (1..=120)
            .map(f64::from)
            .chain([23.976, 29.97, 59.94, 119.88, 12.5, 29.5, 47.952])
        {
            for (a, b) in [
                (1, 2),
                (1, 5),
                (2, 5),
                (3, 6),
                (5, 7),
                (6, 3),
                (7, 8),
                (10, 20),
                (15, 30),
                (30, 45),
                (6, 12),
                (4, 1),
            ] {
                let out = compile(&format!(
                    r##"export default (
  <Composition id="c" duration="120f" fps={{{fps}}}>
    <Rect id="r" start="{a}f" duration="{b}f" w={{50}} h={{50}} fill="#fff" />
    <Text id="t" start="{a}f" text={{[{{at:0,value:"first"}},{{at:"{b}f",value:"second"}}]}}
      x={{[{{at:0,value:10}},{{at:"{b}f",value:20,ease:"hold"}}]}}
      y={{{{keys:[{{at:0,value:10}},{{at:"{b}f",value:20,ease:"hold"}}],expr:(value,t)=>value}}}}
      size={{{{keys:[{{at:0,value:20}},{{at:"4f",value:100,ease:"linear"}}],expr:(value,t)=>value}}}}
      rotate={{{{keys:[{{at:0,value:10}},{{at:"{b}f",value:20,ease:"hold"}}],expr:(value,t)=>valueAt(t)}}}} />
    <Part id="g" start="{a}f">
      <Text id="child" start="{b}f" duration="6f"
        text={{[{{at:0,value:"inner first"}},{{at:"2f",value:"inner second"}}]}} />
    </Part>
  </Composition>
);"##
                ));
                assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
                let c = out.comp.unwrap();
                assert_eq!(c.frames(), 120);
                check(&c, a, b);
            }
        }
    }

    #[test]
    fn frame_windows_exclude_the_end() {
        frame_cases(|c, a, b| {
            let visible = |n| !drawn(&c.frame(c.time_of(n))).is_empty();
            assert_eq!(
                [a - 1, a, a + b - 1, a + b].map(visible),
                [false, true, true, false],
                "{} fps, {a}f + {b}f",
                c.rate
            );
        });
    }

    #[test]
    fn frame_keys_switch_at_the_local_frame() {
        frame_cases(|c, a, b| {
            let before = c.time_of(a + b) - 1. / TICKS as f64;
            assert_eq!(c.value_at("t", "rotate", before), Some(10.0.into()));
            let quarter = c.time_of(a) + c.time_of(1) / 4.;
            let size = c.value_at("t", "size", quarter).unwrap().as_f64().unwrap();
            assert!((size - 25.).abs() < 1e-10, "{} fps, {a}f + 0.25f", c.rate);
            for (n, word, pos) in [
                (a + b - 1, "first", 10.),
                (a + b, "second", 20.),
                (119, "second", 20.),
            ] {
                let frame = c.frame(c.time_of(n));
                let text = frame.items.iter().find_map(|item| match item {
                    Item::Text { text, place, .. } => {
                        Some((text.as_str(), place.x, place.y, place.rotate))
                    }
                    _ => None,
                });
                assert_eq!(
                    text,
                    Some((word, pos, pos, pos)),
                    "{} fps, {a}f + {b}f at {n}",
                    c.rate
                );
            }
        });
    }

    #[test]
    fn nested_frame_windows_and_keys_use_the_group_clock() {
        frame_cases(|c, a, b| {
            for (offset, expected) in [
                (-1, None),
                (0, Some("inner first")),
                (1, Some("inner first")),
                (2, Some("inner second")),
                (5, Some("inner second")),
                (6, None),
            ] {
                let frame = c.frame(c.time_of(a + b + offset));
                let text = frame.items.iter().find_map(|item| match item {
                    Item::Text { text, .. } if text.starts_with("inner") => Some(text.as_str()),
                    _ => None,
                });
                assert_eq!(text, expected, "{} fps, {a}f + {b}f + {offset}f", c.rate);
            }
        });
    }

    #[test]
    fn frame_keys_preserve_subframes_and_referenced_inputs() {
        let src = r##"export default (
  <Composition id="c" duration="120f" fps={30}>
    <Rect id="source" w={[{at:0,value:10},{at:"3f",value:20,ease:"hold"}]} h={10} fill="#000" />
    <Rect id="r" start="3f" w={t => prop("source","w") + 1} h={10} fill="#fff"
      position={[{at:0,value:[0,0]},{at:"6f",value:[20,40],ease:"hold"}]}
      opacity={[{at:0,value:0},{at:"6f",value:1,ease:"linear"}]}
      rotate={{keys:[{at:0,value:5},{at:"6f",value:15,ease:"hold"}],expr:(value,t)=>valueAt(t)}} />
  </Composition>
);"##;
        let out = compile(src);
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let c = out.comp.unwrap();
        let at = |name, t| c.value_at("r", name, t).unwrap().as_f64().unwrap();
        assert_eq!(at("w", c.time_of(3)), 21.);
        assert_eq!(at("x", c.time_of(9) - 1. / TICKS as f64), 0.);
        assert_eq!(at("x", c.time_of(9)), 20.);
        assert_eq!(at("rotate", c.time_of(9)), 15.);
        // Half a frame past the start is one twelfth of this six-frame move.
        let halfway = (c.time_of(3) + c.time_of(4)) / 2.;
        assert!((at("opacity", halfway) - 1. / 12.).abs() < 1e-12);
    }

    #[test]
    fn a_group_with_its_own_rate_holds_until_the_next_frame() {
        let src = r##"export default (
  <Composition id="c" duration="120f" fps={30}>
    <Part id="g" start="3f" duration="6f" fps={30}>
      <Text id="t" text={[{at:0,value:"first"},{at:"1f",value:"second"}]} />
    </Part>
  </Composition>
);"##;
        let c = compile(src).comp.unwrap();
        let before = c.time_of(4) - 1. / TICKS as f64;
        assert_eq!(c.value_at("g/t", "text", before), Some("first".into()));
        assert_eq!(
            c.value_at("g/t", "text", c.time_of(4)),
            Some("second".into())
        );
        assert!(!c.frame(c.time_of(8)).items.is_empty());
        assert!(c.frame(c.time_of(9)).items.is_empty());
    }

    #[test]
    fn frame_times_on_specialised_keys_match_seconds() {
        let src = r##"export default (
  <Composition id="r" fps={24}>
    <Text id="t" text={[{at:0,value:"one"},{at:"24f",value:"two"}]} />
    <Path id="p" d={[{at:0,value:"M0 0 L20 0"},{at:"24f",value:"M0 0 L40 0"}]}
      fill={[{at:0,value:"#000"},{at:"24f",value:"#fff"}]}
      position={[{at:0,value:[0,0]},{at:"24f",value:[100,20]}]}
      opacity={{keys:[{at:0,value:0},{at:"24f",value:1,spring:{bounce:0.3,duration:"24f"}}],expr:(value,t)=>value}} />
  </Composition>
);"##;
        let draw = |source: &str| {
            let out = compile(source);
            assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
            let c = out.comp.unwrap();
            [0., 0.5, 1.].map(|t| format!("{:?}", c.frame(t).items))
        };
        assert_eq!(draw(src), draw(&src.replace("\"24f\"", "1")));
    }

    #[test]
    fn a_shared_component_counts_frames_in_each_composition() {
        let out = compile_files("main.tsx", &|p| {
            let src = match p {
                "main.tsx" => {
                    r#"import Bar from "./bar.tsx";
import Shot from "./shot.tsx";
export default <Composition id="main" fps={48}><Bar id="a" /><Shot id="s" /></Composition>;"#
                }
                "shot.tsx" => {
                    r#"import Bar from "./bar.tsx";
export default <Composition id="shot" fps={24}><Bar id="b" /></Composition>;"#
                }
                "bar.tsx" => {
                    r##"export default () => <Rect id="r" w={[{at:0,value:10},{at:"24f",value:110}]} h={20} fill="#fff" />;"##
                }
                _ => return None,
            };
            Some(src.to_owned())
        });
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let frame = out.comp.unwrap().frame(0.5);
        let widths: Vec<_> = frame
            .items
            .iter()
            .filter_map(|i| match i {
                Item::Box { w, .. } => Some(*w),
                _ => None,
            })
            .collect();
        assert_eq!(widths, [110., 60.]);
    }

    #[test]
    fn frame_times_reject_bad_units_and_non_time_values() {
        for attr in [
            r#"start="4b""#,
            r#"duration="-1f""#,
            r#"start="1.5f""#,
            r#"start="f""#,
            r#"duration="99999999f""#,
            r#"w="30f""#,
            r#"x={[{at:"NaNf",value:1}]}"#,
            r#"x={[{at:1,value:"30f"}]}"#,
            r#"x={[{at:1,value:1},{at:"29f",value:2}]}"#,
        ] {
            let src = format!(
                r#"export default <Composition id="c"><Rect id="r" {attr} /></Composition>;"#
            );
            assert!(compile(&src).errors() > 0, "{attr}");
        }
        let trim = r#"export default <Composition id="c"><Trim id="t" start="1f"><Path id="p" d="M0 0 L1 1" /></Trim></Composition>;"#;
        assert_eq!(codes(&compile(trim)), ["wrong-type"]);
    }

    #[test]
    fn particle_life_keys_take_fractions_even_when_frames_are_valid_times() {
        for prop in ["opacityOverLife", "scaleOverLife"] {
            let src = format!(
                r##"export default <Composition id="c" fps={{30}}>
                  <Instances id="copies" {prop}={{[{{at:0,value:1}},{{at:0.5,value:0}}]}}>
                    <Emitter id="e" />
                    <Rect id="dot" w={{10}} h={{10}} fill="#fff" />
                  </Instances>
                </Composition>;"##
            );
            assert_eq!(compile(&src).errors(), 0);
            let out = compile(&src.replace("at:0.5", r#"at:"15f""#));
            assert!(
                out.diagnostics
                    .iter()
                    .any(|d| d.param.as_deref() == Some(prop) && d.message.contains("age / life")),
                "{prop}: {:?}",
                out.diagnostics
            );
        }
    }

    #[test]
    fn a_composition_accepts_frame_rates_from_one_to_120() {
        let at = |fps: &str| {
            compile(&format!(
                "export default (<Composition id=\"a\" width={{1920}} height={{1080}} fps={{{fps}}} duration={{2}}></Composition>);"
            ))
        };
        for fps in ["1", "29.97", "120"] {
            assert!(at(fps).diagnostics.is_empty());
        }
        for fps in ["0", "121"] {
            assert_eq!(codes(&at(fps)), ["out-of-range"]);
        }
    }

    #[test]
    fn a_composition_with_an_odd_or_fractional_side_is_refused_with_the_even_one() {
        let sized = |w: &str, h: &str| {
            compile(&format!(
                "export default (<Composition id=\"a\" width={{{w}}} height={{{h}}} fps={{30}} duration={{2}}></Composition>);"
            ))
        };
        assert!(sized("1920", "1080").diagnostics.is_empty());
        let odd = sized("1081", "1080");
        assert_eq!(codes(&odd), ["odd-size"]);
        assert_eq!(odd.diagnostics[0].param.as_deref(), Some("width"));
        assert_eq!(
            odd.diagnostics[0].suggestion.as_deref(),
            Some("width={1082}")
        );
        assert_eq!(codes(&sized("1920", "1079.5")), ["odd-size"]);
    }

    #[test]
    fn a_layer_draws_what_its_draw_lists_as_a_group_would() {
        let src = layer(&format!(
            "{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"ring\"), ref(\"bar\")]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
        ));
        let out = compile(&src);
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let group = compile(&format!(
            r##"export default (
  <Composition id="c" width={{640}} height={{360}} fps={{30}} duration={{1}}>
    <Part id="card" x={{320}} y={{180}}>
{SHAPES}
    </Part>
  </Composition>
);"##
        ));
        assert!(group.diagnostics.is_empty(), "{:?}", group.diagnostics);
        let (a, b) = (out.comp.unwrap(), group.comp.unwrap());
        assert_eq!(
            format!("{:?}", a.frame(0.5).items),
            format!("{:?}", b.frame(0.5).items)
        );
    }

    #[test]
    fn draw_order_is_the_stacking_and_what_it_leaves_out_is_not_drawn() {
        let both = compile(&layer(&format!(
            "{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"bar\"), ref(\"ring\")]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
        )));
        let one = compile(&layer(&format!(
            "{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"bar\")]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
        )));
        assert_eq!(codes(&both), Vec::<&str>::new());
        let ids = |o: &Output| -> Vec<String> {
            o.comp.as_ref().unwrap().nodes[0]
                .children
                .iter()
                .map(|n| n.id.clone())
                .collect()
        };
        assert_eq!(ids(&both), ["bar", "ring"]);
        assert_eq!(ids(&one), ["bar"]);
        let unused: Vec<&Diagnostic> = one
            .diagnostics
            .iter()
            .filter(|d| d.code == "unused")
            .collect();
        assert_eq!(unused.len(), 1);
        assert_eq!(unused[0].severity, Severity::Warning);
        assert!(unused[0].message.contains("`ring` is not drawn"));
    }

    #[test]
    fn a_layer_without_draw_or_output_draws_nothing_and_the_fix_writes_them() {
        let src = layer(SHAPES);
        let out = compile(&src);
        assert_eq!(codes(&out), ["draw-missing", "output-missing"]);
        let fixed = out.fixed.expect("a fix");
        assert!(
            fixed.contains("<Draw id=\"draw\" in={[ref(\"ring\"), ref(\"bar\")]} />"),
            "{fixed}"
        );
        assert!(
            fixed.contains("<Output id=\"out\" in={ref(\"draw\")} />"),
            "{fixed}"
        );
        let again = compile(&fixed);
        assert!(again.diagnostics.is_empty(), "{:?}", again.diagnostics);
        assert_eq!(again.comp.unwrap().nodes[0].children.len(), 2);
    }

    #[test]
    fn a_name_that_is_not_a_node_above_is_said_where_it_is_written() {
        let missing = compile(&layer(&format!(
            "{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"rnig\")]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
        )));
        let d = missing
            .diagnostics
            .iter()
            .find(|d| d.code == "node-missing")
            .expect("node-missing");
        assert_eq!(d.suggestion.as_deref(), Some("did you mean ref(\"ring\")?"));
        let below = compile(&layer(
            "      <Draw id=\"draw\" in={[ref(\"ring\")]} />\n      <Ellipse id=\"ring\" w={64} h={64} fill=\"#f5a524\" />\n      <Output id=\"out\" in={ref(\"draw\")} />",
        ));
        assert!(
            codes(&below).contains(&"node-order"),
            "{:?}",
            below.diagnostics
        );
        let wrong = compile(&layer(&format!(
            "{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"ring\")]}} />\n      <Output id=\"out\" in={{ref(\"ring\")}} />"
        )));
        assert!(
            codes(&wrong).contains(&"node-type"),
            "{:?}",
            wrong.diagnostics
        );
    }

    #[test]
    fn a_note_is_read_by_people_never_drawn_and_names_what_it_is_about() {
        let with = compile(&layer(&format!(
            "      <Note id=\"why\" text=\"the ring and the bar make the badge\" about={{[ref(\"ring\"), ref(\"bar\")]}} />\n{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"ring\"), ref(\"bar\")]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
        )));
        assert!(with.diagnostics.is_empty(), "{:?}", with.diagnostics);
        let without = compile(&layer(&format!(
            "{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"ring\"), ref(\"bar\")]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
        )));
        let (a, b) = (with.comp.unwrap(), without.comp.unwrap());
        assert_eq!(
            format!("{:?}", a.frame(0.5).items),
            format!("{:?}", b.frame(0.5).items)
        );
        // about a name that is no node of its layer: said, with the nearest
        let typo = compile(&layer(&format!(
            "      <Note id=\"why\" text=\"…\" about={{ref(\"rnig\")}} />\n{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"ring\"), ref(\"bar\")]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
        )));
        let d = typo
            .diagnostics
            .iter()
            .find(|d| d.code == "note-about")
            .expect("note-about");
        assert_eq!(d.suggestion.as_deref(), Some("did you mean ref(\"ring\")?"));
        // a note taken as an input: said to be a note
        let taken = compile(&layer(&format!(
            "{SHAPES}\n      <Note id=\"why\" text=\"…\" />\n      <Draw id=\"draw\" in={{[ref(\"ring\"), ref(\"why\")]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
        )));
        assert!(
            codes(&taken).contains(&"note-ref"),
            "{:?}",
            taken.diagnostics
        );
        assert!(
            !codes(&taken).contains(&"node-missing"),
            "{:?}",
            taken.diagnostics
        );
        // anything else on it is not a note's
        let odd = compile(&layer(&format!(
            "      <Note id=\"why\" text={{1}} fill=\"#fff\" />\n{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"ring\"), ref(\"bar\")]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
        )));
        assert_eq!(codes(&odd), ["not-literal", "unknown-prop"]);
        let nameless = compile(&layer(&format!(
            "      <Note text=\"…\" />\n{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"ring\"), ref(\"bar\")]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
        )));
        assert_eq!(codes(&nameless), ["missing-id"]);
    }

    #[test]
    fn a_note_may_be_about_an_effect_of_its_layer() {
        let out = compile(&layer(&format!(
            "{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"ring\"), ref(\"bar\")]}} />\n      <Note id=\"why\" text=\"soft\" about={{ref(\"soft\")}} />\n      <Blur id=\"soft\" in={{ref(\"draw\")}} radius={{4}} />\n      <Output id=\"out\" in={{ref(\"soft\")}} />"
        )));
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
    }

    #[test]
    fn a_section_holds_nodes_in_the_graph_view_and_is_never_drawn() {
        let body = |frame: &str| {
            layer(&format!(
                "{frame}\n{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"ring\"), ref(\"bar\")]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
            ))
        };
        let ok = compile(&body(
            "      <Section id=\"parts\" title=\"the badge\" of={[ref(\"ring\"), ref(\"bar\")]} />",
        ));
        assert!(ok.diagnostics.is_empty(), "{:?}", ok.diagnostics);
        let empty = compile(&body(
            "      <Section id=\"parts\" title=\"later\" of={[]} />",
        ));
        assert!(empty.diagnostics.is_empty(), "{:?}", empty.diagnostics);
        let typo = compile(&body(
            "      <Section id=\"parts\" title=\"…\" of={[ref(\"rnig\")]} />",
        ));
        let d = typo
            .diagnostics
            .iter()
            .find(|d| d.code == "section-of")
            .expect("section-of");
        assert_eq!(d.suggestion.as_deref(), Some("did you mean ref(\"ring\")?"));
        assert_eq!(
            codes(&compile(&body("      <Section id=\"parts\" text=\"…\" />"))),
            ["unknown-prop"]
        );
    }

    #[test]
    fn a_marker_marks_a_moment_of_the_composition_and_only_straight_in_it() {
        let comp = |body: &str| {
            compile(&format!(
                r##"export default (
  <Composition id="c" width={{640}} height={{360}} fps={{30}} duration={{2}}>
{body}
    <Rect id="r" w={{10}} h={{10}} fill="#fff" />
  </Composition>
);"##
            ))
        };
        let ok = comp(
            "    <Marker id=\"drop\" at={1.5} text=\"the beat drops\" />\n    <Note id=\"plan\" text=\"the rect is a stand-in\" about={ref(\"r\")} />",
        );
        assert!(ok.diagnostics.is_empty(), "{:?}", ok.diagnostics);
        assert_eq!(
            ok.comp.unwrap().nodes.len(),
            1,
            "a marker and a note are never drawn"
        );
        assert_eq!(
            codes(&comp("    <Marker id=\"drop\" text=\"…\" />")),
            ["missing-at"]
        );
        assert_eq!(
            codes(&comp("    <Marker id=\"drop\" at={-1} />")),
            ["not-literal", "missing-at"]
        );
        let past = comp("    <Marker id=\"drop\" at={3} />");
        assert_eq!(codes(&past), ["out-of-range"]);
        assert_eq!(past.diagnostics[0].severity, Severity::Warning);
        assert_eq!(
            codes(&comp(
                "    <Note id=\"plan\" text=\"…\" about={ref(\"q\")} />"
            )),
            ["note-about"]
        );
        let inside = compile(&layer(&format!(
            "      <Marker id=\"drop\" at={{1}} />\n{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"ring\"), ref(\"bar\")]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
        )));
        assert_eq!(codes(&inside), ["marker-place"]);
    }

    /// A layer whose nodes are `body`, drawing `draw`.
    fn layer_drawing(body: &str, draw: &str) -> String {
        layer(&format!(
            "{body}\n      <Draw id=\"draw\" in={{[{draw}]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
        ))
    }

    #[test]
    fn a_union_named_by_ref_draws_as_the_union_that_nests_them() {
        let refs = compile(&layer_drawing(
            &format!(
                "{SHAPES}\n      <Union id=\"badge\" in={{[ref(\"ring\"), ref(\"bar\")]}} fill=\"#f5a524\" />"
            ),
            "ref(\"badge\")",
        ));
        assert!(refs.diagnostics.is_empty(), "{:?}", refs.diagnostics);
        let nested = compile(&layer_drawing(
            "      <Union id=\"badge\" fill=\"#f5a524\">\n        <Ellipse id=\"ring\" w={64} h={64} />\n        <Rect id=\"bar\" w={30} h={90} />\n      </Union>",
            "ref(\"badge\")",
        ));
        assert!(nested.diagnostics.is_empty(), "{:?}", nested.diagnostics);
        let (a, b) = (refs.comp.unwrap(), nested.comp.unwrap());
        assert_eq!(
            format!("{:?}", a.frame(0.5).items),
            format!("{:?}", b.frame(0.5).items)
        );
    }

    /// A layer whose nodes are SHAPES drawn by `draw`, then `effects`, shown by Output `out`.
    fn layer_through(effects: &str, out: &str) -> String {
        layer(&format!(
            "{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"ring\"), ref(\"bar\")]}} />\n{effects}\n      <Output id=\"out\" in={{ref(\"{out}\")}} />"
        ))
    }

    /// The same shapes in a group, with adjustments after them: what effects in a layer draw as.
    fn group_adjusted(adjust: &str) -> String {
        format!(
            r##"export default (
  <Composition id="c" width={{640}} height={{360}} fps={{30}} duration={{1}}>
    <Part id="card" x={{320}} y={{180}}>
{SHAPES}
{adjust}
    </Part>
  </Composition>
);"##
        )
    }

    #[test]
    fn effects_after_draw_draw_as_adjustments_of_the_layer_in_their_order() {
        let cases = [
            (
                "      <Blur id=\"soft\" in={ref(\"draw\")} radius={(t) => 2 + t * 6} />",
                "soft",
                "      <Grade id=\"soft\" blur={(t) => 2 + t * 6} />",
            ),
            (
                "      <Blur id=\"soft\" in={ref(\"draw\")} radius={4} />\n      <Grade id=\"warm\" in={ref(\"soft\")} exposure={0.5} temperature={0.3} />",
                "warm",
                "      <Grade id=\"soft\" blur={4} />\n      <Grade id=\"warm\" exposure={0.5} temperature={0.3} />",
            ),
            (
                "      <Grade id=\"warm\" in={ref(\"draw\")} saturation={0.2} />\n      <Blur id=\"soft\" in={ref(\"warm\")} radius={3} />",
                "soft",
                "      <Grade id=\"warm\" saturation={0.2} />\n      <Grade id=\"soft\" blur={3} />",
            ),
        ];
        for (effects, out, adjust) in cases {
            let a = compile(&layer_through(effects, out));
            assert!(a.diagnostics.is_empty(), "{effects}: {:?}", a.diagnostics);
            let b = compile(&group_adjusted(adjust));
            assert!(b.diagnostics.is_empty(), "{adjust}: {:?}", b.diagnostics);
            let (a, b) = (a.comp.unwrap(), b.comp.unwrap());
            assert!(
                a.frame(0.5)
                    .items
                    .iter()
                    .any(|i| matches!(i, Item::Push { grade: Some(_), .. })),
                "{effects}"
            );
            for t in [0.0, 0.5, 0.9] {
                assert_eq!(
                    format!("{:?}", a.frame(t).items),
                    format!("{:?}", b.frame(t).items),
                    "{effects} at {t}"
                );
            }
        }
    }

    #[test]
    fn a_shader_with_in_draws_the_layer_through_its_shader_and_one_without_may_not_read_uin() {
        const FRAG: &str = "uniform sampler2D uIn; uniform float uAmount; void main() { vec4 c = texture2D(uIn, gl_FragCoord.xy / uRes); gl_FragColor = vec4(c.rgb * uAmount, c.a); }";
        let c = compile(&layer_through(
            &format!(
                "      <Shader id=\"tint\" in={{ref(\"draw\")}} uAmount={{(t) => 0.5 + t}} frag=\"{FRAG}\" />"
            ),
            "tint",
        ));
        assert!(c.diagnostics.is_empty(), "{:?}", c.diagnostics);
        let items = c.comp.unwrap().frame(0.25).items;
        // one layer through the filter, around the shapes, and no box of its own
        let Some(Item::Push {
            filter: Some(f),
            grade: None,
            ..
        }) = items.get(1)
        else {
            panic!("{items:?}")
        };
        assert_eq!(f.frag, FRAG);
        assert_eq!(f.uniforms, [("uAmount".to_string(), vec![0.75])]);
        assert!(matches!(items.last(), Some(Item::Pop)), "{items:?}");
        assert!(!items.iter().any(|i| matches!(i, Item::Shader { .. })));

        let loose = compile(&format!(
            "export default (<Composition id=\"c\" width={{100}} height={{100}} duration={{1}}><Shader id=\"tint\" w={{100}} h={{100}} frag=\"{FRAG}\" /></Composition>);"
        ));
        assert!(
            loose
                .diagnostics
                .iter()
                .any(|d| d.code == "bad-shader" && d.message.contains("uIn")),
            "{:?}",
            loose.diagnostics
        );
    }

    #[test]
    fn a_package_is_imported_by_its_name_from_the_projects_copy() {
        let main = |spec: &str| {
            format!(
                r##"import Card from "{spec}";
export default (
  <Composition id="t" width={{400}} height={{400}} fps={{10}} duration={{2}}>
    <Card id="card" />
  </Composition>
);"##
            )
        };
        let card = r##"import Plate from "./plate.tsx";
export default () => (<Group id="g"><Plate id="p" /></Group>);"##;
        let plate = r##"export default () => (<Rect id="r" w={100} h={40} fill="#6b4f8a" />);"##;
        let named = r#"{ "format": "1.0", "packages": { "bar-chart": { "name": "bar-chart", "version": "0.3.0", "hash": "x" }, "@moga/motion": { "name": "@moga/motion", "version": "2.0.0", "hash": "sha256-x" } } }"#;
        let run = |moga: Option<&str>, spec: &str, copied: bool| {
            let mut files: HashMap<String, String> = HashMap::new();
            files.insert("film/main.tsx".into(), main(spec));
            if let Some(m) = moga {
                files.insert("film/moga.json".into(), m.into());
            }
            if copied {
                files.insert("film/packages/@moga/motion/card.tsx".into(), card.into());
                files.insert("film/packages/@moga/motion/plate.tsx".into(), plate.into());
            }
            compile_files("film/main.tsx", &|p: &str| files.get(p).cloned())
        };
        // the import's own error (an element of the component it did not get follows it)
        let codes = |o: &Output| {
            o.diagnostics
                .iter()
                .map(|d| d.code)
                .take(1)
                .collect::<Vec<_>>()
        };
        // named in moga.json, its files in packages/@moga/motion/, importing each other relatively
        let ok = run(Some(named), "@moga/motion/card.tsx", true);
        assert_eq!(ok.errors(), 0, "{:#?}", ok.diagnostics);
        assert!(format!("{:?}", ok.comp.unwrap().nodes).contains("card/p/r"));
        // there among the project's files, though moga.json does not name it
        assert_eq!(run(Some("{}"), "@moga/motion/card.tsx", true).errors(), 0);
        // neither: what adds it
        let unknown = run(
            Some(r#"{ "packages": { "bar-chart": {} } }"#),
            "@moga/motion/card.tsx",
            false,
        );
        assert_eq!(codes(&unknown), ["unknown-package"]);
        assert_eq!(
            unknown.diagnostics[0].suggestion.as_deref(),
            Some("moga hub-import @moga/motion")
        );
        // named, but its copy is not there
        assert_eq!(
            codes(&run(Some(named), "@moga/motion/card.tsx", false)),
            ["missing-file"]
        );
        // a package spec that names no file in it, or a bare module
        assert_eq!(
            codes(&run(Some(named), "@moga/motion", true)),
            ["bad-import"]
        );
        assert_eq!(codes(&run(Some(named), "react", true)), ["bad-import"]);
    }

    #[test]
    fn a_displace_moves_its_picture_by_a_map_node_of_its_layer() {
        let map = "      <Ellipse id=\"blob\" w={200} h={200} fill=\"#ff8000\" />\n";
        let src = |effect: &str| {
            layer_through(effect, "move").replace(
                "      <Draw id=\"draw\"",
                &format!("{map}      <Draw id=\"draw\""),
            )
        };
        let c = compile(&src(
            "      <Displace id=\"move\" in={ref(\"draw\")} map={ref(\"blob\")} x={(t) => t * 20} y={5} />",
        ));
        assert!(c.diagnostics.is_empty(), "{:?}", c.diagnostics);
        let items = c.comp.unwrap().frame(0.5).items;
        // the map first, in a masked push that moves what follows it
        let at = items
            .iter()
            .position(|i| {
                matches!(
                    i,
                    Item::Push {
                        mask: Some(MaskMode::Displace),
                        displace: Some([10.0, 5.0]),
                        ..
                    }
                )
            })
            .unwrap_or_else(|| panic!("{items:?}"));
        assert!(matches!(items[at + 1], Item::Geometry { .. }), "{items:?}");
        assert!(items[at..].iter().any(|i| matches!(i, Item::MaskEnd)));

        let codes = |effect: &str| -> Vec<&'static str> {
            compile(&src(effect))
                .diagnostics
                .iter()
                .map(|d| d.code)
                .collect()
        };
        assert_eq!(
            codes("      <Displace id=\"move\" in={ref(\"draw\")} x={4} />"),
            // (and the map it would take is not drawn)
            ["node-arity", "unused"]
        );
        assert_eq!(
            codes("      <Displace id=\"move\" in={ref(\"draw\")} map={ref(\"nope\")} />"),
            ["node-missing", "unused"]
        );
        assert_eq!(
            codes("      <Displace id=\"move\" in={ref(\"draw\")} map={ref(\"move\")} />"),
            ["node-type", "unused"]
        );
    }

    #[test]
    fn particles_are_worked_out_exactly_and_drawn_by_instances() {
        let src = std::fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../fixture/source/particles.tsx"
        ))
        .unwrap();
        let out = compile(&src);
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        fn find<'a>(ns: &'a [Node], id: &str) -> Option<&'a Node> {
            ns.iter().find_map(|n| {
                if n.id == id {
                    Some(n)
                } else {
                    find(&n.children, id)
                }
            })
        }
        let drops = find(&comp.nodes, "drops").unwrap_or_else(|| panic!("{:#?}", comp.nodes));
        let kids: Vec<&str> = drops.children.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(kids, ["fall", "drop"]);
        let at = |t: f64| {
            particles(
                &drops.children[0],
                At { t, ..At::default() },
                &PathCache::default(),
            )
        };
        // 60 a second, each living 2.4 s: at 2 s the 121 born so far; at 4 s those of the last 2.4 s
        assert_eq!(at(2.0).len(), 121);
        assert_eq!(at(4.0).len(), 144);
        // the same particle is where it was, however the playhead got there
        let p = at(2.0)[30];
        assert_eq!(p, at(2.0)[30]);
        assert_eq!(p.index, 30);
        // it went up and came down: under gravity it is lower than a straight line would take it
        let straight = particles(
            find(&comp.nodes, "spout").unwrap(),
            At {
                t: 2.0,
                ..At::default()
            },
            &PathCache::default(),
        )[30];
        assert!(p.y > straight.y, "{p:?} {straight:?}");
        let items = comp.frame(2.0).items;
        let shapes = items
            .iter()
            .filter(|i| matches!(i, Item::Geometry { .. }))
            .count();
        assert_eq!(shapes, 121, "{items:?}");

        // particles are drawn only by an Instances, which takes particles and one node to draw at each
        let codes = |from: &str, to: &str| -> Vec<&'static str> {
            compile(&src.replace(from, to))
                .diagnostics
                .iter()
                .filter(|d| d.severity == Severity::Error)
                .map(|d| d.code)
                .collect()
        };
        assert_eq!(
            codes(
                "in={[ref('drops'), ref('basin')]}",
                "in={[ref('fall'), ref('basin')]}"
            ),
            ["node-type"]
        );
        assert_eq!(
            codes(
                "<Instances id=\"drops\" in={ref('fall')}",
                "<Instances id=\"drops\" in={ref('drop')}"
            ),
            ["node-type"]
        );
        assert_eq!(codes(" of={ref('drop')}", ""), ["node-arity"]);
        assert_eq!(
            codes(" of={ref('drop')}", " of={ref('spout')}"),
            ["node-type"]
        );
    }

    /// A shader file: a component whose one element is a `<Shader>` reading `uIn`.
    const TINT_FILE: &str = r##"export const params = {
  amount: { type: "number", default: 0.5, min: 0, max: 1 },
};
export default () => (
  <Shader
    id="tint"
    uAmount={(t) => amount}
    frag={`uniform sampler2D uIn;
uniform float uAmount;
void main() {
  vec4 c = texture2D(uIn, gl_FragCoord.xy / uRes);
  gl_FragColor = vec4(c.rgb * uAmount, c.a);
}`}
  />
);"##;

    const PAGE: &str = r##"<!doctype html>
<html><head>
<script type="application/moga+json">
{ "params": {
  "color": { "type": "color", "default": "#6750a4" },
  "size": { "type": "number", "default": 40, "min": 0, "max": 160 },
  "label": { "type": "string", "default": "Hello" }
} }
</script>
</head><body><script>const w = new Worker('w.js');</script></body></html>
"##;

    fn with_page(attrs: &str) -> Output {
        let main = format!(
            "export default (\n  <Composition id=\"p\" width={{320}} height={{180}} fps={{30}} duration={{1}}>\n    <Html id=\"a\" w={{320}} h={{180}} src=\"pages/knot.html\" {attrs} />\n    <Html id=\"b\" w={{320}} h={{180}} src=\"pages/knot\" />\n  </Composition>\n);\n"
        );
        let files: HashMap<&str, String> = HashMap::from([
            ("pages/knot.html", PAGE.to_owned()),
            ("pages/knot/index.html", PAGE.to_owned()),
            ("main.tsx", main),
        ]);
        compile_files("main.tsx", &|p: &str| files.get(p).cloned())
    }
    fn page_codes(o: &Output, file: &str) -> Vec<(&'static str, Option<String>)> {
        o.diagnostics
            .iter()
            // the entry's own diagnostics carry no file
            .filter(|d| d.file.as_deref().unwrap_or("main.tsx") == file)
            .map(|d| (d.code, d.param.clone()))
            .collect()
    }

    #[test]
    fn a_page_parameter_the_page_declares_and_of_its_type_says_nothing() {
        let o = with_page(
            r#"param:color="{md.sys.color.primary}" param:size={120} param:label="Hi" param:speed={(t) => t}"#
                .replace("param:speed={(t) => t}", "")
                .as_str(),
        );
        assert!(page_codes(&o, "main.tsx").is_empty(), "{:?}", o.diagnostics);
    }

    #[test]
    fn a_page_reads_a_declared_string_as_written_even_when_it_names_a_colour() {
        use crate::outside::ParamValue;
        let read = |o: Output, name: &str| {
            assert_eq!(o.errors(), 0, "{:#?}", o.diagnostics);
            let page = o
                .comp
                .unwrap()
                .frame(0.0)
                .items
                .into_iter()
                .find_map(|i| match i {
                    Item::Outside { params, .. } => Some(params),
                    _ => None,
                });
            page.unwrap()
                .into_iter()
                .find(|(n, _)| n == name)
                .unwrap()
                .1
        };
        let silver = ParamValue::String("silver".into());
        assert_eq!(read(with_page(r#"param:label="silver""#), "label"), silver);
        assert_eq!(read(with_page("param:label={`silver`}"), "label"), silver);
        assert_eq!(
            read(with_page(r##"param:color="#c0c0c0""##), "color"),
            ParamValue::Color([192, 192, 192, 255])
        );
    }

    #[test]
    fn a_page_parameter_with_a_brace_in_it_is_text_and_a_token_is_a_colour() {
        for (text, colour) in [
            (r#"{"rows":[{"at":1}]}"#, false),
            (r#"[{"at":1}]"#, false),
            ("Hello {name}", false),
            ("{md.sys.color.primary}", true),
            ("{no.such.token}", true),
        ] {
            assert_eq!(looks_like_colour(text), colour, "{text}");
        }
    }

    #[test]
    fn a_page_parameter_the_page_does_not_declare_is_named_with_the_nearest() {
        let o = with_page(r##"param:colour="#ff0000""##);
        let d = o
            .diagnostics
            .iter()
            .find(|d| d.code == "html/param-unknown")
            .expect("html/param-unknown");
        assert_eq!(d.severity, Severity::Error);
        assert_eq!(d.param.as_deref(), Some("param:colour"));
        assert_eq!(d.suggestion.as_deref(), Some("param:color"));
        assert_eq!(d.element.as_deref(), Some("a"));
    }

    #[test]
    fn a_literal_not_of_the_declared_type_or_out_of_range_is_said() {
        let o = with_page(r#"param:size="big" param:color={12} param:label={3} param:size2={1}"#);
        let mine = page_codes(&o, "main.tsx");
        assert!(
            mine.contains(&("html/param-type", Some("param:size".into()))),
            "{mine:?}"
        );
        assert!(
            mine.contains(&("html/param-type", Some("param:color".into()))),
            "{mine:?}"
        );
        assert!(
            mine.contains(&("html/param-type", Some("param:label".into()))),
            "{mine:?}"
        );
        assert!(
            mine.contains(&("html/param-unknown", Some("param:size2".into()))),
            "{mine:?}"
        );
        let o = with_page("param:size={200}");
        let d = o
            .diagnostics
            .iter()
            .find(|d| d.code == "html/param-type")
            .expect("above its max");
        assert!(d.message.contains("max"), "{}", d.message);
        // an expression or keyframes are checked by what they give, at render
        let o = with_page(
            "param:size={(t) => t * 400} param:color={[{ at: 0, value: '#ff0000' }, { at: 1, value: '#0000ff' }]}",
        );
        assert!(page_codes(&o, "main.tsx").is_empty(), "{:?}", o.diagnostics);
    }

    #[test]
    fn a_pages_own_issues_are_said_against_its_file_once() {
        let o = with_page("");
        let page = page_codes(&o, "pages/knot.html");
        assert!(
            page.iter().any(|(c, _)| *c == "html/clock"),
            "{:?}",
            o.diagnostics
        );
        // the second element reads the same page through its folder's index.html: said there, once
        let n = |f: &str| {
            page_codes(&o, f)
                .iter()
                .filter(|(c, _)| *c == "html/clock")
                .count()
        };
        assert_eq!(n("pages/knot.html"), 1);
        assert_eq!(n("pages/knot/index.html"), 1);
        let d = o
            .diagnostics
            .iter()
            .find(|d| d.code == "html/clock")
            .unwrap();
        assert!(d.line >= 9, "line {} in the page", d.line);
    }

    #[test]
    fn a_page_that_cannot_be_read_is_not_checked() {
        let o = compile(
            "export default (\n  <Composition id=\"p\" width={320} height={180} fps={30} duration={1}>\n    <Html id=\"a\" w={320} h={180} src=\"pages/none.html\" param:any={1} />\n  </Composition>\n);\n",
        );
        assert!(
            !o.diagnostics.iter().any(|d| d.code.starts_with("html/")),
            "{:?}",
            o.diagnostics
        );
    }

    fn with_tint(effects: &str, out: &str) -> Output {
        with_file(TINT_FILE, effects, out)
    }

    fn with_file(file: &str, effects: &str, out: &str) -> Output {
        let main = format!(
            "import Tint from \"./shaders/tint.tsx\";\n{}",
            layer_through(effects, out)
        );
        let files: HashMap<&str, &str> =
            HashMap::from([("shaders/tint.tsx", file), ("main.tsx", main.as_str())]);
        compile_files("main.tsx", &|p: &str| files.get(p).map(|s| s.to_string()))
    }

    #[test]
    fn a_shader_file_imported_into_a_layer_is_its_filter_with_keyframed_parameters() {
        let c = with_tint(
            "      <Tint id=\"t\" in={ref(\"draw\")} amount={[{ at: 0, value: 0 }, { at: 1, value: 1 }]} />",
            "t",
        );
        assert!(c.diagnostics.is_empty(), "{:?}", c.diagnostics);
        let items = c.comp.unwrap().frame(0.5).items;
        let Some(Item::Push {
            filter: Some(f), ..
        }) = items.get(1)
        else {
            panic!("{items:?}")
        };
        assert!(f.frag.contains("uniform float uAmount;"));
        let amount = f.uniforms.iter().find(|(k, _)| k == "uAmount").unwrap();
        assert!((amount.1[0] - 0.5).abs() < 1e-6, "{:?}", f.uniforms);
        assert!(!items.iter().any(|i| matches!(i, Item::Shader { .. })));

        // its default, where the instance gives none
        let c = with_tint("      <Tint id=\"t\" in={ref(\"draw\")} />", "t");
        let items = c.comp.unwrap().frame(0.5).items;
        let Some(Item::Push {
            filter: Some(f), ..
        }) = items.get(1)
        else {
            panic!("{items:?}")
        };
        assert_eq!(f.uniforms, [("uAmount".to_string(), vec![0.5])]);
    }

    /// A filter in two steps, `more` written on it and `steps` in it.
    fn stepped(more: &str, steps: &str) -> Output {
        compile(&format!(
            "export default (\n  <Composition id=\"c\" width={{100}} height={{100}} fps={{30}} duration={{2}}>\n    <Layer id=\"l\">\n      <Rect id=\"r\" w={{10}} h={{10}} fill=\"#ffffff\" />\n      <Draw id=\"draw\" in={{[ref(\"r\")]}} />\n      <Shader id=\"s\" in={{ref(\"draw\")}} {more} frag=\"uniform sampler2D uIn; uniform sampler2D uSoft; void main() {{ vec2 uv = gl_FragCoord.xy / uRes; gl_FragColor = texture2D(uIn, uv) + texture2D(uSoft, uv); }}\">\n{steps}\n      </Shader>\n      <Output id=\"o\" in={{ref(\"s\")}} />\n    </Layer>\n  </Composition>\n);\n"
        ))
    }
    const BRIGHT: &str = "<Step id=\"bright\" resolution={0.5} uOver={[{ at: 0, value: 0 }, { at: 1, value: 1 }]} frag=\"uniform sampler2D uIn; uniform float uOver; void main() { gl_FragColor = texture2D(uIn, gl_FragCoord.xy / uRes) * uOver; }\" />";
    const SOFT: &str = "<Step id=\"soft\" uFrom={ref(\"bright\")} frag=\"uniform sampler2D uFrom; uniform float uPx; void main() { gl_FragColor = texture2D(uFrom, gl_FragCoord.xy / uRes) * uPx; }\" />";

    #[test]
    fn a_filter_is_drawn_in_steps_that_read_those_above_them() {
        let c = stepped(
            "uSoft={ref(\"soft\")} reach={40} linear",
            &format!("{BRIGHT}\n{{/* then softer */}}\n{SOFT}"),
        );
        assert!(c.diagnostics.is_empty(), "{:?}", c.diagnostics);
        let items = c.comp.unwrap().frame(0.5).items;
        let f = items
            .iter()
            .find_map(|i| match i {
                Item::Push {
                    filter: Some(f), ..
                } => Some(f),
                _ => None,
            })
            .unwrap();
        assert_eq!(f.reads, [("uSoft".to_string(), 1)]);
        assert_eq!((f.reach, f.linear, f.steps.len()), (40.0, true, 2));
        assert_eq!(f.steps[0].uniforms, [("uOver".to_string(), vec![0.5])]);
        assert_eq!((f.steps[0].resolution, f.steps[1].resolution), (0.5, 1.0));
        assert_eq!(f.steps[1].reads, [("uFrom".to_string(), 0)]);
    }

    #[test]
    fn a_filter_and_its_step_read_project_pictures() {
        let a = BRIGHT
            .replace("uIn", "uNoise")
            .replace("resolution=", "uNoise=\"media/noise.png\" resolution=");
        let c = stepped("uSoft={ref(\"bright\")}", &a);
        assert!(c.diagnostics.is_empty(), "{:?}", c.diagnostics);
        let c = stepped("uSoft=\"media/map.jpg\"", "");
        assert!(c.diagnostics.is_empty(), "{:?}", c.diagnostics);
        let c = stepped("uSoft=\"media/../private.png\"", "");
        assert!(
            c.diagnostics
                .iter()
                .any(|d| d.code == "bad-shader" && d.line == 6)
        );
    }

    #[test]
    fn an_unbound_shader_picture_points_at_the_sampler() {
        let step = r#"<Step id="a"
          frag={`
uniform sampler2D uLost;
void main() { gl_FragColor = texture2D(uLost, gl_FragCoord.xy / uRes); }`}
        />"#;
        let c = stepped("uSoft={ref(\"a\")}", step);
        assert!(
            c.diagnostics
                .iter()
                .any(|d| d.code == "bad-shader" && d.line == 9),
            "{:?}",
            c.diagnostics
        );
    }

    #[test]
    fn an_imported_shader_can_read_only_a_file() {
        let file = r#"export default () => (
          <Shader id="s"
            uNoise="media/noise.png"
            frag="uniform sampler2D uNoise; void main() { gl_FragColor = texture2D(uNoise, gl_FragCoord.xy / uRes); }" />
        );"#;
        let effect = r#"<Tint id="t" in={ref("draw")} />"#;
        let c = with_file(file, effect, "t");
        assert!(c.diagnostics.is_empty(), "{:?}", c.diagnostics);
        let items = c.comp.unwrap().frame(0.).items;
        assert!(items.iter().any(|i| matches!(i, Item::Push { filter: Some(f), .. } if f.files == [("uNoise".to_owned(), "media/noise.png".to_owned())])));
        let bad = with_file(&file.replace("noise.png", "../x.png"), effect, "t");
        assert!(
            bad.diagnostics.iter().any(|d| d.code == "bad-shader"
                && d.line == 3
                && d.file.as_deref().is_some_and(|p| p.ends_with("tint.tsx"))),
            "{:?}",
            bad.diagnostics
        );
    }

    #[test]
    fn fixed_step_sizes_are_bounded_together() {
        for size in [
            "w={0} h={1}",
            "w={2}",
            "h={2}",
            "w={3.5} h={1}",
            "w={2049} h={2}",
            "w={2} h={2} resolution={1}",
            "w={2048} h={2048}",
        ] {
            let a = BRIGHT.replace("resolution={0.5}", size);
            let b = SOFT.replace("id=", "w={1} h={1} id=");
            let c = stepped("uSoft={ref(\"soft\")}", &format!("{a}\n{b}"));
            assert!(
                c.diagnostics.iter().any(|d| d.code == "out-of-range"
                    && d.line == if size == "w={2048} h={2048}" { 8 } else { 7 }),
                "{size}"
            );
        }
    }

    #[test]
    fn a_step_that_cannot_be_drawn_is_said_where_it_is_written() {
        let has = |c: &Output, code: &str, el: &str| {
            assert!(
                c.diagnostics
                    .iter()
                    .any(|d| d.code == code && d.element.as_deref() == Some(el)),
                "{code} {el}: {:?}",
                c.diagnostics
            )
        };
        // a step below, itself, or none at all
        has(
            &stepped("uSoft={ref(\"soft\")}", &format!("{SOFT}\n{BRIGHT}")),
            "node-missing",
            "soft",
        );
        has(
            &stepped("uSoft={ref(\"sofft\")}", &format!("{BRIGHT}\n{SOFT}")),
            "node-missing",
            "s",
        );
        // a picture its source reads and no step gives
        has(&stepped("", BRIGHT), "bad-shader", "s");
        // a step nothing reads
        has(
            &stepped("uSoft={ref(\"bright\")}", &format!("{BRIGHT}\n{SOFT}")),
            "unused",
            "soft",
        );
        // a step's own source, its attributes, and two of one name (which reading the file refuses, parse.rs)
        let bad = SOFT.replace("* uPx", "* nope");
        has(
            &stepped("uSoft={ref(\"soft\")}", &format!("{BRIGHT}\n{bad}")),
            "bad-shader",
            "soft",
        );
        let placed = SOFT.replace("<Step id=\"soft\"", "<Step id=\"soft\" x={4}");
        has(
            &stepped("uSoft={ref(\"soft\")}", &format!("{BRIGHT}\n{placed}")),
            "unknown-prop",
            "soft",
        );
        has(
            &stepped("uSoft={ref(\"bright\")}", &format!("{BRIGHT}\n{BRIGHT}")),
            "unused",
            "bright",
        );
        // only a filter is drawn in steps, and it holds nothing else
        let c = stepped(
            "uSoft={ref(\"soft\")}",
            &format!("{BRIGHT}\n{SOFT}\n<Rect id=\"in\" w={{1}} h={{1}} />"),
        );
        has(&c, "unexpected-children", "s");
        let c = compile(&group_of(&format!("      {BRIGHT}")));
        assert!(codes(&c).contains(&"node-stage"), "{:?}", c.diagnostics);
    }

    #[test]
    fn a_shader_file_in_steps_takes_its_parameters_in_each() {
        // the step alone reads the layer's picture
        let file = "export const params = { amount: { type: 'number', default: 0.5 } };\nexport default () => (\n  <Shader id=\"t\" uA={ref(\"a\")} reach={amount * 10} frag={`uniform sampler2D uA; void main() { gl_FragColor = texture2D(uA, gl_FragCoord.xy / uRes); }`}>\n    <Step id=\"a\" uAmount={amount} frag={`uniform sampler2D uIn; uniform float uAmount; void main() { gl_FragColor = texture2D(uIn, gl_FragCoord.xy / uRes) * uAmount; }`} />\n  </Shader>\n);\n";
        let c = with_file(
            file,
            "      <Tint id=\"t\" in={ref(\"draw\")} amount={2} />",
            "t",
        );
        assert!(c.diagnostics.is_empty(), "{:?}", c.diagnostics);
        let items = c.comp.unwrap().frame(0.5).items;
        let Some(Item::Push {
            filter: Some(f), ..
        }) = items.get(1)
        else {
            panic!("{items:?}")
        };
        assert_eq!(f.steps[0].uniforms, [("uAmount".to_string(), vec![2.0])]);
        assert_eq!(
            (f.reach, &f.reads[..]),
            (20.0, &[("uA".to_string(), 0)][..])
        );
    }

    #[test]
    fn a_shader_file_takes_a_picture_its_parameters_and_nothing_of_a_layer() {
        let c = with_tint("      <Tint id=\"t\" />", "draw");
        assert!(
            c.diagnostics
                .iter()
                .any(|d| d.code == "node-arity" && d.element.as_deref() == Some("t")),
            "{:?}",
            c.diagnostics
        );
        let c = with_tint(
            "      <Tint id=\"t\" in={ref(\"draw\")} opacity={0.5} />",
            "t",
        );
        assert!(
            c.diagnostics
                .iter()
                .any(|d| d.code == "unknown-prop" && d.param.as_deref() == Some("opacity")),
            "{:?}",
            c.diagnostics
        );
        let c = with_tint("      <Tint id=\"t\" in={ref(\"draw\")} amount={3} />", "t");
        assert!(codes(&c).contains(&"out-of-range"), "{:?}", c.diagnostics);
    }

    #[test]
    fn a_shader_says_which_uniform_no_attribute_gives_and_which_attribute_names_none() {
        const FRAG: &str = "uniform float uAmount; uniform float uSpeed; uniform vec3 uC[2]; void main() { gl_FragColor = vec4(uAmount * uSpeed + uC[0].x + uC[1].x); }";
        let c = compile(&group_of(&format!(
            "      <Shader id=\"s\" w={{100}} h={{100}} uAmount={{1}} uSped={{2}} uC_0=\"#ffffff\" uC_1=\"#000000\" frag=\"{FRAG}\" />"
        )));
        let found: Vec<(&str, Option<&str>)> = c
            .diagnostics
            .iter()
            .map(|d| (d.code, d.param.as_deref()))
            .collect();
        assert_eq!(
            found,
            [
                ("shader-uniform-unknown", Some("uSped")),
                ("shader-uniform-unset", Some("uSpeed")),
            ],
            "{:?}",
            c.diagnostics
        );
        let unknown = &c.diagnostics[0];
        assert_eq!(unknown.severity, Severity::Warning);
        assert_eq!(
            unknown.suggestion.as_deref(),
            Some("did you mean `uSpeed`?")
        );
    }

    #[test]
    fn a_shader_that_does_not_compile_is_said_on_its_own_line() {
        let src = "export default (\n  <Composition id=\"c\" width={640} height={360} fps={30} duration={1}>\n    <Shader\n      id=\"s\"\n      w={100}\n      h={100}\n      frag={`void main() {\n  float k = 1.0;\n  gl_FragColor = vec4(k, nope, 0.0, 1.0);\n}`}\n    />\n  </Composition>\n);";
        let c = compile(src);
        let d = c
            .diagnostics
            .iter()
            .find(|d| d.code == "bad-shader")
            .unwrap_or_else(|| panic!("{:?}", c.diagnostics));
        assert!(d.message.contains("line 3"), "{}", d.message);
        // the TSX line holding `nope`, from its first character
        assert_eq!((d.line, d.column), (9, 3), "{d:?}");
    }

    #[test]
    fn shader_presets_receive_zero_at_a_symmetric_linear_crossing() {
        let root = std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../fixture/source"));
        for preset in ["film-grain", "glitch"] {
            for (seed, expected) in [
                (
                    "[{at: 0.3333333333333333, value: -0.25}, {at: 0.6666666666666666, value: 0.25}]",
                    0.0,
                ),
                (
                    "[{at: 0.3333333333333333, value: 0.25}, {at: 0.6666666666666666, value: -0.25}]",
                    0.0,
                ),
                ("0.00000000000000005551115123125783", 5.551115123125783e-17),
                ("0.9999999403953552", 0.9999999403953552),
            ] {
                let layer = layer_through(
                    &format!("<Effect id='fx' in={{ref('draw')}} seed={{{seed}}} />"),
                    "fx",
                );
                let src =
                    format!("import Effect from '../../library/shaders/{preset}.tsx';\n{layer}");
                let out = compile_files("probe.tsx", &|p| {
                    if p == "probe.tsx" {
                        Some(src.clone())
                    } else {
                        std::fs::read_to_string(root.join(p)).ok()
                    }
                });
                assert!(out.diagnostics.is_empty(), "{:#?}", out.diagnostics);
                let frame = out.comp.unwrap().frame(15.0 / 30.0);
                let Some(Item::Push {
                    filter: Some(f), ..
                }) = frame.items.get(1)
                else {
                    panic!("{preset}")
                };
                let (_, values) = f.uniforms.iter().find(|(name, _)| name == "uSeed").unwrap();
                assert_eq!(values, &[expected], "{preset} {seed}");
            }
        }
    }

    #[test]
    fn every_shader_preset_compiles_as_a_filter_with_its_parameters_given() {
        let root = std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/.."));
        let read = |p: &str| std::fs::read_to_string(root.join("fixture/source").join(p)).ok();
        let out = compile_files("shaders.tsx", &read);
        assert!(out.diagnostics.is_empty(), "{:#?}", out.diagnostics);
        let items = out.comp.unwrap().frame(1.0).items;
        let filters = items
            .iter()
            .filter(|i| {
                matches!(
                    i,
                    Item::Push {
                        filter: Some(_),
                        ..
                    }
                )
            })
            .count();
        assert_eq!(filters, 12, "{items:?}");
    }

    /// A group `card` holding `body`, as the layer fixtures place it.
    fn group_of(body: &str) -> String {
        format!(
            r##"export default (
  <Composition id="c" width={{640}} height={{360}} fps={{30}} duration={{1}}>
    <Part id="card" x={{320}} y={{180}}>
{body}
    </Part>
  </Composition>
);"##
        )
    }

    #[test]
    fn a_shadow_or_a_glow_draws_as_a_blurred_copy_of_the_picture_under_it() {
        let shapes = |id: &str| format!("<Group id=\"{id}\">\n{SHAPES}\n</Group>");
        let cases = [
            (
                "      <Shadow id=\"sh\" in={ref(\"draw\")} blur={(t) => 2 + t * 8} y={8} color=\"#102030\" opacity={0.4} />",
                "sh",
                format!(
                    "<Part id=\"sh\" blur={{(t) => 2 + t * 8}} opacity={{0.4}} x={{0}} y={{8}} mask=\"alpha\">\n{}\n<Rect id=\"sh:color\" w={{100000}} h={{100000}} fill=\"#102030\" />\n</Part>\n{}",
                    shapes("sh:shape"),
                    shapes("sh:picture")
                ),
            ),
            (
                "      <Glow id=\"gl\" in={ref(\"draw\")} radius={10} />",
                "gl",
                format!(
                    "<Part id=\"gl\" blur={{10}} opacity={{1}} blend=\"add\">\n{}\n</Part>\n{}",
                    shapes("gl:shape"),
                    shapes("gl:picture")
                ),
            ),
            (
                "      <Glow id=\"gl\" in={ref(\"draw\")} radius={6} color=\"#ffcc00\" opacity={0.7} />\n      <Blur id=\"soft\" in={ref(\"gl\")} radius={2} />",
                "soft",
                format!(
                    "<Part id=\"gl\" blur={{6}} opacity={{0.7}} blend=\"add\" mask=\"alpha\">\n{}\n<Rect id=\"gl:color\" w={{100000}} h={{100000}} fill=\"#ffcc00\" />\n</Part>\n{}\n<Grade id=\"soft\" blur={{2}} />",
                    shapes("gl:shape"),
                    shapes("gl:picture")
                ),
            ),
        ];
        for (effects, out, by_hand) in cases {
            let a = compile(&layer_through(effects, out));
            assert!(a.diagnostics.is_empty(), "{effects}: {:?}", a.diagnostics);
            let b = compile(&group_of(&by_hand));
            assert!(
                b.diagnostics
                    .iter()
                    .all(|d| d.severity == Severity::Warning),
                "{by_hand}: {:?}",
                b.diagnostics
            );
            let (a, b) = (a.comp.unwrap(), b.comp.unwrap());
            assert!(a.frame(0.5).items.len() > b.frame(0.5).items.len() / 2);
            for t in [0.0, 0.5, 0.9] {
                assert_eq!(
                    format!("{:?}", a.frame(t).items),
                    format!("{:?}", b.frame(t).items),
                    "{effects} at {t}"
                );
            }
        }
    }

    #[test]
    fn an_effect_takes_one_picture_above_it_and_output_shows_one() {
        let says = |effects: &str, out: &str| {
            let o = compile(&layer_through(effects, out));
            o.diagnostics.iter().map(|d| d.code).collect::<Vec<_>>()
        };
        // Output naming a shape, not a picture
        assert!(says("", "ring").contains(&"node-type"));
        // an effect below what takes it
        let below = compile(&layer(&format!(
            "{SHAPES}\n      <Draw id=\"draw\" in={{[ref(\"ring\")]}} />\n      <Output id=\"out\" in={{ref(\"soft\")}} />\n      <Blur id=\"soft\" in={{ref(\"draw\")}} radius={{2}} />"
        )));
        assert!(
            codes(&below).contains(&"node-order"),
            "{:?}",
            below.diagnostics
        );
        // an effect Output does not reach is unused, a warning, and the layer still draws
        let stray = compile(&layer_through(
            "      <Blur id=\"soft\" in={ref(\"draw\")} radius={2} />",
            "draw",
        ));
        assert_eq!(codes(&stray), ["unused"]);
        assert!(stray.comp.is_some());
        // Draw stacks what is drawn, never an effect
        let listed = compile(&layer(&format!(
            "{SHAPES}\n      <Blur id=\"soft\" in={{ref(\"draw\")}} radius={{2}} />\n      <Draw id=\"draw\" in={{[ref(\"ring\"), ref(\"soft\")]}} />\n      <Output id=\"out\" in={{ref(\"draw\")}} />"
        )));
        assert!(
            codes(&listed).contains(&"node-type"),
            "{:?}",
            listed.diagnostics
        );
        // one picture, not two
        assert!(
            says(
                "      <Blur id=\"soft\" in={[ref(\"draw\"), ref(\"draw\")]} radius={2} />",
                "soft"
            )
            .contains(&"bad-ref")
        );
        // an effect is a node of a layer
        let loose = compile(&group_adjusted(
            "      <Blur id=\"soft\" in={ref(\"card\")} radius={2} />",
        ));
        assert!(
            codes(&loose).contains(&"node-stage"),
            "{:?}",
            loose.diagnostics
        );
    }

    /// A copy and a layout name what they take, in order, and draw as the forms that nest it, at three times.
    #[test]
    fn a_repeat_or_a_row_named_by_ref_draws_as_the_one_that_nests_them() {
        for (open, close) in [
            (
                "<Repeat id=\"copies\" count={4} gap={(t) => 40 + t * 20}",
                "</Repeat>",
            ),
            ("<Row id=\"copies\" gap={12}", "</Row>"),
            ("<Column id=\"copies\" gap={8}", "</Column>"),
        ] {
            let kids = "<Ellipse id=\"dot\" w={(t, i) => 10 + i * 4} h={10} fill=\"#f5a524\" />\n      <Text id=\"word\" text=\"hi\" size={14} />";
            let refs = compile(&layer_drawing(
                &format!("      {kids}\n      {open} in={{[ref(\"dot\"), ref(\"word\")]}} />"),
                "ref(\"copies\")",
            ));
            assert!(
                refs.diagnostics.is_empty(),
                "{open}: {:?}",
                refs.diagnostics
            );
            let nested = compile(&layer_drawing(
                &format!("      {open}>\n      {kids}\n      {close}"),
                "ref(\"copies\")",
            ));
            assert!(
                nested.diagnostics.is_empty(),
                "{open}: {:?}",
                nested.diagnostics
            );
            let (a, b) = (refs.comp.unwrap(), nested.comp.unwrap());
            assert!(
                a.frame(0.5).items.len() >= 4,
                "{open}: {:?}",
                a.frame(0.5).items
            );
            for t in [0.0, 0.5, 1.5] {
                assert_eq!(
                    format!("{:?}", a.frame(t).items),
                    format!("{:?}", b.frame(t).items),
                    "{open} at {t}"
                );
            }
        }
    }

    #[test]
    fn a_copy_or_a_layout_takes_one_or_more_nodes_of_any_kind() {
        let none = compile(&layer_drawing(
            "      <Rect id=\"a\" w={4} h={4} fill=\"#000\" />\n      <Row id=\"r\" in={[]} />",
            "ref(\"r\"), ref(\"a\")",
        ));
        assert!(
            codes(&none).contains(&"node-arity"),
            "{:?}",
            none.diagnostics
        );
        let text = compile(&layer_drawing(
            "      <Text id=\"w\" text=\"hi\" />\n      <Repeat id=\"r\" count={3} in={ref(\"w\")} />",
            "ref(\"r\")",
        ));
        assert!(text.diagnostics.is_empty(), "{:?}", text.diagnostics);
        let order = compile(&layer_drawing(
            "      <Column id=\"c\" in={ref(\"w\")} />\n      <Text id=\"w\" text=\"hi\" />",
            "ref(\"c\")",
        ));
        assert!(
            codes(&order).contains(&"node-order"),
            "{:?}",
            order.diagnostics
        );
    }

    #[test]
    fn a_node_another_takes_is_not_unused_and_draws_through_it() {
        let out = compile(&layer_drawing(
            "      <Ellipse id=\"ring\" w={64} h={64} />\n      <Rect id=\"bar\" w={30} h={90} />\n      <Subtract id=\"cut\" in={[ref(\"ring\"), ref(\"bar\")]} fill=\"#222\" />",
            "ref(\"cut\")",
        ));
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let ids: Vec<String> = out.comp.unwrap().nodes[0]
            .children
            .iter()
            .map(|n| n.id.clone())
            .collect();
        assert_eq!(ids, ["cut"]);
    }

    #[test]
    fn inputs_are_paths_above_as_many_as_the_node_takes() {
        let typ = compile(&layer_drawing(
            "      <Text id=\"words\" text=\"hi\" />\n      <Union id=\"u\" in={[ref(\"words\")]} fill=\"#222\" />",
            "ref(\"u\")",
        ));
        assert!(codes(&typ).contains(&"node-type"), "{:?}", typ.diagnostics);
        let arity = compile(&layer_drawing(
            "      <Ellipse id=\"ring\" w={64} h={64} />\n      <Morph id=\"m\" in={[ref(\"ring\")]} fill=\"#222\" />",
            "ref(\"m\")",
        ));
        assert!(
            codes(&arity).contains(&"node-arity"),
            "{:?}",
            arity.diagnostics
        );
        let below = compile(&layer_drawing(
            "      <Union id=\"u\" in={[ref(\"ring\")]} fill=\"#222\" />\n      <Ellipse id=\"ring\" w={64} h={64} />",
            "ref(\"u\")",
        ));
        assert!(
            codes(&below).contains(&"node-order"),
            "{:?}",
            below.diagnostics
        );
        let missing = compile(&layer_drawing(
            "      <Ellipse id=\"ring\" w={64} h={64} />\n      <Union id=\"u\" in={[ref(\"rign\")]} fill=\"#222\" />",
            "ref(\"u\")",
        ));
        let d = missing
            .diagnostics
            .iter()
            .find(|d| d.code == "node-missing")
            .expect("node-missing");
        assert_eq!(d.suggestion.as_deref(), Some("did you mean ref(\"ring\")?"));
    }

    #[test]
    fn a_node_takes_nothing_from_another_layer() {
        let src = r##"export default (
  <Composition id="c" width={640} height={360} fps={30} duration={1}>
    <Layer id="a">
      <Ellipse id="ring" w={64} h={64} fill="#222" />
      <Draw id="a-draw" in={[ref("ring")]} />
      <Output id="a-out" in={ref("a-draw")} />
    </Layer>
    <Layer id="b">
      <Rect id="bar" w={30} h={90} />
      <Union id="u" in={[ref("ring"), ref("bar")]} fill="#222" />
      <Draw id="b-draw" in={[ref("u")]} />
      <Output id="b-out" in={ref("b-draw")} />
    </Layer>
  </Composition>
);"##;
        let out = compile(src);
        assert!(
            codes(&out).contains(&"node-cross-layer"),
            "{:?}",
            out.diagnostics
        );
    }

    #[test]
    fn a_path_drawn_bare_is_said_to_draw_nothing() {
        let out = compile(&layer_drawing(
            "      <Ellipse id=\"ring\" w={64} h={64} />",
            "ref(\"ring\")",
        ));
        assert_eq!(codes(&out), ["draws-nothing"]);
        assert_eq!(out.diagnostics[0].severity, Severity::Warning);
    }

    #[test]
    fn an_error_in_a_layer_stops_only_that_layer() {
        let fixture = include_str!("../../fixture/source/layers.tsx");
        let broken = fixture.replace(
            "in={[ref('ring'), ref('hole')]}",
            "in={[ref('rnig'), ref('hole')]}",
        );
        assert_ne!(broken, fixture);
        let out = compile(&broken);
        assert_eq!(out.errors(), 1, "{:?}", out.diagnostics);
        let comp = out.comp.expect("the rest still draws");
        assert_eq!(comp.nodes.len(), 2, "the broken layer is left out");
        // the other layer draws as it does with the broken one gone
        let start = fixture.find("    <Layer id=\"badge\"").unwrap();
        let end = start + fixture[start..].find("</Layer>\n").unwrap() + "</Layer>\n".len();
        let alone = compile(&format!("{}{}", &fixture[..start], &fixture[end..]));
        assert!(alone.diagnostics.is_empty(), "{:?}", alone.diagnostics);
        for t in [0.0, 0.5, 1.5] {
            assert_eq!(
                format!("{:?}", comp.frame(t).items),
                format!("{:?}", alone.comp.as_ref().unwrap().frame(t).items)
            );
        }
        // an error outside any layer still stops the file
        let outside = compile(&fixture.replace(
            "<Composition id=\"layers\"",
            "<Composition id=\"layers\" bogus={1}",
        ));
        assert!(outside.comp.is_none());
    }

    #[test]
    fn the_layers_fixture_compiles_clean() {
        let out = compile(include_str!("../../fixture/source/layers.tsx"));
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let c = out.comp.unwrap();
        let drawn: Vec<usize> = c.nodes.iter().map(|n| n.children.len()).collect();
        // the dots layer: its row, then its two effects as adjustments of it
        assert_eq!(drawn, [3, 2, 3]);
    }

    #[test]
    fn a_layer_holds_nodes_never_pictures_or_layers() {
        let out = compile(&layer(
            "      <Layer id=\"inner\" />\n      <Video id=\"v\" src=\"a.mp4\" />\n      <Draw id=\"draw\" in={[]} />\n      <Output id=\"out\" in={ref(\"draw\")} />",
        ));
        let holds: Vec<&str> = out
            .diagnostics
            .iter()
            .filter(|d| d.code == "layer-holds")
            .map(|d| d.message.as_str())
            .collect();
        assert_eq!(holds.len(), 2, "{:?}", out.diagnostics);
        assert!(holds[0].contains("never inside a layer") && holds[1].contains("picture"));
    }

    #[test]
    fn a_grade_holding_shapes_changes_only_what_is_behind_them() {
        let src = r##"export default (
  <Composition id="bd" width={640} height={360} fps={30} duration={1}>
    <Rect id="a" x={160} y={180} w={200} h={200} fill="#e33" />
    <Grade id="sweep" exposure={1} blur={8}>
      <Rect id="band" x={320} y={180} w={160} h={500} fill="#000" />
    </Grade>
    <Ellipse id="after" x={320} y={60} w={60} h={60} fill="#2a2" />
  </Composition>
);"##;
        let out = compile(src);
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let f = out.comp.unwrap().frame(0.5);
        let kinds: Vec<String> = f
            .items
            .iter()
            .map(|i| match i {
                Item::Push {
                    mask, grade, blur, ..
                } => format!("push {mask:?} {} {blur}", grade.is_some()),
                Item::MaskEnd => "end".into(),
                Item::Backdrop => "backdrop".into(),
                Item::Ground => "ground".into(),
                Item::Pop => "pop".into(),
                _ => "draw".into(),
            })
            .collect();
        // the red square is drawn as it is; the band is the mask over a graded, blurred copy of what is behind it;
        // the green disc after it is left alone
        assert_eq!(
            kinds,
            [
                "draw",
                "push Some(Alpha) true 8",
                "draw",
                "end",
                "backdrop",
                "pop",
                "draw"
            ]
        );
    }

    #[test]
    fn a_group_turned_on_y_shrinks_the_side_that_moves_away() {
        assert!(turned(0.0, 0.0, 1000.0, 0.0).is_none());
        let h = turned(0.0, 40.0, 1000.0, 0.0).unwrap();
        let at = |x: f64, y: f64| {
            let w = h[6] * x + h[7] * y + h[8];
            (
                (h[0] * x + h[1] * y + h[2]) / w,
                (h[3] * x + h[4] * y + h[5]) / w,
            )
        };
        // as CSS rotateY: the right edge turns away and comes out smaller, the left turns near and grows
        let (rx, ry) = at(200.0, 100.0);
        let (lx, ly) = at(-200.0, 100.0);
        assert!(rx > 0.0 && lx < 0.0 && rx < -lx);
        assert!(ry < ly);
        // the centre stays where it was
        assert_eq!(at(0.0, 0.0), (0.0, 0.0));
    }

    const FILM: &str = r##"// a card fades in, a star morphs
export default (
  <Composition id="film" width={1920} height={1080} fps={30} duration={4} background="#f8f6fc">
    <Rect id="card" x={960} y={540} w={640} h={320} radius={28} fill="#b0bff4"
      opacity={[{ at: 0, value: 0 }, { at: 0.6, value: 1, ease: "out" }]} />
    {/* the star */}
    <Morph id="star" x={700} y={540} fill="#6b4f8a"
      progress={[{ at: 0.4, value: 0 }, { at: 1.4, value: 1, spring: { bounce: 0.3, duration: 0.8 } }]}>
      <Star id="from" points={6} radius={90} inner={0.6} />
      <Ellipse id="to" w={180} h={180} />
    </Morph>
    <Part id="titles" x={1080} y={500}>
      <Text id="title" text="Frames on the GPU" size={64} color="#2a3a6a" />
    </Part>
  </Composition>
);
"##;

    #[test]
    fn controls_drive_numbers_without_copying_keys_into_the_document() {
        let source = r#"export default (
            <Composition id="c" width={100} height={100} fps={2} duration={2}>
                <Null id="wind" value={[{at:0,value:0},{at:1,value:1}]} />
                <Rect id="r" w={t => 10 + 20 * prop("wind","value")} h={12} fill="red" />
            </Composition>
        );"#;
        let out = compile(source);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let tracks = out.control_tracks("wind").unwrap();
        assert_eq!(
            tracks["tracks"][0]["values"],
            serde_json::json!([10.0, 20.0, 30.0, 30.0])
        );
        let c = out.comp.unwrap();
        assert_eq!(c.value_at("r", "w", 0.5), Some(serde_json::json!(20.0)));
        assert!(compile(&source.replace(r#"prop("wind""#, r#"prop("r""#)).errors() > 0);
        assert!(compile(&source.replace(r#""value""#, r#""x""#)).errors() > 0);
    }

    #[test]
    fn numeric_input_chain_uses_the_same_clock_and_rejects_forward_reads() {
        let src = r#"export default (
          <Composition id="chain" width={100} height={100} fps={4} duration={2}>
            <Rect id="one" w={[{at:0,value:0},{at:1,value:1}]} h={12} fill="red" />
            <Rect id="two" w={t => 32 * ease([0,0,1,1], prop("one","w"))} h={12} fill="red" />
            <Rect id="three" w={t => prop("two","w") / 2} h={12} fill="red" />
          </Composition>
        );"#;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let w = comp.value_at("three", "w", 0.5).unwrap().as_f64().unwrap();
        assert!((w - 8.0).abs() < 1e-8);
        for bad in [
            src.replace("prop(\"one\"", "prop(\"three\""),
            src.replace("[0,0,1,1]", "[-1,0,1,1]"),
            src.replace("id=\"one\"", "id=\"one\" start={1}"),
        ] {
            assert!(compile(&bad).errors() > 0);
        }
    }

    #[test]
    fn compiles_and_draws_a_frame() {
        let out = compile(FILM);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        assert_eq!(comp.nodes.len(), 3);
        let f = comp.frame(0.3);
        assert_eq!(f.items.len(), 5);
        let Item::Box { place, .. } = &f.items[0] else {
            panic!()
        };
        assert!(
            place.opacity > 0.5 && place.opacity < 1.0,
            "{}",
            place.opacity
        );
    }

    #[test]
    fn errors_say_where_and_what_to_write() {
        let src = FILM
            .replace("radius={28}", "radus={28}")
            .replace("ease: \"out\"", "ease: \"otu\"")
            .replace("<Ellipse id=\"to\"", "<Elipse id=\"to\"")
            .replace("x={700}", "x={pos}");
        let out = compile(&src);
        let codes: Vec<_> = out
            .diagnostics
            .iter()
            .map(|d| (d.code, d.suggestion.clone()))
            .collect();
        assert!(out.comp.is_none());
        assert!(
            codes.contains(&("unknown-prop", Some("did you mean `radius`?".into()))),
            "{codes:?}"
        );
        assert!(
            codes.contains(&("unknown-ease", Some("did you mean \"out\"?".into()))),
            "{codes:?}"
        );
        assert!(
            codes.contains(&("unknown-element", Some("did you mean <Ellipse>?".into()))),
            "{codes:?}"
        );
        assert!(codes.iter().any(|c| c.0 == "not-literal"), "{codes:?}");
        let d = out
            .diagnostics
            .iter()
            .find(|d| d.code == "unknown-prop")
            .unwrap();
        let main = &testing::files(&src)["main.tsx"];
        let line = 1 + main.lines().position(|l| l.contains("radus")).unwrap();
        assert_eq!(
            (d.line as usize, d.element.as_deref(), d.param.as_deref()),
            (line, Some("card"), Some("radus"))
        );
        // and they are what an agent reads
        assert!(
            serde_json::to_string(&out)
                .unwrap()
                .contains("\"code\":\"unknown-prop\"")
        );
    }

    #[test]
    fn lint_fixes_a_number_written_as_a_string() {
        let out = compile(&FILM.replace("w={640}", "w=\"640px\""));
        assert_eq!(out.errors(), 0);
        assert!(out.fixed.unwrap().contains("w={640}"));
    }

    #[test]
    fn every_element_needs_an_id() {
        let out = compile(&FILM.replace("<Rect id=\"card\"", "<Rect"));
        assert!(out.diagnostics.iter().any(|d| d.code == "missing-id"));
    }

    #[test]
    fn a_timeline_edit_changes_only_that_literal() {
        let edited = write_back(FILM, "card/opacity/keys/1/at", 0.75).unwrap();
        assert!(edited.contains("{ at: 0.75, value: 1, ease: \"out\" }"));
        assert!(edited.contains("// a card fades in") && edited.contains("{/* the star */}"));
        assert_eq!(edited.len(), FILM.len() + 1);
        assert!(write_back(FILM, "card/fill", 1.0).is_err());
    }

    /// The keys of `card`'s `x` in a source whose card is keyed as `keys` says.
    fn card_x(keys: &str) -> (Output, Option<Vec<Key>>) {
        let src = FILM.replace("x={960}", &format!("x={{{keys}}}"));
        let out = compile(&src);
        let keys = out.comp.as_ref().and_then(|c| {
            match c.nodes.iter().find(|n| n.id == "card")?.props.get("x")? {
                Param::Keys(k) => Some(k.clone()),
                _ => None,
            }
        });
        (out, keys)
    }

    #[test]
    fn keys_take_every_ease_the_key_model_has() {
        let (out, keys) = card_x(
            r#"[
              { at: 0, value: 0 },
              { at: 0.5, value: 100, ease: "outBack(1.4)" },
              { at: 1, value: 200, ease: [0.2, 0, 0, 1] },
              { at: 1.5, value: 300, ease: "{md.sys.motion.easing.emphasized}" },
              { at: 2, value: 400, spring: "{md.sys.motion.spring.expressive.spatial.fast}" },
              { at: 2.5, value: 500, spring: { stiffness: 800, damping: 0.6 } },
              { at: 3, value: 600, ease: "hold" },
              { at: 3.5, value: 700, ease: "smooth" },
            ]"#,
        );
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let keys = keys.unwrap();
        let eases: Vec<&Ease> = keys.iter().map(|k| &k.ease).collect();
        assert!(matches!(eases[1], Ease::Curve(_)));
        assert_eq!(eases[2], &Ease::CubicBezier([0.2, 0.0, 0.0, 1.0]));
        assert_eq!(eases[3], eases[2], "the emphasized token is that bezier");
        assert_eq!(eases[4], &Ease::Spring { k: 800.0, z: 0.6 });
        assert_eq!(eases[5], eases[4], "the same spring by its physics");
        assert_eq!(eases[6], &Ease::Hold);
        assert!(
            sample(&keys, 2.99) < 550.0,
            "held at the spring's value until the hold key"
        );
        assert!((sample(&keys, 3.0) - 600.0).abs() < 1e-9);
        // the bezier's numbers are editable from the timeline, as the key's own are
        let paths: Vec<&str> = out.editable.iter().map(|e| e.path.as_str()).collect();
        assert!(paths.contains(&"card/x/keys/2/ease/1"), "{paths:?}");
        assert!(paths.contains(&"card/x/keys/5/spring/damping"), "{paths:?}");
    }

    #[test]
    fn handles_are_written_dragged_and_checked() {
        let src = r#"[
              { at: 0, value: 0, out: [0.3, 0] },
              { at: 1, value: 100, ease: "bezier", in: [-0.3, 0], handles: "linked" },
            ]"#;
        let (out, keys) = card_x(src);
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let keys = keys.unwrap();
        assert_eq!(
            keys[0].mode,
            HandleMode::Broken,
            "a key whose handles are written keeps them"
        );
        assert_eq!(keys[0].out, Handle { dt: 0.3, dv: 0.0 });
        assert_eq!(keys[1].mode, HandleMode::Linked);
        assert!((sample(&keys, 0.5) - 50.0).abs() < 1e-9);
        assert!(sample(&keys, 0.2) < 20.0, "flat handles ease in");

        let full = FILM.replace("x={960}", &format!("x={{{src}}}"));
        let edited = write_back(&full, "card/x/keys/0/out/0", 0.5).unwrap();
        assert!(edited.contains("out: [0.5, 0]"));

        let (out, _) = card_x(
            "[{ at: 0, value: 0, out: [-0.3, 0] }, { at: 1, value: 1, ease: \"bezier\", handles: \"linkd\" }]",
        );
        let codes: Vec<_> = out
            .diagnostics
            .iter()
            .map(|d| (d.code, d.suggestion.clone()))
            .collect();
        assert!(codes.iter().any(|c| c.0 == "out-of-range"), "{codes:?}");
        assert!(
            codes.contains(&("unknown-handles", Some("did you mean \"linked\"?".into()))),
            "{codes:?}"
        );
    }

    #[test]
    fn a_wrong_ease_says_what_to_write() {
        let (out, _) = card_x(
            "[{ at: 0, value: 0 }, { at: 1, value: 1, ease: \"{md.sys.motion.easing.emphasised}\" }, { at: 2, value: 0, ease: [1.5, 0, 0, 1] }, { at: 3, value: 1, spring: { bounce: 0.2, stiffness: 300 } }]",
        );
        let codes: Vec<_> = out
            .diagnostics
            .iter()
            .map(|d| (d.code, d.suggestion.clone()))
            .collect();
        assert!(
            codes.contains(&(
                "unknown-ease",
                Some("did you mean \"{md.sys.motion.easing.emphasized}\"?".into())
            )),
            "{codes:?}"
        );
        assert!(codes.iter().any(|c| c.0 == "out-of-range"), "{codes:?}");
        assert!(codes.iter().any(|c| c.0 == "bad-ease"), "{codes:?}");
    }

    #[test]
    fn a_position_moves_along_its_path() {
        let keys = r#"[
              { at: 0, value: [200, 540] },
              { at: 1, value: [960, 300], ease: "outCubic", path: { in: [-200, 200] } },
            ]"#;
        let src = FILM.replace("x={960} y={540}", &format!("position={{{keys}}}"));
        let out = compile(&src);
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let comp = out.comp.as_ref().unwrap();
        let card = comp.nodes.iter().find(|n| n.id == "card").unwrap();
        let Some(Param::Path(path)) = card.props.get("position") else {
            panic!("no path")
        };
        assert_eq!(path.dims, 2);
        assert_eq!(path.keys[1].path_in, Some([-200.0, 200.0, 0.0]));
        assert_eq!(
            (card.num("x", 0.0, 0.0), card.num("y", 0.0, 0.0)),
            (200.0, 540.0)
        );
        assert!(
            (card.num("x", 1.0, 0.0) - 960.0).abs() < 1e-6
                && (card.num("y", 1.0, 0.0) - 300.0).abs() < 1e-6
        );
        // off the straight line, on the side its tangent pulls it
        let (x, y) = (
            card.num("x", 0.5, 0.0) - 200.0,
            card.num("y", 0.5, 0.0) - 540.0,
        );
        let off = (760.0 * y - -240.0 * x) / 760f64.hypot(240.0);
        assert!(off > 1.0, "{off}");

        let paths: Vec<&str> = out.editable.iter().map(|e| e.path.as_str()).collect();
        for p in [
            "card/position/keys/1/value/0",
            "card/position/keys/1/path/in/1",
            "card/position/keys/1/at",
        ] {
            assert!(paths.contains(&p), "{p} in {paths:?}");
        }
        let edited = write_back(&src, "card/position/keys/1/path/in/1", 80.0).unwrap();
        assert!(edited.contains("path: { in: [-200, 80] }"));
    }

    #[test]
    fn a_camera_moves_and_looks_in_depth() {
        let src = FILM.replace(
            r#"<Part id="titles""#,
            r#"<Camera id="cam" position={[{ at: 0, value: [0, 0, 400] }, { at: 4, value: [0, -40, 0], path: { in: [0, 0, 120] } }]} target={[960, 540, -200]} />
    <Part id="titles""#,
        );
        let out = compile(&src);
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let cam = comp.nodes.iter().find(|n| n.id == "cam").unwrap();
        let Some(Param::Path(m)) = cam.props.get("position") else {
            panic!("no path")
        };
        assert_eq!(m.dims, 3);
        assert_eq!(cam.num("z", 0.0, 0.0), 400.0);
        assert_eq!(cam.num("y", 4.0, 0.0), -40.0);
        assert!((cam.num("z", 2.0, 0.0) - 200.0).abs() < 60.0);
        let Some(Param::Path(t)) = cam.props.get("target") else {
            panic!("no target")
        };
        assert_eq!(t.keys.len(), 1);
        assert_eq!(t.keys[0].value, [960.0, 540.0, -200.0]);
        // its depth written beside a 3D position says z twice; points of two sizes in one path are an error
        let twice = src.replace(r#"<Camera id="cam""#, r#"<Camera id="cam" z={10}"#);
        let codes: Vec<_> = compile(&twice).diagnostics.iter().map(|d| d.code).collect();
        assert_eq!(codes, ["position-and-xy"]);
        let mixed = src.replace("value: [0, -40, 0]", "value: [0, -40]");
        let codes: Vec<_> = compile(&mixed).diagnostics.iter().map(|d| d.code).collect();
        assert_eq!(codes, ["bad-keyframe"]);
        // a flat position leaves z to its own attribute
        let flat = FILM.replace(
            "x={960} y={540}",
            "z={-50} position={[{ at: 0, value: [0, 0] }, { at: 1, value: [10, 0] }]}",
        );
        let out = compile(&flat);
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
    }

    #[test]
    fn a_position_and_its_own_x_is_an_error() {
        let src = FILM.replace(
            "x={960} y={540}",
            "x={960} position={[{ at: 0, value: [0, 0] }, { at: 1, value: [10, 0] }]}",
        );
        let out = compile(&src);
        let codes: Vec<_> = out.diagnostics.iter().map(|d| d.code).collect();
        assert_eq!(codes, ["position-and-xy"]);
        let src = FILM.replace(
            "x={960} y={540}",
            "position={[{ at: 0, value: [0, 0], path: { up: [1, 2] } }, { at: 1, value: 4 }]}",
        );
        let codes: Vec<_> = compile(&src).diagnostics.iter().map(|d| d.code).collect();
        assert!(
            codes.contains(&"unknown-prop") && codes.contains(&"not-literal"),
            "{codes:?}"
        );
    }

    /// A film of a project whose own tokens are these, and the file it imports.
    fn with_own(elements: &str) -> Output {
        const TOKENS: &str = r##"{
            "brand": {
                "red": { "$type": "color", "$value": "#d93025", "$extensions": { "dark": "#f28b82" } },
                "ink": { "$type": "color", "$value": "{brand.red}" },
                "kit": { "$type": "color", "$value": "{md.sys.color.primary}" },
                "loop": { "$type": "color", "$value": "{brand.loop}" }
            },
            "md": { "sys": { "color": { "primary": { "$type": "color", "$value": "#123456" } } } },
            "size": { "title": { "$type": "dimension", "$value": "96px" }, "same": { "$type": "dimension", "$value": "{size.title}" } },
            "ease": {
                "back": { "$type": "curve", "$value": { "curve": "outBack(1.4)", "dur": 0.6 } },
                "shift": { "$type": "transition", "$value": { "duration": "930ms", "timingFunction": [0.85, 0.1, 0.05, 0.9] } },
                "soft": { "$type": "spring", "$value": { "stiffness": 100, "dampingRatio": 1 } }
            }
        }"##;
        let main = format!(
            r##"import Card from "./card.tsx";
export default (<Composition id="main" width={{400}} height={{300}} fps={{30}} duration={{2}}>{elements}</Composition>);"##
        );
        compile_files("film/main.tsx", &|p| {
            match p {
            "film/moga.json" => Some(r#"{ "tokens": "design/own.json" }"#.into()),
            "film/design/own.json" => Some(TOKENS.into()),
            "film/main.tsx" => Some(main.clone()),
            "film/card.tsx" => Some(
                r##"export default (<Composition id="card" width={400} height={300} fps={30} duration={2}><Rect id="box" x={0} y={0} w={token("size.title")} h={9} fill="{brand.red}" /></Composition>);"##
                    .into(),
            ),
            _ => None,
        }
        })
    }

    #[test]
    fn a_projects_own_tokens_are_read_wherever_a_token_is() {
        let drawn = |elements: &str, theme: Theme| {
            let out = with_own(elements);
            let mut comp = out
                .comp
                .unwrap_or_else(|| panic!("{elements}: {:#?}", out.diagnostics));
            comp.theme = theme;
            format!("{:?}", comp.frame(0.0))
        };
        let rect = |fill: &str| {
            format!(r##"<Rect id="r" x={{0}} y={{0}} w={{9}} h={{9}} fill={fill} />"##)
        };
        // the same picture as with the values written out, light and dark
        for (own, light, dark) in [
            (r##""{brand.red}""##, r##""#d93025""##, r##""#f28b82""##),
            (r##""{brand.ink}""##, r##""#d93025""##, r##""#f28b82""##),
            (
                r##""{md.sys.color.primary}""##,
                r##""#123456""##,
                r##""#123456""##,
            ),
            (r##""{brand.kit}""##, r##""#123456""##, r##""#123456""##),
            (
                r##""light-dark(#fff, {brand.red})""##,
                r##""#fff""##,
                r##""#f28b82""##,
            ),
            (
                r##""linear-gradient(90deg, {brand.red}, {md.sys.color.surface})""##,
                r##""linear-gradient(90deg, #d93025, {md.sys.color.surface})""##,
                r##""linear-gradient(90deg, #f28b82, {md.sys.color.surface})""##,
            ),
            (
                r##"{[{ at: 0, value: "{brand.red}" }, { at: 1, value: "#fff" }]}"##,
                r##"{[{ at: 0, value: "#d93025" }, { at: 1, value: "#fff" }]}"##,
                r##"{[{ at: 0, value: "#f28b82" }, { at: 1, value: "#fff" }]}"##,
            ),
            (
                r##"{[{ at: -1, value: "linear-gradient(90deg, {brand.red}, #000)" }, { at: 1, value: "linear-gradient(90deg, #fff, #000)" }]}"##,
                r##"{[{ at: -1, value: "linear-gradient(90deg, #d93025, #000)" }, { at: 1, value: "linear-gradient(90deg, #fff, #000)" }]}"##,
                r##"{[{ at: -1, value: "linear-gradient(90deg, #f28b82, #000)" }, { at: 1, value: "linear-gradient(90deg, #fff, #000)" }]}"##,
            ),
        ] {
            for (theme, value) in [(Theme::Light, light), (Theme::Dark, dark)] {
                assert_eq!(
                    drawn(&rect(own), theme),
                    drawn(&rect(value), theme),
                    "{own} {theme:?}"
                );
            }
        }
        let same = |own: &str, written: &str| {
            assert_eq!(
                drawn(own, Theme::Light),
                drawn(written, Theme::Light),
                "{own}"
            );
        };
        // in a file it imports, as a number, a text's marks and an ease
        let card = drawn("<Card id=\"c\" />", Theme::Dark);
        assert!(card.contains("#f28b82"), "{card}");
        let size = |w: &str| rect("\"#fff\"").replace("w={9}", &format!("w={{{w}}}"));
        same(&size("token(\"size.same\")"), &size("96"));
        same(&size("t => token(\"size.same\") + t"), &size("96"));
        same(
            &size("[{ at: 0, value: token(\"size.title\") }]"),
            &size("[{ at: 0, value: 96 }]"),
        );
        same(&size("token(\"video.type.headline\")"), &size("48"));
        let text = |c: &str| {
            format!(
                r##"<Text id="t" x={{0}} y={{0}} text="so red" size={{20}} color="#000" marks={{[{{ text: "red", color: "{c}" }}]}} />"##
            )
        };
        same(&text("{brand.red}"), &text("#d93025"));
        let ease = |e: &str| {
            size(&format!(
                "[{{ at: -1, value: 0 }}, {{ at: 1, value: 90, {e} }}]"
            ))
        };
        same(
            &ease(r#"ease: "{ease.back}""#),
            &ease(r#"ease: "outBack(1.4)""#),
        );
        same(
            &ease(r#"ease: "{ease.shift}""#),
            &ease("ease: [0.85, 0.1, 0.05, 0.9]"),
        );
        same(
            &ease(r#"spring: "{ease.soft}""#),
            &ease("spring: { stiffness: 100, damping: 1 }"),
        );
    }

    #[test]
    fn a_token_the_project_has_not_is_refused_with_the_nearest() {
        let said = |elements: &str| {
            let d = with_own(elements).diagnostics;
            d.iter()
                .map(|d| format!("{} {}", d.code, d.suggestion.clone().unwrap_or_default()))
                .collect::<Vec<_>>()
                .join("; ")
        };
        let rect =
            |attrs: &str| format!(r##"<Rect id="r" x={{0}} y={{0}} w={{9}} h={{9}} {attrs} />"##);
        let got = said(&rect(r##"fill="{brand.rde}""##));
        assert!(
            got.contains("unknown-token") && got.contains("{brand.red}"),
            "{got}"
        );
        // one that leads back to itself is no colour
        assert!(said(&rect(r##"fill="{brand.loop}""##)).contains("unknown-token"));
        let got = said(&rect(r##"opacity={token("size.titel")}"##));
        assert!(got.contains("size.title"), "{got}");
        let got = said(&rect(
            r##"x={[{ at: 0, value: 0 }, { at: 1, value: 1, ease: "{ease.bakc}" }]}"##,
        ));
        assert!(
            got.contains("unknown-ease") && got.contains("{ease.back}"),
            "{got}"
        );
        let broken = compile_files("main.tsx", &|p| match p {
            "moga.json" => Some(r#"{ "tokens": "tokens.json" }"#.into()),
            "tokens.json" => Some("{ no".into()),
            _ => Some(FILM.into()),
        });
        assert_eq!(broken.diagnostics[0].code, "bad-tokens");
        assert_eq!(broken.diagnostics[0].file.as_deref(), Some("tokens.json"));
    }

    #[test]
    fn colour_tokens_read_in_the_scheme_and_theme() {
        let src = FILM
            .replace(r##"background="#f8f6fc""##, r##"background="{md.sys.color.surface}""##)
            .replace(r##"fill="#b0bff4""##, r##"fill="{md.sys.color.primary}""##)
            .replace(
                r##"color="#2a3a6a""##,
                r##"color={[{ at: 0, value: "#000000" }, { at: 1, value: "{md.sys.color.on-surface}" }]}"##,
            );
        let mut comp = compile(&src).comp.unwrap();
        let shown = |c: &Comp| format!("{:?}", c.frame(2.0));
        assert_eq!(comp.frame(0.0).ground.as_deref(), Some("#faf8fe"));
        let light = shown(&comp);
        assert!(
            light.contains("#4e5e8c") && light.contains("rgba(48, 50, 59, 1)"),
            "{light}"
        );
        // a host flips the theme with no compiling again
        comp.theme = Theme::Dark;
        assert_eq!(comp.frame(0.0).ground.as_deref(), Some("#0d0e12"));
        let dark = shown(&comp);
        assert!(
            dark.contains("#bac5ee") && dark.contains("rgba(228, 228, 240, 1)"),
            "{dark}"
        );
        // the composition picks its theme and scheme
        let src = src.replace(
            "duration={4}",
            r#"duration={4} theme="dark" seed="forest-green" variant="vibrant""#,
        );
        let comp = compile(&src).comp.unwrap();
        assert_eq!(comp.theme, Theme::Dark);
        assert_eq!(
            comp.scheme,
            Scheme {
                seed: 1,
                variant: 1
            }
        );
    }

    #[test]
    fn a_wrong_token_or_theme_says_what_to_write() {
        let src = FILM.replace(r##"fill="#b0bff4""##, r##"fill="{md.sys.color.primry}""##);
        let out = compile(&src);
        let d = out
            .diagnostics
            .iter()
            .find(|d| d.code == "unknown-token")
            .expect("unknown-token");
        assert_eq!(
            d.suggestion.as_deref(),
            Some(r#"did you mean "{md.sys.color.primary}"?"#)
        );
        let src = FILM.replace("duration={4}", r#"duration={4} theme="night" seed="teal""#);
        let codes: Vec<_> = compile(&src).diagnostics.iter().map(|d| d.code).collect();
        assert_eq!(codes, ["bad-value", "bad-value"]);
    }

    #[test]
    fn an_expression_reads_its_keys_loops_and_eases() {
        let with = |x: &str| FILM.replace("x={960}", &format!("x={{{x}}}"));
        let card = |src: &str| {
            let out = compile(src);
            assert!(
                out.diagnostics
                    .iter()
                    .all(|d| d.severity != Severity::Error),
                "{:?}",
                out.diagnostics
            );
            let comp = out.comp.unwrap();
            comp.nodes.into_iter().find(|n| n.id == "card").unwrap()
        };
        let keys = "keys: [{ at: 0, value: 0 }, { at: 1, value: 100 }]";
        // keyframes under an expression: `value` is what they give, and they stay draggable
        let src = with(&format!("{{ {keys}, expr: (value, t) => value + 10 }}"));
        assert_eq!(card(&src).num("x", 0.5, 0.0), 60.0);
        let moved = write_back(&src, "card/x/keys/1/value", 200.0).unwrap();
        assert!(moved.contains("{ at: 1, value: 200 }"), "{moved}");
        assert_eq!(card(&moved).num("x", 0.5, 0.0), 110.0);
        // loops past the last key, and before the first
        let n = card(&with(&format!(
            "{{ {keys}, expr: (value, t) => loopOut(\"cycle\") }}"
        )));
        assert!((n.num("x", 1.5, 0.0) - 50.0).abs() < 1e-9);
        let n = card(&with(&format!(
            "{{ {keys}, expr: (value, t) => loopOut(\"pingpong\", 1) }}"
        )));
        assert!((n.num("x", 1.25, 0.0) - 75.0).abs() < 1e-9);
        let n = card(&with(&format!(
            "{{ {keys}, expr: (value, t) => loopIn(\"continue\") }}"
        )));
        assert!((n.num("x", -1.0, 0.0) + 100.0).abs() < 1e-6);
        // the keys at another time: a trail half a second behind
        let n = card(&with(&format!(
            "{{ {keys}, expr: (value, t) => value - valueAt(t - 0.5) }}"
        )));
        assert!((n.num("x", 0.75, 0.0) - 50.0).abs() < 1e-9);
        // a curve by name over a progress
        let n = card(&with("t => 100 * ease(\"out(4)\", clamp(t, 0, 1))"));
        assert!((n.num("x", 0.5, 0.0) - 93.75).abs() < 1e-9);
        let n = card(&with(
            "t => ease(\"{md.sys.motion.spring.expressive.spatial.fast}\", t)",
        ));
        assert_eq!(n.num("x", 2.0, 0.0), 1.0);
        // its clip's start and duration: the composition's, or the group's it is in
        assert_eq!(card(&with("t => duration - t")).num("x", 1.0, 0.0), 3.0);
        let src = FILM
            .replace(
                r#"<Part id="titles" x={1080} y={500}>"#,
                r#"<Part id="titles" x={1080} y={500} start={1} duration={2}>"#,
            )
            .replace(r#"size={64}"#, r#"size={t => duration * 10 + start}"#);
        let comp = compile(&src).comp.unwrap();
        let titles = comp.nodes.iter().find(|n| n.id == "titles").unwrap();
        assert_eq!(titles.children[0].num("size", 0.0, 0.0), 21.0);
    }

    #[test]
    fn an_expression_says_what_it_cannot_read() {
        let with = |x: &str| FILM.replace("x={960}", &format!("x={{{x}}}"));
        let wrong = |src: &str| -> Vec<(&'static str, Option<String>)> {
            compile(src)
                .diagnostics
                .into_iter()
                .filter(|d| d.severity == Severity::Error)
                .map(|d| (d.code, d.suggestion))
                .collect()
        };
        let d = wrong(&with("t => loopOut(\"cycle\")"));
        assert_eq!(d[0].0, "bad-expression");
        assert!(d[0].1.as_deref().unwrap().contains("keys:"), "{d:?}");
        let keys = "keys: [{ at: 0, value: 0 }, { at: 1, value: 100 }]";
        let d = wrong(&with(&format!(
            "{{ {keys}, expr: (value, t) => loopOut(\"pingpng\") }}"
        )));
        assert_eq!(
            d,
            [("bad-expression", Some("did you mean \"pingpong\"?".into()))]
        );
        let d = wrong(&with("t => ease(\"wobble\", t)"));
        assert_eq!(d[0].0, "bad-expression");
        // under keys, `value` comes first
        let d = wrong(&with(&format!("{{ {keys}, expr: t => t }}")));
        assert_eq!(d[0].0, "bad-expression");
        // `value` means nothing without keys
        let d = wrong(&with("t => value"));
        assert_eq!(d[0].0, "bad-expression");
    }

    #[test]
    fn a_2997_film_counts_its_frames_exactly() {
        let src = FILM.replace("fps={30} duration={4}", "fps={29.97} duration={60.06}");
        let comp = compile(&src).comp.unwrap();
        assert_eq!(comp.rate, Rate::new(30000, 1001));
        assert_eq!(comp.frames(), 1800, "60.06 s at 30000/1001");
        assert_eq!(comp.time_of(1798), 1798.0 * 1001.0 / 30000.0);
        // summing a frame's length in f64 lands a hair off its start; it is still that frame
        let mut t = 0.0;
        for _ in 0..1798 {
            t += 1001.0 / 30000.0;
        }
        assert_eq!(on_frame(comp.rate, t), comp.time_of(1798));
        assert_eq!(
            on_frame(comp.rate, comp.time_of(1798) + 0.01),
            comp.time_of(1798)
        );
        assert_eq!(on_frame(Rate::new(24, 1), 0.5), 0.5);
    }

    #[test]
    fn springs_settle_and_overshoot() {
        let spring = |t: f64, bounce: f64, duration: f64| {
            sample(
                &[
                    Key::new(0.0, 0.0, Ease::Linear),
                    Key::new(0.0, 1.0, Ease::felt(bounce, duration)),
                ],
                t,
            )
        };
        assert_eq!(spring(0.0, 0.3, 0.8), 0.0);
        assert!((spring(10.0, 0.3, 0.8) - 1.0).abs() < 1e-6);
        assert!((0..60).any(|i| spring(i as f64 * 0.05, 0.3, 0.8) > 1.0));
        assert!((0..100).all(|i| spring(i as f64 * 0.05, 0.0, 0.8) <= 1.0 + 1e-12));
    }

    #[test]
    fn a_value_can_be_an_expression_of_t() {
        let src = FILM.replace(
            "x={700}",
            "x={t => 700 + 40 * Math.sin(t * PI)} rotate={t => clamp(t * 90, 0, 45)}",
        );
        let out = compile(&src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let e = out.editable.iter().find(|e| e.path == "star/x").unwrap();
        assert!(e.computed);
        let src = &testing::files(&src)["main.tsx"];
        assert!(src[e.start as usize..e.end as usize].starts_with("t =>"));
        let star = &out.comp.unwrap().nodes[1];
        assert!((star.num("x", 0.5, 0.0) - 740.0).abs() < 1e-9);
        assert_eq!(star.num("rotate", 1.0, 0.0), 45.0);
        let p = Program::new(&Expr::Bin(
            Op::Mul,
            Box::new(Expr::Num(2.0)),
            Box::new(Expr::Num(std::f64::consts::PI)),
        ));
        assert!(!p.uses_t && p.code.len() == 1);
    }

    #[test]
    fn a_value_can_choose_by_a_condition() {
        let src = FILM.replace(
            "x={700}",
            "x={t => t < 1 ? 10 : t >= 2 && t < 3 ? 30 : !(t > 4) || t === 5 ? 20 : 40}",
        );
        let out = compile(&src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let star = &out.comp.unwrap().nodes[1];
        let at = |t: f64| star.num("x", t, 0.0);
        assert_eq!(
            [at(0.5), at(1.5), at(2.5), at(4.5), at(5.0)],
            [10.0, 20.0, 30.0, 40.0, 20.0]
        );
        // a condition known when compiled leaves only its branch
        let p = Program::new(&Expr::Cond(
            Box::new(Expr::Bin(
                Op::Lt,
                Box::new(Expr::Num(1.0)),
                Box::new(Expr::Num(2.0)),
            )),
            Box::new(Expr::Num(7.0)),
            Box::new(Expr::T),
        ));
        assert!(!p.uses_t && p.run(3.0, 0.0) == 7.0);
    }

    #[test]
    fn a_value_can_read_a_number_token() {
        let src = FILM.replace(
            "x={700}",
            "x={t => token(\"shape.corner.large\") + t * token(\"{md.sys.motion.duration.short-2}\")}",
        );
        let out = compile(&src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        assert_eq!(out.comp.unwrap().nodes[1].num("x", 10.0, 0.0), 17.0);
        let said = |x: &str| {
            let out = compile(&FILM.replace("x={700}", x));
            let d = &out.diagnostics[0];
            (d.message.clone(), d.suggestion.clone())
        };
        let (m, _) = said("x={t => token(\"color.primary\")}");
        assert!(
            m.contains("is a colour") && m.contains("{md.sys.color.primary}"),
            "{m}"
        );
        let (_, sug) = said("x={t => token(\"shape.corner.larg\")}");
        assert_eq!(sug.as_deref(), Some("did you mean `shape.corner.large`?"));
        let (m, _) = said("x={t => token(name)}");
        assert!(m.contains("one token's name in quotes"), "{m}");
    }

    #[test]
    fn expressions_say_what_they_may_use() {
        let src = FILM.replace("x={700}", "x={t => sn(t) + time}");
        let out = compile(&src);
        let got: Vec<_> = out
            .diagnostics
            .iter()
            .map(|d| (d.code, d.suggestion.clone()))
            .collect();
        assert!(
            got.contains(&("bad-expression", Some("did you mean `sin`?".into()))),
            "{got:?}"
        );
        assert!(
            got.contains(&("bad-expression", None)) || got.len() == 2,
            "{got:?}"
        );
        let src = FILM.replace("fill=\"#6b4f8a\"", "fill={t => t}");
        assert_eq!(compile(&src).diagnostics[0].code, "not-literal");
    }

    #[test]
    fn stdlib_paths_are_cached_by_their_parameters() {
        let src = r##"export default (
  <Composition id="c" width={200} height={200}>
    <Star id="a" x={50} points={5} radius={20} inner={0.4} fill="#000" />
    <Star id="b" x={150} points={5} radius={20} inner={0.4} fill="#000" />
    <Polygon id="p" sides={6} radius={20} rotate={t => t * 90} fill="#000" />
    <Rect id="r" w={40} h={20} radius={[{ at: 0, value: 0 }, { at: 1, value: 10 }]} stroke="#000" />
  </Composition>
);"##;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        comp.frame(0.0);
        assert_eq!(comp.paths.len(), 3, "two equal stars share one path");
        comp.frame(0.5);
        assert_eq!(
            comp.paths.len(),
            4,
            "rotating does not rebuild; a new radius does"
        );
        let f = comp.frame(0.0);
        let Item::Geometry { path, .. } = &f.items[0] else {
            panic!()
        };
        assert_eq!(path.elements().len(), 11);
    }

    #[test]
    fn an_outline_moves_its_anchors_from_key_to_key() {
        let src = r##"export default (
  <Composition id="t" width={400} height={400} fps={10} duration={3}>
    <Path id="p" d={[{ at: 0, value: "M0 0 L100 0 L100 100 Z" }, { at: 2, value: "M0 0 Q150 50 100 200 L0 100 Z", ease: "smooth" }]} fill="#000" />
  </Composition>
);"##;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let at = |t: f64| {
            let f = comp.frame(t);
            let Item::Geometry { path, .. } = &f.items[0] else {
                panic!("{:?}", f.items)
            };
            path.clone()
        };
        // on a key, the outline as written: its line stays a line
        assert_eq!(
            *at(0.0),
            BezPath::from_svg("M0 0 L100 0 L100 100 Z").unwrap()
        );
        assert_eq!(
            *at(2.5),
            BezPath::from_svg("M0 0 Q150 50 100 200 L0 100 Z").unwrap()
        );
        // halfway in time is halfway on a smooth ease: each anchor halfway between its places in the two keys,
        // (100, 0) → (100, 200) and (100, 100) → (0, 100)
        use kurbo::ParamCurve;
        let mid = at(1.0);
        let ends: Vec<_> = mid.segments().map(|s| s.end()).collect();
        assert_eq!(ends[0], kurbo::Point::new(100.0, 100.0));
        assert_eq!(ends[1], kurbo::Point::new(50.0, 100.0));
        // the frames between share nothing with each other, and the keys are drawn from their own paths
        assert_eq!(comp.paths.len(), 1);
    }

    #[test]
    fn outline_keys_count_from_the_paths_own_start() {
        let src = r##"export default (
  <Composition id="t" width={128} height={128} fps={8} duration={4}>
    <Path id="p" start={0} fill="#fff" d={[
      { at: 0, value: "M0 0 L120 0 L120 120 Z" },
      { at: 0.5, value: "M0 0 L60 0 L60 60 Z" },
      { at: 1, value: "M0 0 L0 0 L0 0 Z" }
    ]} />
  </Composition>
);"##;
        let animation = |source: &str, id: &str| {
            let out = compile(source);
            assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
            let comp = out.comp.unwrap();
            let props = crate::summary::props(&comp, id, 0.0).unwrap();
            let d = props.iter().find(|p| p.name == "d").unwrap();
            assert_eq!(
                d.stops.iter().map(|k| k.0).collect::<Vec<_>>(),
                [0., 0.5, 1.]
            );
            move |frame: u32| {
                comp.frame(f64::from(frame) / comp.fps)
                    .items
                    .into_iter()
                    .find_map(|item| match item {
                        Item::Geometry { path, .. } => Some(path),
                        _ => None,
                    })
                    .unwrap()
            }
        };
        let reference = animation(src, "p");
        let delayed = animation(&src.replace("start={0}", "start={2}"), "p");
        let nested = animation(
            &src.replace("start={0}", "start={1}")
                .replace("<Path", r#"<Part id="g" start={1}><Path"#)
                .replace("/>", "/></Part>"),
            "g/p",
        );
        assert_ne!(reference(0), reference(8));
        for i in 0..=8 {
            assert_eq!(delayed(16 + i), reference(i), "path frame {i}");
            assert_eq!(nested(16 + i), reference(i), "nested frame {i}");
        }
    }

    #[test]
    fn outline_keys_of_other_anchors_are_refused_toward_morph() {
        let src = r##"export default (
  <Composition id="t" width={400} height={400} fps={10} duration={3}>
    <Path id="p" d={[{ at: 0, value: "M0 0 L100 0 L100 100 Z" }, { at: 1, value: "M0 0 L100 0 L100 100 L0 100 Z" }]} fill="#000" />
  </Composition>
);"##;
        let out = compile(src);
        let d = out
            .diagnostics
            .iter()
            .find(|d| d.code == "outline-keys")
            .expect("refused");
        assert!(d.message.contains("3 anchors, closed"), "{}", d.message);
        assert!(d.message.contains("4 anchors, closed"), "{}", d.message);
        assert!(d.suggestion.as_deref().unwrap_or("").contains("<Morph>"));
    }

    #[test]
    fn trim_keeps_the_fraction_of_the_length() {
        use kurbo::{ParamCurveArclen, Shape as _};
        let len = |p: &BezPath| p.segments().map(|s| s.arclen(1e-6)).sum::<f64>();
        let ring = kurbo::Circle::new((0.0, 0.0), 10.0).to_path(1e-3);
        let part = trim(&ring, 0.25, 0.75);
        assert!((len(&part) / len(&ring) - 0.5).abs() < 1e-3);
        assert!(trim(&ring, 0.5, 0.5).is_empty());
    }

    #[test]
    fn an_emitter_gives_birth_on_a_path_s_area_or_edge() {
        let src = std::fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../fixture/source/text-paths.tsx"
        ))
        .unwrap();
        let out = compile(&src);
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        fn find<'a>(ns: &'a [Node], id: &str) -> Option<&'a Node> {
            ns.iter().find_map(|n| {
                if n.id == id {
                    Some(n)
                } else {
                    find(&n.children, id)
                }
            })
        }
        let paths = PathCache::default();
        for (emitter, word, edge) in [
            ("dust-from", "dust-word", false),
            ("gather-from", "gather-word", true),
        ] {
            let e = find(&comp.nodes, emitter).unwrap();
            let shape = find(&comp.nodes, word).unwrap();
            let at = At {
                t: 0.5,
                ..At::default()
            };
            let (path, _, m) = shape.placed_geometry(at, &paths);
            let births = Flat::new(&(m * (*path).clone()));
            let living = particles(e, at, &paths);
            assert!(living.len() > 500, "{}", living.len());
            for p in &living {
                let b = kurbo::Point::new(p.born[0], p.born[1]);
                if edge {
                    let near = births
                        .lines
                        .iter()
                        .any(|l| kurbo::ParamCurveNearest::nearest(l, b, 1e-6).distance_sq < 1e-6);
                    assert!(near, "{p:?} is not on the edge");
                } else {
                    assert_ne!(births.winding(b), 0, "{p:?} is not inside");
                }
            }
            // born where it was, however the playhead got there
            assert_eq!(living[100], particles(e, at, &PathCache::default())[100]);
        }
        // a copy reads where its particle was born as p.x
        let fills: std::collections::HashSet<String> = comp
            .frame(0.5)
            .items
            .iter()
            .filter_map(|i| match i {
                Item::Geometry { fill, .. } | Item::Path { fill, .. } => fill.clone(),
                _ => None,
            })
            .collect();
        assert!(fills.len() > 20, "{fills:?}");
    }

    #[test]
    fn a_text_runs_along_a_path_and_its_units_follow_it() {
        let src = std::fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../fixture/source/text-on-path.tsx"
        ))
        .unwrap();
        let out = compile(&src);
        assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let items = comp.frame(1.0).items;
        // the ring's text carries the ring, where its layer places it
        let ring = items
            .iter()
            .find_map(|i| match i {
                Item::Text {
                    text,
                    path: Some(p),
                    ..
                } if text.starts_with("AROUND") => Some(p.clone()),
                _ => None,
            })
            .expect("the ring's text and its path");
        let b = kurbo::Shape::bounding_box(&*ring);
        assert!(
            (b.center().x - 330.0).abs() < 1.0 && (b.width() - 420.0).abs() < 1.0,
            "{b:?}"
        );
        // each character of the arc's units is turned to the arc and sits on it
        let turns: Vec<[f64; 6]> = items
            .iter()
            .filter_map(|i| match i {
                Item::Push { matrix, .. } if matrix[1].abs() > 1e-3 => Some(*matrix),
                _ => None,
            })
            .collect();
        assert_eq!(turns.len(), "onebyone".len(), "{turns:?}");
        let arc = Flat::new(&BezPath::from_svg("M 700 600 Q 930 380 1160 600").unwrap());
        for m in &turns {
            let near = arc
                .lines
                .iter()
                .map(|l| {
                    kurbo::ParamCurveNearest::nearest(l, kurbo::Point::new(m[4], m[5]), 1e-6)
                        .distance_sq
                        .sqrt()
                })
                .fold(f64::MAX, f64::min);
            assert!(near < 0.5 * 56.0, "{m:?} is {near} from the arc");
        }
        // the first is turned up the arc's rising side, the last down its falling side
        assert!(
            turns[0][1] < 0.0 && turns[turns.len() - 1][1] > 0.0,
            "{turns:?}"
        );
        // an open path has nothing past its ends; a closed one goes round
        assert!(arc.at_length(-1.0).is_none() && arc.at_length(arc.length() + 1.0).is_none());
        let circle = Flat::new(&kurbo::Shape::to_path(
            &kurbo::Circle::new((0.0, 0.0), 10.0),
            1e-3,
        ));
        assert!(
            circle.at_length(-1.0).is_some() && circle.at_length(circle.length() * 3.5).is_some()
        );
    }

    #[test]
    fn trim_by_wraps_its_offset_and_trims_each_subpath_at_once() {
        use kurbo::{ParamCurveArclen, Shape as _};
        let len = |p: &BezPath| p.segments().map(|s| s.arclen(1e-6)).sum::<f64>();
        let ring = kurbo::Circle::new((0.0, 0.0), 10.0).to_path(1e-3);
        // 0.8..1.2 is 0.8..1 and 0..0.2: two pieces, 40% of the length
        let wrapped = trim_by(&ring, 0.0, 0.4, 0.8, false, false);
        assert!((len(&wrapped) / len(&ring) - 0.4).abs() < 1e-3);
        assert_eq!(
            wrapped
                .elements()
                .iter()
                .filter(|e| matches!(e, kurbo::PathEl::MoveTo(_)))
                .count(),
            2
        );
        // a small ring and a big one: along the length the half ends inside the big one; each takes half of both
        let mut two = kurbo::Circle::new((0.0, 0.0), 1.0).to_path(1e-3);
        two.extend(kurbo::Circle::new((50.0, 0.0), 10.0).to_path(1e-3));
        let along = trim_by(&two, 0.0, 0.5, 0.0, false, false);
        let each = trim_by(&two, 0.0, 0.5, 0.0, true, false);
        assert!((len(&along) / len(&two) - 0.5).abs() < 1e-3);
        assert!((len(&each) / len(&two) - 0.5).abs() < 1e-3);
        let starts = |p: &BezPath| {
            p.elements()
                .iter()
                .filter(|e| matches!(e, kurbo::PathEl::MoveTo(_)))
                .count()
        };
        assert_eq!((starts(&along), starts(&each)), (2, 2));
        let small = |p: &BezPath| {
            p.segments()
                .filter(|s| s.bounding_box().max_x() < 2.0)
                .map(|s| s.arclen(1e-6))
                .sum::<f64>()
        };
        assert!(
            (small(&along) - len(&kurbo::Circle::new((0.0, 0.0), 1.0).to_path(1e-3))).abs() < 1e-3
        );
        assert!(
            (small(&each) * 2.0 - len(&kurbo::Circle::new((0.0, 0.0), 1.0).to_path(1e-3))).abs()
                < 1e-3
        );
    }

    #[test]
    fn a_text_outline_is_a_path_that_trims_and_combines() {
        let out = compile(
            r##"export default (
  <Composition id="t" width={400} height={400}>
    <Subtract id="cut" fill="#fff">
      <Outline id="o"><Text id="w" text="AB" x={200} y={200} size={40} /></Outline>
      <Rect id="r" x={200} y={200} w={400} h={4} />
    </Subtract>
    <Trim id="tr" end={0.5} each={true} stroke="#fff" strokeWidth={2}>
      <Outline id="o2"><Text id="w2" text="AB" x={200} y={300} size={40} /></Outline>
    </Trim>
  </Composition>
);"##,
        );
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let items = out.comp.unwrap().frame(0.0).items;
        let paths: Vec<_> = items
            .iter()
            .filter_map(|i| match i {
                Item::Geometry { path, .. } => Some(kurbo::Shape::bounding_box(&**path)),
                _ => None,
            })
            .collect();
        assert_eq!(paths.len(), 2, "{items:#?}");
        // the text's glyphs sit where it is drawn: about its centre
        assert!(
            (paths[0].center().x - 200.0).abs() < 10.0
                && (paths[0].center().y - 200.0).abs() < 10.0,
            "{:?}",
            paths[0]
        );
        assert!((paths[1].center().y - 300.0).abs() < 25.0, "{:?}", paths[1]);
        let bad = compile(
            r##"export default (
  <Composition id="t" width={400} height={400}>
    <Outline id="o"><Rect id="r" w={4} h={4} /></Outline>
  </Composition>
);"##,
        );
        assert!(bad.errors() > 0, "{:#?}", bad.diagnostics);
    }

    #[test]
    fn repeat_draws_copies_that_share_one_path() {
        let src = r##"export default (
  <Composition id="c" width={400} height={400}>
    <Repeat id="field" x={200} y={200} count={12} columns={4} gap={80}>
      <Star id="s" points={5} radius={20} inner={0.4} rotate={(t, i) => i * 30 + t * 90}
        y={(t, i) => 10 * sin(t + i)} opacity={(t, i) => 0.4 + 0.6 * rand(i)} fill="#000" />
    </Repeat>
  </Composition>
);"##;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let f = comp.frame(0.5);
        let stars: Vec<_> = f
            .items
            .iter()
            .filter_map(|it| match it {
                Item::Geometry { place, path, .. } => Some((place, path)),
                _ => None,
            })
            .collect();
        assert_eq!(stars.len(), 12);
        assert_eq!(comp.paths.len(), 1);
        assert_eq!(stars[0].0.x, -120.0);
        assert_eq!(stars[5].0.rotate, 5.0 * 30.0 + 45.0);
        assert!(Arc::ptr_eq(stars[0].1, stars[11].1));
        assert_ne!(stars[1].0.opacity, stars[2].0.opacity);
    }

    #[test]
    fn groups_are_containers_with_time_blend_and_mask() {
        let src = r##"export default (
  <Composition id="c" width={200} height={200}>
    <Part id="late" start={1} duration={2} speed={2} offset={0.5} blend="screen">
      <Rect id="bar" w={t => t * 10} h={10} fill="#000" />
    </Part>
    <Part id="masked" mask="luma">
      <Ellipse id="hole" w={50} h={50} fill="#fff" />
      <Rect id="under" w={100} h={100} fill="#f00" />
    </Part>
  </Composition>
);"##;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        // before its start, only the masked group draws: push, mask, end, content, pop
        let f = comp.frame(0.5);
        let kinds: Vec<_> = f
            .items
            .iter()
            .map(|i| match i {
                Item::Push { mask, blend, .. } => format!("push {mask:?} {blend:?}"),
                Item::MaskEnd => "end".into(),
                Item::Backdrop => "backdrop".into(),
                Item::Ground => "ground".into(),
                Item::Pop => "pop".into(),
                _ => "draw".into(),
            })
            .collect();
        assert_eq!(
            kinds,
            ["push Some(Luma) Normal", "draw", "end", "draw", "pop"]
        );
        // at 1.5 s the late group is half a second in, at double speed, from 0.5: its children see 1.5
        let f = comp.frame(1.5);
        // (a plain rectangle, so drawn by its distance field)
        let Item::Box { w, .. } = &f.items[1] else {
            panic!("{:?}", f.items[1])
        };
        assert!((w - 15.0).abs() < 1e-6, "{w}");
        assert!(comp.frame(3.0).items.len() == 5);
    }

    #[test]
    fn a_row_hugs_its_children_and_collapses_gaps() {
        let src = r##"export default (
  <Composition id="c" width={400} height={200}>
    <Row id="r" x={200} y={100} gap={10} padding={5} fill="#eee">
      <Rect id="a" w={100} h={40} fill="#000" />
      <Rect id="b" w={50} h={20} fill="#000" />
      <Rect id="z" w={4} h={20} fill="#000" />
    </Row>
  </Composition>
);"##;
        let comp = compile(src).comp.unwrap();
        let f = comp.frame(0.0);
        let boxes: Vec<(f64, f64, f64)> = f
            .items
            .iter()
            .filter_map(|i| match i {
                Item::Box { place, w, .. } => Some((place.x, place.y, *w)),
                _ => None,
            })
            .collect();
        // hug: 100 + 10 + 50 + 4·(4/10) gap + 4 + 2·5 padding; the gap before a 4 px child shrinks to 4
        let w = 100.0 + 10.0 + 50.0 + 4.0 + 4.0 + 10.0;
        assert!((boxes[0].2 - w).abs() < 1e-9, "{boxes:?}");
        assert!((boxes[1].0 - (5.0 + 50.0)).abs() < 1e-9, "{boxes:?}");
        assert!(
            (boxes[2].0 - (5.0 + 110.0 + 25.0)).abs() < 1e-9,
            "{boxes:?}"
        );
        // placed in the row's box from (0, 0)
        assert_eq!(boxes[1].1, 25.0);
    }

    #[test]
    fn a_fixed_element_is_not_moved_by_a_flat_camera() {
        let src = r##"export default (
  <Composition id="c" width={400} height={200}>
    <Camera id="cam" x={50} y={-30} zoom={2} roll={20} />
    <Rect id="r" fixed x={200} y={100} w={400} h={200} fill="#000" />
  </Composition>
);"##;
        let f = compile(src).comp.unwrap().frame(0.0);
        // every matrix pushed before the box, multiplied out, leaves it where it is
        let mut m = kurbo::Affine::IDENTITY;
        for i in &f.items {
            match i {
                Item::Push { matrix, .. } => m *= kurbo::Affine::new(*matrix),
                Item::Box { .. } => break,
                _ => {}
            }
        }
        for (k, v) in m.as_coeffs().iter().zip([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]) {
            assert!((k - v).abs() < 1e-9, "{m:?}");
        }
    }

    #[test]
    fn the_last_camera_filming_at_a_time_is_the_one_used() {
        let src = r##"export default (
  <Composition id="c" width={400} height={200} fps={30} duration={10}>
    <Camera id="wide" />
    <Camera id="close" duration={5} zoom={2} />
    <Rect id="r" x={200} y={100} w={40} h={40} fill="#000" />
  </Composition>
);"##;
        let comp = compile(src).comp.unwrap();
        let scale = |t: f64| {
            let mut m = kurbo::Affine::IDENTITY;
            for i in &comp.frame(t).items {
                match i {
                    Item::Push { matrix, .. } => m *= kurbo::Affine::new(*matrix),
                    Item::Box { .. } => break,
                    _ => {}
                }
            }
            m.as_coeffs()[0]
        };
        assert_eq!(
            [scale(1.0), scale(4.9), scale(5.0), scale(9.0)],
            [2.0, 2.0, 1.0, 1.0]
        );
    }

    #[test]
    fn a_cut_between_cameras_does_not_smear_the_first_frame() {
        // the shutter of the camera filming from 5 s opens on that camera, not on the one moving fast before it
        let shot = |before: &str| {
            let src = format!(
                r##"export default (
  <Composition id="c" width={{400}} height={{200}} fps={{30}} duration={{10}}>
    {before}
    <Camera id="b" start={{5}} x={{200}} y={{100}} lens={{800}} shutter={{180}} />
    <Rect id="r" x={{200}} y={{100}} w={{40}} h={{40}} fill="#000" />
  </Composition>
);"##
            );
            format!("{:?}", compile(&src).comp.unwrap().frame(5.0).items)
        };
        let after_a_move =
            shot(r#"<Camera id="a" duration={5} x={t => t * 2000} y={100} lens={800} />"#);
        assert_eq!(after_a_move, shot(""));
    }

    #[test]
    fn a_layer_follows_its_parent_and_a_camera_its_rig() {
        let src = r##"export default (
  <Composition id="c" width={720} height={400} fps={30} duration={4}>
    <Null id="rig" x={100} y={50} rotate={t => t * 90} />
    <Null id="arm" parent="rig" x={10} scale={2} />
    <Rect id="r" parent="arm" x={5} y={0} w={10} h={10} rotate={10} fill="#000" />
  </Composition>
);"##;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let place = |t: f64| {
            let f = comp.frame(t);
            let (Some(Item::Box { place, .. }), 1) = (f.items.first(), f.items.len()) else {
                panic!("{:?}", f.items)
            };
            place.clone()
        };
        let p = place(0.0);
        assert_eq!((p.x, p.y, p.rotate, p.scale), (120.0, 50.0, 10.0, 2.0));
        // a quarter turn of the rig swings the arm and the box round it
        let p = place(1.0);
        assert!(
            (p.x - 100.0).abs() < 1e-9 && (p.y - 70.0).abs() < 1e-9 && p.rotate == 100.0,
            "{p:?}"
        );
    }

    #[test]
    fn scale_z_stretches_the_depth_of_what_follows_a_layer_or_is_in_a_group_seen_through() {
        let frame = compile_items;
        let nearer =
            frame(r##"<Rect id="r" x={400} y={200} z={200} w={10} h={10} fill="#000" />"##);
        assert_ne!(
            nearer,
            frame(r##"<Rect id="r" x={400} y={200} z={100} w={10} h={10} fill="#000" />"##)
        );
        // through a null it follows: its z times the null's scaleZ
        assert_eq!(
            frame(
                r##"<Null id="rig" scaleZ={2} />
    <Rect id="r" parent="rig" x={400} y={200} z={100} w={10} h={10} fill="#000" />"##
            ),
            nearer
        );
        // in a group with no place of its own (scaleZ alone leaves it seen through by the camera)
        let grouped = compile_items(
            r##"<Part id="g" scaleZ={2}>
      <Rect id="r" x={400} y={200} z={100} w={10} h={10} fill="#000" />
    </Part>"##,
        );
        let alone = compile_items(
            r##"<Part id="g">
      <Rect id="r" x={400} y={200} z={200} w={10} h={10} fill="#000" />
    </Part>"##,
        );
        assert_eq!(grouped, alone);
        // a flat layer looks the same
        assert_eq!(
            frame(
                r##"<Rect id="r" x={400} y={200} z={100} scaleZ={3} w={10} h={10} fill="#000" />"##
            ),
            frame(r##"<Rect id="r" x={400} y={200} z={100} w={10} h={10} fill="#000" />"##)
        );
    }

    /// The items a camera at the centre, 800 px lens, draws of `body` at 0 s.
    fn compile_items(body: &str) -> String {
        let src = format!(
            r##"export default (
  <Composition id="c" width={{720}} height={{400}} fps={{30}} duration={{1}}>
    <Camera id="cam" x={{360}} y={{200}} lens={{800}} />
    {body}
  </Composition>
);"##
        );
        let out = compile(&src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        format!("{:?}", out.comp.unwrap().frame(0.0).items)
    }

    #[test]
    fn a_page_reads_its_scale_z_as_a_parameter() {
        let params = |attrs: &str| {
            let src = format!(
                r##"export default (
  <Composition id="c" width={{400}} height={{400}} fps={{30}} duration={{1}}>
    <Html id="p" src="scene.html" w={{100}} h={{100}} {attrs} />
  </Composition>
);"##
            );
            let comp = compile(&src).comp.unwrap();
            match comp
                .frame(0.0)
                .items
                .into_iter()
                .find(|i| matches!(i, Item::Outside { .. }))
            {
                Some(Item::Outside { params, .. }) => params,
                other => panic!("{other:?}"),
            }
        };
        assert_eq!(params(""), vec![]);
        assert_eq!(
            params("scaleZ={2.5}"),
            vec![("scaleZ".to_owned(), crate::outside::ParamValue::Number(2.5))]
        );
        // a parameter of its own of that name wins
        assert_eq!(
            params("scaleZ={2} param:scaleZ={7}"),
            vec![("scaleZ".to_owned(), crate::outside::ParamValue::Number(7.0))]
        );
    }

    #[test]
    fn a_camera_on_a_rig_orbits_with_it_and_reads_its_lens_in_mm() {
        let src = r##"export default (
  <Composition id="c" width={720} height={400} fps={30} duration={4}>
    <Null id="rig" x={360} y={200} />
    <Camera id="cam" parent="rig" lens="50mm" aperture={10} focusDistance={1000} />
    <Rect id="near" z={0} w={10} h={10} fill="#000" />
  </Composition>
);"##;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let at = At {
            fps: 30.0,
            size: [720.0, 400.0],
            ..0.0.into()
        };
        let cam = super::camera(&comp.nodes[1], &comp.nodes, at);
        assert_eq!((cam.x, cam.y, cam.lens), (360.0, 200.0, 1000.0));
        // 50 mm on 36 mm film over 720 px is 1000 px; in focus 1000 px from the eye is the plane at z 0
        assert_eq!(cam.focus, 0.0);
        assert_eq!(cam.lens_blur(0.0), 0.0);
    }

    #[test]
    fn a_parent_turns_the_eye_and_the_view_after_scaling_the_local_depth() {
        let out = compile(
            r##"export default (
  <Composition id="c" width={720} height={400} fps={30} duration={4}>
    <Null id="pivot" x={360} y={200} rotateY={t => t * 90} scaleZ={2} />
    <Camera id="cam" parent="pivot" z={300} lens={600} />
    <Rect id="child" parent="pivot" x={40} z={15} w={40} h={40} fill="#abc" />
  </Composition>
);"##,
        );
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        for t in [1., 0., 0.5, 1.] {
            let at = At {
                fps: 30.,
                size: [720., 400.],
                ..t.into()
            };
            let (eye, axes) = super::pose(&comp.nodes[1], &comp.nodes, at);
            let (s, c) = (t * std::f64::consts::FRAC_PI_2).sin_cos();
            let child = comp.nodes[2].world(at);
            for (got, want) in [
                (eye, [360. + 600. * s, 200., 600. * c]),
                (axes[2], [-s, 0., -c]),
                (child, [360. + 40. * c + 30. * s, 200., 30. * c - 40. * s]),
            ] {
                assert!(
                    got.iter().zip(want).all(|(a, b)| (a - b).abs() < 1e-8),
                    "{got:?} vs {want:?}"
                );
            }
        }
    }

    #[test]
    fn a_parent_must_be_a_sibling_and_never_round() {
        let codes = |body: &str| {
            let src = format!(
                "export default (\n  <Composition id=\"c\" width={{400}} height={{400}}>\n{body}\n  </Composition>\n);"
            );
            compile(&src)
                .diagnostics
                .into_iter()
                .map(|d| (d.code, d.message, d.suggestion))
                .collect::<Vec<_>>()
        };
        let got =
            codes(r##"<Null id="rig" /><Rect id="r" parent="rgi" w={1} h={1} fill="#000" />"##);
        assert_eq!(got[0].0, "unknown-parent");
        assert_eq!(got[0].2.as_deref(), Some("did you mean \"rig\"?"));
        let got = codes(
            r##"<Null id="a" parent="c" /><Null id="b" parent="a" /><Null id="c" parent="b" /><Rect id="r" parent="a" w={1} h={1} fill="#000" />"##,
        );
        assert_eq!(got.len(), 1, "{got:?}");
        assert_eq!(got[0].0, "parent-cycle");
        assert!(got[0].1.contains("a → c → b → a"), "{}", got[0].1);
        let got = codes(r##"<Camera id="cam" lens="0mm" />"##);
        assert_eq!(got[0].0, "bad-lens");
    }

    #[test]
    fn a_live_key_follows_one_element_then_eases_over_to_another() {
        // in focus: the title until 1 s, then over to the hero by 3 s; the hero moves back meanwhile
        let src = r##"export default (
  <Composition id="c" width={1280} height={720} fps={30} duration={4}>
    <Camera id="cam" x={640} y={360} lens={1000} aperture={20} focusDistance={[{ at: 0, value: depthOf("title") }, { at: 1, value: depthOf("title") }, { at: 3, value: depthOf("hero"), ease: "smooth" }]} />
    <Rect id="title" x={640} y={360} z={-200} w={200} h={200} fill="#e33" />
    <Rect id="hero" x={640} y={360} z={[{ at: 0, value: -500 }, { at: 4, value: -900 }]} w={200} h={200} fill="#33e" />
  </Composition>
);"##;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let cam = |t: f64| {
            let at = At {
                size: [1280.0, 720.0],
                ..t.into()
            };
            let scope = Scope::enter(&comp.nodes, at);
            let cam = super::camera(&comp.nodes[0], &comp.nodes, at);
            drop(scope);
            cam
        };
        let sharp = |t: f64, z: f64| {
            let c = cam(t);
            c.lens_blur(c.depth_z(640.0, 360.0, z))
        };
        assert!(sharp(0.5, -200.0) < 1e-9);
        // at 3 s the hero is at -800, and stays in focus as it goes on back
        assert!(sharp(3.0, -800.0) < 1e-9);
        assert!(sharp(3.5, -850.0) < 1e-9);
        // halfway over, halfway between where both are then (the hero at -700): smooth is symmetric
        assert!(sharp(2.0, -450.0) < 1e-9, "{}", sharp(2.0, -450.0));
        // a key's value is a number or one measure
        let got = compile(&src.replace(
            r#"value: depthOf("hero")"#,
            r#"value: depthOf("hero") + 10"#,
        ));
        assert!(
            got.diagnostics.iter().any(|d| d.code == "bad-keyframe"),
            "{:#?}",
            got.diagnostics
        );
        let got = compile(&src.replace(r#"value: depthOf("hero")"#, r#"value: depthOf("hreo")"#));
        assert!(
            got.diagnostics.iter().any(|d| d.code == "unknown-ref"),
            "{:#?}",
            got.diagnostics
        );
    }

    #[test]
    fn a_camera_aims_at_its_target_and_pulls_focus_to_an_element() {
        let src = r##"export default (
  <Composition id="c" width={1280} height={720} fps={30} duration={4}>
    <Camera id="cam" x={640} y={360} lens={1000} aperture={20} target={[1400, 360, -300]} focusDistance={(t) => depthOf("hero")} />
    <Rect id="hero" x={1400} y={360} z={-300} w={200} h={200} fill="#e33" />
    <Rect id="side" x={640} y={360} z={-300} w={200} h={200} fill="#33e" />
  </Composition>
);"##;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let at = At {
            fps: 30.0,
            size: [1280.0, 720.0],
            ..0.0.into()
        };
        // as a frame reads it: while its container is drawn, so `depthOf` finds the hero
        let scope = Scope::enter(&comp.nodes, at);
        let cam = super::camera(&comp.nodes[0], &comp.nodes, at);
        drop(scope);
        assert!(cam.turned());
        // what it aims at is at the frame's centre, and in focus
        let (x, y, _, seen) = cam.project(1400.0, 360.0, -300.0);
        assert!(
            (x - 640.0).abs() < 1e-6 && (y - 360.0).abs() < 1e-6 && seen == 1.0,
            "{x} {y}"
        );
        assert!(cam.lens_blur(cam.depth_z(1400.0, 360.0, -300.0)) < 1e-9);
        // seen at an angle: each element is a plane laid down through a projective map whose centre lands where its
        // centre projects
        let f = comp.frame(0.0);
        let warps: Vec<[f64; 9]> = f
            .items
            .iter()
            .filter_map(|i| match i {
                Item::Push {
                    warp: Some(w),
                    matrix,
                    ..
                } => {
                    let m = kurbo::Affine::new(*matrix).as_coeffs();
                    let m = [m[0], m[2], m[4], m[1], m[3], m[5], 0.0, 0.0, 1.0];
                    let mut out = [0.0; 9];
                    for r in 0..3 {
                        for c in 0..3 {
                            out[r * 3 + c] = (0..3).map(|k| m[r * 3 + k] * w[k * 3 + c]).sum();
                        }
                    }
                    Some(out)
                }
                _ => None,
            })
            .collect();
        assert_eq!(warps.len(), 2);
        let at_frame = |h: &[f64; 9], x: f64, y: f64| {
            let w = h[6] * x + h[7] * y + h[8];
            [
                (h[0] * x + h[1] * y + h[2]) / w,
                (h[3] * x + h[4] * y + h[5]) / w,
            ]
        };
        // drawn last is nearer: the hero is ahead, the other off to the left and nearer the eye along the view axis
        let hero = warps
            .iter()
            .map(|h| at_frame(h, 1400.0, 360.0))
            .find(|p| (p[0] - 640.0).abs() < 1e-6);
        assert!(hero.is_some(), "{warps:?}");
        // turned away from the eye, a plane's far edge is drawn shorter than its near one
        let side = warps
            .iter()
            .find(|h| at_frame(h, 640.0, 360.0)[0] < 640.0)
            .unwrap();
        let tall = |x: f64| at_frame(side, x, 460.0)[1] - at_frame(side, x, 260.0)[1];
        assert!(
            tall(540.0) > tall(740.0) + 1.0,
            "{} {}",
            tall(540.0),
            tall(740.0)
        );
        // facing the camera (the A of the A/B), nothing is warped
        FACING.with(|f| f.set(true));
        let facing = comp.frame(0.0);
        FACING.with(|f| f.set(false));
        assert!(
            !facing
                .items
                .iter()
                .any(|i| matches!(i, Item::Push { warp: Some(_), .. }))
        );
    }

    #[test]
    fn an_element_turned_in_depth_is_a_plane_seen_at_an_angle() {
        let src = |turn: &str| {
            format!(
                r##"export default (
  <Composition id="c" width={{1280}} height={{720}} fps={{30}} duration={{4}}>
    <Camera id="cam" x={{640}} y={{360}} lens={{1000}} />
    <Rect id="card" x={{640}} y={{360}} w={{400}} h={{200}} fill="#e33" {turn} />
  </Composition>
);"##
            )
        };
        // where a point (x, y) of the card is seen: through the plane it is laid down on (matrix · warp)
        let seen = |turn: &str, p: [f64; 2]| -> [f64; 2] {
            let out = compile(&src(turn));
            assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
            let items = out.comp.unwrap().frame(0.0).items;
            let (m, w) = items
                .iter()
                .find_map(|i| match i {
                    Item::Push {
                        matrix,
                        warp: Some(w),
                        ..
                    } => Some((*matrix, *w)),
                    _ => None,
                })
                .expect("a turned card is laid down through a warp");
            let q = [0, 1, 2].map(|r| w[r * 3] * p[0] + w[r * 3 + 1] * p[1] + w[r * 3 + 2]);
            let (x, y) = (q[0] / q[2], q[1] / q[2]);
            [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
        };
        let close =
            |a: [f64; 2], b: [f64; 2]| (a[0] - b[0]).abs() < 1e-6 && (a[1] - b[1]).abs() < 1e-6;
        // not turned, the camera draws it as before, with no warp
        assert_eq!(
            format!("{:?}", compile(&src("")).comp.unwrap().frame(0.0).items),
            format!(
                "{:?}",
                compile(&src("rotateY={0}")).comp.unwrap().frame(0.0).items
            )
        );
        // its centre stays where it is seen
        assert!(close(seen("rotateY={30}", [640.0, 360.0]), [640.0, 360.0]));
        // turned 90° about its vertical axis it is seen edge on: its right edge lands on its centre line
        assert!((seen("rotateY={90}", [840.0, 360.0])[0] - 640.0).abs() < 1e-6);
        // turned 60°, its right edge goes away (smaller than half its width from the centre) and its left edge comes
        // nearer (larger), seen in perspective
        let (right, left) = (
            seen("rotateY={60}", [840.0, 360.0])[0] - 640.0,
            640.0 - seen("rotateY={60}", [440.0, 360.0])[0],
        );
        assert!(
            right < 100.0 && left > 100.0 && right > 0.0,
            "{right} {left}"
        );
        // rotateX tips its top away (CSS's rotateX): the top edge is seen nearer the centre than the bottom edge
        let (top, bottom) = (
            360.0 - seen("rotateX={45}", [640.0, 260.0])[1],
            seen("rotateX={45}", [640.0, 460.0])[1] - 360.0,
        );
        assert!(top < bottom, "{top} {bottom}");
    }

    #[test]
    fn a_camera_not_turned_draws_as_before_and_a_missing_element_is_named() {
        let plain = r##"export default (
  <Composition id="c" width={1280} height={720} fps={30} duration={4}>
    <Camera id="cam" x={640} y={360} lens={1000} />
    <Rect id="hero" x={900} y={360} z={-300} w={200} h={200} fill="#e33" />
  </Composition>
);"##;
        let ahead = plain.replace(
            "lens={1000} />",
            "lens={1000} target={[640, 360, -2000]} />",
        );
        let a = format!("{:?}", compile(plain).comp.unwrap().frame(0.0).items);
        assert_eq!(
            a,
            format!("{:?}", compile(&ahead).comp.unwrap().frame(0.0).items)
        );
        let first = |edit: &str| {
            let d = compile(&plain.replace("lens={1000} />", edit)).diagnostics;
            (d[0].code, d[0].suggestion.clone().unwrap_or_default())
        };
        assert_eq!(
            first(r#"lens={1000} focusDistance={(t) => depthOf("hreo")} />"#),
            ("unknown-ref", "did you mean \"hero\"?".into())
        );
        // what followed an element before is a measure now
        assert_eq!(first(r#"lens={1000} target="@hero" />"#).0, "bad-target");
        let (code, hint) = first(r#"lens={1000} focus={0} />"#);
        assert!(
            code == "unknown-prop" && hint.contains("focusDistance"),
            "{hint}"
        );
    }

    #[test]
    fn an_element_reads_where_another_is_and_a_loop_of_them_is_named() {
        let src = r##"export default (
  <Composition id="c" width={1280} height={720} fps={30} duration={4}>
    <Camera id="cam" x={640} y={360} lens={1000} z={1500} />
    <Rect id="hero" x={t => 100 + 100 * t} y={360} z={-500} w={20} h={20} fill="#e33" />
    <Rect id="tag" x={(t) => positionOf("hero").x + 50} y={(t) => positionOf("hero").y} z={(t) => depthOf("hero") - 2000} w={10} h={10} fill="#33e" />
  </Composition>
);"##;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let at = |t: f64| At {
            fps: 30.0,
            size: [1280.0, 720.0],
            ..t.into()
        };
        // read while its container is drawn: the hero's centre at that time, and its depth from the eye (1500 + 500)
        let _scope = Scope::enter(&comp.nodes, at(2.0));
        assert_eq!(comp.nodes[2].world(at(2.0)), [350.0, 360.0, 0.0]);
        drop(_scope);
        // outside a frame nothing is being drawn, so a measure reads 0
        assert_eq!(measure_of("hero", 0), 0.0);
        // one inside a group is found from outside it, at the group's own time and carried out through its place
        let nested = r##"export default (
  <Composition id="c" width={1280} height={720} fps={30} duration={4}>
    <Camera id="cam" x={640} y={360} lens={1000} z={1500} />
    <Part id="shot" x={100} y={0} start={1}>
      <Rect id="deep" x={(t) => 10 * t} y={0} z={-500} w={(t) => 20 * t} h={20} fill="#e33" />
    </Part>
  </Composition>
);"##;
        let comp = compile(nested).comp.unwrap();
        let scope = Scope::enter(&comp.nodes, at(3.0));
        assert_eq!(
            [measure_of("shot/deep", 0), measure_of("shot/deep", 3)],
            [120.0, 2000.0]
        );
        // and so is its size
        let cx = Cx {
            paths: &PathCache::default(),
            measure: None,
        };
        let drawing = Drawing::enter(&cx);
        assert_eq!(laid_of("shot/deep", 2), 40.0);
        drop(drawing);
        drop(scope);
        // an element placed by where it is itself, through another
        let looped = src.replace(
            r#"x={t => 100 + 100 * t}"#,
            r#"x={(t) => positionOf("tag").x}"#,
        );
        let d = compile(&looped).diagnostics;
        assert!(
            d.iter().any(|d| d.code == "measure-cycle"
                && d.message.contains("hero")
                && d.message.contains("tag")),
            "{d:#?}"
        );
    }

    /// The colours of the boxes and lines a frame draws, in the order it draws them.
    fn drawn(f: &crate::scene::Frame) -> Vec<String> {
        f.items
            .iter()
            .filter_map(|i| match i {
                Item::Box { fill: Some(c), .. } => Some(c.clone()),
                Item::Geometry { fill: Some(c), .. } => Some(c.clone()),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn an_element_in_front_is_drawn_over_nearer_ones_and_under_fixed_ones() {
        let src = r##"export default (
  <Composition id="c" width={400} height={200}>
    <Camera id="cam" lens={1000} z={1000} />
    <Rect id="fixed" fixed w={10} h={10} fill="#00f" />
    <Part id="window" start={0} duration={10}>
      <Rect id="carrier" z={-500} front={[{ at: 0, value: 0 }, { at: 1, value: 0 }, { at: 1.01, value: 1 }]} w={10} h={10} fill="#f00" />
    </Part>
    <Rect id="card" z={100} w={10} h={10} fill="#0f0" />
  </Composition>
);"##;
        let c = compile(src).comp.unwrap();
        assert_eq!(drawn(&c.frame(0.5)), ["#f00", "#0f0", "#00f"]);
        assert_eq!(drawn(&c.frame(2.0)), ["#0f0", "#f00", "#00f"]);
    }

    #[test]
    fn a_line_in_depth_passes_behind_one_card_and_in_front_of_another() {
        let src = r##"export default (
  <Composition id="c" width={400} height={200}>
    <Camera id="cam" lens={1000} z={1000} />
    <Rect id="near" z={0} w={10} h={10} fill="#0f0" />
    <Path id="line" points={[[0, 0, -300], [600, 0, 300]]} stroke="#f00" strokeWidth={4} />
  </Composition>
);"##;
        let order = drawn(&compile(src).comp.unwrap().frame(0.0));
        let card = order.iter().position(|c| c == "#0f0").unwrap();
        assert!(
            card > 0 && card < order.len() - 1,
            "the card stands between the line's pieces: {order:?}"
        );
    }

    #[test]
    fn a_grade_takes_in_what_is_drawn_before_it() {
        let src = r##"export default (
  <Composition id="c" width={400} height={200}>
    <Rect id="a" w={10} h={10} fill="#0f0" />
    <Grade id="g" saturation={0} opacity={0.5} />
    <Rect id="b" w={10} h={10} fill="#0f0" />
  </Composition>
);"##;
        let f = compile(src).comp.unwrap().frame(0.0);
        let kinds: Vec<String> = f
            .items
            .iter()
            .map(|i| match i {
                Item::Push { grade: Some(g), .. } => format!("grade {} {}", g.saturation, g.mix),
                Item::Push { .. } => "push".into(),
                Item::Ground => "ground".into(),
                Item::Pop => "pop".into(),
                _ => "draw".into(),
            })
            .collect();
        assert_eq!(kinds, ["grade 0 0.5", "ground", "draw", "pop", "draw"]);
    }

    #[test]
    fn an_expression_reads_where_a_row_lays_an_element() {
        let src = r##"export default (
  <Composition id="c" width={400} height={200}>
    <Row id="line" x={200} y={100} gap={10}>
      <Rect id="a" w={100} h={20} fill="#000" />
      <Rect id="slot" w={40} h={20} fill="#000" />
    </Row>
    <Rect id="follow" x={(t) => size("slot").x * [{ at: 0, value: 0 }, { at: 1, value: 2 }]} y={(t) => size("line").w} w={4} h={4} fill="#000" />
  </Composition>
);"##;
        let r = compile(src);
        assert!(r.diagnostics.is_empty(), "{:?}", r.diagnostics);
        let comp = r.comp.unwrap();
        let last = |t: f64| match comp.frame(t).items.last() {
            Some(Item::Box { place, .. }) => (place.x, place.y),
            i => panic!("{i:?}"),
        };
        // the row is 150 wide; the slot's centre (130) is 55 right of the row's (75); the factor is 1 at t = 0.5
        assert_eq!(last(0.5), (55.0, 150.0));
    }

    #[test]
    fn light_dark_picks_the_colour_of_the_theme() {
        assert_eq!(
            light_dark("light-dark(rgb(1, 2, 3), {md.sys.color.on-surface})"),
            Some(("rgb(1, 2, 3)", "{md.sys.color.on-surface}"))
        );
        assert_eq!(light_dark("#fff"), None);
        let src = |theme: &str| {
            format!(
                r##"export default (
  <Composition id="c" width={{400}} height={{200}} theme="{theme}">
    <Rect id="r" w={{10}} h={{10}} fill="light-dark(#ff0000, #0000ff)" />
  </Composition>
);"##
            )
        };
        for (theme, want) in [("light", "#ff0000"), ("dark", "#0000ff")] {
            let out = compile(&src(theme));
            assert!(out.diagnostics.is_empty(), "{:?}", out.diagnostics);
            match &out.comp.unwrap().frame(0.0).items[0] {
                Item::Box { fill, .. } => assert_eq!(fill.as_deref(), Some(want)),
                i => panic!("{i:?}"),
            }
        }
        assert!(compile(&src("light").replace("#0000ff", "nope")).errors() > 0);
    }

    #[test]
    fn a_component_times_itself_by_its_instance() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "c.tsx",
                r##"export const params = { k: { type: "number", default: 0 } };
export default () => (<Rect id="r" w={(t) => duration * 100 + k} h={start + 1} fill="#000" />);"##,
            ),
            (
                "outer.tsx",
                r##"import C from "./c.tsx";
export default () => (<Group id="o"><C id="in" start={1} k={2} /></Group>);"##,
            ),
            (
                "main.tsx",
                r##"import C from "./c.tsx";
import Outer from "./outer.tsx";
export default (
  <Composition id="t" width={400} height={400} fps={10} duration={8}>
    <Part id="g" start={1}>
      <C id="a" duration={3} />
      <C id="b" k={1} />
    </Part>
    <Outer id="nest" duration={6} />
  </Composition>
);"##,
            ),
        ]);
        let out = compile_parts_of(files);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        fn find<'a>(ns: &'a [Node], id: &str) -> Option<&'a Node> {
            ns.iter().find_map(|n| {
                if n.id == id {
                    Some(n)
                } else {
                    find(&n.children, id)
                }
            })
        }
        let w = |id: &str| find(&comp.nodes, id).unwrap().num("w", At::default(), 0.0);
        // its own duration; or the rest of the clip it is in (the group from 1 s: 7 s); inside another component, the
        // rest of that one's instance (6 s from 1 s)
        assert_eq!(w("g/a/r"), 300.0);
        assert_eq!(w("g/b/r"), 701.0);
        assert_eq!(w("nest/in/r"), 502.0);
        let h = find(&comp.nodes, "nest/in/r")
            .unwrap()
            .num("h", At::default(), 0.0);
        assert_eq!(h, 2.0);
    }

    #[test]
    fn a_string_parameter_draws_as_path_data() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "logo.tsx",
                r##"export const params = { mark: { type: "string", default: "M0 0 L10 0 L10 10 Z" } };
export default () => (<Path id="p" d={mark} fill="#000" />);"##,
            ),
            (
                "main.tsx",
                r##"import Logo from "./logo.tsx";
export default (
  <Composition id="t" width={400} height={400} fps={10} duration={1}>
    <Logo id="a" />
    <Logo id="b" mark="M0 0 L40 0 L40 40 L0 40 Z" />
  </Composition>
);"##,
            ),
        ]);
        let read = |p: &str| files.get(p).map(|s| s.to_string());
        let out = compile_files("main.tsx", &read);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let width = |i: usize| match comp.nodes[i].children[0].props.get("d") {
            Some(Param::Fixed(Value::Path(p, _))) => kurbo::Shape::bounding_box(&**p).width(),
            other => panic!("path data, not {other:?}"),
        };
        assert_eq!((width(0), width(1)), (10.0, 40.0));
    }

    #[test]
    fn the_incoming_key_selects_the_space_for_solids_and_each_gradient_stop() {
        let src = r#"export default (
          <Composition id="film" width={200} height={100} fps={30} duration={5}>
            <Rect id="r" fill={[
              {at:"60f",value:"blue",colorSpace:"oklab"},
              {at:0,value:"red"},
              {at:3,value:"red"},
              {at:4,value:"blue",ease:"hold",colorSpace:"lch"}]}
              stroke={[
              {at:0,value:"linear-gradient(red 0%, transparent)"},
              {at:2,value:"linear-gradient(blue 20%, red)",colorSpace:"oklab"}]} />
            <Text id="t" text="MOGA" color={[
              {at:0,value:"transparent"}, {at:2,value:"blue",colorSpace:"lch"}]} />
          </Composition>);"#;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let c = out.comp.unwrap();
        let fill = |t: f64| c.nodes[0].color("fill", At::from(t)).unwrap();
        assert_eq!(fill(1.), "rgba(140, 83, 162, 1)");
        assert_eq!(fill(2.), "rgba(0, 0, 255, 1)");
        assert_eq!(fill(2.5), "rgba(128, 0, 128, 1)");
        assert_eq!(fill(3.5), "rgba(255, 0, 0, 1)");
        let css = c.nodes[0].color("stroke", At::from(1.)).unwrap();
        let g = crate::paint::Gradient::parse(&css).unwrap();
        assert_eq!(g.stops[0].0, 0.1);
        assert_eq!(
            g.stops[0].1.map(|v| (v * 255.).round() as u8),
            [140, 83, 162, 255]
        );
        assert_eq!(
            g.stops[1].1.map(|v| (v * 255.).round() as u8),
            [255, 0, 0, 128]
        );
        assert_eq!(
            c.nodes[1].color("color", At::from(1.)).unwrap(),
            "rgba(0, 0, 255, 0.5)"
        );
        for bad in [r#""oklch""#, "2", r#""lch",colorSpace:"oklab""#] {
            let out = compile(&src.replace(r#""oklab""#, bad));
            assert!(
                out.diagnostics
                    .iter()
                    .any(|d| d.code == "bad-keyframe" && d.message.contains("colorSpace")),
                "{:?}",
                out.diagnostics
            );
        }
    }

    #[test]
    fn gradient_keys_move_stops_and_mix_premultiplied_colours() {
        use crate::paint::Gradient;
        let out = compile(
            r##"export default (
            <Composition id="film" width={200} height={100} fps={30} duration={2}>
              <Rect id="r" fill={[
                {at:0,value:"linear-gradient(90deg, red 0%, blue 80%)"},
                {at:1,value:"linear-gradient(to right, blue 20%, red 100%)"}]}
                stroke={[
                {at:0,value:"radial-gradient(circle at 30% 20%, {md.sys.color.primary}, transparent)"},
                {at:1,value:"radial-gradient(circle at 30% 20%, {md.sys.color.primary}, red)"}]} />
              <Text id="t" text="MOGA" color={[
                {at:0,value:"linear-gradient(red, white)"},
                {at:1,value:"linear-gradient(blue, black)"}]} />
            </Composition>);"##,
        );
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let get = |i: usize, name, t: f64| {
            let css = comp.nodes[i].color(name, At::from(t)).unwrap();
            assert!(!css.contains('{'), "{css}");
            Gradient::parse(&css).unwrap()
        };
        let mid = get(0, "fill", 0.5);
        assert_eq!(
            mid.stops,
            [(0.1, [0.5, 0., 0.5, 1.]), (0.9, [0.5, 0., 0.5, 1.])]
        );
        assert_eq!(get(0, "fill", -1.).stops[0].0, 0.);
        assert_eq!(get(0, "fill", 1.5).stops[0].0, 0.2);
        let stroke = get(0, "stroke", 0.5);
        assert_eq!(stroke.shape, get(0, "stroke", 0.).shape);
        assert_eq!(stroke.stops[0], get(0, "stroke", 0.).stops[0]);
        assert_ne!(stroke.stops[0].1, [0., 0., 0., 1.]);
        assert_eq!(stroke.stops[1].1, [1., 0., 0., 0.5]);
        assert_eq!(get(1, "color", 0.25).stops[0].1, [0.75, 0., 0.25, 1.]);
    }

    #[test]
    fn incompatible_gradient_keys_explain_what_must_match() {
        for (other, why) in [
            ("red", "solid colour"),
            ("radial-gradient(red, blue)", "kind"),
            ("linear-gradient(to top, red, blue)", "direction"),
            ("linear-gradient(red, blue, white)", "number of stops"),
            ("linear-gradient(red)", "two colours"),
            ("linear-gradient(red NaN%, blue)", "percentage"),
        ] {
            let out = compile(&format!(
                r#"
                export default (<Composition id="film" width={{100}} height={{100}} fps={{30}} duration={{2}}>
                  <Path id="p" d="M0 0L20 0" stroke={{[
                    {{at:0,value:"linear-gradient(red, blue)"}}, {{at:1,value:"{other}"}}
                  ]}} />
                </Composition>);"#
            ));
            assert!(
                out.diagnostics
                    .iter()
                    .any(|d| d.code == "bad-gradient" && d.message.contains(why)),
                "{:#?}",
                out.diagnostics
            );
        }
    }

    #[test]
    fn a_colour_is_picked_by_a_condition_and_a_gradient_takes_colour_tokens() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "badge.tsx",
                r##"export const params = { level: { type: "string", default: "ok" }, accent: { type: "color", default: "#00ff00" } };
export default () => (
  <Group id="g">
    <Rect id="r" w={10} h={10} fill={level === "error" ? "#ff0000" : level === "warn" ? "{md.sys.color.primary}" : accent} />
    <Rect id="blink" w={10} h={10} fill={(t) => (t < 0.5 ? 1 : 0) ? "#ffffff" : accent} />
  </Group>
);"##,
            ),
            (
                "main.tsx",
                r##"import Badge from "./badge.tsx";
export default (
  <Composition id="t" width={400} height={400} fps={10} duration={1}>
    <Badge id="a" />
    <Badge id="b" level="error" />
    <Badge id="c" level="warn" accent="#0000ff" />
  </Composition>
);"##,
            ),
        ]);
        let read = |p: &str| files.get(p).map(|s| s.to_string());
        let out = compile_files("main.tsx", &read);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let fill = |i: usize, n: usize| {
            comp.nodes[i].children[0].children[n]
                .props
                .get("fill")
                .cloned()
        };
        let str_of = |p: Option<Param>| match p {
            Some(Param::Fixed(Value::Str(s))) => s,
            other => panic!("a colour picked in the instance, not {other:?}"),
        };
        assert_eq!(str_of(fill(0, 0)), "#00ff00");
        assert_eq!(str_of(fill(1, 0)), "#ff0000");
        assert_eq!(str_of(fill(2, 0)), "{md.sys.color.primary}");
        let g = compile_files("g.tsx", &|_| {
            Some(r##"export default (<Composition id="t" width={10} height={10} fps={10} duration={1}><Rect id="r" w={10} h={10} fill="linear-gradient(90deg, {md.sys.color.primary}, transparent 80%)" /></Composition>);"##.into())
        });
        assert_eq!(g.errors(), 0, "{:#?}", g.diagnostics);
        let shown = g.comp.unwrap().nodes[0]
            .color("fill", At::from(0.0))
            .unwrap();
        assert!(
            shown.starts_with("linear-gradient(90deg, #") && !shown.contains('{'),
            "{shown}"
        );
        assert!(crate::paint::Gradient::parse(&shown).is_ok());
        let bad = compile_files("g.tsx", &|_| {
            Some(r##"export default (<Composition id="t" width={10} height={10} fps={10} duration={1}><Rect id="r" w={10} h={10} fill="linear-gradient({md.sys.color.nope}, white)" /></Composition>);"##.into())
        });
        assert!(bad.errors() > 0);
        // over time: picked as each frame is drawn
        let blink = &comp.nodes[2].children[0].children[1];
        assert!(matches!(blink.props.get("fill"), Some(Param::ColorIf(_))));
        assert_eq!(
            blink.color("fill", At::from(0.2)).as_deref(),
            Some("#ffffff")
        );
        assert_eq!(
            blink.color("fill", At::from(0.8)).as_deref(),
            Some("#0000ff")
        );
    }

    #[test]
    fn a_sums_own_item_shadows_the_maps() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "bars.tsx",
                r##"export const params = { rows: { type: "list", default: [] }, steps: { type: "list", default: [] } };
export default () => (
  <Column id="c">
    {rows.map((item, i) => (
      <Rect id="r" w={(t) => sum(steps, (item, j) => num(item, 0))} h={(t) => num(item, 0)} fill="#000" />
    ))}
  </Column>
);"##,
            ),
            (
                "main.tsx",
                r##"import Bars from "./bars.tsx";
export default (
  <Composition id="t" width={400} height={400} fps={10} duration={1}>
    <Bars id="b" rows={["7"]} steps={["1", "2", "3"]} />
  </Composition>
);"##,
            ),
        ]);
        let read = |p: &str| files.get(p).map(|s| s.to_string());
        let out = compile_files("main.tsx", &read);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let r = &comp.nodes[0].children[0].children[0];
        // the sum adds its own items (1 + 2 + 3), the map's item (7) is the row's own height
        assert_eq!(
            (
                r.num("w", At::default(), -1.0),
                r.num("h", At::default(), -1.0)
            ),
            (6.0, 7.0)
        );
    }

    #[test]
    fn span_of_reads_a_run_of_a_texts_box() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "marker.tsx",
                r##"export const params = { text: { type: "string", default: "" }, marks: { type: "list", default: [] } };
export default () => (
  <Group id="g">
    <Text id="line" text={text} size={20} />
    {marks.map((m, i) => (
      <Rect id="hl" x={(t) => spanOf("line", marks, i).x} y={(t) => spanOf("line", marks, i).y} w={(t) => spanOf("line", m).w} h={(t) => spanOf("line", marks, i).h} fill="#000" />
    ))}
  </Group>
);"##,
            ),
            (
                "main.tsx",
                r##"import Marker from "./marker.tsx";
export default (
  <Composition id="t" width={400} height={400} fps={10} duration={1}>
    <Marker id="a" text={"ab ab\ncd"} marks={["ab", "ab", "cd", "zz"]} />
  </Composition>
);"##,
            ),
        ]);
        let read = |p: &str| files.get(p).map(|s| s.to_string());
        let out = compile_files("main.tsx", &read);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let boxes: Vec<[f64; 4]> = comp
            .frame(0.0)
            .items
            .iter()
            .filter_map(|i| match i {
                Item::Box { place, w, h, .. } => Some([place.x, place.y, *w, *h]),
                _ => None,
            })
            .collect();
        // estimated without a painter: 0.55em a letter, lines 1.15em; the second "ab" after the first, "cd" on line 2,
        // and nothing for a run the text does not have
        let r = |v: f64| (v * 1000.0).round() / 1000.0;
        let got: Vec<[f64; 4]> = boxes.iter().map(|b| b.map(r)).collect();
        assert_eq!(
            got,
            [
                [0.0, 0.0, 22.0, 23.0],
                [33.0, 0.0, 22.0, 23.0],
                [0.0, 23.0, 22.0, 23.0],
                [0.0, 0.0, 0.0, 0.0],
            ]
        );
    }

    #[test]
    fn a_path_is_worked_out_from_parameters_and_the_components_consts() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "arrow.tsx",
                r##"export const params = { tx: { type: "number", default: 100 }, ty: { type: "number", default: 0 }, bend: { type: "number", default: 0 } };
export default function Arrow() {
  const len = hypot(tx, ty);
  const cx = tx / 2 - (ty / len) * bend * len * 0.35;
  const cy = ty / 2 + (tx / len) * bend * len * 0.35;
  return <Path id="p" d={`M0,0 Q${cx},${cy} ${tx},${ty}`} stroke="#000" />;
}"##,
            ),
            (
                "main.tsx",
                r##"import Arrow from "./arrow.tsx";
export default (
  <Composition id="t" width={400} height={400} fps={10} duration={1}>
    <Arrow id="a" />
    <Arrow id="b" tx={0} ty={300} bend={0.5} />
  </Composition>
);"##,
            ),
        ]);
        let read = |p: &str| files.get(p).map(|s| s.to_string());
        let out = compile_files("main.tsx", &read);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let d = |i: usize| match comp.nodes[i].children[0].props.get("d") {
            Some(Param::PathOf(f)) => f.text(&At::from(0.0)),
            other => panic!("path data worked out, not {other:?}"),
        };
        assert_eq!(d(0), "M0,0 Q50,0 100,0");
        // bent left of its way down by 0.35 of half its length
        assert_eq!(d(1), "M0,0 Q-52.5,150 0,300");
        assert!((call(Func::Atan2, &[1.0, 0.0]) - std::f64::consts::FRAC_PI_2).abs() < 1e-12);
        assert_eq!(call(Func::Round, &[-2.5]), -2.0);

        let bad = compile_files("bad.tsx", &|_| {
            Some(r##"export default (<Composition id="t" width={10} height={10} fps={10} duration={1}><Path id="p" d={`M0,0 W${1} 2`} /></Composition>);"##.into())
        });
        assert!(
            bad.diagnostics.iter().any(|d| d.code == "bad-path"),
            "{:#?}",
            bad.diagnostics
        );
    }

    #[test]
    fn a_list_reads_numbers_from_its_items_and_another_lists_item_by_index() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "chart.tsx",
                r##"export const params = { labels: { type: "list", default: [] }, values: { type: "list", default: [] }, stops: { type: "list", default: [] } };
export default () => (
  <Column id="bars">
    {labels.map((label, i) => (
      <Rect id="bar" w={num(values[i]) * 10} h={has(label, "!") ? 30 : 20} x={num(stops[i + 1], 1) - num(stops[i], 1)} fill="#000" />
    ))}
  </Column>
);"##,
            ),
            (
                "main.tsx",
                r##"import Chart from "./chart.tsx";
export default (
  <Composition id="t" width={400} height={400} fps={10} duration={1}>
    <Chart id="c" labels={["Search", "Social!"]} values={["42", "31.5"]} stops={["0 0", "10 -5 click", "20 7.5"]} />
  </Composition>
);"##,
            ),
        ]);
        let read = |p: &str| files.get(p).map(|s| s.to_string());
        let out = compile_files("main.tsx", &read);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        fn find<'a>(ns: &'a [Node], id: &str) -> Option<&'a Node> {
            ns.iter().find_map(|n| {
                if n.id == id {
                    Some(n)
                } else {
                    find(&n.children, id)
                }
            })
        }
        let num = |id: &str, k: &str| find(&comp.nodes, id).unwrap().num(k, At::default(), -1.0);
        assert_eq!((num("c/bar-0", "w"), num("c/bar-1", "w")), (420.0, 315.0));
        assert_eq!((num("c/bar-0", "h"), num("c/bar-1", "h")), (20.0, 30.0));
        assert_eq!((num("c/bar-0", "x"), num("c/bar-1", "x")), (-5.0, 12.5));
    }

    #[test]
    fn an_html_page_with_no_baked_frames_is_drawn_by_the_outside_renderer() {
        let out = compile(
            r##"export default (
  <Composition id="t" width={400} height={400} fps={10} duration={3}>
    <Part id="g" start={1} duration={2}>
      <Html id="page" x={200} y={200} w={300} h={150} src="pages/chart.html" />
      <Html id="web" x={200} y={200} w={300} h={150} src="https://example.com/" />
      <Html id="component" x={200} y={200} w={300} h={150} src="components/km-cloud" />
    </Part>
  </Composition>
);"##,
        );
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let pages: Vec<_> = comp
            .frame(1.5)
            .items
            .iter()
            .filter_map(|i| match i {
                Item::Outside {
                    src, t, fps, w, h, ..
                } => Some((src.clone(), *t, *fps, *w, *h)),
                _ => None,
            })
            .collect();
        assert_eq!(
            pages,
            vec![
                ("pages/chart.html".into(), 0.5, 10.0, 300.0, 150.0),
                ("https://example.com/".into(), 0.5, 10.0, 300.0, 150.0),
            ]
        );
    }

    #[test]
    fn a_page_reads_its_parameters_at_the_elements_own_time() {
        use crate::outside::ParamValue;
        let out = compile(
            r##"export default (
  <Composition id="t" width={400} height={400} fps={10} duration={3}>
    <Part id="g" start={1} duration={2}>
      <Html id="page" x={200} y={200} w={300} h={150} src="pages/knot.html"
        param:speed={(t) => 1 + t * 0.5}
        param:size={[{ at: 0, value: 10 }, { at: 2, value: 30 }]}
        param:color={[{ at: 0, value: "#ff0000" }, { at: 1, value: "#0000ff" }]}
        param:ink="#6750a480"
        param:accent="{md.sys.color.primary}"
        param:label="Hello" />
    </Part>
  </Composition>
);"##,
        );
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let page = |at: f64| {
            comp.frame(at)
                .items
                .into_iter()
                .find_map(|i| match i {
                    Item::Outside {
                        params, duration, ..
                    } => Some((params, duration)),
                    _ => None,
                })
                .unwrap()
        };
        let (params, duration) = page(2.0);
        assert_eq!(duration, 2.0, "its clip's length");
        let get = |k: &str| {
            params
                .iter()
                .find(|(n, _)| n == k)
                .map(|(_, v)| v.clone())
                .unwrap()
        };
        // one second into the element's own time
        assert_eq!(get("speed"), ParamValue::Number(1.5));
        assert_eq!(get("size"), ParamValue::Number(20.0));
        assert_eq!(get("color"), ParamValue::Color([0, 0, 255, 255]));
        assert_eq!(get("ink"), ParamValue::Color([0x67, 0x50, 0xa4, 0x80]));
        assert!(
            matches!(get("accent"), ParamValue::Color([_, _, _, 255])),
            "{:?}",
            get("accent")
        );
        assert_ne!(get("accent"), ParamValue::Color([0, 0, 0, 255]));
        assert_eq!(get("label"), ParamValue::String("Hello".into()));
        assert_eq!(params.len(), 6);
        let (early, _) = page(1.5);
        let early_color = early.iter().find(|(n, _)| n == "color").unwrap().1.clone();
        assert_eq!(early_color, ParamValue::Color([128, 0, 128, 255]));
    }

    #[test]
    fn a_param_attribute_is_only_a_pages() {
        let out = compile(
            r##"export default (
  <Composition id="t" width={400} height={400} fps={10} duration={3}>
    <Rect id="r" x={0} y={0} w={10} h={10} param:speed={2} />
    <Html id="page" x={200} y={200} w={300} h={150} src="p.html" param:bad-name={1} />
  </Composition>
);"##,
        );
        let bad: Vec<_> = out
            .diagnostics
            .iter()
            .filter(|d| d.code == "unknown-prop")
            .map(|d| d.message.clone())
            .collect();
        assert_eq!(bad.len(), 2, "{bad:?}");
    }

    #[test]
    fn an_html_element_shows_its_baked_frame_at_its_own_time() {
        let out = compile(
            r##"export default (
  <Composition id="t" width={400} height={400} fps={10} duration={3}>
    <Part id="g" start={1} duration={2}>
      <Html id="page" x={200} y={200} w={300} h={150} src="components/km-cloud" frames="baked/ab/f{n}.png" />
    </Part>
  </Composition>
);"##,
        );
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let src = |t: f64| {
            comp.frame(t).items.iter().find_map(|i| match i {
                Item::Image { src, w, h, .. } => Some((src.clone(), *w, *h)),
                _ => None,
            })
        };
        assert_eq!(
            src(1.25),
            Some(("baked/ab/f00002.png".into(), 300.0, 150.0))
        );
        assert_eq!(src(0.5), None);
    }

    #[test]
    fn a_shader_takes_its_uniforms_from_its_attributes_and_says_when_it_does_not_compile() {
        let out = compile(
            r##"export default (
  <Composition id="t" width={400} height={400} fps={10} duration={2}>
    <Shader id="s" w={200} h={100} uSpeed={(t) => t * 2} uTint="#ff0000" uC_1={3} uOrigin={[0.25, (t) => t / 2]}
      uDeep={(t) => (t > 1.5 ? "#000000" : "#0000ff")}
      frag={`uniform float uSpeed;
uniform vec3 uTint;
uniform vec3 uDeep;
uniform vec2 uOrigin;
uniform float uC[2];
void main() { gl_FragColor = vec4(uTint * uSpeed + uDeep + uC[1] + uOrigin.x, 1.0); }`} />
  </Composition>
);"##,
        );
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let frame = comp.frame(1.0);
        let Some(Item::Shader {
            uniforms, w, time, ..
        }) = frame
            .items
            .iter()
            .find(|i| matches!(i, Item::Shader { .. }))
        else {
            panic!("a shader");
        };
        assert_eq!((*w, *time), (200.0, 1.0));
        let get = |k: &str| {
            uniforms
                .iter()
                .find(|(n, _)| n == k)
                .map(|(_, v)| v.clone())
        };
        assert_eq!(get("uSpeed"), Some(vec![2.0]));
        assert_eq!(get("uTint"), Some(vec![1.0, 0.0, 0.0, 1.0]));
        assert_eq!(get("uC_1"), Some(vec![3.0]));
        assert_eq!(get("uOrigin"), Some(vec![0.25, 0.5]));
        assert_eq!(get("uDeep"), Some(vec![0.0, 0.0, 1.0, 1.0]));
        let bad = compile(
            r##"export default (
  <Composition id="t" width={400} height={400} fps={10} duration={2}>
    <Shader id="s" w={200} h={100} frag="void main() { gl_FragColor = vec4(nope); }" />
  </Composition>
);"##,
        );
        assert!(
            bad.diagnostics.iter().any(|d| d.code == "bad-shader"),
            "{:#?}",
            bad.diagnostics
        );
    }

    #[test]
    fn hash_and_seeded_give_the_packs_numbers() {
        // from kinetic.ts hash() and kit.ts rng(), run in Node
        let close = |a: f64, b: f64| assert!((a - b).abs() < 1e-12, "{a} {b}");
        close(call(Func::Hash, &[3.0, 7.0]), 0.024642112432047725);
        close(call(Func::Hash, &[-5.0, 123456.0]), 0.9938423680141568);
        close(call(Func::Hash, &[0.0, 0.0]), 0.6089126321021467);
        close(call(Func::Seeded, &[42.0, 0.0]), 0.6011037519201636);
        close(call(Func::Seeded, &[42.0, 1.0]), 0.44829055899754167);
        close(call(Func::Seeded, &[42.0, 2.0]), 0.8524657934904099);
        close(call(Func::Seeded, &[0.0, 0.0]), 0.6270739405881613);
    }

    #[test]
    fn units_draw_their_nodes_once_for_each_unit_of_a_text() {
        let out = compile(
            r##"export default (
  <Composition id="t" width={400} height={400}>
    <Units id="u" x={200} y={100} split="chars">
      <Text id="src" text="ab c" size={20} font="A" color="#f00" />
      <Rect id="slip" w={(t, p) => p.w} h={(t, p) => 10 + p.word} fill={(t, p) => (p.i > 1 ? "#00f" : "#0f0")} />
      <Text id="glyph" font={(t, p) => pick(p.i, "A", "B")} />
    </Units>
    <Units id="w" split="words">
      <Text id="src2" text="one two 三四" size={20} />
      <Rect id="dot" w={1} h={1} fill="#000" />
    </Units>
  </Composition>
);"##,
        );
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let items = out.comp.unwrap().frame(0.0).items;
        let boxes: Vec<(f64, f64, String)> = items
            .iter()
            .filter_map(|i| match i {
                Item::Box { w, h, fill, .. } => Some((*w, *h, fill.clone().unwrap_or_default())),
                _ => None,
            })
            .collect();
        // three units (the space is none), each its own width; then the words: "one", "two", and 三四 as one word
        assert_eq!(boxes.len(), 3 + 3, "{boxes:?}");
        assert_eq!(boxes[0].0, 11.0);
        assert_eq!(boxes[2].1, 11.0, "c is in the second word");
        assert!(boxes[2].2.contains("0, 0, 255"), "{:?}", boxes[2]);
        let texts: Vec<(String, String, String)> = items
            .iter()
            .filter_map(|i| match i {
                Item::Text {
                    text,
                    family,
                    color,
                    ..
                } => Some((text.clone(), family.clone(), color.clone())),
                _ => None,
            })
            .collect();
        // the source is not drawn; each unit's text in the source's look, its font picked
        assert_eq!(texts.len(), 3, "{texts:?}");
        assert_eq!(
            texts.iter().map(|t| t.0.as_str()).collect::<Vec<_>>(),
            ["a", "b", "c"]
        );
        assert!(
            texts[0].1.contains('A') && texts[1].1.contains('B') && texts[2].1.contains('B'),
            "{texts:?}"
        );
        assert!(
            texts
                .iter()
                .all(|t| t.2.contains("255, 0, 0") || t.2 == "#f00"),
            "{texts:?}"
        );
    }

    #[test]
    fn a_colour_is_worked_out_each_frame_and_copy() {
        let out = compile(
            r##"export default (
  <Composition id="t" width={400} height={400} duration={2}>
    <Rect id="a" w={10} h={10} fill={(t) => mix("#ff0000", "#0000ff", t)} />
    <Rect id="b" w={10} h={10} fill={(t) => hsl(120, 1, 0.5)} />
    <Repeat id="r" count={3}>
      <Rect id="c" w={10} h={10} fill={(t, p) => (p.i > 0 ? rgb(0, 0, 255) : "#ff0000")} />
    </Repeat>
    <Text id="d" text="x" color={(t) => oklch(0.7, 0.1, t * 90, 0.5)} />
  </Composition>
);"##,
        );
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let at = |t: f64, i: f64| At {
            t,
            i,
            unit: [i, 3.0],
            ..Default::default()
        };
        let c = |n: &Node, k: &str, a: At| n.color(k, a).unwrap();
        assert_eq!(
            c(&comp.nodes[0], "fill", at(0.0, 0.0)),
            "rgba(255, 0, 0, 1)"
        );
        assert_eq!(
            c(&comp.nodes[0], "fill", at(1.0, 0.0)),
            "rgba(0, 0, 255, 1)"
        );
        // half way in OKLab: a purple, not the dark sRGB midpoint
        let mid = crate::color(&c(&comp.nodes[0], "fill", at(0.5, 0.0))).unwrap();
        assert!(mid[0] > 0.45 && mid[2] > 0.45, "{mid:?}");
        assert_eq!(
            c(&comp.nodes[1], "fill", at(0.0, 0.0)),
            "rgba(0, 255, 0, 1)"
        );
        let copy = &comp.nodes[2].children[0];
        assert_eq!(c(copy, "fill", at(0.0, 0.0)), "rgba(255, 0, 0, 1)");
        assert_eq!(c(copy, "fill", at(0.0, 2.0)), "rgba(0, 0, 255, 1)");
        assert!(c(&comp.nodes[3], "color", at(0.0, 0.0)).ends_with(", 0.5)"));
        let bad = compile(
            r##"export default (
  <Composition id="t" width={400} height={400}>
    <Rect id="a" w={10} h={10} fill={(t, q) => "#fff"} />
  </Composition>
);"##,
        );
        assert_eq!(bad.errors(), 1, "{:#?}", bad.diagnostics);
    }

    #[test]
    fn a_row_lays_groups_by_what_they_draw() {
        let out = compile(
            r##"export default (
  <Composition id="t" width={400} height={400}>
    <Row id="r" x={200} y={200} gap={0}>
      <Part id="a" rotate={5}><Rect id="ap" w={100} h={40} fill="#000" /></Part>
      <Group id="b"><Rect id="bp" w={60} h={40} fill="#000" x={10} /></Group>
    </Row>
  </Composition>
);"##,
        );
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let items = out.comp.unwrap().frame(0.0).items;
        let xs: Vec<f64> = items
            .iter()
            .filter_map(|i| match i {
                Item::Push { matrix, .. } if matrix[0] != 1.0 || matrix[4] != 0.0 => {
                    Some(matrix[4])
                }
                _ => None,
            })
            .collect();
        // 160 wide in all: the first group's box centred 50 from the row's left, the second's (its slip 10 right of
        // its origin) 130, so its origin at 120
        // the row's own push, then the two groups'
        assert_eq!(xs.len(), 3, "{xs:?}");
        assert!(
            (xs[1] - 50.0).abs() < 1e-6 && (xs[2] - 120.0).abs() < 1e-6,
            "{xs:?}"
        );
        assert!(out.diagnostics.is_empty(), "{:#?}", out.diagnostics);
        // what has no size to lay out is warned of
        let no_size = compile(
            r##"export default (
  <Composition id="t" width={400} height={400}>
    <Row id="r" x={200} y={200}>
      <Group id="empty" />
      <Repeat id="copies" count={3}><Rect id="c" w={10} h={10} fill="#000" /></Repeat>
      <Part id="sized" w={40} h={40} />
    </Row>
  </Composition>
);"##,
        );
        let warned: Vec<_> = no_size
            .diagnostics
            .iter()
            .filter(|d| d.code == "no-size")
            .map(|d| d.element.clone().unwrap_or_default())
            .collect();
        assert_eq!(warned, ["empty", "copies"], "{:#?}", no_size.diagnostics);
    }

    #[test]
    fn a_drawn_element_blends_on_its_own() {
        let out = compile(
            r##"export default (
  <Composition id="t" width={400} height={400}>
    <Text id="a" text="add" blend="add" color="#f00" />
    <Rect id="b" w={10} h={10} fill="#0f0" blend="screen" />
    <Rect id="c" w={10} h={10} fill="#00f" />
  </Composition>
);"##,
        );
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let items = out.comp.unwrap().frame(0.0).items;
        let blends: Vec<LayerBlend> = items
            .iter()
            .filter_map(|i| match i {
                Item::Push { blend, .. } => Some(*blend),
                _ => None,
            })
            .collect();
        assert_eq!(blends, [LayerBlend::Add, LayerBlend::Screen]);
        assert_eq!(items.iter().filter(|i| matches!(i, Item::Pop)).count(), 2);
    }

    #[test]
    fn a_per_element_expression_reads_p() {
        let out = compile(
            r##"export default (
  <Composition id="t" width={400} height={400} fps={10} duration={1}>
    <Text id="a" text="one two three" split="words" unitY={(t, p) => p.i * 10 + p.n * 100 + p.u} />
    <Repeat id="r" count={3}>
      <Rect id="b" w={(t, p) => p.i + p.n * 10 + p.u} h={10} fill="#000" />
    </Repeat>
  </Composition>
);"##,
        );
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let at = |i: f64, unit: [f64; 2]| At {
            i,
            unit,
            ..Default::default()
        };
        // unit 2 of 5: its index, how many, and 0 to 1 along them
        assert_eq!(
            comp.nodes[0].num("unitY", at(0.0, [2.0, 5.0]), 0.0),
            20.0 + 500.0 + 0.5
        );
        // copy 1 of 3, as the Repeat passes it
        assert_eq!(
            comp.nodes[1].children[0].num("w", at(1.0, [1.0, 3.0]), 0.0),
            1.0 + 30.0 + 0.5
        );
        let bad = compile(
            r##"export default (
  <Composition id="t" width={400} height={400}>
    <Text id="a" text="one two" split="words" unitY={(t, p) => p.q} />
  </Composition>
);"##,
        );
        assert!(
            bad.diagnostics
                .iter()
                .any(|d| d.message.contains("`p` has no `q`")),
            "{:#?}",
            bad.diagnostics
        );
    }

    #[test]
    fn a_split_text_orders_and_spreads_its_units_delays() {
        let delays = |attrs: &str, text: &str| {
            let out = compile(&format!(
                r##"export default (
  <Composition id="t" width={{400}} height={{400}} fps={{10}} duration={{1}}>
    <Text id="a" text="{text}" split="chars" stagger={{0.1}} {attrs} />
  </Composition>
);"##
            ));
            assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
            let comp = out.comp.unwrap();
            let n = text.chars().filter(|c| !c.is_whitespace()).count();
            comp.nodes[0]
                .unit_delays(At::default(), n)
                .iter()
                .map(|d| (d * 1000.0).round() / 1000.0)
                .collect::<Vec<_>>()
        };
        assert_eq!(delays("", "abcde"), [0.0, 0.1, 0.2, 0.3, 0.4]);
        assert_eq!(
            delays(r#"staggerFrom="end""#, "abcde"),
            [0.4, 0.3, 0.2, 0.1, 0.0]
        );
        // the middle out: an odd count's middle first, an even count's two middles together
        assert_eq!(
            delays(r#"staggerFrom="center""#, "abcde"),
            [0.2, 0.1, 0.0, 0.1, 0.2]
        );
        assert_eq!(
            delays(r#"staggerFrom="center""#, "abcd"),
            [0.1, 0.0, 0.0, 0.1]
        );
        assert_eq!(
            delays(r#"staggerFrom="edges""#, "abcde"),
            [0.0, 0.1, 0.2, 0.1, 0.0]
        );
        // a shuffle: each step once, the same for the same seed, another for another
        let shuffled = delays(r#"staggerFrom="random" staggerSeed={3}"#, "abcdefgh");
        let mut steps = shuffled.clone();
        steps.sort_by(f64::total_cmp);
        assert_eq!(steps, [0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]);
        // the Studio's cascade ticks (core/text-animator.ts unitDelays) expect this very order
        assert_eq!(shuffled, [0.3, 0.4, 0.5, 0.7, 0.1, 0.2, 0.6, 0.0]);
        assert_eq!(
            shuffled,
            delays(r#"staggerFrom="random" staggerSeed={3}"#, "abcdefgh")
        );
        assert_ne!(
            shuffled,
            delays(r#"staggerFrom="random" staggerSeed={4}"#, "abcdefgh")
        );
        assert_ne!(shuffled, delays("", "abcdefgh"));
        // eased: the first and last where they were, the early units bunched together by "in"
        let eased = delays(r#"staggerEase="in""#, "abcde");
        assert_eq!((eased[0], eased[4]), (0.0, 0.4));
        assert!(
            eased[1] < 0.1 && eased[2] < 0.2 && eased[3] < 0.3,
            "{eased:?}"
        );
        // a single unit has nothing to wait for
        assert_eq!(delays(r#"staggerFrom="center""#, "a"), [0.0]);

        let bad = compile(
            r##"export default (
  <Composition id="t" width={400} height={400}>
    <Text id="a" text="ab" split="chars" staggerFrom="middle" staggerEase="spring" />
  </Composition>
);"##,
        );
        let said: Vec<&str> = bad.diagnostics.iter().map(|d| d.message.as_str()).collect();
        assert!(
            said.iter()
                .any(|m| m.contains("staggerFrom is start, end, center, edges or random")),
            "{said:#?}"
        );
        assert!(
            said.iter()
                .any(|m| m.contains("staggerEase is a curve from 0 to 1")),
            "{said:#?}"
        );
    }

    #[test]
    fn a_text_takes_capitals_figures_of_one_width_a_stretch_and_an_outline() {
        let out = compile(
            r##"export default (
  <Composition id="t" width={400} height={400} fps={10} duration={1}>
    <Text id="a" text="Big 01" upper tabular stretch={125} color="transparent" stroke="#111" strokeWidth={2} />
  </Composition>
);"##,
        );
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let n = &comp.nodes[0];
        let Item::Text {
            text,
            stretch,
            tabular,
            stroke,
            stroke_width,
            ..
        } = n.text_item(n.place(At::default()), At::default())
        else {
            panic!("a text");
        };
        assert_eq!(text, "BIG 01");
        assert_eq!((stretch, tabular, stroke_width), (Some(125.0), true, 2.0));
        assert!(stroke.is_some());
    }

    #[test]
    fn a_missing_size_can_be_found_in_a_new_scope() {
        let comp = compile(
            r##"export default (
              <Composition id="c" width={400} height={400} fps={30} duration={1}>
                <Rect id="late-size" w={42} h={10} fill="#000" />
              </Composition>
            );"##,
        )
        .comp
        .unwrap();
        let cx = Cx {
            paths: &comp.paths,
            measure: None,
        };
        let _drawing = Drawing::enter(&cx);
        let _outer = Scope::enter(&[], At::default());
        assert_eq!(laid_of("late-size", 2), 0.0);
        assert_eq!(laid_of("late-size", 3), 0.0);
        let _inner = Scope::enter(&comp.nodes, At::default());
        assert_eq!(laid_of("late-size", 2), 42.0);
    }

    #[test]
    fn a_list_parameter_draws_its_template_once_for_each_item() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "list.tsx",
                r##"export const params = { items: { type: "list", default: ["a"] }, pace: { type: "number", default: 1 } };
export default () => (
  <Column id="list" gap={10}>
    <Rect id="edge" w={30} h={4} fill="#000" />
    <Rect id="pill" w={(t) => sum(items, (item, j) => size("edge").w)} h={(t) => sum(items, (item, j) => size("row").h * (j < 2 ? 1 : 0))} fill="#000" />
    {items.map((item, i) => (
      <Row id="row" x={(t) => sum(items, (it, j) => (j < i ? pace + words(it) : 0))} y={items.length * 100 + i + duration}>
        <Text id="label" text={item} size={20} />
        <Text id="mark" text="{}" value={i + 1} size={20} />
      </Row>
    ))}
  </Column>
);"##,
            ),
            (
                "main.tsx",
                r##"import List from "./list.tsx";
export default (
  <Composition id="t" width={400} height={400} fps={10} duration={8}>
    <List id="l" items={["one two", "three", "four five six"]} duration={4} />
    <List id="d" />
  </Composition>
);"##,
            ),
        ]);
        let read = |p: &str| files.get(p).map(|s| s.to_string());
        let out = compile_files("main.tsx", &read);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        fn find<'a>(ns: &'a [Node], id: &str) -> Option<&'a Node> {
            ns.iter().find_map(|n| {
                if n.id == id {
                    Some(n)
                } else {
                    find(&n.children, id)
                }
            })
        }
        let list = find(&comp.nodes, "l/list").unwrap();
        let ids: Vec<&str> = list.children.iter().map(|n| n.id.as_str()).collect();
        assert_eq!(ids, ["l/edge", "l/pill", "l/row-0", "l/row-1", "l/row-2"]);
        let at = At::default();
        assert_eq!(
            find(&comp.nodes, "l/label-1")
                .unwrap()
                .str("text")
                .as_deref(),
            Some("three")
        );
        assert_eq!(find(&comp.nodes, "l/mark-2").unwrap().text(at), "3");
        let num = |id: &str, k: &str| find(&comp.nodes, id).unwrap().num(k, at, -1.0);
        // each row after the ones before it: their pace and words
        assert_eq!(num("l/row-0", "x"), 0.0);
        assert_eq!(num("l/row-1", "x"), 3.0);
        assert_eq!(num("l/row-2", "x"), 5.0);
        assert_eq!(num("l/row-2", "y"), 306.0);
        // the default list: one item
        assert_eq!(
            find(&comp.nodes, "d/label-0")
                .unwrap()
                .str("text")
                .as_deref(),
            Some("a")
        );
        assert!(find(&comp.nodes, "d/row-1").is_none());
        let written = |k: &str| match find(&comp.nodes, "l/pill").unwrap().props.get(k) {
            Some(Param::Expr(p)) => format!("{:?}", p.written()),
            v => panic!("the pill's {k} is an expression: {v:?}"),
        };
        assert!(written("h").contains("l/row-2"));
        // drawn once: each item adds the size of the one there is
        assert!(written("w").contains("\"l/edge\""), "{}", written("w"));
    }

    /// What an instance fills in keeps only its instructions once nothing can change it; one that still reads an
    /// element's size keeps what it was written as, for the elements it names.
    #[test]
    fn each_instance_resolves_its_own_parent() {
        let files = HashMap::from([
            (
                "card.tsx",
                r#"export default () => (
              <Group id="card"><Null id="rig" x={20} value={[{at:0,value:4},{at:1,value:10}]} />
                <Rect id="a" parent="rig" w={t=>prop("rig","value")} h={4} />
                <Rect id="b" parent={ref("rig")} w={4} h={4} />
              </Group>
            );"#,
            ),
            (
                "main.tsx",
                r#"import Card from "./card.tsx";
              export default (<Composition id="t" width={400} height={400} fps={24} duration={2}>
                <Card id="one" /><Card id="two" />
              </Composition>);"#,
            ),
        ]);
        let out = compile_files("main.tsx", &|p: &str| files.get(p).map(|s| s.to_string()));
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
    }

    #[test]
    fn an_instance_keeps_no_expression_it_has_filled_in() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "dot.tsx",
                r##"export const params = { k: { type: "number", default: 1 } };
export default () => (
  <Group id="dot">
    <Rect id="box" w={(t) => k * 10 + t} h={10} fill="#000" />
    <Rect id="next" w={(t) => size("box").w} h={(t) => k * 2} fill="#000" />
  </Group>
);"##,
            ),
            (
                "main.tsx",
                r##"import Dot from "./dot.tsx";
export default (
  <Composition id="t" width={400} height={400} fps={10} duration={2}>
    <Dot id="a" k={3} />
  </Composition>
);"##,
            ),
        ]);
        let read = |p: &str| files.get(p).map(|s| s.to_string());
        let out = compile_files("main.tsx", &read);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        fn find<'a>(ns: &'a [Node], id: &str) -> Option<&'a Node> {
            ns.iter().find_map(|n| {
                if n.id == id {
                    Some(n)
                } else {
                    find(&n.children, id)
                }
            })
        }
        let program = |id: &str, k: &str| match find(&comp.nodes, id).unwrap().props.get(k) {
            Some(Param::Expr(p)) => p.clone(),
            v => panic!("{id} {k}: {v:?}"),
        };
        let w = program("a/box", "w");
        assert!(w.written().is_none());
        assert_eq!(w.run(0.5, 0.0), 30.5);
        assert!(program("a/next", "h").written().is_none());
        let reads = program("a/next", "w");
        assert!(format!("{:?}", reads.written()).contains("a/box"));
    }

    #[test]
    fn a_size_is_read_of_the_nearest_element_of_its_id() {
        // a card's own `label`, with another card's laid out before it in the same frame, on its own and in a row
        let c = compile(
            r##"export default (
  <Composition id="c" width={400} height={400}>
    <Group id="a">
      <Row id="row"><Rect id="label" w={30} h={8} fill="#000" /></Row>
      <Rect id="under-a" w={(t) => size("label").w + 1} h={2} fill="#000" />
    </Group>
    <Group id="b">
      <Rect id="under-b" w={(t) => size("label").w + 1} h={3} fill="#000" />
      <Rect id="label" w={70} h={8} fill="#000" />
    </Group>
    <Group id="d">
      <Row id="row"><Rect id="label" w={90} h={8} fill="#000" /></Row>
      <Rect id="under-d" w={(t) => size("label").w + 1} h={4} fill="#000" />
    </Group>
  </Composition>
);"##,
        );
        assert_eq!(c.errors(), 0, "{:#?}", c.diagnostics);
        let items = c.comp.unwrap().frame(0.0).items;
        let wide = |tall: f64| {
            items.iter().find_map(|i| match i {
                Item::Box { w, h, .. } if *h == tall => Some(*w),
                _ => None,
            })
        };
        assert_eq!(
            [wide(2.0), wide(3.0), wide(4.0)],
            [Some(31.0), Some(71.0), Some(91.0)]
        );
    }

    #[test]
    fn a_plate_drawn_under_a_row_reads_its_size_before_it_is_laid() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "strap.tsx",
                r##"import Plate from "./plate.tsx";
export const params = { name: { type: "string", default: "Ada" } };
export default () => (
  <Group id="strap">
    <Plate id="wipe" clip w={(t) => size("words").w * t} h={(t) => size("words").h} across={(t) => size("words").w} down={(t) => size("words").h} bar={(t) => size("bar").h} />
    <Row id="words" padding={10}>
      <Rect id="bar" w={10} h={(t) => 30 + t * 10} fill="#f00" />
      <Text id="name" text={name} size={20} />
    </Row>
  </Group>
);"##,
            ),
            (
                "plate.tsx",
                r##"export const params = { across: { type: "number", default: 0 }, down: { type: "number", default: 0 }, bar: { type: "number", default: 0 } };
export default () => (<Rect id="plate" x={across / 2} y={down / 2} w={across} h={bar} fill="#000" />);"##,
            ),
            (
                "main.tsx",
                r##"import Strap from "./strap.tsx";
export default (
  <Composition id="c" width={400} height={400}>
    <Part id="late" start={1}>
      <Strap id="s" x={100} y={300} name="Ada Lovelace" />
    </Part>
  </Composition>
);"##,
            ),
        ]);
        let out = compile_parts_of(files);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        // at 1.5 s: the group's own time is 0.5, so the bar is 35 high and the row 55; the text (12 characters at
        // 0.55 em of 20) is 132 wide, the row 10 + 10 + 132 + 10 = 162
        let items = comp.frame(1.5).items;
        let plate = items
            .iter()
            .find_map(|i| match i {
                Item::Box { w, h, .. } if *w > 100.0 => Some(((w * 1e6).round() / 1e6, *h)),
                _ => None,
            })
            .expect("the plate");
        assert_eq!(plate, (162.0, 35.0));
        let clip = items
            .iter()
            .find_map(|i| match i {
                Item::Push { clip: Some(c), .. } => Some(c.map(|v| (v * 1e6).round() / 1e6)),
                _ => None,
            })
            .expect("the wipe");
        assert_eq!(clip, [81.0, 55.0]);
    }

    #[test]
    fn a_text_counts_its_value() {
        let src = r##"export default (
  <Composition id="c" width={400} height={200}>
    <Text id="n" text="{}%" value={[{ at: 0, value: 0 }, { at: 1, value: 100 }]} />
  </Composition>
);"##;
        let comp = compile(src).comp.unwrap();
        let words = |t: f64| match &comp.frame(t).items[0] {
            Item::Text { text, .. } => text.clone(),
            _ => unreachable!(),
        };
        assert_eq!(words(0.0), "0%");
        assert_eq!(words(0.5), "50%");
        assert_eq!(words(1.0), "100%");
    }

    #[test]
    fn a_texts_runs_of_white_space_show_as_one_space_as_the_stage_shows_them() {
        let src = "export default (
  <Composition id=\"c\" width={400} height={200}>
    <Text id=\"n\" text=\"场景   >  intro\u{3000}·\u{a0}f66\" mark=\">  intro\" />
  </Composition>
);";
        let comp = compile(src).comp.unwrap();
        let Item::Text { text, mark, .. } = &comp.frame(0.0).items[0] else {
            unreachable!()
        };
        assert_eq!(text, "场景 > intro\u{3000}·\u{a0}f66");
        assert_eq!(collapse_spaces("  a \t b  \r\n  c  "), "a b\nc");
        assert_eq!(mark.map(|[a, b]| &text[a..b]), Some("> intro"));
    }

    #[test]
    fn between_parts_a_rows_children_evenly() {
        let src = r##"export default (
  <Composition id="c" width={400} height={200}>
    <Row id="r" w={300} justify="between">
      <Rect id="a" w={50} h={20} fill="#000" />
      <Rect id="b" w={50} h={20} fill="#000" />
      <Rect id="z" w={50} h={20} fill="#000" />
    </Row>
  </Composition>
);"##;
        let xs = |src: &str| -> Vec<f64> {
            let f = compile(src).comp.unwrap().frame(0.0);
            f.items
                .iter()
                .filter_map(|i| match i {
                    Item::Box { place, .. } => Some(place.x),
                    _ => None,
                })
                .collect()
        };
        assert_eq!(xs(src), vec![25.0, 150.0, 275.0]);
        // each side padded on its own: 300 − 20 − 10 − 150 leaves 120, 60 in each gap
        let padded = src.replace("w={300}", "w={300} paddingLeft={20} paddingRight={10}");
        assert_eq!(xs(&padded), vec![45.0, 155.0, 265.0]);
    }

    #[test]
    fn paths_combine_and_offset() {
        let area = |p: &BezPath| kurbo::Shape::area(p).abs();
        let sq = |x: f64| {
            contours(
                &kurbo::Shape::to_path(&kurbo::Rect::new(x, 0.0, x + 10.0, 10.0), 0.1),
                kurbo::Affine::IDENTITY,
            )
        };
        let (a, b) = (sq(0.0), sq(5.0));
        assert!((area(&boolean(Kind::Union, &[a.clone(), b.clone()])) - 150.0).abs() < 1e-6);
        assert!((area(&boolean(Kind::Intersect, &[a.clone(), b.clone()])) - 50.0).abs() < 1e-6);
        assert!((area(&boolean(Kind::Subtract, &[a.clone(), b.clone()])) - 50.0).abs() < 1e-6);
        assert!((area(&boolean(Kind::Xor, &[a.clone(), b])) - 100.0).abs() < 1e-6);
        let square = kurbo::Shape::to_path(&kurbo::Rect::new(0.0, 0.0, 10.0, 10.0), 0.1);
        // grown by 1 with round corners: 10² + 4·10 + π
        assert!((area(&offset(&square, 1.0)) - (140.0 + std::f64::consts::PI)).abs() < 0.05);
        assert!((area(&offset(&square, -1.0)) - 64.0).abs() < 1e-6);

        let src = r##"export default (
  <Composition id="c" width={200} height={200}>
    <Subtract id="ring" fill="#000">
      <Ellipse id="o" w={100} h={100} />
      <Text id="oops" text="no" />
    </Subtract>
  </Composition>
);"##;
        let out = compile(src);
        assert!(
            out.diagnostics.iter().any(|d| d.code == "not-a-path"),
            "{:#?}",
            out.diagnostics
        );
    }

    #[test]
    fn a_component_reads_its_strings_names_its_steps_and_times_each_unit() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "card.tsx",
                r##"export const params = {
  title: { type: "string", default: "Make it move" },
  kicker: { type: "string", default: "" },
  side: { type: "string", default: "left" },
};
export default () => (
  <Column id="block" gap={10}>
    <Text id="kicker" text={kicker} size={20} when={!empty(kicker)} />
    <Rect id="long" w={len(title) > 14 ? 80 : 128} h={10} fill="#000" />
    <Rect id="cjk" w={cjk(title) ? 1 : 2} h={10} fill="#000" />
    <Rect id="counts" w={words(title) * 100 + unitsOf(title)} h={10} fill="#000" />
    <Rect id="side" w={side === "right" ? 2 : 1} h={side !== "left" ? 2 : 1} fill="#000" />
    <Rect id="timed" w={(t) => ease("out(2)", t - 1, 2) * 100} h={(t) => ease("{md.sys.motion.spring.expressive.spatial.fast}", t - 1, 99)} fill="#000" />
    <Rect id="eased" w={t => { const k = clamp(t, 0, 1); const k2 = k * k; return k2 * 100; }} h={10} fill="#000" />
    <Rect id="wig" w={t => 100 + wiggle(2, 10)} h={10} fill="#000" />
    <Text id="title" text={title} size={40} split="auto" unitOpacity={(t, u, units) => u / units} />
  </Column>
);"##,
            ),
            (
                "main.tsx",
                r##"import Card from "./card.tsx";
export default (
  <Composition id="c" width={400} height={400}>
    <Card id="en" x={100} y={200} title="A rather long title here" />
    <Card id="zh" x={300} y={200} title="让它动起来" kicker="第一章" side="right" />
    <Card id="mixed" x={300} y={300} title="MOGA 让 it move" />
  </Composition>
);"##,
            ),
        ]);
        let read = |p: &str| files.get(p).map(|s| s.to_string());
        let out = compile_files("main.tsx", &read);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        fn find<'a>(ns: &'a [Node], id: &str) -> Option<&'a Node> {
            ns.iter().find_map(|n| {
                if n.id == id {
                    Some(n)
                } else {
                    find(&n.children, id)
                }
            })
        }
        let node = |id: &str| find(&comp.nodes, id).unwrap_or_else(|| panic!("no {id}"));
        let at = |t: f64| At {
            t,
            ..Default::default()
        };
        // the string parameters, read when an instance fills them in
        assert_eq!(node("en/long").num("w", at(0.0), 0.0), 80.0);
        assert_eq!(node("zh/long").num("w", at(0.0), 0.0), 128.0);
        assert_eq!(node("en/cjk").num("w", at(0.0), 0.0), 2.0);
        assert_eq!(node("zh/cjk").num("w", at(0.0), 0.0), 1.0);
        // words, and units: each word and each Chinese character
        assert_eq!(node("en/counts").num("w", at(0.0), 0.0), 505.0);
        assert_eq!(node("zh/counts").num("w", at(0.0), 0.0), 5.0);
        assert_eq!(node("mixed/counts").num("w", at(0.0), 0.0), 304.0);
        // an ease over seconds: a curve over its duration, a spring as long as it settles
        assert!((node("en/timed").num("w", at(2.0), 0.0) - 75.0).abs() < 1e-9);
        assert_eq!(node("en/timed").num("w", at(0.5), 0.0), 0.0);
        let spring = |t: f64| node("en/timed").num("h", at(t), 0.0);
        assert!(
            spring(1.2) > 1.0,
            "a fast spring swings past {}",
            spring(1.2)
        );
        assert_eq!(spring(3.0), 1.0);
        // a string parameter compared with a string
        assert_eq!(node("en/side").num("w", at(0.0), 0.0), 1.0);
        assert_eq!(node("en/side").num("h", at(0.0), 0.0), 1.0);
        assert_eq!(node("zh/side").num("w", at(0.0), 0.0), 2.0);
        assert_eq!(node("zh/side").num("h", at(0.0), 0.0), 2.0);
        assert!(!node("en/kicker").drawn(at(0.0)) && node("zh/kicker").drawn(at(0.0)));
        // named steps
        assert!((node("en/eased").num("w", at(0.5), 0.0) - 25.0).abs() < 1e-9);
        // a wiggle stays within its amplitude, moves, and is the same every run
        let w: Vec<f64> = (0..40)
            .map(|k| node("en/wig").num("w", at(k as f64 * 0.1), 0.0))
            .collect();
        assert!(w.iter().all(|v| (90.0..=110.0).contains(v)));
        assert!(w.iter().any(|v| (v - w[0]).abs() > 1.0));
        assert_eq!(w[7], node("en/wig").num("w", at(0.7), 0.0));
        // "auto" splits English by word and Chinese by character; each unit timed by its own index
        let units = |id: &str| node(id).units(at(1.0));
        assert_eq!(units("en/title").len(), 5);
        assert_eq!(units("zh/title").len(), 5);
        assert_eq!(units("en/title")[2].opacity, 0.4);
        // mixed: each word, and each Chinese character, as the stage's masked lines split it
        assert_eq!(units("mixed/title").len(), 4);
        // the English card draws no kicker: three texts in all (its title, and the Chinese kicker and title), and the
        // mixed card's title
        let texts = comp
            .frame(0.0)
            .items
            .iter()
            .filter(|i| matches!(i, Item::Text { .. }))
            .count();
        assert_eq!(texts, 4);
    }

    #[test]
    fn any_outlines_morph_into_one_another() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "lib/blob.tsx",
                r##"export const params = { size: { type: "number", default: 100 } };
export default () => (<Path id="outline" scale={size / 100} d="M-50 0 C-50 -60 50 -60 50 0 C50 60 -50 60 -50 0 Z" />);"##,
            ),
            (
                "main.tsx",
                r##"import Blob from "./lib/blob.tsx";
export default (
  <Composition id="c" width={400} height={400}>
    <Morph id="m" x={200} y={200} fill="#000" progress={t => t}>
      <Rect id="square" w={100} h={100} />
      <Blob id="blob" size={200} />
      <Path id="tri" d="M0 -50 L50 50 L-50 50 Z" />
    </Morph>
  </Composition>
);"##,
            ),
        ]);
        let read = |p: &str| files.get(p).map(|s| s.to_string());
        let out = compile_files("main.tsx", &read);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let path_at = |t: f64| match &comp.frame(t).items[0] {
            Item::Geometry { path, .. } => path.clone(),
            other => panic!("{other:?}"),
        };
        let size = |t: f64| kurbo::Shape::bounding_box(path_at(t).as_ref()).width();
        // the square at 0, the component (a placed group, at twice its size) at 1, the triangle at 2
        assert!((size(0.0) - 100.0).abs() < 1e-6);
        assert!((size(1.0) - 200.0).abs() < 1e-6, "{}", size(1.0));
        assert!((size(2.0) - 100.0).abs() < 1e-6);
        let half = size(0.5);
        assert!(half > 100.0 && half < 200.0, "{half}");
        // at rest the shape is the very path a lone element would draw, so it is drawn like one
        assert!(Arc::ptr_eq(&path_at(1.0), &path_at(1.0)));

        // path data is checked where it is written; a morph takes only outlines
        let bad = compile(
            r##"export default (
  <Composition id="c" width={400} height={400}>
    <Path id="p" d="M0 0 Q" fill="#000" />
    <Morph id="m"><Rect id="r" /><Text id="t" text="no" /></Morph>
  </Composition>
);"##,
        );
        let codes: Vec<_> = bad.diagnostics.iter().map(|d| (d.code, d.line)).collect();
        assert!(codes.contains(&("bad-path", 3)), "{codes:?}");
        assert!(codes.contains(&("not-a-path", 4)), "{codes:?}");
        // and the old built-in shapes are gone: shapes come from paths and components
        let gone = compile(&FILM.replace("<Rect id=\"card\"", "<Box id=\"card\""));
        assert!(gone.diagnostics.iter().any(|d| d.code == "unknown-element"));
    }

    #[test]
    fn compositions_nest_with_their_own_time_and_a_camera_sees_depth() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "shot.tsx",
                r##"export default (
  <Composition id="shot" width={400} height={200} duration={2} background="#fff">
    <Rect id="bar" x={200} y={100} w={t => 100 + 100 * t} h={20} fill="#000" />
  </Composition>
);"##,
            ),
            (
                "main.tsx",
                r##"import Shot from "./shot.tsx";
export default (
  <Composition id="film" width={1000} height={1000}>
    <Part id="cut" time={t => max(0, t - 1) * 2}>
      <Shot id="s" />
    </Part>
    <Camera id="cam" lens={1000} z={1000} />
    <Rect id="far" x={0} y={0} z={-1000} w={50} h={50} fill="#f00" />
    <Rect id="near" x={0} y={0} z={500} w={60} h={60} fill="#00f" />
  </Composition>
);"##,
            ),
        ]);
        let out = compile_parts_of(files);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let boxes = |t: f64| -> Vec<(f64, f64, f64)> {
            comp.frame(t)
                .items
                .iter()
                .filter_map(|i| match i {
                    Item::Box { w, place, .. } => Some((*w, place.x, place.scale)),
                    _ => None,
                })
                .collect()
        };
        // a nested composition draws its ground and its own time: before its start it holds its first frame, then
        // runs at double speed
        // (depth orders the far one first, then the nested composition, then the near one)
        let b = boxes(0.5);
        assert_eq!(
            b.iter().map(|b| b.0).collect::<Vec<_>>(),
            [50.0, 400.0, 100.0, 60.0]
        );
        assert_eq!(boxes(1.25)[2].0, 150.0);
        // and is clipped to its box
        assert!(comp.frame(0.5).items.iter().any(
            |i| matches!(i, Item::Push { clip: Some([w, h]), .. } if *w == 400.0 && *h == 200.0)
        ));
        // the camera: the far one half size, the near one twice, both at the frame's centre, near drawn last
        let b = boxes(0.0);
        let (far, near) = (b[0], b[3]);
        assert_eq!((far.1, far.2), (500.0, 0.5));
        assert_eq!((near.1, near.2), (500.0, 2.0));
        // past its 2 s the nested composition is gone
        assert_eq!(boxes(3.0).len(), 2);
    }

    #[test]
    fn components_are_imported_and_placed_with_their_parameters() {
        let files: HashMap<&str, &str> = HashMap::from([
            (
                "parts/dot.tsx",
                r##"export const params = {
  size: { type: "number", default: 10, min: 0, max: 100, group: "Shape", id: "p-size" },
  color: { type: "color", default: "#000" },
};
export default () => (<Group id="root"><Ellipse id="disc" w={size * 2} h={size * 2} fill={color} rotate={t => t * size} /></Group>);"##,
            ),
            (
                "main.tsx",
                r##"import Dot from "./parts/dot.tsx";
export default (
  <Composition id="c" width={200} height={200}>
    <Dot id="a" x={50} size={[{ at: 0, value: 10 }, { at: 1, value: 30 }]} color="#f00" opacity={0.5} />
    <Dot id="b" x={150} />
  </Composition>
);"##,
            ),
        ]);
        let read = |p: &str| files.get(p).map(|s| s.to_string());
        let out = compile_files("main.tsx", &read);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        assert_eq!(comp.nodes[0].children[0].children[0].id, "a/disc");
        let f = comp.frame(0.5);
        let geo: Vec<_> = f
            .items
            .iter()
            .filter_map(|i| match i {
                Item::Geometry {
                    place, path, fill, ..
                } => Some((
                    place.rotate,
                    kurbo::Shape::bounding_box(path.as_ref()).width(),
                    fill.clone(),
                )),
                _ => None,
            })
            .collect();
        // a: size keyed 10 → 30, 20 at 0.5 s; b: the default, 10
        assert_eq!(geo[0], (10.0, 40.0, Some("#f00".into())));
        assert_eq!(geo[1].1, 20.0);
        assert_eq!(geo[1].2.as_deref(), Some("#000"));

        // the component alone: its interface, as the timeline shows it
        let alone = compile_files("parts/dot.tsx", &read);
        assert_eq!(alone.params[0].id, "p-size");
        assert_eq!(alone.params[1].ty, Type::Color);

        // a misspelt parameter, a missing file, a cycle
        let mut bad = files.clone();
        let typo = files["main.tsx"].replace("color=\"#f00\"", "colr=\"#f00\"");
        bad.insert("main.tsx", &typo);
        let read = |p: &str| bad.get(p).map(|s| s.to_string());
        let codes: Vec<_> = compile_files("main.tsx", &read)
            .diagnostics
            .iter()
            .map(|d| (d.code, d.suggestion.clone()))
            .collect();
        assert!(
            codes.contains(&("unknown-prop", Some("did you mean `color`?".into()))),
            "{codes:?}"
        );

        let cyc: HashMap<&str, &str> = HashMap::from([
            (
                "main.tsx",
                "import A from \"./a.tsx\";\nexport default (<Composition id=\"c\"><A id=\"a\" /></Composition>);",
            ),
            (
                "a.tsx",
                "import B from \"./b.tsx\";\nexport default () => (<Group id=\"r\"><B id=\"b\" /></Group>);",
            ),
            (
                "b.tsx",
                "import A from \"./a.tsx\";\nexport default () => (<Group id=\"r\"><A id=\"a\" /></Group>);",
            ),
        ]);
        let read = |p: &str| cyc.get(p).map(|s| s.to_string());
        let d = compile_files("main.tsx", &read).diagnostics;
        let cycle = d
            .iter()
            .find(|d| d.code == "import-cycle")
            .expect("a cycle");
        assert_eq!(cycle.file.as_deref(), Some("b.tsx"));
        assert!(
            cycle.message.contains("a.tsx → b.tsx → a.tsx"),
            "{}",
            cycle.message
        );
        let read = |p: &str| (p == "main.tsx").then(|| files["main.tsx"].to_string());
        assert!(
            compile_files("main.tsx", &read)
                .diagnostics
                .iter()
                .any(|d| d.code == "missing-file")
        );
    }

    #[test]
    fn every_layer_has_its_own_time_and_counts_its_values_from_its_start() {
        let src = r##"export default (
  <Composition id="c" width={200} height={200} fps={10} duration={4}>
    <Rect id="r" start={1} duration={2} w={[{ at: 0, value: 10 }, { at: 1, value: 30 }]} h={10} fill="#fff" />
    <Ellipse id="e" start={2} w={(t) => 10 + t * 10} h={10} fill="#fff" />
  </Composition>
);"##;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let comp = &comp;
        let boxes = |t: f64| -> Vec<f64> {
            comp.frame(t)
                .items
                .iter()
                .filter_map(|i| match i {
                    Item::Box { w, .. } => Some(*w),
                    _ => None,
                })
                .collect()
        };
        // before its start and from its end it is not drawn; its keys count from its own start
        assert!(boxes(0.5).is_empty());
        assert_eq!(boxes(1.0), [10.0]);
        assert_eq!(boxes(2.0), [30.0]);
        assert!(boxes(3.0).is_empty());
        // an expression's `t` is its own time too
        assert_eq!(comp.value_at("e", "w", 2.5), Some(serde_json::json!(15.0)));
        assert_eq!(comp.value_at("r", "w", 1.5), Some(serde_json::json!(20.0)));
        // what a layer holds counts from its start too
        let row = compile(
            r##"export default (
  <Composition id="c" width={200} height={200} fps={10} duration={4}>
    <Row id="row" start={1}>
      <Rect id="a" w={[{ at: 0, value: 10 }, { at: 1, value: 30 }]} h={10} fill="#fff" />
    </Row>
  </Composition>
);"##,
        )
        .comp
        .unwrap();
        assert_eq!(row.value_at("a", "w", 1.5), Some(serde_json::json!(20.0)));
        // a node in a layer has none: its layer's
        let node = compile(
            r##"export default (
  <Composition id="c" width={200} height={200} fps={10} duration={4}>
    <Layer id="l">
      <Rect id="r" start={1} w={10} h={10} fill="#fff" />
      <Draw id="draw" in={[ref("r")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
  </Composition>
);"##,
        );
        assert!(
            node.diagnostics.iter().any(|d| d.code == "time-on-node"),
            "{:#?}",
            node.diagnostics
        );
    }

    #[test]
    fn a_group_in_an_outline_gives_its_shapes_its_own_time() {
        let at = |body: &str| {
            let src = format!(
                r##"export default (
  <Composition id="c" width={{200}} height={{200}} fps={{10}} duration={{4}}>
    <Union id="u" fill="#fff">{body}</Union>
  </Composition>
);"##
            );
            let out = compile(&src);
            assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
            format!("{:?}", out.comp.unwrap().frame(1.5).items)
        };
        assert_eq!(
            at(
                r#"<Part id="g" start={1}><Rect id="r" w={[{ at: 0, value: 10 }, { at: 1, value: 30 }]} h={10} /></Part>"#
            ),
            at(r#"<Rect id="r" w={20} h={10} />"#)
        );
    }

    #[test]
    fn layer_log_steps_the_switch_and_preset_but_eases_strength() {
        let src = r#"export default (
          <Composition id="c" width={100} height={100} fps={24} duration={4}>
            <Video id="v" src="c.mp4" logEnabled={[{at:0,value:true},{at:2,value:false}]}
              logPreset={[{at:0,value:"inherit"},{at:1,value:"applelog"}]}
              logStrength={[{at:0,value:0},{at:2,value:100,ease:"linear"}]} />
          </Composition>);"#;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        for (at, preset, amount) in [
            (0.5, None, 0.25),
            (1., Some("applelog"), 0.5),
            (2., Some("applelog"), 0.),
        ] {
            let frame = comp.frame(at);
            let Item::Video { log, .. } = &frame.items[0] else {
                panic!()
            };
            assert_eq!(log.preset.as_deref(), preset);
            assert!((log.strength - amount).abs() < 1e-6);
        }
        assert!(compile(&src.replace("applelog", "made-up")).errors() > 0);
    }

    #[test]
    fn layer_cst_holds_its_spaces_and_switch_but_eases_strength() {
        let src = r#"export default (
          <Composition id="c" width={100} height={100} fps={24} duration={4}>
            <Video id="v" src="c.mp4" cstTarget={[{at:0,value:"working"},{at:1,value:"logc3-awg3"}]}
              cstEnabled={[{at:0,value:true},{at:3,value:false}]}
              cstStrength={[{at:0,value:0},{at:2,value:100,ease:"linear"}]} />
            <Image id="i" src="p.png" />
          </Composition>);"#;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        for (at, target, amount) in [
            (0.5, None, 0.25),
            (1., Some("logc3-awg3"), 0.5),
            (2.5, Some("logc3-awg3"), 1.),
            (3., Some("logc3-awg3"), 0.),
            // backwards: a frame depends only on its time
            (1.5, Some("logc3-awg3"), 0.75),
        ] {
            let frame = comp.frame(at);
            let Item::Video { cst, .. } = &frame.items[0] else {
                panic!()
            };
            assert_eq!(cst.as_ref().map(|c| c.target.as_str()), target, "at {at}");
            if let Some(c) = cst {
                assert_eq!(c.source, "working");
                assert!(
                    (c.strength - amount).abs() < 1e-6,
                    "at {at}: {}",
                    c.strength
                );
            }
            let Item::Image { cst, .. } = &frame.items[1] else {
                panic!()
            };
            assert!(cst.is_none());
        }
        assert!(compile(&src.replace("logc3-awg3", "logc9")).errors() > 0);
        assert_eq!(
            compile(&src.replace("logc3-awg3", "ocio:ACEScct")).errors(),
            0
        );
        assert!(compile(&src.replace("logc3-awg3", "ocio: ")).errors() > 0);
    }

    #[test]
    fn a_cst_source_that_decodes_refuses_a_layer_that_already_decodes_the_file() {
        let layer = |attrs: &str| {
            compile(&format!(
                r#"export default (
          <Composition id="c" width={{100}} height={{100}} fps={{24}} duration={{4}}>
            <Video id="v" src="c.mp4" {attrs} />
          </Composition>);"#
            ))
        };
        let twice = layer(r#"logPreset="applelog" cstSource="slog3-sgamut3cine""#);
        assert!(
            twice
                .diagnostics
                .iter()
                .any(|d| d.code == "cst-double-decode"),
            "{:?}",
            twice.diagnostics
        );
        let keyed = layer(
            r#"logPreset={[{at:0,value:"inherit"},{at:2,value:"applelog"}]} cstSource="logc3-awg3""#,
        );
        assert!(keyed.errors() > 0);
        // a configuration's space decodes the file's codes as a camera's does, as a source or as a preset
        for twice in [
            r#"logPreset="applelog" cstSource="ocio:camera log""#,
            r#"logPreset="ocio:camera log" cstSource="logc3-awg3""#,
        ] {
            assert!(layer(twice).errors() > 0, "{twice}");
        }
        for fine in [
            r#"logPreset="applelog" cstTarget="logc3-awg3""#,
            r#"logPreset="ocio:camera log" cstTarget="ocio:camera log""#,
            r#"cstSource="ocio:camera log" cstTarget="logc3-awg3""#,
            r#"logPreset="applelog" logEnabled={false} cstSource="logc3-awg3""#,
            r#"cstSource="logc3-awg3""#,
        ] {
            assert_eq!(layer(fine).errors(), 0, "{fine}");
        }
    }

    #[test]
    fn a_video_picks_its_still_from_time() {
        let src = r##"export default (
  <Composition id="c" width={200} height={200} fps={25}>
    <Video id="v" src="clip.mp4" w={100} h={100} start={0.5} offset={1} speed={2} fit="contain" />
    <Image id="p" src="pic.png" w={100} h={100} fit="cover" />
  </Composition>
);"##;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let still = |t: f64| match &comp.frame(t).items[0] {
            Item::Video { still, fps, .. } => (*still, *fps),
            other => panic!("{other:?}"),
        };
        // before it starts it is not there (its own time); then (offset + (t − start) · speed) · fps
        assert!(matches!(&comp.frame(0.0).items[0], Item::Image { .. }));
        assert_eq!(still(0.5), (25, 25.0));
        assert_eq!(still(1.5), (75, 25.0));
        let typo = compile(&src.replace("fit=\"cover\"", "fit=\"cuver\""));
        assert!(
            typo.diagnostics
                .iter()
                .any(|d| d.suggestion.as_deref() == Some("did you mean \"cover\"?"))
        );
    }

    #[test]
    fn a_keyed_speed_ramps_and_holds_the_source_rather_than_jumping() {
        // 1× until 1 s, ramping linearly to 3× at 2 s, held at 0 (a freeze) from 3 s to 4 s, then 1×
        let src = r##"export default (
  <Composition id="c" width={200} height={200} fps={10} duration={6}>
    <Video id="v" src="clip.mp4" w={100} h={100} speed={[{ at: 1, value: 1 }, { at: 2, value: 3, ease: "linear" }, { at: 3, value: 0, ease: "hold" }, { at: 4, value: 1, ease: "hold" }]} />
  </Composition>
);"##;
        let out = compile(src);
        assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let still = |t: f64| match &comp.frame(t).items[0] {
            Item::Video { still, .. } => *still,
            other => panic!("{other:?}"),
        };
        // source seconds: 1 at 1 s; 1.75 at 1.5 s (half the ramp, from 1× to 2×); 3 at 2 s; 3× to 6 at 3 s; held
        // at 6 until 4 s; then 1× on
        let want = [
            (1.0, 10),
            (1.5, 17),
            (2.0, 30),
            (2.5, 45),
            (3.0, 60),
            (3.5, 60),
            (3.9, 60),
            (5.0, 70),
        ];
        for (t, n) in want {
            assert_eq!(still(t), n, "at {t} s");
        }
        // a time remap shows the time it is given, whatever its speed
        let speed = &src[src.find("speed={").unwrap()..src.find("]}").unwrap() + 2];
        let remap =
            compile(&src.replace(speed, "time={[{ at: 0, value: 2 }, { at: 2, value: 2 }]}"));
        assert_eq!(remap.errors(), 0, "{:#?}", remap.diagnostics);
        let comp = remap.comp.unwrap();
        assert!(matches!(
            comp.frame(1.0).items[0],
            Item::Video { still: 20, .. }
        ));
    }

    /// Words a component gives on to one inside it reach what that one works out from them: a condition, a colour
    /// picked by it, each item of a list, a word of the list by its place, and through a third component as well. What
    /// is drawn is what is drawn when they are given it directly.
    #[test]
    fn words_given_through_components_are_read_where_they_end() {
        const PARAMS: &str = r##"export const params = {
  look: { type: 'string', default: 'plain' },
  words: { type: 'list', default: ['none'] },
  n: { type: 'number', default: 1 },
};
"##;
        let leaf = format!(
            r##"{PARAMS}export default () => (
  <Group id="leaf">
    <Rect id="pill" when={{look === 'pill'}} w={{11}} h={{n}} fill={{look === 'pill' ? '#ff0000' : '#00ff00'}} />
    <Rect id="plain" when={{look === 'plain'}} w={{22}} h={{n}} fill="#fff" />
    <Rect id="count" w={{words.length * 10}} h={{sum(words, (w, j) => (w === 'two' ? 3 : 5))}} fill="#fff" />
    {{words.map((word, i) => (
      <Text id="word" text={{word}} when={{word === 'two' || look === 'pill'}} y={{i * 20}} size={{20}} />
    ))}}
  </Group>
);"##
        );
        let through = |tag: &str, from: &str, on: &str| {
            format!(
                r##"import {tag} from './{from}.tsx';
{PARAMS}export default () => (
  <Group id="{from}-in">
    {{words.map((w, i) => (
      <{tag} id="each" look={{look}} words={{words}} n={{n + i}} y={{i * 100}} />
    ))}}
    <{tag} id="one" {on} />
  </Group>
);"##
            )
        };
        let mid = through("Leaf", "leaf", "look={look} words={words} n={n * 2}");
        let far = through("Mid", "mid", "look={look} words={words} n={n * 2}");
        let film = |tag: &str, from: &str, more: &str| {
            format!(
                r##"import {tag} from './{from}.tsx';
export default (<Composition id="f" width={{100}} height={{100}} fps={{30}} duration={{1}}>{more}</Composition>);"##
            )
        };
        let boxes = |main: String| {
            let out = compile_files("main.tsx", &|p| match p {
                "main.tsx" => Some(main.clone()),
                "leaf.tsx" => Some(leaf.clone()),
                "mid.tsx" => Some(mid.clone()),
                "far.tsx" => Some(far.clone()),
                _ => None,
            });
            let c = out.comp.unwrap_or_else(|| panic!("{:#?}", out.diagnostics));
            // what is drawn, each with how far down the groups around it put it
            let (mut down, mut seen) = (vec![0.0], vec![]);
            for item in c.frame(0.0).items {
                match item {
                    Item::Push { matrix, .. } => down.push(down[down.len() - 1] + matrix[5]),
                    Item::Pop => {
                        down.pop();
                    }
                    item => seen.push(format!("{} {item:?}", down[down.len() - 1])),
                }
            }
            seen.sort();
            assert!(seen.len() > 3, "{seen:?}");
            seen
        };
        for (look, words) in [
            ("pill", "['one', 'two', 'three']"),
            ("plain", "['two', 'four']"),
        ] {
            let leaf_of = |id: &str, n: &str, y: &str| {
                format!(
                    r##"<Leaf id="{id}" look="{look}" words={{{words}}} n={{{n}}} y={{{y}}} />"##
                )
            };
            let count = words.matches(',').count() + 1;
            let mid_of = |at: usize, n: usize, y: usize| -> String {
                (0..count)
                    .map(|i| {
                        leaf_of(
                            &format!("a{at}-{i}"),
                            &format!("{}", n + i),
                            &format!("{}", y + i * 100),
                        )
                    })
                    .chain([leaf_of(
                        &format!("b{at}"),
                        &format!("{}", n * 2),
                        &format!("{y}"),
                    )])
                    .collect()
            };
            let direct = boxes(film("Leaf", "leaf", &mid_of(0, 5, 0)));
            let given = format!(r##"look="{look}" words={{{words}}} n={{5}}"##);
            assert_eq!(
                boxes(film("Mid", "mid", &format!(r##"<Mid id="m" {given} />"##))),
                direct,
                "{look} through one"
            );
            let direct: String = (0..count)
                .map(|i| mid_of(i, 5 + i, i * 100))
                .chain([mid_of(99, 10, 0)])
                .collect();
            assert_eq!(
                boxes(film("Far", "far", &format!(r##"<Far id="m" {given} />"##))),
                boxes(film("Leaf", "leaf", &direct)),
                "{look} through two"
            );
        }
    }

    #[test]
    fn a_component_parameter_named_as_a_layer_switch_is_its_parameter() {
        // the library's components that name a parameter `label`: each compiles, and its instance's label is that
        // parameter's text, not a label colour
        for (file, tag) in [
            ("components/stat-tile.tsx", "StatTile"),
            ("data-motion/count-up.tsx", "CountUp"),
            ("data-motion/ring-stat.tsx", "RingStat"),
            ("data-motion/unit-grid.tsx", "UnitGrid"),
            ("industrial-ui/record-list.tsx", "RecordList"),
            ("industrial-ui/screen-card.tsx", "ScreenCard"),
            ("industrial-ui/shutter-wipe.tsx", "ShutterWipe"),
            ("industrial-ui/terminal-card.tsx", "TerminalCard"),
        ] {
            let library = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../library");
            let component = library.join(file);
            let src = std::fs::read_to_string(&component).unwrap();
            let main = format!(
                "import {tag} from \"./c.tsx\";\nexport default (\n  <Composition id=\"m\" width={{640}} height={{360}} fps={{30}} duration={{2}}>\n    <{tag} id=\"a\" label=\"Revenue\" />\n  </Composition>\n);\n"
            );
            let files: HashMap<&str, &str> =
                HashMap::from([("c.tsx", src.as_str()), ("main.tsx", main.as_str())]);
            // the files it is made of are in the folder beside it
            let out = compile_files("main.tsx", &|p: &str| {
                files
                    .get(p)
                    .map(|s| s.to_string())
                    .or_else(|| std::fs::read_to_string(component.with_file_name(p)).ok())
            });
            let errors: Vec<_> = out
                .diagnostics
                .iter()
                .filter(|d| d.severity == Severity::Error)
                .map(|d| format!("{}: {}", d.code, d.message))
                .collect();
            assert!(errors.is_empty(), "{file}: {errors:?}");
        }
    }

    #[test]
    fn the_layer_switches_turn_off_solo_and_silence() {
        let src = |extra: &str| {
            format!(
                r#"export default (
  <Composition id="c" width={{100}} height={{100}} duration={{2}}>
    <Rect id="a" w={{10}} h={{10}} {extra} />
    <Group id="g">
      <Rect id="in" w={{10}} h={{10}} />
      <Audio id="song" src="song.mp3" />
    </Group>
    <Rect id="b" w={{10}} h={{10}} label="teal" locked={{true}} />
  </Composition>
);"#
            )
        };
        fn find<'a>(ns: &'a [Node], id: &str) -> Option<&'a Node> {
            ns.iter().find_map(|n| {
                if n.id == id {
                    Some(n)
                } else {
                    find(&n.children, id)
                }
            })
        }
        let shown = |extra: &str| {
            let out = compile(&src(extra));
            assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
            let comp = out.comp.unwrap();
            let at = At::default();
            ["a", "g", "in", "b"]
                .iter()
                .filter(|id| find(&comp.nodes, id).unwrap().drawn(at))
                .map(|s| s.to_string())
                .collect::<Vec<_>>()
        };
        assert_eq!(shown(""), ["a", "g", "in", "b"]);
        assert_eq!(shown("off={true}"), ["g", "in", "b"]);
        // solo: only what is solo, in it, or holds it
        assert_eq!(shown("solo={true}"), ["a"]);
        let out = compile(&src("").replace(r#"<Rect id="in""#, r#"<Rect id="in" solo={true}"#));
        let comp = out.comp.unwrap();
        let drawn = |id: &str| find(&comp.nodes, id).unwrap().drawn(At::default());
        assert!(drawn("g") && drawn("in") && !drawn("a") && !drawn("b"));
        // the song in a group neither solo nor holding the solo one is not heard
        assert!(matches!(
            find(&comp.nodes, "song").unwrap().props.get("volume"),
            Some(Param::Fixed(Value::Num(v))) if *v == 0.0
        ));
        let muted =
            compile(&src("").replace(r#"<Group id="g">"#, r#"<Group id="g" muted={true}>"#));
        assert!(matches!(
            find(&muted.comp.unwrap().nodes, "song").unwrap().props.get("volume"),
            Some(Param::Fixed(Value::Num(v))) if *v == 0.0
        ));
    }

    #[test]
    fn a_layers_node_has_no_switches_and_a_label_is_a_label_colour() {
        let out = compile(
            r##"export default (
  <Composition id="c" width={100} height={100} duration={2}>
    <Layer id="l" off={true}>
      <Rect id="r" w={10} h={10} fill="#000" solo={true} />
      <Draw id="d" in={[ref("r")]} />
      <Output id="o" in={ref("d")} />
    </Layer>
    <Rect id="b" w={10} h={10} fill="#000" label="mauve" />
  </Composition>
);"##,
        );
        let codes: Vec<&str> = out.diagnostics.iter().map(|d| d.code).collect();
        assert!(codes.contains(&"switch-on-node"), "{codes:?}");
        assert!(codes.contains(&"switch-value"), "{codes:?}");
        assert_eq!(codes.len(), 2, "{:#?}", out.diagnostics);
    }

    /// Track compositions (timeline.md §1 to §3): `<Track>` is a folder of clips with its switches.
    const TRACKS: &str = r##"export default (
  <Composition id="c" timeline="tracks" width={100} height={100} duration={4}>
    <Track id="main">
      <Rect id="a" w={40} h={40} fill="#f00" start={0} duration={2} />
      <Rect id="b" w={30} h={30} fill="#0f0" start={2} duration={2} />
    </Track>
    <Track id="over" label="teal">
      <Ellipse id="e" w={20} h={20} fill="#00f" start={1} duration={2} />
    </Track>
    <Track id="music">
      <Audio id="song" src="song.mp3" start={0} duration={4} />
    </Track>
  </Composition>
);"##;

    fn found<'a>(ns: &'a [Node], id: &str) -> Option<&'a Node> {
        ns.iter().find_map(|n| {
            if n.id == id {
                Some(n)
            } else {
                found(&n.children, id)
            }
        })
    }

    #[test]
    fn a_track_composition_draws_what_its_clips_written_flat_draw() {
        let tracks = compile(TRACKS);
        assert_eq!(tracks.errors(), 0, "{:#?}", tracks.diagnostics);
        assert!(tracks.diagnostics.is_empty(), "{:#?}", tracks.diagnostics);
        let flat = compile(
            &TRACKS
                .replace(r#" timeline="tracks""#, "")
                .lines()
                .filter(|l| !l.contains("Track"))
                .collect::<Vec<_>>()
                .join("\n"),
        );
        assert_eq!(flat.errors(), 0, "{:#?}", flat.diagnostics);
        let (tracks, flat) = (tracks.comp.unwrap(), flat.comp.unwrap());
        for t in [0.0, 0.5, 1.5, 2.5, 3.5] {
            assert_eq!(
                format!("{:?}", tracks.frame(t).items),
                format!("{:?}", flat.frame(t).items),
                "at {t} s"
            );
        }
    }

    #[test]
    fn a_tracks_switches_leave_its_clips_out_and_silence_them() {
        let with = |track: &str, extra: &str| {
            let src = TRACKS.replace(
                &format!(r#"<Track id="{track}""#),
                &format!(r#"<Track id="{track}" {extra}"#),
            );
            let out = compile(&src);
            assert_eq!(out.errors(), 0, "{:#?}", out.diagnostics);
            out.comp.unwrap()
        };
        // each clip at a time inside it
        let drawn = |c: &Comp| {
            [("a", 1.0), ("b", 3.0), ("e", 2.0)]
                .into_iter()
                .filter(|(id, t)| {
                    found(&c.nodes, id).unwrap().drawn(At {
                        t: *t,
                        ..At::default()
                    })
                })
                .map(|(id, _)| id)
                .collect::<Vec<_>>()
        };
        let silent = |c: &Comp| {
            matches!(found(&c.nodes, "song").unwrap().props.get("volume"),
                Some(Param::Fixed(Value::Num(v))) if *v == 0.0)
        };
        let all = with("main", "");
        assert_eq!(drawn(&all), ["a", "b", "e"]);
        assert!(!silent(&all));
        let off = with("over", "off={true}");
        assert_eq!(drawn(&off), ["a", "b"]);
        assert!(!silent(&off));
        assert!(silent(&with("music", "off={true}")));
        // while a track is solo, only the solo tracks are drawn and heard
        let solo = with("main", "solo={true}");
        assert_eq!(drawn(&solo), ["a", "b"]);
        assert!(silent(&solo));
        let muted = with("music", "muted={true}");
        assert_eq!(drawn(&muted), ["a", "b", "e"]);
        assert!(silent(&muted));
        // lock and sync are for the operations: nothing drawn changes
        let kept = with("over", "locked={true} sync={false}");
        assert_eq!(drawn(&kept), ["a", "b", "e"]);
        assert!(!silent(&kept));
    }

    #[test]
    fn a_track_plays_one_clip_at_a_time_in_the_order_written() {
        let codes = |src: &str| {
            compile(src)
                .diagnostics
                .iter()
                .map(|d| (d.code, d.element.clone().unwrap_or_default()))
                .collect::<Vec<_>>()
        };
        let overlap = TRACKS.replace(
            r##"fill="#0f0" start={2} duration={2}"##,
            r##"fill="#0f0" start={1.5} duration={2.5}"##,
        );
        assert_eq!(codes(&overlap), [("track/overlap", "b".to_string())]);
        // a clip that starts on the frame the one before ends does not overlap it
        let touching = TRACKS.replace("start={2} duration={2}", "start={1.99} duration={2.01}");
        assert!(codes(&touching).is_empty(), "{:?}", codes(&touching));
        // written out of order: said, and the fix writes them in order
        let swapped = TRACKS.replace(
            r##"      <Rect id="a" w={40} h={40} fill="#f00" start={0} duration={2} />
      <Rect id="b" w={30} h={30} fill="#0f0" start={2} duration={2} />"##,
            r##"      <Rect id="b" w={30} h={30} fill="#0f0" start={2} duration={2} />
      <Rect id="a" w={40} h={40} fill="#f00" start={0} duration={2} />"##,
        );
        let out = compile(&swapped);
        assert_eq!(codes(&swapped), [("track/order", "a".to_string())]);
        assert_eq!(out.fixed.as_deref(), Some(TRACKS));
    }

    #[test]
    fn a_camera_or_a_grade_on_a_track_is_said_to_belong_to_a_layer_composition() {
        let src = r##"export default (
  <Composition id="c" timeline="tracks" width={100} height={100} duration={4}>
    <Track id="main">
      <Rect id="ground" w={100} h={100} fill="#000" />
    </Track>
    <Track id="look">
      <Grade id="warm" duration={2} />
      <Camera id="cam" start={2} duration={2} />
    </Track>
  </Composition>
);"##;
        let out = compile(src);
        let said: Vec<_> = out
            .diagnostics
            .iter()
            .filter(|d| d.code == "track/compositing")
            .map(|d| (d.severity, d.element.clone().unwrap_or_default()))
            .collect();
        assert_eq!(
            said,
            [
                (Severity::Warning, "warm".into()),
                (Severity::Warning, "cam".into())
            ]
        );
        // still drawn as written: nothing is lost
        assert!(out.comp.is_some());
    }

    #[test]
    fn a_wrapped_clip_is_on_its_track_for_the_time_inside_it() {
        // a nested composition put on a track: groups with no time of their own around the clock that has one
        let wrapped = |a: &str, b: &str| {
            format!(
                r##"export default (
  <Composition id="c" timeline="tracks" width={{100}} height={{100}} duration={{4}}>
    <Track id="main">
      <Rect id="ground" w={{100}} h={{100}} fill="#000" />
    </Track>
    <Track id="over">
      <Part id="nest" x={{50}} y={{50}}>
        <Part id="fit" x={{-50}} y={{-50}}>
          <Part id="clock" {a}>
            <Rect id="r" w={{10}} h={{10}} fill="#f00" />
          </Part>
        </Part>
      </Part>
      <Part id="nest-2" x={{50}} y={{50}}>
        <Part id="fit" x={{-50}} y={{-50}}>
          <Part id="clock" {b}>
            <Rect id="r" w={{10}} h={{10}} fill="#0f0" />
          </Part>
        </Part>
      </Part>
    </Track>
  </Composition>
);"##
            )
        };
        let codes = |src: &str| {
            compile(src)
                .diagnostics
                .iter()
                .map(|d| (d.code, d.element.clone().unwrap_or_default()))
                .collect::<Vec<_>>()
        };
        let apart = wrapped("start={0.5} duration={1}", "start={2} duration={1}");
        assert!(codes(&apart).is_empty(), "{:?}", codes(&apart));
        let over = wrapped("start={0.5} duration={2}", "start={2} duration={1}");
        assert_eq!(codes(&over), [("track/overlap", "nest-2".to_string())]);
    }

    #[test]
    fn the_main_track_says_where_it_shows_the_ground() {
        let gap = TRACKS.replace(
            r##"fill="#0f0" start={2} duration={2}"##,
            r##"fill="#0f0" start={2.5} duration={1}"##,
        );
        let said: Vec<_> = compile(&gap)
            .diagnostics
            .into_iter()
            .map(|d| (d.code, d.severity == Severity::Warning, d.message))
            .collect();
        assert_eq!(said.len(), 2, "{said:#?}");
        assert!(
            said.iter()
                .all(|(code, warning, _)| *code == "film/gap" && *warning)
        );
        assert!(
            said[0].2.contains("2 s to 2.5 s") && said[1].2.contains("3.5 s to 4 s"),
            "{said:#?}"
        );
        // a gap on another track shows what is under it: nothing to say
        let above = TRACKS.replace(r#"start={1} duration={2}"#, r#"start={2} duration={1}"#);
        assert!(compile(&above).diagnostics.is_empty());
    }

    #[test]
    fn tracks_are_only_straight_in_a_track_composition_and_hold_its_clips() {
        let code = |src: &str| {
            let out = compile(src);
            out.diagnostics.iter().map(|d| d.code).collect::<Vec<_>>()
        };
        // a track in a layer composition
        assert_eq!(
            code(&TRACKS.replace(r#" timeline="tracks""#, "")),
            ["track/place"; 3]
        );
        // a clip straight in a track composition
        let loose = TRACKS.replace(
            r#"    <Track id="over" label="teal">"#,
            "    <Rect id=\"loose\" w={10} h={10} />\n    <Track id=\"over\" label=\"teal\">",
        );
        assert_eq!(code(&loose), ["track/place"]);
        // a track in a track
        let nested = TRACKS.replace(
            r#"      <Audio id="song""#,
            "      <Track id=\"inner\" />\n      <Audio id=\"song\"",
        );
        assert_eq!(code(&nested), ["track/place"]);
        assert_eq!(
            code(&TRACKS.replace(r#"timeline="tracks""#, r#"timeline="edit""#))[0],
            "bad-value"
        );
        // a track has no place, time or effect of its own
        assert_eq!(
            code(&TRACKS.replace(r#"<Track id="main">"#, r#"<Track id="main" x={10}>"#)),
            ["unknown-prop"]
        );
        // notes and markers sit beside the tracks
        let noted = TRACKS.replace(
            r#"    <Track id="main">"#,
            "    <Marker id=\"m\" at={1} />\n    <Track id=\"main\">",
        );
        assert!(code(&noted).is_empty(), "{:?}", code(&noted));
    }

    #[test]
    fn words_are_drawn_in_the_language_compiled_in() {
        let files = |p: &str| {
            Some(
                match p {
                    "film/moga.json" => "{}",
                    "film/locales/en.json" => {
                        r#"{ "你好": "Hello", "再见": "Bye", "好": "", "新": "New", "一": "One", "你": "He" }"#
                    }
                    "film/locales/bad.json" => "[1]",
                    "film/compositions/main.tsx" => {
                        r##"import Badge from "../components/badge.tsx";
export default (
  <Composition id="main" width={100} height={100} fps={10} duration={2}>
    <Text id="title" text="你好" marks={[{ text: "你", color: "#f00" }]} />
    <Text id="keyed" text={[{ at: 0, value: "你好" }, { at: 1, value: "再见" }]} />
    <Text id="kept" text="好" />
    <Text id="blank" text=" " />
    <Badge id="own" tag="你好" />
    <Badge id="given" label="你好" tag="你好" items={["一", "二"]} />
  </Composition>
);"##
                    }
                    "film/components/badge.tsx" => {
                        r##"export const params = {
  label: { type: "string", default: "新", translate: true },
  items: { type: "list", default: ["一"], translate: true },
  tag: { type: "string", default: "" },
};
export default () => (
  <Group id="root">
    <Text id="label" text={label} />
    <Text id="tag" text={tag} />
    {items.map((item, i) => (
      <Text id="item" text={item} />
    ))}
  </Group>
);"##
                    }
                    _ => return None,
                }
                .to_owned(),
            )
        };
        let entry = "film/compositions/main.tsx";
        let said = |out: &Output, t: f64| -> Vec<String> {
            let frame = out.comp.as_ref().expect("compiles").frame(t);
            frame
                .flat_items()
                .iter()
                .filter_map(|i| match i {
                    Item::Text { text, .. } => Some(text.clone()),
                    _ => None,
                })
                .collect()
        };
        let own = compile_files(entry, &files);
        assert_eq!(own.errors(), 0, "{:?}", own.diagnostics);
        assert!(own.words.iter().all(|w| !w.missing));
        let en = compile_in(entry, Some("en"), &files);
        assert_eq!(en.errors(), 0, "{:?}", en.diagnostics);
        let (a, b) = (said(&own, 0.0), said(&en, 0.0));
        assert_eq!(a.len(), b.len());
        // each place it is written, a parameter that does not say `translate` left as it is
        let pairs: Vec<_> = a
            .iter()
            .map(String::as_str)
            .zip(b.iter().map(String::as_str))
            .collect();
        for want in [
            ("你好", "Hello"),
            ("新", "New"),
            ("一", "One"),
            ("二", "二"),
            ("好", "好"),
        ] {
            assert!(pairs.contains(&want), "{want:?} in {pairs:?}");
        }
        assert_eq!(
            pairs.iter().filter(|p| **p == ("你好", "你好")).count(),
            2,
            "{pairs:?}"
        );
        assert!(said(&en, 1.5).contains(&"Bye".to_owned()));
        assert_eq!(
            en.comp.as_ref().unwrap().frame(0.0).lang.as_deref(),
            Some("en")
        );
        // what has no translation, or an empty one, is said to be missing
        let mut missing: Vec<_> = en
            .words
            .iter()
            .filter(|w| w.missing)
            .map(|w| w.source.as_str())
            .collect();
        missing.sort();
        assert_eq!(missing, ["二", "好"]);
        assert!(en.words.iter().any(|w| w.source == "新"
            && w.path == "params/label"
            && w.file.as_deref().is_some_and(|f| f.ends_with("badge.tsx"))));
        // a language with no file, or one that is not translations, does not compile
        for lang in ["fr", "bad"] {
            let out = compile_in(entry, Some(lang), &files);
            assert_eq!(out.errors(), 1);
            assert!(out.comp.is_none());
        }
    }

    #[test]
    fn a_page_is_given_its_words_in_the_language_compiled_in() {
        let files = |p: &str| {
            Some(
                match p {
                    "moga.json" => "{}",
                    "locales/en.json" => r#"{ "你好": "Hello", "新": "New" }"#,
                    "compositions/main.tsx" => {
                        r#"export default (
  <Composition id="main" width={100} height={100} fps={10} duration={1}>
    <Html id="own" src="pages/a.html" w={10} h={10} />
    <Html id="given" src="pages/a.html" w={10} h={10} param:label="你好" param:code="你好" />
  </Composition>
);"#
                    }
                    "pages/a.html" => {
                        r#"<script type="application/moga+json">{"params": {
  "label": {"type": "string", "default": "新", "translate": true},
  "code": {"type": "string", "default": "新"}
}}</script>"#
                    }
                    _ => return None,
                }
                .to_owned(),
            )
        };
        let given = |lang: Option<&str>| {
            let out = compile_in("compositions/main.tsx", lang, &files);
            assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
            let words: Vec<_> = out
                .words
                .iter()
                .map(|w| (w.path.clone(), w.source.clone()))
                .collect();
            let frame = out.comp.unwrap().frame(0.0);
            let params: Vec<Vec<(String, String)>> = frame
                .flat_items()
                .iter()
                .filter_map(|i| match i {
                    Item::Outside { params, .. } => Some(
                        params
                            .iter()
                            .map(|(k, v)| (k.clone(), format!("{v:?}")))
                            .collect(),
                    ),
                    _ => None,
                })
                .collect();
            (words, params)
        };
        let has = |params: &[(String, String)], k: &str, v: &str| {
            params
                .iter()
                .any(|(name, said)| name == k && said.contains(v))
        };
        let (words, own) = given(None);
        assert_eq!(words.len(), 2, "{words:?}");
        assert!(own[0].is_empty(), "the page reads its own default: {own:?}");
        let (_, en) = given(Some("en"));
        assert!(has(&en[0], "label", "New"), "{en:?}");
        assert!(
            has(&en[1], "label", "Hello") && has(&en[1], "code", "你好"),
            "{en:?}"
        );
    }

    /// #3210: measuring a text worked out where it stands too, which reads its own size and its neighbours': each text
    /// was measured again for every one placed by it.
    #[test]
    fn texts_placed_by_their_sizes_are_measured_a_few_times_each() {
        struct Counting(usize);
        impl Lay for Counting {
            fn laid(&mut self, _: &Item, _: Option<[usize; 2]>, _: Option<&str>) -> [f64; 4] {
                self.0 += 1;
                [40.0, 20.0, 0.0, 0.0]
            }
            fn outline(&mut self, _: &Item, _: Option<&str>) -> BezPath {
                BezPath::new()
            }
        }
        let n = 10;
        let texts: String = (0..n)
            .map(|i| {
                let next = (i + 1).min(n - 1);
                format!(
                    r#"<Text id="t{i}" text="{i}" x={{(t) => size("t{i}").w / 2 + size("t{next}").w}} y={{(t) => size("t{next}").h * {i}}} size={{20}} />"#
                )
            })
            .collect();
        let comp = compile(&format!(
            r#"export default (<Composition id="c" width={{400}} height={{400}} fps={{10}} duration={{1}}>{texts}</Composition>);"#
        ))
        .comp
        .unwrap();
        let mut lay = Counting(0);
        let frame = comp.frame_lay(0.0, &mut lay);
        let Item::Text { place, .. } = &frame.items[1] else {
            panic!("{:?}", frame.items[1]);
        };
        assert_eq!([place.x, place.y], [60.0, 20.0]);
        assert!(lay.0 <= 3 * n, "{} texts measured {} times", n, lay.0);
    }

    #[test]
    fn only_words_can_say_translate() {
        for (decl, ok) in [
            (r#"{ type: "string", translate: true }"#, true),
            (r#"{ type: "number", translate: true }"#, false),
            (r#"{ type: "number", translate: false }"#, true),
            (r#"{ type: "string", translate: "yes" }"#, false),
        ] {
            let out = compile(&format!(
                "export const params = {{ a: {decl} }};\nexport default () => (<Group id=\"g\" />);"
            ));
            assert_eq!(out.errors() == 0, ok, "{decl}: {:?}", out.diagnostics);
        }
    }
}
