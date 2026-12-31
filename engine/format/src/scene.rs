//! One frame as the engine draws it: a flat list of items in paint order, every value already sampled at that frame
//! (keyframes, springs, tokens and the theme are resolved before it is made). The engine
//! knows nothing of time or of the document: what it is given is what it draws.

use serde::Deserialize;

#[derive(Debug, serde::Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Frame {
    pub width: f64,
    pub height: f64,
    /// The composition's ground as a CSS colour; none draws a transparent frame.
    #[serde(default)]
    pub ground: Option<String>,
    #[serde(default)]
    pub blend_space: BlendSpace,
    /// The project's language (BCP 47): which face a character falls back to, and its forms.
    #[serde(default)]
    pub lang: Option<String>,
    /// Its pixels are a display's code values already (a baked frame shown again): it leaves through no display
    /// view, which would run on them a second time.
    #[serde(default)]
    pub codes: bool,
    /// Shown smaller than the composition ([`Frame::shown_at`]): its pages are drawn smaller too. An export says nothing.
    #[serde(default)]
    pub smaller: Option<Smaller>,
    pub items: Vec<Item>,
}

/// How much smaller than the composition a preview shows a frame.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, Deserialize)]
pub struct Smaller {
    /// the pixels drawn for each of the composition's
    pub share: f64,
    /// its pages are drawn at one part in this many of their size ([`page_part`])
    pub pages: u32,
}

/// The part of their size a composition's pages are drawn at when `share` of its pixels are wanted, as one in 1, 2 or 4:
/// the smallest that is not under `share`. Whole steps, so a page is not opened and drawn again at each width of the
/// view; and no less than a quarter, the least the marker under a page can be read at.
pub fn page_part(share: f64) -> u32 {
    // the pixels drawn are rounded up to whole ones, a little over the share picked
    [4, 2]
        .into_iter()
        .find(|part| share * f64::from(*part) <= 1.01)
        .unwrap_or(1)
}

impl Frame {
    /// Lays it out in `size` (width, height) with `matrix`: placed in a view, or drawn at another number of pixels.
    pub fn lay_in(&mut self, matrix: [f64; 6], size: (f64, f64)) {
        self.items.insert(
            0,
            Item::Push {
                streak: None,
                blur: 0.0,
                matrix,
                opacity: 1.0,
                clip: None,
                corners: None,
                grade: None,
                filter: None,
                blend: Default::default(),
                blend_space: None,
                mask: None,
                warp: None,
                displace: None,
            },
        );
        self.items.push(Item::Pop);
        (self.width, self.height) = size;
    }

    /// Says it is shown at `share` of the composition's pixels, with its pages drawn at one part in `pages` of their size:
    /// another program draws those, at a size of their own, which the frame's matrix alone does not make smaller (#3203).
    pub fn shown_at(&mut self, share: f64, pages: u32) {
        self.smaller = (pages > 1).then_some(Smaller { share, pages });
    }

    /// Leaves its motion blur out: every layer where it is now, a camera's move included.
    pub fn stop(&mut self) {
        // a steady element (`Item::Steady`) is the same at every time: nothing in it moves
        for item in &mut self.items {
            if let Item::Push { streak, .. } = item {
                *streak = None;
            }
        }
    }

    /// Its items with each steady element's (`Item::Steady`) in its place: what it draws, item by item.
    pub fn flat_items(&self) -> Vec<&Item> {
        fn walk<'a>(items: &'a [Item], out: &mut Vec<&'a Item>) {
            for i in items {
                match i {
                    Item::Steady { items, .. } => walk(items, out),
                    i => out.push(i),
                }
            }
        }
        let mut out = vec![];
        walk(&self.items, &mut out);
        out
    }
}

/// Where a point in the current drawing was at shutter open, in its container's pixels.
/// Keep the two-number display list form for a uniform displacement.
#[derive(Debug, Clone, Copy, serde::Serialize, Deserialize)]
#[serde(untagged)]
pub enum Streak {
    Move([f64; 2]),
    Previous([f64; 6]),
}

impl Streak {
    /// Displacement at a frame pixel p is p - parent · previous · parent⁻¹ · p.
    pub fn in_frame(self, parent: kurbo::Affine) -> Option<[f32; 6]> {
        let field = match self {
            Self::Move([x, y]) => {
                let [a, b, c, d, _, _] = parent.as_coeffs();
                [0., 0., 0., 0., a * x + c * y, b * x + d * y]
            }
            Self::Previous(m) => {
                let [a, b, c, d, x, y] =
                    (parent * kurbo::Affine::new(m) * parent.inverse()).as_coeffs();
                [1. - a, -b, -c, 1. - d, -x, -y]
            }
        }
        .map(|n| n as f32);
        let [a, b, c, d, x, y] = field;
        (field.iter().all(|v| v.is_finite()) && ([a, b, c, d] != [0.; 4] || x.hypot(y) >= 1.))
            .then_some(field)
    }
}

/// Where an element stands, as the stage's CSS places a `.layer`: its box's anchor (its centre unless `anchorX`/`anchorY`
/// say otherwise, in px of its own box) at (`x`, `y`), turned by `rotate` degrees and scaled by `scale` about it.
#[derive(Debug, Clone, Copy, serde::Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    pub x: f64,
    pub y: f64,
    #[serde(default)]
    pub rotate: f64,
    #[serde(default = "one")]
    pub scale: f64,
    /// a stretch along its own x and y, on top of `scale`
    #[serde(default = "one")]
    pub scale_x: f64,
    #[serde(default = "one")]
    pub scale_y: f64,
    #[serde(default)]
    pub anchor_x: Option<f64>,
    #[serde(default)]
    pub anchor_y: Option<f64>,
    #[serde(default = "one")]
    pub opacity: f64,
    /// where along its width `x` falls when `anchor_x` is not given: 0 its left edge, ½ its centre, 1 its right edge
    /// (a text sets it by its `anchorX="50%"`, or without a width of its own by its `align`)
    #[serde(default = "half")]
    pub anchor_along_x: f64,
}

impl Place {
    /// At the origin, as drawn: for a text that is only measured, which where it stands does not change.
    pub(crate) const ORIGIN: Self = Self {
        x: 0.0,
        y: 0.0,
        rotate: 0.0,
        scale: 1.0,
        scale_x: 1.0,
        scale_y: 1.0,
        anchor_x: None,
        anchor_y: None,
        opacity: 1.0,
        anchor_along_x: 0.5,
    };

    /// The point of a `w` × `h` box that stands at (`x`, `y`), in px from its top left.
    pub fn anchor(&self, w: f64, h: f64) -> [f64; 2] {
        [
            self.anchor_x.unwrap_or(w * self.anchor_along_x),
            self.anchor_y.unwrap_or(h / 2.0),
        ]
    }
}

fn half() -> f64 {
    0.5
}

fn one() -> f64 {
    1.0
}
fn two() -> f64 {
    2.0
}
fn thirty() -> f64 {
    30.0
}

#[derive(Debug)]
pub struct TextMark {
    pub range: std::ops::Range<usize>,
    pub color: crate::Rgba,
}

/// The alignment point along a text path, and the baseline across it in local pixels.
#[derive(Debug, Default, Clone, Copy)]
pub struct PathOffset {
    pub fraction: f64,
    pub pixels: f64,
    pub shift: f64,
}

impl PathOffset {
    pub fn distance(self, length: f64) -> f64 {
        self.fraction * length + self.pixels
    }
}

/// Per-placement camera decoding. An absent preset follows the project's media table.
#[derive(Clone, Debug, serde::Serialize, Deserialize)]
pub struct Log {
    pub preset: Option<String>,
    pub strength: f64,
}

impl Default for Log {
    fn default() -> Self {
        Self {
            preset: None,
            strength: 1.0,
        }
    }
}

/// A placement's colour space transform (colour.md, "A colour space transform on a layer"): the picture, read as
/// `source` (`working`, a camera Log space as code values, or `ocio:<name>`), converted to `target`, and returned to
/// the working space; `strength` (0 to 1) mixes the untouched and the converted picture in linear working light.
#[derive(Clone, Debug, PartialEq, serde::Serialize, Deserialize)]
pub struct Cst {
    pub source: String,
    pub target: String,
    pub strength: f64,
}

#[derive(Debug, serde::Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Item {
    /// A box: `fill` under a `stroke` drawn inside its edge, its corners rounded by `radius` (CSS border-box).
    #[serde(rename_all = "camelCase")]
    Box {
        place: Place,
        w: f64,
        h: f64,
        #[serde(default)]
        radius: f64,
        /// each corner's own radius (top left, top right, bottom right, bottom left), in place of `radius`
        #[serde(default, skip_serializing_if = "Option::is_none")]
        corners: Option<[f64; 4]>,
        #[serde(skip_deserializing, serialize_with = "keyed::debug")]
        shadows: Option<std::sync::Arc<[crate::paint::BoxShadow]>>,
        #[serde(default)]
        fill: Option<String>,
        #[serde(default)]
        stroke: Option<String>,
        #[serde(default = "two")]
        stroke_width: f64,
    },
    /// A path built by the format's standard library (`<Rect>`, `<Ellipse>`, `<Polygon>`, `<Star>`), centred on its
    /// place, already a curve: nothing between the source and the GPU is a string.
    #[serde(skip_deserializing, serialize_with = "keyed::geometry")]
    Geometry {
        place: Place,
        path: std::sync::Arc<kurbo::BezPath>,
        even_odd: bool,
        taper: Option<std::sync::Arc<crate::taper::Taper>>,
        fill: Option<String>,
        stroke: Option<String>,
        style: kurbo::Stroke,
    },
    /// An SVG path in its w × h box (a shape's kind or its `d`), its stroke centred on the outline as SVG draws it.
    #[serde(rename_all = "camelCase")]
    Path {
        place: Place,
        w: f64,
        h: f64,
        d: String,
        #[serde(default)]
        fill: Option<String>,
        #[serde(default)]
        stroke: Option<String>,
        #[serde(default = "two")]
        stroke_width: f64,
    },
    /// An M3 Expressive shape as `<m3e-shape>` draws it (engine/src/shapes.rs): `from` morphed `morph` of the way to
    /// `to`, turned `rotation`, inset by half its stroke, the stroke centred on the outline.
    #[serde(rename_all = "camelCase")]
    Shape {
        place: Place,
        w: f64,
        h: f64,
        from: String,
        to: String,
        #[serde(default)]
        morph: f64,
        #[serde(default)]
        rotation: f64,
        #[serde(default)]
        ends: bool,
        #[serde(default)]
        fill: Option<String>,
        #[serde(default)]
        stroke: Option<String>,
        #[serde(default)]
        stroke_width: f64,
    },
    /// A line of text (or a paragraph wrapped to `w`), laid out by Parley as the stage's `.layer.text` lays it out:
    /// `line-height: 1.15`, `white-space: nowrap` unless `wrap`, `letterSpacing` in em.
    #[serde(rename_all = "camelCase")]
    Text {
        place: Place,
        text: String,
        /// A CSS font-family list.
        family: String,
        size: f64,
        #[serde(default = "weight")]
        weight: f64,
        color: String,
        #[serde(default)]
        align: Option<String>,
        #[serde(default)]
        w: Option<f64>,
        /// Fraction of the natural width reserved and shown from the left.
        #[serde(default = "one")]
        reveal: f64,
        #[serde(default)]
        wrap: bool,
        #[serde(default)]
        letter_spacing: Option<f64>,
        /// The text's units (its characters, or its words with `split: "words"`), each moved, scaled and faded on its
        /// own: one per unit that is not white space, in order. Empty: the text is drawn whole.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        units: Vec<UnitLook>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        split: Option<String>,
        /// typed out: how many characters show (the last fading in); the rest take no room unless `hold`
        #[serde(default)]
        typed: Option<f64>,
        #[serde(default)]
        hold: bool,
        /// a caret after the last character shown, at this opacity
        #[serde(default)]
        caret: f64,
        /// its lines this many times its size apart (none: 1.15)
        #[serde(default, skip_serializing_if = "Option::is_none")]
        line_height: Option<f64>,
        /// each unit drawn only inside its own line's box (0.06em more above, 0.14em below), so a unit moved down by
        /// its `dy` rises out of a mask as the stage's masked lines do
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        unit_mask: bool,
        /// its lines balanced (CSS text-wrap: balance): as many as at its width, each as near the others' length
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        balance: bool,
        /// its box only as wide as its longest line, up to `w` (CSS width: fit-content)
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        hug: bool,
        /// a run of it (bytes from, to) marked: drawn in `mark_color` mixed in by `mark_progress`, underlined 0.09em
        /// high at the foot of its line for that share of each line it is on (a highlighter running under it)
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mark: Option<[usize; 2]>,
        #[serde(skip_deserializing, serialize_with = "keyed::debug")]
        marks: Vec<TextMark>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mark_color: Option<String>,
        #[serde(default)]
        mark_progress: f64,
        /// its width on the face's wdth axis, in % (CSS font-stretch; 100 unless set)
        #[serde(default, skip_serializing_if = "Option::is_none")]
        stretch: Option<f64>,
        /// figures all one width (OpenType tnum, CSS font-variant-numeric: tabular-nums)
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        tabular: bool,
        /// its glyphs outlined `stroke_width` px wide, centred on their edges (CSS -webkit-text-stroke); hollow when its
        /// colour is transparent
        #[serde(default, skip_serializing_if = "Option::is_none")]
        stroke: Option<String>,
        #[serde(default)]
        stroke_width: f64,
        /// its outline drawn behind all its words, so it only shows outside them (CSS paint-order: stroke)
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        stroke_behind: bool,
        /// the characters a unit's `glyph` picks from
        #[serde(default, skip_serializing_if = "Option::is_none")]
        glyphs: Option<String>,
        /// how thick the mark's underline is, times its own (0: a run coloured with no line); 1 unless set
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mark_line: Option<f64>,
        /// the mark a highlighter's box behind its words (`markStyle="fill"`) rather than a line under them
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        mark_fill: bool,
        /// the marked words' colour once a highlighter's box is past half way under them
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mark_text: Option<String>,
        /// where a unit scales and turns about, down its line's box (0 its top, 1 its foot); none: 0.35 em above the
        /// baseline
        #[serde(default, skip_serializing_if = "Option::is_none")]
        unit_origin_y: Option<f64>,
        /// a path its line runs along, where its parent places things (its own place then only fades it): each glyph
        /// on it at its distance along the line, turned to the path, its baseline on it
        #[serde(skip_deserializing, serialize_with = "keyed::text_path")]
        path: Option<std::sync::Arc<kurbo::BezPath>>,
        #[serde(skip_deserializing, serialize_with = "keyed::debug")]
        path_offset: PathOffset,
    },
    /// A w × h box drawn by its own fragment shader (`crate::shader`): `frag` at `resolution` of its pixels, seconds
    /// `time` into its element, each uniform it declares from `uniforms` (by name; a colour as straight sRGB 0–1)
    Shader {
        place: Place,
        w: f64,
        h: f64,
        frag: String,
        #[serde(default = "one")]
        resolution: f64,
        #[serde(default)]
        time: f64,
        #[serde(default)]
        uniforms: Vec<(String, Vec<f64>)>,
        /// drawn in half floats, not 8 bits: a field read as a map (`<Noise>`), which 1/255 steps would comb; a
        /// `<Shader>` of one's own keeps 8 bits, as films made with it were drawn
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        fine: bool,
    },
    /// A picture file in a w × h box, as the stage's `.layer.image` shows it: its `fill` under it, the picture inside
    /// the border fitted as CSS `object-fit` says (`fit`: cover unless set), corners rounded by `radius`, the `stroke`
    /// drawn inside the edge over it. `src` is a path, relative to the project's folder.
    #[serde(rename_all = "camelCase")]
    Image {
        #[serde(default)]
        log: Log,
        #[serde(default)]
        cst: Option<Cst>,
        place: Place,
        w: f64,
        h: f64,
        src: String,
        #[serde(default)]
        fit: Option<String>,
        #[serde(default)]
        radius: f64,
        #[serde(default)]
        fill: Option<String>,
        #[serde(default)]
        stroke: Option<String>,
        #[serde(default = "two")]
        stroke_width: f64,
    },
    /// A video clip, drawn as an image is: the frame it shows at still `still` of a composition at `fps`, chosen as
    /// `moga still` chooses it (`media::still_frames`). The still is worked out from the layer's `in`, `start` and
    /// `rate` as the stage does: `floor((in + max(0, t − start) × rate) × fps)`.
    #[serde(rename_all = "camelCase")]
    Video {
        #[serde(default)]
        log: Log,
        #[serde(default)]
        cst: Option<Cst>,
        #[serde(default)]
        id: String,
        /// The track it is on (a track composition's): in a real-time preview, a clip whose frame is not decoded yet
        /// shows the picture its track showed in the draw before. Empty: none, it holds only its own.
        #[serde(default)]
        track: String,
        place: Place,
        w: f64,
        h: f64,
        src: String,
        still: i64,
        fps: f64,
        #[serde(default)]
        fit: Option<String>,
        #[serde(default)]
        radius: f64,
        #[serde(default)]
        fill: Option<String>,
        #[serde(default)]
        stroke: Option<String>,
        #[serde(default = "two")]
        stroke_width: f64,
    },
    /// A web page drawn by an outside renderer (`crate::outside`) in a w × h box: `src` (an http(s) URL, or an .html
    /// file relative to the project's folder) at `t` seconds into the element's own time, its clock stepping at `fps`,
    /// `params` its `param:<name>` values at that time, `duration` its own length.
    Outside {
        place: Place,
        w: f64,
        h: f64,
        src: String,
        #[serde(default)]
        t: f64,
        #[serde(default = "thirty")]
        fps: f64,
        #[serde(default)]
        params: Vec<(String, crate::outside::ParamValue)>,
        #[serde(default)]
        duration: f64,
    },
    /// Everything up to the matching `pop` is drawn through `matrix` (a, b, c, d, e, f as in CSS `matrix()`), at
    /// `opacity`, and inside the `clip` box (w, h in the pushed space) when there is one: a camera, a group, a nested
    /// composition.
    #[serde(rename_all = "camelCase")]
    Push {
        matrix: [f64; 6],
        #[serde(default = "one")]
        opacity: f64,
        #[serde(default)]
        clip: Option<[f64; 2]>,
        /// the clip's corners rounded: top left, top right, bottom right, bottom left (CSS overflow: hidden with a
        /// border-radius)
        #[serde(default)]
        corners: Option<[f64; 4]>,
        /// when set, the layer is colour graded as it is laid down (an adjustment: everything drawn before it)
        #[serde(default)]
        grade: Option<Grade>,
        /// how the layer is laid over what is under it
        #[serde(default)]
        blend: LayerBlend,
        /// A nested composition may choose how its contents blend. Its own placement uses the parent's space.
        #[serde(default)]
        blend_space: Option<BlendSpace>,
        /// when set, the items up to the matching `MaskEnd` are the mask, and only what follows it is shown, through
        /// that mask
        #[serde(default)]
        mask: Option<MaskMode>,
        /// motion blur: the layer averaged along this move (in its container's units), centred on where it is now,
        /// as a shutter open while it moved
        #[serde(default, skip_serializing_if = "Option::is_none")]
        streak: Option<Streak>,
        /// Gaussian blur, standard deviation in its own units (CSS `filter: blur()`)
        #[serde(default)]
        blur: f64,
        /// turned in depth and seen in perspective: the layer, drawn flat, is laid down through this projective map
        /// (3 × 3, row by row) of its own units (after `matrix`), as CSS's rotateX/rotateY with perspective() draws it
        #[serde(default, skip_serializing_if = "Option::is_none")]
        warp: Option<[f64; 9]>,
        /// a `<Shader in={ref(..)}>`: the layer, as drawn, through this fragment shader (`crate::shader`, which reads
        /// it as `uIn`), before its blur and its streak
        #[serde(default, skip_serializing_if = "Option::is_none")]
        filter: Option<Filter>,
        /// a displacement map's reach (x, y, in its own units): how far its red and green move the content
        #[serde(default, skip_serializing_if = "Option::is_none")]
        displace: Option<[f64; 2]>,
    },
    /// A steady element, which draws the same at every time it is drawn (#2228, `format/steady.rs`): its items,
    /// sampled once and shared by every frame it is drawn in, under a key of its description and what the frame
    /// shares. A painter draws them as a layer of their own, laid down plainly, which a renderer keeps by the key
    /// (its layer cache).
    #[serde(skip_deserializing, serialize_with = "keyed::steady")]
    Steady {
        key: u128,
        items: std::sync::Arc<[Item]>,
    },
    /// ends a masked push's mask; its content follows
    MaskEnd,
    /// inside a push: what is drawn so far under it, copied in (CSS backdrop-filter's backdrop), so its grade and blur
    /// change what is behind it
    Backdrop,
    /// inside the pushes of a composition's adjustments: its ground, which they change with everything else drawn before
    /// them ([`Frame::ground`], over the whole frame)
    Ground,
    Pop,
}

/// A filter's shader at a time: its source, the seconds into its element, and each uniform it declares (by name; a
/// colour as straight sRGB 0–1), as [`Item::Shader`] gives them.
#[derive(Debug, Clone, PartialEq, serde::Serialize, Deserialize)]
pub struct Filter {
    pub frag: String,
    #[serde(default)]
    pub time: f64,
    #[serde(default)]
    pub uniforms: Vec<(String, Vec<f64>)>,
    /// the step each other picture its source names is, by its place in `steps`
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub reads: Vec<(String, usize)>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<(String, String)>,
    /// drawn in order before it, each into a picture of its own
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub steps: Vec<FilterStep>,
    /// how far it draws outside what its layer drew, px
    #[serde(default, skip_serializing_if = "nothing")]
    pub reach: f64,
    /// it works in linear light, which may pass 1, in place of sRGB
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub linear: bool,
}

pub const MAX_FILTER_STEPS: usize = 12;
// At eight bytes per pixel one square uses 32 MiB, shared by all fixed steps in the filter.
pub const MAX_STEP_SIDE: u32 = 2048;
pub const MAX_FIXED_PIXELS: u32 = MAX_STEP_SIDE * MAX_STEP_SIDE;

pub fn picture_path(src: &str) -> bool {
    src.starts_with("media/")
        && !src.contains(['\\', ':', '\0'])
        && !src.contains("..")
        && src.split('/').all(|s| !s.is_empty() && s != ".")
        && matches!(
            src.rsplit('.')
                .next()
                .unwrap_or("")
                .to_ascii_lowercase()
                .as_str(),
            "png" | "jpg" | "jpeg" | "webp"
        )
}

/// One step of a filter: a shader drawn into a picture that later steps, and the filter itself, read.
#[derive(Debug, Clone, PartialEq, serde::Serialize, Deserialize)]
pub struct FilterStep {
    pub frag: String,
    #[serde(default)]
    pub uniforms: Vec<(String, Vec<f64>)>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub reads: Vec<(String, usize)>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<(String, String)>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<[u32; 2]>,
    /// its picture's size, as a share of the filter's
    #[serde(default = "one")]
    pub resolution: f64,
}

fn nothing(v: &f64) -> bool {
    *v == 0.0
}

/// A colour grade, as core/grade.ts defines it: white balance and exposure in linear light, contrast about mid grey,
/// saturation against Rec. 709 luma, back to display values, then levels, the master curve, a threshold, a gradient map
/// and the LUT (.cube, display values in), and `mix` (the element's opacity) mixes the graded picture over the untouched
/// one. Neutral values change nothing.
#[derive(Debug, Clone, PartialEq, serde::Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Grade {
    #[serde(default)]
    pub exposure: f64,
    #[serde(default)]
    pub contrast: f64,
    #[serde(default = "one")]
    pub saturation: f64,
    #[serde(default)]
    pub temperature: f64,
    #[serde(default)]
    pub tint: f64,
    /// a .cube file, found as pictures are
    #[serde(default)]
    pub lut: Option<String>,
    #[serde(default = "one")]
    pub lut_mix: f64,
    #[serde(default = "one")]
    pub mix: f64,
    /// levels, on display values (After Effects' Levels): the input range stretched to the output range, its middle
    /// raised to 1 / gamma
    #[serde(default)]
    pub input_black: f64,
    #[serde(default = "one")]
    pub input_white: f64,
    #[serde(default = "one")]
    pub gamma: f64,
    #[serde(default)]
    pub output_black: f64,
    #[serde(default = "one")]
    pub output_white: f64,
    /// the master curve: [in, out] points on display values, joined by a monotone cubic (core/grade.ts curveTable)
    #[serde(default)]
    pub curve: Vec<[f64; 2]>,
    /// Rec. 709 luma at or past it is white, below it black
    #[serde(default)]
    pub threshold: Option<f64>,
    /// stops (place 0 to 1, straight sRGB) that a pixel's luma picks its colour from, through each stop's alpha
    #[serde(default)]
    pub gradient_map: Vec<(f64, [f32; 4])>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BlendSpace {
    #[default]
    Linear,
    Srgb,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LayerBlend {
    #[default]
    Normal,
    Multiply,
    Screen,
    Add,
    Overlay,
    #[serde(rename = "softLight")]
    SoftLight,
    Difference,
    Exclusion,
    Darken,
    Lighten,
    #[serde(rename = "colorDodge")]
    ColorDodge,
    #[serde(rename = "colorBurn")]
    ColorBurn,
    #[serde(rename = "hardLight")]
    HardLight,
    Subtract,
    Divide,
    Hue,
    Saturation,
    Color,
    Luminosity,
}

impl LayerBlend {
    /// Whether this mode reads the backdrop in a shader (it has no fixed-function blend): its code there, as
    /// shaders.wgsl `blend_mode` reads it.
    pub fn backdrop_code(self) -> Option<f32> {
        use LayerBlend::*;
        Some(match self {
            Normal | Multiply | Screen | Add => return None,
            Overlay => 0.,
            SoftLight => 1.,
            Difference => 2.,
            Exclusion => 3.,
            Darken => 4.,
            Lighten => 5.,
            ColorDodge => 6.,
            ColorBurn => 7.,
            HardLight => 8.,
            Subtract => 9.,
            Divide => 10.,
            Hue => 11.,
            Saturation => 12.,
            Color => 13.,
            Luminosity => 14.,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MaskMode {
    /// shown where the mask is opaque
    Alpha,
    /// shown where the mask is bright
    Luma,
    /// shown where the mask is not
    Inverse,
    /// shown whole, each pixel moved by the mask (a displacement map): its red across, its green down, mid grey not
    /// at all, by up to the push's `displace` (px)
    Displace,
}

fn weight() -> f64 {
    700.0
}

/// How one unit of a split text is drawn: moved down by `dy`, scaled by `scale` about its middle, at `opacity`.
#[derive(Debug, Clone, Copy, serde::Serialize, Deserialize, PartialEq)]
pub struct UnitLook {
    pub dy: f64,
    pub scale: f64,
    pub opacity: f64,
    /// Gaussian blur, σ in the text's units
    #[serde(default)]
    pub blur: f64,
    /// its own font weight (a variable face moves smoothly), laid out with it; none: the text's
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weight: Option<f64>,
    /// what it shows in its character's place: the text's `glyphs` at this index (centred in the character's advance),
    /// -1 its own character, -2 nothing; none: its own
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub glyph: Option<i32>,
    /// turned about the horizontal line through its origin, in degrees (CSS rotateX, seen through perspective(6em))
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotate_x: Option<f64>,
}

/// Limit dash expansion per shape, including contours dashed separately for a taper.
/// Tiny positive lengths may be too small to advance along the path.
pub const MAX_DASH_ELEMENTS: usize = 100_000;

pub fn dashed(
    path: &kurbo::BezPath,
    style: &kurbo::Stroke,
    budget: &mut usize,
) -> Result<kurbo::BezPath, String> {
    let mut dashes = kurbo::dash(path.iter(), style.dash_offset, &style.dash_pattern);
    let dashed: kurbo::BezPath = dashes.by_ref().take(*budget).collect();
    if dashes.next().is_some() {
        return Err(format!(
            "dashed stroke exceeds {MAX_DASH_ELEMENTS} path elements"
        ));
    }
    *budget -= dashed.elements().len();
    Ok(dashed)
}

/// How the values a frame is built with in Rust, never read from JSON, serialize: only a frame's key hashes them
/// (the engine's `protocol::frame_key`), so all of each goes in, paths as their points' bits.
mod keyed {
    use serde::Serializer;
    use serde::ser::SerializeStruct;
    use std::sync::Arc;

    /// A steady element: what it draws. Its key is this session's alone (it counts the faces added so far), so it would
    /// name the same frame anew in the next.
    pub(super) fn steady<S: Serializer>(
        _key: &u128,
        items: &Arc<[super::Item]>,
        s: S,
    ) -> Result<S::Ok, S::Error> {
        let mut st = s.serialize_struct("Steady", 1)?;
        st.serialize_field("items", &**items)?;
        st.end()
    }

    /// A value small enough that its `Debug` text is cheap.
    pub(super) fn debug<T: std::fmt::Debug, S: Serializer>(v: &T, s: S) -> Result<S::Ok, S::Error> {
        s.collect_str(&format_args!("{v:?}"))
    }

    /// A path, element by element: its kind and its points' coordinates as bits.
    struct Path<'a>(&'a kurbo::BezPath);

    impl serde::Serialize for Path<'_> {
        fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
            use kurbo::PathEl;
            let bits = |p: &kurbo::Point| [p.x.to_bits(), p.y.to_bits()];
            s.collect_seq(self.0.elements().iter().map(|el| match el {
                PathEl::MoveTo(a) => (0u8, [bits(a), [0; 2], [0; 2]]),
                PathEl::LineTo(a) => (1, [bits(a), [0; 2], [0; 2]]),
                PathEl::QuadTo(a, b) => (2, [bits(a), bits(b), [0; 2]]),
                PathEl::CurveTo(a, b, c) => (3, [bits(a), bits(b), bits(c)]),
                PathEl::ClosePath => (4, [[0; 2]; 3]),
            }))
        }
    }

    pub(super) fn text_path<S: Serializer>(
        v: &Option<Arc<kurbo::BezPath>>,
        s: S,
    ) -> Result<S::Ok, S::Error> {
        match v {
            Some(p) => s.serialize_some(&Path(p)),
            None => s.serialize_none(),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) fn geometry<S: Serializer>(
        place: &super::Place,
        path: &Arc<kurbo::BezPath>,
        even_odd: &bool,
        taper: &Option<Arc<crate::taper::Taper>>,
        fill: &Option<String>,
        stroke: &Option<String>,
        style: &kurbo::Stroke,
        s: S,
    ) -> Result<S::Ok, S::Error> {
        // a struct, which an internally tagged enum can carry with its tag (not a tuple)
        let mut t = s.serialize_struct("Geometry", 7)?;
        t.serialize_field("place", place)?;
        t.serialize_field("path", &Path(path))?;
        t.serialize_field("evenOdd", even_odd)?;
        t.serialize_field("taper", &format!("{taper:?}"))?;
        t.serialize_field("fill", fill)?;
        t.serialize_field("stroke", stroke)?;
        t.serialize_field("style", &format!("{style:?}"))?;
        t.end()
    }
}
