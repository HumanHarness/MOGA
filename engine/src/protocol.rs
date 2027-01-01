//! The engine protocol (docs/decisions/web.md, rule 1): the one set of messages a host speaks to the engine, on every
//! platform. In the browser they are posted to the engine worker (`runtime/engine-worker.ts` → [`crate::web`]);
//! natively `moga-gpu --serve` reads them from its standard input. Each request is JSON, tagged by `op`, with bytes
//! beside it where it carries a file (a face); each answer is JSON, with bytes beside it where it carries pixels.
//!
//!   { op: "font", family?, ranges: [[first, last], …], weight?, italic? } + the face's bytes   → {}
//!   { op: "faces", css }                       → [CssFace, …]: the faces a stylesheet declares (fonts::faces_in)
//!   { op: "load", entry, files: { path: text }, tune? } → the compile's output: { diagnostics, params? }; the spans
//!                                              of the source an editor can set in place are kept for `editable`.
//!                                              `tune: true`: the source is the last load's with values set in
//!                                              place (runtime/engine-tune.ts), so that load's spans stay
//!   { op: "tune", over: { id: { prop: value } } | null } → true if applied to the compiled composition,
//!                                              false if the host needs to compile. Each replaces the last.
//!   { op: "editable", props: [[id, prop], …] } → [Editable, …]: the spans the last load (not a tune) keeps of each
//!                                              element's prop, fixed (`id/prop`) or keyed (`id/prop/keys/…`)
//!   { op: "meta" }                             → { width, height, rate: { num, den }, frames, duration } or null
//!   { op: "sounds" }                           → { sounds: [Sound, …] }: what the loaded
//!                                              composition plays, on the film's clock (moga_format::sounds), as
//!                                              `mix` takes it; null when none is loaded
//!   { op: "shown", solo: [id], hidden: [id], heard?: [id] } → {}: what later frames draw, as the Studio's solo and
//!                                              hide ask, and the elements alone in `sounds` (none: all of them)
//!   { op: "draw", at, scale?, still? }         → { items, glyphs }: drawn and shown on the host's surface; with `scale`
//!                                              (under 1), drawn at that share of its pixels (a preview's resolution);
//!                                              with `still`, without motion blur
//!   { op: "pixels", at, scale?, still?, width?, size?, ground? } → { width, height } + RGBA bytes, premultiplied, row by row; with
//!                                              `width` (less than the frame's), shrunk on the GPU to that width and
//!                                              its height in proportion before it is read (a cover, ops/covers.ts);
//!                                              drawn at `size` as `planes` is (a transparent film's frame);
//!                                              `ground: false` leaves the composition's background out (transparent)
//!   { op: "planes", at, size? }                → { width, height, layout: "nv12" } + the frame as an export encodes it:
//!                                              BT.709 Y′CbCr, limited range, Y then CbCr interleaved at half size, rows
//!                                              packed (crate::encode::Convert); what the browser's export hands WebCodecs;
//!                                              with `size` ([width, height], even), drawn at that size (a render's scale)
//!                                              after a `deliver` in HDR the layout is "p010": BT.2020, 10 bits in the
//!                                              top of 16-bit words, little-endian
//!   { op: "deliver", colour? }                 → {}: the colour the frames `planes` reads back leave in ("srgb", "p3",
//!                                              "pq", "hlg"); left out: BT.709. `pixels` are always 8-bit sRGB
//!   { op: "drawList", frame } / { op: "pixelsList", frame }: the same for a display list
//!   { op: "boxes", at, ids: [id] }             → core/preview-boxes.ts `PreviewBox[]`
//!   { op: "hit", at, x, y }                    → [{ ids: [id, …], alpha, point? }, …]: what is drawn under the point,
//!                                              front to back, as `shown` leaves it, each with the elements holding it
//!                                              (innermost first), how opaque it is there and, when the camera filming
//!                                              sees it, the point of it there in that camera's space, [x, y, z]
//!                                              (moga_format::boxes::hit)
//!   { op: "values", at, wants: [{ id, attr }] } → [value or null, …], in the order asked
//!   { op: "viewpoint", viewpoint: { eye, axes, lens } | null } → {}: the composition loaded drawn, measured and hit
//!                                              from the Studio's viewpoint in place of its cameras, until null or the
//!                                              next load (moga_format::format::Viewpoint, #1769)
//!   { op: "cameraPoses", frames: [n, …] }    → { width, height, frames, active: [id | null], cameras: [{ id, poses:
//!                                              [{ eye, axes, lens, zoom, roll }] }] }: where each camera of the
//!                                              composition stands at each frame (its frustum and path in a viewpoint)
//!   { op: "clip", src, times: [s, …], end }  → {}: a video clip the host decodes itself (the web's WebCodecs driver),
//!                                              with each frame's time in presentation order (media::Media::feed)
//!   { op: "frame", src, index, width, height, ycbcr? } + bytes → {}: frame `index` of such a clip, decoded: RGBA,
//!                                              or with `ycbcr: { matrix: "bt709" | "bt601" | "bt2020", sixteen?,
//!                                              fullRange?, sampling?: "420" | "422" | "444" }` the decoder's own
//!                                              Y′CbCr planes as media::Layout lays them out (NV12 when 8-bit, limited
//!                                              range and 4:2:0), turned into RGB by the engine as natively
//!   { op: "picture", src, width, height, colour? } + RGBA bytes → {}: a picture file the host decoded, its values as
//!                                              stored (no colour conversion), in `colour` (sRGB when none)
//!   { op: "colour" } + a picture file's bytes → { primaries, transfer }: the colour its ICC profile says
//!                                              (media::picture_colour), which `picture` then takes
//!   { op: "working", fromBt709 } → {}: the project's working space, BT.709's linear RGB to its own (3×3, rows), or
//!                                              null for BT.709's; frames drawn after are drawn in it
//!   { op: "interpret", src, colour } → {}: what the file was recorded in when its tags do not say, a colour
//!                                              interpretation's id (colour::camera, such as "slog3-sgamut3cine"),
//!                                              "ocio:" and a space of the project's colour configuration, or null to
//!                                              go by its tags again; its frames are asked for again
//!   { op: "proxies", src? }                    → {}: a proxy of the file was made or, with no `src`, another was chosen:
//!                                              the clips open now move to it as the preview rests (media::Media::rest)
//!   { op: "colourConfig", config, working, paths, lengths } + the files' bytes one after another → {}: the
//!                                              project's colour configuration for an engine that reads no files (the
//!                                              web's), as ops/colour-config.ts bundles it: the config's text (`config`)
//!                                              and the files it uses, by their paths from its folder; `working` the
//!                                              space its conversions end in. config null: MOGA's built-in colour
//!                                              management. Fails with the config's own fault when it does not load
//!   { op: "view", display, view }              → {}: the display and view of that config (natively the one the
//!                                              project's moga.json names) every frame leaves through, in place of the
//!                                              output transform (docs/decisions/colour.md#views); nulls for the output
//!                                              transform. Fails, keeping none, when the config has no such view
//!   { op: "sound", src } + samples → {}: a sound file the host decoded, stereo 32-bit floats at 48 kHz, interleaved,
//!                                              little-endian (none for a video with no sound of its own)
//!   { op: "mix", sounds: [Sound, …], from, len } → { frames } + the mix of those sounds over the film's seconds
//!                                              [from, from + len), as `sound` takes them (crate::mix); frames 0 and no
//!                                              bytes when nothing plays there. A window of a preview: a film's
//!                                              sound is read and mixed as it goes, beside this (crate::web FilmMix)
//!   { op: "baked", name, size } + a baked frame's file → {} + its `size` bytes of RGBA (crate::baked: MOG2 or the
//!                                              layouts before it), or { miss: "corrupt" | "unreadable" }: the host drops
//!                                              that file and bakes it again
//!   { op: "key", at, stamp, scale?, still? }   → { key, pages: { src: hash } }: the name a baked copy of frame `at` is kept under, 32 hex
//!                                              digits of an XXH3-128 over the engine's version, everything the frame
//!                                              draws and `stamp`, the host's word for the project's files (their
//!                                              revision); a frame whose key is kept draws as that file does.
//!                                              `pages`: the `<Html>` pages it shows, each with its folder's hash, which
//!                                              the key covers; `{ unhashed: [src] }` and no key while one has none
//!                                              (`pageFolders`; an http(s) page never has)
//!   { op: "encode", name, width } + RGBA → {} + the frame as a baked file named `name` (MOG2, crate::baked::encode)
//!   { op: "show", name, width, height } + a baked frame's file → `draw`'s answer: those pixels drawn and shown in
//!                                              place of a frame (a stretch played from its bake), or `{ miss }` as
//!                                              `baked` answers it
//!   { op: "pageFolders", folders: { src: hash } } → {}: each `<Html>` page folder's XXH3-128 (hex, as
//!                                              crate::outside::folder_hash makes it), so `wants` can name page frames;
//!                                              null: none now. A page whose files changed is owed its frames again
//!   { op: "outsideKept", key, frame, name, width, height } + a kept page frame's file → {} with that frame handed in
//!                                              as the page's, or `{ miss }` when the file does not decode
//!   { op: "encodePage", name, width } + straight RGBA → {} + the page frame as a kept file (premultiplied, MOG2)
//!   { op: "pageBake", at, count, preview?, scale? } → { pages: [wanted], unhashed: [src] }: the page frames of `count` frames from `at`
//!                                              (at most PAGE_BAKE_MOST), named once each in the requested mode (default export);
//!                                              laid out only, for a host baking `<Html>` elements ahead of the playhead;
//!                                              `unhashed`: pages whose folders it should hash first (`pageFolders`);
//!                                              `none: true` when the composition has no `<Html>` element at all
//!
//! `draw` and `pixels` also answer `wants: [{ src, frames: [index, …], waited }]` when a fed clip asked for frames (the
//! one a drawing waits on first, then those it shows next): a host decodes them and hands them in with `frame`.
//! `open`: the engine needs `src` and the host has not handed it in at all (on the web nothing is opened by the
//! engine itself): a clip to announce with `clip`, or a picture to hand in with `picture`. `waited`: a frame drawn was
//! not there, so a preview showed the one before, and an export draws that frame again once
//! it has come (docs/decisions/web.md, section 4).
//!
//! A time is always a frame: `at` is `{ frame, rate: { num, den } }`, frame `frame` of a film at `rate` frames a
//! second, so a host never hands the engine seconds that have drifted (crate::time). An error answers
//! `{ error: "…" }`.

use std::collections::HashMap;

use serde::Deserialize;
use serde_json::{Value, json};

use crate::format::{self, Comp};
use crate::gpu::Renderer;
use crate::scene::Frame;
use crate::time::Rate;
use crate::{FaceInfo, Painter, Tally};

/// The picture a baked frame shown (`show`) is drawn from: one at a time, each replacing the one before.
const BAKED_SRC: &str = "moga:baked";

/// Whether any element under `nodes` is an `<Html>` page.
/// serde's default for a flag that is on unless it is sent off.
const fn yes() -> bool {
    true
}

/// `frame` as a preview's picked quality draws it: at `scale` of its own pixels each way, and `still`, without motion
/// blur.
fn draw_at(mut frame: Frame, scale: Option<f64>, still: bool) -> Frame {
    if still {
        frame.stop();
    }
    if let Some(scale) = scale.filter(|s| *s > 0.0 && *s < 1.0)
        && frame.width > 0.0
        && frame.height > 0.0
    {
        let part = |n: f64| (n * scale).round().max(1.0);
        let (w, h) = (part(frame.width), part(frame.height));
        draw_in(&mut frame, w, h);
    }
    frame
}

/// Draws the whole of `frame` in w×h pixels.
fn draw_in(frame: &mut Frame, w: f64, h: f64) {
    if frame.width > 0.0 && frame.height > 0.0 && w > 0.0 && h > 0.0 {
        let matrix = [w / frame.width, 0.0, 0.0, h / frame.height, 0.0, 0.0];
        frame.lay_in(matrix, (w, h));
    }
}

fn has_pages(nodes: &[moga_format::format::Node]) -> bool {
    nodes
        .iter()
        .any(|n| n.kind == moga_format::format::Kind::Html || has_pages(&n.children))
}

/// The most frames one `pageBake` lays out: a host asks again for the next ones, so the engine is not held long.
const PAGE_BAKE_MOST: u32 = 120;

/// What a baked frame's key covers beyond the frame: raise it when the same frame would draw differently (a change
/// to the renderer's output), so frames baked before are not shown for it.
const KEY_VERSION: &str = "moga-baked-frame-3";

/// The key a baked copy of `frame` is kept under (`key`): everything it draws, the engine that draws it and the host's
/// stamp for the project's files, which a frame names but does not hold (a clip, a picture, a page), and the faces its
/// words can be drawn with. `pages`: each `<Html>` page it shows with its folder's hash, as a page can be anywhere in
/// the project, out of the stamp's sight. None for a frame part of which does not serialize: it is not kept.
pub fn frame_key(
    frame: &Frame,
    stamp: &str,
    painter: &mut crate::Painter,
    pages: &std::collections::BTreeMap<String, u128>,
) -> Option<String> {
    let mut h = xxhash_rust::xxh3::Xxh3Default::new();
    crate::frame_cache::describe(&mut h, KEY_VERSION, frame, stamp, painter)?;
    for (src, folder) in pages {
        h.update(crate::outside::FRAME_VERSION.as_bytes());
        h.update(&[0]);
        h.update(src.as_bytes());
        h.update(&[0]);
        h.update(&folder.to_le_bytes());
    }
    // a display view leaves every frame as other codes
    if let Some(v) = &painter.view {
        h.update(format!("view {:016x}", v.key()).as_bytes());
        h.update(&[0]);
    }
    Some(format!("{:032x}", h.digest128()))
}

/// Frame `frame` of a film at `rate`.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct At {
    pub frame: i64,
    pub rate: RateIn,
}

#[derive(Clone, Copy, Debug, Deserialize)]
pub struct RateIn {
    pub num: u32,
    pub den: u32,
}

impl At {
    /// When the frame starts, in seconds: what the composition's values are still sampled at.
    pub fn seconds(self) -> Result<f64, String> {
        if self.rate.num == 0 || self.rate.den == 0 {
            return Err(format!("a rate of {}/{}", self.rate.num, self.rate.den));
        }
        Ok(Rate::new(self.rate.num, self.rate.den).seconds(self.frame))
    }
}

#[derive(Clone, Debug, Deserialize)]
pub struct Want {
    pub id: String,
    pub attr: String,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Request {
    Font {
        family: Option<String>,
        #[serde(default)]
        ranges: Vec<(u32, u32)>,
        weight: Option<f32>,
        #[serde(default)]
        italic: bool,
    },
    Faces {
        css: String,
    },
    Load {
        entry: String,
        files: HashMap<String, String>,
        /// the language its words are drawn in, whose `locales/<lang>.json` is among `files`; none as written
        #[serde(default)]
        lang: Option<String>,
        #[serde(default)]
        tune: bool,
    },
    Tune {
        over: Option<Value>,
    },
    Editable {
        props: Vec<(String, String)>,
    },
    Meta,
    Sounds,
    Shown {
        #[serde(default)]
        solo: Vec<String>,
        #[serde(default)]
        hidden: Vec<String>,
        #[serde(default)]
        heard: Vec<String>,
    },
    Draw {
        #[serde(default)]
        preview: bool,
        at: At,
        /// the preview's picked resolution, as a share of the composition's
        #[serde(default)]
        scale: Option<f64>,
        /// the preview's motion blur is off
        #[serde(default)]
        still: bool,
    },
    Pixels {
        at: At,
        /// as `draw`'s: a frame the preview bakes. An export asks for none
        #[serde(default)]
        scale: Option<f64>,
        #[serde(default)]
        still: bool,
        #[serde(default)]
        width: Option<u32>,
        /// as `planes`' `size`: the frame drawn at it
        #[serde(default)]
        size: Option<[u32; 2]>,
        /// false: the composition's background left out, transparent there (an exported picture that keeps alpha)
        #[serde(default = "yes")]
        ground: bool,
    },
    Planes {
        at: At,
        /// the film's size when not the composition's (a render's scale), even sides: the frame drawn at it
        #[serde(default)]
        size: Option<[u32; 2]>,
    },
    /// The colour an export's planes are written in from now on ([`Session::leave`]).
    Deliver {
        #[serde(default)]
        colour: Option<String>,
    },
    DrawList {
        frame: Frame,
    },
    PixelsList {
        frame: Frame,
    },
    /// Where the elements named are drawn at `at` (`boxes.rs` PreviewBox); one in depth also says how it is seen and
    /// moved (`depth`, for the preview's axis handles).
    Boxes {
        at: At,
        ids: Vec<String>,
    },
    Hit {
        at: At,
        x: f64,
        y: f64,
    },
    /// The page an `<Html>` element draws at `at` under `area` (frame pixels; no size: a point), as a page that is asked
    /// what it draws there is wanted (`wanted`), that part of it in its own pixels (`area`), and the
    /// projective map from those to the frame's (`to`, row by row). Null where it draws none.
    Page {
        at: At,
        id: String,
        area: [f64; 4],
    },
    /// What a browser that draws pages itself runs in a page it asks what it draws: the clock, then the picker.
    PageScripts,
    Values {
        at: At,
        wants: Vec<Want>,
    },
    Viewpoint {
        viewpoint: Option<format::Viewpoint>,
    },
    CameraPoses {
        frames: Vec<i64>,
    },
    Clip {
        #[serde(default)]
        preview: String,
        reading: Option<String>,
        src: String,
        times: Vec<f64>,
        end: f64,
    },
    Frame {
        #[serde(default)]
        preview: String,
        reading: Option<String>,
        src: String,
        index: usize,
        width: u32,
        height: u32,
        ycbcr: Option<Ycbcr>,
        /// quarter turns clockwise it is shown with (a phone video stored on its side)
        #[serde(default)]
        turn: u8,
    },
    Picture {
        src: String,
        width: u32,
        height: u32,
        #[serde(default)]
        colour: crate::colour::Source,
    },
    Colour,
    PreviewOriginal {
        src: String,
        held: bool,
    },
    /// A proxy of `src` was made, or with none another proxy was chosen: the clips open now move to it as the preview
    /// rests.
    Proxies {
        #[serde(default)]
        src: Option<String>,
    },
    /// What a file was recorded in when its tags do not say: a colour interpretation's id (`colour::camera`, such as
    /// `slog3-sgamut3cine`), `ocio:` and a space of the project's colour configuration, or none to go by its tags
    /// again. `src` as the film names the file.
    Interpret {
        src: String,
        colour: Option<String>,
    },
    /// The project's colour configuration, for an engine that reads no files: the config's text and the files it
    /// uses (by their paths from its folder, their bytes one after another in the request's), and the working space
    /// its conversions end in. None for MOGA's built-in colour management.
    #[serde(rename = "colourConfig")]
    ColourConfig {
        config: Option<String>,
        #[serde(default)]
        working: String,
        #[serde(default)]
        paths: Vec<String>,
        #[serde(default)]
        lengths: Vec<u32>,
    },
    /// The display and view of the project's colour configuration (`colourConfig`; natively its moga.json's) every
    /// frame leaves through, in place of the output transform (docs/decisions/colour.md#views); none for the output
    /// transform. Kept, and found again in the config the engine reads through whenever that changes; let go when
    /// that config lacks it.
    View {
        display: Option<String>,
        view: Option<String>,
    },
    /// The project's working space (docs/decisions/colour.md#working-space-ocio): BT.709's linear RGB to its own, a
    /// 3×3 matrix by rows, worked out by the host from the project's colour configuration; none for BT.709's own.
    /// Every frame drawn after is drawn in it, and a baked frame's key names it.
    Working {
        #[serde(rename = "fromBt709")]
        from_bt709: Option<[[f64; 3]; 3]>,
    },
    /// A file the engine reads as it is, not decoded by the host, in the bytes: an SVG picture (drawn as shapes) or a
    /// grade's `.cube` table. The web's way in for what the files seam reads natively (crate::files).
    File {
        src: String,
    },
    /// A page's frame drawn by the host for an `<Html>` element the engine wanted (a drawn frame's `pages`): RGBA,
    /// `width × height`, sRGB-encoded, straight alpha, in the bytes. The engine shows it until the next is handed in.
    Sound {
        src: String,
    },
    Baked {
        name: String,
        size: usize,
    },
    Key {
        at: At,
        #[serde(default)]
        stamp: String,
        /// as `draw`'s
        #[serde(default)]
        scale: Option<f64>,
        #[serde(default)]
        still: bool,
    },
    Encode {
        name: String,
        width: usize,
    },
    Show {
        name: String,
        width: u32,
        height: u32,
    },
    Mix {
        sounds: Vec<crate::mix::Sound>,
        #[serde(default)]
        from: f64,
        len: f64,
    },
    Outside {
        key: String,
        frame: i64,
        width: u32,
        height: u32,
    },
    /// The hash of each page's folder, by src, as the host read its files (crate::outside::folder_hash): 32 hex
    /// digits. From then on the pages a frame wants carry the names their frames are kept under.
    PageFolders {
        folders: std::collections::HashMap<String, Option<String>>,
    },
    /// A page's frame from where it was kept (out/baked/pages/<name>.rgba.z), in the bytes: shown as `outside` shows
    /// one drawn, or `{ miss }` for a file that does not read (the host drops it and draws the page).
    OutsideKept {
        key: String,
        frame: i64,
        name: String,
        width: u32,
        height: u32,
    },
    /// A page's frame the host drew, straight RGBA in the bytes, as the file it is kept under (MOG2): premultiplied
    /// first, as a kept frame holds what the texture holds.
    EncodePage {
        name: String,
        width: usize,
    },
    /// The page frames of `count` frames from `at` on, for a host baking `<Html>` elements whole ahead of the
    /// playhead: each frame's pages in the requested mode (export by default), named as they are kept, once each.
    PageBake {
        at: At,
        count: u32,
        #[serde(default)]
        preview: bool,
        /// as `draw`'s
        #[serde(default)]
        scale: Option<f64>,
    },
}

/// What a request comes to: answered already, or a frame for the host to draw on its surface, read back, or read back
/// as an export's planes ([`planes`]).
pub enum Step {
    Done(Value),
    /// answered, with bytes beside the answer (a mix's samples)
    Data(Value, Vec<u8>),
    Show(Frame),
    /// read back, at the width asked when it is smaller than the frame's
    Read(Frame, Option<u32>),
    /// drawn at the size asked when there is one ([`planes`])
    Planes(Frame, Option<(u32, u32)>),
}

/// Everything the engine keeps between requests that is not the GPU: the faces, the composition loaded, solo and hide.
pub struct Session {
    pub painter: Painter,
    /// pages handed in by the host, drawn by an engine with no outside renderer of its own ([`Session::attach`])
    pub handed: std::rc::Rc<std::cell::RefCell<crate::outside::handed::Handed>>,
    /// the composition loaded (`load`), or one a host compiled on a thread of its own and set here (the Studio's
    /// native preview, studio/ext/moga-native/src/stage.rs)
    pub comp: Option<Comp>,
    /// Values replaced in memory since the last load. A source compiled with edits cannot be restored this way.
    tuned: Option<Vec<format::Tuned>>,
    solo: Vec<String>,
    hidden: Vec<String>,
    /// the elements alone heard, with what they hold (none: the whole film's sound)
    heard: Vec<String>,
    /// sounds the host decoded (`sound`), by src: interleaved stereo at crate::mix::RATE
    sounds: HashMap<String, Vec<f32>>,
    /// the spans of the last load's source an editor can set in place (`editable`): asked for by prop rather than
    /// answered whole with the load, where a composition keyed at every frame has hundreds of thousands
    editable: Vec<format::Editable>,
    /// what `deliver` asked for: the colour planes are written in
    colour: crate::colour::Output,
    /// the display and view asked for (`view`), and the config its program was made from
    view: Option<(String, String)>,
    view_config: Option<std::sync::Arc<moga_format::ocio::Config>>,
}

/// Pixels handed in, rows packed, as a picture.
/// How a frame the host decoded lays out its Y′CbCr planes ([`Request::Frame`]).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ycbcr {
    matrix: String,
    /// 16 bits a sample, little-endian, the value in the top bits; 8 when not
    #[serde(default)]
    sixteen: bool,
    #[serde(default)]
    full_range: bool,
    /// "420" (the default), "422" or "444"
    #[serde(default)]
    sampling: Option<String>,
}

impl Ycbcr {
    fn layout(self) -> Result<crate::media::Layout, String> {
        use crate::media::{Layout, YuvMatrix};
        use crate::yuv::{Chroma, Packed, Planes, Sampling};
        let matrix = match self.matrix.as_str() {
            "bt709" => YuvMatrix::Bt709,
            "bt601" => YuvMatrix::Bt601,
            "bt2020" => YuvMatrix::Bt2020,
            m => return Err(format!("no Y′CbCr matrix {m}: bt709, bt601 or bt2020")),
        };
        let sampling = match self.sampling.as_deref() {
            None | Some("420") => Sampling::S420,
            Some("422") => Sampling::S422,
            Some("444") => Sampling::S444,
            Some(s) => return Err(format!("no chroma sampling {s}: 420, 422 or 444")),
        };
        if !self.sixteen && !self.full_range && sampling == Sampling::S420 {
            return Ok(Layout::Nv12(matrix));
        }
        Ok(Layout::Yuv(Packed {
            planes: Planes {
                matrix,
                sixteen: self.sixteen,
                full_range: self.full_range,
                chroma: Chroma::Linear,
                codes: false,
            },
            sampling,
            alpha: false,
        }))
    }
}

fn pixels(
    bytes: Option<&[u8]>,
    width: u32,
    height: u32,
    layout: crate::media::Layout,
    turn: u8,
) -> Result<crate::media::Picture, String> {
    let bytes = bytes.ok_or("a picture comes with its pixels")?;
    if bytes.len() != layout.bytes(width, height) {
        return Err(format!(
            "a {width}×{height} picture is {} bytes, not {}",
            layout.bytes(width, height),
            bytes.len()
        ));
    }
    Ok(crate::media::Picture::new(
        width,
        height,
        layout,
        bytes.to_vec(),
        turn,
    ))
}

/// Sets every element's values of a tune (`over`: by element id and prop) in place in `comp`, or none: None when one
/// cannot be set that way, with `comp` as it was.
pub fn tune_in_place(comp: &mut Comp, over: &Value) -> Option<Vec<format::Tuned>> {
    let mut done = vec![];
    for (id, props) in over.as_object()? {
        let values: Option<Vec<(&str, &Value)>> = props
            .as_object()
            .map(|p| p.iter().map(|(k, v)| (k.as_str(), v)).collect());
        match values.and_then(|v| comp.tune(id, &v)) {
            Some(t) => done.push(t),
            None => {
                for t in done.into_iter().rev() {
                    comp.untune(t);
                }
                return None;
            }
        }
    }
    Some(done)
}

impl Session {
    /// The fingerprint of what later frames draw ([`crate::changed::Fingerprint`]): the composition loaded, with
    /// what solo and hide leave out. None with no composition.
    pub fn fingerprint(
        &self,
        files: &crate::changed::Files,
    ) -> Option<crate::changed::Fingerprint> {
        let comp = self.comp.as_ref()?;
        Some(crate::changed::Fingerprint::of(
            comp,
            files,
            &self.solo,
            &self.hidden,
        ))
    }

    /// What the composition loaded plays: all of it, or only the elements `shown` named to be heard.
    pub fn sound_track(&self) -> Option<moga_format::sounds::Track> {
        let heard: Vec<&str> = self.heard.iter().map(String::as_str).collect();
        Some(moga_format::sounds::track_of(self.comp.as_ref()?, &heard))
    }

    /// [`sound_track`](Self::sound_track) when only some elements are heard; None for the whole film's.
    pub fn heard_track(&self) -> Option<moga_format::sounds::Track> {
        (!self.heard.is_empty())
            .then(|| self.sound_track())
            .flatten()
    }

    /// Shows and plays what `other` was last asked to (`shown`).
    pub fn look_as(&mut self, other: &Session) {
        self.solo = other.solo.clone();
        self.hidden = other.hidden.clone();
        self.heard = other.heard.clone();
    }

    /// The elements alone heard; none: the whole film's sound.
    pub fn heard(&self) -> &[String] {
        &self.heard
    }

    pub fn new(device_fonts: bool) -> Self {
        let mut painter = Painter::new(device_fonts);
        // pictures and clips: natively opened from the working folder; on the web asked of the host (`wants`)
        painter.media = Some(crate::media::Media::new(crate::media::native(), "."));
        Self {
            painter,
            handed: Default::default(),
            comp: None,
            tuned: None,
            solo: vec![],
            hidden: vec![],
            heard: vec![],
            sounds: HashMap::new(),
            editable: vec![],
            colour: crate::colour::Output::Srgb,
            view: None,
            view_config: None,
        }
    }

    /// Gives `gpu` the pages the host hands in as its outside renderer, unless it has one of its own.
    pub fn attach(&self, gpu: &mut Renderer) {
        if gpu.outside.is_none() {
            gpu.outside = Some(Box::new(crate::outside::handed::HandedRenderer(
                self.handed.clone(),
            )));
        }
    }

    /// Has `gpu` draw an export's planes in the colour `deliver` asked for; every other frame is sRGB.
    pub fn leave(&self, gpu: &mut Renderer, step: &Step) {
        gpu.output = match step {
            Step::Planes(..) => self.colour,
            _ => crate::colour::Output::Srgb,
        };
    }

    /// The layout of the planes read back, by its name in the answer.
    pub fn layout(&self) -> &'static str {
        match planes_layout(self.colour) {
            crate::encode::Layout::Nv12 => "nv12",
            _ => "p010",
        }
    }

    fn comp(&self) -> Result<&Comp, String> {
        self.comp.as_ref().ok_or_else(|| "no source loaded".into())
    }

    /// Answers a request that needs no GPU, or hands back the frame one asks to draw.
    pub fn answer(&mut self, req: Request, bytes: Option<&[u8]>) -> Result<Step, String> {
        // The draw and its readbacks never share decoded frames. Asynchronous host
        // replies carry the element they were requested for, regardless of the current draw.
        if let Some(media) = &mut self.painter.media {
            media.host_preview =
                matches!(req, Request::Draw { preview: true, .. }) && media.host_decodes();
        }
        Ok(Step::Done(match req {
            Request::Font {
                family,
                ranges,
                weight,
                italic,
            } => {
                let bytes = bytes.ok_or("a font comes with its bytes")?;
                let face = FaceInfo {
                    family: family.as_deref(),
                    ranges: &ranges,
                    weight,
                    italic,
                };
                self.painter.add_font(bytes, face)?;
                json!({})
            }
            Request::Faces { css } => json!(crate::fonts::faces_in(&css)),
            Request::Load {
                entry,
                files,
                lang,
                tune,
            } => {
                let mut out =
                    format::compile_in(&entry, lang.as_deref(), &|p| files.get(p).cloned());
                self.comp = out.comp.take();
                self.tuned = (!tune).then(Vec::new);
                let editable = std::mem::take(&mut out.editable);
                if !tune {
                    self.editable = editable;
                }
                let mut answer = serde_json::to_value(&out).map_err(|e| e.to_string())?;
                if let Some(o) = answer.as_object_mut() {
                    o.remove("editable");
                }
                answer
            }
            Request::Tune { over } => {
                let comp = self.comp.as_mut().ok_or("no source loaded")?;
                let Some(tuned) = &mut self.tuned else {
                    return Ok(Step::Done(json!(false)));
                };
                for old in tuned.drain(..).rev() {
                    comp.untune(old);
                }
                match over {
                    None => json!(true),
                    Some(values) => match tune_in_place(comp, &values) {
                        Some(next) => {
                            *tuned = next;
                            json!(true)
                        }
                        None => json!(false),
                    },
                }
            }
            Request::Editable { props } => {
                let of = |e: &format::Editable| {
                    props.iter().any(|(id, prop)| {
                        e.path
                            .strip_prefix(id.as_str())
                            .and_then(|r| r.strip_prefix('/'))
                            .and_then(|r| r.strip_prefix(prop.as_str()))
                            .is_some_and(|r| r.is_empty() || r.starts_with("/keys/"))
                    })
                };
                json!(self.editable.iter().filter(|e| of(e)).collect::<Vec<_>>())
            }
            Request::Meta => match &self.comp {
                Some(c) => json!({
                    "width": c.width,
                    "height": c.height,
                    "rate": { "num": c.rate.num, "den": c.rate.den },
                    "frames": c.frames(),
                    "duration": c.duration,
                }),
                None => Value::Null,
            },
            Request::Sounds => match self.sound_track() {
                Some(track) => serde_json::to_value(track).map_err(|e| e.to_string())?,
                None => Value::Null,
            },
            Request::Shown {
                solo,
                hidden,
                heard,
            } => {
                self.solo = solo;
                self.hidden = hidden;
                self.heard = heard;
                json!({})
            }
            Request::Draw {
                at, scale, still, ..
            } => {
                return Ok(Step::Show(draw_at(self.frame_at(at)?, scale, still)));
            }
            Request::Pixels {
                at,
                scale,
                still,
                width,
                size,
                ground,
            } => {
                let mut frame = draw_at(self.frame_at(at)?, scale, still);
                if let Some([w, h]) = size {
                    draw_in(&mut frame, f64::from(w), f64::from(h));
                }
                if !ground {
                    frame.ground = None;
                }
                return Ok(Step::Read(frame, width));
            }
            Request::Planes { at, size } => {
                return Ok(Step::Planes(self.frame_at(at)?, size.map(|[w, h]| (w, h))));
            }
            Request::Deliver { colour } => {
                use crate::colour::Output;
                let colour = match colour {
                    Some(c) => Output::parse(&c)?,
                    None => Output::Srgb,
                };
                if colour == Output::ExtendedLinear {
                    return Err("a film is written in srgb, p3, pq or hlg".into());
                }
                self.colour = colour;
                json!({})
            }
            Request::DrawList { frame } => return Ok(Step::Show(frame)),
            Request::PixelsList { frame } => return Ok(Step::Read(frame, None)),
            Request::Boxes { at, ids } => {
                let t = at.seconds()?;
                let comp = self.comp.as_ref().ok_or("no source loaded")?;
                let ids: Vec<&str> = ids.iter().map(String::as_str).collect();
                json!(comp.with_lay(&mut self.painter, |measure| comp.boxes(
                    t,
                    &ids,
                    Some(measure)
                )))
            }
            Request::Hit { at, x, y } => {
                let t = at.seconds()?;
                let comp = self.comp.as_ref().ok_or("no source loaded")?;
                let solo: Vec<&str> = self.solo.iter().map(String::as_str).collect();
                let hidden: Vec<&str> = self.hidden.iter().map(String::as_str).collect();
                json!(comp.with_lay(&mut self.painter, |measure| comp.hit(
                    t,
                    x,
                    y,
                    &solo,
                    &hidden,
                    Some(measure)
                )))
            }
            Request::Page { at, id, area } => {
                let t = at.seconds()?;
                let comp = self.comp.as_ref().ok_or("no source loaded")?;
                let found = comp.with_lay(&mut self.painter, |measure| {
                    comp.page(t, &id, area, Some(measure))
                });
                match found {
                    Some((
                        crate::scene::Item::Outside {
                            w,
                            h,
                            src,
                            t,
                            fps,
                            params,
                            duration,
                            ..
                        },
                        under,
                    )) => {
                        let wanted = self.handed.borrow().picked(&crate::outside::Request {
                            src: &src,
                            t,
                            fps,
                            css: [w, h].map(|v| (v.round() as u32).clamp(1, 4096)),
                            scale: 1.0,
                            params: &params,
                            duration,
                            mode: crate::outside::Mode::Export,
                        });
                        json!({ "wanted": wanted, "area": under.area, "to": under.to })
                    }
                    _ => Value::Null,
                }
            }
            Request::PageScripts => {
                json!({ "shim": crate::outside::SHIM, "pick": crate::outside::PICK })
            }
            Request::Clip {
                src,
                times,
                end,
                reading,
                preview,
            } => {
                self.media()
                    .feed_for(&src, preview, reading, crate::media::Timing { times, end });
                json!({})
            }
            Request::Frame {
                reading,
                preview,
                src,
                index,
                width,
                height,
                ycbcr,
                turn,
            } => {
                let layout = match ycbcr {
                    None => crate::media::Layout::Rgba8,
                    Some(y) => y.layout()?,
                };
                let picture = pixels(bytes, width, height, layout, turn)?;
                self.media()
                    .put_frame_for(&src, preview, reading, index, picture)
                    .map_err(|e| e.0)?;
                json!({})
            }
            Request::Colour => {
                let bytes = bytes.ok_or("a picture's colour comes from its file's bytes")?;
                serde_json::to_value(crate::media::picture_colour(bytes))
                    .map_err(|e| e.to_string())?
            }
            Request::PreviewOriginal { src, held } => {
                self.media().preview_original(&src, held);
                json!({})
            }
            Request::Proxies { src } => {
                self.media().proxies_changed(src.as_deref());
                json!({})
            }
            Request::Working { from_bt709 } => {
                self.painter.working = match from_bt709 {
                    Some(m) => crate::colour::Working::from_bt709(m)?,
                    None => crate::colour::Working::BT709,
                };
                json!({})
            }
            Request::Interpret { src, colour } => {
                if let Some(id) = &colour
                    && !id.starts_with(crate::colour::CONFIG_SPACE)
                    && crate::colour::Source::interpret(id).is_none()
                {
                    return Err(format!("no colour interpretation {id}"));
                }
                self.media().interpret_id(&src, colour.as_deref());
                json!({})
            }
            Request::ColourConfig {
                config,
                working,
                paths,
                lengths,
            } => {
                let config = match config {
                    None => None,
                    Some(text) => {
                        use moga_format::ocio::{Config, json};
                        let b = json::bundle(&text, &paths, &lengths, bytes.unwrap_or_default())?;
                        let c = Config::load(&b)
                            .map_err(|e| serde_json::to_string(&e).unwrap_or(e.message))?;
                        Some((c, working))
                    }
                };
                self.media().set_colour_config(config);
                self.keep_view();
                json!({})
            }
            Request::View { display, view } => {
                self.view = display.zip(view);
                self.view_config = None;
                if let Err(e) = self.find_view() {
                    // refused: nothing is kept, and frames leave through the output transform
                    self.view = None;
                    return Err(e);
                }
                json!({})
            }
            Request::Picture {
                src,
                width,
                height,
                colour,
            } => {
                let mut picture = pixels(bytes, width, height, crate::media::Layout::Rgba8, 0)?;
                picture.colour = colour;
                self.media().insert(&src, -1, picture);
                json!({})
            }
            Request::Sound { src } => {
                let bytes = bytes.unwrap_or_default();
                if !bytes.len().is_multiple_of(4 * crate::mix::CHANNELS) {
                    return Err(format!("{src}: samples come as stereo 32-bit floats"));
                }
                let samples = bytes
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .map(|b| f32::from_le_bytes(*b))
                    .collect();
                self.sounds.insert(src, samples);
                json!({})
            }
            Request::Mix { sounds, from, len } => {
                let samples = |src: &str| self.sounds.get(src).map(Vec::as_slice);
                let Some(m) = crate::mix::mix(&sounds, samples, from, len)? else {
                    return Ok(Step::Done(json!({ "frames": 0 })));
                };
                return Ok(Step::Data(
                    json!({ "frames": m.len() / crate::mix::CHANNELS }),
                    m.iter().flat_map(|v| v.to_le_bytes()).collect(),
                ));
            }
            Request::Baked { name, size } => {
                let bytes = bytes.ok_or("a baked frame comes with its file's bytes")?;
                return Ok(match crate::baked::decode(&name, bytes, size) {
                    Ok(px) => Step::Data(json!({}), px),
                    Err(miss) => Step::Done(json!({ "miss": match miss {
                        crate::baked::Miss::Corrupt => "corrupt",
                        crate::baked::Miss::Unreadable => "unreadable",
                    } })),
                });
            }
            Request::Key {
                at,
                stamp,
                scale,
                still,
            } => {
                let frame = draw_at(self.frame_at(at)?, scale, still);
                let mut pages = std::collections::BTreeMap::new();
                let mut unhashed = std::collections::BTreeSet::new();
                if has_pages(&self.comp()?.nodes) {
                    let prims = self.painter.layout_only(&frame);
                    let handed = self.handed.borrow();
                    for job in &prims.outside {
                        match handed.folder_of(&job.src) {
                            Some(folder) => _ = pages.insert(job.src.clone(), folder),
                            None => _ = unhashed.insert(job.src.clone()),
                        }
                    }
                }
                if !unhashed.is_empty() {
                    return Ok(Step::Done(json!({ "unhashed": unhashed })));
                }
                let key = frame_key(&frame, &stamp, &mut self.painter, &pages);
                let pages: std::collections::BTreeMap<_, _> = pages
                    .into_iter()
                    .map(|(src, f)| (src, format!("{f:032x}")))
                    .collect();
                json!({ "key": key, "pages": pages })
            }
            Request::Encode { name, width } => {
                let px = bytes.ok_or("a frame to encode comes with its pixels")?;
                return Ok(Step::Data(
                    json!({}),
                    crate::baked::encode(&name, px, width),
                ));
            }
            Request::Show {
                name,
                width,
                height,
            } => {
                let file = bytes.ok_or("a baked frame comes with its file's bytes")?;
                let size = 4 * width as usize * height as usize;
                let px = match crate::baked::decode(&name, file, size) {
                    Ok(px) => px,
                    Err(miss) => {
                        return Ok(Step::Done(json!({ "miss": match miss {
                            crate::baked::Miss::Corrupt => "corrupt",
                            crate::baked::Miss::Unreadable => "unreadable",
                        } })));
                    }
                };
                // the pixels as a picture filling a frame of their size, drawn as any frame is
                let picture = pixels(Some(&px), width, height, crate::media::Layout::Rgba8, 0)?;
                self.media().insert(BAKED_SRC, -1, picture);
                let frame: Frame = serde_json::from_value(json!({
                    "width": width,
                    "height": height,
                    // read back after any view: shown as they are
                    "codes": true,
                    "items": [{
                        "kind": "image",
                        "place": { "x": width as f64 / 2.0, "y": height as f64 / 2.0 },
                        "w": width,
                        "h": height,
                        "src": BAKED_SRC,
                    }],
                }))
                .map_err(|e| e.to_string())?;
                return Ok(Step::Show(frame));
            }
            Request::File { src } => {
                let bytes = bytes.ok_or("a file comes with its bytes")?;
                if src.to_ascii_lowercase().ends_with(".cube") {
                    let text = std::str::from_utf8(bytes).map_err(|e| format!("{src}: {e}"))?;
                    self.media().insert_lut(&src, text);
                } else {
                    self.media().insert_svg(&src, bytes);
                }
                json!({})
            }
            Request::Outside {
                key,
                frame,
                width,
                height,
            } => {
                let bytes = bytes.ok_or("a page's frame comes with its bytes")?;
                self.handed
                    .borrow_mut()
                    .hand(&key, frame, width, height, bytes.to_vec())?;
                json!({})
            }
            Request::PageFolders { folders } => {
                let mut handed = self.handed.borrow_mut();
                for (src, hex) in folders {
                    let hash = hex
                        .map(|hex| {
                            u128::from_str_radix(&hex, 16).map_err(|_| {
                                format!("pageFolders {src}: {hex} is not 32 hex digits")
                            })
                        })
                        .transpose()?;
                    handed.folder(&src, hash);
                }
                json!({})
            }
            Request::OutsideKept {
                key,
                frame,
                name,
                width,
                height,
            } => {
                let file = bytes.ok_or("a kept page frame comes with its file's bytes")?;
                let size = 4 * width as usize * height as usize;
                match crate::baked::decode(&name, file, size) {
                    Ok(px) => {
                        self.handed
                            .borrow_mut()
                            .hand_kept(&key, frame, width, height, px);
                        json!({})
                    }
                    Err(miss) => json!({ "miss": match miss {
                        crate::baked::Miss::Corrupt => "corrupt",
                        crate::baked::Miss::Unreadable => "unreadable",
                    } }),
                }
            }
            Request::EncodePage { name, width } => {
                let mut px = bytes
                    .ok_or("a page frame to keep comes with its pixels")?
                    .to_vec();
                crate::outside::handed::premultiply(&mut px);
                return Ok(Step::Data(
                    json!({}),
                    crate::baked::encode(&name, &px, width),
                ));
            }
            Request::PageBake {
                at,
                count,
                preview,
                scale,
            } => {
                // a composition with no `<Html>` element has no page frames anywhere: the host stops at once, and no
                // frame is laid out for nothing
                let comp = self.comp()?;
                if !has_pages(&comp.nodes) {
                    return Ok(Step::Done(
                        json!({ "pages": [], "unhashed": [], "none": true }),
                    ));
                }
                let mut names = std::collections::HashSet::new();
                let mut pages = Vec::new();
                // pages kept whose folder the host has not hashed yet: none of their frames can be named until it has
                let mut unhashed = std::collections::BTreeSet::new();
                for i in 0..count.min(PAGE_BAKE_MOST) as i64 {
                    let frame = self.frame_at(At {
                        frame: at.frame + i,
                        rate: at.rate,
                    })?;
                    // which pages it lays out is the same with motion blur and without
                    let frame = draw_at(frame, scale, false);
                    // only what the frame lays out: nothing is drawn, no page is asked for, and the clips of the
                    // frame the preview shows stay as they are
                    let prims = self.painter.layout_only(&frame);
                    let handed = self.handed.borrow();
                    for job in &prims.outside {
                        if crate::outside::kept(&job.src) && !handed.knows(&job.src) {
                            unhashed.insert(job.src.clone());
                        }
                    }
                    for w in handed.to_bake(&prims.outside, !preview) {
                        if names.insert(w.names[0].clone()) {
                            pages.push(w);
                        }
                    }
                }
                json!({ "pages": pages, "unhashed": unhashed })
            }
            Request::Values { at, wants } => {
                let t = at.seconds()?;
                let comp = self.comp()?;
                Value::Array(
                    wants
                        .iter()
                        .map(|w| comp.value_at(&w.id, &w.attr, t).unwrap_or(Value::Null))
                        .collect(),
                )
            }
            Request::Viewpoint { viewpoint } => {
                self.comp.as_mut().ok_or("no source loaded")?.viewpoint = viewpoint;
                json!({})
            }
            Request::CameraPoses { frames } => {
                serde_json::to_value(self.comp()?.camera_poses(&frames))
                    .map_err(|e| e.to_string())?
            }
        }))
    }

    fn media(&mut self) -> &mut crate::media::Media {
        self.painter
            .media
            .get_or_insert_with(|| crate::media::Media::new(crate::media::native(), ""))
    }

    /// The frames of fed clips wanted since this was last asked, as `draw` and `pixels` answer them; None when none.
    pub fn wants(&mut self) -> Option<Value> {
        let wants = self.painter.media.as_mut()?.wants();
        (!wants.is_empty()).then(|| json!(wants))
    }

    fn glyph_diagnostics(&self, v: &mut Value) {
        if !self.painter.no_glyph().is_empty() {
            v["noGlyph"] = self.painter.no_glyph().into();
        }
        if !self.painter.unsupported_glyphs().is_empty() {
            v["unsupportedGlyphs"] = json!(self.painter.unsupported_glyphs());
        }
    }

    /// What a drawn frame answers: its tally, the frames it wanted, and the pages it wanted from the host.
    pub fn drawn(&mut self, t: Tally) -> Value {
        let mut v = json!({ "items": t.items, "glyphs": t.glyphs });
        self.glyph_diagnostics(&mut v);
        if let Some(w) = self.wants() {
            v["wants"] = w;
        }
        let pages = self.handed.borrow_mut().take_wanted();
        if !pages.is_empty() {
            v["pages"] = json!(pages);
        }
        v
    }

    /// What a frame read back answers: its size, and the frames it wanted.
    pub fn read_back(&mut self, w: u32, h: u32) -> Value {
        let mut v = json!({ "width": w, "height": h });
        self.glyph_diagnostics(&mut v);
        if let Some(wants) = self.wants() {
            v["wants"] = wants;
        }
        // a read back waits for its pages as for its clips' frames: the host hands them in and reads again
        let pages = self.handed.borrow_mut().take_wanted();
        if !pages.is_empty() {
            v["pages"] = json!(pages);
        }
        v
    }

    /// The frame at `at`, with what solo and hide leave out (`shown`): what `draw` shows.
    /// The painter's view ([`crate::Painter::view`]): the one asked for, through the config the engine reads now. Made
    /// again only when that config is another than its program was made from; refused when the config has no such
    /// view or no config is read, and then frames leave through the output transform.
    fn find_view(&mut self) -> Result<(), String> {
        let Some((display, view)) = self.view.clone() else {
            self.painter.view = None;
            return Ok(());
        };
        self.media();
        let config = self.painter.media.as_mut().and_then(|m| m.colour_config());
        if let (Some((c, _)), Some(was)) = (&config, &self.view_config)
            && std::sync::Arc::ptr_eq(c, was)
        {
            return Ok(());
        }
        let config = config.map(|(c, w)| (c.clone(), w.to_owned()));
        self.painter.view = None;
        self.view_config = None;
        let (config, working) = config.ok_or_else(|| {
            format!(
                "no colour configuration is read: display {display}, view {view} cannot be drawn"
            )
        })?;
        let program = config
            .view_processor(&working, &display, &view)
            .map_err(|e| serde_json::to_string(&e).unwrap_or(e.message))?
            .program();
        self.painter.view = Some(std::sync::Arc::new(program));
        self.view_config = Some(config);
        Ok(())
    }

    /// The view asked for, found again in the config read now; let go (frames leave through the output transform)
    /// when that config lacks it, which the host learns from the config's own views (ops/colour-views.ts).
    fn keep_view(&mut self) {
        if let Err(e) = self.find_view() {
            eprintln!("moga-gpu: display view let go: {e}");
            self.view = None;
        }
    }

    pub fn frame_at(&mut self, at: At) -> Result<Frame, String> {
        if self.view.is_some() {
            // natively the project's moga.json can name another config since
            self.keep_view();
        }
        let t = at.seconds()?;
        let comp = self.comp.as_ref().ok_or("no source loaded")?;
        if self.solo.is_empty() && self.hidden.is_empty() {
            let painter = &mut self.painter;
            return Ok(comp.frame_lay(t, &mut *painter));
        }
        let solo: Vec<&str> = self.solo.iter().map(String::as_str).collect();
        let hidden: Vec<&str> = self.hidden.iter().map(String::as_str).collect();
        Ok(comp.frame_shown_lay(t, &solo, &hidden, &mut self.painter))
    }
}

/// Draws `frame` into a texture of its own and reads its pixels back: RGBA, premultiplied, row by row, at the
/// frame's size, or shrunk on the GPU to `width` (its height in proportion, at least 1) when that is smaller, so a
/// cover reads a ninth of a 1080p frame's bytes. Natively the device is polled until the copy lands; on the web the
/// browser maps the buffer later. Drawn again when the system stopped the GPU meanwhile ([`Renderer::whole`]).
pub async fn read(
    painter: &mut Painter,
    gpu: &mut Renderer,
    frame: &Frame,
    width: Option<u32>,
) -> Result<(u32, u32, Vec<u8>), String> {
    gpu.whole(async |gpu| read_once(painter, gpu, frame, width).await)
        .await
}

async fn read_once(
    painter: &mut Painter,
    gpu: &mut Renderer,
    frame: &Frame,
    width: Option<u32>,
) -> Result<(u32, u32, Vec<u8>), String> {
    painter.draws_with(gpu);
    let (prims, _) = painter.paint(frame);
    prims.whole()?;
    let (w, h) = (prims.width, prims.height);
    let target = gpu.target(w, h);
    gpu.draw_target(
        &prims,
        &target.create_view(&wgpu::TextureViewDescriptor::default()),
    );
    if let Some(why) = gpu.refused_frame() {
        return Err(why.to_owned());
    }
    let mut enc = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
    let (w, h, read) = match width.filter(|&to| to > 0 && to < w) {
        Some(to) => {
            let th =
                ((u64::from(h) * u64::from(to) + u64::from(w) / 2) / u64::from(w)).max(1) as u32;
            (to, th, gpu.shrunk(&mut enc, &target, to, th))
        }
        None => (w, h, target),
    };
    let copy = Copy::new(&gpu.device, &mut enc, &[(&read, 4)]);
    gpu.queue.submit([enc.finish()]);
    Ok((w, h, copy.take(&gpu.device, &gpu.queue).await?))
}

/// The planes a film leaving in `colour` is read back as: 10-bit in HDR.
fn planes_layout(colour: crate::colour::Output) -> crate::encode::Layout {
    if colour.is_hdr() {
        crate::encode::Layout::P010
    } else {
        crate::encode::Layout::Nv12
    }
}

/// Draws `frame` as [`read`] does and converts it into the planes an export encodes ([`crate::encode::Convert`], made
/// the first time into `convert`, in the renderer's colour space): NV12 (P010 in HDR), Y then CbCr, rows packed. Its size is the
/// frame's, or `size` when given: the frame drawn at it ([`Painter::paint_at`]), not drawn whole and resized.
pub async fn planes(
    painter: &mut Painter,
    gpu: &mut Renderer,
    convert: &mut Option<crate::encode::Convert>,
    frame: &Frame,
    size: Option<(u32, u32)>,
) -> Result<(u32, u32, Vec<u8>), String> {
    gpu.whole(async |gpu| {
        let drawn = planes_once(painter, gpu, convert, frame, size).await;
        if gpu.was_stopped() {
            // its constants are on the GPU too
            *convert = None;
        }
        drawn
    })
    .await
}

async fn planes_once(
    painter: &mut Painter,
    gpu: &mut Renderer,
    convert: &mut Option<crate::encode::Convert>,
    frame: &Frame,
    size: Option<(u32, u32)>,
) -> Result<(u32, u32, Vec<u8>), String> {
    use crate::encode::{Convert, Planes};
    painter.draws_with(gpu);
    let (prims, _) = painter.paint_at(frame, size);
    prims.whole()?;
    let (w, h) = (prims.width, prims.height);
    if !w.is_multiple_of(2) || !h.is_multiple_of(2) {
        return Err(format!(
            "{w}×{h}: 4:2:0 video needs an even width and height"
        ));
    }
    let working = gpu.draw_working(&prims);
    if let Some(why) = gpu.refused_frame() {
        return Err(why.to_owned());
    }
    // made again when the project's working space or what it leaves in changed since (both are in the conversion)
    if convert.as_ref().is_some_and(|c| {
        (c.working, c.encoded, c.colour) != (gpu.working, gpu.delivers_codes(), gpu.output)
    }) {
        *convert = None;
    }
    let encoded = gpu.delivers_codes();
    let convert = convert.get_or_insert_with(|| {
        Convert::new(
            &gpu.device,
            gpu.output,
            &gpu.working,
            planes_layout(gpu.output),
            encoded,
        )
    });
    let layout = convert.planes;
    let (yf, uvf) = convert.formats();
    let bytes = layout.bits().div_ceil(8);
    let (cw, ch) = layout.chroma(w, h);
    let plane = |width, height, format| {
        gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("moga-gpu planes"),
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
            texture_binding_view_dimension: None,
        })
    };
    let (y, uv) = (plane(w, h, yf), plane(cw, ch, uvf));
    let mut enc = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
    convert.record(
        &gpu.device,
        &mut enc,
        &working,
        &Planes {
            y: y.create_view(&Default::default()),
            uv: Some(uv.create_view(&Default::default())),
        },
    );
    let copy = Copy::new(&gpu.device, &mut enc, &[(&y, bytes), (&uv, 2 * bytes)]);
    gpu.queue.submit([enc.finish()]);
    Ok((w, h, copy.take(&gpu.device, &gpu.queue).await?))
}

/// Textures copied into one buffer to read back, each at rows padded to 256 bytes as wgpu copies them.
pub(crate) struct Copy {
    buffer: wgpu::Buffer,
    /// each texture's offset in the buffer, its padded and packed row bytes, and its height
    parts: Vec<(u64, u32, u32, u32)>,
}

impl Copy {
    /// Records the copies of `textures` (each with its bytes a pixel) on `enc`.
    pub(crate) fn new(
        device: &wgpu::Device,
        enc: &mut wgpu::CommandEncoder,
        textures: &[(&wgpu::Texture, u32)],
    ) -> Self {
        let mut parts = vec![];
        let mut size = 0u64;
        for (t, bytes) in textures {
            let row = t.width() * bytes;
            let padded = row.div_ceil(256) * 256;
            parts.push((size, padded, row, t.height()));
            size += (padded * t.height()) as u64;
        }
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("moga-gpu read back"),
            size,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        for ((t, _), &(offset, padded, _, height)) in textures.iter().zip(&parts) {
            enc.copy_texture_to_buffer(
                t.as_image_copy(),
                wgpu::TexelCopyBufferInfo {
                    buffer: &buffer,
                    layout: wgpu::TexelCopyBufferLayout {
                        offset,
                        bytes_per_row: Some(padded),
                        rows_per_image: None,
                    },
                },
                wgpu::Extent3d {
                    width: t.width(),
                    height,
                    depth_or_array_layers: 1,
                },
            );
        }
        Self { buffer, parts }
    }

    /// The copies, once submitted, mapped and packed one after another, rows without padding.
    pub(crate) async fn take(
        self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
    ) -> Result<Vec<u8>, String> {
        let (tx, rx) = futures_channel::oneshot::channel();
        self.buffer
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |r| {
                let _ = tx.send(r);
            });
        #[cfg(not(target_arch = "wasm32"))]
        crate::gpu::wait(device, queue, wgpu::PollType::wait_indefinitely())?;
        #[cfg(target_arch = "wasm32")]
        let _ = (device, queue);
        rx.await
            .map_err(|_| "read back dropped".to_string())?
            .map_err(|e| format!("map: {e}"))?;
        let data = self
            .buffer
            .slice(..)
            .get_mapped_range()
            .map_err(|e| format!("map: {e}"))?;
        let mut out = Vec::with_capacity(self.parts.iter().map(|p| (p.2 * p.3) as usize).sum());
        for &(offset, padded, row, height) in &self.parts {
            for y in 0..height as usize {
                let at = offset as usize + y * padded as usize;
                out.extend_from_slice(&data[at..at + row as usize]);
            }
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(s: &mut Session, req: Value) -> Result<Step, String> {
        let req: Request = serde_json::from_value(req).map_err(|e| e.to_string())?;
        s.answer(req, None)
    }

    fn done(step: Result<Step, String>) -> Value {
        match step {
            Ok(Step::Done(v)) => v,
            Ok(_) => panic!("a frame, not an answer"),
            Err(e) => panic!("{e}"),
        }
    }

    const FILM: &str = r##"export default (
  <Composition id="film" width={320} height={180} fps={29.97} duration={2}>
    <Rect id="box" x={10} y={10} w={100} h={50} fill="#ff0000" />
  </Composition>
);"##;

    #[test]
    fn preview_tunes_replace_one_another_and_end_at_the_next_load() {
        let mut s = Session::new(false);
        let load = |s: &mut Session, src: &str| {
            done(ask(
                s,
                json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": src } }),
            ));
        };
        let tune =
            |s: &mut Session, over: Value| done(ask(s, json!({ "op": "tune", "over": over })));
        let corner = |s: &mut Session| {
            let at = json!({"frame": 0, "rate": {"num": 30, "den": 1}});
            let b = done(ask(s, json!({"op": "boxes", "at": at, "ids": ["box"]})));
            b[0]["quad"][0].clone()
        };
        load(&mut s, FILM);
        let original = corner(&mut s);
        assert_eq!(tune(&mut s, json!({"box": {"x": 110, "rotate": 45}})), true);
        assert_ne!(corner(&mut s), original);
        assert_eq!(tune(&mut s, json!({"box": {"x": 110}})), true);
        let moved = corner(&mut s);
        assert_eq!(
            moved[0].as_f64().unwrap() - original[0].as_f64().unwrap(),
            100.0
        );
        assert_eq!(moved[1], original[1]);
        assert_eq!(
            tune(&mut s, json!({"box": {"x": 80}, "missing": {"x": 20}})),
            false
        );
        assert_eq!(corner(&mut s), original);
        assert_eq!(tune(&mut s, json!({"box": {"scaleY": 2}})), true);
        assert_eq!(tune(&mut s, Value::Null), true);
        assert_eq!(corner(&mut s), original);
        assert_eq!(tune(&mut s, json!({"box": {"x": 90}})), true);
        load(&mut s, &FILM.replace("x={10}", "x={110}"));
        assert_eq!(tune(&mut s, Value::Null), true);
        assert_eq!(corner(&mut s), moved);
    }

    #[test]
    fn a_load_keeps_its_editable_spans_for_the_props_asked() {
        let mut s = Session::new(false);
        let src = FILM.replace("x={10}", "x={[{ at: 0, value: 10 }, { at: 1, value: 40 }]}");
        let out = done(ask(
            &mut s,
            json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": src } }),
        ));
        assert!(
            out.get("editable").is_none(),
            "the spans are asked for, not answered with the load"
        );
        let spans = |s: &mut Session, props: Value| {
            done(ask(s, json!({ "op": "editable", "props": props })))
                .as_array()
                .unwrap()
                .iter()
                .map(|e| {
                    let (a, b) = (
                        e["start"].as_u64().unwrap() as usize,
                        e["end"].as_u64().unwrap() as usize,
                    );
                    format!("{}={}", e["path"].as_str().unwrap(), &src[a..b])
                })
                .collect::<Vec<_>>()
        };
        assert_eq!(spans(&mut s, json!([["box", "y"]])), ["box/y=10"]);
        assert_eq!(
            spans(&mut s, json!([["box", "x"]])),
            [
                "box/x/keys/0/at=0",
                "box/x/keys/0/value=10",
                "box/x/keys/1/at=1",
                "box/x/keys/1/value=40"
            ]
        );
        // an element's id and a prop's name are matched whole
        assert!(
            spans(&mut s, json!([["bo", "y"], ["box", "h"]]))
                .iter()
                .all(|p| p.starts_with("box/h="))
        );
        // a tune of that source (values set in place) keeps the load's spans; another load brings its own
        let tuned = src.replace("y={10}", "y={1000}");
        done(ask(
            &mut s,
            json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": tuned }, "tune": true }),
        ));
        assert_eq!(spans(&mut s, json!([["box", "y"]])), ["box/y=10"]);
        done(ask(
            &mut s,
            json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": FILM } }),
        ));
        assert!(
            spans(&mut s, json!([["box", "x"]]))
                .iter()
                .all(|p| !p.contains("keys"))
        );
    }

    /// A preview's frame at a lower resolution has its share of the pixels and a name of its own; one asked for with no
    /// scale, as an export does, is the composition's size.
    #[test]
    fn a_frame_drawn_at_a_scale_is_smaller_and_named_apart() {
        let mut s = Session::new(false);
        done(ask(
            &mut s,
            json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": FILM } }),
        ));
        let at = json!({ "frame": 0, "rate": { "num": 30, "den": 1 } });
        let mut size =
            |scale: Value| match ask(&mut s, json!({ "op": "draw", "at": at, "scale": scale })) {
                Ok(Step::Show(frame)) => (frame.width, frame.height),
                _ => panic!("a frame"),
            };
        let full = size(json!(null));
        assert_eq!(size(json!(0.5)), (full.0 / 2.0, full.1 / 2.0));
        assert_eq!(size(json!(1)), full);
        let mut key = |scale: Value| {
            done(ask(
                &mut s,
                json!({ "op": "key", "at": at, "stamp": "", "scale": scale }),
            ))["key"]
                .clone()
        };
        let full = key(json!(null));
        assert!(full.is_string());
        assert_ne!(key(json!(0.5)), full);
        assert_ne!(key(json!(0.5)), key(json!(0.25)));
    }

    /// Without motion blur a frame has a name of its own while something in it moves, and the same one where nothing does.
    #[test]
    fn a_still_frame_leaves_the_streaks_out() {
        let film = r##"export default (
  <Composition id="film" width={64} height={36} fps={30} duration={2}>
    <Rect id="r" x={(t) => 60 * Math.min(t, 1)} y={18} w={10} h={10} fill="#fff" motionBlur={360} />
  </Composition>
);"##;
        let mut s = Session::new(false);
        done(ask(
            &mut s,
            json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": film } }),
        ));
        let at = |frame: u32| json!({ "frame": frame, "rate": { "num": 30, "den": 1 } });
        let mut streaks = |frame: u32, still: bool| match ask(
            &mut s,
            json!({ "op": "draw", "at": at(frame), "still": still }),
        ) {
            Ok(Step::Show(f)) => (f.flat_items().iter())
                .filter(|i| {
                    matches!(
                        i,
                        moga_format::scene::Item::Push {
                            streak: Some(_),
                            ..
                        }
                    )
                })
                .count(),
            _ => panic!("a frame"),
        };
        assert_eq!((streaks(10, false), streaks(10, true)), (1, 0));
        let mut key = |frame: u32, still: bool| {
            done(ask(
                &mut s,
                json!({ "op": "key", "at": at(frame), "stamp": "", "still": still }),
            ))["key"]
                .clone()
        };
        assert_ne!(key(10, true), key(10, false));
    }

    #[test]
    fn pixels_leave_the_ground_out_when_asked() {
        let mut s = Session::new(false);
        let src = FILM.replace(
            "duration={2}>",
            r##"duration={0.0333} background="#102030">"##,
        );
        done(ask(
            &mut s,
            json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": src } }),
        ));
        let at = json!({ "frame": 0, "rate": { "num": 30000, "den": 1001 } });
        let ground = |s: &mut Session, req: Value| match ask(s, req) {
            Ok(Step::Read(frame, _)) => frame.ground,
            _ => panic!("pixels answer a frame to read"),
        };
        assert_eq!(
            ground(&mut s, json!({ "op": "pixels", "at": at })).as_deref(),
            Some("#102030")
        );
        assert_eq!(
            ground(&mut s, json!({ "op": "pixels", "at": at, "ground": false })),
            None
        );
        let meta = done(ask(&mut s, json!({ "op": "meta" })));
        assert_eq!(meta["frames"], json!(1), "a one-frame composition");
    }

    #[test]
    fn a_frame_is_an_index_at_a_rate() {
        let at: At =
            serde_json::from_value(json!({ "frame": 1798, "rate": { "num": 30000, "den": 1001 } }))
                .unwrap();
        assert_eq!(at.seconds().unwrap(), 1798.0 * 1001.0 / 30000.0);
        let zero: At =
            serde_json::from_value(json!({ "frame": 1, "rate": { "num": 0, "den": 1 } })).unwrap();
        assert!(zero.seconds().is_err());
    }

    #[test]
    fn loads_then_answers_meta_boxes_and_values() {
        let mut s = Session::new(false);
        assert!(done(ask(&mut s, json!({ "op": "meta" }))).is_null());
        let out = done(ask(
            &mut s,
            json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": FILM } }),
        ));
        let errors: Vec<&Value> = out["diagnostics"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|d| d["severity"] == "error")
            .collect();
        assert!(errors.is_empty(), "{errors:?}");
        let meta = done(ask(&mut s, json!({ "op": "meta" })));
        assert_eq!(meta["rate"], json!({ "num": 30000, "den": 1001 }));
        assert_eq!(meta["width"], json!(320.0));
        let at = json!({ "frame": 3, "rate": { "num": 30000, "den": 1001 } });
        let boxes = done(ask(
            &mut s,
            json!({ "op": "boxes", "at": at, "ids": ["box"] }),
        ));
        assert_eq!(boxes.as_array().unwrap().len(), 1, "{boxes}");
        let hit = done(ask(
            &mut s,
            json!({ "op": "hit", "at": at, "x": 50, "y": 30 }),
        ));
        assert_eq!(hit, json!([{ "ids": ["box"], "alpha": 1.0 }]));
        let values = done(ask(
            &mut s,
            json!({ "op": "values", "at": at, "wants": [{ "id": "box", "attr": "w" }, { "id": "nobody", "attr": "w" }] }),
        ));
        assert_eq!(values, json!([100.0, null]));
        assert!(matches!(
            ask(&mut s, json!({ "op": "draw", "at": at })),
            Ok(Step::Show(_))
        ));
    }

    const CLIP: &str = r##"export default (
  <Composition id="clip" width={64} height={36} fps={30} duration={2}>
    <Video id="v" src="clip.mp4" x={32} y={18} w={64} h={36} />
  </Composition>
);"##;

    #[test]
    fn a_clip_the_host_decodes_is_asked_for_and_taken() {
        let mut s = Session::new(false);
        done(ask(
            &mut s,
            json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": CLIP } }),
        ));
        let times: Vec<f64> = (0..60).map(|i| i as f64 / 30.0).collect();
        done(ask(
            &mut s,
            json!({ "op": "clip", "src": "clip.mp4", "times": times, "end": 2.0 }),
        ));
        let at = |f: i64| json!({ "frame": f, "rate": { "num": 30, "den": 1 } });
        // the host's side of a draw: paint, then what the answer says
        let draw = |s: &mut Session, f: i64| {
            let Ok(Step::Show(frame)) = ask(s, json!({ "op": "draw", "at": at(f) })) else {
                panic!("a frame")
            };
            let (_, tally) = s.painter.paint(&frame);
            s.drawn(tally)
        };
        let first = draw(&mut s, 0);
        assert_eq!(first["wants"][0]["frames"][0], json!(0), "{first}");
        assert_eq!(first["wants"][0]["waited"], json!(true));
        let px = vec![200u8; 2 * 2 * 4];
        let req: Request = serde_json::from_value(
            json!({ "op": "frame", "src": "clip.mp4", "index": 0, "width": 2, "height": 2 }),
        )
        .unwrap();
        assert!(matches!(s.answer(req, Some(&px)), Ok(Step::Done(_))));
        let req: Request = serde_json::from_value(
            json!({ "op": "frame", "src": "clip.mp4", "index": 1, "width": 2, "height": 2 }),
        )
        .unwrap();
        assert!(
            s.answer(req, Some(&px[..4])).is_err(),
            "the wrong number of bytes"
        );
        let again = draw(&mut s, 0);
        // drawn as asked: what it asks for now is only the frames ahead
        assert_eq!(again["wants"][0]["waited"], json!(false), "{again}");
        assert_eq!(again["wants"][0]["frames"][0], json!(1));
        assert!(again["items"].as_u64().unwrap() >= 1);
    }

    /// A frame the host decoded comes as NV12 where it is 8-bit, limited range and 4:2:0, and otherwise as its planes
    /// are, at their own depth, range and sampling: a camera Log clip's 10-bit full-range 4:2:2 kept code for code.
    #[test]
    fn a_frame_comes_as_its_planes_are() {
        use crate::media::{Layout, YuvMatrix};
        let layout = |y: Value| serde_json::from_value::<Ycbcr>(y).unwrap().layout();
        assert_eq!(
            layout(json!({ "matrix": "bt601" })),
            Ok(Layout::Nv12(YuvMatrix::Bt601))
        );
        let Ok(Layout::Yuv(p)) = layout(
            json!({ "matrix": "bt2020", "sixteen": true, "fullRange": true, "sampling": "422" }),
        ) else {
            panic!("its own planes")
        };
        assert_eq!(p.planes.matrix, YuvMatrix::Bt2020);
        assert!(p.planes.sixteen && p.planes.full_range && !p.alpha);
        assert_eq!(Layout::Yuv(p).bytes(4, 2), (8 + 4 * 2) * 2);
        assert!(layout(json!({ "matrix": "bt709", "sampling": "411" })).is_err());
        assert!(layout(json!({ "matrix": "smpte240m" })).is_err());
    }

    /// A page bake lays out the frames ahead of the one a resting preview shows (runtime/engine-page-bake.ts). The
    /// clips that frame shows stay as the host handed them in: drawn again (a seek back while paused), it is drawn
    /// from them at once, its clip neither let go as out of view nor asked for again under another key (#1546).
    #[test]
    fn a_page_bake_leaves_the_clips_of_the_frame_shown_as_they_are() {
        struct Host;
        impl crate::media::Backend for Host {
            fn name(&self) -> &'static str {
                "host"
            }
            fn fed(&self) -> bool {
                true
            }
            fn open_clip(
                &self,
                _: &std::path::Path,
                _: Option<crate::colour::Source>,
            ) -> Result<Box<dyn crate::media::Decoder>, crate::media::Error> {
                panic!("never opened here")
            }
            fn open_picture(
                &self,
                _: &std::path::Path,
                _: u64,
            ) -> Result<crate::media::Picture, crate::media::Error> {
                panic!("never opened here")
            }
        }
        let mut s = Session::new(false);
        done(ask(
            &mut s,
            json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": CLIP } }),
        ));
        s.painter.media = Some(crate::media::Media::new(Box::new(Host), "/"));
        let at = |f: i64| json!({ "frame": f, "rate": { "num": 30, "den": 1 } });
        // a preview's draw, as the web page's host makes it (runtime/engine-serve.ts)
        let draw = |s: &mut Session, f: i64| {
            let Ok(Step::Show(frame)) =
                ask(s, json!({ "op": "draw", "at": at(f), "preview": true }))
            else {
                panic!("a frame")
            };
            let (_, tally) = s.painter.paint(&frame);
            s.drawn(tally)
        };
        let first = draw(&mut s, 0);
        assert_eq!(
            first["wants"],
            json!([{ "src": "clip.mp4", "preview": "v", "frames": [], "waited": true, "open": true }])
        );
        let times: Vec<f64> = (0..60).map(|i| i as f64 / 30.0).collect();
        done(ask(
            &mut s,
            json!({ "op": "clip", "src": "clip.mp4", "preview": "v", "times": times, "end": 2.0 }),
        ));
        draw(&mut s, 0);
        let px = vec![200u8; 2 * 2 * 4];
        for index in 0..4 {
            let req: Request = serde_json::from_value(json!({
                "op": "frame", "src": "clip.mp4", "preview": "v", "index": index, "width": 2, "height": 2
            }))
            .unwrap();
            assert!(matches!(s.answer(req, Some(&px)), Ok(Step::Done(_))));
        }
        let shown = draw(&mut s, 0);
        assert_eq!(shown["wants"][0]["waited"], json!(false), "{shown}");

        // resting there, the page bake lays out the frames ahead; then the frame is drawn again
        done(ask(
            &mut s,
            json!({ "op": "pageBake", "at": at(0), "count": 60 }),
        ));
        let again = draw(&mut s, 0);
        let wants = again["wants"].as_array().cloned().unwrap_or_default();
        assert!(
            wants
                .iter()
                .all(|w| w["preview"] == "v" && w["open"].is_null() && w["waited"] == false),
            "{again}"
        );
    }

    #[test]
    fn a_loaded_compositions_sounds_are_what_mix_takes() {
        let mut s = Session::new(false);
        let req: Request = serde_json::from_value(json!({ "op": "sounds" })).unwrap();
        assert!(matches!(s.answer(req, None), Ok(Step::Done(Value::Null))));
        let song = "export default () => (<Audio id=\"a\" src=\"a.wav\" volume={0.5} />);\n";
        let src = "import Song from \"./song.tsx\";\nexport default (\n  <Composition id=\"c\" width={10} height={10} fps={30} duration={4}>\n    <Song id=\"g\" start={1} />\n  </Composition>\n);\n";
        let req: Request = serde_json::from_value(
            json!({ "op": "load", "entry": "c.tsx", "files": { "c.tsx": src, "song.tsx": song } }),
        )
        .unwrap();
        assert!(matches!(s.answer(req, None), Ok(Step::Done(_))));
        let req: Request = serde_json::from_value(json!({ "op": "sounds" })).unwrap();
        let Ok(Step::Done(v)) = s.answer(req, None) else {
            panic!("the sounds")
        };
        assert_eq!(
            v,
            // `clock`: where the component's clock, which its volume's keys are on, starts on the film's
            json!({ "sounds": [{ "id": "g/a", "src": "a.wav", "at": 1.0, "dur": 3.0, "volume": 0.5, "clock": 1.0 }] })
        );
        // as `mix` reads it
        let _: Vec<crate::mix::Sound> = serde_json::from_value(v["sounds"].clone()).unwrap();
    }

    #[test]
    fn sounds_handed_in_are_mixed_as_asked() {
        let mut s = Session::new(false);
        let tone: Vec<u8> = std::iter::repeat_n(0.5f32, 2 * 48_000)
            .flat_map(f32::to_le_bytes)
            .collect();
        let req: Request =
            serde_json::from_value(json!({ "op": "sound", "src": "a.wav" })).unwrap();
        assert!(matches!(s.answer(req, Some(&tone)), Ok(Step::Done(_))));
        let req: Request = serde_json::from_value(
            json!({ "op": "mix", "sounds": [{ "src": "a.wav", "at": 0.5, "volume": 2 }], "from": 0, "len": 1 }),
        )
        .unwrap();
        let Ok(Step::Data(v, bytes)) = s.answer(req, None) else {
            panic!("a mix")
        };
        assert_eq!(v["frames"], 48_000);
        let at = |i: usize| f32::from_le_bytes(bytes[i * 8..i * 8 + 4].try_into().unwrap());
        assert_eq!((at(0), at(36_000)), (0.0, 1.0));
    }

    /// A frame ops/preview-rgba.ts baked (engine/fixture/baked) comes back as its pixels; a damaged one as a miss.
    #[test]
    fn a_baked_frame_handed_in_comes_back_as_its_pixels() {
        let mut s = Session::new(false);
        let name = format!("{}.rgba.z", "a".repeat(64));
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("fixture/baked");
        let mut file = std::fs::read(dir.join(&name)).unwrap();
        let px: Vec<u8> = (0..64 * 40 * 4).map(|i| (i * 31 % 251) as u8).collect();
        let req = json!({ "op": "baked", "name": name, "size": px.len() });
        let Ok(Step::Data(_, bytes)) =
            s.answer(serde_json::from_value(req.clone()).unwrap(), Some(&file))
        else {
            panic!("its pixels")
        };
        assert_eq!(bytes, px);
        *file.last_mut().unwrap() ^= 1;
        let Ok(Step::Done(v)) = s.answer(serde_json::from_value(req).unwrap(), Some(&file)) else {
            panic!("a miss")
        };
        assert_eq!(v["miss"], "corrupt");
    }

    #[test]
    fn says_what_is_wrong() {
        let mut s = Session::new(false);
        let at = json!({ "frame": 0, "rate": { "num": 30, "den": 1 } });
        assert_eq!(
            ask(&mut s, json!({ "op": "draw", "at": at }))
                .err()
                .unwrap(),
            "no source loaded"
        );
        assert!(ask(&mut s, json!({ "op": "font" })).is_err());
        assert!(ask(&mut s, json!({ "op": "teleport" })).is_err());
    }
}
