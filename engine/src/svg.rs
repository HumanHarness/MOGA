//! An SVG picture drawn as what it is: its shapes, parsed once with usvg into paths in the picture's own units, are
//! drawn through the same exact-coverage path pipeline as `<Path>`, so they stay sharp under any zoom and match on
//! every platform. What the engine cannot draw yet is said in `approximated` rather than left out silently.

use std::sync::atomic::{AtomicU64, Ordering};

use kurbo::{Affine, BezPath, Point};
use usvg::tiny_skia_path::PathSegment;

use crate::Rgba;

/// One painted shape, in the picture's units (its viewBox already mapped to `size`).
#[derive(Debug, Clone)]
pub struct Shape {
    pub path: BezPath,
    pub fill: Option<Rgba>,
    pub stroke: Option<Rgba>,
    pub stroke_width: f64,
    /// a gradient fill in place of `fill`, its `from_px` from the picture's own units
    pub gradient: Option<crate::paint::Laid>,
}

#[derive(Debug)]
pub struct Svg {
    pub id: u64,
    /// width and height the file declares (its viewBox's if it declares none)
    pub size: (f64, f64),
    /// back to front
    pub shapes: Vec<Shape>,
    /// what is drawn only approximately, once each
    pub approximated: Vec<String>,
}

static NEXT: AtomicU64 = AtomicU64::new(1);

impl Svg {
    pub fn parse(data: &[u8]) -> Result<Svg, String> {
        let tree = usvg::Tree::from_data(data, &usvg::Options::default(), &Default::default())
            .map_err(|e| e.to_string())?;
        let mut svg = Svg {
            id: NEXT.fetch_add(1, Ordering::Relaxed),
            size: (tree.size().width() as f64, tree.size().height() as f64),
            shapes: Vec::new(),
            approximated: Vec::new(),
        };
        svg.group(tree.root(), 1.0);
        Ok(svg)
    }

    fn note(&mut self, what: &str) {
        if !self.approximated.iter().any(|a| a == what) {
            self.approximated.push(what.to_owned());
        }
    }

    fn group(&mut self, g: &usvg::Group, opacity: f32) {
        let opacity = opacity * g.opacity().get();
        if g.clip_path().is_some() {
            self.note("clip paths are not applied");
        }
        if g.mask().is_some() {
            self.note("masks are not applied");
        }
        if !g.filters().is_empty() {
            self.note("filters are not applied");
        }
        if g.blend_mode() != usvg::BlendMode::Normal {
            self.note("blend modes are drawn as normal");
        }
        for node in g.children() {
            match node {
                usvg::Node::Group(g) => self.group(g, opacity),
                usvg::Node::Path(p) => self.path(p, opacity),
                usvg::Node::Image(_) => self.note("embedded images are not drawn"),
                #[allow(unreachable_patterns)]
                _ => self.note("text is not drawn"),
            }
        }
    }

    fn path(&mut self, p: &usvg::Path, opacity: f32) {
        if !p.is_visible() {
            return;
        }
        let t = p.abs_transform();
        let m = Affine::new([t.sx, t.ky, t.kx, t.sy, t.tx, t.ty].map(f64::from));
        let mut path = BezPath::new();
        let pt = |p: usvg::tiny_skia_path::Point| Point::new(p.x as f64, p.y as f64);
        for s in p.data().segments() {
            match s {
                PathSegment::MoveTo(a) => path.move_to(pt(a)),
                PathSegment::LineTo(a) => path.line_to(pt(a)),
                PathSegment::QuadTo(a, b) => path.quad_to(pt(a), pt(b)),
                PathSegment::CubicTo(a, b, c) => path.curve_to(pt(a), pt(b), pt(c)),
                PathSegment::Close => path.close_path(),
            }
        }
        let path = m * path;
        let gradient = p
            .fill()
            .and_then(|f| gradient(f.paint(), f.opacity().get() * opacity, m));
        let fill = p.fill().and_then(|f| {
            if f.rule() == usvg::FillRule::EvenOdd {
                self.note("even-odd fills are drawn non-zero");
            }
            if gradient.is_some() {
                return Some([0.0, 0.0, 0.0, 1.0]);
            }
            self.paint(f.paint(), f.opacity().get() * opacity)
        });
        let (stroke, stroke_width) = match p.stroke() {
            Some(s) => {
                let k = m.as_coeffs();
                let scale = (k[0] * k[3] - k[1] * k[2]).abs().sqrt();
                if s.dasharray().is_some() {
                    self.note("dashed strokes are drawn solid");
                }
                (
                    self.paint(s.paint(), s.opacity().get() * opacity),
                    s.width().get() as f64 * scale,
                )
            }
            None => (None, 0.0),
        };
        if fill.is_some() || stroke.is_some() {
            self.shapes.push(Shape {
                path,
                fill,
                stroke,
                stroke_width,
                gradient,
            });
        }
    }

    /// A paint as one colour, premultiplied; a gradient by the average of its stops until gradients are drawn.
    fn paint(&mut self, paint: &usvg::Paint, opacity: f32) -> Option<Rgba> {
        let rgba = |c: usvg::Color, a: f32| {
            let a = (a * opacity).clamp(0.0, 1.0);
            [c.red, c.green, c.blue].map(|v| v as f32 / 255.0 * a)
        };
        let [r, g, b, a] = match paint {
            usvg::Paint::Color(c) => {
                let [r, g, b] = rgba(*c, 1.0);
                [r, g, b, opacity.clamp(0.0, 1.0)]
            }
            usvg::Paint::LinearGradient(_) | usvg::Paint::RadialGradient(_) => {
                self.note("gradient strokes are drawn as their average colour");
                let stops = match paint {
                    usvg::Paint::LinearGradient(l) => l.stops(),
                    usvg::Paint::RadialGradient(r) => r.stops(),
                    _ => unreachable!(),
                };
                if stops.is_empty() {
                    return None;
                }
                let n = stops.len() as f32;
                let mut sum = [0.0f32; 4];
                for s in stops {
                    let a = s.opacity().get();
                    let [r, g, b] = rgba(s.color(), a);
                    let c = [r, g, b, (a * opacity).clamp(0.0, 1.0)];
                    for i in 0..4 {
                        sum[i] += c[i] / n;
                    }
                }
                sum
            }
            usvg::Paint::Pattern(_) => {
                self.note("patterns are not drawn");
                return None;
            }
        };
        (a > 0.0).then_some([r, g, b, a])
    }
}

/// A gradient fill as the GPU reads it, from the picture's units: the path's space is `m` from them, the gradient's
/// its own transform from the path's. Pad spread only; a radial gradient's focus is taken as its centre.
fn gradient(paint: &usvg::Paint, opacity: f32, m: Affine) -> Option<crate::paint::Laid> {
    let aff = |t: usvg::Transform| Affine::new([t.sx, t.ky, t.kx, t.sy, t.tx, t.ty].map(f64::from));
    let (radial, to_g, base) = match paint {
        usvg::Paint::LinearGradient(l) => {
            let (x1, y1, x2, y2) = (l.x1() as f64, l.y1() as f64, l.x2() as f64, l.y2() as f64);
            let (dx, dy) = (x2 - x1, y2 - y1);
            let l2 = (dx * dx + dy * dy).max(1e-12);
            (
                false,
                Affine::new([dx / l2, 0.0, dy / l2, 0.0, -(x1 * dx + y1 * dy) / l2, 0.0]),
                &**l as &usvg::BaseGradient,
            )
        }
        usvg::Paint::RadialGradient(r) => {
            let (cx, cy, rr) = (r.cx() as f64, r.cy() as f64, (r.r().get() as f64).max(1e-9));
            (
                true,
                Affine::new([1.0 / rr, 0.0, 0.0, 1.0 / rr, -cx / rr, -cy / rr]),
                &**r as &usvg::BaseGradient,
            )
        }
        usvg::Paint::Pattern(_) | usvg::Paint::Color(_) => return None,
    };
    let stops = base
        .stops()
        .iter()
        .map(|s| {
            let c = s.color();
            (
                s.offset().get(),
                [
                    c.red as f32 / 255.0,
                    c.green as f32 / 255.0,
                    c.blue as f32 / 255.0,
                    (s.opacity().get() * opacity).clamp(0.0, 1.0),
                ],
            )
        })
        .collect::<Vec<_>>();
    if stops.is_empty() {
        return None;
    }
    Some(crate::paint::Laid {
        radial,
        from_px: to_g * aff(base.transform()).inverse() * m.inverse(),
        stops,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_svg_is_read_as_shapes_in_its_own_units() {
        let svg = Svg::parse(
            br##"<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24">
                <path d="M0 0H24V24H0Z" fill="#ff0000"/>
                <g opacity="0.5"><circle cx="12" cy="12" r="6" fill="#0000ff" stroke="#00ff00" stroke-width="2"/></g>
            </svg>"##,
        )
        .unwrap();
        assert_eq!(svg.size, (48.0, 48.0));
        assert_eq!(svg.shapes.len(), 2);
        let b = kurbo::Shape::bounding_box(&svg.shapes[0].path);
        assert_eq!(
            (b.x1, b.y1),
            (48.0, 48.0),
            "the viewBox is mapped to its size"
        );
        assert_eq!(svg.shapes[0].fill, Some([1.0, 0.0, 0.0, 1.0]));
        assert_eq!(svg.shapes[1].fill, Some([0.0, 0.0, 0.5, 0.5]));
        assert_eq!(svg.shapes[1].stroke_width, 4.0);
        assert!(svg.approximated.is_empty());
    }

    #[test]
    fn an_svg_gradient_is_drawn_as_a_gradient() {
        let svg = Svg::parse(
            br##"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">
                <linearGradient id="a" x2="1"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient>
                <rect width="10" height="10" fill="url(#a)"/>
            </svg>"##,
        )
        .unwrap();
        let g = svg.shapes[0].gradient.as_ref().unwrap();
        // objectBoundingBox: 0 at the left edge, 1 at the right
        assert!(((g.from_px * Point::new(10.0, 5.0)).x - 1.0).abs() < 1e-6);
        assert_eq!(g.stops.len(), 2);
        assert!(svg.approximated.is_empty());
    }
}
