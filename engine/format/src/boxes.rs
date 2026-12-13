//! What the preview says about the elements it draws, for the transform box on the frame (core/preview-boxes.ts,
//! docs/decisions/timeline.md §7.19): where each element is drawn ([`PreviewBox`]) and which elements are under a
//! point, front to back. The WebView stage answered it (runtime/box-frame.ts); the engine answers the same from the
//! frame it draws, so the Studio's box and its gestures do not change with the preview.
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
}

/// The items an element drew: `items[start..end]` of the frame.
#[derive(Debug, Clone)]
pub struct Mark {
    pub id: String,
    pub start: usize,
    pub end: usize,
    /// whether it holds other elements (a group, a row, a component placed): its box is around what it drew
    pub container: bool,
}

/// Each item's space to the frame (what the pushes before it multiply out to), whether a warp is on the way, and the
/// opacity it is drawn with.
fn spaces(items: &[Item]) -> Vec<(Affine, bool, f64)> {
    let mut stack = vec![(Affine::IDENTITY, false, 1.0)];
    let mut out = Vec::with_capacity(items.len());
    for item in items {
        let top = *stack.last().unwrap();
        out.push(top);
        match item {
            Item::Push {
                matrix,
                opacity,
                warp,
                ..
            } => stack.push((
                top.0 * Affine::new(*matrix),
                top.1 || warp.is_some(),
                top.2 * opacity,
            )),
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
        Item::Text { place, .. } => {
            let [w, h] = text(item);
            sized(place, w, h)
        }
        Item::Geometry { place, path, .. } => {
            // a library path is centred on its place: its own box is its bounds, its anchor the origin
            let b = path.bounding_box();
            let mut p = place.clone();
            p.anchor_x = Some(-b.x0);
            p.anchor_y = Some(-b.y0);
            let local = Affine::translate((-b.x0, -b.y0)) * (**path).clone();
            Some((p, Rect::new(0.0, 0.0, b.width(), b.height()), Some(local)))
        }
        _ => None,
    }
}

fn coeffs(m: Affine) -> [f64; 6] {
    m.as_coeffs()
}

fn quad(m: Affine, r: Rect) -> [[f64; 2]; 4] {
    [(r.x0, r.y0), (r.x1, r.y0), (r.x1, r.y1), (r.x0, r.y1)].map(|(x, y)| {
        let p = m * Point::new(x, y);
        [p.x, p.y]
    })
}

/// Where the elements named are drawn in `frame`, from the marks sampling it left; one not drawn is left out. An
/// element drawn more than once (inside a `<Repeat>`) is given where its first copy is.
pub fn boxes(
    frame: &Frame,
    marks: &[Mark],
    ids: &[&str],
    text: &dyn Fn(&Item) -> [f64; 2],
) -> Vec<PreviewBox> {
    let space = spaces(&frame.items);
    let screen = Rect::new(0.0, 0.0, frame.width, frame.height);
    let mut out: Vec<PreviewBox> = vec![];
    // in drawing order: a container before what it holds
    let mut marks: Vec<&Mark> = marks.iter().collect();
    marks.sort_by_key(|m| (m.start, std::cmp::Reverse(m.end)));
    for m in marks {
        if !ids.contains(&m.id.as_str()) || out.iter().any(|b| b.id == m.id) {
            continue;
        }
        let run = &frame.items[m.start..m.end];
        let Some(b) = (match m.container {
            // a container: its own push (when it is placed), and the bounds of what it drew in that space
            true => {
                let inner = match run.first() {
                    Some(Item::Push { matrix, .. }) => space[m.start].0 * Affine::new(*matrix),
                    _ => space[m.start].0,
                };
                let back = inner.inverse();
                let mut bounds: Option<Rect> = None;
                for (k, item) in run.iter().enumerate() {
                    let Some((place, r, _)) = shape(item, text) else {
                        continue;
                    };
                    let to =
                        back * space[m.start + k].0 * crate::placed(&place, r.width(), r.height());
                    for [x, y] in quad(to, r) {
                        let p = Rect::new(x, y, x, y);
                        bounds = Some(bounds.map_or(p, |b| b.union(p)));
                    }
                }
                bounds.map(|r| {
                    let (flat, opacity) = (space[m.start].1, space[m.start].2);
                    let matrix = inner * Affine::translate((r.x0, r.y0));
                    let size = Rect::new(0.0, 0.0, r.width(), r.height());
                    let q = quad(matrix, size);
                    PreviewBox {
                        id: m.id.clone(),
                        w: r.width(),
                        h: r.height(),
                        anchor_x: -r.x0,
                        anchor_y: -r.y0,
                        matrix: coeffs(matrix),
                        quad: q,
                        parent: coeffs(space[m.start].0),
                        flat: !flat,
                        visible: opacity > 0.0 && seen(&q, screen),
                    }
                })
            }
            false => run.iter().enumerate().find_map(|(k, item)| {
                let (place, r, _) = shape(item, text)?;
                let (at, warped, opacity) = space[m.start + k];
                let matrix = at * crate::placed(&place, r.width(), r.height());
                let q = quad(matrix, r);
                Some(PreviewBox {
                    id: m.id.clone(),
                    w: r.width(),
                    h: r.height(),
                    anchor_x: place.anchor_x.unwrap_or(r.width() / 2.0),
                    anchor_y: place.anchor_y.unwrap_or(r.height() / 2.0),
                    matrix: coeffs(matrix),
                    quad: q,
                    parent: coeffs(at),
                    flat: !warped,
                    visible: opacity * place.opacity > 0.0 && seen(&q, screen),
                })
            }),
        }) else {
            continue;
        };
        out.push(b);
    }
    out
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

/// The elements under a frame point, front to back: a shape by its outline, a box, text or picture by its box; one
/// fully transparent is not hit. The innermost element drawn there comes first, then the containers holding it.
pub fn hit(
    frame: &Frame,
    marks: &[Mark],
    x: f64,
    y: f64,
    text: &dyn Fn(&Item) -> [f64; 2],
) -> Vec<String> {
    let space = spaces(&frame.items);
    let p = Point::new(x, y);
    // the last item drawn under the point is in front
    let mut under = None;
    for (k, item) in frame.items.iter().enumerate().rev() {
        let Some((place, r, outline)) = shape(item, text) else {
            continue;
        };
        let (at, _, opacity) = space[k];
        if opacity * place.opacity <= 0.0 {
            continue;
        }
        let m = at * crate::placed(&place, r.width(), r.height());
        let Some(local) = (m.determinant().abs() > 1e-12).then(|| m.inverse() * p) else {
            continue;
        };
        let inside = match &outline {
            Some(path) => path.contains(local),
            None => r.contains(local),
        };
        if inside {
            under = Some(k);
            break;
        }
    }
    let Some(k) = under else { return vec![] };
    // the elements whose run holds that item, innermost (shortest run) first
    let mut holding: Vec<&Mark> = marks.iter().filter(|m| m.start <= k && k < m.end).collect();
    holding.sort_by_key(|m| m.end - m.start);
    let mut out: Vec<String> = vec![];
    for m in holding {
        if !out.contains(&m.id) {
            out.push(m.id.clone());
        }
    }
    out
}

/// `frame` as the Studio's solo and hide show it (runtime/host.ts `applySolo`): what an element named in `hidden` drew
/// is left out, and with `solo` named, only what those elements drew is drawn, inside the groups, cameras and masks
/// that place them. An adjustment element (a graded push) left out grades nothing, as an ungraded one on the stage.
pub fn shown(frame: Frame, marks: &[Mark], solo: &[&str], hidden: &[&str]) -> Frame {
    if solo.is_empty() && hidden.is_empty() {
        return frame;
    }
    let n = frame.items.len();
    let mut keep = vec![true; n];
    let mut soloed = vec![solo.is_empty(); n];
    for m in marks.iter().filter(|m| solo.contains(&m.id.as_str())) {
        soloed[m.start..m.end].iter_mut().for_each(|s| *s = true);
    }
    for m in marks {
        let graded = matches!(
            frame.items.get(m.start),
            Some(Item::Push { grade: Some(_), .. })
        );
        if hidden.contains(&m.id.as_str()) || (graded && !soloed[m.start]) {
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
                Item::Backdrop => {}
                _ => {
                    if !soloed[k] && !masking.iter().any(|&m| m) {
                        keep[k] = false;
                    }
                }
            }
        }
    }
    let mut kept = keep.into_iter();
    Frame {
        items: frame
            .items
            .into_iter()
            .filter(|_| kept.next().unwrap_or(true))
            .collect(),
        ..frame
    }
}

#[cfg(test)]
mod tests {
    use crate::format::compile;

    const SRC: &str = r##"export default (
  <Composition id="c" width={400} height={200} fps={30} duration={2}>
    <Rect id="back" x={200} y={100} w={400} h={200} fill="#fff" />
    <Group id="card" x={100} y={100} rotate={90}>
      <Rect id="face" x={0} y={0} w={60} h={20} fill="#000" />
    </Group>
    <Ellipse id="dot" x={300} y={100} w={40} h={40} fill="#f00" />
    <Rect id="ghost" x={300} y={100} w={40} h={40} opacity={0} fill="#00f" />
  </Composition>
);"##;

    fn near(a: [f64; 2], b: [f64; 2]) -> bool {
        (a[0] - b[0]).abs() < 1e-6 && (a[1] - b[1]).abs() < 1e-6
    }

    #[test]
    fn a_box_is_where_the_element_is_drawn() {
        let comp = compile(SRC).comp.unwrap();
        let got = comp.boxes(0.0, &["face", "card", "dot", "ghost", "nope"], None);
        let ids: Vec<&str> = got.iter().map(|b| b.id.as_str()).collect();
        assert_eq!(ids, ["card", "face", "dot", "ghost"]);
        let face = &got[1];
        assert_eq!(
            (face.w, face.h, face.anchor_x, face.anchor_y),
            (60.0, 20.0, 30.0, 10.0)
        );
        // turned a quarter by its group: its top left corner is at the group's centre + (10, -30)
        assert!(near(face.quad[0], [110.0, 70.0]), "{:?}", face.quad);
        assert!(face.flat && face.visible);
        // the group's box is around what it drew, in its own (turned) space
        let card = &got[0];
        assert_eq!((card.w, card.h), (60.0, 20.0));
        assert!(near(card.quad[0], face.quad[0]), "{:?}", card.quad);
        assert!(!got[3].visible);
    }

    #[test]
    fn a_point_hits_what_is_drawn_there_front_to_back() {
        let comp = compile(SRC).comp.unwrap();
        // inside the turned card, not where it would be unturned
        assert_eq!(comp.hit(0.0, 100.0, 125.0, None), ["face", "card"]);
        assert_eq!(comp.hit(0.0, 125.0, 100.0, None), ["back"]);
        // an ellipse by its outline: its box's corner misses it; a transparent element is not hit
        assert_eq!(comp.hit(0.0, 300.0, 100.0, None), ["dot"]);
        assert_eq!(comp.hit(0.0, 282.0, 82.0, None), ["back"]);
        assert!(comp.hit(0.0, 500.0, 100.0, None).is_empty());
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
        let solo = super::shown(f, &marks, &["face"], &[]);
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
}
