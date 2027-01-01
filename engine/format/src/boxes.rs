//! What the preview says about the elements it draws, for the transform box on the frame (core/preview-boxes.ts,
//! docs/decisions/timeline.md §7.19): where each element is drawn ([`PreviewBox`]) and which elements are under a
//! point, front to back. It is answered from the frame drawn.
//!
//! A frame is sampled with marks on: each element notes the run of items it drew (`format::Comp::marked`). Replaying
//! the frame's pushes gives the map from each item's space to the frame.

use crate::scene::{Frame, Item, Place};
use kurbo::{Affine, BezPath, Point, Rect, Shape};
use serde::Serialize;

/// One element as drawn on the frame shown (core/preview-boxes.ts `PreviewBox`).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PreviewBox {
    /// the element's editable path: its id
    pub id: String,
    /// its own box (local pixels) and its anchor in it
    pub w: f64,
    pub h: f64,
    pub anchor_x: f64,
    pub anchor_y: f64,
    /// local pixels to frame pixels, [a, b, c, d, e, f] as CSS orders it
    pub matrix: [f64; 6],
    /// the local box's corners in frame pixels: top left, top right, bottom right, bottom left
    pub quad: [[f64; 2]; 4],
    /// the space its x and y are in to frame pixels
    pub parent: [f64; 6],
    /// whether `matrix` is exact (nothing turned in depth on the way)
    pub flat: bool,
    /// whether anything of it shows (on the frame, not fully transparent)
    pub visible: bool,
    /// whether it is drawn at all (not fully transparent), on the frame or off it: the Studio's canvas outlines and
    /// picks what lies outside the frame (studio/features/preview-view.ts)
    pub drawn: bool,
    /// whether it may paint outside `quad`: a shadow, a glow, a blur or a stroke on it or on what holds it, its other
    /// copies in a `<Repeat>`, or words, whose ink only the renderer knows
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub spills: bool,
    /// the elements holding it (its groups, the components placing it), innermost first
    pub within: Vec<String>,
    /// The track whose clip it is, or is in; none in a film with no tracks.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub track: Option<String>,
    /// a split text's units as drawn (moved and scaled by their looks), each one's corners in frame pixels as `quad`
    /// orders them, in the text's unit order; empty for anything else
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub units: Vec<[[f64; 2]; 4]>,
    /// where it stands in depth, for the preview's axis handles (#2000): none when no camera sees it in perspective
    #[serde(skip_serializing_if = "Option::is_none")]
    pub depth: Option<Depth>,
}

/// An element in depth as the preview's axis handles move it (core/axis-handles.ts, #2000): the space it is seen in
/// (its container's 3D space, where `camera_rig` reads a camera's pose) to the composition's frame, its anchor as drawn
/// there, and where a step of its own x, y and z takes that anchor.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Depth {
    /// (x, y, z, 1) of that space to the composition's frame, a projective map row by row (3 × 4): the camera's
    /// projection after the pushes its container is drawn through; the third row is how far ahead of the eye
    pub view: [f64; 12],
    /// its anchor, where its x, y and z put it, in that space
    pub pivot: [f64; 3],
    /// where a step of 1 of its own x, y and z moves the anchor in that space (the layers it follows turn and scale it)
    pub moves: [[f64; 3]; 3],
    /// its own x, y and z as they are now
    pub own: [f64; 3],
    /// the plane it is drawn on runs along these, unit vectors in that space: a point (a, b) of its box from its anchor
    /// is `pivot + a·plane[0] + b·plane[1]` before its own turn on the plane
    pub plane: [[f64; 3]; 2],
    /// who sees it: "camera", the camera filming its container; "own", the 50 mm lens of a layer switched into depth
    /// where no camera films
    pub lens: &'static str,
    /// how it is turned, for the preview's rotation rings; none where its own turn in depth is not drawn (a group with
    /// a perspective of its own, a layer drawn facing a turned camera)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub turn: Option<Turn>,
}

/// How an element in depth is turned (core/axis-rings.ts, #2000): its plane as drawn is `parent · Rx · Ry · Rz` of
/// its own rotateX, rotateY and rotate, and it turns about `about`, the point its originZ puts in front of its anchor.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Turn {
    /// its own rotateX, rotateY and rotate (degrees)
    pub angles: [f64; 3],
    /// the turn of the layers it follows, as columns (unit vectors in the space it is seen in): where its own x, y and
    /// z directions go, scale left out
    pub parent: [[f64; 3]; 3],
    /// the point it turns about, in that space (its anchor when originZ is 0)
    pub about: [f64; 3],
    /// −1 where it is drawn mirrored along its own x or y (a negative scale, its own or a parent's), else 1
    pub mirror: [f64; 2],
}

/// What an element seen in depth noted while drawn (`format::Comp::boxes`), the makings of its [`Depth`]: `view` is to
/// its container's frame, and `at` is the first item it drew, so the pushes before it map that frame to the
/// composition's.
#[derive(Debug, Clone)]
pub struct Stand {
    pub id: String,
    pub at: usize,
    pub view: [f64; 12],
    pub pivot: [f64; 3],
    pub moves: [[f64; 3]; 3],
    pub own: [f64; 3],
    pub plane: [[f64; 3]; 2],
    pub lens: &'static str,
    pub turn: Option<Turn>,
}

/// A 3 × 3 projective map after a 3 × 4 one, both row by row.
fn mul34(a: &[f64; 9], b: &[f64; 12]) -> [f64; 12] {
    let mut out = [0.0; 12];
    for r in 0..3 {
        for c in 0..4 {
            out[r * 4 + c] = (0..3).map(|k| a[r * 3 + k] * b[k * 4 + c]).sum();
        }
    }
    out
}

/// The items an element drew: `items[start..end]` of the frame.
#[derive(Debug, Clone)]
pub struct Mark {
    pub id: String,
    /// the track it is a clip of, which draws nothing itself; empty for any other element
    pub(crate) track: String,
    pub(crate) effect_pass: bool,
    /// one of the elements a folder holds, for the folder: under a camera each is drawn at its own depth, so the folder
    /// has a run for each
    pub(crate) folded: bool,
    pub start: usize,
    pub end: usize,
    /// whether it holds other elements (a group, a row, a component placed): its box is around what it drew
    pub container: bool,
    /// A container places this point in its own coordinates, before measuring its children.
    pub anchor: [f64; 2],
    /// A picture drawn through effects: the size of its own box, which what an effect draws around it does not change.
    pub size: Option<[f64; 2]>,
}

/// Where an element stands in the space of the camera filming the composition, as it was drawn
/// (`format::Comp::marked`): the plane it lies on, from its own container's frame (`plane`, a projective map row by
/// row from the plane's (x, y) to the container's frame pixels) and in 3D (a point (x, y) of it is
/// `origin + x·u + y·v`, in the camera's container, as `camera_rig` and `move_camera` read it). `at` is the first item
/// it drew, so the pushes before it map the container's frame to the composition's. Only elements seen by that
/// camera have one: not a fixed element, a line in depth, one inside a composition with a camera of its own.
#[derive(Debug, Clone)]
pub struct Surface {
    pub id: String,
    pub at: usize,
    pub plane: [f64; 9],
    pub origin: [f64; 3],
    pub u: [f64; 3],
    pub v: [f64; 3],
}

impl Surface {
    /// The point of it under the composition's frame point (x, y), through the space `to_frame` its container's frame
    /// is drawn in; none behind the camera.
    fn under(&self, to_frame: &[f64; 9], x: f64, y: f64) -> Option<[f64; 3]> {
        let [px, py] = inv3(&mul3(to_frame, &self.plane)).and_then(|back| project(&back, x, y))?;
        let p = [0, 1, 2].map(|i| self.origin[i] + px * self.u[i] + py * self.v[i]);
        p.iter().all(|c| c.is_finite()).then_some(p)
    }
}

/// Each item's space to the frame: what the pushes before it multiply out to, as an affine map (the part the Studio
/// edits in) and as the whole projective map (row by row) the renderer lays it down through, a push's `warp` after its
/// `matrix` (engine/src/lib.rs: frame = m · H · local); whether a warp is on the way; the opacity it is drawn with.
#[derive(Clone, Copy)]
struct Space {
    at: Affine,
    proj: [f64; 9],
    warped: bool,
    opacity: f64,
}

fn spaces(items: &[Item], pick: Option<Point>) -> Vec<Space> {
    let mut stack = vec![Space {
        at: Affine::IDENTITY,
        proj: ID3,
        warped: false,
        opacity: 1.0,
    }];
    let mut out = Vec::with_capacity(items.len());
    for item in items {
        let top = *stack.last().unwrap();
        out.push(top);
        match item {
            Item::Push {
                matrix,
                opacity,
                warp,
                clip,
                corners,
                ..
            } => {
                let m = mul3(&top.proj, &of_affine(Affine::new(*matrix)));
                let proj = warp.as_ref().map_or(m, |h| mul3(&m, h));
                let clipped = pick.zip(*clip).is_some_and(|(p, [w, h])| {
                    let Some([x, y]) = inv3(&proj).and_then(|back| project(&back, p.x, p.y)) else {
                        return true;
                    };
                    let r = corners
                        .unwrap_or_default()
                        .map(|v| v.clamp(0., w.min(h).max(0.) / 2.));
                    !kurbo::RoundedRect::new(0., 0., w, h, (r[0], r[1], r[2], r[3]))
                        .contains(Point::new(x, y))
                });
                stack.push(Space {
                    at: top.at * Affine::new(*matrix),
                    proj,
                    warped: top.warped || warp.is_some(),
                    opacity: if clipped { 0. } else { top.opacity * opacity },
                })
            }
            Item::Pop => {
                if stack.len() > 1 {
                    stack.pop();
                }
            }
            _ => {}
        }
    }
    out
}

const ID3: [f64; 9] = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];

/// An affine map as a projective one, row by row.
fn of_affine(m: Affine) -> [f64; 9] {
    let [a, b, c, d, e, f] = m.as_coeffs();
    [a, c, e, b, d, f, 0.0, 0.0, 1.0]
}

fn mul3(a: &[f64; 9], b: &[f64; 9]) -> [f64; 9] {
    let mut out = [0.0; 9];
    for r in 0..3 {
        for c in 0..3 {
            out[r * 3 + c] = (0..3).map(|k| a[r * 3 + k] * b[k * 3 + c]).sum();
        }
    }
    out
}

fn inv3(m: &[f64; 9]) -> Option<[f64; 9]> {
    let [a, b, c, d, e, f, g, h, i] = *m;
    let (ca, cb, cc) = (e * i - f * h, f * g - d * i, d * h - e * g);
    let det = a * ca + b * cb + c * cc;
    (det.abs() > 1e-12).then(|| {
        [
            ca / det,
            (c * h - b * i) / det,
            (b * f - c * e) / det,
            cb / det,
            (a * i - c * g) / det,
            (c * d - a * f) / det,
            cc / det,
            (b * g - a * h) / det,
            (a * e - b * d) / det,
        ]
    })
}

/// A point through a projective map; None behind the eye (w not positive), where nothing of the plane is drawn.
fn project(m: &[f64; 9], x: f64, y: f64) -> Option<[f64; 2]> {
    let w = m[6] * x + m[7] * y + m[8];
    (w > 1e-12).then(|| {
        [
            (m[0] * x + m[1] * y + m[2]) / w,
            (m[3] * x + m[4] * y + m[5]) / w,
        ]
    })
}

/// A drawn item's place and its own box (w, h; a path's bounds), its outline in that box when it has one.
fn shape(item: &Item, text: &dyn Fn(&Item) -> [f64; 2]) -> Option<(Place, Rect, Option<BezPath>)> {
    let sized =
        |place: &Place, w: f64, h: f64| Some((place.clone(), Rect::new(0.0, 0.0, w, h), None));
    match item {
        Item::Box { place, w, h, .. }
        | Item::Path { place, w, h, .. }
        | Item::Shape { place, w, h, .. }
        | Item::Image { place, w, h, .. }
        | Item::Shader { place, w, h, .. }
        | Item::Outside { place, w, h, .. }
        | Item::Video { place, w, h, .. } => sized(place, *w, *h),
        Item::Text {
            place,
            path: Some(_),
            ..
        } => {
            // Path glyphs are already in the parent's space. Only the text's opacity still applies.
            let outline = crate::format::text_outline(item);
            if outline.is_empty() {
                return None;
            }
            let b = outline.bounding_box();
            let p = Place {
                x: b.x0,
                y: b.y0,
                anchor_x: Some(0.0),
                anchor_y: Some(0.0),
                rotate: 0.0,
                scale: 1.0,
                scale_x: 1.0,
                scale_y: 1.0,
                opacity: place.opacity,
                anchor_along_x: 0.5,
            };
            sized(&p, b.width(), b.height())
        }
        Item::Text { place, .. } => {
            let [w, h] = text(item);
            sized(place, w, h)
        }
        Item::Geometry { place, path, .. } => {
            // Translate the path and its anchor into the same box-relative coordinates.
            let b = path.bounding_box();
            let mut p = place.clone();
            p.anchor_x = Some(place.anchor_x.unwrap_or(0.) - b.x0);
            p.anchor_y = Some(place.anchor_y.unwrap_or(0.) - b.y0);
            let local = Affine::translate((-b.x0, -b.y0)) * (**path).clone();
            Some((p, Rect::new(0.0, 0.0, b.width(), b.height()), Some(local)))
        }
        _ => None,
    }
}

fn coeffs(m: Affine) -> [f64; 6] {
    m.as_coeffs()
}

/// A local box's corners on the frame, through its whole map: under perspective as the plane is drawn. A corner
/// behind the eye keeps where the affine part puts it, which only a camera inside the plane leaves.
fn quad(proj: &[f64; 9], at: Affine, r: Rect) -> [[f64; 2]; 4] {
    [(r.x0, r.y0), (r.x1, r.y0), (r.x1, r.y1), (r.x0, r.y1)].map(|(x, y)| {
        project(proj, x, y).unwrap_or_else(|| {
            let p = at * Point::new(x, y);
            [p.x, p.y]
        })
    })
}

/// through() draws Glow and Shadow using a second copy of the source and sometimes a colour
/// rectangle covering the entire canvas. Neither is a hit target. The rectangle has no bounds of
/// its own: the copied shape masks it, so that shape alone contributes to the layer's bounds.
fn effect_items(frame: &Frame, marks: &[Mark]) -> Vec<bool> {
    let mut extra = vec![false; frame.items.len()];
    for m in marks.iter().filter(|m| m.effect_pass) {
        extra[m.start..m.end].fill(true);
    }
    extra
}

/// Whether what `m` drew may paint outside the box measured for it ([`PreviewBox::spills`]).
fn spills(frame: &Frame, marks: &[Mark], m: &Mark) -> bool {
    // a space that keeps what is drawn in it to where it is
    let keeps = |item: &Item| match item {
        Item::Push {
            streak,
            blur,
            filter,
            displace,
            ..
        } => streak.is_none() && *blur == 0.0 && filter.is_none() && displace.is_none(),
        _ => true,
    };
    let within = |item: &Item| match item {
        Item::Box {
            shadows, stroke, ..
        } => shadows.is_none() && stroke.is_none(),
        Item::Shape {
            rotation, stroke, ..
        } => *rotation == 0.0 && stroke.is_none(),
        Item::Geometry { stroke, .. }
        | Item::Path { stroke, .. }
        | Item::Image { stroke, .. }
        | Item::Video { stroke, .. } => stroke.is_none(),
        Item::Shader { .. } | Item::Outside { .. } | Item::MaskEnd | Item::Pop => true,
        Item::Push { .. } => keeps(item),
        Item::Text { .. } | Item::Steady { .. } | Item::Backdrop | Item::Ground => false,
    };
    let mut around: Vec<&Item> = vec![];
    for item in &frame.items[..m.start] {
        match item {
            Item::Push { .. } => around.push(item),
            Item::Pop => {
                around.pop();
            }
            _ => {}
        }
    }
    let run = m.start..m.end;
    !around.into_iter().all(keeps)
        || !frame.items[run.clone()].iter().all(within)
        || marks.iter().any(|o| {
            // drawn again elsewhere, or an effect's own drawing on the way
            (o.id == m.id && o.start != m.start)
                || (o.effect_pass && run.contains(&o.start) && o.start < o.end)
        })
}

/// Where the elements named are drawn in `frame`, from the marks sampling it left; one not drawn is left out. An
/// element drawn more than once (inside a `<Repeat>`) is given where its first copy is. `units` gives a split text's
/// units at rest, each one's [x, y, w, h] in the text's own box.
pub fn boxes(
    frame: &Frame,
    marks: &[Mark],
    stands: &[Stand],
    ids: &[&str],
    text: &dyn Fn(&Item) -> [f64; 2],
    units: &dyn Fn(&Item) -> Vec<[f64; 4]>,
) -> Vec<PreviewBox> {
    let space = spaces(&frame.items, None);
    let screen = Rect::new(0.0, 0.0, frame.width, frame.height);
    let mut out: Vec<PreviewBox> = vec![];
    let every = marks;
    let extra = effect_items(frame, marks);
    let mut fills = vec![false; frame.items.len()];
    for m in marks.iter().filter(|m| m.effect_pass && !m.container) {
        fills[m.start..m.end].fill(true);
    }
    // in drawing order: a container before what it holds
    let mut marks: Vec<&Mark> = marks.iter().collect();
    marks.sort_by_key(|m| (m.start, std::cmp::Reverse(m.end)));
    for m in marks {
        if extra[m.start] || !ids.contains(&m.id.as_str()) {
            continue;
        }
        // through() paints Glow and Shadow copies before the picture. Only the picture supplies
        // editable boxes. Keep repeated draws once per containing path, including nested layers.
        let within = holding(every, m);
        if out.iter().any(|b| b.id == m.id && b.within == within) {
            continue;
        }
        let run = &frame.items[m.start..m.end];
        let Some(b) = (match m.container {
            // a container: its own push (when it is placed), and the bounds of what it drew in that space
            true => {
                // its own space: the one its first push opens, warp included, so what it holds is measured flat in it
                let own = match run.first() {
                    Some(Item::Push { .. }) if run.len() > 1 && !m.folded => space[m.start + 1],
                    _ => space[m.start],
                };
                let (inner, inner_proj) = (own.at, own.proj);
                let (back, back_proj) = (inner.inverse(), inv3(&inner_proj).unwrap_or(ID3));
                let mut bounds: Option<Rect> = None;
                let parts = every
                    .iter()
                    .filter(|o| m.folded && o.folded && o.id == m.id);
                let runs = std::iter::once(m).chain(parts.filter(|o| o.start != m.start));
                for (k, item) in
                    runs.flat_map(|o| (o.start..o.end).zip(&frame.items[o.start..o.end]))
                {
                    if fills[k] || m.size.is_some() {
                        continue;
                    }
                    let Some((place, r, _)) = shape(item, text) else {
                        continue;
                    };
                    let placed = crate::placed(&place, r.width(), r.height());
                    let s = space[k];
                    let to = back * s.at * placed;
                    let to_proj = mul3(&back_proj, &mul3(&s.proj, &of_affine(placed)));
                    for [x, y] in quad(&to_proj, to, r) {
                        let p = Rect::new(x, y, x, y);
                        bounds = Some(bounds.map_or(p, |b| b.union(p)));
                    }
                }
                let (opacity, sized) = match m.size {
                    Some([w, h]) => (own.opacity, Some(Rect::new(0.0, 0.0, w, h))),
                    None => (space[m.start].opacity, None),
                };
                sized.or(bounds).map(|r| {
                    let flat = own.warped;
                    let shift = Affine::translate((r.x0, r.y0));
                    let matrix = inner * shift;
                    let size = Rect::new(0.0, 0.0, r.width(), r.height());
                    let q = quad(&mul3(&inner_proj, &of_affine(shift)), matrix, size);
                    PreviewBox {
                        id: m.id.clone(),
                        w: r.width(),
                        h: r.height(),
                        anchor_x: m.anchor[0] - r.x0,
                        anchor_y: m.anchor[1] - r.y0,
                        matrix: coeffs(matrix),
                        quad: q,
                        parent: coeffs(space[m.start].at),
                        flat: !flat,
                        visible: opacity > 0.0 && seen(&q, screen),
                        drawn: opacity > 0.0,
                        spills: false,
                        within: vec![],
                        track: None,
                        units: vec![],
                        depth: None,
                    }
                })
            }
            false => run.iter().enumerate().find_map(|(k, item)| {
                let (place, r, _) = shape(item, text)?;
                let Space {
                    at,
                    proj,
                    warped,
                    opacity,
                } = space[m.start + k];
                let placed = crate::placed(&place, r.width(), r.height());
                let matrix = at * placed;
                let to_proj = mul3(&proj, &of_affine(placed));
                let q = quad(&to_proj, matrix, r);
                Some(PreviewBox {
                    units: unit_quads(item, units, &to_proj, matrix),
                    id: m.id.clone(),
                    w: r.width(),
                    h: r.height(),
                    anchor_x: place.anchor(r.width(), r.height())[0],
                    anchor_y: place.anchor(r.width(), r.height())[1],
                    matrix: coeffs(matrix),
                    quad: q,
                    parent: coeffs(at),
                    flat: !warped,
                    visible: opacity * place.opacity > 0.0 && seen(&q, screen),
                    drawn: opacity * place.opacity > 0.0,
                    spills: false,
                    within: vec![],
                    track: None,
                    depth: None,
                })
            }),
        }) else {
            continue;
        };
        // where it was drawn in depth: noted as it began, just before its run (its own pushes come after)
        let depth = stands
            .iter()
            .filter(|s| s.id == m.id && s.at <= m.start)
            .max_by_key(|s| s.at)
            .and_then(|s| {
                let to = space.get(s.at).map_or(ID3, |p| p.proj);
                let view = mul34(&to, &s.view);
                view.iter().all(|v| v.is_finite()).then(|| Depth {
                    view,
                    pivot: s.pivot,
                    moves: s.moves,
                    own: s.own,
                    plane: s.plane,
                    lens: s.lens,
                    turn: s.turn.clone(),
                })
            });
        out.push(PreviewBox {
            within,
            track: track_of(every, m),
            depth,
            spills: spills(frame, every, m),
            ..b
        });
    }
    out
}

/// A split text's units as drawn, through its own box's map to the frame: each unit's rest box moved by its look's
/// `dy` and scaled by its `scale` about the box's middle (the painter scales a unit's glyphs about the middle of their
/// advance, near enough the box's for an outline of it).
fn unit_quads(
    item: &Item,
    units: &dyn Fn(&Item) -> Vec<[f64; 4]>,
    proj: &[f64; 9],
    at: Affine,
) -> Vec<[[f64; 2]; 4]> {
    let Item::Text { units: looks, .. } = item else {
        return vec![];
    };
    if looks.is_empty() {
        return vec![];
    }
    units(item)
        .into_iter()
        .enumerate()
        .map(|(i, [x, y, w, h])| {
            let (dy, k) = looks.get(i).map_or((0.0, 1.0), |l| (l.dy, l.scale));
            let (cx, cy) = (x + w / 2.0, y + h / 2.0 + dy);
            let r = Rect::new(
                cx - w * k / 2.0,
                cy - h * k / 2.0,
                cx + w * k / 2.0,
                cy + h * k / 2.0,
            );
            quad(proj, at, r)
        })
        .collect()
}

/// The elements whose run holds `m`'s, innermost (shortest) first.
fn holding(marks: &[Mark], m: &Mark) -> Vec<String> {
    let mut up: Vec<&Mark> = marks
        .iter()
        .filter(|o| o.id != m.id && o.start <= m.start && m.end <= o.end)
        .collect();
    up.sort_by_key(|o| o.end - o.start);
    let mut out: Vec<String> = vec![];
    for o in up {
        if !out.contains(&o.id) {
            out.push(o.id.clone());
        }
    }
    out
}

/// The track whose clip `m` is, or is in.
fn track_of(marks: &[Mark], m: &Mark) -> Option<String> {
    let mut held = marks
        .iter()
        .filter(|o| o.start <= m.start && m.end <= o.end && !o.track.is_empty());
    held.next().map(|o| o.track.clone())
}

/// Whether `name` is the element that drew `m`: its own id, or the path of ids the timeline names it by from the
/// composition (`v1/street` on a track, `intro/look/title` in groups), each id before its own one of what holds it;
/// or the track whose clip it is.
fn called(marks: &[Mark], m: &Mark, name: &str) -> bool {
    if m.id == name || m.track == name {
        return true;
    }
    fn under<'a>(path: &'a str, id: &str) -> Option<&'a str> {
        path.strip_suffix(id)?.strip_suffix('/')
    }
    let Some(mut left) = under(name, &m.id) else {
        return false;
    };
    let mut up: Vec<&Mark> = marks
        .iter()
        .filter(|o| o.id != m.id && o.start <= m.start && m.end <= o.end)
        .collect();
    up.sort_by_key(|o| o.end - o.start);
    if m.track == left {
        return true;
    }
    up.into_iter().any(|o| {
        if o.id == left {
            return true;
        }
        left = under(left, &o.id).unwrap_or(left);
        o.track == left
    })
}

/// Whether a quad reaches the frame at all.
fn seen(q: &[[f64; 2]; 4], screen: Rect) -> bool {
    let (mut lo, mut hi) = ([f64::MAX; 2], [f64::MIN; 2]);
    for [x, y] in q {
        lo = [lo[0].min(*x), lo[1].min(*y)];
        hi = [hi[0].max(*x), hi[1].max(*y)];
    }
    hi[0] > screen.x0 && lo[0] < screen.x1 && hi[1] > screen.y0 && lo[1] < screen.y1
}

/// One thing drawn under a frame point (core/preview-boxes.ts `Under`): the elements whose run holds it, innermost
/// first (the element that drew it, then the groups and components holding it), and how opaque it is drawn there.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Under {
    pub ids: Vec<String>,
    /// how many of `ids`, from the innermost, are inside a composition this one places (`<Intro id="intro" />`):
    /// that composition's own elements, which a click picks only once it is opened; the placing element comes next
    #[serde(skip_serializing_if = "is_zero")]
    pub nested: usize,
    /// its paint's alpha times every opacity on the way to the frame: how much of it a person sees at that point
    pub alpha: f64,
    /// the point of it under the frame point, in the space of the camera filming the composition ([`Surface`]): none
    /// when that camera does not see it (no camera, a fixed element, inside a composition with a camera of its own)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point: Option<[f64; 3]>,
}

/// What is drawn under a frame point, front to back, one entry per element that drew there (its frontmost item): a
/// shape by its outline, a box with no fill by its stroke, text or a picture by its box; one fully transparent there,
/// or left out by solo and hide (`shown`), is not under it. The Studio picks the topmost one a person can see, lists
/// them all for 选择图层, and walks each one's groups for a click, a double click and Ctrl/⌘ (studio/features/pick-under.ts).
/// Each says where it is in the space of the camera filming (`point`), from the first of the elements holding it, the
/// innermost first, that stands in that space (`surfaces`): what the camera tool orbits about (core/pick-under.ts
/// `pointUnder`).
#[allow(clippy::too_many_arguments)]
pub fn hit(
    frame: &Frame,
    marks: &[Mark],
    surfaces: &[Surface],
    x: f64,
    y: f64,
    solo: &[&str],
    hidden: &[&str],
    nested: &std::collections::HashMap<String, String>,
    text: &dyn Fn(&Item) -> [f64; 2],
) -> Vec<Under> {
    let space = spaces(&frame.items, Some(Point::new(x, y)));
    let keep = kept(frame, marks, solo, hidden);
    let masks = mask_shapes(&frame.items);
    let extra = effect_items(frame, marks);
    let p = Point::new(x, y);
    // the innermost (shortest) run first, so each item's holders come innermost first
    let mut runs: Vec<&Mark> = marks.iter().collect();
    runs.sort_by_key(|m| m.end - m.start);
    let mut out: Vec<Under> = vec![];
    // the last item drawn under the point is in front
    for (k, item) in frame.items.iter().enumerate().rev() {
        if !keep[k] || masks[k] || extra[k] {
            continue;
        }
        let Some((place, r, outline)) = shape(item, text) else {
            continue;
        };
        let Space { proj, opacity, .. } = space[k];
        let alpha = opacity * place.opacity * paint(item);
        if alpha <= 0.0 {
            continue;
        }
        // the frame point back through the whole map, perspective included, to the item's own units
        let m = mul3(
            &proj,
            &of_affine(crate::placed(&place, r.width(), r.height())),
        );
        let Some([lx, ly]) = inv3(&m).and_then(|back| project(&back, p.x, p.y)) else {
            continue;
        };
        let local = Point::new(lx, ly);
        let inside = match (&outline, stroked_only(item)) {
            // a shape with no fill shows only its stroke: inside a box's edge, centred on a path's outline
            (Some(path), Some(w)) => match item {
                Item::Geometry {
                    taper: Some(t),
                    style,
                    ..
                } => t
                    .outline(path, style, 0.1)
                    .is_ok_and(|outline| outline.contains(local)),
                _ => on_outline(path, local, w / 2.0),
            },
            (Some(path), None) => match item {
                Item::Geometry { even_odd: true, .. } => path.winding(local) % 2 != 0,
                _ => path.contains(local),
            },
            (None, Some(w)) => r.contains(local) && !r.inset(-w).contains(local),
            (None, None) => r.contains(local),
        };
        if !inside {
            continue;
        }
        let mut ids: Vec<String> = vec![];
        for m in runs.iter().filter(|m| m.start <= k && k < m.end) {
            if !ids.contains(&m.id) {
                ids.push(m.id.clone());
            }
        }
        if ids.is_empty() || out.iter().any(|u| u.ids[0] == ids[0]) {
            continue;
        }
        // inside the outermost composition placed here
        let inside = ids
            .iter()
            .rposition(|id| nested.contains_key(id))
            .unwrap_or(0);
        // where it stands: the surface the nearest element holding it drew last before it, outside a composition
        // placed here (one with a camera of its own has none in this camera's space)
        let point = ids[inside..].iter().find_map(|id| {
            let s = surfaces.iter().rev().find(|s| &s.id == id && s.at <= k)?;
            s.under(&space.get(s.at)?.proj, x, y)
        });
        out.push(Under {
            ids,
            alpha,
            nested: inside,
            point,
        });
    }
    out
}

/// A page under an area of the frame ([`page`]): its item, the part of it there in its own pixels, and the projective
/// map from those to the frame's, row by row.
pub struct PageUnder {
    pub item: usize,
    pub area: [f64; 4],
    pub to: [f64; 9],
}

/// The item of `frame` that is the page the element `id` draws, and the part of it under `area` ([x, y, w, h] in frame pixels; no size: a
/// point), in the page's own pixels, cut to the page: what the page itself is then asked about
/// (docs/decisions/html-pages.md#picking-what-a-page-draws). None when it draws no page there.
pub fn page(frame: &Frame, marks: &[Mark], id: &str, area: [f64; 4]) -> Option<PageUnder> {
    let space = spaces(&frame.items, None);
    let [x, y, w, h] = area;
    marks
        .iter()
        .filter(|m| m.id == id)
        .flat_map(|m| m.start..m.end)
        .find_map(|k| {
            let item = &frame.items[k];
            let Item::Outside {
                place,
                w: pw,
                h: ph,
                ..
            } = item
            else {
                return None;
            };
            let to = mul3(&space[k].proj, &of_affine(crate::placed(place, *pw, *ph)));
            let back = inv3(&to)?;
            let mut under: Option<Rect> = None;
            for (x, y) in [(x, y), (x + w, y), (x + w, y + h), (x, y + h)] {
                let [x, y] = project(&back, x, y)?;
                let p = Rect::new(x, y, x, y);
                under = Some(under.map_or(p, |b| b.union(p)));
            }
            let cut = under?.intersect(Rect::new(0.0, 0.0, *pw, *ph));
            (cut.x1 >= cut.x0 && cut.y1 >= cut.y0 && (w <= 0.0 || cut.area() > 0.0)).then(|| {
                PageUnder {
                    item: k,
                    area: [cut.x0, cut.y0, cut.width(), cut.height()],
                    to,
                }
            })
        })
}

fn is_zero(n: &usize) -> bool {
    *n == 0
}

/// How opaque an item's own paint is: its fill's or stroke's alpha, whichever is more; a text's colour times its
/// most opaque unit; a picture, clip, shader or page draws its own pixels, so 1.
fn paint(item: &Item) -> f64 {
    let a = |c: &Option<String>| {
        c.as_deref()
            .and_then(crate::color)
            .map_or(0.0, |c| c[3] as f64)
    };
    let stroke = |c: &Option<String>, w: f64| if w > 0.0 { a(c) } else { 0.0 };
    match item {
        Item::Box {
            fill,
            stroke: s,
            stroke_width,
            ..
        }
        | Item::Path {
            fill,
            stroke: s,
            stroke_width,
            ..
        }
        | Item::Shape {
            fill,
            stroke: s,
            stroke_width,
            ..
        } => a(fill).max(stroke(s, *stroke_width)),
        Item::Geometry {
            fill,
            stroke: s,
            style,
            ..
        } => a(fill).max(stroke(s, style.width)),
        Item::Text {
            color,
            units,
            marks,
            ..
        } => {
            let base = crate::color(color).map_or(0.0, |c| c[3] as f64);
            let c = marks.iter().map(|m| m.color[3] as f64).fold(base, f64::max);
            if units.is_empty() {
                c
            } else {
                c * units.iter().map(|u| u.opacity).fold(0.0, f64::max)
            }
        }
        _ => 1.0,
    }
}

/// Which items draw a mask (between a masked push and its `MaskEnd`): they shape what is drawn, and are not seen.
fn mask_shapes(items: &[Item]) -> Vec<bool> {
    let mut open: Vec<bool> = vec![];
    items
        .iter()
        .map(|item| {
            let masking = open.iter().any(|&m| m);
            match item {
                Item::Push { mask, .. } => open.push(mask.is_some()),
                Item::MaskEnd => {
                    if let Some(top) = open.last_mut() {
                        *top = false;
                    }
                }
                Item::Pop => {
                    open.pop();
                }
                _ => {}
            }
            masking
        })
        .collect()
}

/// A shape drawn with no fill: the width of its stroke, the only part of it that shows.
fn stroked_only(item: &Item) -> Option<f64> {
    let bare = |fill: &Option<String>| fill.as_deref().and_then(crate::color).is_none();
    match item {
        Item::Box {
            fill, stroke_width, ..
        } if bare(fill) => Some(*stroke_width),
        Item::Geometry { fill, style, .. } if bare(fill) => Some(style.width),
        _ => None,
    }
}

/// Whether a point is within `half` of a path's outline.
fn on_outline(path: &BezPath, p: Point, half: f64) -> bool {
    use kurbo::ParamCurveNearest;
    path.segments()
        .any(|seg| seg.nearest(p, 1e-3).distance_sq <= half * half)
}

/// `frame` as the Studio's solo and hide show it: what an element named in `hidden` drew
/// is left out, and with `solo` named, only what those elements drew is drawn, inside the groups, cameras and masks
/// that place them. An adjustment element (a graded push) left out grades nothing, as an ungraded one on the stage.
pub fn shown(frame: Frame, marks: &[Mark], solo: &[&str], hidden: &[&str]) -> Frame {
    if solo.is_empty() && hidden.is_empty() {
        return frame;
    }
    let mut kept = kept(&frame, marks, solo, hidden).into_iter();
    Frame {
        items: frame
            .items
            .into_iter()
            .filter(|_| kept.next().unwrap_or(true))
            .collect(),
        ..frame
    }
}

/// Which of `frame`'s items solo and hide keep (`shown`).
fn kept(frame: &Frame, marks: &[Mark], solo: &[&str], hidden: &[&str]) -> Vec<bool> {
    let n = frame.items.len();
    let mut keep = vec![true; n];
    if solo.is_empty() && hidden.is_empty() {
        return keep;
    }
    let mut soloed = vec![solo.is_empty(); n];
    for m in marks
        .iter()
        .filter(|m| solo.iter().any(|name| called(marks, m, name)))
    {
        soloed[m.start..m.end].iter_mut().for_each(|s| *s = true);
    }
    for m in marks {
        let graded = matches!(
            frame.items.get(m.start),
            Some(Item::Push { grade: Some(_), .. })
        );
        if hidden.iter().any(|name| called(marks, m, name)) || (graded && !soloed[m.start]) {
            keep[m.start..m.end].iter_mut().for_each(|k| *k = false);
        }
    }
    if !solo.is_empty() {
        // each open push, and whether its mask is still being drawn (a mask stays whole: it is not an element shown)
        let mut masking: Vec<bool> = vec![];
        for (k, item) in frame.items.iter().enumerate() {
            match item {
                Item::Push { mask, .. } => masking.push(mask.is_some()),
                Item::MaskEnd => {
                    if let Some(top) = masking.last_mut() {
                        *top = false;
                    }
                }
                Item::Pop => {
                    masking.pop();
                }
                Item::Backdrop | Item::Ground => {}
                _ => {
                    if !soloed[k] && !masking.iter().any(|&m| m) {
                        keep[k] = false;
                    }
                }
            }
        }
    }
    keep
}

#[cfg(test)]
mod tests {
    use crate::format::compile_parts as compile;

    const SRC: &str = r##"export default (
  <Composition id="c" width={400} height={200} fps={30} duration={2}>
    <Rect id="back" x={200} y={100} w={400} h={200} fill="#fff" />
    <Part id="card" x={100} y={100} rotate={90}>
      <Rect id="face" x={0} y={0} w={60} h={20} fill="#000" />
    </Part>
    <Ellipse id="dot" x={300} y={100} w={40} h={40} fill="#f00" />
    <Rect id="ghost" x={300} y={100} w={40} h={40} opacity={0} fill="#00f" />
    <Rect id="above" x={200} y={-60} w={80} h={40} fill="#0f0" />
  </Composition>
);"##;

    fn near(a: [f64; 2], b: [f64; 2]) -> bool {
        (a[0] - b[0]).abs() < 1e-6 && (a[1] - b[1]).abs() < 1e-6
    }

    #[test]
    fn an_area_on_a_page_is_said_in_the_pages_own_pixels() {
        // a 400 × 200 page, a quarter turned around (300, 200): its left is the frame's top
        let comp = compile(
            r##"export default <Composition id="c" width={600} height={400} duration={2} fps={30}>
            <Rect id="back" x={300} y={200} w={600} h={400} fill="#fff"/>
            <Html id="site" src="site.html" x={300} y={200} w={400} h={200} rotate={90}/>
        </Composition>"##,
        )
        .comp
        .unwrap();
        let asked =
            |id: &str, area: [f64; 4]| comp.page(0.0, id, area, None).map(|(_, under)| under);
        let under = asked("site", [200.0, 0.0, 200.0, 100.0]).unwrap();
        let [x, y, w, h] = under.area;
        assert!(
            near([x, y], [0.0, 0.0]) && near([w, h], [100.0, 200.0]),
            "{:?}",
            under.area
        );
        // and back: the page's corner is where it is drawn
        assert!(near(
            super::project(&under.to, 0.0, 200.0).unwrap(),
            [200.0, 0.0]
        ));
        // off the page, and on something that is no page
        assert!(asked("site", [0.0, 0.0, 50.0, 50.0]).is_none());
        assert!(asked("back", [200.0, 0.0, 200.0, 100.0]).is_none());
    }

    #[test]
    fn a_shadow_does_not_cover_the_canvas_for_selection() {
        let comp = compile(
            r##"export default <Composition id="c" width={640} height={480} duration={2} fps={30}>
            <Layer id="card">
                <Rect id="face" x={100} y={100} w={40} h={40} fill="#fff"/>
                <Draw id="draw" in={[ref("face")]}/>
                <Shadow id="shade" in={ref("draw")} x={70} y={40} blur={6}/>
                <Output id="out" in={ref("shade")}/>
            </Layer>
        </Composition>"##,
        )
        .comp
        .unwrap();
        let boxes = comp.boxes(0.0, &["card", "face", "shade:color"], None);
        assert_eq!(boxes.len(), 2);
        assert_eq!(boxes[0].id, "card");
        assert_eq!((boxes[0].w, boxes[0].h), (110., 80.));
        assert_eq!(boxes[1].id, "face");
        assert!(near(boxes[1].quad[0], [80., 80.]));
        assert!(comp.hit(0., 500., 400., &[], &[], None).is_empty());
        let hit = comp.hit(0., 100., 100., &[], &[], None);
        assert_eq!(hit.len(), 1);
        assert_eq!(hit[0].ids.first().unwrap(), "face");
        assert_eq!(hit[0].ids.last().unwrap(), "card");
    }

    #[test]
    fn a_box_says_when_the_element_paints_outside_it() {
        let spills = |inside: &str, id: &str| {
            let comp = compile(&format!(
                r##"export default <Composition id="c" width={{640}} height={{480}} duration={{2}} fps={{30}}>{inside}</Composition>"##
            ));
            let comp = comp
                .comp
                .unwrap_or_else(|| panic!("{inside}: {:#?}", comp.diagnostics));
            let boxes = comp.boxes(0.0, &[id], None);
            assert_eq!(boxes.len(), 1, "{inside}");
            boxes[0].spills
        };
        let face = r##"<Rect id="r" x={100} y={100} w={40} h={40} fill="#fff" />"##;
        assert!(!spills(face, "r"));
        assert!(!spills(
            &format!(
                r#"<Group id="g">{}</Group>"#,
                face.replace("x={100}", "x={120} rotate={20}")
            ),
            "g"
        ));
        assert!(!spills(
            r##"<Path id="p" d="M0 0 L20 20 L0 20 Z" fill="#000" />"##,
            "p"
        ));
        let layer = |node: &str| {
            format!(
                r#"<Layer id="card">{face}<Draw id="draw" in={{[ref("r")]}} />{node}<Output id="out" in={{ref("fx")}} /></Layer>"#
            )
        };
        for (inside, id) in [
            (
                layer(r#"<Shadow id="fx" in={ref("draw")} x={70} y={40} blur={6} />"#),
                "card",
            ),
            (
                layer(r#"<Shadow id="fx" in={ref("draw")} x={70} y={40} blur={6} />"#),
                "r",
            ),
            (
                layer(r#"<Glow id="fx" in={ref("draw")} radius={8} />"#),
                "card",
            ),
            (
                layer(r#"<Blur id="fx" in={ref("draw")} radius={8} />"#),
                "card",
            ),
            (
                format!(r#"<Repeat id="many" count={{3}} x={{80}}>{face}</Repeat>"#),
                "r",
            ),
            (
                r##"<Path id="p" d="M0 0 L20 20" stroke="#000" strokeWidth={8} />"##.into(),
                "p",
            ),
            (r#"<Text id="t" text="Hi" size={40} />"#.into(), "t"),
        ] {
            assert!(spills(&inside, id), "{inside}");
        }
    }

    #[test]
    fn a_box_is_where_the_element_is_drawn() {
        let comp = compile(SRC).comp.unwrap();
        let got = comp.boxes(
            0.0,
            &["card/face", "card", "dot", "ghost", "above", "nope"],
            None,
        );
        let ids: Vec<&str> = got.iter().map(|b| b.id.as_str()).collect();
        assert_eq!(ids, ["card", "card/face", "dot", "ghost", "above"]);
        let face = &got[1];
        assert_eq!(
            (face.w, face.h, face.anchor_x, face.anchor_y),
            (60.0, 20.0, 30.0, 10.0)
        );
        // turned a quarter by its group: its top left corner is at the group's centre + (10, -30)
        assert!(near(face.quad[0], [110.0, 70.0]), "{:?}", face.quad);
        assert!(face.flat && face.visible);
        assert_eq!(face.within, ["card"]);
        // the group's box is around what it drew, in its own (turned) space
        let card = &got[0];
        assert_eq!((card.w, card.h), (60.0, 20.0));
        assert!(near(card.quad[0], face.quad[0]), "{:?}", card.quad);
        assert!(!got[3].visible && !got[3].drawn);
        // above the frame: not seen on it, but drawn, so the canvas around the frame outlines and picks it
        assert!(!got[4].visible && got[4].drawn);
    }

    #[test]
    fn tuning_a_path_is_scoped_to_the_chosen_layer() {
        use serde_json::json;
        let src = r##"export default (
  <Composition id="c" width={400} height={200} fps={30} duration={2}>
    <Layer id="a"><Path id="p" d="M0 0 L20 20" stroke="#000" /><Draw id="d" in={[ref("p")]} /><Output id="o" in={ref("d")} /></Layer>
    <Layer id="b"><Path id="p" d="M0 0 L30 20" stroke="#000" /><Draw id="d" in={[ref("p")]} /><Output id="o" in={ref("d")} /></Layer>
  </Composition>
);"##;
        let mut comp = compile(src).comp.unwrap();
        let width = |c: &crate::format::Comp, id: &str| c.boxes(0.0, &[id], None)[0].w;
        let held = comp.tune("b/p", &[("d", &json!("M0 0 L80 20"))]).unwrap();
        assert_eq!(width(&comp, "a"), 20.0);
        assert_eq!(width(&comp, "b"), 80.0);
        comp.untune(held);
        assert_eq!(width(&comp, "b"), 30.0);
    }

    #[test]
    fn a_path_can_be_tuned_and_restored_without_changing_its_keys() {
        use serde_json::json;
        let src = r##"export default (
  <Composition id="c" width={400} height={200} fps={30} duration={2}>
    <Path id="p" d={[{ at: 0, value: "M0 0 L20 20" }, { at: 1, value: "M0 0 L60 20" }]} stroke="#000" />
  </Composition>
);"##;
        let mut comp = compile(src).comp.unwrap();
        let width = |c: &crate::format::Comp| c.boxes(0.5, &["p"], None)[0].w;
        let before = width(&comp);
        assert!(comp.tune("p", &[("d", &json!("M?"))]).is_none());
        let held = comp.tune("p", &[("d", &json!("M0 0 L80 20"))]).unwrap();
        assert_eq!(width(&comp), 80.0);
        comp.untune(held);
        assert_eq!(width(&comp), before);
    }

    #[test]
    fn a_tune_in_place_draws_the_element_moved_turned_scaled_and_resized_then_gives_it_back() {
        use serde_json::json;
        let src = r##"export default (
  <Composition id="c" width={400} height={200} fps={30} duration={2}>
    <Rect id="lead" x={100} y={100} w={40} h={20} fill="#000" />
    <Rect id="tail" x={20} y={0} w={10} h={10} parent="lead" fill="#f00" />
    <Part id="g" x={0} y={0}>
      <Rect id="inner" x={[{ at: 0, value: 50 }, { at: 1, value: 150 }]} y={50} w={20} h={20} fill="#00f" />
    </Part>
  </Composition>
);"##;
        let mut comp = compile(src).comp.unwrap();
        let ids = ["lead", "tail", "g/inner", "g"];
        let quads = |c: &crate::format::Comp| -> Vec<[[f64; 2]; 4]> {
            c.boxes(0.0, &ids, None).iter().map(|b| b.quad).collect()
        };
        let before = quads(&comp);
        let (x, y, turn, two) = (json!(200), json!(50), json!(90), json!(2));
        let lead = comp
            .tune(
                "lead",
                &[("x", &x), ("y", &y), ("rotate", &turn), ("scale", &two)],
            )
            .unwrap();
        let (ten, three, wide, red) = (json!(10), json!(3), json!(40), json!("#ff0000"));
        let inner = comp
            .tune(
                "g/inner",
                &[
                    ("x", &ten),
                    ("scaleX", &three),
                    ("w", &wide),
                    ("fill", &red),
                ],
            )
            .unwrap();
        let got = comp.boxes(0.0, &ids, None);
        // turned a quarter and doubled about its centre at (200, 50): its top left corner is at (220, 10)
        assert!(near(got[0].quad[0], [220.0, 10.0]), "{:?}", got[0].quad);
        // the layer following it follows it there: 20 to its right, turned and doubled, is 40 below
        let mid = |q: &[[f64; 2]; 4]| {
            [
                q.iter().map(|p| p[0]).sum::<f64>() / 4.0,
                q.iter().map(|p| p[1]).sum::<f64>() / 4.0,
            ]
        };
        assert!(near(mid(&got[1].quad), [200.0, 90.0]), "{:?}", got[1].quad);
        // inside a group, keyed x held still, 40 wide and three times that about its centre at (10, 50)
        assert!(near(got[2].quad[0], [-50.0, 40.0]), "{:?}", got[2].quad);
        // the group's box is around what it holds now
        assert!(near(got[3].quad[0], [-50.0, 40.0]), "{:?}", got[3].quad);
        // not a value of that kind, a param that is read once, or no such element: nothing set, the host sets it in the source
        let (word, token) = (json!("wide"), json!("primary"));
        assert!(comp.tune("lead", &[("x", &word)]).is_none());
        assert!(comp.tune("lead", &[("fill", &token)]).is_none());
        assert!(comp.tune("tail", &[("parent", &word)]).is_none());
        assert!(comp.tune("nope", &[("x", &ten)]).is_none());
        comp.untune(inner);
        comp.untune(lead);
        assert_eq!(before, quads(&comp));
    }

    #[test]
    fn a_split_texts_box_carries_its_units_as_drawn() {
        let src = r##"export default (
  <Composition id="c" width={400} height={200} fps={30} duration={2}>
    <Text id="t" x={200} y={100} size={40} split="chars" stagger={1} unitY={(t) => (t < 1 ? 20 : 0)} text="abc" />
    <Rect id="r" x={50} y={50} w={10} h={10} fill="#000" />
  </Composition>
);"##;
        let out = compile(src);
        let comp = out.comp.unwrap_or_else(|| panic!("{:?}", out.diagnostics));
        let got = comp.boxes(0.5, &["t", "r"], None);
        let (t, r) = (&got[0], &got[1]);
        assert!(r.units.is_empty());
        assert_eq!(t.units.len(), 3);
        // in order along the line, each inside the text's box across
        let left = |q: &[[f64; 2]; 4]| q[0][0];
        assert!(left(&t.units[0]) < left(&t.units[1]) && left(&t.units[1]) < left(&t.units[2]));
        assert!(
            left(&t.units[0]) >= t.quad[0][0] - 1e-6,
            "{:?} {:?}",
            t.units,
            t.quad
        );
        // at 0.5 s only the first unit has its look (the others start 1 s and 2 s later): all are 20 px down then;
        // at 1.5 s the first has come back up and the others are still down
        let later = comp.boxes(1.5, &["t"], None).remove(0);
        assert!(
            (t.units[0][0][1] - later.units[0][0][1] - 20.0).abs() < 1e-6,
            "{:?} {:?}",
            t.units,
            later.units
        );
        assert!((t.units[1][0][1] - later.units[1][0][1]).abs() < 1e-6);
    }

    #[test]
    fn a_tune_moves_one_keyframe_or_sets_its_value() {
        use serde_json::json;
        let src = r##"export default (
  <Composition id="c" width={400} height={200} fps={30} duration={2}>
    <Rect id="r" x={[{ at: 0, value: 0 }, { at: 1, value: 100 }]} y={50} w={10} h={10} fill="#000" />
    <Rect id="p" position={[{ at: 0, value: [0, 0] }, { at: 1, value: [100, 100] }]} w={10} h={10} fill="#000" />
  </Composition>
);"##;
        let mut comp = compile(src).comp.unwrap();
        let mid = |c: &crate::format::Comp, id: &str, t: f64| {
            let q = c.boxes(t, &[id], None)[0].quad;
            [
                q.iter().map(|p| p[0]).sum::<f64>() / 4.0,
                q.iter().map(|p| p[1]).sum::<f64>() / 4.0,
            ]
        };
        assert!(near(mid(&comp, "r", 0.5), [50.0, 50.0]));
        // the last keyframe's value set to 200: half way is at 100
        let set = json!({ "key": { "at": 1, "value": 200 } });
        let a = comp.tune("r", &[("x", &set)]).unwrap();
        assert!(
            near(mid(&comp, "r", 0.5), [100.0, 50.0]),
            "{:?}",
            mid(&comp, "r", 0.5)
        );
        comp.untune(a);
        // the last keyframe moved to 0.5: there by then
        let moved = json!({ "key": { "at": 1, "to": 0.5 } });
        let b = comp.tune("r", &[("x", &moved)]).unwrap();
        assert!(near(mid(&comp, "r", 0.5), [100.0, 50.0]));
        comp.untune(b);
        assert!(near(mid(&comp, "r", 0.5), [50.0, 50.0]));
        let copy = json!({ "key": [{ "at": 0, "to": 0.5, "copy": true }] });
        let held = comp.tune("r", &[("x", &copy)]).unwrap();
        assert!(near(mid(&comp, "r", 0.5), [0.0, 50.0]));
        assert!(near(mid(&comp, "r", 0.75), [50.0, 50.0]));
        comp.untune(held);
        assert!(near(mid(&comp, "r", 0.5), [50.0, 50.0]));
        // a point along a motion path: the square dragged on the frame
        let point = json!({ "key": { "at": 1, "value": [100, 0] } });
        let c = comp.tune("p", &[("position", &point)]).unwrap();
        assert!(
            near(mid(&comp, "p", 1.0), [100.0, 0.0]),
            "{:?}",
            mid(&comp, "p", 1.0)
        );
        comp.untune(c);
        // both keyframes a second later, as the timeline's picked keyframes dragged: each named as it was
        let both = json!({ "key": [{ "at": 0, "to": 1 }, { "at": 1, "to": 2 }] });
        let d = comp.tune("r", &[("x", &both)]).unwrap();
        assert!(
            near(mid(&comp, "r", 1.5), [50.0, 50.0]),
            "{:?}",
            mid(&comp, "r", 1.5)
        );
        comp.untune(d);
        // no keyframe at that moment, or a point of the wrong size: set in the source instead
        let none = json!({ "key": { "at": 0.3, "value": 1 } });
        assert!(comp.tune("r", &[("x", &none)]).is_none());
        let short = json!({ "key": { "at": 1, "value": [1] } });
        assert!(comp.tune("p", &[("position", &short)]).is_none());
    }

    #[test]
    fn a_box_turned_in_depth_is_where_its_plane_is_seen() {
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
        let card = |turn: &str| {
            compile(&src(turn))
                .comp
                .unwrap()
                .boxes(0.0, &["card"], None)
                .remove(0)
        };
        let flat = card("");
        assert!(flat.flat);
        assert!(near(flat.quad[0], [440.0, 260.0]), "{:?}", flat.quad);
        // turned 60° about its vertical axis: narrower than flat, its far (right) edge shorter than its near one
        let q = card("rotateY={60}").quad;
        let height = |a: [f64; 2], b: [f64; 2]| (b[1] - a[1]).abs();
        assert!(q[1][0] - q[0][0] < 300.0, "{q:?}");
        assert!(height(q[1], q[2]) < height(q[0], q[3]), "{q:?}");
        assert!(!card("rotateY={60}").flat);
        // a click follows the plane as drawn: inside it near its left edge, nothing where the flat card's right end was
        let comp = compile(&src("rotateY={60}")).comp.unwrap();
        let mid_y = (q[0][1] + q[3][1]) / 2.0;
        assert_eq!(under(&comp, q[0][0] + 5.0, mid_y, &[]), [["card"]]);
        assert!(under(&comp, 835.0, 360.0, &[]).is_empty());
    }

    #[test]
    fn explicit_depth_uses_a_virtual_lens_only_in_gaps_and_picks_the_pivoted_plane() {
        let build = |attrs: &str| {
            compile(&format!(
                r##"export default (
            <Composition id="film" width={{720}} height={{480}} fps={{30}} duration={{4}}>
              <Camera id="cam" x={{360}} y={{240}} lens={{1000}} duration={{1}} />
              <Rect id="card" x={{360}} y={{240}} w={{100}} h={{100}} fill="#e33" {attrs}/>
            </Composition>);"##
            ))
            .comp
            .unwrap()
        };
        let quad = |a: &str, t| build(a).boxes(t, &["card"], None).remove(0).quad;
        let turn = "threeD originZ={150} rotateY={60}";
        let q = quad(turn, 0.);
        assert_eq!(q, quad(turn, 2.));
        assert_eq!(quad("rotateY={60}", 2.), quad("", 2.));
        assert_eq!(
            quad("threeD={false} z={500} rotateY={60} originZ={150}", 0.),
            quad("", 0.)
        );
        // Local centre shifts left by sin(60)*150, towards the camera by 75.
        let x = 360. - 150. * 60_f64.to_radians().sin() * 1000. / 925.;
        assert!(q[0][0] < x && x < q[1][0]);
        assert_eq!(under(&build(turn), x, 240., &[]), [["card"]]);
        assert!(under(&build(turn), 360., 240., &[]).is_empty());
    }

    /// The elements holding each thing under a point, front to back.
    fn under(comp: &crate::format::Comp, x: f64, y: f64, hidden: &[&str]) -> Vec<Vec<String>> {
        comp.hit(0.0, x, y, &[], hidden, None)
            .into_iter()
            .map(|u| u.ids)
            .collect()
    }

    #[test]
    fn a_point_hits_everything_drawn_there_front_to_back() {
        let comp = compile(SRC).comp.unwrap();
        // inside the turned card, not where it would be unturned; the ground beneath it is under the point too
        assert_eq!(
            under(&comp, 100.0, 125.0, &[]),
            [vec!["card/face", "card"], vec!["back"]]
        );
        assert_eq!(under(&comp, 125.0, 100.0, &[]), [vec!["back"]]);
        // an ellipse by its outline: its box's corner misses it; a transparent element is not hit
        assert_eq!(under(&comp, 300.0, 100.0, &[]), [vec!["dot"], vec!["back"]]);
        assert_eq!(under(&comp, 282.0, 82.0, &[]), [vec!["back"]]);
        assert!(under(&comp, 500.0, 100.0, &[]).is_empty());
        // what is hidden is not under the point: what it covered is
        assert_eq!(under(&comp, 100.0, 125.0, &["card"]), [vec!["back"]]);
    }

    const VEIL: &str = r##"export default (
  <Composition id="c" width={400} height={200} fps={30} duration={2}>
    <Rect id="back" x={200} y={100} w={400} h={200} fill="#fff" />
    <Text id="title" x={200} y={100} text="Hi" size={40} color="#000" />
    <Rect id="frame" x={200} y={100} w={100} h={60} stroke="#000" strokeWidth={4} />
    <Part id="grain" opacity={0.14}>
      <Rect id="noise" x={200} y={100} w={400} h={200} fill="#888" />
    </Part>
    <Rect id="hole" x={40} y={40} w={20} h={20} fill="#fff" off />
    <Rect id="plate" x={40} y={40} w={60} h={60} fill="#00f" matte={ref("hole")} matteMode="inverse" />
  </Composition>
);"##;

    #[test]
    fn each_thing_under_a_point_says_how_opaque_it_is_there() {
        let comp = compile(VEIL).comp.unwrap();
        let got = comp.hit(0.0, 200.0, 100.0, &[], &[], None);
        let ids: Vec<&str> = got.iter().map(|u| u.ids[0].as_str()).collect();
        // a grain over everything at 0.14 is in front, then the title, then the ground; the frame's empty middle is not
        assert_eq!(ids, ["grain/noise", "title", "back"]);
        assert!((got[0].alpha - 0.14).abs() < 1e-9, "{got:?}");
        assert_eq!(got[0].ids, ["grain/noise", "grain"]);
        assert_eq!(got[1].alpha, 1.0);
        // a box with no fill is under a point only on its stroke
        let edge = comp.hit(0.0, 151.0, 100.0, &[], &[], None);
        assert!(edge.iter().any(|u| u.ids[0] == "frame"), "{edge:?}");
        // a matte's own shape is not seen: what it cuts is
        let masked = comp.hit(0.0, 20.0, 20.0, &[], &[], None);
        assert!(!masked.iter().any(|u| u.ids[0] == "hole"), "{masked:?}");
        assert!(masked.iter().any(|u| u.ids[0] == "plate"), "{masked:?}");
    }

    #[test]
    fn what_a_placed_composition_draws_is_inside_it() {
        let files = std::collections::HashMap::from([
            (
                "shot.tsx",
                r##"export default (
  <Composition id="shot" width={400} height={200} fps={30} duration={2}>
    <Group id="card">
      <Rect id="face" x={200} y={100} w={100} h={50} fill="#000" />
    </Group>
  </Composition>
);"##,
            ),
            (
                "main.tsx",
                r##"import Shot from "./shot.tsx";
export default (
  <Composition id="film" width={400} height={200} fps={30} duration={2}>
    <Rect id="back" x={200} y={100} w={400} h={200} fill="#fff" />
    <Group id="act">
      <Shot id="s" />
    </Group>
  </Composition>
);"##,
            ),
        ]);
        let read = |p: &str| files.get(p).map(|s| s.to_string());
        let out = crate::format::compile_files("main.tsx", &read);
        let comp = out.comp.unwrap();
        let got = comp.hit(0.0, 200.0, 100.0, &[], &[], None);
        let face = got.iter().find(|u| u.ids[0] == "s/face").unwrap();
        // face, card and the composition's own group are the shot's (by their paths); s places it, in act
        assert_eq!(face.ids, ["s/face", "s/card", "s/shot", "s", "act"]);
        assert_eq!(face.nested, 3);
        let back = got.iter().find(|u| u.ids[0] == "back").unwrap();
        assert_eq!(back.nested, 0);
    }

    #[test]
    fn solo_and_hide_take_an_element_by_its_path_where_its_id_repeats() {
        let comp = compile(
            r##"export default (
  <Composition id="box" width={400} height={200} fps={30} duration={2} timeline="tracks">
    <Track id="v1"><Rect id="box" x={50} y={100} w={40} h={40} fill="#f00" /></Track>
    <Track id="v2"><Rect id="box" x={150} y={100} w={40} h={40} fill="#0f0" /></Track>
    <Track id="v3"><Group id="g"><Rect id="box" x={250} y={100} w={40} h={40} fill="#00f" /></Group></Track>
  </Composition>
);"##,
        )
        .comp
        .unwrap();

        let drawn = |solo: &[&str], hidden: &[&str]| {
            [50.0, 150.0, 250.0].map(|x| !comp.hit(0.5, x, 100.0, solo, hidden, None).is_empty())
        };
        assert_eq!(drawn(&[], &["v1/box"]), [false, true, true]);
        assert_eq!(drawn(&[], &["v2/box"]), [true, false, true]);
        assert_eq!(drawn(&[], &["v3/g/box"]), [true, true, false]);
        assert_eq!(drawn(&["v3/g/box"], &[]), [false, false, true]);
        assert_eq!(drawn(&[], &["v3/g"]), [true, true, false]);
        assert_eq!(drawn(&[], &["v2"]), [true, false, true]);
        let held = comp.boxes(0.5, &["g"], None).remove(0);
        assert_eq!(held.track.as_deref(), Some("v3"));
    }

    #[test]
    fn a_folder_in_depth_draws_what_the_same_elements_do_without_it() {
        let film = |inside: &str| {
            let src = format!(
                r##"export default (
  <Composition id="c" width={{640}} height={{360}} fps={{30}} duration={{4}}>
    <Camera id="cam" x={{320}} y={{180}} lens={{800}} aperture={{10}} />
    {inside}
  </Composition>
);"##
            );
            let out = compile(&src);
            let why = format!("{:?}", out.diagnostics);
            out.comp.expect(&why)
        };
        let flying = r##"<Rect id="blue" x={320} y={180} z={[{ at: 0, value: -3000 }, { at: 4, value: 200 }]} w={120} h={120} fill="#00f" />"##;
        let far = r##"<Rect id="far" x={380} y={180} z={-1200} w={160} h={160} fill="#0f0" />"##;
        let near = r##"<Rect id="near" x={260} y={t => positionOf("far").y} z={-200} w={160} h={160} fill="#f00" />"##;
        let plain = film(&format!("{flying}{far}{near}"));
        for inside in [
            format!(r#"{flying}<Group id="cards">{far}{near}</Group>"#),
            format!(r#"{flying}<Group id="cards"><Group id="back">{far}</Group>{near}</Group>"#),
            format!(r#"<Group id="all">{flying}{far}{near}</Group>"#),
        ] {
            let grouped = film(&inside);
            for t in [0.0, 1.0, 2.0, 2.6, 3.0, 3.9] {
                let items = |c: &crate::format::Comp| format!("{:?}", c.frame(t).items);
                assert_eq!(items(&grouped), items(&plain), "{inside} at {t}");
            }
        }

        // the folder is still picked, measured and hidden as one, while blue is drawn between what it holds
        let cards = film(&format!(r#"{flying}<Group id="cards">{far}{near}</Group>"#));
        let on = |x: f64, hidden: &[&str]| {
            let hits = cards.hit(2.6, x, 180.0, &[], hidden, None);
            hits.into_iter().flat_map(|h| h.ids).collect::<Vec<_>>()
        };
        assert!(on(215.0, &[]).contains(&"near".to_owned()));
        assert!(on(215.0, &["cards"]).is_empty());
        let of = |id: &str| cards.boxes(2.6, &[id], None).remove(0);
        let left = |b: &super::PreviewBox| b.quad.iter().map(|p| p[0]).fold(f64::MAX, f64::min);
        let right = |b: &super::PreviewBox| b.quad.iter().map(|p| p[0]).fold(f64::MIN, f64::max);
        let (whole, far, near) = (of("cards"), of("far"), of("near"));
        assert!((left(&whole) - left(&near)).abs() < 0.01);
        assert!((right(&whole) - right(&far)).abs() < 0.01);
        assert_eq!(far.within, ["cards"]);
    }

    #[test]
    fn solo_draws_only_the_elements_named_and_hide_leaves_one_out() {
        let comp = compile(SRC).comp.unwrap();
        let (frame, marks) = comp.marked(0.0, None);
        let all = frame.items.len();
        let count = |f: &crate::scene::Frame| {
            f.items
                .iter()
                .filter(|i| !matches!(i, crate::scene::Item::Push { .. } | crate::scene::Item::Pop))
                .count()
        };
        let drawn = count(&frame);
        let (f, _) = comp.marked(0.0, None);
        let hidden = super::shown(f, &marks, &[], &["dot"]);
        assert_eq!(count(&hidden), drawn - 1);
        let (f, _) = comp.marked(0.0, None);
        let solo = super::shown(f, &marks, &["card/face"], &[]);
        // the card's push and pop stay around the face: it is placed as before
        assert_eq!(count(&solo), 1);
        let pushes = |f: &crate::scene::Frame| {
            f.items
                .iter()
                .filter(|i| matches!(i, crate::scene::Item::Push { .. }))
                .count()
        };
        assert_eq!(pushes(&solo), pushes(&frame));
        let (f, _) = comp.marked(0.0, None);
        assert_eq!(super::shown(f, &marks, &[], &[]).items.len(), all);
    }

    /// The point of `id` under the frame point, as a hit says it.
    fn point_of(comp: &crate::format::Comp, x: f64, y: f64, id: &str) -> Option<[f64; 3]> {
        let got = comp.hit(0.0, x, y, &[], &[], None);
        got.iter()
            .find(|u| u.ids[0] == id)
            .unwrap_or_else(|| panic!("{id} is not under ({x}, {y}): {got:?}"))
            .point
    }
    fn close(a: [f64; 3], b: [f64; 3]) -> bool {
        (0..3).all(|i| (a[i] - b[i]).abs() < 1e-6)
    }

    const SPACE: &str = r##"export default (
  <Composition id="c" width={1080} height={540} fps={30} duration={2}>
    <Rect id="ground" x={540} y={270} z={-600} w={6000} h={4000} fill="#123" />
    <Rect id="near" x={540} y={270} z={200} w={200} h={200} fill="#fff" />
    <Rect id="card" threeD x={300} y={270} z={0} w={160} h={220} rotateY={60} fill="#f80" />
    <Camera id="cam" x={540} y={270} z={1200} lens={1200} CAM />
    <Text id="caption" fixed x={540} y={500} text="KIKO" size={40} color="#fff" />
  </Composition>
);"##;

    #[test]
    fn a_hit_says_where_each_thing_stands_in_the_camera_space() {
        let comp = compile(&SPACE.replace(" CAM", "")).comp.unwrap();
        // straight down the axis: the centre of the square at its depth, in the camera's container
        assert!(close(
            point_of(&comp, 540.0, 270.0, "near").unwrap(),
            [540.0, 270.0, 200.0]
        ));
        // off the axis, on the same plane: what is nearer moves more on the frame than it does in the space
        let p = point_of(&comp, 600.0, 300.0, "near").unwrap();
        assert!(
            (p[2] - 200.0).abs() < 1e-6
                && p[0] > 540.0
                && p[0] < 600.0
                && p[1] > 270.0
                && p[1] < 300.0,
            "{p:?}"
        );
        // the ground far behind: off the axis it is further out than the frame point
        let g = point_of(&comp, 100.0, 100.0, "ground").unwrap();
        assert!(
            (g[2] + 600.0).abs() < 1e-6 && g[0] < 100.0 && g[1] < 100.0,
            "{g:?}"
        );
        // a card turned 60° about y: its points lie on its own plane through its centre
        let c = point_of(&comp, 320.0, 270.0, "card").unwrap();
        let (s, k) = 60f64.to_radians().sin_cos();
        assert!(
            ((c[0] - 300.0) * s / k + c[2]).abs() < 1e-6
                && (c[1] - 270.0).abs() < 1e-6
                && c[2] != 0.0,
            "{c:?}"
        );
        // fixed on the frame: under the point, but nowhere in the space
        let over = comp.hit(0.0, 540.0, 500.0, &[], &[], None);
        assert_eq!(over[0].ids[0], "caption");
        assert_eq!(over[0].point, None);
        assert!(over[1..].iter().all(|u| u.point.is_some()), "{over:?}");
    }

    #[test]
    fn a_hit_point_follows_a_turned_camera() {
        // turned 10° right, the axis meets the ground's plane right of the centre: tan 10° of the 1800 px to it
        let comp = compile(&SPACE.replace(" CAM", " rotateY={10}"))
            .comp
            .unwrap();
        let g = point_of(&comp, 540.0, 270.0, "ground").unwrap();
        let x = 540.0 + 10f64.to_radians().tan() * 1800.0;
        assert!(
            (g[0] - x).abs() < 1e-6 && (g[1] - 270.0).abs() < 1e-6 && (g[2] + 600.0).abs() < 1e-6,
            "{g:?} {x}"
        );
    }

    #[test]
    fn a_hit_point_is_in_this_camera_space_only() {
        // with no camera nothing stands in a camera's space; a layer's own 3D switch is its own lens, not one
        let flat = compile(&SPACE.replace(
            r#"<Camera id="cam" x={540} y={270} z={1200} lens={1200} CAM />"#,
            "",
        ))
        .comp
        .unwrap();
        assert!(
            flat.hit(0.0, 300.0, 270.0, &[], &[], None)
                .iter()
                .all(|u| u.point.is_none())
        );
    }

    /// A point of the depth's space on the frame, through its view.
    fn seen_at(d: &super::Depth, p: [f64; 3]) -> [f64; 2] {
        let v = &d.view;
        let row =
            |r: usize| v[r * 4] * p[0] + v[r * 4 + 1] * p[1] + v[r * 4 + 2] * p[2] + v[r * 4 + 3];
        [row(0) / row(2), row(1) / row(2)]
    }
    /// Where the diagonals of a quad cross: the middle of a rectangle seen in perspective.
    fn middle(q: [[f64; 2]; 4]) -> [f64; 2] {
        let ([ax, ay], [cx, cy]) = (q[0], q[2]);
        let ([bx, by], [dx, dy]) = (q[1], q[3]);
        let den = (ax - cx) * (by - dy) - (ay - cy) * (bx - dx);
        let t = ((ax - bx) * (by - dy) - (ay - by) * (bx - dx)) / den;
        [ax + t * (cx - ax), ay + t * (cy - ay)]
    }
    fn depth_of(src: &str, t: f64, id: &str) -> (super::PreviewBox, super::Depth) {
        let b = compile(src).comp.unwrap().boxes(t, &[id], None).remove(0);
        let d = b
            .depth
            .clone()
            .unwrap_or_else(|| panic!("{id} has no depth: {b:?}"));
        (b, d)
    }

    #[test]
    fn a_box_in_depth_says_how_its_anchor_is_seen_and_moved() {
        // the filming camera: the anchor (the middle of a square, of a card turned 60°) is drawn where the view puts it
        let src = SPACE.replace(" CAM", "");
        for id in ["near", "card", "ground"] {
            let (b, d) = depth_of(&src, 0.0, id);
            assert_eq!(d.lens, "camera");
            let [x, y] = seen_at(&d, d.pivot);
            let [mx, my] = middle(b.quad);
            assert!(
                (x - mx).abs() < 1e-6 && (y - my).abs() < 1e-6,
                "{id}: {:?} {:?}",
                [x, y],
                [mx, my]
            );
            assert_eq!(d.moves, [[1., 0., 0.], [0., 1., 0.], [0., 0., 1.]]);
        }
        let (_, d) = depth_of(&src, 0.0, "near");
        assert_eq!(d.pivot, [540., 270., 200.]);
        assert_eq!(d.own, [540., 270., 200.]);
        // fixed on the frame: no depth to move it in
        let c = compile(&src)
            .comp
            .unwrap()
            .boxes(0.0, &["caption"], None)
            .remove(0);
        assert!(c.depth.is_none());
    }

    #[test]
    fn a_step_of_its_own_z_moves_its_anchor_by_the_moves_the_box_said() {
        // a card following a turned and scaled null: a step of its own x, y or z goes where `moves` says
        let rig = r#"<Null id="rig" x={540} y={270} z={-40} rotateY={35} rotateX={-12} rotate={10} scale={1.5} scaleZ={2} />"#;
        let src = |x: f64, y: f64, z: f64| {
            SPACE.replace(" CAM", "").replace(
                r##"<Rect id="card" threeD x={300} y={270} z={0} w={160} h={220} rotateY={60} fill="#f80" />"##,
                &format!(r##"{rig}<Rect id="card" threeD parent="rig" x={{{x}}} y={{{y}}} z={{{z}}} w={{160}} h={{220}} rotateY={{60}} originZ={{-30}} fill="#f80" />"##),
            )
        };
        let (_, d) = depth_of(&src(-120., 20., 30.), 0.0, "card");
        assert_eq!(d.own, [-120., 20., 30.]);
        for (k, step) in [[10., 0., 0.], [0., -14., 0.], [0., 0., 25.]]
            .into_iter()
            .enumerate()
        {
            let (_, e) = depth_of(
                &src(-120. + step[0], 20. + step[1], 30. + step[2]),
                0.0,
                "card",
            );
            let by = step[k];
            for i in 0..3 {
                assert!(
                    (e.pivot[i] - d.pivot[i] - by * d.moves[k][i]).abs() < 1e-6,
                    "{k}: {:?} {:?} {:?}",
                    d.pivot,
                    e.pivot,
                    d.moves[k]
                );
            }
        }
        // turned and scaled by 1.5, stretched in depth by 2: z steps are three times as long as before the turn
        let len = |v: [f64; 3]| (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
        assert!((len(d.moves[0]) - 1.5).abs() < 1e-9 && (len(d.moves[2]) - 3.0).abs() < 1e-9);
    }

    #[test]
    fn a_layer_in_depth_with_no_camera_is_seen_through_its_own_lens() {
        // no camera films: a layer switched into depth has its 50 mm lens, centred, life size at z 0
        let src = SPACE.replace(
            r#"<Camera id="cam" x={540} y={270} z={1200} lens={1200} CAM />"#,
            "",
        );
        let (b, d) = depth_of(&src, 0.0, "card");
        assert_eq!(d.lens, "own");
        let [x, y] = seen_at(&d, d.pivot);
        let [mx, my] = middle(b.quad);
        assert!((x - mx).abs() < 1e-6 && (y - my).abs() < 1e-6);
        // at z 0 a point is where its x and y say; nearer, it is pushed out from the middle
        let [x, y] = seen_at(&d, [300., 270., 0.]);
        assert!((x - 300.).abs() < 1e-6 && (y - 270.).abs() < 1e-6);
        assert!(seen_at(&d, [300., 270., 100.])[0] < 300.);
        // not switched into depth, it has none
        assert!(
            compile(&src).comp.unwrap().boxes(0.0, &["near"], None)[0]
                .depth
                .is_none()
        );
    }

    #[test]
    fn a_box_in_depth_says_how_it_is_turned_and_about_what() {
        // a card following a turned null, itself turned in depth about a point 30 px behind it (originZ)
        let rig =
            r#"<Null id="rig" x={540} y={270} z={-40} rotateY={35} rotateX={-12} rotate={10} />"#;
        let src = SPACE.replace(" CAM", "").replace(
            r##"<Rect id="card" threeD x={300} y={270} z={0} w={160} h={220} rotateY={60} fill="#f80" />"##,
            &format!(r##"{rig}<Rect id="card" threeD parent="rig" x={{-120}} y={{20}} z={{30}} w={{160}} h={{220}} rotate={{8}} rotateX={{-20}} rotateY={{60}} originZ={{-30}} scaleX={{-1}} fill="#f80" />"##),
        );
        let (_, d) = depth_of(&src, 0.0, "card");
        let t = d
            .turn
            .clone()
            .expect("a card in depth says how it is turned");
        assert_eq!(t.angles, [-20., 60., 8.]);
        assert_eq!(t.mirror, [-1., 1.]);
        // the rig's turn: its columns are where x, y and z go, unit and square to each other
        let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        for i in 0..3 {
            for j in 0..3 {
                let want = if i == j { 1. } else { 0. };
                assert!((dot(t.parent[i], t.parent[j]) - want).abs() < 1e-9);
            }
        }
        // Rx · Ry of the card's own angles (its spin leaves z alone), then the rig's turn
        let (sa, ca) = (-20f64).to_radians().sin_cos();
        let (sb, cb) = 60f64.to_radians().sin_cos();
        let own_z = [sb, -sa * cb, ca * cb];
        let p = |v: [f64; 3]| {
            [0, 1, 2].map(|r| t.parent[0][r] * v[0] + t.parent[1][r] * v[1] + t.parent[2][r] * v[2])
        };
        let normal = p(own_z);
        // the plane it is drawn on faces that way
        let [u, v] = d.plane;
        let n = [
            u[1] * v[2] - u[2] * v[1],
            u[2] * v[0] - u[0] * v[2],
            u[0] * v[1] - u[1] * v[0],
        ];
        assert!(
            (0..3).all(|i| (n[i] - normal[i]).abs() < 1e-9),
            "{n:?} {normal:?}"
        );
        // and its anchor as drawn hangs 30 px from the point it turns about, along that normal
        assert!(
            (0..3).all(|i| (d.pivot[i] - (t.about[i] - (-30.) * normal[i])).abs() < 1e-9),
            "{:?} {:?}",
            d.pivot,
            t.about
        );
    }
}
